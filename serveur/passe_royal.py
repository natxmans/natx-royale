"""Gemmes 💎 et Passe Royal (NATX ROYALE, saison 2 « Le Grand Réveil »). Le SERVEUR décide de tout.

Plan : docs/PLAN-PASSE-ROYAL.md. Ce module va avec serveur/tournois.py (tournois automatiques), qui donne des gemmes et de
l'XP de passe UNIQUEMENT par les fonctions d'ici (crediter_gemmes, ajouter_xp) et ne touche jamais aux tables d'ici.

Règles d'or :
- jamais d'argent réel : les gemmes se gagnent seulement en jouant (gemmes du jour, tournois, paliers du passe) ;
- tout est décidé et vérifié par le serveur à chaque requête (solde, tirage du jour, XP, paliers, achat du Premium) ;
- une même récompense n'est jamais donnée deux fois, même avec deux requêtes en même temps : BEGIN IMMEDIATE + une clé
  unique (gemmes_mouvements.ref, gemmes_jour, passe_xp.ref, passe_recompenses) ;
- trois monnaies séparées : pièces 🪙 (profil du joueur), éclats d'esprit 💠 (table eclats), gemmes 💎 (table gemmes) ;
- compatibilité : aucune table avec une colonne ip_hash (cle_transition.py), aucune signature avec la clé secrète, et
  JAMAIS le mot qui fait oublier son identité au joueur (js/retours.js) dans un message d'erreur.

Ce module marche quel que soit son nom de fichier (fichier à part, ou recopié dans gestion.py au déploiement) :
- le joueur est trouvé par api.joueur_obligatoire, appelé AU MOMENT de la requête (cle_transition.py la remplace) ;
- les tables sont créées par init(db) (appelée par api.connexion après le branchement) et, en attendant, par
  assurer_tables(db) au début de chaque route (une fois par processus) ;
- les nouvelles permissions du panel (PERMISSIONS) sont ajoutées à api.PERMISSIONS au chargement (setdefault : ne
  change rien si le branchement l'a déjà fait).

Fonctions pour les autres modules (signatures FIXES, tournois.py les appelle) :
  solde_gemmes(db, joueur_id) -> int
  crediter_gemmes(db, joueur_id, delta, motif, ref, details=None, admin_id=None) -> int   (dans la transaction de l'appelant)
  mouvement_existe(db, ref) -> bool
  gemmes_gagnees_depuis(db, joueur_id, motif, depuis) -> int
  ajouter_xp(db, joueur_id, xp, source, ref, raison=None) -> int                          (dans la transaction de l'appelant)
  xp_donnee(db, joueur_id, prefixe_ref) -> int                                            (XP vraiment donnée, lecture seule)
  jour_paris(t), debut_jour_paris(t), debut_semaine_paris(t), minuit_suivant(t), heure_paris(an, mois, jour, h, mi, s)
"""
import calendar
import contextlib
import datetime
import json
import re
import secrets
import sqlite3
import threading
import time

import api
import gestion

SAISON_PASSE = 2
NOM_SAISON = 'Le Grand Réveil'

SCHEMA = """
CREATE TABLE IF NOT EXISTS gemmes (
  joueur_id TEXT PRIMARY KEY,
  solde INTEGER NOT NULL DEFAULT 0 CHECK (solde >= 0),
  gagnes INTEGER NOT NULL DEFAULT 0,
  depenses INTEGER NOT NULL DEFAULT 0,
  maj_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS gemmes_mouvements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  joueur_id TEXT NOT NULL,
  delta INTEGER NOT NULL CHECK (delta <> 0),
  solde_apres INTEGER NOT NULL CHECK (solde_apres >= 0),
  motif TEXT NOT NULL,
  details TEXT,
  admin_id INTEGER,
  cree_le INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS gemmes_mouvements_joueur ON gemmes_mouvements(joueur_id, id);
CREATE INDEX IF NOT EXISTS gemmes_mouvements_motif ON gemmes_mouvements(motif, cree_le);
CREATE TABLE IF NOT EXISTS gemmes_jour (
  joueur_id TEXT NOT NULL,
  jour TEXT NOT NULL,
  gemmes INTEGER NOT NULL CHECK (gemmes BETWEEN 1 AND 10),
  cree_le INTEGER NOT NULL,
  PRIMARY KEY (joueur_id, jour));
CREATE INDEX IF NOT EXISTS gemmes_jour_jour ON gemmes_jour(jour);
CREATE TABLE IF NOT EXISTS passe_joueurs (
  saison INTEGER NOT NULL,
  joueur_id TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  premium INTEGER NOT NULL DEFAULT 0,
  premium_le INTEGER,
  curseur INTEGER NOT NULL DEFAULT 0,
  maj_le INTEGER NOT NULL,
  PRIMARY KEY (saison, joueur_id));
CREATE TABLE IF NOT EXISTS passe_xp (
  ref TEXT PRIMARY KEY,
  saison INTEGER NOT NULL,
  joueur_id TEXT NOT NULL,
  jour TEXT NOT NULL,
  source TEXT NOT NULL,
  xp INTEGER NOT NULL,
  raison TEXT,
  cree_le INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS passe_xp_jour ON passe_xp(saison, joueur_id, jour, source);
CREATE TABLE IF NOT EXISTS passe_recompenses (
  saison INTEGER NOT NULL,
  joueur_id TEXT NOT NULL,
  palier INTEGER NOT NULL,
  voie TEXT NOT NULL CHECK (voie IN ('gratuit', 'premium')),
  contenu TEXT NOT NULL,
  cadeau_id INTEGER,
  recue_le INTEGER NOT NULL,
  PRIMARY KEY (saison, joueur_id, palier, voie));
CREATE INDEX IF NOT EXISTS passe_index_parties ON parties(joueur_id, cree_le)
"""
# Notes sur les tables (pas de commentaire SQL dans SCHEMA : il est découpé au « ; ») :
# - gemmes_mouvements.ref : « jour:2027-01-04:<joueur> », « passe:2:<joueur>:12:gratuit », « premium:2:<joueur> »,
#   « tournoi:<tournoi>:<joueur> », « correction:<X-Action> »… : une même ref n'est JAMAIS écrite deux fois ;
# - passe_xp.cree_le = l'heure de l'événement qui donne l'XP (pour une partie : son cree_le dans « parties ») ;
#   passe_xp.jour = le jour de Paris de cette heure (les plafonds du jour se comptent avec) ;
# - passe_joueurs.curseur = cree_le de la dernière partie déjà lue (relue avec une marge : voir traiter_parties) ;
# - le dernier index est posé sur la table « parties » qui existe déjà (lecture rapide des parties d'un joueur).

# Nouvelles permissions du panel (ajoutées à api.PERMISSIONS au chargement, et par le branchement : setdefault)
PERMISSIONS = {
    'passe.voir': ('super_admin', 'admin', 'evenements'),
    'passe.regler': ('super_admin', 'admin'),
    'gemmes.voir': ('super_admin', 'admin', 'moderateur'),
    'gemmes.corriger': ('super_admin', 'admin'),
}
# Dates proposées (heure de Paris) : lundi 4 janvier 2027 00:00 → dimanche 28 mars 2027 23:59:59, réglables dans le panel.
REGLAGES_DEFAUT = {'actif': True, 'debut': 1799017200, 'fin': 1806271199, 'recuperation_jours': 14,
                   'prix_premium': 220, 'xp_max_jour': 1500, 'xp_tournoi_max_jour': 1000,
                   'gemmes_jour': True, 'paliers_bonus': True}

MOTIFS = {
    'jour': 'Gemmes du jour', 'passe': 'Passe Royal', 'tournoi': 'Tournoi', 'achat_premium': 'Premium du Passe Royal',
    'correction': 'Correction du staff', 'remboursement': 'Remboursement', 'retrait': 'Retrait (triche prouvée)',
}
SOURCES_XP = ('partie', 'bonus', 'tournoi', 'correction')
SOLDE_MAX = 100000          # plafond de sécurité du solde (jamais atteint normalement)
NB_PALIERS = 50
XP_PALIER_BONUS = 2000      # après le palier 50 : un palier bonus toutes les 2 000 XP …
MAX_PALIERS_BONUS = 15      # … au plus 15 (numéros 51 à 65)
RECOMPENSE_BONUS = {'pieces': 150, 'eclats': 30}
XP_PREMIERE_PARTIE = 150    # bonus de la première partie comptée du jour
XP_PARTIE_MAX = 300
PARTIES_MAX_JOUR = 25
DUREE_MIN = 60
PARTIES_PAR_LECTURE = 200
MARGE_CURSEUR = 10          # secondes relues avant le curseur (une partie enregistrée pendant qu'on comptait)
EXPEDITEUR = 'Passe Royal'
RE_REF = re.compile(r'[A-Za-z0-9:_.\-]{1,120}')
RE_JOUEUR = re.compile(r'[0-9a-f]{24}')
MOIS = ('janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre')

