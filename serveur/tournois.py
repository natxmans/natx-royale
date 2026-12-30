"""Tournois automatiques de NATX ROYALE (saison 2 « Le Grand Réveil »). Plan : docs/PLAN-TOURNOIS.md.

Comme le robot modérateur, les tournois vivent TOUT SEULS sur le serveur : avancer_si_besoin() est appelé à chaque
requête (api.traiter, juste après robot.passage_auto_si_besoin()). Pas de tâche planifiée, pas de fil en fond, pas
d'ordinateur allumé : quand des joueurs parlent au serveur, les tournois avancent ; quand personne n'est là, rien n'a
besoin d'avancer (et la première requête rattrape le retard).

Déroulement (à peu près comme les tournois automatiques d'autres jeux, avec des noms à nous) :
  calendrier (heure de Paris, réglable dans le panel) → inscriptions dans l'heure avant → « Je suis là ! » dans le
  dernier quart d'heure → tirage du tableau (exemptions si le nombre ne tombe pas juste, ou annulation propre s'il
  n'y a pas assez de joueurs) → matchs en Mêlée 1 contre 1, appelés dès que les deux joueurs sont connus → forfait si
  un joueur ne vient pas → finale en 2 manches gagnantes → récompenses selon le tour atteint (gemmes 💎 par
  passe_royal.crediter_gemmes, titres, trophées, Classement des Duels).

Le SERVEUR décide de tout : il tire les codes des salles secrètes, qui héberge, il compare les résultats envoyés par
les DEUX joueurs (règles R1 à R6 du plan) et il donne les récompenses UNE seule fois (BEGIN IMMEDIATE, mises à jour
conditionnelles, clés primaires et ref unique de chaque mouvement de gemmes). Le jeu ne se donne jamais rien.

Ce module ne touche JAMAIS aux tables des gemmes ni du passe : il appelle passe_royal.crediter_gemmes et
passe_royal.solde_gemmes. Il ne dépend pas de son nom de fichier (il peut être recopié ailleurs) : il passe toujours
par les modules api et gestion, au moment de la requête (cle_transition.py remplace api.joueur_obligatoire).
L'heure de Paris est calculée ICI (decalage_paris, heure_paris, RE_HEURE) : rien ne dépend de la partie « Noël Givré »
de gestion.py, qui peut être enlevée après l'event.
Aucune table n'a de colonne ip_hash ; aucun message d'erreur ne contient le mot qui fait oublier son identité au
joueur (seul le 401 du jeton, qui vient d'api.py, l'a).

Anti-triche des résultats (corrections du 26 décembre 2026, après la vérification adverse) :
- un résultat n'est accepté que pour une manche que l'hôte a déclarée « en_jeu », avec LE partie_id de cette manche ;
- un seul résultat ne fait JAMAIS gagner si l'autre joueur est encore là : on rejoue, puis litige (staff) ;
- « terrain » (gemmes de victoire, XP) seulement si les DEUX joueurs ont envoyé la partie (POST /api/parties, même
  partie_id, places 1 et 2, Mêlée à 2) et si la manche a duré assez longtemps à l'heure du SERVEUR ; sinon « accord »
  (le résultat compte pour le tableau, mais ne rapporte ni gemme de victoire ni XP) ;
- résultats contraires : seules les deux parties enregistrées, quand elles disent la même chose, tranchent (jamais
  celle d'un seul joueur) ; litige sans staff → tirage au sort noté (plus jamais les deux éliminés) ;
- pas de gemme de victoire ni de bonus si moins de 3 connexions différentes jouent le tournoi (réglable) ;
- « parties minimum » : seules comptent les vraies parties (60 s, pas en même temps qu'une autre, ou vues par un autre joueur).
"""
import calendar
import datetime
import hashlib
import json
import re
import secrets
import sqlite3
import threading
import time

import api
import gestion
try:
    import passe_royal  # gemmes 💎 : TOUJOURS par ce module (crediter_gemmes, solde_gemmes)
except ImportError:  # si passe_royal.py a été recopié dans gestion.py au déploiement
    import gestion as passe_royal
# Si crediter_gemmes manque (passe_royal.py pas envoyé au serveur ?), les gemmes ne sont PAS perdues : la récompense
# est notée « pas versée », une vraie erreur est notée (api.noter_erreur, visible dans « État du serveur »), le joueur
# voit « gemmes pas encore versées », et _menage() réessaie toutes les heures.

# ================================================================ constantes
SCHEMA = """
CREATE TABLE IF NOT EXISTS tournois (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cle TEXT NOT NULL UNIQUE,
  nom TEXT NOT NULL, format TEXT NOT NULL, mode TEXT NOT NULL, saison INTEGER NOT NULL DEFAULT 2,
  debut INTEGER NOT NULL, inscriptions_le INTEGER NOT NULL, presence_le INTEGER NOT NULL, fermeture_le INTEGER NOT NULL,
  etat TEXT NOT NULL,
  min_joueurs INTEGER NOT NULL, max_joueurs INTEGER NOT NULL,
  presents INTEGER, taille_tableau INTEGER, nb_tours INTEGER,
  champion TEXT, raison TEXT,
  reglages TEXT NOT NULL,
  cree_le INTEGER NOT NULL, fini_le INTEGER);
CREATE INDEX IF NOT EXISTS tournois_etat ON tournois(etat, debut);
CREATE TABLE IF NOT EXISTS tournois_inscrits (
  tournoi_id INTEGER NOT NULL, joueur_id TEXT NOT NULL,
  equipe_id INTEGER,
  pseudo TEXT NOT NULL, inscrit_le INTEGER NOT NULL, present_le INTEGER,
  vu_le INTEGER, dispo_le INTEGER,
  tete INTEGER, groupe_reseau INTEGER,
  etat TEXT NOT NULL DEFAULT 'inscrit',
  tour_atteint INTEGER NOT NULL DEFAULT 0, victoires INTEGER NOT NULL DEFAULT 0, manches_jouees INTEGER NOT NULL DEFAULT 0,
  forfait INTEGER NOT NULL DEFAULT 0, forfait_le INTEGER,
  PRIMARY KEY (tournoi_id, joueur_id));
CREATE INDEX IF NOT EXISTS tournois_inscrits_joueur ON tournois_inscrits(joueur_id, inscrit_le);
CREATE TABLE IF NOT EXISTS tournois_matchs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournoi_id INTEGER NOT NULL, tour INTEGER NOT NULL, position INTEGER NOT NULL,
  joueur_a TEXT, joueur_b TEXT,
  manches_gagnantes INTEGER NOT NULL,
  score_a INTEGER NOT NULL DEFAULT 0, score_b INTEGER NOT NULL DEFAULT 0,
  etat TEXT NOT NULL,
  gagnant TEXT, comment TEXT,
  appel_le INTEGER, limite_presence INTEGER, limite_le INTEGER, fini_le INTEGER, litige_le INTEGER,
  rejeux INTEGER NOT NULL DEFAULT 0, a_verifier INTEGER NOT NULL DEFAULT 0, sans_gemmes INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tournoi_id, tour, position));
CREATE INDEX IF NOT EXISTS tournois_matchs_a ON tournois_matchs(joueur_a, fini_le);
CREATE INDEX IF NOT EXISTS tournois_matchs_b ON tournois_matchs(joueur_b, fini_le);
CREATE TABLE IF NOT EXISTS tournois_manches (
  match_id INTEGER NOT NULL, numero INTEGER NOT NULL, essai INTEGER NOT NULL,
  code_salle TEXT NOT NULL, hote TEXT NOT NULL,
  etat TEXT NOT NULL,
  partie_id TEXT, gagnant TEXT, comment TEXT, faute TEXT,
  cree_le INTEGER NOT NULL, ouverte_le INTEGER, complete_le INTEGER, en_jeu_le INTEGER, finie_le INTEGER,
  PRIMARY KEY (match_id, numero, essai));
CREATE INDEX IF NOT EXISTS tournois_manches_code ON tournois_manches(code_salle);
CREATE TABLE IF NOT EXISTS tournois_resultats (
  match_id INTEGER NOT NULL, numero INTEGER NOT NULL, essai INTEGER NOT NULL, joueur_id TEXT NOT NULL,
  partie_id TEXT, issue TEXT NOT NULL, fin TEXT NOT NULL,
  mes_kills INTEGER NOT NULL, ses_kills INTEGER NOT NULL, conteste TEXT, cree_le INTEGER NOT NULL,
  PRIMARY KEY (match_id, numero, essai, joueur_id));
CREATE TABLE IF NOT EXISTS tournois_contestations (
  match_id INTEGER NOT NULL, numero INTEGER NOT NULL, joueur_id TEXT NOT NULL, texte TEXT NOT NULL, cree_le INTEGER NOT NULL,
  PRIMARY KEY (match_id, numero, joueur_id));
CREATE TABLE IF NOT EXISTS tournois_recompenses (
  tournoi_id INTEGER NOT NULL, joueur_id TEXT NOT NULL,
  gemmes INTEGER NOT NULL, gemmes_retenues INTEGER NOT NULL DEFAULT 0, xp INTEGER NOT NULL DEFAULT 0,
  objets TEXT NOT NULL DEFAULT '[]', titre TEXT, trophee TEXT, cadeau_id INTEGER,
  en_attente INTEGER NOT NULL DEFAULT 0,
  verse INTEGER NOT NULL DEFAULT 0, retire INTEGER NOT NULL DEFAULT 0, details TEXT,
  cree_le INTEGER NOT NULL,
  PRIMARY KEY (tournoi_id, joueur_id));
CREATE INDEX IF NOT EXISTS tournois_recompenses_joueur ON tournois_recompenses(joueur_id, cree_le);
CREATE TABLE IF NOT EXISTS tournois_palmares (
  saison INTEGER NOT NULL, joueur_id TEXT NOT NULL,
  tournois INTEGER NOT NULL DEFAULT 0, matchs_gagnes INTEGER NOT NULL DEFAULT 0, finales INTEGER NOT NULL DEFAULT 0,
  titres INTEGER NOT NULL DEFAULT 0, points INTEGER NOT NULL DEFAULT 0, forfaits_7j TEXT NOT NULL DEFAULT '[]',
  meilleur_titre TEXT, trophees TEXT NOT NULL DEFAULT '[]', pseudo TEXT, maj_le INTEGER NOT NULL,
  PRIMARY KEY (saison, joueur_id));
CREATE INDEX IF NOT EXISTS tournois_palmares_points ON tournois_palmares(saison, points);
CREATE TABLE IF NOT EXISTS tournois_reseaux (
  tournoi_id INTEGER NOT NULL, empreinte TEXT NOT NULL, groupe INTEGER NOT NULL,
  PRIMARY KEY (tournoi_id, empreinte));
CREATE TABLE IF NOT EXISTS tournois_journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tournoi_id INTEGER NOT NULL, match_id INTEGER,
  cree_le INTEGER NOT NULL, quoi TEXT NOT NULL, details TEXT);
CREATE INDEX IF NOT EXISTS tournois_journal_tournoi ON tournois_journal(tournoi_id, id);
CREATE TABLE IF NOT EXISTS tournois_equipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tournoi_id INTEGER NOT NULL, capitaine TEXT NOT NULL, equipier TEXT,
  nom TEXT, cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tournois_objets (
  joueur_id TEXT NOT NULL, objet TEXT NOT NULL, tournoi_id INTEGER, cadeau_id INTEGER, cree_le INTEGER NOT NULL,
  PRIMARY KEY (joueur_id, objet));
"""

# Nouvelles permissions du panel (le branchement les ajoute à api.PERMISSIONS ; _assurer_permissions le fait aussi).
PERMISSIONS = {
    'tournois.voir': ('super_admin', 'admin', 'moderateur', 'evenements'),
    'tournois.regler': ('super_admin', 'admin', 'evenements'),
    'tournois.arbitrer': ('super_admin', 'admin', 'moderateur'),
    'tournois.annuler': ('super_admin', 'admin'),
}
# Permission du module passe_royal utilisée ici (retirer des gemmes) : rôles par défaut si passe_royal n'est pas branché.
PERMISSIONS_EXTERNES = {'gemmes.corriger': ('super_admin', 'admin')}

SAISON = 2
FORMATS = {'duel': {'nom': 'Duel', 'mode': 'melee', 'texte': 'Duel · Mêlée 1 contre 1'}}
MODES_PUBLICS = ('melee',)  # seulement des modes publics qui existent (jamais les nouveaux modes réservés au staff)
ALPHABET_SALLE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'  # sans 0/O ni 1/I
JOURS = ('lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche')
RE_DATE = re.compile(r'(\d{4})-(\d{2})-(\d{2})')
RE_PARTIE = re.compile(r'[0-9a-z]{8,32}')
RE_CLE_CALENDRIER = re.compile(r'\d{4}-\d{2}-\d{2}-\d{4}-[a-z]+')  # tournois créés par le calendrier (pas les spéciaux)
RE_HEURE = re.compile(r'([01]\d|2[0-3]):([0-5]\d)')                 # « HH:MM » (copie ici : ne dépend pas de gestion.py)
# Colonnes ajoutées après la première version des tables (une table déjà créée les reçoit par ALTER TABLE dans init)
COLONNES_AJOUTEES = {'tournois_manches': (('faute', 'TEXT'),)}

REGLAGES_DEFAUT = {
    'actif': True, 'format': 'duel', 'mode': 'melee', 'saison': SAISON,
    # jours : 0 = lundi … 6 = dimanche ; heures de Paris
    'creneaux': [{'jours': [0, 1, 3, 4], 'heures': ['18:30']}, {'jours': [2], 'heures': ['15:00', '18:30']},
                 {'jours': [5], 'heures': ['11:00', '15:00', '18:30']}, {'jours': [6], 'heures': ['11:00', '16:00']}],
    'vacances': [], 'creneaux_vacances': ['11:00', '15:00', '18:30'],   # vacances : [{"debut": "AAAA-MM-JJ", "fin": "AAAA-MM-JJ"}]
    'min_joueurs': 4, 'max_joueurs': 16, 'age_min_jours': 2, 'parties_min': 3,
    'annonce_avant': 86400, 'inscriptions_avant': 3600, 'presence_avant': 900, 'fermeture_avant': 120,
    'delai_presence_match': 120, 'delai_salle': 60, 'delai_complete': 75, 'attente_second_resultat': 120,
    'absence': 90, 'absence_match': 180, 'vu_recent': 30,
    'duree_manche_jeu': 420, 'duree_manche_max': 720, 'pause_manches': 20,
    'budget_bo1': 720, 'budget_bo3': 1680, 'duree_visee': 3600, 'garde_fou': 4500,
    'delai_litige': 600, 'fenetre_contester': 180, 'rejeux_max': 2, 'essais_salle': 2,
    'max_par_reseau': 2, 'forfaits_max': 3, 'blocage_forfaits': 86400,
    # anti-triche des résultats : durée minimum d'une manche (heure du serveur, de « en_jeu » au 1er résultat) pour
    # « terrain » ; attente des parties enregistrées par le jeu après les 2 résultats ; connexions différentes minimum
    # dans le tournoi pour les gemmes de victoire et les bonus (plafonds baissés tant qu'il y a peu de joueurs)
    'duree_min_manche': 45, 'attente_parties': 20, 'connexions_min_gemmes': 3,
    'alterner_hote': False, 'gemmes': True, 'gemmes_jour_max': 45, 'gemmes_semaine_max': 120,
    'xp_passe': False,      # XP de passe des tournois : seulement si passe_royal.ajouter_xp existe (voir le branchement)
    'cosmetiques': False,   # 2 cosmétiques exclusifs : à allumer quand les modèles 3D et js/boutique.js les connaissent
}
BORNES = {
    'saison': (1, 99), 'min_joueurs': (2, 8), 'max_joueurs': (4, 32), 'age_min_jours': (0, 30), 'parties_min': (0, 50),
    'annonce_avant': (3600, 7 * 86400), 'inscriptions_avant': (900, 86400), 'presence_avant': (300, 3600),
    'fermeture_avant': (60, 900), 'delai_presence_match': (60, 600), 'delai_salle': (30, 300), 'delai_complete': (30, 300),
    'attente_second_resultat': (30, 600), 'absence': (30, 600), 'absence_match': (60, 1200), 'vu_recent': (10, 120),
    'duree_manche_jeu': (120, 900), 'duree_manche_max': (300, 1800), 'pause_manches': (5, 120),
    'budget_bo1': (300, 1800), 'budget_bo3': (600, 3600), 'duree_visee': (1200, 7200), 'garde_fou': (1800, 10800),
    'delai_litige': (120, 3600), 'fenetre_contester': (60, 900), 'rejeux_max': (0, 5), 'essais_salle': (1, 5),
    'max_par_reseau': (1, 8), 'forfaits_max': (1, 10), 'blocage_forfaits': (3600, 7 * 86400),
    'duree_min_manche': (10, 300), 'attente_parties': (5, 120), 'connexions_min_gemmes': (1, 8),
    'gemmes_jour_max': (0, 500), 'gemmes_semaine_max': (0, 2000),
}
INTERRUPTEURS = ('actif', 'alterner_hote', 'gemmes', 'xp_passe', 'cosmetiques')

GEMMES = {'joue': 3, 'victoire': 5, 'finaliste': 5, 'champion': 12, 'champion_8': 8}
XP = {'manche': 100, 'champion': 400}
POINTS = {'joue': 1, 'victoire': 2, 'finaliste': 3, 'champion': 5}
TITRES = (  # du meilleur au moins bon : (nom, condition sur le palmarès de la saison)
    ('Légende des Duels', lambda p: p['titres'] >= 5),
    ('Double Couronne', lambda p: p['titres'] >= 2),
    ('Champion du Réveil', lambda p: p['titres'] >= 1),
    ('Finaliste', lambda p: p['finales'] >= 1),
    ('Duelliste', lambda p: p['matchs_gagnes'] >= 1),
)
OBJETS = (('dos:etendard_des_vainqueurs', 1, 'Étendard des Vainqueurs', 'Pour ta première victoire en tournoi !'),
          ('pioche:sceptre_des_duels', 3, 'Sceptre des Duels', 'Pour 3 tournois gagnés !'))

ETATS_FINIS_MATCH = ('fini', 'forfait', 'double_forfait', 'exempt', 'decide', 'annule')
MANCHE_ACTIVE = ('prete', 'ouverte', 'complete', 'en_jeu')
ISSUES = ('gagne', 'perdu', 'egalite', 'interrompue')
FINS = ('objectif', 'adversaire_parti', 'hote_perdu', 'temps')
ETATS_SALLE_HOTE = ('ouverte', 'complete', 'en_jeu', 'echec')
ETATS_SALLE_INVITE = ('echec_rejoindre',)
PRESENTS = ('en_lice', 'elimine', 'finaliste', 'champion', 'disqualifie')
VICTOIRES_GEMMES = ('terrain', 'staff')   # matchs gagnés qui rapportent des gemmes (pas exemption, forfait, hasard, accord…)
MANCHES_JOUEES = ('terrain', 'regle')     # manches « jouées » (participation, XP) ; « accord » = pas vérifiée : rien en plus
DOUCEMENT = 'Doucement ! Réessaie dans quelques minutes.'

_verrou = threading.Lock()
_verrou_tables = threading.Lock()
_tables_ok = set()
_prochaine = [0.0]   # avancer() au plus toutes les 2 s par processus
_rien_avant = [0.0]  # rien à faire avant cette heure (aucun tournoi en cours, prochain créneau loin)
_menage_le = [0.0]


# ================================================================ outils
def horloge():
    """L'heure du serveur, en secondes (remplaçable dans les tests, comme api.maintenant). Jamais celle du joueur."""
    return api.maintenant()


def init(db):
    """Crée les tables (idempotent). Appelé par api.connexion() après le branchement, sinon par _assurer_tables.
    Une instruction à la fois (pas executescript, qui ferait un COMMIT caché si une transaction était ouverte)."""
    for instruction in (i.strip() for i in SCHEMA.split(';')):
        if instruction:
            db.execute(instruction)
    for table, colonnes in COLONNES_AJOUTEES.items():  # tables créées par une version d'avant : colonnes ajoutées
        deja = {l[1] for l in db.execute(f'PRAGMA table_info({table})')}
        for nom, type_ in colonnes:
            if nom not in deja:
                db.execute(f'ALTER TABLE {table} ADD COLUMN {nom} {type_}')
    _tables_ok.add(api.BASE)


def _assurer_tables(db):
    if api.BASE in _tables_ok:
        return
    with _verrou_tables:
        if api.BASE not in _tables_ok:
            init(db)


def _assurer_permissions():
    for perm, roles in list(PERMISSIONS.items()) + list(PERMISSIONS_EXTERNES.items()):
        api.PERMISSIONS.setdefault(perm, set(roles))


class _Ecriture:
    """Une PETITE transaction : BEGIN IMMEDIATE (personne d'autre n'écrit pendant ce temps) … COMMIT, ROLLBACK si erreur."""

    def __init__(self, db):
        self.db = db

    def __enter__(self):
        self.db.execute('BEGIN IMMEDIATE')
        return self.db

    def __exit__(self, typ, val, tb):
        if typ is None:
            self.db.execute('COMMIT')
        else:
            try:
                self.db.execute('ROLLBACK')
            except sqlite3.Error:
                pass
        return False


def _fermer_transaction(db):
    if db.in_transaction:
        try:
            db.execute('ROLLBACK')
        except sqlite3.Error:
            pass


def _charger(texte, defaut):
    try:
        v = json.loads(texte) if texte else defaut
        return v if isinstance(v, type(defaut)) else defaut
    except ValueError:
        return defaut


def _copie(v):
    return json.loads(json.dumps(v))


def reglages(db):
    """Réglages du moment : valeurs par défaut + ce que le panel a enregistré (seulement les clés connues)."""
    r = _copie(REGLAGES_DEFAUT)
    lu = api.lire_reglage(db, 'tournois')
    if isinstance(lu, dict):
        r.update({k: v for k, v in lu.items() if k in REGLAGES_DEFAUT})
    return r