# ---------------------------------------------------------------- les 14 cosmétiques exclusifs du passe (rareté « passe »)
OBJETS_PASSE = {
    'chapeau:couronne_de_maree': {'nom': 'Couronne de Marée', 'palier': 1, 'voie': 'premium'},
    'chapeau:bonnet_de_nuit_etoile': {'nom': 'Bonnet de Nuit Étoilé', 'palier': 3, 'voie': 'gratuit'},
    'dos:bip_ensommeille': {'nom': 'Bip Ensommeillé', 'palier': 8, 'voie': 'premium'},
    'emote:grand_etirement': {'nom': 'Grand Étirement', 'palier': 12, 'voie': 'gratuit'},
    'pioche:trident_de_corail': {'nom': 'Trident de Corail', 'palier': 15, 'voie': 'premium'},
    'dos:lanterne_a_esprit': {'nom': 'Lanterne à Esprit', 'palier': 22, 'voie': 'gratuit'},
    'dos:coquille_eveillee': {'nom': 'Coquille Éveillée', 'palier': 25, 'voie': 'premium'},
    'trainee:ecume_d_aurore': {'nom': "Écume d'Aurore", 'palier': 30, 'voie': 'premium'},
    'pioche:reveil_matin': {'nom': 'Réveil-Matin', 'palier': 32, 'voie': 'gratuit'},
    'chapeau:masque_esprit_ancien': {'nom': "Masque de l'Esprit Ancien", 'palier': 35, 'voie': 'premium'},
    'deltaplane:raie_des_profondeurs': {'nom': 'Raie des Profondeurs', 'palier': 40, 'voie': 'premium'},
    'trainee:bulles_de_lagon': {'nom': 'Bulles de Lagon', 'palier': 42, 'voie': 'gratuit'},
    'emote:reveil_de_l_ile': {'nom': "Réveil de l'Île", 'palier': 45, 'voie': 'premium'},
    'tenue:gardien_du_grand_reveil': {'nom': 'Gardien du Grand Réveil', 'palier': 50, 'voie': 'premium'},
}

# ---------------------------------------------------------------- paliers (plan § 1.4) et récompenses (plan § 2.1)
# XP pour atteindre chaque palier depuis le précédent : palier 1 offert, 2 à 10 = 400, 11 à 30 = 600, 31 à 50 = 750.
PALIERS = [0] + [400] * 9 + [600] * 20 + [750] * 20
XP_TOTAL = {}
for _p, _x in enumerate(PALIERS, start=1):
    XP_TOTAL[_p] = (XP_TOTAL[_p - 1] if _p > 1 else 0) + _x
XP_FIN = XP_TOTAL[NB_PALIERS]  # 30 600


def _objet_du_palier(p, voie):
    return [c for c, o in OBJETS_PASSE.items() if o['palier'] == p and o['voie'] == voie]


def _recompense_gratuite(p):
    """Règle du plan § 2.1 (voie Gratuite)."""
    objets = _objet_du_palier(p, 'gratuit')
    if objets:
        return {'objets': objets}
    if p % 10 == 5:
        return {'gemmes': 8}
    if p == 50:
        return {'pieces': 500, 'eclats': 100}
    if p % 10 == 0:
        return {'pieces': 300}
    return {'eclats': 40} if p % 2 else {'pieces': 100}


def _recompense_premium(p):
    """Règle du plan § 2.1 (voie Premium)."""
    objets = _objet_du_palier(p, 'premium')
    if objets:
        return {'objets': objets}
    if p % 5 == 4:
        return {'gemmes': 10}
    if p in (10, 20):
        return {'pieces': 500}
    return ({'pieces': 250}, {'eclats': 80}, {'pieces': 150})[p % 3]


RECOMPENSES = {p: {'gratuit': _recompense_gratuite(p), 'premium': _recompense_premium(p)} for p in range(1, NB_PALIERS + 1)}


def xp_du_palier(p):
    """XP totale pour atteindre ce palier (1 à 50, puis 51 à 65 pour les paliers bonus)."""
    if p <= NB_PALIERS:
        return XP_TOTAL[p]
    return XP_FIN + (p - NB_PALIERS) * XP_PALIER_BONUS


def palier_de(xp):
    """Palier atteint (1 à 50) avec cette XP."""
    p = 1
    while p < NB_PALIERS and XP_TOTAL[p + 1] <= xp:
        p += 1
    return p


def nb_paliers_bonus(xp, cfg):
    if not cfg['paliers_bonus'] or xp < XP_FIN:
        return 0
    return min(MAX_PALIERS_BONUS, (xp - XP_FIN) // XP_PALIER_BONUS)


def recompense(p, voie):
    """Contenu d'un palier et d'une voie (copie), ou None (un palier bonus n'a pas de voie Premium)."""
    if p > NB_PALIERS:
        return dict(RECOMPENSE_BONUS) if voie == 'gratuit' and p <= NB_PALIERS + MAX_PALIERS_BONUS else None
    r = RECOMPENSES.get(p, {}).get(voie)
    return json.loads(json.dumps(r)) if r is not None else None


def paliers_atteints(xp, cfg):
    return list(range(1, palier_de(xp) + 1)) + [NB_PALIERS + i for i in range(1, nb_paliers_bonus(xp, cfg) + 1)]


# ---------------------------------------------------------------- outils
def maintenant():
    return api.maintenant()  # toujours l'heure du SERVEUR, lue au moment de l'appel (les tests la remplacent)


def heure_paris(an, mois, jour, h=0, mi=0, s=0):
    """Une date et une heure « sur la pendule de Paris » → secondes depuis 1970 (même formule que gestion.heure_paris)."""
    t = calendar.timegm((an, mois, jour, h, mi, s))
    return t - gestion.decalage_paris(t - 3600)


def jour_paris(t):
    """Le jour de Paris (AAAA-MM-JJ) de cette heure : la clé des gemmes du jour et des plafonds d'XP."""
    return time.strftime('%Y-%m-%d', time.gmtime(t + gestion.decalage_paris(t)))


def _date_de(jour):
    a, m, j = (int(x) for x in jour.split('-'))
    return datetime.date(a, m, j)


def debut_jour_paris(t):
    d = _date_de(jour_paris(t))
    return heure_paris(d.year, d.month, d.day)


def minuit_suivant(t):
    """Prochain minuit de Paris (le 28 mars 2027 n'a que 23 heures : passage à l'heure d'été)."""
    d = _date_de(jour_paris(t)) + datetime.timedelta(days=1)
    return heure_paris(d.year, d.month, d.day)


def debut_semaine_paris(t):
    """Lundi 00:00 (heure de Paris) de la semaine de cette heure (pour les plafonds par semaine des tournois)."""
    d = _date_de(jour_paris(t))
    d -= datetime.timedelta(days=d.weekday())
    return heure_paris(d.year, d.month, d.day)


def texte_paris(t):
    """« 2027-01-04 00:00 » (heure de Paris) : pour le panel."""
    return time.strftime('%Y-%m-%d %H:%M', time.gmtime(t + gestion.decalage_paris(t)))


def date_texte(t):
    """« 4 janvier », « 1er mars », « 6 janvier à 18 h 30 » (heure de Paris) : pour les messages des joueurs."""
    g = time.gmtime(t + gestion.decalage_paris(t))
    jour = '1er' if g.tm_mday == 1 else str(g.tm_mday)
    texte = f'{jour} {MOIS[g.tm_mon - 1]}'
    if g.tm_hour or g.tm_min:
        texte += f' à {g.tm_hour} h' + (f' {g.tm_min:02d}' if g.tm_min else '')
    return texte


def reglages(db):
    """Réglages du panel (clé « passe_royal » de reglages_jeu), seulement les clés connues et du bon type."""
    r = dict(REGLAGES_DEFAUT)
    lu = api.lire_reglage(db, 'passe_royal')
    if isinstance(lu, dict):
        for k, v in lu.items():
            if k in r and type(v) is type(r[k]):
                r[k] = v
    return r


def recuperable_jusqu_a(cfg):
    return cfg['fin'] + cfg['recuperation_jours'] * 86400


def etat_saison(cfg, t):
    """bientot | ouvert | recuperation | fini | arrete."""
    if not cfg['actif']:
        return 'arrete'
    if t < cfg['debut']:
        return 'bientot'
    if t <= cfg['fin']:
        return 'ouvert'
    if t <= recuperable_jusqu_a(cfg):
        return 'recuperation'
    return 'fini'


def _enregistrer_permissions():
    for perm, roles in PERMISSIONS.items():
        api.PERMISSIONS.setdefault(perm, set(roles))


def _session(req, db, ecriture=False, permission=None):
    _enregistrer_permissions()  # (au cas où : sans elles, api.session_admin ne connaîtrait pas ces permissions)
    return api.session_admin(req, db, ecriture=ecriture, permission=permission)


@contextlib.contextmanager
def transaction(db):
    """BEGIN IMMEDIATE (verrou d'écriture tout de suite) … COMMIT, ou ROLLBACK si quoi que ce soit échoue."""
    db.execute('BEGIN IMMEDIATE')
    try:
        yield db
    except BaseException:
        if db.in_transaction:
            db.execute('ROLLBACK')
        raise
    db.execute('COMMIT')


def _charger(texte, defaut):
    try:
        v = json.loads(texte) if texte else defaut
        return v if isinstance(v, type(defaut)) else defaut
    except ValueError:
        return defaut


# ---------------------------------------------------------------- tables
TABLES = ('gemmes', 'gemmes_mouvements', 'gemmes_jour', 'passe_joueurs', 'passe_xp', 'passe_recompenses')
_verrou_tables = threading.Lock()


def _instructions(sql):
    return [i.strip() for i in sql.split(';') if i.strip()]


def init(db):
    """Crée les tables (idempotent). Une instruction à la fois : marche aussi DANS une transaction déjà ouverte
    (executescript ferait un COMMIT caché de la transaction de l'appelant)."""
    for instruction in _instructions(SCHEMA):
        db.execute(instruction)


def assurer_tables(db):
    """Les tables existent-elles ? (lecture très rapide de sqlite_master à chaque fois, pas de cache : après la
    restauration d'une vieille sauvegarde, elles peuvent avoir disparu sans que le processus redémarre.)"""
    marques = ','.join('?' * len(TABLES))
    if db.execute(f"SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ({marques})", TABLES).fetchone()[0] < len(TABLES):
        with _verrou_tables:
            init(db)


# ================================================================ gemmes : fonctions pour les autres modules
def solde_gemmes(db, joueur_id):
    """Solde de gemmes du joueur (0 s'il n'en a jamais eu)."""
    assurer_tables(db)
    l = db.execute('SELECT solde FROM gemmes WHERE joueur_id=?', (joueur_id,)).fetchone()
    return l[0] if l else 0


def crediter_gemmes(db, joueur_id, delta, motif, ref, details=None, admin_id=None):
    """Ajoute (delta > 0) ou retire (delta < 0) des gemmes, UNE seule fois pour une même ref. Renvoie le nouveau solde.

    À appeler DANS la transaction de l'appelant (BEGIN IMMEDIATE déjà fait) : sinon RuntimeError (erreur de code).
    - ref = texte unique de 1 à 120 caractères [A-Za-z0-9:_.-] : un 2e appel avec la même ref ne fait RIEN et renvoie le
      solde actuel (même si delta est différent) ; la même ref pour un AUTRE joueur = RuntimeError (erreur de code) ;
    - solde qui deviendrait négatif → api.Erreur(409, 'Pas assez de gemmes.') (rien n'est écrit) ;
    - solde au-dessus de 100 000 → api.Erreur(409, 'Réserve de gemmes pleine.') (rien n'est écrit) ;
    - chaque mouvement est écrit dans gemmes_mouvements (qui, combien, pourquoi, solde après).
    Trois barrières contre les doublons et les soldes négatifs : la vérification ici, la contrainte UNIQUE de
    gemmes_mouvements.ref et la contrainte CHECK (solde >= 0) de la table gemmes."""
    if not db.in_transaction:
        raise RuntimeError('crediter_gemmes : à appeler dans une transaction (BEGIN IMMEDIATE)')
    if isinstance(delta, bool) or not isinstance(delta, int) or delta == 0 or abs(delta) > SOLDE_MAX:
        raise RuntimeError(f'crediter_gemmes : delta refusé ({delta!r})')
    if motif not in MOTIFS:
        raise RuntimeError(f'crediter_gemmes : motif inconnu ({motif!r})')
    if not isinstance(ref, str) or not RE_REF.fullmatch(ref):
        raise RuntimeError(f'crediter_gemmes : ref refusée ({ref!r})')
    if not isinstance(joueur_id, str) or not RE_JOUEUR.fullmatch(joueur_id):
        raise RuntimeError('crediter_gemmes : identifiant de joueur refusé')
    assurer_tables(db)
    deja = db.execute('SELECT joueur_id FROM gemmes_mouvements WHERE ref=?', (ref,)).fetchone()
    if deja:
        if deja[0] != joueur_id:
            raise RuntimeError(f'crediter_gemmes : la ref {ref!r} a déjà servi pour un autre joueur')
        return solde_gemmes(db, joueur_id)
    solde = solde_gemmes(db, joueur_id)
    nouveau = solde + delta
    if nouveau < 0:
        raise api.Erreur(409, 'Pas assez de gemmes.')
    if nouveau > SOLDE_MAX:
        raise api.Erreur(409, 'Réserve de gemmes pleine.')
    t = maintenant()
    texte = json.dumps(details, ensure_ascii=False)[:1000] if details is not None else None
    db.execute("""INSERT INTO gemmes_mouvements(ref, joueur_id, delta, solde_apres, motif, details, admin_id, cree_le)
        VALUES (?,?,?,?,?,?,?,?)""", (ref, joueur_id, delta, nouveau, motif, texte, admin_id, t))
    gagnes, depenses = max(delta, 0), max(-delta, 0)
    if not db.execute('UPDATE gemmes SET solde=solde+?, gagnes=gagnes+?, depenses=depenses+?, maj_le=? WHERE joueur_id=?',
                      (delta, gagnes, depenses, t, joueur_id)).rowcount:
        db.execute('INSERT INTO gemmes(joueur_id, solde, gagnes, depenses, maj_le) VALUES (?,?,?,?,?)',
                   (joueur_id, delta, gagnes, depenses, t))
    return nouveau


def mouvement_existe(db, ref):
    assurer_tables(db)
    return db.execute('SELECT 1 FROM gemmes_mouvements WHERE ref=?', (ref,)).fetchone() is not None


def gemmes_gagnees_depuis(db, joueur_id, motif, depuis):
    """Somme des gemmes GAGNÉES (delta > 0) pour ce motif depuis cette heure (plafonds des tournois : 60 par jour,
    200 par semaine ; utiliser debut_jour_paris(t) et debut_semaine_paris(t))."""
    assurer_tables(db)
    return db.execute('SELECT COALESCE(SUM(delta), 0) FROM gemmes_mouvements WHERE joueur_id=? AND motif=? AND delta>0 AND cree_le>=?',
                      (joueur_id, motif, depuis)).fetchone()[0]


# ================================================================ XP de passe
def _assurer_joueur_passe(db, joueur_id, t):
    db.execute('INSERT OR IGNORE INTO passe_joueurs(saison, joueur_id, xp, premium, curseur, maj_le) VALUES (?,?,0,0,0,?)',
               (SAISON_PASSE, joueur_id, t))


def _ligne_passe(db, joueur_id):
    return db.execute('SELECT * FROM passe_joueurs WHERE saison=? AND joueur_id=?', (SAISON_PASSE, joueur_id)).fetchone()


def ajouter_xp(db, joueur_id, xp, source, ref, raison=None):
    """XP de passe donnée par un autre module (tournois). Renvoie l'XP VRAIMENT ajoutée (0 si la ref a déjà servi, si le
    passe n'est pas ouvert ou si le plafond du jour est atteint).

    À appeler DANS la transaction de l'appelant. source = 'tournoi' (plafond « xp_tournoi_max_jour » par jour de Paris,
    à part du plafond des parties) ou 'correction' (staff, sans plafond). ref = clé unique, ex.
    'tournoi:<tournoi_id>:<match_id>:<manche>:<joueur_id>' : une fois écrite (même à 0 XP), elle ne donne plus jamais rien."""
    if not db.in_transaction:
        raise RuntimeError('ajouter_xp : à appeler dans une transaction (BEGIN IMMEDIATE)')
    if isinstance(xp, bool) or not isinstance(xp, int) or not 0 < xp <= 5000:
        raise RuntimeError(f'ajouter_xp : xp refusée ({xp!r})')
    if source not in ('tournoi', 'correction'):
        raise RuntimeError(f'ajouter_xp : source refusée ({source!r})')
    if not isinstance(ref, str) or not RE_REF.fullmatch(ref):
        raise RuntimeError(f'ajouter_xp : ref refusée ({ref!r})')
    if not isinstance(joueur_id, str) or not RE_JOUEUR.fullmatch(joueur_id):
        raise RuntimeError('ajouter_xp : identifiant de joueur refusé')
    assurer_tables(db)
    if db.execute('SELECT 1 FROM passe_xp WHERE ref=?', (ref,)).fetchone():
        return 0
    cfg = reglages(db)
    t = maintenant()
    if not cfg['actif'] or not cfg['debut'] <= t <= cfg['fin']:
        return 0
    jour = jour_paris(t)
    donne = xp
    if source == 'tournoi':
        deja = db.execute("SELECT COALESCE(SUM(xp), 0) FROM passe_xp WHERE saison=? AND joueur_id=? AND jour=? AND source='tournoi'",
                          (SAISON_PASSE, joueur_id, jour)).fetchone()[0]
        donne = max(0, min(xp, cfg['xp_tournoi_max_jour'] - deja))
    if donne < xp:
        raison = 'plafond du jour' if donne == 0 else 'plafond du jour (raboté)'
    db.execute('INSERT INTO passe_xp(ref, saison, joueur_id, jour, source, xp, raison, cree_le) VALUES (?,?,?,?,?,?,?,?)',
               (ref, SAISON_PASSE, joueur_id, jour, source, donne, (str(raison)[:80] if raison else None), t))
    _assurer_joueur_passe(db, joueur_id, t)
    if donne:
        db.execute('UPDATE passe_joueurs SET xp=xp+?, maj_le=? WHERE saison=? AND joueur_id=?', (donne, t, SAISON_PASSE, joueur_id))
    return donne


def xp_donnee(db, joueur_id, prefixe_ref):
    """XP de passe VRAIMENT donnée à ce joueur par les refs qui commencent par prefixe_ref (ex. 'tournoi:12:'), en
    lecture seule. 0 si rien n'a été donné (passe fermé, plafond du jour, réglage éteint chez l'appelant…)."""
    if not isinstance(prefixe_ref, str) or not prefixe_ref or not isinstance(joueur_id, str):
        return 0
    assurer_tables(db)
    return int(db.execute("SELECT COALESCE(SUM(xp), 0) FROM passe_xp WHERE joueur_id=? AND substr(ref, 1, ?)=?",
                          (joueur_id, len(prefixe_ref), prefixe_ref)).fetchone()[0] or 0)


def xp_de_partie(p, precedente, comptees_du_jour):
    """XP d'une partie (plan § 1.2, règles dans l'ordre, la première qui s'applique gagne) → (xp, raison)."""
    duree, kills = p['duree'] or 0, p['kills'] or 0
    place, nb = p['place'] or 0, p['nb_joueurs'] or 0
    if p['mode'] == 'entrainement':
        return 0, 'entraînement'
    if duree < DUREE_MIN:
        return 0, 'partie trop courte'
    if precedente is not None and p['cree_le'] - precedente < 0.8 * min(duree, 1800):
        return 0, "en même temps qu'une autre partie"
    if comptees_du_jour >= PARTIES_MAX_JOUR:
        return 0, f'plus de {PARTIES_MAX_JOUR} parties aujourd\'hui'
    if place == 1 and nb >= 2:
        placement = 80
    elif 1 <= place <= 3 and nb >= 4:
        placement = 40
    elif 1 <= place <= 10 and nb >= 12:
        placement = 20
    else:
        placement = 0
    return min(XP_PARTIE_MAX, 40 + 8 * min(kills, 12) + placement + 6 * (min(duree, 900) // 60)), None


def traiter_parties(db, joueur_id, t, cfg=None):
    """Compte l'XP des parties que le serveur a déjà enregistrées (table « parties », remplie par POST /api/parties) et
    pas encore comptées. À appeler DANS une transaction (BEGIN IMMEDIATE). Une ligne passe_xp par partie, même à 0 XP
    (avec sa raison) : une partie n'est jamais lue deux fois. Renvoie la liste des nouvelles parties comptées."""
    if not db.in_transaction:
        raise RuntimeError('traiter_parties : à appeler dans une transaction (BEGIN IMMEDIATE)')
    cfg = cfg or reglages(db)
    _assurer_joueur_passe(db, joueur_id, t)
    pj = _ligne_passe(db, joueur_id)
    bas, haut = max(cfg['debut'], pj['curseur'] - MARGE_CURSEUR), min(cfg['fin'], t)
    if haut < bas:
        return []
    parties = db.execute("""SELECT partie_id, cree_le, mode, nb_joueurs, place, kills, duree FROM parties p
        WHERE p.joueur_id=? AND p.cree_le>=? AND p.cree_le<=?
        AND NOT EXISTS (SELECT 1 FROM passe_xp x WHERE x.ref = 'partie:' || p.partie_id || ':' || p.joueur_id)
        ORDER BY p.cree_le, p.partie_id LIMIT ?""", (joueur_id, bas, haut, PARTIES_PAR_LECTURE)).fetchall()
    if not parties:
        return []
    precedente = db.execute("SELECT MAX(cree_le) FROM passe_xp WHERE saison=? AND joueur_id=? AND source='partie' AND xp>0",
                            (SAISON_PASSE, joueur_id)).fetchone()[0]
    jours = {}

    def du_jour(jour):
        if jour not in jours:
            l = db.execute("""SELECT COALESCE(SUM(xp), 0), COALESCE(SUM(source='partie' AND xp>0), 0) FROM passe_xp
                WHERE saison=? AND joueur_id=? AND jour=? AND source IN ('partie', 'bonus')""", (SAISON_PASSE, joueur_id, jour)).fetchone()
            jours[jour] = {'xp': l[0], 'parties': l[1]}
        return jours[jour]

    nouvelles, total, curseur = [], 0, pj['curseur']
    for p in parties:
        jour = jour_paris(p['cree_le'])
        etat = du_jour(jour)
        brut, raison = xp_de_partie(p, precedente, etat['parties'])
        donne = bonus = 0
        if brut:
            donne = max(0, min(brut, cfg['xp_max_jour'] - etat['xp']))
            if donne < brut:
                raison = 'plafond du jour' if donne == 0 else 'plafond du jour (raboté)'
        db.execute("INSERT INTO passe_xp(ref, saison, joueur_id, jour, source, xp, raison, cree_le) VALUES (?,?,?,?,'partie',?,?,?)",
                   (f"partie:{p['partie_id']}:{joueur_id}", SAISON_PASSE, joueur_id, jour, donne, raison, p['cree_le']))
        if donne:
            precedente = p['cree_le']
            etat['parties'] += 1
            etat['xp'] += donne
            ref_bonus = f'premiere:{jour}:{joueur_id}'
            if not db.execute('SELECT 1 FROM passe_xp WHERE ref=?', (ref_bonus,)).fetchone():
                bonus = max(0, min(XP_PREMIERE_PARTIE, cfg['xp_max_jour'] - etat['xp']))
                db.execute("INSERT INTO passe_xp(ref, saison, joueur_id, jour, source, xp, raison, cree_le) VALUES (?,?,?,?,'bonus',?,?,?)",
                           (ref_bonus, SAISON_PASSE, joueur_id, jour, bonus, None if bonus == XP_PREMIERE_PARTIE else 'plafond du jour', p['cree_le']))
                etat['xp'] += bonus
        total += donne + bonus
        curseur = max(curseur, p['cree_le'])
        nouvelles.append({'partie_id': p['partie_id'], 'xp': donne + bonus, 'bonus': bonus, 'raison': raison, 'jour': jour})
    db.execute('UPDATE passe_joueurs SET xp=xp+?, curseur=?, maj_le=? WHERE saison=? AND joueur_id=?',
               (total, curseur, t, SAISON_PASSE, joueur_id))
    return nouvelles


# ================================================================ état du passe pour un joueur
def _recues(db, joueur_id):
    return {(l['palier'], l['voie']): l for l in db.execute(
        'SELECT palier, voie, contenu, cadeau_id, recue_le FROM passe_recompenses WHERE saison=? AND joueur_id=?', (SAISON_PASSE, joueur_id))}


def _a_recuperer(xp, premium, recues, cfg, etat):
    if etat not in ('ouvert', 'recuperation'):
        return []
    liste = []
    for p in paliers_atteints(xp, cfg):
        if (p, 'gratuit') not in recues:
            liste.append({'palier': p, 'voie': 'gratuit'})
        if premium and p <= NB_PALIERS and (p, 'premium') not in recues:
            liste.append({'palier': p, 'voie': 'premium'})
    return liste


def _objets_obtenus(recues, db=None, joueur_id=None):
    objets = []
    for l in recues.values():
        for o in _charger(l['contenu'], {}).get('objets') or []:
            if isinstance(o, str) and o in OBJETS_PASSE and o not in objets:
                objets.append(o)
    # Accueil A (correctif du 29 déc. 2026) : un objet du passe reçu dans un cadeau ouvert (cadeau du staff, code) compte
    # aussi : le jeu retire de son casier les objets du passe que cette liste ne contient pas
    if db is not None and joueur_id:
        for o in gestion.exclusifs_recus_en_cadeau(db, joueur_id, OBJETS_PASSE):
            if o not in objets:
                objets.append(o)
    return objets


def _gemmes_du_jour(db, joueur_id, t, cfg):
    l = db.execute('SELECT gemmes FROM gemmes_jour WHERE joueur_id=? AND jour=?', (joueur_id, jour_paris(t))).fetchone()
    return {'actif': cfg['gemmes_jour'], 'pris': bool(l), 'gemmes': l['gemmes'] if l else None, 'prochain': minuit_suivant(t)}


def etat_joueur(db, joueur_id, t, cfg, nouvelles=()):
    """Tout ce que la page du passe affiche (réponse de POST /api/passe)."""
    pj = _ligne_passe(db, joueur_id)
    xp = pj['xp'] if pj else 0
    premium = bool(pj and pj['premium'])
    etat = etat_saison(cfg, t)
    recues = _recues(db, joueur_id)
    palier = palier_de(xp)
    bonus = nb_paliers_bonus(xp, cfg)
    if palier < NB_PALIERS:
        dans, pour = xp - XP_TOTAL[palier], XP_TOTAL[palier + 1] - XP_TOTAL[palier]
    elif cfg['paliers_bonus'] and bonus < MAX_PALIERS_BONUS:
        dans, pour = xp - xp_du_palier(NB_PALIERS + bonus), XP_PALIER_BONUS
    else:
        dans, pour = xp - XP_FIN, None
    jour = jour_paris(t)
    auj = db.execute("""SELECT COALESCE(SUM(CASE WHEN source IN ('partie', 'bonus') THEN xp END), 0),
        COALESCE(SUM(source='partie' AND xp>0), 0), COALESCE(SUM(CASE WHEN source='tournoi' THEN xp END), 0)
        FROM passe_xp WHERE saison=? AND joueur_id=? AND jour=?""", (SAISON_PASSE, joueur_id, jour)).fetchone()
    paliers = []
    for p in range(1, NB_PALIERS + 1):
        paliers.append({'palier': p, 'xp': XP_TOTAL[p],
                        'gratuit': {**recompense(p, 'gratuit'), 'recu': (p, 'gratuit') in recues},
                        'premium': {**recompense(p, 'premium'), 'recu': (p, 'premium') in recues}})
    return {
        'maintenant': t, 'saison': SAISON_PASSE, 'nom': NOM_SAISON, 'etat': etat,
        'debut': cfg['debut'], 'fin': cfg['fin'], 'recuperable_jusqu_a': recuperable_jusqu_a(cfg),
        'xp': xp, 'palier': palier, 'xp_dans_palier': dans, 'xp_pour_suivant': pour,
        'premium': premium, 'prix_premium': cfg['prix_premium'], 'gemmes': solde_gemmes(db, joueur_id),
        'gemmes_jour': _gemmes_du_jour(db, joueur_id, t, cfg),
        'aujourdhui': {'jour': jour, 'xp': auj[0], 'max': cfg['xp_max_jour'], 'parties': auj[1],
                       'xp_tournoi': auj[2], 'max_tournoi': cfg['xp_tournoi_max_jour']},
        'nouvelles': [{k: v for k, v in n.items() if k != 'jour'} for n in nouvelles],
        'a_recuperer': _a_recuperer(xp, premium, recues, cfg, etat),
        'paliers': paliers,
        'objets_obtenus': _objets_obtenus(recues, db, joueur_id),
        'noms_objets': {c: o['nom'] for c, o in OBJETS_PASSE.items()},
        'bonus': {'actif': cfg['paliers_bonus'], 'paliers': bonus, 'max': MAX_PALIERS_BONUS, 'recompense': dict(RECOMPENSE_BONUS),
                  'recus': sum(1 for (p, v) in recues if p > NB_PALIERS),
                  'xp_prochain': xp_du_palier(NB_PALIERS + bonus + 1) if cfg['paliers_bonus'] and bonus < MAX_PALIERS_BONUS else None},
    }


# ================================================================ routes du joueur
def api_passe(req, db):
    """État complet du passe ; compte d'abord l'XP des nouvelles parties (le jeu n'envoie rien de plus que d'habitude)."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)                                         # 1. jeton (au moment de la requête)
    if not api.limite(db, 'passe:' + jid, 60, 600):                              # 2. limite
        raise api.Erreur(429, 'Doucement ! Réessaie dans quelques minutes.')
    assurer_tables(db)
    cfg = reglages(db)                                                           # 3. réglages
    t = maintenant()
    nouvelles = []
    if cfg['actif'] and cfg['debut'] <= t:                                       # 4. XP des nouvelles parties
        with transaction(db):
            nouvelles = traiter_parties(db, jid, t, cfg)
    api.joueur_vu(db, jid)
    return 200, etat_joueur(db, jid, t, cfg, nouvelles)                          # 5. réponse


def _verifier_ouvert(cfg, t, pour_recuperer):
    if not cfg['actif']:
        raise api.Erreur(403, 'Le Passe Royal est arrêté pour le moment.')
    if t < cfg['debut']:
        raise api.Erreur(409, f"Le Passe Royal ouvre le {date_texte(cfg['debut'])}.")
    if pour_recuperer and t > recuperable_jusqu_a(cfg):
        raise api.Erreur(410, f'Le Passe Royal de la saison {SAISON_PASSE} est terminé.')
    if not pour_recuperer and t > cfg['fin']:
        raise api.Erreur(410, f'Le Passe Royal de la saison {SAISON_PASSE} est terminé : garde tes gemmes pour la saison {SAISON_PASSE + 1}.')


def _texte_contenu(pieces, objets, eclats, gemmes):
    morceaux = []
    if pieces:
        morceaux.append(f'{pieces} pièces')
    if objets:
        morceaux.append('1 objet exclusif' if objets == 1 else f'{objets} objets exclusifs')
    if eclats:
        morceaux.append(f"{eclats} éclats d'esprit")
    if gemmes:
        morceaux.append(f'{gemmes} gemmes')
    if not morceaux:
        return 'rien'
    return morceaux[0] if len(morceaux) == 1 else ', '.join(morceaux[:-1]) + ' et ' + morceaux[-1]


def _titre_cadeau(livres):
    normaux = sorted({e[0] for e in livres if e[0] <= NB_PALIERS})
    bonus = sorted({e[0] for e in livres if e[0] > NB_PALIERS})
    morceaux = []
    if normaux:
        morceaux.append(f'palier {normaux[0]}' if len(normaux) == 1 else f'paliers {normaux[0]} à {normaux[-1]}')
    if bonus:
        morceaux.append('1 palier bonus' if len(bonus) == 1 else f'{len(bonus)} paliers bonus')
    return 'Passe Royal : ' + ' + '.join(morceaux)


def _entree_cadeau(db, cid, jid):
    l = db.execute('SELECT c.*, r.recu_le, r.ouvert_le FROM cadeaux_recus r JOIN cadeaux c ON c.id=r.cadeau_id WHERE r.cadeau_id=? AND r.joueur_id=?',
                   (cid, jid)).fetchone()
    return gestion.entree_boite(l) if l else None


def api_passe_recuperer(req, db):
    """Récupère TOUS les paliers atteints pas encore reçus (voie Premium seulement si le Premium est débloqué), dont tous
    les objets sont connus du jeu (liste « connus »). Un seul cadeau déjà ouvert (pièces + objets) dans la boîte ;
    éclats et gemmes ajoutés directement par le serveur. Chaque palier et chaque voie : une seule fois, pour toujours."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)                                         # 1.
    if not api.limite(db, 'passe:recup:' + jid, 20, 600):                        # 2.
        raise api.Erreur(429, 'Doucement ! Réessaie dans quelques minutes.')
    if api.sanction_active(db, jid, ('cadeaux', 'suspension')):                  # 3.
        raise api.Erreur(403, 'Ton compte ne peut pas recevoir de récompenses pour le moment.')
    assurer_tables(db)
    cfg = reglages(db)
    t = maintenant()
    _verifier_ouvert(cfg, t, pour_recuperer=True)                                # 4.
    brut = d.get('connus')                                                       # 5. objets que ce jeu connaît
    connus = {c for c in (brut[:40] if isinstance(brut, list) else []) if isinstance(c, str) and c in OBJETS_PASSE}
    recus, en_attente, cid = [], [], None
    total = {'pieces': 0, 'eclats': 0, 'gemmes': 0, 'objets': []}
    try:
        with transaction(db):                                                    # 6.
            traiter_parties(db, jid, t, cfg)
            pj = _ligne_passe(db, jid)
            recues = _recues(db, jid)
            a_livrer = []
            for e in _a_recuperer(pj['xp'], bool(pj['premium']), recues, cfg, etat_saison(cfg, t)):
                contenu = recompense(e['palier'], e['voie'])
                manquants = [o for o in contenu.get('objets', []) if o not in connus]
                if manquants:
                    en_attente.append({**e, 'objets_manquants': manquants})
                else:
                    a_livrer.append((e['palier'], e['voie'], contenu))
            if a_livrer:                                                         # 7.
                for _, _, c in a_livrer:
                    for k in ('pieces', 'eclats', 'gemmes'):
                        total[k] += c.get(k, 0)
                    total['objets'] += [o for o in c.get('objets', []) if o not in total['objets']]
                message = (f"Récompenses du Passe Royal : {_texte_contenu(total['pieces'], len(total['objets']), total['eclats'], total['gemmes'])}."
                           + (' Les éclats et les gemmes sont déjà dans ta réserve.' if total['eclats'] or total['gemmes'] else ''))
                cid = db.execute("""INSERT INTO cadeaux(titre, message, pieces, objets, cible, joueur_id, actif, cree_le, expediteur, origine)
                    VALUES (?,?,?,?, 'joueur', ?, 1, ?, ?, 'passe')""", (_titre_cadeau(a_livrer), message[:200], total['pieces'],
                                                                        json.dumps(total['objets']), jid, t, EXPEDITEUR)).lastrowid
                # déjà ouvert : il va dans l'historique de la boîte (le jeu le rattrape tout seul si la réponse se perd)
                db.execute('INSERT INTO cadeaux_recus(cadeau_id, joueur_id, recu_le, ouvert_le) VALUES (?,?,?,?)', (cid, jid, t, t))
                if total['eclats']:  # même requête que le calendrier de Noël (le plafond du jour ne compte que les parties)
                    db.execute("""INSERT INTO eclats(joueur_id, solde, gagnes, maj_le) VALUES (?,?,?,?)
                        ON CONFLICT(joueur_id) DO UPDATE SET solde=solde+excluded.solde, gagnes=gagnes+excluded.gagnes, maj_le=excluded.maj_le""",
                               (jid, total['eclats'], total['eclats'], t))
                for palier, voie, contenu in a_livrer:
                    if contenu.get('gemmes'):
                        crediter_gemmes(db, jid, contenu['gemmes'], 'passe', f'passe:{SAISON_PASSE}:{jid}:{palier}:{voie}',
                                        details={'palier': palier, 'voie': voie})
                    db.execute('INSERT INTO passe_recompenses(saison, joueur_id, palier, voie, contenu, cadeau_id, recue_le) VALUES (?,?,?,?,?,?,?)',
                               (SAISON_PASSE, jid, palier, voie, json.dumps(contenu, ensure_ascii=False), cid, t))
                    recus.append({'palier': palier, 'voie': voie, 'contenu': contenu})
                gestion.archiver_si_fini(db, cid)                                # pas dans la liste des cadeaux du panel
    except sqlite3.IntegrityError:                                               # 8. deux demandes en même temps
        recus, cid, total = [], None, {'pieces': 0, 'eclats': 0, 'gemmes': 0, 'objets': []}
    api.joueur_vu(db, jid)
    reponse = {'cadeau': _entree_cadeau(db, cid, jid) if cid else None, 'recus': recus, 'eclats': total['eclats'],
               'gemmes_gagnees': total['gemmes'], 'solde_gemmes': solde_gemmes(db, jid), 'solde_eclats': gestion.solde_eclats(db, jid),
               'en_attente': en_attente, 'objets_obtenus': _objets_obtenus(_recues(db, jid), db, jid)}
    return (201 if recus else 200), reponse                                      # 9.


def api_passe_acheter(req, db):
    """Débloque la voie Premium contre des gemmes (jamais d'argent réel). Rétroactif : les récompenses Premium des paliers
    déjà atteints se récupèrent ensuite avec le bouton « Récupérer »."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)                                         # 1.
    if not api.limite(db, 'passe:achat:' + jid, 10, 600):                        # 2.
        raise api.Erreur(429, 'Doucement ! Réessaie dans quelques minutes.')
    if api.sanction_active(db, jid, ('suspension',)):                            # 3.
        raise api.Erreur(403, 'Ton compte est suspendu : impossible de débloquer le Premium pour le moment.')
    assurer_tables(db)
    cfg = reglages(db)
    t = maintenant()
    _verifier_ouvert(cfg, t, pour_recuperer=False)                               # 4.
    prix = d.get('prix')
    if isinstance(prix, bool) or not isinstance(prix, int) or prix != cfg['prix_premium']:  # 5. le prix affiché par le jeu
        raise api.Erreur(409, 'Le prix a changé : regarde le nouveau prix.')
    deja = False
    with transaction(db):                                                        # 6.
        _assurer_joueur_passe(db, jid, t)
        if _ligne_passe(db, jid)['premium']:
            deja = True
        else:
            solde = solde_gemmes(db, jid)
            if solde < prix:
                raise api.Erreur(409, f"Pas assez de gemmes : il t'en manque {prix - solde}.")
            # 1er achat : « premium:2:<joueur> » ; si le staff a retiré le Premium puis le joueur le rachète : « …:2 », « …:3 »
            base = f'premium:{SAISON_PASSE}:{jid}'
            n = db.execute("SELECT COUNT(*) FROM gemmes_mouvements WHERE joueur_id=? AND motif='achat_premium' AND (ref=? OR ref LIKE ?)",
                           (jid, base, base + ':%')).fetchone()[0]
            crediter_gemmes(db, jid, -prix, 'achat_premium', base if not n else f'{base}:{n + 1}', details={'prix': prix})  # 7.
            db.execute('UPDATE passe_joueurs SET premium=1, premium_le=?, maj_le=? WHERE saison=? AND joueur_id=?', (t, t, SAISON_PASSE, jid))  # 8.
    pj = _ligne_passe(db, jid)
    a_recup = [e for e in _a_recuperer(pj['xp'], True, _recues(db, jid), cfg, etat_saison(cfg, t)) if e['voie'] == 'premium']
    api.joueur_vu(db, jid)
    return (200 if deja else 201), {'premium': True, 'deja': deja, 'gemmes': solde_gemmes(db, jid), 'a_recuperer': a_recup}  # 9.


def tirer_gemmes_du_jour():
    """Tirage du SERVEUR : de 1 à 10, toutes les valeurs ont la même chance (moyenne 5,5)."""
    return 1 + secrets.randbelow(10)


def api_gemmes_jour(req, db):
    """Gemmes du jour : une fois par jour de Paris, le serveur tire un nombre entre 1 et 10."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)                                         # 1.
    if not api.limite(db, 'gemmes:jour:' + jid, 20, 3600):                       # 2.
        raise api.Erreur(429, 'Doucement ! Réessaie dans quelques minutes.')
    assurer_tables(db)
    cfg = reglages(db)
    if not cfg['gemmes_jour']:                                                   # 3.
        raise api.Erreur(403, 'Les gemmes du jour sont arrêtées pour le moment.')
    if api.sanction_active(db, jid, ('cadeaux', 'suspension')):                  # 4.
        raise api.Erreur(403, 'Ton compte ne peut pas recevoir de gemmes pour le moment.')
    t = maintenant()
    jour = jour_paris(t)                                                         # 5.
    gemmes = None
    try:
        with transaction(db):                                                    # 6.
            l = db.execute('SELECT gemmes FROM gemmes_jour WHERE joueur_id=? AND jour=?', (jid, jour)).fetchone()
            if not l:
                gemmes = tirer_gemmes_du_jour()                                  # 7.
                db.execute('INSERT INTO gemmes_jour(joueur_id, jour, gemmes, cree_le) VALUES (?,?,?,?)', (jid, jour, gemmes, t))
                crediter_gemmes(db, jid, gemmes, 'jour', f'jour:{jour}:{jid}')
    except sqlite3.IntegrityError:                                               # (deux demandes en même temps)
        gemmes = None
    api.joueur_vu(db, jid)
    if gemmes is None:
        l = db.execute('SELECT gemmes FROM gemmes_jour WHERE joueur_id=? AND jour=?', (jid, jour)).fetchone()
        return 200, {'deja': True, 'gemmes': l['gemmes'] if l else None, 'solde': solde_gemmes(db, jid), 'prochain': minuit_suivant(t),
                     'jour': jour, 'maintenant': t}
    return 201, {'deja': False, 'gemmes': gemmes, 'solde': solde_gemmes(db, jid), 'prochain': minuit_suivant(t), 'jour': jour, 'maintenant': t}  # 8.


def _mouvements(db, where, params, limite_, avec_admin=False):
    lignes = db.execute(f"""SELECT m.*, a.identifiant AS admin FROM gemmes_mouvements m LEFT JOIN admins a ON a.id=m.admin_id
        WHERE {where} ORDER BY m.id DESC LIMIT ?""", (*params, limite_)).fetchall()
    sortie = []
    for l in lignes:
        details = _charger(l['details'], {})
        e = {'id': l['id'], 'delta': l['delta'], 'solde_apres': l['solde_apres'], 'motif': l['motif'], 'texte': MOTIFS.get(l['motif'], l['motif']),
             'cree_le': l['cree_le'], 'raison': details.get('raison') if isinstance(details.get('raison'), str) else None}
        if avec_admin:
            e.update(joueur_id=l['joueur_id'], ref=l['ref'], details=details, admin=l['admin'])
        sortie.append(e)
    return sortie


def api_gemmes(req, db):
    """Solde de gemmes et les 20 derniers mouvements (pour l'en-tête du jeu et la page du passe)."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    if not api.limite(db, 'gemmes:' + jid, 60, 600):
        raise api.Erreur(429, 'Doucement ! Réessaie dans quelques minutes.')
    assurer_tables(db)
    l = db.execute('SELECT solde, gagnes, depenses FROM gemmes WHERE joueur_id=?', (jid,)).fetchone()
    return 200, {'solde': l['solde'] if l else 0, 'gagnes': l['gagnes'] if l else 0, 'depenses': l['depenses'] if l else 0,
                 'mouvements': _mouvements(db, 'm.joueur_id=?', (jid,), 20), 'maintenant': maintenant()}


# ================================================================ panel admin
def _entier_borne(v, mini, maxi, nom):
    if isinstance(v, bool):
        v = None
    elif isinstance(v, str) and re.fullmatch(r'\s*-?\d{1,9}\s*', v):
        v = int(v)
    if not isinstance(v, int) or not mini <= v <= maxi:
        raise api.Erreur(400, f'{nom} : un nombre entier entre {mini} et {maxi}.')
    return v


def lire_date(v, nom, fin=False):
    """Une date du panel : secondes depuis 1970, ou « AAAA-MM-JJ », « AAAA-MM-JJ HH:MM[:SS] » (heure de Paris).
    fin=True (fin du passe) : sans secondes, c'est la FIN de la minute (« 23:59 » = 23:59:59), et un jour seul = 23:59:59
    (le panel affiche les dates à la minute : enregistrer « 23:59 » ne doit pas avancer la fin d'une minute)."""
    if isinstance(v, int) and not isinstance(v, bool) and 1700000000 <= v <= 2200000000:
        return v
    if isinstance(v, str):
        m = re.fullmatch(r'\s*(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?\s*', v)
        if m:
            a, mo, j, h, mi, s = (int(x) if x else 0 for x in m.groups())
            if fin and m.group(6) is None:
                if m.group(4) is None:
                    h, mi = 23, 59
                s = 59
            try:
                datetime.datetime(a, mo, j, h, mi, s)
            except ValueError:
                m = None
            if m and 2026 <= a <= 2035:
                return heure_paris(a, mo, j, h, mi, s)
    raise api.Erreur(400, f'Date « {nom} » : écris-la comme 2027-01-04 00:00 (heure de Paris).')


def _stats(db, t, cfg):
    s = SAISON_PASSE
    jour = jour_paris(t)
    debut_j = debut_jour_paris(t)
    xps = [l[0] for l in db.execute('SELECT xp FROM passe_joueurs WHERE saison=?', (s,))]
    repartition = [0] * NB_PALIERS
    for x in xps:
        repartition[palier_de(x) - 1] += 1
    commence = [x for x in xps if x > 0]

    def par_motif(depuis):
        return {l['motif']: l['n'] for l in db.execute(
            'SELECT motif, SUM(delta) AS n FROM gemmes_mouvements WHERE delta>0 AND cree_le>=? GROUP BY motif', (depuis,))}
    gj = db.execute('SELECT COUNT(*), AVG(gemmes) FROM gemmes_jour WHERE jour=?', (jour,)).fetchone()
    gj30 = db.execute('SELECT COUNT(*), AVG(gemmes) FROM gemmes_jour WHERE cree_le>=?', (t - 30 * 86400,)).fetchone()
    distribution = {str(n): 0 for n in range(1, 11)}
    for l in db.execute('SELECT gemmes, COUNT(*) AS n FROM gemmes_jour WHERE cree_le>=? GROUP BY gemmes', (t - 30 * 86400,)):
        distribution[str(l['gemmes'])] = l['n']
    au_plafond = db.execute("""SELECT COUNT(*) FROM (SELECT joueur_id FROM passe_xp WHERE saison=? AND jour=? AND source IN ('partie', 'bonus')
        GROUP BY joueur_id HAVING SUM(xp) >= ?)""", (s, jour, cfg['xp_max_jour'])).fetchone()[0]
    return {
        'joueurs': len(commence), 'premium': db.execute('SELECT COUNT(*) FROM passe_joueurs WHERE saison=? AND premium=1', (s,)).fetchone()[0],
        'xp_moyenne': round(sum(commence) / len(commence)) if commence else 0,
        'palier_moyen': round(sum(palier_de(x) for x in commence) / len(commence), 1) if commence else 0,
        'repartition_paliers': repartition,
        'paliers_bonus': sum(1 for x in xps if nb_paliers_bonus(x, cfg)),
        'gemmes_en_circulation': db.execute('SELECT COALESCE(SUM(solde), 0) FROM gemmes').fetchone()[0],
        'gemmes_donnees_aujourdhui': par_motif(debut_j), 'gemmes_donnees_7j': par_motif(t - 7 * 86400),
        'gemmes_depensees_7j': db.execute('SELECT COALESCE(SUM(-delta), 0) FROM gemmes_mouvements WHERE delta<0 AND cree_le>=?', (t - 7 * 86400,)).fetchone()[0],
        'gemmes_depensees_total': db.execute('SELECT COALESCE(SUM(depenses), 0) FROM gemmes').fetchone()[0],
        'gemmes_jour': {'joueurs_aujourdhui': gj[0], 'moyenne_aujourdhui': round(gj[1], 2) if gj[1] is not None else None,
                        'tirages_30j': gj30[0], 'moyenne_30j': round(gj30[1], 2) if gj30[1] is not None else None, 'repartition_30j': distribution},
        'au_plafond_aujourdhui': au_plafond,
    }


def admin_passe(req, db):
    """Page « 👑 Passe Royal et gemmes » du panel : réglages, état, statistiques, paliers, objets, derniers mouvements."""
    s = _session(req, db, permission='passe.voir')
    assurer_tables(db)
    t = maintenant()
    cfg = reglages(db)
    au_catalogue = {o.get('cle') for o in (api.catalogue().get('objets') or []) if isinstance(o, dict)}
    objets = []
    for cle, o in OBJETS_PASSE.items():
        categorie, id_ = cle.split(':')
        objets.append({'cle': cle, 'cat': categorie, 'id': id_, 'nom': o['nom'], 'palier': o['palier'], 'voie': o['voie'],
                       'recus': db.execute('SELECT COUNT(*) FROM passe_recompenses WHERE saison=? AND palier=? AND voie=?',
                                           (SAISON_PASSE, o['palier'], o['voie'])).fetchone()[0],
                       'dans_catalogue': cle in au_catalogue,
                       'joueurs_profil': db.execute('SELECT COUNT(*) FROM profils WHERE instr(possedes, ?) > 0', ('"' + cle + '"',)).fetchone()[0]})
    voit_joueurs = s['role'] in api.PERMISSIONS.get('gemmes.voir', ())
    mouvements = None
    if voit_joueurs:  # les codes et pseudos des joueurs : seulement pour les rôles qui ont « gemmes.voir »
        mouvements = _mouvements(db, '1=1', (), 30, avec_admin=True)
        noms = gestion.qui_lot(db, [m['joueur_id'] for m in mouvements])
        for m in mouvements:
            m['qui'] = noms.get(m.pop('joueur_id'))
            m.pop('ref', None)
    return 200, {
        'maintenant': t, 'saison': SAISON_PASSE, 'nom': NOM_SAISON, 'etat': etat_saison(cfg, t),
        'reglages': cfg, 'defauts': dict(REGLAGES_DEFAUT),
        'dates': {'debut': texte_paris(cfg['debut']), 'fin': texte_paris(cfg['fin']), 'recuperable_jusqu_a': texte_paris(recuperable_jusqu_a(cfg))},
        'recuperable_jusqu_a': recuperable_jusqu_a(cfg),
        'bornes': {'prix_premium': [50, 2000], 'xp_max_jour': [300, 5000], 'xp_tournoi_max_jour': [300, 5000], 'recuperation_jours': [0, 60],
                   'duree_max_jours': 200},
        'stats': _stats(db, t, cfg),
        'paliers': [{'palier': p, 'xp': XP_TOTAL[p], 'xp_palier': PALIERS[p - 1], 'gratuit': recompense(p, 'gratuit'),
                     'premium': recompense(p, 'premium')} for p in range(1, NB_PALIERS + 1)],
        'paliers_bonus': {'xp': XP_PALIER_BONUS, 'max': MAX_PALIERS_BONUS, 'recompense': dict(RECOMPENSE_BONUS)},
        'totaux': totaux_recompenses(),
        'objets': objets, 'mouvements': mouvements, 'mouvements_caches': not voit_joueurs,
        'permissions': {p: s['role'] in api.PERMISSIONS.get(p, ()) for p in PERMISSIONS},
    }


def totaux_recompenses():
    tot = {}
    for voie in ('gratuit', 'premium'):
        t_ = {'pieces': 0, 'eclats': 0, 'gemmes': 0, 'objets': 0}
        for p in range(1, NB_PALIERS + 1):
            r = RECOMPENSES[p][voie]
            for k in ('pieces', 'eclats', 'gemmes'):
                t_[k] += r.get(k, 0)
            t_['objets'] += len(r.get('objets', []))
        tot[voie] = t_
    return tot


def admin_passe_regler(req, db):
    """Change les réglages (seulement les clés envoyées), avec des contrôles, le mot CONFIRMER et le journal d'audit."""
    s = _session(req, db, ecriture=True, permission='passe.regler')
    d = req.json()
    avant = reglages(db)
    apres = dict(avant)
    for cle, nom in (('actif', 'Passe allumé'), ('gemmes_jour', 'Gemmes du jour'), ('paliers_bonus', 'Paliers bonus')):
        if cle in d:
            if not isinstance(d[cle], bool):
                raise api.Erreur(400, f'{nom} : oui ou non.')
            apres[cle] = d[cle]
    for cle in ('debut', 'fin'):
        if cle in d:
            apres[cle] = lire_date(d[cle], 'ouverture' if cle == 'debut' else 'fin', fin=cle == 'fin')
    for cle, (mini, maxi, nom) in {'recuperation_jours': (0, 60, 'Jours pour récupérer après la fin'),
                                   'prix_premium': (50, 2000, 'Prix du Premium (gemmes)'),
                                   'xp_max_jour': (300, 5000, "Plafond d'XP des parties par jour"),
                                   'xp_tournoi_max_jour': (300, 5000, "Plafond d'XP des tournois par jour")}.items():
        if cle in d:
            apres[cle] = _entier_borne(d[cle], mini, maxi, nom)
    if apres['debut'] >= apres['fin']:
        raise api.Erreur(400, "La fin du passe doit être après son ouverture.")
    if apres['fin'] - apres['debut'] > 200 * 86400:
        raise api.Erreur(400, 'Une saison du passe dure au plus 200 jours.')
    api.exiger_confirmation(d)
    changes = [k for k in REGLAGES_DEFAUT if apres[k] != avant[k]]
    if changes:
        api.ecrire_reglage(db, 'passe_royal', apres)
        api.journaliser(db, s, f"passe.regler — réglages du Passe Royal modifiés ({', '.join(changes)})", 'passe', 'passe_royal',
                        {'avant': {k: avant[k] for k in changes}, 'apres': {k: apres[k] for k in changes}}, req=req)
    t = maintenant()
    return 200, {'ok': True, 'reglages': apres, 'changes': changes, 'etat': etat_saison(apres, t),
                 'dates': {'debut': texte_paris(apres['debut']), 'fin': texte_paris(apres['fin']),
                           'recuperable_jusqu_a': texte_paris(recuperable_jusqu_a(apres))}}


def _joueur_du_code(db, code):
    c = re.sub(r'[^0-9a-f]', '', str(code or '').lower())
    if len(c) != 8:
        raise api.Erreur(400, 'Code joueur : 8 caractères, par exemple 80FD-FB83.')
    return api.joueur_par_code(db, c)


def _raison(d):
    r = api.nettoyer(d.get('raison'), 200)
    if len(r) < 5:
        raise api.Erreur(400, 'Écris une raison (5 caractères au moins).')
    return r


def admin_passe_joueur(req, db, code):
    """Fiche d'un joueur (code XXXX-XXXX) : gemmes, 100 derniers mouvements, passe, XP des 14 derniers jours."""
    _session(req, db, permission='gemmes.voir')
    assurer_tables(db)
    jid = _joueur_du_code(db, code)
    t = maintenant()
    cfg = reglages(db)
    g = db.execute('SELECT solde, gagnes, depenses, maj_le FROM gemmes WHERE joueur_id=?', (jid,)).fetchone()
    pj = _ligne_passe(db, jid)
    xp = pj['xp'] if pj else 0
    recues = _recues(db, jid)
    depuis = jour_paris(t - 13 * 86400)
    jours = {}
    for l in db.execute("""SELECT jour, source, SUM(xp) AS xp, SUM(source='partie') AS lignes, SUM(source='partie' AND xp>0) AS comptees
            FROM passe_xp WHERE saison=? AND joueur_id=? AND jour>=? GROUP BY jour, source""", (SAISON_PASSE, jid, depuis)):
        j = jours.setdefault(l['jour'], {'jour': l['jour'], 'partie': 0, 'bonus': 0, 'tournoi': 0, 'correction': 0, 'parties_lues': 0, 'parties_comptees': 0})
        j[l['source']] = l['xp']
        if l['source'] == 'partie':
            j['parties_lues'], j['parties_comptees'] = l['lignes'], l['comptees']
    return 200, {
        'joueur': {'code': api.code_court(jid), 'qui': gestion.qui(db, jid)},
        'gemmes': {'solde': g['solde'] if g else 0, 'gagnes': g['gagnes'] if g else 0, 'depenses': g['depenses'] if g else 0,
                   'maj_le': g['maj_le'] if g else None},
        'mouvements': [{k: v for k, v in m.items() if k not in ('joueur_id', 'ref')} for m in _mouvements(db, 'm.joueur_id=?', (jid,), 100, avec_admin=True)],
        'passe': {'xp': xp, 'palier': palier_de(xp), 'paliers_bonus': nb_paliers_bonus(xp, cfg), 'premium': bool(pj and pj['premium']),
                  'premium_le': pj['premium_le'] if pj else None, 'maj_le': pj['maj_le'] if pj else None,
                  'recus': sorted([{'palier': p, 'voie': v, 'recue_le': l['recue_le'], 'cadeau_id': l['cadeau_id']} for (p, v), l in recues.items()],
                                  key=lambda e: (e['palier'], e['voie'])),
                  'a_recuperer': _a_recuperer(xp, bool(pj and pj['premium']), recues, cfg, etat_saison(cfg, t))},
        'xp_jours': sorted(jours.values(), key=lambda j: j['jour'], reverse=True),
        'gemmes_jour': [dict(l) for l in db.execute('SELECT jour, gemmes FROM gemmes_jour WHERE joueur_id=? ORDER BY jour DESC LIMIT 14', (jid,))],
        'sanction': bool(api.sanction_active(db, jid, ('cadeaux', 'suspension'))),
    }


def admin_gemmes_corriger(req, db):
    """Ajoute ou retire des gemmes à un joueur (−1 000 à +1 000, raison obligatoire), une seule fois par clic (X-Action)."""
    s = _session(req, db, ecriture=True, permission='gemmes.corriger')
    d = req.json()
    jid = _joueur_du_code(db, d.get('code'))
    delta = _entier_borne(d.get('delta'), -1000, 1000, 'Gemmes à ajouter ou retirer')
    if delta == 0:
        raise api.Erreur(400, 'Gemmes à ajouter ou retirer : pas 0.')
    raison = _raison(d)
    api.exiger_confirmation(d)
    action = req.entete('X-Action') or ('auto-' + secrets.token_hex(8))
    assurer_tables(db)
    with transaction(db):
        solde = solde_gemmes(db, jid)
        if solde + delta < 0:
            raise api.Erreur(409, f"Ce joueur n'a que {solde} gemmes.")
        nouveau = crediter_gemmes(db, jid, delta, 'correction', 'correction:' + action, details={'raison': raison}, admin_id=s['admin_id'])
        api.journaliser(db, s, f"gemmes.corriger — {delta:+d} gemmes pour {api.code_court(jid)}", 'passe', 'joueur:' + jid,
                        {'delta': delta, 'raison': raison, 'solde_avant': solde, 'solde_apres': nouveau}, req=req)
    return 200, {'ok': True, 'solde': nouveau, 'delta': delta}


def admin_passe_premium(req, db):
    """Offrir le Premium (compensation d'un bug) ou le retirer (avec remboursement possible du dernier achat)."""
    s = _session(req, db, ecriture=True, permission='gemmes.corriger')
    d = req.json()
    jid = _joueur_du_code(db, d.get('code'))
    if not isinstance(d.get('premium'), bool):
        raise api.Erreur(400, 'Premium : oui (offrir) ou non (retirer).')
    premium = d['premium']
    rembourser = d.get('rembourser') is True
    raison = _raison(d)
    api.exiger_confirmation(d)
    assurer_tables(db)
    t = maintenant()
    rembourse, note, deja = 0, None, False
    with transaction(db):
        _assurer_joueur_passe(db, jid, t)
        actuel = bool(_ligne_passe(db, jid)['premium'])
        if actuel == premium:
            deja = True
        elif premium:
            db.execute('UPDATE passe_joueurs SET premium=1, premium_le=?, maj_le=? WHERE saison=? AND joueur_id=?', (t, t, SAISON_PASSE, jid))
            api.journaliser(db, s, f'passe.premium — Premium offert à {api.code_court(jid)}', 'passe', 'joueur:' + jid, {'raison': raison}, req=req)
        else:
            db.execute('UPDATE passe_joueurs SET premium=0, premium_le=NULL, maj_le=? WHERE saison=? AND joueur_id=?', (t, SAISON_PASSE, jid))
            if rembourser:
                base = f'premium:{SAISON_PASSE}:{jid}'
                achat = db.execute("""SELECT id, delta FROM gemmes_mouvements m WHERE joueur_id=? AND motif='achat_premium' AND (ref=? OR ref LIKE ?)
                    AND NOT EXISTS (SELECT 1 FROM gemmes_mouvements r WHERE r.ref = ? || m.id) ORDER BY id DESC LIMIT 1""",
                                   (jid, base, base + ':%', f'remboursement:{SAISON_PASSE}:{jid}:')).fetchone()
                if achat:
                    rembourse = -achat['delta']
                    crediter_gemmes(db, jid, rembourse, 'remboursement', f"remboursement:{SAISON_PASSE}:{jid}:{achat['id']}",
                                    details={'raison': raison, 'achat': achat['id']}, admin_id=s['admin_id'])
                else:
                    note = "Aucun achat à rembourser (le Premium avait été offert)."
            api.journaliser(db, s, f'passe.premium — Premium retiré à {api.code_court(jid)}' + (f' ({rembourse} gemmes rendues)' if rembourse else ''),
                            'passe', 'joueur:' + jid, {'raison': raison, 'rembourse': rembourse}, req=req)
    return 200, {'ok': True, 'premium': premium, 'deja': deja, 'rembourse': rembourse, 'note': note, 'solde': solde_gemmes(db, jid),
                 'info': 'Les récompenses Premium déjà récupérées restent au joueur (elles sont dans son profil).'}


ROUTES = [
    ('POST', r'/api/passe', api_passe, True),
    ('POST', r'/api/passe/recuperer', api_passe_recuperer, True),
    ('POST', r'/api/passe/acheter', api_passe_acheter, True),
    ('POST', r'/api/gemmes', api_gemmes, True),
    ('POST', r'/api/gemmes/jour', api_gemmes_jour, True),
    ('GET', r'/api/admin/passe', admin_passe, False),
    ('POST', r'/api/admin/passe', admin_passe_regler, False),
    # code joueur AVEC le tiret : sans lui, api.traiter changerait un code fait seulement de chiffres en nombre entier
    ('GET', r'/api/admin/passe/joueur/([0-9A-Fa-f]{4}-[0-9A-Fa-f]{4})', admin_passe_joueur, False),
    ('POST', r'/api/admin/gemmes/corriger', admin_gemmes_corriger, False),
    ('POST', r'/api/admin/passe/premium', admin_passe_premium, False),
]

_enregistrer_permissions()