def _cfg(tr):
    """Réglages copiés dans le tournoi (un réglage changé pendant un tournoi ne le casse pas)."""
    r = _copie(REGLAGES_DEFAUT)
    r.update({k: v for k, v in _charger(tr['reglages'], {}).items() if k in REGLAGES_DEFAUT})
    return r


def _journal(db, tid, mid, quoi, details=None, t=None):
    db.execute('INSERT INTO tournois_journal(tournoi_id, match_id, cree_le, quoi, details) VALUES (?,?,?,?,?)',
               (tid or 0, mid, horloge() if t is None else t, quoi[:300],
                json.dumps(details, ensure_ascii=False)[:2000] if details is not None else None))


def _limiter(db, cle, maxi, fenetre):
    if not api.limite(db, cle, maxi, fenetre):
        raise api.Erreur(429, DOUCEMENT)


# ---------------------------------------------------------------- heure de Paris
# Copie des formules de gestion.py (même résultat, vérifié par les tests) : tournois.py ne dépend plus de gestion.py
# pour l'heure. Là-bas, heure_paris est rangée dans la partie « Noël Givré », qui peut disparaître après l'event.
def decalage_paris(t):
    """Secondes à ajouter à l'heure universelle pour avoir l'heure de Paris (été : dernier dimanche de mars → d'octobre)."""
    an = time.gmtime(t).tm_year

    def dernier_dimanche(mois):
        d = calendar.timegm((an, mois, 31, 1, 0, 0))
        return d - ((time.gmtime(d).tm_wday + 1) % 7) * 86400
    return 7200 if dernier_dimanche(3) <= t < dernier_dimanche(10) else 3600


def heure_paris(an, mois, jour, h=0, mi=0, s=0):
    """Une date et une heure « sur la pendule de Paris » → secondes depuis 1970 (heure universelle)."""
    t = calendar.timegm((an, mois, jour, h, mi, s))
    return t - decalage_paris(t - 3600)


def _paris(t):
    return time.gmtime(t + decalage_paris(t))


def jour_paris(t):
    return time.strftime('%Y-%m-%d', _paris(t))


def debut_jour_paris(t):
    g = _paris(t)
    return heure_paris(g.tm_year, g.tm_mon, g.tm_mday)


def debut_semaine_paris(t):
    g = _paris(t)
    d = datetime.date(g.tm_year, g.tm_mon, g.tm_mday) - datetime.timedelta(days=g.tm_wday)
    return heure_paris(d.year, d.month, d.day)


def texte_heure(t):
    g = _paris(t)
    return f'{g.tm_hour} h {g.tm_min:02d}' if g.tm_min else f'{g.tm_hour} h'


def texte_quand(t0, t):
    """« aujourd'hui à 18 h 30 », « demain à 15 h », « mercredi à 11 h »."""
    j0, j = _paris(t0), _paris(t)
    d0, d = datetime.date(j0.tm_year, j0.tm_mon, j0.tm_mday), datetime.date(j.tm_year, j.tm_mon, j.tm_mday)
    ecart = (d0 - d).days
    jour = "aujourd'hui" if ecart == 0 else 'demain' if ecart == 1 else JOURS[j0.tm_wday]
    return f'{jour} à {texte_heure(t0)}'


# ================================================================ calendrier
def _en_vacances(cfg, d):
    iso = d.isoformat()
    return any(isinstance(p, dict) and str(p.get('debut', '')) <= iso <= str(p.get('fin', '')) for p in cfg['vacances'] or [])


def heures_du_jour(cfg, d):
    """Heures de début (« HH:MM », heure de Paris) des tournois de ce jour (datetime.date)."""
    if _en_vacances(cfg, d):
        return sorted({h for h in cfg['creneaux_vacances'] or [] if isinstance(h, str) and RE_HEURE.fullmatch(h)})
    hs = set()
    for c in cfg['creneaux'] or []:
        if isinstance(c, dict) and d.weekday() in (c.get('jours') or []):
            hs |= {h for h in c.get('heures') or [] if isinstance(h, str) and RE_HEURE.fullmatch(h)}
    return sorted(hs)


def creneaux(cfg, debut, fin):
    """Débuts des tournois du calendrier avec debut <= t0 < fin : liste triée de (t0, cle)."""
    fmt = cfg['format'] if cfg['format'] in FORMATS else 'duel'
    g, g2 = _paris(debut), _paris(fin)
    d = datetime.date(g.tm_year, g.tm_mon, g.tm_mday) - datetime.timedelta(days=1)
    dfin = datetime.date(g2.tm_year, g2.tm_mon, g2.tm_mday) + datetime.timedelta(days=1)
    res = set()
    while d <= dfin:
        for hm in heures_du_jour(cfg, d):
            h, mi = int(hm[:2]), int(hm[3:])
            t0 = heure_paris(d.year, d.month, d.day, h, mi)
            if debut <= t0 < fin:
                res.add((t0, f'{d.isoformat()}-{h:02d}{mi:02d}-{fmt}'))
        d += datetime.timedelta(days=1)
    return sorted(res)


def _nom_tournoi(cfg, t0):
    fmt = FORMATS.get(cfg['format'], FORMATS['duel'])
    return f"Tournoi {fmt['nom']} · {texte_heure(t0)}"


def _creer_tournoi(db, cfg, cle, t0, t, nom=None, mini=None, maxi=None):
    fmt = cfg['format'] if cfg['format'] in FORMATS else 'duel'
    mode = FORMATS[fmt]['mode']
    if mode not in MODES_PUBLICS:  # jamais un mode réservé au staff
        mode = 'melee'
    insc = t0 - cfg['inscriptions_avant']
    cur = db.execute("""INSERT OR IGNORE INTO tournois(cle, nom, format, mode, saison, debut, inscriptions_le, presence_le, fermeture_le,
        etat, min_joueurs, max_joueurs, reglages, cree_le) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                     (cle, nom or _nom_tournoi(cfg, t0), fmt, mode, int(cfg['saison']), t0, insc, t0 - cfg['presence_avant'],
                      t0 - cfg['fermeture_avant'], 'inscriptions' if t >= insc else 'annonce',
                      mini or cfg['min_joueurs'], maxi or cfg['max_joueurs'], json.dumps(cfg, ensure_ascii=False), t))
    if cur.rowcount:
        _journal(db, cur.lastrowid, None, f'Tournoi créé : {nom or _nom_tournoi(cfg, t0)} ({texte_quand(t0, t)})', {'cle': cle}, t)
        return cur.lastrowid
    return None


def _calendrier(db, cfg, t):
    """Étape 1 : les tournois des prochaines 24 h existent (INSERT OR IGNORE sur la clé : jamais deux fois) ;
    un créneau retiré du calendrier (ou les tournois arrêtés) → le tournoi encore « annoncé » est annulé."""
    if not cfg['actif']:
        if db.execute("SELECT 1 FROM tournois WHERE etat='annonce' LIMIT 1").fetchone():
            with _Ecriture(db):
                for l in db.execute("SELECT id FROM tournois WHERE etat='annonce'").fetchall():
                    _annuler(db, l['id'], 'les tournois sont arrêtés pour le moment', t)
        return
    voulus = [(t0, cle) for t0, cle in creneaux(cfg, t, t + cfg['annonce_avant'] + 1) if t < t0 - cfg['fermeture_avant']]
    deja = {l['cle'] for l in db.execute('SELECT cle FROM tournois WHERE debut >= ?', (t - 86400,))}
    manquants = [(t0, cle) for t0, cle in voulus if cle not in deja]
    annonces = db.execute("SELECT id, cle, debut FROM tournois WHERE etat='annonce'").fetchall()
    cles_ok = {cle for _, cle in creneaux(cfg, t - 86400, t + 8 * 86400)}
    retires = [l['id'] for l in annonces if RE_CLE_CALENDRIER.fullmatch(l['cle']) and l['cle'] not in cles_ok]
    if not manquants and not retires:
        return
    with _Ecriture(db):
        for t0, cle in manquants:
            _creer_tournoi(db, cfg, cle, t0, t)
        for tid in retires:
            _annuler(db, tid, 'retiré du calendrier', t)


# ================================================================ avancer tout seul (comme le robot)
def avancer_si_besoin():
    """Appelé à CHAQUE requête (api.traiter). Rapide : un test en mémoire ; au plus un passage toutes les 2 s par
    processus ; un seul passage à la fois (verrou, sans attendre) ; ne bloque JAMAIS le jeu (erreurs notées)."""
    t = horloge()
    if t < _prochaine[0] or t < _rien_avant[0]:
        return None
    if not _verrou.acquire(blocking=False):  # une autre requête s'en occupe déjà
        return None
    try:
        _prochaine[0] = t + 2
        db = api.connexion()
        try:
            _rien_avant[0] = avancer(db, t)
            return _rien_avant[0]
        finally:
            db.close()
    except Exception as e:  # jamais bloquant
        api.noter_erreur('/tournois', e)
        return None
    finally:
        _verrou.release()


def reveiller():
    """Quelque chose a changé (réglages, tournoi spécial) : le prochain avancer_si_besoin() passe tout de suite."""
    _prochaine[0] = 0.0
    _rien_avant[0] = 0.0


def avancer(db, t=None):
    """Fait avancer tous les tournois. Renvoie l'heure du prochain travail (au plus 60 s plus tard).
    Chaque changement est une petite transaction BEGIN IMMEDIATE qui relit l'état avant d'écrire : deux processus
    (ou deux fils) qui avancent en même temps ne font jamais deux fois la même chose."""
    t = horloge() if t is None else t
    _assurer_tables(db)
    cfg = reglages(db)
    prochain = t + 60
    try:
        _calendrier(db, cfg, t)
    except Exception as e:
        _fermer_transaction(db)
        api.noter_erreur('/tournois/calendrier', e)
    for l in db.execute("""SELECT id, etat, inscriptions_le, presence_le, debut FROM tournois
            WHERE etat IN ('annonce','inscriptions','tirage','en_cours') ORDER BY debut""").fetchall():
        try:
            prochain = min(prochain, _avancer_tournoi(db, l, t))
        except Exception as e:  # un tournoi en panne ne bloque pas les autres
            _fermer_transaction(db)
            api.noter_erreur('/tournois', e)
            prochain = min(prochain, t + 2)
    if t >= _menage_le[0]:
        _menage_le[0] = t + 3600
        try:
            _menage(db, t)
        except Exception as e:
            _fermer_transaction(db)
            api.noter_erreur('/tournois/menage', e)
    _signaler_problemes(t)  # hors transaction
    return max(prochain, t + 1)


def _avancer_tournoi(db, l, t):
    e = l['etat']
    if e == 'annonce' and t < l['inscriptions_le']:
        return l['inscriptions_le']
    if e in ('annonce', 'inscriptions') and t < l['debut']:
        if e == 'annonce':
            with _Ecriture(db):
                if db.execute("UPDATE tournois SET etat='inscriptions' WHERE id=? AND etat='annonce'", (l['id'],)).rowcount:
                    _journal(db, l['id'], None, 'Inscriptions ouvertes', None, t)
        return l['debut'] if t >= l['presence_le'] else min(l['presence_le'], l['debut'])
    with _Ecriture(db):
        tr = _tournoi(db, l['id'])
        if tr and tr['etat'] in ('annonce', 'inscriptions', 'tirage') and t >= tr['debut']:
            _tirer(db, tr, t)
            tr = _tournoi(db, l['id'])
        if tr and tr['etat'] == 'en_cours':
            _avancer_en_cours(db, tr, _cfg(tr), t)
    return t + 2


def _tournoi(db, tid):
    l = db.execute('SELECT * FROM tournois WHERE id=?', (tid,)).fetchone()
    return dict(l) if l else None


def _match(db, mid):
    l = db.execute('SELECT * FROM tournois_matchs WHERE id=?', (mid,)).fetchone()
    return dict(l) if l else None


def _ins(db, tid, jid):
    l = db.execute('SELECT * FROM tournois_inscrits WHERE tournoi_id=? AND joueur_id=?', (tid, jid)).fetchone()
    return dict(l) if l else None


def _manche_courante(db, mid):
    l = db.execute('SELECT * FROM tournois_manches WHERE match_id=? ORDER BY numero DESC, essai DESC LIMIT 1', (mid,)).fetchone()
    return dict(l) if l else None


def _menage(db, t):
    """Une fois par heure : empreintes réseau effacées 1 h après la fin, vieux journal, vieilles manches ;
    et les gemmes pas encore versées (passe_royal absent au moment de la fin) sont versées si c'est possible."""
    with _Ecriture(db):
        db.execute("""DELETE FROM tournois_reseaux WHERE tournoi_id IN (SELECT id FROM tournois WHERE etat IN ('fini','annule')
            AND COALESCE(fini_le, debut) < ?)""", (t - 3600,))
        db.execute('DELETE FROM tournois_journal WHERE cree_le < ?', (t - 90 * 86400,))
        vieux = 'SELECT m.id FROM tournois_matchs m JOIN tournois t ON t.id = m.tournoi_id WHERE t.debut < ?'
        db.execute(f'DELETE FROM tournois_resultats WHERE match_id IN ({vieux})', (t - 180 * 86400,))
        db.execute(f'DELETE FROM tournois_manches WHERE match_id IN ({vieux})', (t - 180 * 86400,))
        db.execute(f'DELETE FROM tournois_contestations WHERE match_id IN ({vieux})', (t - 180 * 86400,))
        if gemmes_disponibles():
            for r in db.execute('SELECT * FROM tournois_recompenses WHERE verse=0 AND gemmes>0 AND retire=0 LIMIT 200').fetchall():
                if _crediter(db, r['joueur_id'], r['gemmes'], 'tournoi', f"tournoi:{r['tournoi_id']}:{r['joueur_id']}"):
                    db.execute('UPDATE tournois_recompenses SET verse=1 WHERE tournoi_id=? AND joueur_id=?', (r['tournoi_id'], r['joueur_id']))
        else:
            n = db.execute('SELECT COUNT(*) FROM tournois_recompenses WHERE verse=0 AND gemmes>0 AND retire=0').fetchone()[0]
            if n:
                _problemes['gemmes'] = f'passe_royal.crediter_gemmes est absent : {n} récompense(s) de tournoi pas encore versée(s)'


# ================================================================ gemmes et XP (toujours par passe_royal)
def gemmes_disponibles():
    """True si le module des gemmes est bien là (passe_royal.crediter_gemmes)."""
    return hasattr(passe_royal, 'crediter_gemmes') and hasattr(passe_royal, 'solde_gemmes')


def _crediter(db, jid, n, motif, ref):
    """passe_royal.crediter_gemmes dans la transaction en cours (SAVEPOINT : un refus n'annule pas le reste).
    True = versé (ou déjà versé avec la même ref) ; False = pas possible (module absent, réserve pleine…).
    Module absent ou erreur de code : une VRAIE erreur est notée (api.noter_erreur, page « État du serveur ») par
    _signaler_problemes(), APRÈS la transaction (noter_erreur écrit avec sa propre connexion)."""
    if not n:
        return False
    if not gemmes_disponibles():
        _problemes['gemmes'] = 'passe_royal.crediter_gemmes est absent : les gemmes des tournois ne sont pas versées (passe_royal.py envoyé au serveur ?)'
        _journal(db, 0, None, f'Gemmes pas encore versées à {api.code_court(jid)} ({n}) : module des gemmes absent, nouvel essai toutes les heures')
        return False
    db.execute('SAVEPOINT gemmes_tournoi')
    try:
        passe_royal.crediter_gemmes(db, jid, n, motif, ref)
        db.execute('RELEASE gemmes_tournoi')
        return True
    except Exception as e:
        db.execute('ROLLBACK TO gemmes_tournoi')
        db.execute('RELEASE gemmes_tournoi')
        if not isinstance(e, api.Erreur):  # pas un refus normal (réserve pleine…) : une erreur de code
            _problemes['gemmes'] = f'crediter_gemmes : {type(e).__name__}: {str(e)[:100]}'
        _journal(db, 0, None, f'Gemmes pas versées à {api.code_court(jid)} ({n}) : {getattr(e, "message", None) or type(e).__name__}')
        return False


_problemes = {}            # problèmes vus pendant une transaction, notés ensuite par _signaler_problemes()
_problemes_notes = {}      # quoi → heure de la dernière note (une par heure au plus)


def _signaler_problemes(t):
    """Note les problèmes vus (module des gemmes absent…) dans les erreurs du serveur, une fois par heure au plus.
    Toujours appelé HORS transaction (api.noter_erreur écrit avec sa propre connexion)."""
    for quoi, texte in list(_problemes.items()):
        _problemes.pop(quoi, None)
        if t - _problemes_notes.get(quoi, -1e12) >= 3600:
            _problemes_notes[quoi] = t
            api.noter_erreur('/tournois/' + quoi, RuntimeError(texte))


def _ajouter_xp(db, cfg, jid, xp, ref):
    """XP de passe : seulement si le réglage xp_passe est allumé ET si passe_royal.ajouter_xp existe."""
    f = getattr(passe_royal, 'ajouter_xp', None)
    if not cfg.get('xp_passe') or not f or not xp:
        return 0
    db.execute('SAVEPOINT xp_tournoi')
    try:
        n = f(db, jid, xp, 'tournoi', ref)
        db.execute('RELEASE xp_tournoi')
        return int(n or 0)
    except Exception as e:
        db.execute('ROLLBACK TO xp_tournoi')
        db.execute('RELEASE xp_tournoi')
        _journal(db, 0, None, f'XP de passe pas donnée à {api.code_court(jid)} : {type(e).__name__}')
        return 0


def _xp_donnee(db, jid, tid):
    """XP de passe VRAIMENT donnée à ce joueur pour ce tournoi (manches + champion), lue par passe_royal.xp_donnee :
    0 si xp_passe est éteint, si le passe n'est pas ouvert ou si le plafond du jour a tout pris."""
    f = getattr(passe_royal, 'xp_donnee', None)
    if not f:
        return 0
    try:
        return max(0, int(f(db, jid, f'tournoi:{tid}:') or 0))
    except Exception:
        return 0


# ================================================================ tirage du tableau
def ordre_tetes(p):
    """Placement classique des têtes de série dans un tableau de p places (8 : 1-8, 4-5, 2-7, 3-6)."""
    o = [1]
    while len(o) < p:
        m = len(o) * 2
        o = [x for s in o for x in (s, m + 1 - s)]
    return o


def _taille(n):
    p = 2
    while p < n:
        p *= 2
    return p


def manches_gagnantes(tour, nb_tours, taille):
    """1 manche partout ; finale en 2 manches gagnantes ; demi-finales aussi dans un tableau de 4 ; au-delà de
    16 places, tout en 1 manche (pour tenir l'heure)."""
    if taille > 16:
        return 1
    if tour == nb_tours:
        return 2
    if tour == nb_tours - 1 and taille == 4:
        return 2
    return 1


def nom_tour(tour, nb_tours):
    reste = nb_tours - tour
    return {0: 'Finale', 1: 'Demi-finale', 2: 'Quart de finale', 3: 'Huitième de finale'}.get(reste, f'Tour {tour}')


def _separer_groupes(places, groupes):
    """Deux joueurs du même groupe réseau ne se rencontrent pas au premier tour quand c'est possible :
    on échange le joueur « b » avec celui d'un autre match (le voisin d'abord)."""
    n = len(places) // 2

    def conflit(i):
        a, b = places[2 * i], places[2 * i + 1]
        return bool(a and b and groupes.get(a) and groupes.get(a) == groupes.get(b))
    for i in range(n):
        if not conflit(i):
            continue
        for j in sorted((k for k in range(n) if k != i), key=lambda k: (k != (i ^ 1), abs(k - i))):  # le voisin d'abord
            if not places[2 * j + 1] or not places[2 * j]:
                continue
            places[2 * i + 1], places[2 * j + 1] = places[2 * j + 1], places[2 * i + 1]
            if not conflit(i) and not conflit(j):
                break
            places[2 * i + 1], places[2 * j + 1] = places[2 * j + 1], places[2 * i + 1]
    return places


def _tirer(db, tr, t):
    """Étape 4 (T0) : tableau avec les présents, ou annulation s'ils sont moins que le minimum. Dans la transaction."""
    tid = tr['id']
    if not db.execute("UPDATE tournois SET etat='tirage' WHERE id=? AND etat IN ('annonce','inscriptions')", (tid,)).rowcount:
        return
    cfg = _cfg(tr)
    presents = [dict(l) for l in db.execute(
        "SELECT * FROM tournois_inscrits WHERE tournoi_id=? AND etat='inscrit' AND present_le IS NOT NULL", (tid,))]
    db.execute("UPDATE tournois_inscrits SET etat='absent' WHERE tournoi_id=? AND etat='inscrit' AND present_le IS NULL", (tid,))
    n, mini = len(presents), tr['min_joueurs']
    if n < mini:
        db.execute('UPDATE tournois SET presents=? WHERE id=?', (n, tid))
        _annuler(db, tid, f'pas assez de joueurs ({n} / {mini})', t)
        return
    points = {l['joueur_id']: l['points'] for l in db.execute(
        'SELECT joueur_id, points FROM tournois_palmares WHERE saison=?', (tr['saison'],))}
    ordre = sorted(presents, key=lambda l: (-points.get(l['joueur_id'], 0), secrets.randbelow(1 << 30)))
    taille = _taille(n)
    nb_tours = taille.bit_length() - 1
    places = [ordre[s - 1]['joueur_id'] if s <= n else None for s in ordre_tetes(taille)]
    _separer_groupes(places, {l['joueur_id']: l['groupe_reseau'] for l in presents})
    for tete, l in enumerate(ordre, 1):
        db.execute("UPDATE tournois_inscrits SET etat='en_lice', tete=?, tour_atteint=1 WHERE tournoi_id=? AND joueur_id=?",
                   (tete, tid, l['joueur_id']))
    for tour in range(1, nb_tours + 1):
        for p in range(taille >> tour):
            db.execute('INSERT INTO tournois_matchs(tournoi_id, tour, position, manches_gagnantes, etat) VALUES (?,?,?,?,?)',
                       (tid, tour, p, manches_gagnantes(tour, nb_tours, taille), 'vide'))
    db.execute("UPDATE tournois SET etat='en_cours', presents=?, taille_tableau=?, nb_tours=?, reglages=? WHERE id=?",
               (n, taille, nb_tours, json.dumps(cfg, ensure_ascii=False), tid))
    tr = _tournoi(db, tid)
    exemptions = 0
    for p in range(taille // 2):
        a, b = places[2 * p], places[2 * p + 1]
        m = dict(db.execute('SELECT * FROM tournois_matchs WHERE tournoi_id=? AND tour=1 AND position=?', (tid, p)).fetchone())
        if a and b:
            db.execute("UPDATE tournois_matchs SET joueur_a=?, joueur_b=?, etat='attente' WHERE id=?", (a, b, m['id']))
        else:
            exemptions += 1
            seul = a or b
            db.execute("UPDATE tournois_matchs SET joueur_a=?, joueur_b=?, etat='exempt', gagnant=?, comment='exempt', fini_le=? WHERE id=?",
                       (a, b, seul, t, m['id']))
            _placer_vainqueur(db, tr, _match(db, m['id']), t)
    _journal(db, tid, None, f'Tableau tiré : {n} joueurs, tableau de {taille}, {exemptions} exemption(s)',
             {'places': [i and api.code_court(i) for i in places]}, t)


def _placer_vainqueur(db, tr, m, t):
    """Le match m est terminé : son gagnant (ou personne) va au match suivant (position p // 2, côté p % 2).
    Quand les deux matchs d'avant sont terminés : deux joueurs → « attente » ; un seul → exemption ; aucun → match vide."""
    tour, p = m['tour'], m['position']
    if tour >= tr['nb_tours']:
        return
    suivant = dict(db.execute('SELECT * FROM tournois_matchs WHERE tournoi_id=? AND tour=? AND position=?',
                              (tr['id'], tour + 1, p // 2)).fetchone())
    cote = 'joueur_a' if p % 2 == 0 else 'joueur_b'
    if m['gagnant'] and suivant['etat'] == 'vide':
        db.execute(f'UPDATE tournois_matchs SET {cote}=? WHERE id=?', (m['gagnant'], suivant['id']))
        db.execute("UPDATE tournois_inscrits SET tour_atteint=MAX(tour_atteint, ?) WHERE tournoi_id=? AND joueur_id=? AND etat='en_lice'",
                   (tour + 1, tr['id'], m['gagnant']))
    sources = db.execute('SELECT etat FROM tournois_matchs WHERE tournoi_id=? AND tour=? AND position IN (?,?)',
                         (tr['id'], tour, 2 * (p // 2), 2 * (p // 2) + 1)).fetchall()
    if len(sources) < 2 or any(s['etat'] not in ETATS_FINIS_MATCH for s in sources):
        return
    s = _match(db, suivant['id'])
    if s['etat'] != 'vide':
        return
    a, b = s['joueur_a'], s['joueur_b']
    if a and b:
        db.execute("UPDATE tournois_matchs SET etat='attente' WHERE id=?", (s['id'],))
    elif a or b:
        db.execute("UPDATE tournois_matchs SET etat='exempt', gagnant=?, comment='exempt', fini_le=? WHERE id=?", (a or b, t, s['id']))
        _journal(db, tr['id'], s['id'], f"{nom_tour(s['tour'], tr['nb_tours'])} : {_pseudo(db, tr['id'], a or b)} passe sans jouer (exemption)", None, t)
        _placer_vainqueur(db, tr, _match(db, s['id']), t)
    else:
        db.execute("UPDATE tournois_matchs SET etat='annule', comment='personne', fini_le=? WHERE id=?", (t, s['id']))
        _placer_vainqueur(db, tr, _match(db, s['id']), t)


def _pseudo(db, tid, jid):
    if not jid:
        return 'personne'
    l = db.execute('SELECT pseudo FROM tournois_inscrits WHERE tournoi_id=? AND joueur_id=?', (tid, jid)).fetchone()
    return l['pseudo'] if l else 'Joueur'


# ================================================================ annulation
def _annuler(db, tid, raison, t):
    """Annule proprement (dans la transaction) : aucune récompense, aucun forfait compté."""
    if not db.execute("UPDATE tournois SET etat='annule', raison=?, fini_le=? WHERE id=? AND etat NOT IN ('fini','annule')",
                      (raison[:200], t, tid)).rowcount:
        return False
    db.execute(f"""UPDATE tournois_manches SET etat='annulee', finie_le=? WHERE etat IN ({','.join('?' * len(MANCHE_ACTIVE))})
        AND match_id IN (SELECT id FROM tournois_matchs WHERE tournoi_id=?)""", (t, *MANCHE_ACTIVE, tid))
    db.execute(f"UPDATE tournois_matchs SET etat='annule', fini_le=? WHERE tournoi_id=? AND etat NOT IN ({','.join('?' * len(ETATS_FINIS_MATCH))})",
               (t, tid, *ETATS_FINIS_MATCH))
    _journal(db, tid, None, f'Tournoi annulé : {raison}', None, t)
    return True


# ================================================================ un match, pas à pas
def _avancer_en_cours(db, tr, cfg, t):
    if t >= tr['debut'] + cfg['garde_fou']:
        _garde_fou(db, tr, cfg, t)
    else:
        for _ in range(12):  # plusieurs passes : une exemption peut faire appeler le match suivant tout de suite
            change = False
            for l in db.execute("""SELECT id FROM tournois_matchs WHERE tournoi_id=? AND etat IN ('attente','appel','en_cours','litige')
                    ORDER BY tour, position""", (tr['id'],)).fetchall():
                change |= _traiter_match(db, tr, cfg, l['id'], t)
                if _tournoi(db, tr['id'])['etat'] != 'en_cours':
                    return
            if not change:
                break
    _verifier_fin(db, tr, cfg, t)


def _traiter_match(db, tr, cfg, mid, t):
    """Fait avancer UN match (dans la transaction de l'appelant). True = quelque chose a changé."""
    m = _match(db, mid)
    if not m or m['etat'] in ETATS_FINIS_MATCH or not (m['joueur_a'] and m['joueur_b']):
        return False
    e = m['etat']
    change = False
    if e == 'litige':
        if t >= (m['litige_le'] or t) + cfg['delai_litige']:  # le staff n'a pas décidé : la manche est tranchée
            _litige_sans_staff(db, tr, cfg, m, t)
            return True
        return False
    if e == 'attente':
        _appeler(db, tr, cfg, m, t)
        m = _match(db, mid)
        e, change = m['etat'], True
    if e in ('appel', 'en_cours') and m['limite_le'] and t >= m['limite_le']:
        _decider_temps(db, tr, cfg, m, t, 'limite de temps du match')
        return True
    if e == 'appel':
        return _presence_match(db, tr, cfg, m, t) or change
    if e == 'en_cours':
        return _suivre_manche(db, tr, cfg, m, t) or change
    return change


def _appeler(db, tr, cfg, m, t):
    bo = m['manches_gagnantes']
    if bo > 1 and tr['debut'] + cfg['duree_visee'] - t < cfg['budget_bo3']:
        bo = 1  # « finale express » : il ne reste pas assez de temps pour 2 manches gagnantes
        _journal(db, tr['id'], m['id'], f"{nom_tour(m['tour'], tr['nb_tours'])} express : 1 seule manche (temps restant)", None, t)
    budget = cfg['budget_bo3'] if bo > 1 else cfg['budget_bo1']
    if db.execute("""UPDATE tournois_matchs SET etat='appel', appel_le=?, limite_presence=?, limite_le=?, manches_gagnantes=?
            WHERE id=? AND etat='attente'""", (t, t + cfg['delai_presence_match'], t + budget, bo, m['id'])).rowcount:
        _journal(db, tr['id'], m['id'], f"{nom_tour(m['tour'], tr['nb_tours'])} appelée : {_pseudo(db, tr['id'], m['joueur_a'])} contre "
                 f"{_pseudo(db, tr['id'], m['joueur_b'])}", None, t)


def _pret(ins, m):
    """Prêt = son jeu a dit « disponible » (dans le menu, pas dans une autre partie) APRÈS l'appel du match."""
    return bool(ins and ins['dispo_le'] is not None and m['appel_le'] is not None and ins['dispo_le'] >= m['appel_le'])


def _presence_match(db, tr, cfg, m, t):
    ia, ib = _ins(db, tr['id'], m['joueur_a']), _ins(db, tr['id'], m['joueur_b'])
    pa, pb = _pret(ia, m), _pret(ib, m)
    if pa and pb:
        hote = secrets.choice((m['joueur_a'], m['joueur_b']))
        _nouvelle_manche(db, m, 1, 1, hote, t)
        db.execute("UPDATE tournois_matchs SET etat='en_cours' WHERE id=? AND etat='appel'", (m['id'],))
        _journal(db, tr['id'], m['id'], f"Les deux joueurs sont là : manche 1, hôte {_pseudo(db, tr['id'], hote)}", None, t)
        return True
    if t < m['limite_presence']:
        return False
    if pa or pb:
        gagnant = m['joueur_a'] if pa else m['joueur_b']
        absent = m['joueur_b'] if pa else m['joueur_a']
        _finir_match(db, tr, cfg, m, gagnant, 'forfait', t, etat='forfait', fautifs=(absent,))
        _journal(db, tr['id'], m['id'], f"{_pseudo(db, tr['id'], absent)} n'est pas venu : forfait", None, t)
    else:
        _finir_match(db, tr, cfg, m, None, 'double_forfait', t, etat='double_forfait', fautifs=(m['joueur_a'], m['joueur_b']))
        _journal(db, tr['id'], m['id'], "Aucun des deux joueurs n'est venu : double forfait", None, t)
    return True


def _code_salle(db):
    while True:
        code = 'T' + ''.join(secrets.choice(ALPHABET_SALLE) for _ in range(9))
        if not db.execute('SELECT 1 FROM tournois_manches WHERE code_salle=?', (code,)).fetchone():
            return code


def _nouvelle_manche(db, m, numero, essai, hote, t, code=None, etat='prete', cree_le=None):
    debut = t if cree_le is None else cree_le
    db.execute("""INSERT INTO tournois_manches(match_id, numero, essai, code_salle, hote, etat, cree_le, ouverte_le)
        VALUES (?,?,?,?,?,?,?,?)""", (m['id'], numero, essai, code or _code_salle(db), hote, etat, debut, debut if etat == 'ouverte' else None))


def _autre(m, jid):
    return m['joueur_b'] if jid == m['joueur_a'] else m['joueur_a']


def _vu_recemment(db, tr, cfg, jid, t):
    i = _ins(db, tr['id'], jid)
    return bool(i and i['vu_le'] and t - i['vu_le'] < cfg['vu_recent'])


def _suivre_manche(db, tr, cfg, m, t):
    mc = _manche_courante(db, m['id'])
    if not mc or mc['etat'] not in MANCHE_ACTIVE:
        return False
    if _absences(db, tr, cfg, m, mc, t):
        return True
    e = mc['etat']
    if db.execute('SELECT 1 FROM tournois_resultats WHERE match_id=? AND numero=? AND essai=? LIMIT 1',
                  (m['id'], mc['numero'], mc['essai'])).fetchone():
        return _decider_manche(db, tr, cfg, m, mc, t)
    # salle pas faite à temps : la faute est notée (l'hôte qui ne crée pas / ne lance pas, l'invité qui ne vient pas)
    if e == 'prete' and t - mc['cree_le'] > cfg['delai_salle']:
        return _echec_salle(db, tr, cfg, m, mc, t, "la salle n'a pas été créée à temps", faute=mc['hote'])
    if e == 'ouverte' and t - (mc['ouverte_le'] or mc['cree_le']) > cfg['delai_complete']:
        return _echec_salle(db, tr, cfg, m, mc, t, "l'adversaire n'est pas entré dans la salle", faute=_autre(m, mc['hote']))
    if e == 'complete' and t - (mc['complete_le'] or mc['cree_le']) > cfg['delai_salle']:
        return _echec_salle(db, tr, cfg, m, mc, t, "la manche n'a pas démarré", faute=mc['hote'])
    if e == 'en_jeu':
        return _decider_manche(db, tr, cfg, m, mc, t)
    return False


def _absences(db, tr, cfg, m, mc, t):
    """Un joueur qui n'interroge plus le serveur depuis 90 s (sans résultat envoyé) perd la manche ; 180 s : le match."""
    a, b = m['joueur_a'], m['joueur_b']
    ia, ib = _ins(db, tr['id'], a), _ins(db, tr['id'], b)
    base = m['appel_le'] or 0
    absa, absb = t - max(ia['vu_le'] or 0, base), t - max(ib['vu_le'] or 0, base)
    envoyes = {r['joueur_id'] for r in db.execute('SELECT joueur_id FROM tournois_resultats WHERE match_id=? AND numero=? AND essai=?',
                                                  (m['id'], mc['numero'], mc['essai']))}
    if absa >= cfg['absence_match'] and absb >= cfg['absence_match']:
        _finir_match(db, tr, cfg, m, None, 'double_forfait', t, etat='double_forfait', fautifs=(a, b))
        _journal(db, tr['id'], m['id'], 'Les deux joueurs ont quitté le tournoi : double forfait', None, t)
        return True
    for parti, reste, absent_depuis in ((a, b, absa), (b, a, absb)):
        autre_abs = absb if parti == a else absa
        if absent_depuis >= cfg['absence_match'] and autre_abs < cfg['absence']:
            _finir_match(db, tr, cfg, m, reste, 'forfait', t, etat='forfait', fautifs=(parti,))
            _journal(db, tr['id'], m['id'], f"{_pseudo(db, tr['id'], parti)} ne répond plus depuis {absent_depuis} s : forfait", None, t)
            return True
    # perdre la MANCHE : l'absence compte depuis le début de cette manche (une seule manche perdue par tranche de 90 s)
    debut_manche = max(base, mc['cree_le'])
    absa_m, absb_m = t - max(ia['vu_le'] or 0, debut_manche), t - max(ib['vu_le'] or 0, debut_manche)
    for parti, reste, absent_depuis, autre_abs in ((a, b, absa_m, absb), (b, a, absb_m, absa)):
        if absent_depuis >= cfg['absence'] and parti not in envoyes and autre_abs < cfg['absence']:
            _journal(db, tr['id'], m['id'], f"{_pseudo(db, tr['id'], parti)} ne répond plus depuis {absent_depuis} s : il perd la manche", None, t)
            _gagner_manche(db, tr, cfg, m, mc, reste, 'abandon', t)
            if _match(db, m['id'])['etat'] in ETATS_FINIS_MATCH:  # cette absence lui a fait perdre le match : il a abandonné
                db.execute('UPDATE tournois_inscrits SET forfait=1, forfait_le=? WHERE tournoi_id=? AND joueur_id=?', (t, tr['id'], parti))
            return True
    return False


def _echec_salle(db, tr, cfg, m, mc, t, raison, faute=None):
    """La salle secrète n'a pas marché : nouvel essai (rôles échangés, nouveau code) ; après 2 essais ratés :
    le joueur encore là gagne ; sinon, si un seul des deux a fait rater les salles (hôte qui ne crée pas la salle,
    invité qui ne vient pas, sans dire « je n'y arrive pas »), l'autre gagne la manche ; sinon « connexion impossible
    entre vous deux » → tirage au sort du match. faute = le joueur qui a fait rater CET essai (None : panne déclarée)."""
    if not db.execute(f"""UPDATE tournois_manches SET etat='rejouee', comment='echec_salle', faute=?, finie_le=?
            WHERE match_id=? AND numero=? AND essai=? AND etat IN ({','.join('?' * len(MANCHE_ACTIVE))})""",
                      (faute, t, m['id'], mc['numero'], mc['essai'], *MANCHE_ACTIVE)).rowcount:
        return False
    echecs = db.execute("SELECT COUNT(*) FROM tournois_manches WHERE match_id=? AND numero=? AND comment='echec_salle'",
                        (m['id'], mc['numero'])).fetchone()[0]
    if echecs < cfg['essais_salle']:
        _nouvelle_manche(db, m, mc['numero'], mc['essai'] + 1, _autre(m, mc['hote']), t)
        _journal(db, tr['id'], m['id'], f'Salle en panne ({raison}) : nouvel essai, rôles échangés', None, t)
        return True
    a, b = m['joueur_a'], m['joueur_b']
    la = [j for j in (a, b) if _vu_recemment(db, tr, cfg, j, t)]
    if len(la) == 1:
        _journal(db, tr['id'], m['id'], f'Salle en panne {echecs} fois ({raison}) : {_pseudo(db, tr["id"], _autre(m, la[0]))} ne répond plus', None, t)
        _gagner_manche(db, tr, cfg, m, mc, la[0], 'abandon', t, deja_close=True)
        return True
    fautes = {l['faute'] for l in db.execute("""SELECT faute FROM tournois_manches WHERE match_id=? AND numero=? AND comment='echec_salle'
        AND faute IS NOT NULL""", (m['id'], mc['numero']))} & {a, b}
    if len(fautes) == 1:  # un seul des deux a fait rater les salles (sans dire qu'il n'y arrivait pas) : il perd la manche
        fautif = fautes.pop()
        _journal(db, tr['id'], m['id'], f'Salle ratée {echecs} fois, toujours à cause de {_pseudo(db, tr["id"], fautif)} '
                 f'(salle pas créée, pas lancée ou pas rejointe) : il perd la manche', None, t)
        _gagner_manche(db, tr, cfg, m, mc, _autre(m, fautif), 'abandon', t, deja_close=True)
        return True
    gagnant = secrets.choice((a, b))
    _journal(db, tr['id'], m['id'], f'Connexion impossible entre les deux joueurs ({echecs} essais) : '
             f'{_pseudo(db, tr["id"], gagnant)} gagne au tirage au sort', None, t)
    _finir_match(db, tr, cfg, m, gagnant, 'connexion', t, etat='decide')
    if m['tour'] == 1:  # la moitié des matchs du 1er tour sans connexion : service en panne → tournoi annulé
        reels = db.execute("SELECT COUNT(*) FROM tournois_matchs WHERE tournoi_id=? AND tour=1 AND etat!='exempt'", (tr['id'],)).fetchone()[0]
        rates = db.execute("SELECT COUNT(*) FROM tournois_matchs WHERE tournoi_id=? AND tour=1 AND comment='connexion'", (tr['id'],)).fetchone()[0]
        if reels and rates * 2 >= reels:
            _annuler(db, tr['id'], 'problème de connexion', t)
    return True


# ---------------------------------------------------------------- résultats d'une manche (règles R1 à R6)
def _coupure(r):
    return r['issue'] == 'interrompue' or r['fin'] == 'hote_perdu' or (r['issue'] == 'gagne' and r['fin'] == 'adversaire_parti')


def _places_manche(db, tr, m, mc):
    """Les parties que le JEU a enregistrées (POST /api/parties, une seule ligne par joueur et par partie) pour la
    partie de cette manche (le partie_id déclaré par l'hôte), dans le mode du tournoi, à 2 joueurs :
    {joueur: (place, cree_le)}. Seuls les deux joueurs du match comptent."""
    pid = mc['partie_id']
    if not pid:
        return {}
    return {l['joueur_id']: (l['place'], l['cree_le']) for l in db.execute(
        'SELECT joueur_id, place, cree_le FROM parties WHERE partie_id=? AND joueur_id IN (?,?) AND mode=? AND nb_joueurs=2',
        (pid, m['joueur_a'], m['joueur_b'], tr['mode']))}


def _partie_des_deux(db, tr, cfg, m, mc, gagnant=None):
    """La partie de la manche est-elle confirmée par les DEUX joueurs ?
    → (gagnant, None) : les deux parties enregistrées disent la même chose (places 1 et 2) ET la manche a duré au moins
      duree_min_manche à l'heure du SERVEUR (de « en_jeu » à l'envoi des parties) ; si gagnant est donné, il doit être
      celui à la place 1 ;
    → (None, 'manque') : une des deux parties n'est pas (encore) arrivée ;
    → (None, raison) : elles ne sont pas d'accord, ou c'est trop court.
    Une seule partie (celle d'un seul joueur) ne prouve JAMAIS rien : elle peut être fabriquée."""
    places = _places_manche(db, tr, m, mc)
    if len(places) < 2:
        return None, 'manque'
    a, b = m['joueur_a'], m['joueur_b']
    if sorted((places[a][0], places[b][0])) != [1, 2]:
        return None, 'parties pas d\'accord'
    premier = a if places[a][0] == 1 else b
    if gagnant and premier != gagnant:
        return None, 'parties pas d\'accord avec les résultats'
    debut = mc['en_jeu_le']
    if debut is None or min(places[a][1], places[b][1]) - debut < cfg['duree_min_manche']:
        return None, 'manche trop courte'
    return premier, None


def _decider_manche(db, tr, cfg, m, mc, t):
    a, b = m['joueur_a'], m['joueur_b']
    res = {r['joueur_id']: dict(r) for r in db.execute('SELECT * FROM tournois_resultats WHERE match_id=? AND numero=? AND essai=?',
                                                       (m['id'], mc['numero'], mc['essai']))}
    ra, rb = res.get(a), res.get(b)
    if ra and rb:
        return _deux_resultats(db, tr, cfg, m, mc, ra, rb, t)
    seul = ra or rb
    if seul:
        jid = seul['joueur_id']
        autre = _autre(m, jid)
        if _coupure(seul) and not _vu_recemment(db, tr, cfg, autre, t):   # R2 : l'autre est vraiment parti
            _gagner_manche(db, tr, cfg, m, mc, jid, 'abandon', t)
            return True
        if t - seul['cree_le'] < cfg['attente_second_resultat']:
            return False
        # R3 : un seul résultat au bout de 120 s. Il ne fait JAMAIS gagner celui qui l'envoie si l'autre est encore là
        # (même avec « sa » partie enregistrée : il a pu la fabriquer). Avouer sa défaite, lui, est toujours accepté.
        if not _vu_recemment(db, tr, cfg, autre, t) or seul['issue'] == 'perdu':
            return _appliquer_seul(db, tr, cfg, m, mc, seul, t)
        return _rejouer(db, tr, cfg, m, mc, t, 'un_seul_resultat', 'un seul résultat reçu', sinon='litige')
    # R6 : aucun résultat 12 min après le début du jeu
    if mc['etat'] == 'en_jeu' and t - (mc['en_jeu_le'] or mc['cree_le']) > cfg['duree_manche_max']:
        return _rejouer(db, tr, cfg, m, mc, t, 'aucun_resultat', 'aucun résultat reçu', sinon='hasard', une_fois=True)
    return False


def _appliquer_seul(db, tr, cfg, m, mc, r, t):
    """Un seul résultat, et l'autre joueur est parti (ou c'est un aveu de défaite). « terrain » (gemmes de victoire, XP)
    seulement si les parties des DEUX joueurs confirment ; sinon « abandon » (le tableau avance, sans gemme de victoire)."""
    jid, autre = r['joueur_id'], _autre(m, r['joueur_id'])
    if _coupure(r):
        _gagner_manche(db, tr, cfg, m, mc, jid, 'abandon', t)
        return True
    if r['issue'] not in ('gagne', 'perdu'):
        return _egalite(db, tr, cfg, m, mc, t)
    gagnant = jid if r['issue'] == 'gagne' else autre
    confirme, _ = _partie_des_deux(db, tr, cfg, m, mc, gagnant)
    _gagner_manche(db, tr, cfg, m, mc, gagnant, 'terrain' if confirme else 'abandon', t)
    return True


def _egalite(db, tr, cfg, m, mc, t):
    """R5 : on rejoue si le budget du match le permet, sinon tirage au sort (noté)."""
    if m['limite_le'] and t + cfg['duree_manche_max'] < m['limite_le']:
        return _rejouer(db, tr, cfg, m, mc, t, 'egalite', 'égalité', sinon='hasard')
    gagnant = secrets.choice((m['joueur_a'], m['joueur_b']))
    _journal(db, tr['id'], m['id'], f"Égalité et plus de temps : {_pseudo(db, tr['id'], gagnant)} gagne la manche au tirage au sort", None, t)
    _gagner_manche(db, tr, cfg, m, mc, gagnant, 'hasard', t)
    return True


def _dit_gagnant(m, r):
    """Le gagnant d'après UN résultat envoyé (None : égalité ou partie interrompue)."""
    if r['issue'] == 'gagne':
        return r['joueur_id']
    if r['issue'] == 'perdu':
        return _autre(m, r['joueur_id'])
    return None


def _deux_resultats(db, tr, cfg, m, mc, ra, rb, t):
    a, b = m['joueur_a'], m['joueur_b']
    if ra['issue'] == 'egalite' and rb['issue'] == 'egalite':  # R5
        return _egalite(db, tr, cfg, m, mc, t)
    ga, gb = _dit_gagnant(m, ra), _dit_gagnant(m, rb)
    if _coupure(ra) or _coupure(rb):  # R2 : coupure
        if ga and ga == gb:  # les deux disent le même gagnant (l'autre est parti) : pas de doute
            _gagner_manche(db, tr, cfg, m, mc, ga, 'abandon', t)
            return True
        partis = [j for j in (a, b) if not _vu_recemment(db, tr, cfg, j, t)]
        if len(partis) == 1:  # celui qui est vraiment parti perd la manche
            _gagner_manche(db, tr, cfg, m, mc, _autre(m, partis[0]), 'abandon', t)
            return True
        # les deux sont encore là : c'est une panne → on rejoue (2 fois au plus par match), sinon tirage au sort
        return _rejouer(db, tr, cfg, m, mc, t, 'coupure', 'coupure de la partie', sinon='hasard')
    meme_partie = bool(ra['partie_id']) and ra['partie_id'] == rb['partie_id'] == mc['partie_id']
    coherent = abs(ra['mes_kills'] - rb['ses_kills']) <= 1 and abs(ra['ses_kills'] - rb['mes_kills']) <= 1
    if ga and ga == gb and meme_partie and coherent:  # R1 : les deux sont d'accord
        confirme, pourquoi = _partie_des_deux(db, tr, cfg, m, mc, ga)
        if not confirme and pourquoi == 'manque' and t - max(ra['cree_le'], rb['cree_le']) < cfg['attente_parties']:
            return False  # les parties enregistrées par le jeu arrivent juste après les résultats : on les attend un peu
        if confirme:
            _gagner_manche(db, tr, cfg, m, mc, ga, 'terrain', t)
        else:  # d'accord, mais pas confirmé par les deux parties : le tableau avance, sans gemme de victoire ni XP
            _journal(db, tr['id'], m['id'], f"Manche {mc['numero']} : résultats d'accord mais partie pas confirmée ({pourquoi}) → "
                     'elle compte pour le tableau, sans gemme de victoire', None, t)
            _gagner_manche(db, tr, cfg, m, mc, ga, 'accord', t)
        return True
    return _contradiction(db, tr, cfg, m, mc, ra, rb, t)


def _noter_menteur(db, tr, m, jid, t, texte):
    """Le joueur qui a envoyé un faux résultat (reconnu par les deux parties enregistrées, le robot ou le staff) :
    un forfait compté (3 forfaits en 7 jours = plus de tournoi pendant 24 h) et une ligne au journal."""
    db.execute('UPDATE tournois_inscrits SET forfait=1, forfait_le=? WHERE tournoi_id=? AND joueur_id=?', (t, tr['id'], jid))
    db.execute('UPDATE tournois_matchs SET a_verifier=1 WHERE id=?', (m['id'],))
    _journal(db, tr['id'], m['id'], f"{_pseudo(db, tr['id'], jid)} : faux résultat ({texte}) → un forfait compté", None, t)


def _trancher(db, tr, cfg, m, mc, resultats):
    """Résultats contraires (ou un seul) : qui a VRAIMENT gagné ? → (gagnant, menteur, texte) ou (None, None, None).
    1) les parties enregistrées des DEUX joueurs, quand elles disent la même chose ; 2) les preuves du robot modérateur.
    menteur = celui dont le résultat disait « gagné » alors qu'il a perdu (forfait compté)."""
    a, b = m['joueur_a'], m['joueur_b']
    gagnant, texte = None, None
    places = _places_manche(db, tr, m, mc)
    if len(places) == 2 and sorted((places[a][0], places[b][0])) == [1, 2]:
        gagnant = a if places[a][0] == 1 else b
        texte = 'les deux parties enregistrées sont d\'accord'
    else:
        pids = [mc['partie_id']] if mc['partie_id'] else []
        try:
            import robot  # le robot modérateur (déjà chargé par api)
            preuves = {j: bool(robot.analyser_joueur(db, j, pids)['preuves']) for j in (a, b)}
        except Exception:
            preuves = {a: False, b: False}
        if preuves[a] != preuves[b]:
            gagnant = b if preuves[a] else a
            texte = 'le robot a des preuves de triche'
    if not gagnant:
        return None, None, None
    perdant = _autre(m, gagnant)
    r = resultats.get(perdant)
    menteur = perdant if r and r['issue'] == 'gagne' else None
    return gagnant, menteur, texte


def _contradiction(db, tr, cfg, m, mc, ra, rb, t):
    """R4 : 1) les parties enregistrées des deux joueurs (jamais celle d'un seul) ; 2) les preuves du robot ;
    3) on rejoue une fois ; 4) litige (staff, 10 min ; sinon tirage au sort de la manche, noté)."""
    resultats = {r['joueur_id']: r for r in (ra, rb) if r}
    gagnant, menteur, texte = _trancher(db, tr, cfg, m, mc, resultats)
    if gagnant:
        _journal(db, tr['id'], m['id'], f"Résultats contraires : {texte} → victoire de {_pseudo(db, tr['id'], gagnant)}", None, t)
        if menteur:
            _noter_menteur(db, tr, m, menteur, t, texte)
        _gagner_manche(db, tr, cfg, m, mc, gagnant, 'regle', t)
        return True
    deja = db.execute("SELECT COUNT(*) FROM tournois_manches WHERE match_id=? AND comment='contradiction'", (m['id'],)).fetchone()[0]
    if not deja and m['rejeux'] < cfg['rejeux_max']:
        return _rejouer(db, tr, cfg, m, mc, t, 'contradiction', 'résultats contraires', sinon='litige')
    db.execute(f"UPDATE tournois_manches SET etat='litige', comment='litige', finie_le=? WHERE match_id=? AND numero=? AND essai=?",
               (t, m['id'], mc['numero'], mc['essai']))
    db.execute("UPDATE tournois_matchs SET etat='litige', litige_le=?, a_verifier=1 WHERE id=? AND etat='en_cours'", (t, m['id']))
    _journal(db, tr['id'], m['id'], f"Litige : résultats pas d'accord encore une fois. Le staff a {cfg['delai_litige'] // 60} min pour décider, "
             'sinon la manche est tirée au sort', None, t)
    return True


def _litige_sans_staff(db, tr, cfg, m, t):
    """Le staff n'a pas décidé à temps : les parties enregistrées (arrivées en retard ?) ou le robot tranchent ; sinon la
    MANCHE est tirée au sort (noté, match « à vérifier »). Jamais les deux joueurs éliminés : un tricheur qui envoie
    exprès un faux résultat ne peut plus faire sortir son adversaire avec lui."""
    mc = db.execute("SELECT * FROM tournois_manches WHERE match_id=? AND etat='litige' ORDER BY numero DESC, essai DESC LIMIT 1",
                    (m['id'],)).fetchone()
    if not db.execute("UPDATE tournois_matchs SET etat='en_cours', a_verifier=1 WHERE id=? AND etat='litige'", (m['id'],)).rowcount:
        return False
    m = _match(db, m['id'])
    if not mc:  # (ne devrait pas arriver) pas de manche en litige : tirage au sort du match
        g = secrets.choice((m['joueur_a'], m['joueur_b']))
        _journal(db, tr['id'], m['id'], f"Litige pas réglé par le staff à temps : {_pseudo(db, tr['id'], g)} passe au tirage au sort", None, t)
        _finir_match(db, tr, cfg, m, g, 'hasard', t, etat='decide')
        return True
    mc = dict(mc)
    resultats = {r['joueur_id']: dict(r) for r in db.execute('SELECT * FROM tournois_resultats WHERE match_id=? AND numero=? AND essai=?',
                                                             (m['id'], mc['numero'], mc['essai']))}
    gagnant, menteur, texte = _trancher(db, tr, cfg, m, mc, resultats)
    if gagnant:
        comment = 'regle'
        _journal(db, tr['id'], m['id'], f"Litige pas réglé par le staff à temps : {texte} → manche pour {_pseudo(db, tr['id'], gagnant)}", None, t)
        if menteur:
            _noter_menteur(db, tr, m, menteur, t, texte)
    else:
        gagnant, comment = secrets.choice((m['joueur_a'], m['joueur_b'])), 'hasard'
        _journal(db, tr['id'], m['id'], f"Litige pas réglé par le staff à temps : {_pseudo(db, tr['id'], gagnant)} gagne la manche "
                 'au tirage au sort (match à vérifier par le staff)', None, t)
    db.execute("UPDATE tournois_manches SET etat='finie', finie_le=? WHERE match_id=? AND numero=? AND essai=?",
               (t, m['id'], mc['numero'], mc['essai']))
    _gagner_manche(db, tr, cfg, m, mc, gagnant, comment, t, deja_close=True)
    return True


def _rejouer(db, tr, cfg, m, mc, t, code, texte, sinon='hasard', une_fois=False):
    """On rejoue la manche (nouvel essai, rôles échangés, nouveau code), 2 fois au plus par match.
    Sinon : sinon = 'hasard' (tirage au sort), 'litige', ou l'identifiant du joueur qui gagne."""
    deja = db.execute('SELECT COUNT(*) FROM tournois_manches WHERE match_id=? AND comment=?', (m['id'], code)).fetchone()[0]
    if m['rejeux'] < cfg['rejeux_max'] and not (une_fois and deja):
        db.execute(f"""UPDATE tournois_manches SET etat='rejouee', comment=?, finie_le=? WHERE match_id=? AND numero=? AND essai=?""",
                   (code, t, m['id'], mc['numero'], mc['essai']))
        db.execute('UPDATE tournois_matchs SET rejeux=rejeux+1 WHERE id=?', (m['id'],))
        _nouvelle_manche(db, m, mc['numero'], mc['essai'] + 1, _autre(m, mc['hote']), t)
        _journal(db, tr['id'], m['id'], f"Manche {mc['numero']} rejouée ({texte}) : rôles échangés, nouvelle salle", None, t)
        return True
    if sinon == 'litige':
        return _contradiction(db, tr, cfg, dict(m, rejeux=cfg['rejeux_max']), mc, *(_deux(db, m, mc)), t)
    gagnant = secrets.choice((m['joueur_a'], m['joueur_b'])) if sinon == 'hasard' else sinon
    _journal(db, tr['id'], m['id'], f"Manche {mc['numero']} : {texte}, plus de rejeu possible → "
             f"{_pseudo(db, tr['id'], gagnant)} la gagne {'au tirage au sort' if sinon == 'hasard' else ''}".strip(), None, t)
    _gagner_manche(db, tr, cfg, m, mc, gagnant, 'hasard' if sinon == 'hasard' else 'abandon', t)
    return True


def _deux(db, m, mc):
    res = {r['joueur_id']: dict(r) for r in db.execute('SELECT * FROM tournois_resultats WHERE match_id=? AND numero=? AND essai=?',
                                                       (m['id'], mc['numero'], mc['essai']))}
    return res.get(m['joueur_a']), res.get(m['joueur_b'])


def _gagner_manche(db, tr, cfg, m, mc, gagnant, comment, t, deja_close=False):
    """Une manche est décidée : score de la série, XP de passe, puis fin du match ou manche suivante."""
    if not deja_close:
        if not db.execute(f"""UPDATE tournois_manches SET etat='finie', gagnant=?, comment=?, finie_le=?
                WHERE match_id=? AND numero=? AND essai=? AND etat IN ({','.join('?' * len(MANCHE_ACTIVE))})""",
                          (gagnant, comment, t, m['id'], mc['numero'], mc['essai'], *MANCHE_ACTIVE)).rowcount:
            return False
    else:
        db.execute("UPDATE tournois_manches SET gagnant=?, comment=? WHERE match_id=? AND numero=? AND essai=?",
                   (gagnant, comment, m['id'], mc['numero'], mc['essai']))
    # manche « jouée » (gemmes de participation, XP) = jouée jusqu'au bout et décidée sur le terrain (pas un abandon,
    # pas un tirage au sort) : gagner parce que l'autre est parti ne rapporte rien de plus
    if comment in ('terrain', 'regle'):
        for j in (m['joueur_a'], m['joueur_b']):
            db.execute('UPDATE tournois_inscrits SET manches_jouees=manches_jouees+1 WHERE tournoi_id=? AND joueur_id=?', (tr['id'], j))
            _ajouter_xp(db, cfg, j, XP['manche'], f"tournoi:{tr['id']}:{m['id']}:{mc['numero']}:{j}")
    cote = 'score_a' if gagnant == m['joueur_a'] else 'score_b'
    db.execute(f'UPDATE tournois_matchs SET {cote}={cote}+1 WHERE id=?', (m['id'],))
    m = _match(db, m['id'])
    _journal(db, tr['id'], m['id'], f"Manche {mc['numero']} pour {_pseudo(db, tr['id'], gagnant)} ({comment}) : "
             f"{m['score_a']} – {m['score_b']}", None, t)
    if max(m['score_a'], m['score_b']) >= m['manches_gagnantes']:
        _finir_match(db, tr, cfg, m, gagnant, _comment_match(db, m, gagnant), t)
        return True
    # manche suivante : même salle si la précédente a vraiment marché (moins de connexions = moins de pannes)
    pause = cfg['pause_manches']
    meme_salle = not cfg['alterner_hote'] and mc['en_jeu_le'] is not None and comment in ('terrain', 'regle', 'accord')
    if meme_salle:
        _nouvelle_manche(db, m, mc['numero'] + 1, 1, mc['hote'], t, code=mc['code_salle'], etat='ouverte', cree_le=t + pause)
    else:
        _nouvelle_manche(db, m, mc['numero'] + 1, 1, _autre(m, mc['hote']), t, cree_le=t + pause)
    return True


def _comment_match(db, m, gagnant):
    """Comment le match a été gagné : terrain (vraies manches, confirmées par les deux parties enregistrées), accord
    (les deux joueurs d'accord mais pas confirmé : pas de gemme de victoire), abandon, ou hasard (tirage au sort)."""
    comments = [l['comment'] for l in db.execute("SELECT comment FROM tournois_manches WHERE match_id=? AND etat='finie' AND gagnant=?",
                                                 (m['id'], gagnant))]
    if 'hasard' in comments:
        return 'hasard'
    if comments and all(c in MANCHES_JOUEES for c in comments):
        return 'terrain'
    if comments and all(c in MANCHES_JOUEES + ('accord',) for c in comments):
        return 'accord'
    return 'abandon'


def _decider_temps(db, tr, cfg, m, t, pourquoi):
    """Limite de temps (du match, ou garde-fou) : le plus de manches gagnées ; égalité → celui qui est encore là ;
    toujours égalité → la manche en cours si elle est sûre (parties des deux joueurs, ou deux résultats d'accord, ou un
    aveu de défaite ; jamais le seul « j'ai gagné » d'un joueur) ; sinon tirage au sort."""
    a, b = m['joueur_a'], m['joueur_b']
    if m['score_a'] != m['score_b']:
        g = a if m['score_a'] > m['score_b'] else b
        comment = _comment_match(db, m, g)
    else:
        la = [j for j in (a, b) if _vu_recemment(db, tr, cfg, j, t)]
        g, comment = (la[0], 'regle') if len(la) == 1 else (None, None)
        if not g:
            mc = _manche_courante(db, m['id'])
            if mc and mc['etat'] in MANCHE_ACTIVE:
                ra, rb = _deux(db, m, mc)
                confirme = _partie_des_deux(db, tr, cfg, m, mc)[0] if mc['etat'] == 'en_jeu' else None
                dits = [_dit_gagnant(m, r) for r in (ra, rb) if r]
                aveux = [_autre(m, r['joueur_id']) for r in (ra, rb) if r and r['issue'] == 'perdu']
                if confirme:
                    g, comment = confirme, 'regle'
                elif len(dits) == 2 and dits[0] and dits[0] == dits[1]:
                    g, comment = dits[0], 'accord'
                elif len(aveux) == 1 and len(dits) == 1:
                    g, comment = aveux[0], 'abandon'
        if not g:
            g, comment = secrets.choice((a, b)), 'hasard'
    _journal(db, tr['id'], m['id'], f"{pourquoi} : {_pseudo(db, tr['id'], g)} passe ({comment})", None, t)
    _finir_match(db, tr, cfg, m, g, comment, t, etat='decide')


def _finir_match(db, tr, cfg, m, gagnant, comment, t, etat='fini', fautifs=()):
    """Le match est terminé (dans la transaction) : perdant(s) éliminé(s), forfaits notés, gagnant au tour suivant."""
    if not db.execute(f"""UPDATE tournois_matchs SET etat=?, gagnant=?, comment=?, fini_le=?
            WHERE id=? AND etat NOT IN ({','.join('?' * len(ETATS_FINIS_MATCH))})""",
                      (etat, gagnant, comment, t, m['id'], *ETATS_FINIS_MATCH)).rowcount:
        return False
    db.execute(f"""UPDATE tournois_manches SET etat='annulee', finie_le=? WHERE match_id=? AND etat IN ({','.join('?' * len(MANCHE_ACTIVE))})""",
               (t, m['id'], *MANCHE_ACTIVE))
    tid, finale = tr['id'], m['tour'] >= tr['nb_tours']
    joueurs = [j for j in (m['joueur_a'], m['joueur_b']) if j]
    for j in fautifs:
        db.execute('UPDATE tournois_inscrits SET forfait=1, forfait_le=? WHERE tournoi_id=? AND joueur_id=?', (t, tid, j))
    for j in joueurs:
        if j == gagnant:
            db.execute("UPDATE tournois_inscrits SET victoires=victoires+1, etat=? WHERE tournoi_id=? AND joueur_id=? AND etat='en_lice'",
                       ('champion' if finale else 'en_lice', tid, j))
        else:
            nouvel = 'finaliste' if finale and (j not in fautifs) and comment not in ('litige', 'disqualification') else 'elimine'
            db.execute("UPDATE tournois_inscrits SET etat=? WHERE tournoi_id=? AND joueur_id=? AND etat='en_lice'", (nouvel, tid, j))
    m = _match(db, m['id'])
    if gagnant and comment == 'terrain' and len(joueurs) == 2:
        ga, gb = (_ins(db, tid, j)['groupe_reseau'] for j in joueurs)
        if ga and ga == gb:  # même connexion : pas de gemmes pour cette victoire
            db.execute('UPDATE tournois_matchs SET sans_gemmes=1 WHERE id=?', (m['id'],))
            _journal(db, tid, m['id'], 'Victoire entre deux joueurs de la même connexion : 0 gemme pour ce match', None, t)
        elif _paire_suspecte(db, joueurs[0], joueurs[1], t):
            db.execute('UPDATE tournois_matchs SET sans_gemmes=1, a_verifier=1 WHERE id=?', (m['id'],))
            _journal(db, tid, m['id'], 'À vérifier : même paire de joueurs 3 fois en 7 jours, perdant à 0 élimination en moins de 90 s '
                     '(gemmes de cette victoire retenues)', None, t)
    _placer_vainqueur(db, tr, m, t)
    return True


def _paire_suspecte(db, a, b, t):
    """Même paire 3 fois ou plus en 7 jours, et chaque fois le perdant a 0 élimination dans des manches de moins de 90 s."""
    ms = db.execute("""SELECT id, gagnant FROM tournois_matchs WHERE ((joueur_a=? AND joueur_b=?) OR (joueur_a=? AND joueur_b=?))
        AND fini_le >= ? AND gagnant IS NOT NULL AND comment='terrain'""", (a, b, b, a, t - 7 * 86400)).fetchall()
    if len(ms) < 3:
        return False
    for m in ms:
        manches = db.execute("SELECT * FROM tournois_manches WHERE match_id=? AND etat='finie'", (m['id'],)).fetchall()
        if not manches:
            return False
        for mc in manches:
            if mc['en_jeu_le'] is None or (mc['finie_le'] or 0) - mc['en_jeu_le'] >= 90:
                return False
            perdant = a if mc['gagnant'] == b else b
            r = db.execute('SELECT mes_kills FROM tournois_resultats WHERE match_id=? AND numero=? AND essai=? AND joueur_id=?',
                           (m['id'], mc['numero'], mc['essai'], perdant)).fetchone()
            if not r or r['mes_kills'] != 0:
                return False
    return True


def _garde_fou(db, tr, cfg, t):
    """T0 + 75 min : tout ce qui n'est pas fini est décidé d'un coup ; une finale pas jouée → deux co-finalistes."""
    for _ in range((tr['nb_tours'] or 1) * 3 + 3):
        ms = [dict(l) for l in db.execute(f"""SELECT * FROM tournois_matchs WHERE tournoi_id=? AND joueur_a IS NOT NULL AND joueur_b IS NOT NULL
            AND etat NOT IN ({','.join('?' * len(ETATS_FINIS_MATCH))}) ORDER BY tour, position""", (tr['id'], *ETATS_FINIS_MATCH))]
        if not ms:
            break
        for m in ms:
            finale = m['tour'] >= tr['nb_tours']
            if finale and m['score_a'] == m['score_b'] == 0:
                _finir_match(db, tr, cfg, m, None, 'co_finalistes', t, etat='decide')
                db.execute("UPDATE tournois_inscrits SET etat='finaliste' WHERE tournoi_id=? AND joueur_id IN (?,?) AND etat IN ('en_lice','elimine')",
                           (tr['id'], m['joueur_a'], m['joueur_b']))
                _journal(db, tr['id'], m['id'], "Garde-fou : la finale n'a pas pu être jouée, les deux finalistes sont co-finalistes", None, t)
            else:
                _decider_temps(db, tr, cfg, m, t, 'Garde-fou (fin du temps du tournoi)')


# ================================================================ fin du tournoi et récompenses
def _verifier_fin(db, tr, cfg, t):
    finale = db.execute('SELECT * FROM tournois_matchs WHERE tournoi_id=? AND tour=? AND position=0', (tr['id'], tr['nb_tours'])).fetchone()
    if finale and finale['etat'] in ETATS_FINIS_MATCH:
        _terminer(db, _tournoi(db, tr['id']), cfg, dict(finale), t)


def _victoires_gemmes(db, tid, jid):
    return db.execute(f"""SELECT COUNT(*) FROM tournois_matchs WHERE tournoi_id=? AND gagnant=? AND sans_gemmes=0
        AND comment IN ({','.join('?' * len(VICTOIRES_GEMMES))})""", (tid, jid, *VICTOIRES_GEMMES)).fetchone()[0]


def trophee(presents):
    if presents >= 12:
        return 'aurore', "Trophée de l'Aurore"
    if presents >= 6:
        return 'ecume', "Trophée d'Écume"
    return 'corail', 'Trophée de Corail'


def _deja_gagne(db, jid, depuis):
    return db.execute('SELECT COALESCE(SUM(gemmes), 0) FROM tournois_recompenses WHERE joueur_id=? AND cree_le >= ?', (jid, depuis)).fetchone()[0]


def _terminer(db, tr, cfg, finale, t):
    """Étape 11 : dans UNE transaction, une seule fois (mise à jour conditionnelle + clé primaire + ref unique)."""
    if not tr or tr['etat'] != 'en_cours':
        return False
    champion = finale['gagnant']
    if not db.execute("UPDATE tournois SET etat='fini', fini_le=?, champion=? WHERE id=? AND etat='en_cours'", (t, champion, tr['id'])).rowcount:
        return False
    tid = tr['id']
    db.execute("UPDATE tournois_inscrits SET etat='elimine' WHERE tournoi_id=? AND etat='en_lice' AND joueur_id IS NOT ?", (tid, champion))
    lignes = [dict(l) for l in db.execute(f"SELECT * FROM tournois_inscrits WHERE tournoi_id=? AND etat IN ({','.join('?' * len(PRESENTS))})",
                                          (tid, *PRESENTS))]
    finalistes = [j for j in (finale['joueur_a'], finale['joueur_b']) if j]
    groupes = {l['joueur_id']: l['groupe_reseau'] for l in lignes}
    meme_reseau_finale = len(finalistes) == 2 and groupes.get(finalistes[0]) and groupes.get(finalistes[0]) == groupes.get(finalistes[1])
    # moins de 3 connexions différentes dans tout le tournoi (2 comptes chez soi + 1 copain…) : pas de gemme de
    # victoire ni de bonus (seulement la participation) ; une connexion inconnue compte pour une
    connexions = len({l['groupe_reseau'] or f"joueur:{l['joueur_id']}" for l in lignes})
    peu_de_connexions = connexions < cfg['connexions_min_gemmes']
    if peu_de_connexions:
        _journal(db, tid, None, f"Seulement {connexions} connexion(s) différente(s) dans ce tournoi (minimum {cfg['connexions_min_gemmes']}) : "
                 'pas de gemme de victoire ni de bonus, seulement la participation', None, t)
    debut_jour, debut_semaine = debut_jour_paris(t), debut_semaine_paris(t)
    total = 0
    for l in lignes:
        jid = l['joueur_id']
        details = {}
        g, retenues = 0, 0
        if l['etat'] != 'disqualifie':
            if l['manches_jouees'] > 0:
                g += GEMMES['joue']
            victoires = GEMMES['victoire'] * _victoires_gemmes(db, tid, jid)
            bonus = 0
            if l['manches_jouees'] == 0 and l['etat'] in ('finaliste', 'champion'):
                details['bonus'] = 'aucune manche jouée (exemptions, forfaits ou tirages au sort)'
            elif l['etat'] == 'finaliste':
                bonus = GEMMES['finaliste']
            elif l['etat'] == 'champion' and finale['comment'] == 'hasard':
                bonus = GEMMES['finaliste']  # finale gagnée au tirage au sort : pas le bonus de champion
                details['finale'] = 'tirage au sort'
            elif l['etat'] == 'champion':
                bonus = GEMMES['champion'] + (GEMMES['champion_8'] if tr['presents'] >= 8 else 0)
            if peu_de_connexions and (victoires or bonus):
                details['connexions'] = connexions  # pas assez de joueurs différents : rien à valider plus tard
                retenues += victoires + bonus
                victoires = bonus = 0
            if bonus and meme_reseau_finale:
                details['en_attente'] = bonus  # à valider par le staff sous 7 jours
                retenues += bonus
                bonus = 0
            g += victoires + bonus
        if g and not cfg['gemmes']:
            details['raison'] = 'gemmes des tournois arrêtées'
            retenues, g = retenues + g, 0
        if g and api.sanction_active(db, jid, ('cadeaux', 'suspension')):
            details['raison'] = 'compte privé de récompenses'
            retenues, g = retenues + g, 0
        if g:
            permis = max(0, min(cfg['gemmes_jour_max'] - _deja_gagne(db, jid, debut_jour),
                                cfg['gemmes_semaine_max'] - _deja_gagne(db, jid, debut_semaine)))
            if g > permis:
                details['plafond'] = g - permis
                retenues, g = retenues + g - permis, permis
        xp = 0  # XP de passe VRAIMENT donnée : écrite juste après (pas l'XP prévue, qui peut ne jamais être donnée)
        titre_trophee = trophee(tr['presents'] or 0) if l['etat'] == 'champion' else (None, None)
        cur = db.execute("""INSERT OR IGNORE INTO tournois_recompenses(tournoi_id, joueur_id, gemmes, gemmes_retenues, xp, titre, trophee,
            en_attente, details, cree_le) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                         (tid, jid, g, retenues, xp, None, titre_trophee[0], 1 if 'en_attente' in details else 0,
                          json.dumps(details, ensure_ascii=False), t))
        if not cur.rowcount:
            continue  # déjà récompensé : jamais deux fois
        if g and _crediter(db, jid, g, 'tournoi', f'tournoi:{tid}:{jid}'):
            db.execute('UPDATE tournois_recompenses SET verse=1 WHERE tournoi_id=? AND joueur_id=?', (tid, jid))
        if l['etat'] == 'champion':
            _ajouter_xp(db, cfg, jid, XP['champion'], f'tournoi:{tid}:champion:{jid}')
        xp = _xp_donnee(db, jid, tid)
        if xp:
            db.execute('UPDATE tournois_recompenses SET xp=? WHERE tournoi_id=? AND joueur_id=?', (xp, tid, jid))
        total += g
    for l in lignes:
        p = _recalculer_palmares(db, tr['saison'], l['joueur_id'], t)
        db.execute('UPDATE tournois_recompenses SET titre=? WHERE tournoi_id=? AND joueur_id=?', (p['meilleur_titre'], tid, l['joueur_id']))
        if l['etat'] == 'champion':
            _donner_objets(db, cfg, l['joueur_id'], tid, t)
    if champion:
        quoi = f"Tournoi fini : {_pseudo(db, tid, champion)} est champion ! ({tr['presents']} joueurs, {total} 💎 données)"
    else:
        quoi = f"Tournoi fini sans champion ({finale['comment'] or 'finale pas jouée'}) — {total} 💎 données"
    _journal(db, tid, finale['id'], quoi, None, t)
    return True


def _recalculer_palmares(db, saison, jid, t):
    """Palmarès de la saison recalculé depuis les tournois finis (sans les tournois où il a été disqualifié)."""
    lignes = db.execute("""SELECT i.tournoi_id, i.etat, i.pseudo, t.presents, t.debut FROM tournois_inscrits i JOIN tournois t ON t.id = i.tournoi_id
        WHERE i.joueur_id=? AND t.saison=? AND t.etat='fini' AND i.etat IN ('elimine','finaliste','champion') ORDER BY t.debut""",
                        (jid, saison)).fetchall()
    gagnes = sum(_victoires_gemmes(db, l['tournoi_id'], jid) for l in lignes)
    champions = [l for l in lignes if l['etat'] == 'champion']
    finalistes = [l for l in lignes if l['etat'] == 'finaliste']
    p = {'tournois': len(lignes), 'matchs_gagnes': gagnes, 'finales': len(champions) + len(finalistes), 'titres': len(champions),
         'points': POINTS['joue'] * len(lignes) + POINTS['victoire'] * gagnes + POINTS['finaliste'] * len(finalistes)
         + POINTS['champion'] * len(champions)}
    p['meilleur_titre'] = next((nom for nom, cond in TITRES if cond(p)), None)
    trophees = []
    for l in champions:
        cle, nom = trophee(l['presents'] or 0)
        trophees.append({'tournoi': l['tournoi_id'], 'date': l['debut'], 'joueurs': l['presents'], 'trophee': cle, 'nom': nom})
    pseudo = db.execute('SELECT pseudo FROM tournois_inscrits WHERE joueur_id=? ORDER BY inscrit_le DESC LIMIT 1', (jid,)).fetchone()
    db.execute("""INSERT INTO tournois_palmares(saison, joueur_id, tournois, matchs_gagnes, finales, titres, points, meilleur_titre, trophees, pseudo, maj_le)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(saison, joueur_id) DO UPDATE SET tournois=excluded.tournois, matchs_gagnes=excluded.matchs_gagnes,
        finales=excluded.finales, titres=excluded.titres, points=excluded.points, meilleur_titre=excluded.meilleur_titre,
        trophees=excluded.trophees, pseudo=excluded.pseudo, maj_le=excluded.maj_le""",
               (saison, jid, p['tournois'], p['matchs_gagnes'], p['finales'], p['titres'], p['points'], p['meilleur_titre'],
                json.dumps(trophees, ensure_ascii=False), pseudo['pseudo'] if pseudo else None, t))
    p['trophees'] = trophees
    return p


def _donner_objets(db, cfg, jid, tid, t):
    """Cosmétiques exclusifs des tournois (1er tournoi gagné, 3e tournoi gagné) : un cadeau DÉJÀ OUVERT, une seule fois."""
    if not cfg.get('cosmetiques') or api.sanction_active(db, jid, ('cadeaux', 'suspension')):
        return []
    titres = db.execute('SELECT COALESCE(SUM(titres), 0) FROM tournois_palmares WHERE joueur_id=?', (jid,)).fetchone()[0]
    donnes = []
    for cle, seuil, nom, message in OBJETS:
        if titres < seuil or db.execute('SELECT 1 FROM tournois_objets WHERE joueur_id=? AND objet=?', (jid, cle)).fetchone():
            continue
        cur = db.execute("""INSERT INTO cadeaux(titre, message, pieces, objets, cible, joueur_id, actif, cree_le, expediteur, origine)
            VALUES (?,?,0,?,'joueur',?,1,?,'Tournois','tournoi')""", (f'Tournois : {nom}', message, json.dumps([cle]), jid, t))
        cid = cur.lastrowid
        db.execute('INSERT INTO cadeaux_recus(cadeau_id, joueur_id, recu_le, ouvert_le) VALUES (?,?,?,?)', (cid, jid, t, t))
        gestion.archiver_si_fini(db, cid)
        db.execute('INSERT INTO tournois_objets(joueur_id, objet, tournoi_id, cadeau_id, cree_le) VALUES (?,?,?,?,?)', (jid, cle, tid, cid, t))
        if tid:
            l = db.execute('SELECT objets FROM tournois_recompenses WHERE tournoi_id=? AND joueur_id=?', (tid, jid)).fetchone()
            if l:
                db.execute('UPDATE tournois_recompenses SET objets=?, cadeau_id=? WHERE tournoi_id=? AND joueur_id=?',
                           (json.dumps(_charger(l['objets'], []) + [cle]), cid, tid, jid))
        _journal(db, tid or 0, None, f'{nom} offert à {api.code_court(jid)}', None, t)
        donnes.append(cle)
    return donnes


# ================================================================ routes du jeu (publiques)
def _joueur(req):
    d = req.json()
    return d, api.joueur_obligatoire(req, d)  # appelé AU MOMENT de la requête (cle_transition.py le remplace)


def _entier(v, mini, maxi):
    try:
        return max(mini, min(maxi, int(v)))
    except (TypeError, ValueError):
        return None


def _titres_de(db, saison, jids):
    jids = [j for j in jids if j]
    if not jids:
        return {}
    marques = ','.join('?' * len(jids))
    return {l['joueur_id']: l['meilleur_titre'] for l in db.execute(
        f'SELECT joueur_id, meilleur_titre FROM tournois_palmares WHERE saison=? AND joueur_id IN ({marques})', (saison, *jids))}


def _vue_tournoi(db, tr, t, comptes=True):
    cfg = _cfg(tr)
    v = {'id': tr['id'], 'nom': tr['nom'], 'format': tr['format'], 'mode': tr['mode'],
         'texte': FORMATS.get(tr['format'], FORMATS['duel'])['texte'], 'etat': tr['etat'], 'debut': tr['debut'],
         'inscriptions_le': tr['inscriptions_le'], 'presence_le': tr['presence_le'], 'fermeture_le': tr['fermeture_le'],
         'fin_max': tr['debut'] + cfg['duree_visee'], 'min_joueurs': tr['min_joueurs'], 'max_joueurs': tr['max_joueurs'],
         'presents': tr['presents'], 'taille_tableau': tr['taille_tableau'], 'nb_tours': tr['nb_tours'], 'raison': tr['raison'],
         'special': tr['cle'].startswith('special-'),
         'inscriptions_ouvertes': tr['etat'] in ('annonce', 'inscriptions') and tr['inscriptions_le'] <= t < tr['fermeture_le'],
         'presence_ouverte': tr['etat'] in ('annonce', 'inscriptions') and tr['presence_le'] <= t < tr['fermeture_le'],
         # barème affiché par le jeu (js/tournois.js) : toujours celui du serveur, plafonds compris
         'recompenses': {'jouer': GEMMES['joue'], 'victoire': GEMMES['victoire'], 'finaliste': GEMMES['finaliste'],
                         'champion': GEMMES['champion'], 'bonus8': GEMMES['champion_8'], 'jour_max': cfg['gemmes_jour_max'],
                         'semaine_max': cfg['gemmes_semaine_max'], 'connexions_min': cfg['connexions_min_gemmes'],
                         'gemmes': bool(cfg['gemmes'])}}
    if comptes:
        l = db.execute("""SELECT SUM(etat='inscrit') AS inscrits, SUM(etat='inscrit' AND present_le IS NOT NULL) AS presents
            FROM tournois_inscrits WHERE tournoi_id=?""", (tr['id'],)).fetchone()
        v['nb_inscrits'] = l['inscrits'] or 0
        v['nb_presents'] = l['presents'] or 0 if tr['etat'] in ('annonce', 'inscriptions') else tr['presents']
    return v


def _vue_court(db, tr):
    champion = _pseudo(db, tr['id'], tr['champion']) if tr['champion'] else None
    return {'id': tr['id'], 'nom': tr['nom'], 'debut': tr['debut'], 'etat': tr['etat'], 'presents': tr['presents'],
            'champion': champion, 'raison': tr['raison'], 'fini_le': tr['fini_le']}


def api_tournois(req, db):
    """GET /api/tournois : prochains tournois, tournoi en cours, 3 derniers (sans jeton, léger)."""
    _assurer_tables(db)
    t = horloge()
    cfg = reglages(db)
    prochains = [_vue_tournoi(db, dict(l), t) for l in db.execute(
        "SELECT * FROM tournois WHERE etat IN ('annonce','inscriptions') ORDER BY debut LIMIT 5")]
    en_cours = db.execute("SELECT * FROM tournois WHERE etat IN ('tirage','en_cours') ORDER BY debut DESC LIMIT 1").fetchone()
    derniers = [_vue_court(db, dict(l)) for l in db.execute(
        "SELECT * FROM tournois WHERE etat IN ('fini','annule') ORDER BY debut DESC LIMIT 3")]
    return 200, {'maintenant': t, 'actif': bool(cfg['actif']), 'prochains': prochains,
                 'en_cours': _vue_tournoi(db, dict(en_cours), t) if en_cours else None, 'derniers': derniers}


def _tableau(db, tr):
    ins = {l['joueur_id']: dict(l) for l in db.execute('SELECT * FROM tournois_inscrits WHERE tournoi_id=?', (tr['id'],))}
    titres = _titres_de(db, tr['saison'], list(ins))

    def joueur(j):
        if not j:
            return None
        i = ins.get(j) or {}
        return {'pseudo': i.get('pseudo') or 'Joueur', 'titre': titres.get(j), 'tete': i.get('tete')}
    res = []
    for m in db.execute('SELECT * FROM tournois_matchs WHERE tournoi_id=? ORDER BY tour, position', (tr['id'],)):
        mc = _manche_courante(db, m['id']) if m['etat'] == 'en_cours' else None
        res.append({'id': m['id'], 'tour': m['tour'], 'position': m['position'], 'nom_tour': nom_tour(m['tour'], tr['nb_tours'] or 1),
                    'a': joueur(m['joueur_a']), 'b': joueur(m['joueur_b']), 'score_a': m['score_a'], 'score_b': m['score_b'],
                    'manches_gagnantes': m['manches_gagnantes'], 'etat': m['etat'],
                    'gagnant': 'a' if m['gagnant'] and m['gagnant'] == m['joueur_a'] else 'b' if m['gagnant'] else None,
                    'comment': m['comment'], 'manche': mc['numero'] if mc else None})
    classement = sorted(({'pseudo': i['pseudo'], 'titre': titres.get(j), 'etat': i['etat'], 'tour_atteint': i['tour_atteint'],
                          'victoires': i['victoires'], 'tete': i['tete']} for j, i in ins.items() if i['etat'] in PRESENTS),
                        key=lambda x: ({'champion': 0, 'finaliste': 1}.get(x['etat'], 2), -x['tour_atteint'], -x['victoires'], x['tete'] or 99))
    return res, classement


def api_tournoi(req, db, tid):
    """GET /api/tournois/<id> : le tableau en direct (pseudos seulement : ni code de salle, ni ref, ni code joueur)."""
    _assurer_tables(db)
    tr = _tournoi(db, tid)
    if not tr:
        raise api.Erreur(404, 'Tournoi introuvable.')
    tableau, classement = _tableau(db, tr)
    return 200, {'maintenant': horloge(), 'tournoi': _vue_tournoi(db, tr, horloge()), 'tableau': tableau, 'classement': classement}


def _mon_tournoi(db, jid, t):
    l = db.execute("""SELECT t.id FROM tournois_inscrits i JOIN tournois t ON t.id = i.tournoi_id
        WHERE i.joueur_id=? AND i.etat NOT IN ('retire') AND (t.etat IN ('annonce','inscriptions','tirage','en_cours')
            OR (t.fini_le IS NOT NULL AND t.fini_le > ?))
        ORDER BY CASE WHEN t.etat IN ('tirage','en_cours') THEN 0 WHEN t.etat IN ('annonce','inscriptions') AND t.presence_le <= ? THEN 1
            WHEN t.etat IN ('fini','annule') THEN 2 ELSE 3 END,
            CASE WHEN t.etat IN ('fini','annule') THEN -t.fini_le ELSE t.debut END LIMIT 1""", (jid, t - 1800, t)).fetchone()
    return _tournoi(db, l['id']) if l else None


def _mon_match(db, tr, jid):
    l = db.execute("""SELECT * FROM tournois_matchs WHERE tournoi_id=? AND (joueur_a=? OR joueur_b=?)
        ORDER BY CASE WHEN etat IN ('attente','appel','en_cours','litige') THEN 0 ELSE 1 END, tour DESC LIMIT 1""",
                   (tr['id'], jid, jid)).fetchone()
    return dict(l) if l else None


def _vue_match(db, tr, cfg, m, jid, t):
    moi_a = m['joueur_a'] == jid
    adv = m['joueur_b'] if moi_a else m['joueur_a']
    v = {'id': m['id'], 'tour': m['tour'], 'nom_tour': nom_tour(m['tour'], tr['nb_tours'] or 1), 'manches_gagnantes': m['manches_gagnantes'],
         'score': [m['score_a'], m['score_b']] if moi_a else [m['score_b'], m['score_a']], 'etat': m['etat'],
         'limite_presence': m['limite_presence'] if m['etat'] == 'appel' else None, 'limite_le': m['limite_le'],
         'gagnant': None if not m['gagnant'] else 'toi' if m['gagnant'] == jid else 'adversaire', 'comment': m['comment'],
         'adversaire': None, 'manche': None, 'derniere_manche': None}
    if adv:
        i = _ins(db, tr['id'], adv) or {}
        v['adversaire'] = {'pseudo': i.get('pseudo') or 'Joueur', 'ref': gestion.ref_publique(db, adv),
                           'titre': _titres_de(db, tr['saison'], [adv]).get(adv)}
    mc = _manche_courante(db, m['id']) if m['etat'] in ('en_cours', 'litige') else None
    if mc and mc['etat'] in MANCHE_ACTIVE:
        v['manche'] = {'numero': mc['numero'], 'essai': mc['essai'], 'role': 'hote' if mc['hote'] == jid else 'invite',
                       'code': mc['code_salle'], 'etat': mc['etat'], 'salle_ouverte': mc['etat'] in ('ouverte', 'complete', 'en_jeu'),
                       'duree_jeu': cfg['duree_manche_jeu'], 'commence_dans': max(0, mc['cree_le'] - t)}
    d = db.execute("SELECT * FROM tournois_manches WHERE match_id=? AND etat='finie' ORDER BY numero DESC, essai DESC LIMIT 1", (m['id'],)).fetchone()
    if d:
        v['derniere_manche'] = {'numero': d['numero'], 'comment': d['comment'], 'finie_le': d['finie_le'],
                                'gagnant': 'toi' if d['gagnant'] == jid else 'adversaire' if d['gagnant'] else None}
    return v


def _gemmes_prevues(db, tid, ins):
    if ins['etat'] not in PRESENTS or ins['etat'] == 'disqualifie':
        return 0
    g = (GEMMES['joue'] if ins['manches_jouees'] else 0) + GEMMES['victoire'] * _victoires_gemmes(db, tid, ins['joueur_id'])
    return g


def _prochain_texte(db, t):
    l = db.execute("SELECT debut FROM tournois WHERE etat IN ('annonce','inscriptions') AND debut > ? ORDER BY debut LIMIT 1", (t,)).fetchone()
    return f" Prochain tournoi : {texte_quand(l['debut'], t)}." if l else ''


def _situation(db, jid, t):
    """Ma situation (réponse de POST /api/tournois/moi)."""
    tr = _mon_tournoi(db, jid, t)
    mes = [l['tournoi_id'] for l in db.execute("""SELECT i.tournoi_id FROM tournois_inscrits i JOIN tournois t ON t.id=i.tournoi_id
        WHERE i.joueur_id=? AND i.etat='inscrit' AND t.etat IN ('annonce','inscriptions') ORDER BY t.debut""", (jid,))]
    rep = {'maintenant': t, 'intervalle': None, 'tournoi': None, 'moi': None, 'match': None, 'message': None,
           'recompenses': None, 'mes_inscriptions': mes}
    if not tr:
        return rep
    cfg = _cfg(tr)
    ins = _ins(db, tr['id'], jid)
    rep['tournoi'] = _vue_tournoi(db, tr, t, comptes=False)
    rep['moi'] = {'etat': ins['etat'], 'inscrit': ins['etat'] != 'retire', 'present': bool(ins['present_le']),
                  'tour': ins['tour_atteint'], 'gemmes_prevues': _gemmes_prevues(db, tr['id'], ins)}
    heure = texte_heure(tr['debut'])
    e = tr['etat']
    if e in ('annonce', 'inscriptions', 'tirage'):
        if ins['etat'] == 'disqualifie':
            rep['message'] = 'Le staff t\'a retiré de ce tournoi.'
        elif t < tr['presence_le']:
            rep['intervalle'] = 30
            rep['message'] = (f"✅ Tu es inscrit au tournoi de {heure} ! Reviens à {texte_heure(tr['presence_le'])} pour dire « Je suis là ! ».")
        elif not ins['present_le']:
            rep['intervalle'] = 10
            rep['message'] = f"⏰ Clique sur « Je suis là ! » avant {texte_heure(tr['fermeture_le'])}, sinon tu ne joueras pas."
        else:
            rep['intervalle'] = 10
            rep['message'] = f'✅ Tu es prêt : le tableau sera tiré à {heure}. Garde le jeu ouvert pendant le tournoi.'
        return rep
    if e == 'annule':
        rep['message'] = f"😕 Le tournoi de {heure} est annulé ({tr['raison'] or 'annulé'}).{_prochain_texte(db, t)}"
        if (tr['raison'] or '').startswith('pas assez de joueurs'):
            n = tr['presents'] if tr['presents'] is not None else 0
            rep['message'] = f"😕 Pas assez de joueurs pour le tournoi de {heure} ({n} sur {tr['min_joueurs']}).{_prochain_texte(db, t)}"
        return rep
    m = _mon_match(db, tr, jid) if ins['etat'] in PRESENTS else None
    if m:
        rep['match'] = _vue_match(db, tr, cfg, m, jid, t)
    if e == 'fini':
        r = db.execute('SELECT * FROM tournois_recompenses WHERE tournoi_id=? AND joueur_id=?', (tr['id'], jid)).fetchone()
        if r:
            details = _charger(r['details'], {})
            rep['recompenses'] = {'gemmes': r['gemmes'], 'gemmes_retenues': r['gemmes_retenues'], 'xp': r['xp'], 'titre': r['titre'],
                                  'trophee': r['trophee'], 'objets': _charger(r['objets'], []), 'en_attente': bool(r['en_attente']),
                                  'plafond': bool(details.get('plafond')), 'raison': details.get('raison'), 'etat': ins['etat'],
                                  'connexions': details.get('connexions'),
                                  'pas_versees': bool(r['gemmes'] > 0 and not r['verse'] and not r['retire'])}
        if ins['etat'] == 'champion':
            rep['message'] = f"🏆 Champion ! +{r['gemmes'] if r else 0} 💎"
        elif ins['etat'] == 'finaliste':
            rep['message'] = f"🥈 Finaliste ! +{r['gemmes'] if r else 0} 💎"
        else:
            rep['message'] = f"Tournoi fini. +{r['gemmes'] if r else 0} 💎"
        if r and details.get('plafond'):
            rep['message'] += ' (plafond de gemmes atteint)'
        if r and r['gemmes'] > 0 and not r['verse'] and not r['retire']:
            rep['message'] += ' — gemmes indisponibles pour le moment : elles seront versées plus tard, rien n\'est perdu'
        return rep
    # en cours
    if ins['etat'] == 'en_lice' and m and m['etat'] in ('attente', 'appel', 'en_cours', 'litige'):
        rep['intervalle'] = 4
        adv = rep['match']['adversaire']['pseudo'] if rep['match']['adversaire'] else '?'
        if m['etat'] in ('attente', 'appel'):
            rep['message'] = "⚔️ Ton match est prêt ! Le jeu t'emmène dans la salle…"
        elif m['etat'] == 'litige':
            rep['message'] = '⚖️ Vos résultats ne sont pas d\'accord : le staff regarde. Patiente un peu (sans réponse du staff, la manche sera tirée au sort).'
        else:
            mv = rep['match']
            num = mv['manche']['numero'] if mv['manche'] else (mv['derniere_manche'] or {}).get('numero', 1)
            rep['message'] = f"⚔️ {mv['nom_tour']} · Manche {num} · Toi {mv['score'][0]} – {mv['score'][1]} {adv}"
    elif ins['etat'] == 'en_lice':
        rep['intervalle'] = 10
        rep['message'] = '⏳ Bravo ! Attends ton prochain adversaire… Garde le jeu ouvert.'
    elif ins['etat'] in PRESENTS:
        rep['intervalle'] = 30
        rep['message'] = 'Tu es éliminé. Regarde la suite du tableau !'
    else:
        rep['message'] = "Tu n'as pas dit « Je suis là ! » à temps : tu ne joues pas ce tournoi."
    return rep


def api_moi(req, db):
    """POST /api/tournois/moi { jeton, dispo } : le jeu l'appelle en boucle (intervalle donné par le serveur)."""
    _assurer_tables(db)
    d, jid = _joueur(req)
    _limiter(db, 'tournoi:moi:' + jid, 40, 60)
    t = horloge()
    dispo = d.get('dispo') is True
    with _Ecriture(db):
        tr = _mon_tournoi(db, jid, t)
        if tr and tr['etat'] not in ('fini', 'annule'):
            db.execute('UPDATE tournois_inscrits SET vu_le=?, dispo_le=CASE WHEN ? THEN ? ELSE dispo_le END WHERE tournoi_id=? AND joueur_id=?',
                       (t, 1 if dispo else 0, t, tr['id'], jid))
            if tr['etat'] == 'en_cours':
                m = _mon_match(db, tr, jid)
                if m and m['etat'] in ('attente', 'appel', 'en_cours'):
                    cfg = _cfg(tr)
                    _traiter_match(db, tr, cfg, m['id'], t)
                    _verifier_fin(db, tr, cfg, t)
        rep = _situation(db, jid, t)
    return 200, rep


DUREE_PARTIE_MIN = 60  # comme l'XP du passe (passe_royal.DUREE_MIN)


def _vraies_parties(db, jid, besoin):
    """Combien de VRAIES parties (au plus « besoin ») pour s'inscrire : pas l'entraînement, et
    - soit la même partie (partie_id) a aussi été envoyée par un AUTRE joueur (une vraie partie à plusieurs) ;
    - soit elle compterait pour l'XP du passe : 60 s au moins, et pas « en même temps » que la précédente comptée
      (écart entre les heures d'arrivée au SERVEUR d'au moins 80 % de sa durée, comme passe_royal.xp_de_partie).
    3 fausses parties envoyées d'un coup (POST /api/parties) ne suffisent donc plus."""
    if besoin <= 0:
        return 0
    lignes = db.execute("""SELECT p.cree_le, p.duree, EXISTS (SELECT 1 FROM parties q WHERE q.partie_id = p.partie_id AND q.joueur_id != p.joueur_id) AS vue
        FROM parties p WHERE p.joueur_id=? AND COALESCE(p.mode, '') != 'entrainement' ORDER BY p.cree_le DESC LIMIT 400""", (jid,)).fetchall()
    n, precedente = 0, None
    for l in reversed(lignes):  # de la plus ancienne à la plus récente
        duree = l['duree'] or 0
        if l['vue']:
            n += 1
        elif duree >= DUREE_PARTIE_MIN and (precedente is None or l['cree_le'] - precedente >= 0.8 * min(duree, 1800)):
            n += 1
            precedente = l['cree_le']
        if n >= besoin:
            break
    return n


def _verifier_droit_tournois(db, jid, t, cfg):
    """Vérifications 5 à 8 du plan (§ 2.3), dans l'ordre."""
    if api.sanction_active(db, jid, ('suspension',)):
        raise api.Erreur(403, 'Ton compte est suspendu : pas de tournoi pour le moment.')
    if not gestion.regles_acceptees(db, jid)['a_jour']:
        raise api.Erreur(403, "Lis et accepte d'abord les règles du jeu.")
    j = db.execute('SELECT cree_le FROM joueurs WHERE id=?', (jid,)).fetchone()
    age = cfg['age_min_jours'] * 86400
    if not j or j['cree_le'] > t - age:
        reste = max(1, -(-((j['cree_le'] if j else t) + age - t) // 3600))
        raise api.Erreur(403, f"Ton compte est trop récent : les tournois s'ouvrent pour toi dans {reste} h.")
    n = _vraies_parties(db, jid, cfg['parties_min'])
    if n < cfg['parties_min']:
        reste = cfg['parties_min'] - n
        raise api.Erreur(403, f"Joue encore {reste} partie{'s' if reste > 1 else ''} pour pouvoir t'inscrire.")
    forfaits = [l['forfait_le'] for l in db.execute(
        'SELECT forfait_le FROM tournois_inscrits WHERE joueur_id=? AND forfait=1 AND forfait_le > ? ORDER BY forfait_le DESC',
        (jid, t - 7 * 86400))]
    if len(forfaits) >= cfg['forfaits_max'] and forfaits[0] > t - cfg['blocage_forfaits']:
        raise api.Erreur(403, 'Trop de matchs abandonnés : reviens demain.')


def _groupe_reseau(db, tid, req):
    """Numéro de groupe réseau pour ce tournoi (empreinte sans clé secrète, différente pour chaque tournoi, sans joueur_id)."""
    empreinte = hashlib.sha256(f'natx-tournoi:{tid}:{req.ip_hash}'.encode()).hexdigest()[:20]
    l = db.execute('SELECT groupe FROM tournois_reseaux WHERE tournoi_id=? AND empreinte=?', (tid, empreinte)).fetchone()
    if l:
        return l['groupe']
    g = db.execute('SELECT COALESCE(MAX(groupe), 0) + 1 FROM tournois_reseaux WHERE tournoi_id=?', (tid,)).fetchone()[0]
    db.execute('INSERT INTO tournois_reseaux(tournoi_id, empreinte, groupe) VALUES (?,?,?)', (tid, empreinte, g))
    return g


def _pseudo_propre(db, jid, brut):
    p = api.nettoyer(brut, 16) if isinstance(brut, str) else ''
    if not p:
        l = db.execute('SELECT pseudo FROM profils WHERE joueur_id=?', (jid,)).fetchone()
        p = api.nettoyer(l['pseudo'], 16) if l and l['pseudo'] else ''
    try:
        import robot
        if p and robot.mots_interdits(p):
            p = ''
    except Exception:
        pass
    return p or 'Joueur'


def api_inscription(req, db):
    """POST /api/tournois/inscription { jeton, tournoi, pseudo } — vérifications dans l'ordre du plan (§ 2.3)."""
    _assurer_tables(db)
    d, jid = _joueur(req)                                      # 1
    _limiter(db, 'tournoi:insc:' + jid, 10, 600)               # 2
    t = horloge()
    cfg = reglages(db)
    if not cfg['actif']:                                      # 3
        raise api.Erreur(403, 'Les tournois sont arrêtés pour le moment.')
    tid = _entier(d.get('tournoi'), 1, 10 ** 9)
    tr = _tournoi(db, tid) if tid else None
    if not tr:                                                # 4
        raise api.Erreur(404, 'Tournoi introuvable.')
    if tr['etat'] in ('annonce', 'inscriptions') and t < tr['inscriptions_le']:
        raise api.Erreur(409, f"Les inscriptions ouvrent à {texte_heure(tr['inscriptions_le'])}.")
    if tr['etat'] not in ('annonce', 'inscriptions') or t >= tr['fermeture_le']:
        raise api.Erreur(409, 'Les inscriptions sont fermées.')
    _verifier_droit_tournois(db, jid, t, cfg)                  # 5 à 8
    pseudo = _pseudo_propre(db, jid, d.get('pseudo'))
    with _Ecriture(db):                                       # 9 et 10
        tr = _tournoi(db, tid)
        if tr['etat'] not in ('annonce', 'inscriptions') or t >= tr['fermeture_le']:
            raise api.Erreur(409, 'Les inscriptions sont fermées.')
        if tr['etat'] == 'annonce' and db.execute("UPDATE tournois SET etat='inscriptions' WHERE id=? AND etat='annonce'", (tid,)).rowcount:
            _journal(db, tid, None, 'Inscriptions ouvertes', None, t)  # (si avancer_si_besoin n'est pas encore passé)
        deja = _ins(db, tid, jid)
        if deja and deja['etat'] == 'disqualifie':
            raise api.Erreur(403, 'Le staff t\'a retiré de ce tournoi.')
        if not (deja and deja['etat'] == 'inscrit'):
            groupe = _groupe_reseau(db, tid, req)
            n_reseau = db.execute("SELECT COUNT(*) FROM tournois_inscrits WHERE tournoi_id=? AND etat='inscrit' AND groupe_reseau=? AND joueur_id!=?",
                                  (tid, groupe, jid)).fetchone()[0]
            if n_reseau >= cfg['max_par_reseau']:
                raise api.Erreur(409, f"Il y a déjà {n_reseau} joueurs inscrits depuis cette connexion.")
            n = db.execute("SELECT COUNT(*) FROM tournois_inscrits WHERE tournoi_id=? AND etat='inscrit'", (tid,)).fetchone()[0]
            if n >= tr['max_joueurs']:
                raise api.Erreur(409, 'Le tournoi est complet.')
            present = t if t >= tr['presence_le'] else None
            db.execute("""INSERT INTO tournois_inscrits(tournoi_id, joueur_id, pseudo, inscrit_le, present_le, vu_le, groupe_reseau, etat)
                VALUES (?,?,?,?,?,?,?,'inscrit') ON CONFLICT(tournoi_id, joueur_id) DO UPDATE SET pseudo=excluded.pseudo,
                inscrit_le=excluded.inscrit_le, present_le=excluded.present_le, vu_le=excluded.vu_le, groupe_reseau=excluded.groupe_reseau,
                etat='inscrit'""", (tid, jid, pseudo, t, present, t, groupe))
            _journal(db, tid, None, f'Inscription de {pseudo} ({api.code_court(jid)})', None, t)
            code = 201
        else:
            code = 200
        ins = _ins(db, tid, jid)
        n = db.execute("SELECT COUNT(*) FROM tournois_inscrits WHERE tournoi_id=? AND etat='inscrit'", (tid,)).fetchone()[0]
    return code, {'inscrit': True, 'present': bool(ins['present_le']), 'nb_inscrits': n, 'presence_le': tr['presence_le'],
                  'fermeture_le': tr['fermeture_le'], 'debut': tr['debut'], 'maintenant': t}


def api_desinscription(req, db):
    """POST /api/tournois/desinscription { jeton, tournoi } : possible jusqu'à T0 − 2 min, sans punition."""
    _assurer_tables(db)
    d, jid = _joueur(req)
    _limiter(db, 'tournoi:insc:' + jid, 10, 600)
    t = horloge()
    tid = _entier(d.get('tournoi'), 1, 10 ** 9)
    with _Ecriture(db):
        tr = _tournoi(db, tid) if tid else None
        if not tr:
            raise api.Erreur(404, 'Tournoi introuvable.')
        if tr['etat'] not in ('annonce', 'inscriptions') or t >= tr['fermeture_le']:
            raise api.Erreur(409, 'Trop tard : le tournoi va commencer.')
        if db.execute("UPDATE tournois_inscrits SET etat='retire', present_le=NULL WHERE tournoi_id=? AND joueur_id=? AND etat='inscrit'",
                      (tid, jid)).rowcount:
            _journal(db, tid, None, f'Désinscription de {api.code_court(jid)}', None, t)
    return 200, {'inscrit': False}


def api_presence(req, db):
    """POST /api/tournois/presence { jeton, tournoi } : « Je suis là ! » (T0 − 15 min → T0 − 2 min)."""
    _assurer_tables(db)
    d, jid = _joueur(req)
    _limiter(db, 'tournoi:pres:' + jid, 20, 600)
    t = horloge()
    tid = _entier(d.get('tournoi'), 1, 10 ** 9)
    with _Ecriture(db):
        tr = _tournoi(db, tid) if tid else None
        if not tr:
            raise api.Erreur(404, 'Tournoi introuvable.')
        ins = _ins(db, tid, jid)
        if not ins or ins['etat'] != 'inscrit':
            raise api.Erreur(409, "Tu n'es pas inscrit à ce tournoi.")
        if tr['etat'] not in ('annonce', 'inscriptions') or t >= tr['fermeture_le']:
            raise api.Erreur(409, 'Trop tard : la présence est fermée.')
        if t < tr['presence_le']:
            raise api.Erreur(409, f"Trop tôt : reviens à {texte_heure(tr['presence_le'])} pour dire « Je suis là ! ».")
        db.execute('UPDATE tournois_inscrits SET present_le=COALESCE(present_le, ?), vu_le=? WHERE tournoi_id=? AND joueur_id=?', (t, t, tid, jid))
    return 200, {'present': True, 'debut': tr['debut'], 'maintenant': t}


def _match_du_joueur(db, d, jid):
    mid = _entier(d.get('match'), 1, 10 ** 12)
    m = _match(db, mid) if mid else None
    if not m or jid not in (m['joueur_a'], m['joueur_b']):
        raise api.Erreur(404, 'Match introuvable.')
    tr = _tournoi(db, m['tournoi_id'])
    return tr, _cfg(tr), m


def api_salle(req, db):
    """POST /api/tournois/salle { jeton, match, manche, essai, etat, partie_id?, detail? } : la salle secrète du match.
    Seul l'hôte dit ouverte / complete / en_jeu / echec ; seul l'invité dit echec_rejoindre."""
    _assurer_tables(db)
    d, jid = _joueur(req)
    _limiter(db, 'tournoi:salle:' + jid, 30, 60)
    t = horloge()
    etat = d.get('etat')
    if etat not in ETATS_SALLE_HOTE + ETATS_SALLE_INVITE:
        raise api.Erreur(400, 'État de salle inconnu.')
    with _Ecriture(db):
        tr, cfg, m = _match_du_joueur(db, d, jid)
        db.execute('UPDATE tournois_inscrits SET vu_le=? WHERE tournoi_id=? AND joueur_id=?', (t, tr['id'], jid))
        mc = _manche_courante(db, m['id'])
        if tr['etat'] != 'en_cours' or m['etat'] != 'en_cours' or not mc:
            raise api.Erreur(409, "Ce match n'est pas en train de se jouer.")
        if (_entier(d.get('manche'), 1, 99), _entier(d.get('essai'), 1, 99)) != (mc['numero'], mc['essai']):
            raise api.Erreur(409, "Cette salle n'est plus la bonne : regarde ton match.")
        if mc['etat'] not in MANCHE_ACTIVE:
            raise api.Erreur(409, 'Cette manche est terminée.')
        hote = mc['hote'] == jid
        if (etat in ETATS_SALLE_HOTE and not hote) or (etat in ETATS_SALLE_INVITE and hote):
            raise api.Erreur(403, "Ce n'est pas à toi de dire ça pour cette salle.")
        cle = (m['id'], mc['numero'], mc['essai'])
        if etat in ('echec', 'echec_rejoindre'):
            detail = api.nettoyer(d.get('detail'), 60) if isinstance(d.get('detail'), str) else ''
            _echec_salle(db, tr, cfg, m, mc, t, ("l'hôte n'a pas pu créer la salle" if etat == 'echec' else "l'invité n'a pas pu entrer")
                         + (f' : {detail}' if detail else ''))
        elif etat == 'ouverte':
            if mc['etat'] == 'prete':
                db.execute("UPDATE tournois_manches SET etat='ouverte', ouverte_le=? WHERE match_id=? AND numero=? AND essai=?", (t, *cle))
        elif etat == 'complete':
            if mc['etat'] in ('prete', 'ouverte'):
                db.execute("""UPDATE tournois_manches SET etat='complete', ouverte_le=COALESCE(ouverte_le, ?), complete_le=?
                    WHERE match_id=? AND numero=? AND essai=?""", (t, t, *cle))
        elif etat == 'en_jeu':
            pid = str(d.get('partie_id') or '')
            if not RE_PARTIE.fullmatch(pid):
                raise api.Erreur(400, 'Identifiant de partie manquant.')
            if mc['etat'] != 'en_jeu':
                db.execute("""UPDATE tournois_manches SET etat='en_jeu', partie_id=?, ouverte_le=COALESCE(ouverte_le, ?),
                    complete_le=COALESCE(complete_le, ?), en_jeu_le=? WHERE match_id=? AND numero=? AND essai=?""", (pid, t, t, t, *cle))
        m = _match(db, m['id'])
        vue = _vue_match(db, tr, cfg, m, jid, t)
    return 200, {'ok': True, 'manche': vue['manche'], 'match': vue}


def api_resultat(req, db):
    """POST /api/tournois/resultat : CHAQUE joueur envoie ce qu'il a vu ; le serveur compare (règles R1 à R6)."""
    _assurer_tables(db)
    d, jid = _joueur(req)
    _limiter(db, 'tournoi:res:' + jid, 30, 60)
    t = horloge()
    issue, fin = d.get('issue'), d.get('fin')
    if issue not in ISSUES or fin not in FINS:
        raise api.Erreur(400, 'Résultat illisible.')
    pid = str(d.get('partie_id') or '')
    if pid and not RE_PARTIE.fullmatch(pid):
        raise api.Erreur(400, 'Identifiant de partie illisible.')
    mes, ses = _entier(d.get('mes_kills'), 0, 50), _entier(d.get('ses_kills'), 0, 50)
    if mes is None or ses is None:
        raise api.Erreur(400, 'Éliminations illisibles.')
    with _Ecriture(db):
        tr, cfg, m = _match_du_joueur(db, d, jid)
        db.execute('UPDATE tournois_inscrits SET vu_le=? WHERE tournoi_id=? AND joueur_id=?', (t, tr['id'], jid))
        numero, essai = _entier(d.get('manche'), 1, 99), _entier(d.get('essai'), 1, 99)
        mc = db.execute('SELECT * FROM tournois_manches WHERE match_id=? AND numero=? AND essai=?', (m['id'], numero, essai)).fetchone()
        if not mc:
            raise api.Erreur(404, 'Manche introuvable.')
        mc = dict(mc)
        # Anti-triche : un résultat seulement pour une manche que l'hôte a lancée (« en_jeu »), avec LA partie de cette
        # manche. Sans partie_id : seulement une coupure (partie interrompue, hôte perdu, adversaire parti).
        if mc['en_jeu_le'] is None:
            raise api.Erreur(409, "Cette manche n'a pas encore commencé : attends que la partie soit lancée.")
        coupure = issue == 'interrompue' or fin == 'hote_perdu' or (issue == 'gagne' and fin == 'adversaire_parti')
        if pid and pid != mc['partie_id']:
            raise api.Erreur(409, "Ce résultat n'est pas celui de la partie de cette manche.")
        if not pid and not coupure:
            raise api.Erreur(409, 'Il manque la partie de cette manche : le résultat ne peut pas compter.')
        avant = db.execute('SELECT * FROM tournois_resultats WHERE match_id=? AND numero=? AND essai=? AND joueur_id=?',
                           (m['id'], numero, essai, jid)).fetchone()
        if avant:
            if (avant['issue'], avant['fin'], avant['partie_id'] or '', avant['mes_kills'], avant['ses_kills']) != (issue, fin, pid, mes, ses):
                raise api.Erreur(409, 'Résultat déjà envoyé.')
        else:
            db.execute("""INSERT INTO tournois_resultats(match_id, numero, essai, joueur_id, partie_id, issue, fin, mes_kills, ses_kills, cree_le)
                VALUES (?,?,?,?,?,?,?,?,?,?)""", (m['id'], numero, essai, jid, pid or None, issue, fin, mes, ses, t))
        if tr['etat'] == 'en_cours' and mc['etat'] in MANCHE_ACTIVE and m['etat'] == 'en_cours':
            _traiter_match(db, tr, cfg, m['id'], t)
            _verifier_fin(db, tr, cfg, t)
        mc = dict(db.execute('SELECT * FROM tournois_manches WHERE match_id=? AND numero=? AND essai=?', (m['id'], numero, essai)).fetchone())
        decision = None
        if mc['etat'] == 'finie':
            decision = {'gagnant': 'toi' if mc['gagnant'] == jid else 'adversaire' if mc['gagnant'] else None, 'comment': mc['comment']}
        elif mc['etat'] == 'rejouee':
            decision = {'gagnant': None, 'comment': 'rejouer'}
        elif mc['etat'] == 'litige':
            decision = {'gagnant': None, 'comment': 'litige'}
        vue = _vue_match(db, tr, cfg, _match(db, m['id']), jid, t)
    return 200, {'recu': True, 'decision': decision, 'match': vue}


def api_contester(req, db):
    """POST /api/tournois/contester { jeton, match, manche, texte } : pendant 3 min ; le tournoi ne s'arrête pas."""
    _assurer_tables(db)
    d, jid = _joueur(req)
    _limiter(db, 'tournoi:contester:' + jid, 5, 3600)
    t = horloge()
    texte = api.nettoyer(d.get('texte'), 200)
    if len(texte) < 3:
        raise api.Erreur(400, 'Explique en quelques mots ce qui ne va pas.')
    with _Ecriture(db):
        tr, cfg, m = _match_du_joueur(db, d, jid)
        numero = _entier(d.get('manche'), 1, 99)
        mc = db.execute("SELECT * FROM tournois_manches WHERE match_id=? AND numero=? AND etat IN ('finie','litige') ORDER BY essai DESC LIMIT 1",
                        (m['id'], numero)).fetchone()
        if not mc:
            raise api.Erreur(404, 'Manche introuvable.')
        if t > (mc['finie_le'] or 0) + cfg['fenetre_contester']:
            raise api.Erreur(409, 'Trop tard pour contester cette manche.')
        if db.execute('INSERT OR IGNORE INTO tournois_contestations(match_id, numero, joueur_id, texte, cree_le) VALUES (?,?,?,?,?)',
                      (m['id'], numero, jid, texte, t)).rowcount:
            db.execute('UPDATE tournois_matchs SET a_verifier=1 WHERE id=?', (m['id'],))
            _journal(db, tr['id'], m['id'], f"Manche {numero} contestée par {_pseudo(db, tr['id'], jid)} : à vérifier", {'texte': texte}, t)
    return 200, {'ok': True}


def _rattraper_objets(db, jid, t):
    cfg = reglages(db)
    if not cfg['cosmetiques']:
        return []
    with _Ecriture(db):
        return _donner_objets(db, cfg, jid, 0, t)


def api_palmares(req, db):
    """POST /api/tournois/palmares { jeton } : mon palmarès + les 20 premiers du Classement des Duels (pseudos seulement)."""
    _assurer_tables(db)
    d, jid = _joueur(req)
    _limiter(db, 'tournoi:palmares:' + jid, 20, 60)
    t = horloge()
    cfg = reglages(db)
    saison = cfg['saison']
    objets = _rattraper_objets(db, jid, t)
    l = db.execute('SELECT * FROM tournois_palmares WHERE saison=? AND joueur_id=?', (saison, jid)).fetchone()
    moi = {'points': 0, 'titres': 0, 'meilleur_titre': None, 'trophees': [], 'tournois': 0, 'matchs_gagnes': 0, 'finales': 0}
    if l:
        moi.update({'points': l['points'], 'titres': l['titres'], 'meilleur_titre': l['meilleur_titre'],
                    'trophees': _charger(l['trophees'], []), 'tournois': l['tournois'], 'matchs_gagnes': l['matchs_gagnes'], 'finales': l['finales']})
    classement = [{'rang': i, 'pseudo': r['pseudo'] or 'Joueur', 'points': r['points'], 'titre': r['meilleur_titre'], 'moi': r['joueur_id'] == jid}
                  for i, r in enumerate(db.execute("""SELECT joueur_id, pseudo, points, meilleur_titre FROM tournois_palmares
                      WHERE saison=? AND points > 0 ORDER BY points DESC, titres DESC, matchs_gagnes DESC, maj_le LIMIT 20""", (saison,)), 1)]
    # tous les cosmétiques des tournois déjà donnés à ce joueur : le jeu les remet dans le casier s'ils manquent (profil
    # effacé, autre navigateur) — ils arrivent dans un cadeau DÉJÀ OUVERT, que rien d'autre n'applique au profil
    mes_objets = [r['objet'] for r in db.execute('SELECT objet FROM tournois_objets WHERE joueur_id=? ORDER BY cree_le', (jid,))]
    # Accueil A (correctif du 29 déc. 2026) : un objet des tournois reçu dans un cadeau ouvert (cadeau du staff) compte aussi :
    # le jeu retire de son casier les objets des tournois que cette liste ne contient pas
    mes_objets += [o for o in gestion.exclusifs_recus_en_cadeau(db, jid, [o[0] for o in OBJETS]) if o not in mes_objets]
    return 200, {'maintenant': t, 'saison': saison, 'moi': moi, 'classement': classement, 'objets_offerts': objets, 'mes_objets': mes_objets}


# ================================================================ panel admin
def _session(req, db, permission, ecriture=False):
    _assurer_tables(db)
    _assurer_permissions()
    return api.session_admin(req, db, ecriture=ecriture, permission=permission)


def _a_le_droit(s, perm):
    roles = api.PERMISSIONS.get(perm) or set(PERMISSIONS_EXTERNES.get(perm, ()))
    return s['role'] in roles


def admin_tournois(req, db):
    """GET /api/admin/tournois : réglages, calendrier, tournois en cours et derniers, à regarder, statistiques."""
    _session(req, db, 'tournois.voir')
    t = horloge()
    cfg = reglages(db)
    calendrier = [{'debut': t0, 'cle': cle, 'nom': _nom_tournoi(cfg, t0), 'quand': texte_quand(t0, t)}
                  for t0, cle in creneaux(cfg, t, t + 7 * 86400)] if cfg['actif'] else []
    actifs = [_vue_tournoi(db, dict(l), t) for l in db.execute(
        "SELECT * FROM tournois WHERE etat IN ('annonce','inscriptions','tirage','en_cours') ORDER BY debut LIMIT 30")]
    derniers = []
    lignes = [dict(l) for l in db.execute("SELECT * FROM tournois WHERE etat IN ('fini','annule') ORDER BY debut DESC LIMIT 30")]
    qui = gestion.qui_lot(db, [l['champion'] for l in lignes])
    for l in lignes:
        v = _vue_court(db, l)
        v['champion_code'] = qui.get(l['champion'], {}).get('code') if l['champion'] else None
        v['duree'] = (l['fini_le'] - l['debut']) if l['fini_le'] and l['etat'] == 'fini' else None
        derniers.append(v)
    litiges = []
    for m in db.execute("""SELECT m.*, t.nom AS tournoi_nom FROM tournois_matchs m JOIN tournois t ON t.id=m.tournoi_id
            WHERE m.etat='litige' OR (m.a_verifier=1 AND m.fini_le > ?) ORDER BY m.id DESC LIMIT 50""", (t - 7 * 86400,)):
        q = gestion.qui_lot(db, [m['joueur_a'], m['joueur_b']])
        cfg_t = _cfg(_tournoi(db, m['tournoi_id']))
        litiges.append({'match': m['id'], 'tournoi': m['tournoi_id'], 'tournoi_nom': m['tournoi_nom'], 'etat': m['etat'],
                        'a': q.get(m['joueur_a']), 'b': q.get(m['joueur_b']), 'score': [m['score_a'], m['score_b']],
                        'litige_reste': max(0, (m['litige_le'] or t) + cfg_t['delai_litige'] - t) if m['etat'] == 'litige' else None,
                        'contestations': [dict(c, joueur=gestion.qui(db, c['joueur_id'])) for c in db.execute(
                            'SELECT numero, joueur_id, texte, cree_le FROM tournois_contestations WHERE match_id=?', (m['id'],))]})
    for x in litiges:
        for c in x['contestations']:
            c.pop('joueur_id', None)
    retenus = []
    for r in db.execute('SELECT * FROM tournois_recompenses WHERE en_attente=1 AND cree_le > ? ORDER BY cree_le DESC', (t - 7 * 86400,)):
        retenus.append({'tournoi': r['tournoi_id'], 'joueur': gestion.qui(db, r['joueur_id']), 'bonus': _charger(r['details'], {}).get('en_attente'),
                        'jusqu_a': r['cree_le'] + 7 * 86400})
    depuis = t - 7 * 86400
    st = db.execute("""SELECT SUM(etat='fini') AS finis, SUM(etat='annule') AS annules, AVG(CASE WHEN etat='fini' THEN presents END) AS joueurs,
        AVG(CASE WHEN etat='fini' THEN fini_le - debut END) AS duree FROM tournois WHERE debut > ? AND etat IN ('fini','annule')""", (depuis,)).fetchone()
    stats = {'finis': st['finis'] or 0, 'annules': st['annules'] or 0, 'joueurs_moyen': round(st['joueurs'] or 0, 1),
             'duree_moyenne': int(st['duree'] or 0),
             'forfaits': db.execute('SELECT COUNT(*) FROM tournois_inscrits WHERE forfait=1 AND forfait_le > ?', (depuis,)).fetchone()[0],
             'litiges': db.execute("SELECT COUNT(*) FROM tournois_matchs WHERE litige_le > ?", (depuis,)).fetchone()[0],
             'gemmes': db.execute('SELECT COALESCE(SUM(gemmes), 0) FROM tournois_recompenses WHERE cree_le > ?', (depuis,)).fetchone()[0],
             'gemmes_retenues': db.execute('SELECT COALESCE(SUM(gemmes_retenues), 0) FROM tournois_recompenses WHERE cree_le > ?', (depuis,)).fetchone()[0]}
    return 200, {'maintenant': t, 'reglages': cfg, 'defauts': REGLAGES_DEFAUT, 'bornes': BORNES, 'formats': FORMATS,
                 'gemmes_module': hasattr(passe_royal, 'crediter_gemmes'), 'xp_module': hasattr(passe_royal, 'ajouter_xp'),
                 'calendrier': calendrier, 'actifs': actifs, 'derniers': derniers,
                 'a_regarder': {'litiges': litiges, 'retenus': retenus}, 'stats': stats}


def _lire_heures(v, quoi):
    if not isinstance(v, list) or len(v) > 8:
        raise api.Erreur(400, f'{quoi} : une liste de 8 heures au plus.')
    hs = []
    for h in v:
        if not isinstance(h, str) or not RE_HEURE.fullmatch(h):
            raise api.Erreur(400, f'{quoi} : heure au format HH:MM (ex. 18:30).')
        hs.append(h)
    return sorted(set(hs))


def _date_ok(s):
    m = RE_DATE.fullmatch(s) if isinstance(s, str) else None
    if not m:
        return None
    try:
        return datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def lire_reglages(d, avant):
    """Contrôle tout ce que le panel envoie (bornes, formats) : 400 avec un message clair, sinon les nouveaux réglages."""
    r = _copie(avant)
    for k in INTERRUPTEURS:
        if k in d:
            if not isinstance(d[k], bool):
                raise api.Erreur(400, f'« {k} » : oui ou non.')
            r[k] = d[k]
    if 'format' in d:
        if d['format'] not in FORMATS:
            raise api.Erreur(400, 'Format inconnu (seulement « duel » pour le moment).')
        r['format'] = d['format']
    if 'mode' in d:
        if d['mode'] not in MODES_PUBLICS:
            raise api.Erreur(400, 'Les tournois se jouent seulement en Mêlée (mode public).')
        r['mode'] = d['mode']
    for k, (mini, maxi) in BORNES.items():
        if k in d:
            if isinstance(d[k], bool) or not isinstance(d[k], int) or not mini <= d[k] <= maxi:
                raise api.Erreur(400, f'« {k} » : un nombre entier entre {mini} et {maxi}.')
            r[k] = d[k]
    if 'creneaux' in d:
        if not isinstance(d['creneaux'], list) or len(d['creneaux']) > 20:
            raise api.Erreur(400, 'Créneaux : une liste de 20 lignes au plus.')
        cr = []
        for c in d['creneaux']:
            if not isinstance(c, dict):
                raise api.Erreur(400, 'Créneaux : chaque ligne a des jours et des heures.')
            jours = c.get('jours')
            if not isinstance(jours, list) or not jours or any(isinstance(j, bool) or not isinstance(j, int) or not 0 <= j <= 6 for j in jours):
                raise api.Erreur(400, 'Créneaux : jours de 0 (lundi) à 6 (dimanche).')
            cr.append({'jours': sorted(set(jours)), 'heures': _lire_heures(c.get('heures'), 'Créneaux')})
        r['creneaux'] = cr
    if 'creneaux_vacances' in d:
        r['creneaux_vacances'] = _lire_heures(d['creneaux_vacances'], 'Heures des vacances')
    if 'vacances' in d:
        if not isinstance(d['vacances'], list) or len(d['vacances']) > 20:
            raise api.Erreur(400, 'Vacances : 20 périodes au plus.')
        vac = []
        for p in d['vacances']:
            deb, fin = (_date_ok(p.get('debut')), _date_ok(p.get('fin'))) if isinstance(p, dict) else (None, None)
            if not deb or not fin:
                raise api.Erreur(400, 'Vacances : dates au format AAAA-MM-JJ.')
            if deb > fin or (fin - deb).days > 120:
                raise api.Erreur(400, 'Vacances : le début doit être avant la fin (120 jours au plus).')
            vac.append({'debut': deb.isoformat(), 'fin': fin.isoformat()})
        r['vacances'] = sorted(vac, key=lambda p: p['debut'])
    if r['min_joueurs'] > r['max_joueurs']:
        raise api.Erreur(400, 'Le minimum de joueurs doit être plus petit que le maximum.')
    if not r['fermeture_avant'] < r['presence_avant'] < r['inscriptions_avant'] <= r['annonce_avant']:
        raise api.Erreur(400, 'Délais : fermeture < présence < inscriptions ≤ annonce.')
    if r['garde_fou'] <= r['duree_visee']:
        raise api.Erreur(400, 'Le garde-fou doit être après la durée visée du tournoi.')
    if r['duree_manche_max'] <= r['duree_manche_jeu']:
        raise api.Erreur(400, 'La durée maximum d\'une manche doit être plus grande que sa durée de jeu.')
    if r['absence_match'] < r['absence']:
        raise api.Erreur(400, 'L\'absence qui fait perdre le match doit être plus longue que celle qui fait perdre la manche.')
    return r


def admin_reglages(req, db):
    """POST /api/admin/tournois/reglages : tournois.regler + CSRF + « CONFIRMER »."""
    s = _session(req, db, 'tournois.regler', ecriture=True)
    d = req.json()
    api.exiger_confirmation(d)
    avant = reglages(db)
    apres = lire_reglages(d, avant)
    t = horloge()
    with _Ecriture(db):
        api.ecrire_reglage(db, 'tournois', apres)
        # les tournois pas encore commencés du calendrier suivent les nouveaux réglages
        for l in db.execute("SELECT * FROM tournois WHERE etat IN ('annonce','inscriptions') AND cle NOT LIKE 'special-%'").fetchall():
            if l['etat'] == 'annonce':
                db.execute("""UPDATE tournois SET min_joueurs=?, max_joueurs=?, reglages=?, inscriptions_le=?, presence_le=?, fermeture_le=?
                    WHERE id=?""", (apres['min_joueurs'], apres['max_joueurs'], json.dumps(apres, ensure_ascii=False),
                                    l['debut'] - apres['inscriptions_avant'], l['debut'] - apres['presence_avant'], l['debut'] - apres['fermeture_avant'], l['id']))
            else:
                db.execute('UPDATE tournois SET min_joueurs=?, max_joueurs=?, reglages=? WHERE id=?',
                           (apres['min_joueurs'], apres['max_joueurs'], json.dumps(apres, ensure_ascii=False), l['id']))
        changes = {k: {'avant': avant[k], 'apres': apres[k]} for k in apres if avant.get(k) != apres[k]}
        _journal(db, 0, None, f"Réglages des tournois modifiés par {s['identifiant']}", changes, t)
        api.journaliser(db, s, 'tournois.regler : réglages des tournois modifiés', 'tournois', None, changes, req=req)
    reveiller()
    return 200, {'ok': True, 'reglages': apres}


def admin_creer(req, db):
    """POST /api/admin/tournois/creer : tournoi spécial { date, heure, nom, min, max } (au moins 30 min plus tard)."""
    s = _session(req, db, 'tournois.regler', ecriture=True)
    d = req.json()
    api.exiger_confirmation(d)
    t = horloge()
    jour = _date_ok(d.get('date'))
    h = d.get('heure')
    if not jour or not isinstance(h, str) or not RE_HEURE.fullmatch(h):
        raise api.Erreur(400, 'Date AAAA-MM-JJ et heure HH:MM (heure de Paris).')
    t0 = heure_paris(jour.year, jour.month, jour.day, int(h[:2]), int(h[3:]))
    if t0 < t + 1800:
        raise api.Erreur(400, 'Un tournoi spécial commence au moins 30 minutes plus tard.')
    if t0 > t + 60 * 86400:
        raise api.Erreur(400, 'Pas plus de 60 jours à l\'avance.')
    cfg = reglages(db)
    mini = _entier(d.get('min'), *BORNES['min_joueurs']) if d.get('min') is not None else cfg['min_joueurs']
    maxi = _entier(d.get('max'), *BORNES['max_joueurs']) if d.get('max') is not None else cfg['max_joueurs']
    if mini is None or maxi is None or mini > maxi:
        raise api.Erreur(400, f"Minimum ({BORNES['min_joueurs'][0]} à {BORNES['min_joueurs'][1]}) plus petit que le maximum "
                              f"({BORNES['max_joueurs'][0]} à {BORNES['max_joueurs'][1]}).")
    nom = api.nettoyer(d.get('nom'), 40) or f"Tournoi spécial · {texte_heure(t0)}"
    cfg_t = dict(cfg, min_joueurs=mini, max_joueurs=maxi)
    with _Ecriture(db):
        n = db.execute("SELECT COUNT(*) FROM tournois WHERE cle LIKE 'special-%'").fetchone()[0] + 1
        tid = _creer_tournoi(db, cfg_t, f'special-{n}', t0, t, nom=nom, mini=mini, maxi=maxi)
        if not tid:
            raise api.Erreur(409, 'Ce tournoi existe déjà.')
        api.journaliser(db, s, f'tournois.creer : tournoi spécial « {nom} » ({texte_quand(t0, t)})', 'tournois', f'tournoi:{tid}', None, req=req)
    reveiller()
    return 201, {'ok': True, 'tournoi': _vue_tournoi(db, _tournoi(db, tid), t)}


def admin_tournoi(req, db, tid):
    """GET /api/admin/tournois/<id> : tout le tournoi (codes joueurs, manches, résultats envoyés, contestations, journal)."""
    _session(req, db, 'tournois.voir')
    tr = _tournoi(db, tid)
    if not tr:
        raise api.Erreur(404, 'Tournoi introuvable.')
    t = horloge()
    ins = [dict(l) for l in db.execute('SELECT * FROM tournois_inscrits WHERE tournoi_id=? ORDER BY COALESCE(tete, 999), inscrit_le', (tid,))]
    matchs = [dict(l) for l in db.execute('SELECT * FROM tournois_matchs WHERE tournoi_id=? ORDER BY tour, position', (tid,))]
    qui = gestion.qui_lot(db, [i['joueur_id'] for i in ins] + [tr['champion']])

    def q(j):
        return qui.get(j) if j else None
    for i in ins:
        i['joueur'] = q(i.pop('joueur_id'))
    for m in matchs:
        manches = [dict(x) for x in db.execute('SELECT * FROM tournois_manches WHERE match_id=? ORDER BY numero, essai', (m['id'],))]
        for x in manches:
            x['resultats'] = [dict(r, joueur=q(r['joueur_id'])) for r in db.execute(
                'SELECT * FROM tournois_resultats WHERE match_id=? AND numero=? AND essai=? ORDER BY cree_le', (m['id'], x['numero'], x['essai']))]
            for r in x['resultats']:
                r.pop('joueur_id', None)
            x['hote'] = q(x['hote'])
            x['gagnant'] = q(x['gagnant'])
            x['faute'] = q(x.get('faute'))  # le joueur à qui la salle ratée est reprochée (code, jamais l'identifiant interne)
        m['manches'] = manches
        m['contestations'] = [dict(c, joueur=q(c['joueur_id'])) for c in db.execute(
            'SELECT * FROM tournois_contestations WHERE match_id=?', (m['id'],))]
        for c in m['contestations']:
            c.pop('joueur_id', None)
        m['nom_tour'] = nom_tour(m['tour'], tr['nb_tours'] or 1)
        m['a'], m['b'], m['gagnant'] = q(m.pop('joueur_a')), q(m.pop('joueur_b')), q(m['gagnant'])
    recomp = [dict(r, joueur=q(r['joueur_id']), details=_charger(r['details'], {}), objets=_charger(r['objets'], []))
              for r in db.execute('SELECT * FROM tournois_recompenses WHERE tournoi_id=?', (tid,))]
    for r in recomp:
        r.pop('joueur_id', None)
    journal = [dict(l, details=_charger(l['details'], {})) for l in db.execute(
        'SELECT * FROM tournois_journal WHERE tournoi_id=? ORDER BY id DESC LIMIT 300', (tid,))]
    vue = _vue_tournoi(db, tr, t)
    vue['champion'] = q(tr['champion'])
    return 200, {'maintenant': t, 'tournoi': vue, 'reglages': _cfg(tr), 'inscrits': ins, 'matchs': matchs, 'recompenses': recomp, 'journal': journal}


def _raison(d, mini=3):
    r = api.nettoyer(d.get('raison'), 200)
    if len(r) < mini:
        raise api.Erreur(400, 'Écris une raison (quelques mots).')
    return r


def admin_annuler(req, db, tid):
    """POST /api/admin/tournois/<id>/annuler : tournois.annuler + « CONFIRMER » + raison. Aucune récompense si pas fini."""
    s = _session(req, db, 'tournois.annuler', ecriture=True)
    d = req.json()
    api.exiger_confirmation(d)
    raison = _raison(d)
    t = horloge()
    with _Ecriture(db):
        tr = _tournoi(db, tid)
        if not tr:
            raise api.Erreur(404, 'Tournoi introuvable.')
        if tr['etat'] in ('fini', 'annule'):
            raise api.Erreur(409, 'Ce tournoi est déjà fini.' if tr['etat'] == 'fini' else 'Ce tournoi est déjà annulé.')
        _annuler(db, tid, f'annulé par le staff : {raison}', t)
        api.journaliser(db, s, f"tournois.annuler : « {tr['nom']} » annulé — {raison}", 'tournois', f'tournoi:{tid}', {'raison': raison}, req=req)
    return 200, {'ok': True, 'tournoi': _vue_tournoi(db, _tournoi(db, tid), t)}


def admin_regler(req, db, mid):
    """POST /api/admin/tournois/match/<id>/regler { gagnant: 'a' | 'b' | 'aucun', raison, menteur?: 'a' | 'b' } : règle un
    litige ou un match bloqué (décide le MATCH) ; le tournoi continue tout seul. menteur = le joueur qui a envoyé un faux
    résultat (un forfait compté pour lui)."""
    s = _session(req, db, 'tournois.arbitrer', ecriture=True)
    d = req.json()
    choix = d.get('gagnant')
    if choix not in ('a', 'b', 'aucun'):
        raise api.Erreur(400, "Choisis le gagnant : « a », « b » ou « aucun ».")
    menteur_choix = d.get('menteur')
    if menteur_choix not in (None, '', 'a', 'b'):
        raise api.Erreur(400, "Le menteur : « a », « b » ou rien.")
    raison = _raison(d)
    t = horloge()
    with _Ecriture(db):
        m = _match(db, mid)
        if not m:
            raise api.Erreur(404, 'Match introuvable.')
        tr = _tournoi(db, m['tournoi_id'])
        if tr['etat'] != 'en_cours':
            raise api.Erreur(409, "Ce tournoi n'est pas en cours.")
        if m['etat'] in ETATS_FINIS_MATCH or not (m['joueur_a'] and m['joueur_b']):
            raise api.Erreur(409, "Ce match n'est pas à régler (déjà fini, ou joueurs pas encore connus).")
        cfg = _cfg(tr)
        gagnant = m['joueur_a'] if choix == 'a' else m['joueur_b'] if choix == 'b' else None
        mc = _manche_courante(db, mid)
        if mc and mc['etat'] in MANCHE_ACTIVE + ('litige',):
            db.execute("UPDATE tournois_manches SET etat='finie', gagnant=?, comment='staff', finie_le=? WHERE match_id=? AND numero=? AND essai=?",
                       (gagnant, t, mid, mc['numero'], mc['essai']))
        _finir_match(db, tr, cfg, m, gagnant, 'staff', t, etat='decide')
        _journal(db, tr['id'], mid, f"Match réglé par le staff ({s['identifiant']}) : {_pseudo(db, tr['id'], gagnant) if gagnant else 'personne ne passe'}"
                 f' — {raison}', None, t)
        if menteur_choix:
            _noter_menteur(db, tr, m, m['joueur_a'] if menteur_choix == 'a' else m['joueur_b'], t, f"reconnu par le staff ({s['identifiant']})")
        api.journaliser(db, s, f"tournois.arbitrer : match {mid} réglé ({choix}) — {raison}", 'tournois', f'tournoi:{tr["id"]}',
                        {'match': mid, 'gagnant': choix, 'menteur': menteur_choix or None, 'raison': raison}, req=req)
        _avancer_en_cours(db, tr, cfg, t)
    return 200, {'ok': True, 'match': _match(db, mid)['etat'], 'tournoi': _tournoi(db, tr['id'])['etat']}


def admin_menteur(req, db, mid):
    """POST /api/admin/tournois/match/<id>/menteur { joueur: 'a' | 'b', raison } : tournois.arbitrer. Le staff a vu (après
    coup, même si le match est fini ou tiré au sort) que ce joueur a envoyé un faux résultat : un forfait compté pour lui
    (3 forfaits en 7 jours = plus de tournoi pendant 24 h). Le résultat du match ne change pas (pour ça : disqualifier)."""
    s = _session(req, db, 'tournois.arbitrer', ecriture=True)
    d = req.json()
    if d.get('joueur') not in ('a', 'b'):
        raise api.Erreur(400, "Choisis le joueur : « a » ou « b ».")
    raison = _raison(d)
    t = horloge()
    with _Ecriture(db):
        m = _match(db, mid)
        if not m or not (m['joueur_a'] and m['joueur_b']):
            raise api.Erreur(404, 'Match introuvable.')
        tr = _tournoi(db, m['tournoi_id'])
        jid = m['joueur_a'] if d['joueur'] == 'a' else m['joueur_b']
        _noter_menteur(db, tr, m, jid, t, f"reconnu par le staff ({s['identifiant']}) — {raison}")
        api.journaliser(db, s, f"tournois.menteur : {api.code_court(jid)} (match {mid}) — {raison}", 'tournois', 'joueur:' + jid,
                        {'tournoi': tr['id'], 'match': mid, 'raison': raison}, req=req)
    return 200, {'ok': True}


def _donner_titre_au_finaliste(db, tr, cfg, ancien, t, qui):
    """Après la fin : le champion est disqualifié → le finaliste devient champion (trophée, bonus de champion en plus de
    celui de finaliste, XP, palmarès, cosmétiques). Renvoie le nouveau champion, ou None (pas de finaliste possible)."""
    tid = tr['id']
    finale = db.execute('SELECT * FROM tournois_matchs WHERE tournoi_id=? AND tour=? AND position=0', (tid, tr['nb_tours'])).fetchone()
    if not finale or ancien not in (finale['joueur_a'], finale['joueur_b']):
        return None
    nouveau = _autre(dict(finale), ancien)
    ins = _ins(db, tid, nouveau) if nouveau else None
    if not ins or ins['etat'] != 'finaliste':
        return None
    db.execute("UPDATE tournois SET champion=?, raison=? WHERE id=?", (nouveau, f"champion disqualifié par le staff : titre donné à {ins['pseudo']}", tid))
    db.execute("UPDATE tournois_inscrits SET etat='champion' WHERE tournoi_id=? AND joueur_id=?", (tid, nouveau))
    r = db.execute('SELECT * FROM tournois_recompenses WHERE tournoi_id=? AND joueur_id=?', (tid, nouveau)).fetchone()
    details = _charger(r['details'], {}) if r else {}
    gain = GEMMES['champion'] + (GEMMES['champion_8'] if (tr['presents'] or 0) >= 8 else 0) - GEMMES['finaliste']
    verse = False
    if r and gain > 0 and cfg['gemmes'] and not details.get('connexions') and not details.get('en_attente') \
            and not api.sanction_active(db, nouveau, ('cadeaux', 'suspension')):
        verse = _crediter(db, nouveau, gain, 'tournoi', f'tournoi:{tid}:{nouveau}:promu')
    details['promu'] = {'par': qui, 'gemmes': gain if verse else 0}
    if r:
        db.execute('UPDATE tournois_recompenses SET trophee=?, gemmes=gemmes+?, details=? WHERE tournoi_id=? AND joueur_id=?',
                   (trophee(tr['presents'] or 0)[0], gain if verse else 0, json.dumps(details, ensure_ascii=False), tid, nouveau))
    _ajouter_xp(db, cfg, nouveau, XP['champion'], f'tournoi:{tid}:champion:{nouveau}')
    if r:
        db.execute('UPDATE tournois_recompenses SET xp=? WHERE tournoi_id=? AND joueur_id=?', (_xp_donnee(db, nouveau, tid), tid, nouveau))
    p = _recalculer_palmares(db, tr['saison'], nouveau, t)
    db.execute('UPDATE tournois_recompenses SET titre=? WHERE tournoi_id=? AND joueur_id=?', (p['meilleur_titre'], tid, nouveau))
    _donner_objets(db, cfg, nouveau, tid, t)
    _journal(db, tid, finale['id'], f"Titre de champion donné au finaliste {ins['pseudo']} par le staff ({qui})"
             + (f' : +{gain} 💎' if verse else ''), None, t)
    return nouveau


def admin_disqualifier(req, db, tid):
    """POST /api/admin/tournois/<id>/disqualifier { code, raison, retirer_gemmes, titre_au_finaliste, confirmation } :
    tournois.arbitrer (+ gemmes.corriger pour retirer des gemmes). Pendant le tournoi : l'adversaire du moment passe.
    Après : gemmes, titre et trophée retirés ; si c'était le champion et titre_au_finaliste, le finaliste devient
    champion ; sinon le tournoi reste SANS champion (écrit au journal et dans le palmarès du tournoi)."""
    s = _session(req, db, 'tournois.arbitrer', ecriture=True)
    d = req.json()
    retirer = d.get('retirer_gemmes') is True
    au_finaliste = d.get('titre_au_finaliste') is True
    if retirer and not _a_le_droit(s, 'gemmes.corriger'):
        raise api.Erreur(403, f"Ton rôle ({api.ROLES[s['role']]}) ne permet pas de retirer des gemmes.")
    api.exiger_confirmation(d)
    raison = _raison(d)
    jid = api.joueur_par_code(db, d.get('code'))
    t = horloge()
    retire = 0
    with _Ecriture(db):
        tr = _tournoi(db, tid)
        if not tr:
            raise api.Erreur(404, 'Tournoi introuvable.')
        ins = _ins(db, tid, jid)
        if not ins or ins['etat'] in ('retire', 'disqualifie'):
            raise api.Erreur(409, "Ce joueur n'est pas (ou plus) dans ce tournoi.")
        cfg = _cfg(tr)
        ancien = ins['etat']
        db.execute("UPDATE tournois_inscrits SET etat='disqualifie' WHERE tournoi_id=? AND joueur_id=?", (tid, jid))
        if tr['etat'] == 'en_cours':
            for m in db.execute(f"""SELECT * FROM tournois_matchs WHERE tournoi_id=? AND (joueur_a=? OR joueur_b=?)
                    AND etat NOT IN ({','.join('?' * len(ETATS_FINIS_MATCH))})""", (tid, jid, jid, *ETATS_FINIS_MATCH)).fetchall():
                m = dict(m)
                autre = _autre(m, jid)
                if m['etat'] == 'vide':  # il attendait son prochain adversaire : sa place se libère
                    cote = 'joueur_a' if m['joueur_a'] == jid else 'joueur_b'
                    db.execute(f'UPDATE tournois_matchs SET {cote}=NULL WHERE id=?', (m['id'],))
                    _reevaluer_vide(db, tr, m['id'], t)
                else:
                    _finir_match(db, tr, cfg, m, autre, 'disqualification', t, etat='decide')
            _avancer_en_cours(db, tr, cfg, t)
        elif tr['etat'] == 'fini':
            r = db.execute('SELECT * FROM tournois_recompenses WHERE tournoi_id=? AND joueur_id=?', (tid, jid)).fetchone()
            if r and retirer and r['verse'] and r['gemmes'] > 0 and not r['retire']:
                solde = passe_royal.solde_gemmes(db, jid) if hasattr(passe_royal, 'solde_gemmes') else 0
                retire = min(r['gemmes'], max(0, solde))
                if retire and not _crediter(db, jid, -retire, 'retrait', f'retrait:tournoi:{tid}:{jid}'):
                    retire = 0
            if r:
                db.execute('UPDATE tournois_recompenses SET retire=? WHERE tournoi_id=? AND joueur_id=?', (1 if retirer else r['retire'], tid, jid))
            if tr['champion'] == jid:
                db.execute("UPDATE tournois SET champion=NULL, raison='champion disqualifié par le staff' WHERE id=?", (tid,))
                nouveau = _donner_titre_au_finaliste(db, tr, cfg, jid, t, s['identifiant']) if au_finaliste else None
                if not nouveau:
                    _journal(db, tid, None, "Le champion est disqualifié : ce tournoi n'a plus de champion"
                             + (" (pas de finaliste à qui donner le titre)" if au_finaliste else " (titre pas donné au finaliste)"), None, t)
            _recalculer_palmares(db, tr['saison'], jid, t)
        _journal(db, tid, None, f"{ins['pseudo']} ({api.code_court(jid)}) disqualifié par le staff ({s['identifiant']}) — {raison}"
                 + (f' ; {retire} 💎 retirées' if retire else ''), {'avant': ancien}, t)
        api.journaliser(db, s, f"tournois.disqualifier : {api.code_court(jid)} disqualifié du tournoi {tid} — {raison}", 'tournois',
                        'joueur:' + jid, {'tournoi': tid, 'retirer_gemmes': retirer, 'gemmes_retirees': retire,
                                          'titre_au_finaliste': au_finaliste}, req=req)
        champion = _tournoi(db, tid)['champion']
    return 200, {'ok': True, 'gemmes_retirees': retire, 'champion': api.code_court(champion) if champion else None}


def _reevaluer_vide(db, tr, mid, t):
    """Un match « vide » dont une place s'est libérée : si les deux matchs d'avant sont finis, on le règle."""
    s = _match(db, mid)
    sources = db.execute('SELECT etat FROM tournois_matchs WHERE tournoi_id=? AND tour=? AND position IN (?,?)',
                         (tr['id'], s['tour'] - 1, 2 * s['position'], 2 * s['position'] + 1)).fetchall()
    if s['tour'] == 1 or all(x['etat'] in ETATS_FINIS_MATCH for x in sources):
        a, b = s['joueur_a'], s['joueur_b']
        if a and b:
            db.execute("UPDATE tournois_matchs SET etat='attente' WHERE id=?", (mid,))
        elif a or b:
            db.execute("UPDATE tournois_matchs SET etat='exempt', gagnant=?, comment='exempt', fini_le=? WHERE id=?", (a or b, t, mid))
            _placer_vainqueur(db, tr, _match(db, mid), t)
        else:
            db.execute("UPDATE tournois_matchs SET etat='annule', comment='personne', fini_le=? WHERE id=?", (t, mid))
            _placer_vainqueur(db, tr, _match(db, mid), t)


def admin_valider(req, db, tid):
    """POST /api/admin/tournois/<id>/valider { code } : donne les bonus retenus (même connexion en finale), sous 7 jours."""
    s = _session(req, db, 'tournois.arbitrer', ecriture=True)
    d = req.json()
    jid = api.joueur_par_code(db, d.get('code'))
    t = horloge()
    with _Ecriture(db):
        r = db.execute('SELECT * FROM tournois_recompenses WHERE tournoi_id=? AND joueur_id=?', (tid, jid)).fetchone()
        if not r or not r['en_attente']:
            raise api.Erreur(409, "Aucun bonus en attente pour ce joueur dans ce tournoi.")
        if t > r['cree_le'] + 7 * 86400:
            raise api.Erreur(410, 'Trop tard : les 7 jours sont passés.')
        details = _charger(r['details'], {})
        bonus = int(details.get('en_attente') or 0)
        verse = _crediter(db, jid, bonus, 'tournoi', f'tournoi:{tid}:{jid}:valide') if bonus else False
        details['valide_par'] = s['identifiant']
        db.execute("""UPDATE tournois_recompenses SET en_attente=0, gemmes=gemmes+?, gemmes_retenues=MAX(0, gemmes_retenues-?), details=?
            WHERE tournoi_id=? AND joueur_id=?""", (bonus if verse else 0, bonus if verse else 0, json.dumps(details, ensure_ascii=False), tid, jid))
        _journal(db, tid, None, f"Bonus validé par le staff ({s['identifiant']}) pour {api.code_court(jid)} : {bonus if verse else 0} 💎", None, t)
        api.journaliser(db, s, f'tournois.valider : bonus de {api.code_court(jid)} (tournoi {tid})', 'tournois', 'joueur:' + jid,
                        {'tournoi': tid, 'gemmes': bonus if verse else 0}, req=req)
    return 200, {'ok': True, 'gemmes': bonus if verse else 0}


ROUTES = [
    ('GET', r'/api/tournois', api_tournois, True),
    ('GET', r'/api/tournois/(\d+)', api_tournoi, True),
    ('POST', r'/api/tournois/moi', api_moi, True),
    ('POST', r'/api/tournois/inscription', api_inscription, True),
    ('POST', r'/api/tournois/desinscription', api_desinscription, True),
    ('POST', r'/api/tournois/presence', api_presence, True),
    ('POST', r'/api/tournois/salle', api_salle, True),
    ('POST', r'/api/tournois/resultat', api_resultat, True),
    ('POST', r'/api/tournois/contester', api_contester, True),
    ('POST', r'/api/tournois/palmares', api_palmares, True),
    ('GET', r'/api/admin/tournois', admin_tournois, False),
    ('POST', r'/api/admin/tournois/reglages', admin_reglages, False),
    ('POST', r'/api/admin/tournois/creer', admin_creer, False),
    ('POST', r'/api/admin/tournois/match/(\d+)/regler', admin_regler, False),
    ('POST', r'/api/admin/tournois/match/(\d+)/menteur', admin_menteur, False),
    ('GET', r'/api/admin/tournois/(\d+)', admin_tournoi, False),
    ('POST', r'/api/admin/tournois/(\d+)/annuler', admin_annuler, False),
    ('POST', r'/api/admin/tournois/(\d+)/disqualifier', admin_disqualifier, False),
    ('POST', r'/api/admin/tournois/(\d+)/valider', admin_valider, False),
]
