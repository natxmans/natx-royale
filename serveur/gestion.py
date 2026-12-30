"""NATX ROYALE — gestion du jeu (chargé par api.py).

- Côté jeu (public) : boîte de réception des cadeaux, profil déclaré par le jeu, signalements,
  réglages de la boutique / des esprits, cargaisons (le serveur tire la récompense et la donne une seule fois).
- Côté admin : comptes et rôles, journal d'audit, sessions, sauvegardes, tableau de bord, état du serveur,
  joueurs, sanctions, signalements, cadeaux, cosmétiques, boutique, promotions, esprits, événements.

Chaque route admin vérifie la session ET la permission du rôle (api.session_admin) ; les modifications
demandent le jeton anti-CSRF, et les actions sensibles une confirmation ou le mot de passe.
Aucune route n'exécute de commande système.
"""
import calendar
import json
import os
import random
import re
import sqlite3
import secrets
import threading
import time

import api
from api import Erreur, maintenant, nettoyer, limite, code_court, session_admin, journaliser, exiger_confirmation, exiger_mdp

_hasard = secrets.SystemRandom()
RARETES_ESPRIT = {'commun': 'Commun', 'rare': 'Rare', 'epique': 'Épique', 'legendaire': 'Légendaire'}
POIDS_RARETES_DEFAUT = {'commun': 60, 'rare': 25, 'epique': 11, 'legendaire': 4}
MOTIFS_SIGNALEMENT = {'triche': 'Triche', 'insultes': 'Insultes ou harcèlement', 'pseudo': 'Pseudo inapproprié',
                      'antijeu': 'Anti-jeu', 'autre': 'Autre'}
STATUTS_SIGNALEMENT = {'nouveau': 'Nouveau', 'en_cours': 'En cours', 'traite': 'Traité', 'rejete': 'Rejeté'}
CIBLES_PROMO = {'tout': 'Toute la boutique', 'categorie': 'Une catégorie', 'rarete': 'Une rareté',
                'collection': 'Une collection', 'objets': 'Des objets choisis'}
CATEGORIES_MODELE = ('chapeau', 'dos', 'pioche', 'deltaplane')
CONFIG_CARGAISON = {'delai_min': 90, 'delai_max': 210, 'max_par_partie': 1, 'joueurs_min': 1,
                    'pieces_min': 100, 'pieces_max': 300, 'proba_objet': 15, 'objets': [], 'raretes': None}
DUREES_SANCTION = (1, 24, 72, 168, 720)  # heures ; 0 = sans limite
RE_ID_PARTIE = re.compile(r'[0-9a-z]{8,32}')


def un(db, sql, *p):
    return db.execute(sql, p).fetchone()[0]


def entier(v, mini, maxi, defaut=0):
    try:
        return max(mini, min(maxi, int(v)))
    except (TypeError, ValueError):
        return defaut


def charger_json(texte, defaut):
    try:
        return json.loads(texte) if texte else defaut
    except ValueError:
        return defaut


def page_de(req):
    return entier(req.query.get('page'), 0, 10000)


def motif_like(t):
    return '%' + t.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'


def joueur_par_code(db, code):
    return api.joueur_par_code(db, code)


# ---------- Reconnaître les joueurs : code + dernier pseudo + surnom donné par les admins ----------
def qui_lot(db, jids):
    jids = [j for j in dict.fromkeys(jids) if j]
    if not jids:
        return {}
    res = {j: {'code': code_court(j), 'pseudo': None, 'surnom': None} for j in jids}
    for i in range(0, len(jids), 400):
        part = jids[i:i + 400]
        marques = ','.join('?' * len(part))
        for l in db.execute(f'SELECT joueur_id, pseudo FROM profils WHERE joueur_id IN ({marques})', part):
            res[l['joueur_id']]['pseudo'] = l['pseudo'] or None
        for l in db.execute(f'SELECT joueur_id, surnom FROM joueurs_notes WHERE joueur_id IN ({marques})', part):
            res[l['joueur_id']]['surnom'] = l['surnom'] or None
    return res


def qui(db, jid):
    return qui_lot(db, [jid]).get(jid) if jid else None


# ================================================================ sauvegardes
DOSSIER_SAUV = os.path.join(api.DONNEES, 'sauvegardes')
RE_SAUV = re.compile(r'natx-(\d{8}-\d{6})-(auto|manuelle|avant-restauration)\.db')
GARDER = {'auto': 14, 'manuelle': 20, 'avant-restauration': 10}
_verrou_sauv = threading.Lock()


def liste_sauvegardes():
    if not os.path.isdir(DOSSIER_SAUV):
        return []
    sortie = []
    for nom in os.listdir(DOSSIER_SAUV):
        m = RE_SAUV.fullmatch(nom)
        if m:
            chemin = os.path.join(DOSSIER_SAUV, nom)
            sortie.append({'nom': nom, 'motif': m.group(2), 'taille': os.path.getsize(chemin), 'cree_le': int(os.path.getmtime(chemin))})
    return sorted(sortie, key=lambda s: s['nom'][5:20], reverse=True)


def faire_sauvegarde(motif):
    """Copie cohérente de la base (API de sauvegarde de SQLite, sans arrêter le serveur)."""
    with _verrou_sauv:
        os.makedirs(DOSSIER_SAUV, exist_ok=True)
        try:
            os.chmod(DOSSIER_SAUV, 0o700)
        except OSError:
            pass
        nom = time.strftime('natx-%Y%m%d-%H%M%S', time.gmtime()) + f'-{motif}.db'
        chemin = os.path.join(DOSSIER_SAUV, nom)
        if os.path.exists(chemin):
            time.sleep(1.1)
            return faire_sauvegarde.__wrapped__(motif) if hasattr(faire_sauvegarde, '__wrapped__') else nom
        src, dst = sqlite3.connect(api.BASE, timeout=10), sqlite3.connect(chemin)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        try:
            os.chmod(chemin, 0o600)
        except OSError:
            pass
        for m, n in GARDER.items():  # on ne garde que les plus récentes de chaque sorte
            for vieille in [s for s in liste_sauvegardes() if s['motif'] == m][n:]:
                os.remove(os.path.join(DOSSIER_SAUV, vieille['nom']))
        return nom


def sauvegarde_auto_si_besoin():
    """Une sauvegarde automatique par jour (faite au passage d'une requête : pas de tâche planifiée à régler)."""
    try:
        autos = [s for s in liste_sauvegardes() if s['motif'] == 'auto']
        if not os.path.exists(api.BASE) or (autos and time.time() - autos[0]['cree_le'] < 86400):
            return None
        return faire_sauvegarde('auto')
    except Exception as e:  # une sauvegarde ratée ne doit jamais bloquer le jeu
        api.noter_erreur('/sauvegarde-auto', e)
        return None


def verifier_sauvegarde(chemin):
    c = sqlite3.connect(f'file:{chemin}?mode=ro', uri=True)
    try:
        if c.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise Erreur(400, 'Cette sauvegarde est abîmée : restauration refusée.')
        tables = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {'admins', 'joueurs', 'cadeaux'} <= tables:
            raise Erreur(400, 'Ce fichier n\'est pas une base NATX ROYALE.')
        if not c.execute('SELECT COUNT(*) FROM admins').fetchone()[0]:
            raise Erreur(400, 'Cette sauvegarde n\'a aucun compte admin : restauration refusée.')
    finally:
        c.close()


# ================================================================ catalogue (fabriqué depuis le jeu par extraire_catalogue.py)
def cat():
    return api.catalogue()


def reglages_cosmetiques(db):
    return {l['cle']: dict(l) for l in db.execute('SELECT * FROM cosmetiques_reglages')}


# Passe : Passe Royal et tournois : jamais vendus, ni en cargaison, ni en promotion (docs/PLAN-PASSE-ROYAL.md § 8.3)
RARETES_EXCLUSIVES = ('passe', 'tournoi')


def tous_les_cosmetiques(db):
    """Anciens + 250 nouveaux + ajouts de l'admin, avec les réglages de l'admin appliqués."""
    c = cat()
    prix_base = {k: v.get('prix') for k, v in c.get('raretes', {}).items()}
    reg = reglages_cosmetiques(db)
    sortie = []
    deja = set()
    for o in c.get('objets', []):
        if o.get('nouveau250'):
            continue
        deja.add(o['cle'])
        sortie.append({**o, 'nouveau250': False, 'livre': True, 'ressource': 'intégré au jeu', 'serie': None})
    for o in c.get('tous_250', []):
        deja.add(o['cle'])
        sortie.append({**o, 'nouveau250': True, 'gratuit': False,
                       'ressource': f"{o['fichier']} → {o['objet']}" if o.get('livre') else 'modèle pas encore livré'})
    for l in db.execute('SELECT * FROM cosmetiques_ajouts'):
        sortie.append({'cle': l['cle'], 'cat': l['cat'], 'id': l['id'], 'nom': l['nom'], 'desc': l['description'] or '',
                       'rarete': l['rarete'], 'gratuit': False, 'nouveau250': False, 'ajout': True, 'actif_ajout': bool(l['actif']),
                       'livre': True, 'fichier': l['fichier'], 'objet': l['objet'], 'ressource': f"{l['fichier']} → {l['objet']}", 'serie': None})
    for o in sortie:
        r = reg.get(o['cle'], {})
        o['nom_origine'], o['rarete_origine'] = o['nom'], o['rarete']
        o['prix_base'] = prix_base.get(o['rarete'])
        if o['cle'] in NOEL_OBJETS:  # Noël Givré : chaque objet a SON prix (comme dans le jeu) ; pas de prix = exclusif du calendrier
            o['noel'], o['prix_base'] = True, NOEL_OBJETS[o['cle']][1]
            o['exclusif'] = 'calendrier' if o['prix_base'] is None else None
        if o['cle'] in NOUVEL_AN_OBJETS:  # Nouvel An 2027 : prix propre ; pas de prix = offert par un cadeau du serveur, jamais vendu
            o['nouvel_an'], o['prix_base'] = True, NOUVEL_AN_OBJETS[o['cle']][1]
        for k_r, k_o in (('nom', 'nom'), ('description', 'desc'), ('rarete', 'rarete')):
            if r.get(k_r):
                o[k_o] = r[k_r]
        # Passe : objet du Passe Royal (« passe ») ou des tournois (« tournoi ») : le panel affiche « exclusif » au lieu d'un
        # prix, et il n'est jamais en vente (ligne « en_vente » plus bas) ; la rareté d'ORIGINE compte aussi
        if o['rarete_origine'] in RARETES_EXCLUSIVES or o['rarete'] in RARETES_EXCLUSIVES:
            o['exclusif'] = o['rarete_origine'] if o['rarete_origine'] in RARETES_EXCLUSIVES else o['rarete']
        o['prix'] = r['prix'] if r.get('prix') is not None else o['prix_base']
        o['en_vente'] = (r['en_vente'] != 0) if r.get('en_vente') is not None else not o.get('gratuit')
        if o.get('nouvel_an') and o['prix_base'] is None and r.get('en_vente') is None:  # Nouvel An 2027 : les 2 offerts, pas en vente
            o['en_vente'] = False
        if (o.get('ajout') and not o.get('actif_ajout')) or o.get('exclusif'):  # exclusif (calendrier de Noël, Passe Royal, tournois) : jamais vendu
            o['en_vente'] = False
        # collab d'une saison passée : le jeu ne la vend plus jamais ; ses possesseurs la gardent, on peut encore l'offrir
        o['archive'] = bool(o.get('archive'))
        if o['archive']:
            o['en_vente'] = False
        o['collection'] = r['collection'] if r.get('collection') is not None else o.get('serie')
        o['modifie'] = bool(r)
    return sortie


def cles_vendables(db):
    """Objets qui existent VRAIMENT dans le jeu (pour les cadeaux, les cargaisons, les promotions)."""
    return {o['cle'] for o in tous_les_cosmetiques(db)
            if o['livre'] and (not o.get('ajout') or o.get('actif_ajout'))
            and o.get('rarete') not in RARETES_EXCLUSIVES and o.get('rarete_origine') not in RARETES_EXCLUSIVES}  # Passe


def esprits_jeu():
    return cat().get('esprits', {})


# ================================================================ saison en cours (js/saison.js, lue par extraire_catalogue.py)
def saison_courte():
    """Numéro, titre et collab de la saison : l'habillage du panel (aucune donnée de joueur). None si le catalogue ne la connaît pas."""
    s = cat().get('saison') or {}
    if not isinstance(s.get('numero'), int):
        return None
    c = s.get('collab') or {}
    return {'numero': s['numero'], 'nom': s.get('nom') or f"Saison {s['numero']}", 'titre': s.get('titre') or '',
            'collab': {k: c.get(k) for k in ('nom', 'rarete', 'logo', 'couleurs', 'lieu')} if c else None}


def stats_saison(db):
    """Tableau de bord : qui joue déjà à la saison en cours, qui a les objets de sa collab, et ceux des collabs terminées.
    Tiré des profils envoyés par le jeu (indicatif, comme la page Joueurs) : le jeu de la saison ajoute TOUT SEUL l'objet offert
    de sa collab (ex. l'Antenne de Bip) à chaque joueur, donc un profil qui l'a = un joueur passé à cette saison."""
    s = saison_courte()
    if not s:
        return None
    complet = cat().get('saison') or {}
    objets = [o for o in (complet.get('collab') or {}).get('objets', []) if isinstance(o, dict) and o.get('cle')]

    def avec(cles):  # nombre de profils qui ont AU MOINS UN de ces objets (clé exacte, entre guillemets dans la liste JSON)
        if not cles:
            return 0
        return un(db, 'SELECT COUNT(*) FROM profils WHERE ' + ' OR '.join(['instr(possedes, ?) > 0'] * len(cles)), *('"' + c + '"' for c in cles))
    offerts = [o['cle'] for o in objets if o.get('gratuit')]
    s['stats'] = {
        'profils': un(db, 'SELECT COUNT(*) FROM profils'),
        'passes': avec(offerts) if offerts else None,  # sans objet offert, on ne sait pas qui est passé à la saison
        'objet_offert': next((o['nom'] for o in objets if o.get('gratuit')), None),
        'collab_possesseurs': avec([o['cle'] for o in objets if not o.get('gratuit')]),
        'collab_objets': [{'cle': o['cle'], 'nom': o.get('nom', o['cle']), 'gratuit': bool(o.get('gratuit')), 'joueurs': avec([o['cle']])} for o in objets],
        'collabs_finies': [{'nom': f.get('nom'), 'rarete': f.get('rarete'), 'objets': len(f.get('objets', [])), 'possesseurs': avec(f.get('objets', []))}
                           for f in complet.get('collabs_finies', []) if isinstance(f, dict)],
    }
    return s


def reglages_esprits(db):
    defs = esprits_jeu()
    reg = {l['type']: dict(l) for l in db.execute('SELECT * FROM esprits_reglages')}
    return {t: {'actif': bool(reg.get(t, {}).get('actif', 1)), 'poids': reg.get(t, {}).get('poids', 10),
                'description': reg.get(t, {}).get('description')} for t in defs}


def poids_raretes(db, cfg=None):
    if cfg and isinstance(cfg.get('raretes'), dict):
        return cfg['raretes']
    return api.lire_reglage(db, 'esprits_raretes') or dict(POIDS_RARETES_DEFAUT)


def tirer(poids):
    total = sum(max(0, int(v)) for v in poids.values())
    if total <= 0:
        return None
    x = _hasard.uniform(0, total)
    for k, v in poids.items():
        x -= max(0, int(v))
        if x <= 0:
            return k
    return list(poids)[-1]


def evenement_actif(db, type_='cargaison'):
    t = maintenant()
    return db.execute('SELECT * FROM evenements WHERE type=? AND actif=1 AND debut<=? AND fin>? ORDER BY debut DESC LIMIT 1',
                      (type_, t, t)).fetchone()


# ================================================================ côté jeu (public)
def api_jeu(req, db):
    """Annonce, bonus, boutique (rotation, promotions, réglages des objets), esprits et cargaison en cours."""
    e = api.etat_jeu(db)
    t = maintenant()
    reg = reglages_cosmetiques(db)
    e['cosmetiques'] = {k: {kk: v for kk, v in (('nom', r['nom']), ('desc', r['description']), ('rarete', r['rarete']),
                                                 ('prix', r['prix']), ('en_vente', r['en_vente']), ('collection', r['collection'])) if v is not None}
                        for k, r in reg.items()}
    e['ajouts'] = [{'cle': l['cle'], 'cat': l['cat'], 'id': l['id'], 'nom': l['nom'], 'desc': l['description'] or '', 'rarete': l['rarete'],
                    'prix': l['prix'], 'fichier': l['fichier'], 'objet': l['objet']}
                   for l in db.execute('SELECT * FROM cosmetiques_ajouts WHERE actif=1')]
    e['promotions'] = [{'id': l['id'], 'nom': l['nom'], 'reduction': l['reduction'], 'cible_type': l['cible_type'],
                        'cible_valeurs': charger_json(l['cible_valeurs'], []), 'fin': l['fin']}
                       for l in db.execute('SELECT * FROM promotions WHERE actif=1 AND debut<=? AND fin>? ORDER BY reduction DESC', (t, t))]
    e['boutique'] = api.lire_reglage(db, 'boutique') or {}
    e['collections'] = api.lire_reglage(db, 'collections') or {}
    e['esprits'] = {k: {'actif': v['actif'], 'description': v['description']} for k, v in reglages_esprits(db).items()}
    ev = evenement_actif(db) or evenement_programme(db, 'cargaison', t)   # événement de l'admin, sinon celui du programme du jour
    e['cargaison'] = {'nom': ev['nom'], 'fin': ev['fin']} if ev else None
    # programme du jour : les mini-événements automatiques, et l'heure du serveur (l'horloge du joueur peut être fausse)
    e['programme'] = programme_du_jour(db, t)
    e['maintenant'] = t
    # Noël Givré : interrupteur de l'admin + dates de l'event (js/noel.js, reglerNoelServeur) ; un ancien jeu ignore cette clé
    if NOEL_BRANCHE:  # débranché (« c fini noël ») : la clé n'est plus envoyée, comme sur le serveur d'avant
        e['noel'] = infos_noel(db, t)
    # Nouvel An 2027 : interrupteur + dates (js/nouvel_an.js) ; crée les 2 cadeaux « pour tout le monde » le moment venu.
    # Un ancien jeu ignore cette clé.
    nouvel_an_preparer_cadeaux(db, t)
    e['nouvel_an'] = nouvel_an_infos(db, t)
    # Modes : nouveaux modes et nouvelles cartes ouverts à TOUT LE MONDE par l'admin (sinon réservés au staff) ;
    # js/cadeaux.js etatServeurJeu().modes_ouverts ; liste vide par défaut ; un ancien jeu ignore cette clé
    e['modes_ouverts'] = modes_ouverts(db)
    return 200, e


def ref_publique(db, jid):
    """Référence publique du joueur (pour être signalé par les autres sans dévoiler son identité)."""
    l = db.execute('SELECT ref FROM joueurs WHERE id=?', (jid,)).fetchone()
    if l and l['ref']:
        return l['ref']
    ref = secrets.token_hex(6)
    db.execute('UPDATE joueurs SET ref=? WHERE id=?', (ref, jid))
    return ref


def entree_boite(l):
    c = api.contenu_cadeau(l)
    c.update({'recu_le': l['recu_le'], 'ouvert_le': l['ouvert_le'], 'expire_le': l['expire_le']})
    return c


def livrer_en_attente(db, jid):
    """Les cadeaux « pour tout le monde » ou « pour ce joueur » arrivent dans sa boîte (une seule fois chacun)."""
    t = maintenant()
    lignes = db.execute("""SELECT id FROM cadeaux c WHERE c.actif=1 AND c.archive_le IS NULL AND (c.expire_le IS NULL OR c.expire_le > ?)
        AND (c.cible='tous' OR (c.cible='joueur' AND c.joueur_id=?))
        AND NOT EXISTS (SELECT 1 FROM cadeaux_recus r WHERE r.cadeau_id=c.id AND r.joueur_id=?) ORDER BY c.id LIMIT 50""", (t, jid, jid)).fetchall()
    for l in lignes:
        db.execute('INSERT OR IGNORE INTO cadeaux_recus(cadeau_id, joueur_id, recu_le) VALUES (?,?,?)', (l['id'], jid, t))


def exclusifs_recus_en_cadeau(db, joueur_id, cles):
    """Accueil A (correctif du 29 déc. 2026) : les objets exclusifs (Passe Royal, tournois) de la liste « cles » que ce joueur
    a reçus dans un cadeau OUVERT (livraison du passe ou d'un tournoi, cadeau du staff, code cadeau). Le jeu retire de son
    casier les objets exclusifs que le serveur ne confirme pas : un cadeau du staff doit donc compter aussi."""
    cles = set(cles or ())
    objets = []
    try:
        lignes = db.execute("""SELECT c.objets FROM cadeaux_recus r JOIN cadeaux c ON c.id = r.cadeau_id
            WHERE r.joueur_id=? AND r.ouvert_le IS NOT NULL""", (joueur_id,)).fetchall()
    except sqlite3.Error:
        return objets
    for l in lignes:
        try:
            liste = json.loads(l['objets'] or '[]')
        except (TypeError, ValueError):
            continue
        for o in liste if isinstance(liste, list) else []:
            if isinstance(o, str) and o in cles and o not in objets:
                objets.append(o)
    return objets


def api_boite(req, db):
    """Boîte de réception : cadeaux pas encore ouverts + historique. Le jeu la consulte toutes les 30 s."""
    jid = api.joueur_obligatoire(req, req.json())
    if not limite(db, 'boite:' + jid, 400, 3600):
        raise Erreur(429, 'Trop de demandes, réessaie plus tard.')
    api.joueur_vu(db, jid)
    t = maintenant()
    prive = api.sanction_active(db, jid, ('cadeaux', 'suspension'))
    if not prive:
        livrer_en_attente(db, jid)
    non_ouverts = [] if prive else [entree_boite(l) for l in db.execute("""SELECT c.*, r.recu_le, r.ouvert_le FROM cadeaux_recus r
        JOIN cadeaux c ON c.id = r.cadeau_id WHERE r.joueur_id=? AND r.ouvert_le IS NULL AND r.annule_le IS NULL AND c.actif=1
        AND (c.expire_le IS NULL OR c.expire_le > ?) ORDER BY r.recu_le, c.id LIMIT 50""", (jid, t))]
    historique = [entree_boite(l) for l in db.execute("""SELECT c.*, r.recu_le, r.ouvert_le FROM cadeaux_recus r
        JOIN cadeaux c ON c.id = r.cadeau_id WHERE r.joueur_id=? AND r.ouvert_le IS NOT NULL ORDER BY r.ouvert_le DESC LIMIT 30""", (jid,))]
    avert = [{'id': l['id'], 'motif': l['motif'], 'debut': l['debut']} for l in db.execute(
        """SELECT * FROM sanctions WHERE joueur_id=? AND type='avertissement' AND vu_le IS NULL AND leve_le IS NULL AND debut > ?
        ORDER BY debut""", (jid, t - 30 * 86400))]
    susp = api.sanction_active(db, jid, ('suspension',))
    return 200, {'non_ouverts': non_ouverts, 'historique': historique, 'ref': ref_publique(db, jid), 'avertissements': avert,
                 'suspension': {'motif': susp['motif'], 'fin': susp['fin']} if susp else None,
                 'prive_cadeaux': bool(prive), 'maintenant': t, 'staff': infos_staff(db, jid), 'liaison': demande_liaison(db, jid)}


def archiver_si_fini(db, cid):
    """Un cadeau que tous ses destinataires ont ouvert sort TOUT SEUL de la liste du panel (demande du 21 nov. 2026).

    Il n'est pas effacé de la base : le jeu doit pouvoir redonner le contenu si la réponse s'est perdue (coupure réseau),
    la fiche du joueur garde son historique, et le journal d'audit garde l'envoi.
    - pour UN joueur : dès qu'il l'a ouvert ;
    - avec un code : quand le nombre maximum d'utilisations est atteint et que tout le monde l'a ouvert ;
    - pour tout le monde : seulement une fois arrêté ou expiré (de nouveaux joueurs peuvent encore le recevoir avant).
    """
    c = db.execute('SELECT * FROM cadeaux WHERE id=?', (cid,)).fetchone()
    if not c or c['archive_le']:
        return False
    en_attente = un(db, 'SELECT COUNT(*) FROM cadeaux_recus WHERE cadeau_id=? AND ouvert_le IS NULL AND annule_le IS NULL', cid)
    ouverts = un(db, 'SELECT COUNT(*) FROM cadeaux_recus WHERE cadeau_id=? AND ouvert_le IS NOT NULL', cid)
    if en_attente or not ouverts:
        return False
    t = maintenant()
    if c['cible'] == 'joueur':
        fini = True
    elif c['cible'] == 'code':
        fini = bool(c['max_utilisations']) and un(db, 'SELECT COUNT(*) FROM cadeaux_recus WHERE cadeau_id=?', cid) >= c['max_utilisations']
    else:
        fini = not c['actif'] or bool(c['expire_le'] and c['expire_le'] <= t)
    if fini:
        db.execute('UPDATE cadeaux SET archive_le=? WHERE id=?', (t, cid))
    return fini


def api_boite_ouvrir(req, db):
    """Ouvrir un cadeau : le serveur note l'ouverture UNE fois ; redemander renvoie le même contenu avec deja=true."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    cid = entier(d.get('id'), 1, 2 ** 31, 0)
    if not limite(db, 'ouvrir:' + jid, 200, 3600):
        raise Erreur(429, 'Trop de demandes, réessaie plus tard.')
    l = db.execute('SELECT c.*, r.recu_le, r.ouvert_le, r.annule_le FROM cadeaux_recus r JOIN cadeaux c ON c.id=r.cadeau_id WHERE r.cadeau_id=? AND r.joueur_id=?',
                   (cid, jid)).fetchone()
    if not l or l['annule_le']:
        raise Erreur(404, 'Cadeau introuvable.')
    if l['ouvert_le']:
        return 200, {'cadeau': entree_boite(l), 'deja': True}
    if api.sanction_active(db, jid, ('cadeaux', 'suspension')):
        raise Erreur(403, 'Ton compte ne peut pas recevoir de cadeaux pour le moment.')
    if not l['actif'] or (l['expire_le'] and l['expire_le'] <= maintenant()):
        raise Erreur(410, 'Ce cadeau a expiré.')
    t = maintenant()
    deja = not db.execute('UPDATE cadeaux_recus SET ouvert_le=? WHERE cadeau_id=? AND joueur_id=? AND ouvert_le IS NULL', (t, cid, jid)).rowcount
    archiver_si_fini(db, cid)
    l = db.execute('SELECT c.*, r.recu_le, r.ouvert_le FROM cadeaux_recus r JOIN cadeaux c ON c.id=r.cadeau_id WHERE r.cadeau_id=? AND r.joueur_id=?', (cid, jid)).fetchone()
    return 200, {'cadeau': entree_boite(l), 'deja': deja}


def api_avertissement_lu(req, db):
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    db.execute("UPDATE sanctions SET vu_le=? WHERE id=? AND joueur_id=? AND type='avertissement' AND vu_le IS NULL",
               (maintenant(), entier(d.get('id'), 1, 2 ** 31, 0), jid))
    return 200, {'ok': True}


RE_CLE = re.compile(r'[a-z]{2,12}:[a-z0-9_]{1,48}')


def api_profil(req, db):
    """Ce que le jeu déclare (le profil reste dans le navigateur) : pour la page « joueurs » de l'admin."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    if not limite(db, 'profil:' + jid, 40, 3600):
        raise Erreur(429, 'Trop de demandes.')
    p = d.get('profil') if isinstance(d.get('profil'), dict) else {}
    possedes = [c for c in (p.get('possedes') or [])[:800] if isinstance(c, str) and RE_CLE.fullmatch(c)]
    equipe = {k: v for k, v in (p.get('equipe') or {}).items() if isinstance(k, str) and isinstance(v, str) and len(k) < 13 and len(v) < 49} \
        if isinstance(p.get('equipe'), dict) else {}
    esprits = []
    for e in (p.get('esprits') or [])[:60]:
        if isinstance(e, dict) and isinstance(e.get('type'), str) and e.get('rarete') in RARETES_ESPRIT:
            esprits.append({'type': e['type'][:20], 'rarete': e['rarete'], 'n': entier(e.get('n'), 1, 999, 1)})
    stats = {k: entier(v, 0, 10 ** 7) for k, v in (p.get('stats') or {}).items() if isinstance(k, str) and len(k) < 20} \
        if isinstance(p.get('stats'), dict) else {}
    pseudo = nettoyer(p.get('pseudo'), 20)
    if pseudo:
        t = maintenant()
        db.execute("""INSERT INTO pseudos_joueurs(joueur_id, pseudo, premier, dernier) VALUES (?,?,?,?)
            ON CONFLICT(joueur_id, pseudo) DO UPDATE SET dernier=excluded.dernier""", (jid, pseudo, t, t))
    db.execute("""INSERT OR REPLACE INTO profils(joueur_id, pseudo, niveau, xp, pieces, possedes, equipe, esprits, stats, version, maj_le)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)""", (jid, nettoyer(p.get('pseudo'), 20), entier(p.get('niveau'), 0, 9999), entier(p.get('xp'), 0, 10 ** 9),
                                           entier(p.get('pieces'), 0, 10 ** 8), json.dumps(possedes), json.dumps(equipe), json.dumps(esprits),
                                           json.dumps(stats), nettoyer(p.get('version'), 20), maintenant()))
    api.joueur_vu(db, jid)
    return 200, {'ok': True}


def api_signalement(req, db):
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    api.pas_bloque(db, jid)
    motif = d.get('motif')
    if motif not in MOTIFS_SIGNALEMENT:
        raise Erreur(400, 'Choisis un motif.')
    if not limite(db, 'signal:' + jid, 10, 86400):
        raise Erreur(429, 'Tu as déjà fait beaucoup de signalements aujourd\'hui.')
    ref = str(d.get('ref') or '')
    cible = None
    if re.fullmatch(r'[0-9a-f]{12}', ref):
        l = db.execute('SELECT id FROM joueurs WHERE ref=?', (ref,)).fetchone()
        cible = l['id'] if l else None
    if cible == jid:
        raise Erreur(400, 'Tu ne peux pas te signaler toi-même.')
    pid = str(d.get('partie_id') or '')
    db.execute('INSERT INTO signalements(cree_le, auteur_id, cible_id, cible_pseudo, partie_id, motif, texte) VALUES (?,?,?,?,?,?,?)',
               (maintenant(), jid, cible, nettoyer(d.get('pseudo'), 20), pid if RE_ID_PARTIE.fullmatch(pid) else None, motif, nettoyer(d.get('texte'), 300)))
    return 201, {'ok': True}


# ---------- Compte : sauvegarde en ligne du profil + code de sauvegarde pour le retrouver ailleurs ----------
# Le profil reste aussi dans le navigateur ; le serveur garde la version la plus récente (numéro « rev »).
# Le code de sauvegarde n'est gardé qu'en empreinte (sha256) : impossible de le relire, seulement de le vérifier.
ALPHABET_SAUVEGARDE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
TAILLE_MAX_SAUVEGARDE = 120000


def empreinte_code(code):
    return api.hmac.new(api.secret(), ('sauvegarde:' + code).encode(), 'sha256').hexdigest()


def normaliser_code_sauvegarde(code):
    return re.sub(r'[^A-Z0-9]', '', str(code or '').upper())[:32]


def formater_code_sauvegarde(code):
    return '-'.join(code[i:i + 4] for i in range(0, len(code), 4))


def nouveau_code_sauvegarde(db, jid):
    code = ''.join(secrets.choice(ALPHABET_SAUVEGARDE) for _ in range(16))
    db.execute("""INSERT INTO comptes(joueur_id, code_hash, code_cree_le) VALUES (?,?,?)
        ON CONFLICT(joueur_id) DO UPDATE SET code_hash=excluded.code_hash, code_cree_le=excluded.code_cree_le""",
               (jid, empreinte_code(code), maintenant()))
    return formater_code_sauvegarde(code)


def api_compte_charger(req, db):
    """La sauvegarde en ligne de ce joueur (pour savoir si un autre appareil a joué plus récemment)."""
    jid = api.joueur_obligatoire(req, req.json())
    if not limite(db, 'compte:' + jid, 200, 3600):
        raise Erreur(429, 'Trop de demandes.')
    l = db.execute('SELECT * FROM comptes WHERE joueur_id=?', (jid,)).fetchone()
    return 200, {'rev': l['rev'] if l else 0, 'maj_le': l['maj_le'] if l else None, 'a_un_code': bool(l and l['code_hash']),
                 'profil': charger_json(l['sauvegarde'], None) if l and l['sauvegarde'] else None}


def api_compte_sauvegarder(req, db):
    """Le jeu envoie tout son profil ; refusé (409) si le serveur a déjà une version plus récente (autre appareil)."""
    d = req.json(maxi=TAILLE_MAX_SAUVEGARDE + 4000)
    jid = api.joueur_obligatoire(req, d)
    if not limite(db, 'sauver:' + jid, 120, 3600):
        raise Erreur(429, 'Trop de sauvegardes, réessaie plus tard.')
    p = d.get('profil')
    rev = entier(d.get('rev'), 0, 10 ** 9, -1)
    if not isinstance(p, dict) or rev < 1:
        raise Erreur(400, 'Sauvegarde illisible.')
    texte = json.dumps(p, ensure_ascii=False, separators=(',', ':'))
    if len(texte) > TAILLE_MAX_SAUVEGARDE:
        raise Erreur(413, 'Profil trop gros.')
    l = db.execute('SELECT rev FROM comptes WHERE joueur_id=?', (jid,)).fetchone()
    if l and l['rev'] >= rev:
        return 409, {'erreur': 'Une version plus récente de ton compte existe déjà.', 'rev': l['rev']}
    db.execute("""INSERT INTO comptes(joueur_id, sauvegarde, rev, maj_le, taille) VALUES (?,?,?,?,?)
        ON CONFLICT(joueur_id) DO UPDATE SET sauvegarde=excluded.sauvegarde, rev=excluded.rev, maj_le=excluded.maj_le, taille=excluded.taille""",
               (jid, texte, rev, maintenant(), len(texte)))
    api.joueur_vu(db, jid)
    return 200, {'ok': True, 'rev': rev}


def api_compte_code(req, db):
    """Nouveau code de sauvegarde (l'ancien ne marche plus). Montré au joueur, jamais gardé en clair."""
    jid = api.joueur_obligatoire(req, req.json())
    if not limite(db, 'codesauv:' + jid, 10, 3600):
        raise Erreur(429, 'Trop de nouveaux codes, réessaie plus tard.')
    if api.sanction_active(db, jid, ('suspension',)):
        raise Erreur(403, 'Ton compte est suspendu.')
    return 200, {'code': nouveau_code_sauvegarde(db, jid)}


def api_compte_recuperer(req, db):
    """Sur un autre navigateur / téléphone : le code de sauvegarde redonne l'identité ET la sauvegarde du profil."""
    d = req.json()
    if not limite(db, 'recup:ip:' + req.ip_hash, 10, 3600):
        raise Erreur(429, 'Trop d\'essais. Attends une heure.')
    code = normaliser_code_sauvegarde(d.get('code'))
    if len(code) != 16:
        raise Erreur(400, 'Le code de sauvegarde a 16 lettres et chiffres (ex. ABCD-EFGH-JKLM-NPQR).')
    l = db.execute('SELECT * FROM comptes WHERE code_hash=?', (empreinte_code(code),)).fetchone()
    if not l:
        raise Erreur(404, 'Code de sauvegarde inconnu. Vérifie les lettres, ou demande un nouveau code à un admin.')
    jid = l['joueur_id']
    api.joueur_vu(db, jid)
    return 200, {'id': jid, 'jeton': jid + '.' + api.signer_joueur(jid), 'code_joueur': code_court(jid), 'rev': l['rev'],
                 'profil': charger_json(l['sauvegarde'], None) if l['sauvegarde'] else None}


# ---------- cargaisons : le serveur tire la récompense, la signe, et la donne à UN seul joueur ----------
def signer_cargaison(cid):
    return api.hmac.new(api.secret(), ('cargaison:' + cid).encode(), 'sha256').hexdigest()[:32]


def config_cargaison(ev):
    cfg = dict(CONFIG_CARGAISON)
    cfg.update(charger_json(ev['config'], {}) if ev else {})
    return cfg


def api_cargaison(req, db):
    """Demandée par l'HÔTE au début d'une partie. Réponse : la cargaison prévue (ou rien s'il n'y a pas d'événement)."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    pid = str(d.get('partie_id') or '')
    if not RE_ID_PARTIE.fullmatch(pid):
        raise Erreur(400, 'Identifiant de partie invalide.')
    if not limite(db, 'cargo:' + jid, 30, 3600):
        raise Erreur(429, 'Trop de demandes.')
    if api.sanction_active(db, jid, ('suspension',)):
        return 200, {'cargaison': None}
    ev = evenement_actif(db)
    if not ev and evenement_programme(db, 'cargaison'):
        ev = {'id': None, 'nom': TYPES_PROGRAMME['cargaison']['nom'], 'config': '{}'}   # créneau « cargaison » du programme du jour : réglages par défaut
    if not ev:
        return 200, {'cargaison': None}
    cfg = config_cargaison(ev)
    if entier(d.get('nb_joueurs'), 0, 200) < cfg['joueurs_min']:
        return 200, {'cargaison': None}
    if un(db, 'SELECT COUNT(*) FROM cargaisons WHERE partie_id=?', pid) >= cfg['max_par_partie']:
        return 200, {'cargaison': None}
    esprits = {k: v['poids'] for k, v in reglages_esprits(db).items() if v['actif']}
    type_ = tirer(esprits)
    if not type_:
        return 200, {'cargaison': None}
    rarete = tirer({k: v for k, v in poids_raretes(db, cfg).items() if k in RARETES_ESPRIT}) or 'commun'
    pieces = _hasard.randint(cfg['pieces_min'], max(cfg['pieces_min'], cfg['pieces_max'])) // 10 * 10
    objet = None
    vendables = cles_vendables(db)
    possibles = [o for o in cfg['objets'] if o in vendables]
    if possibles and _hasard.randint(1, 100) <= cfg['proba_objet']:
        objet = _hasard.choice(possibles)
    delai = _hasard.randint(cfg['delai_min'], max(cfg['delai_min'], cfg['delai_max']))
    cid = secrets.token_hex(8)
    t = maintenant()
    recompense = {'esprit': type_, 'rarete': rarete, 'pieces': pieces, 'objet': objet}
    db.execute("""INSERT INTO cargaisons(id, evenement_id, partie_id, hote_id, cree_le, ouvrable_le, expire_le, recompense)
        VALUES (?,?,?,?,?,?,?,?)""", (cid, ev['id'], pid, jid, t, t + max(0, delai - 15), t + delai + 1800, json.dumps(recompense)))
    return 201, {'cargaison': {'id': cid, 'sig': signer_cargaison(cid), 'nom': ev['nom'], 'delai': delai, **recompense}}


def api_cargaison_reclamer(req, db):
    """Le joueur qui a ouvert la caisse. Une seule réclamation gagne ; la récompense arrive dans sa boîte."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    cid, sig = str(d.get('id') or ''), str(d.get('sig') or '')
    if not re.fullmatch(r'[0-9a-f]{16}', cid) or not api.hmac.compare_digest(sig, signer_cargaison(cid)):
        raise Erreur(403, 'Cargaison invalide.')
    if not limite(db, 'reclame:' + jid, 20, 3600):
        raise Erreur(429, 'Trop de demandes.')
    if api.sanction_active(db, jid, ('cadeaux', 'suspension')):
        raise Erreur(403, 'Ton compte ne peut pas recevoir de récompense pour le moment.')
    db.execute('BEGIN IMMEDIATE')
    try:
        c = db.execute('SELECT * FROM cargaisons WHERE id=?', (cid,)).fetchone()
        t = maintenant()
        if not c:
            raise Erreur(404, 'Cargaison inconnue.')
        if c['reclame_par']:
            if c['reclame_par'] != jid:
                raise Erreur(409, 'Quelqu\'un a déjà ouvert cette cargaison.')
            l = db.execute('SELECT c.*, r.recu_le, r.ouvert_le FROM cadeaux c JOIN cadeaux_recus r ON r.cadeau_id=c.id AND r.joueur_id=? WHERE c.id=?',
                           (jid, c['cadeau_id'])).fetchone()
            db.execute('COMMIT')
            return 200, {'cadeau': entree_boite(l), 'deja': True}
        if t < c['ouvrable_le']:
            raise Erreur(409, 'La cargaison n\'a pas encore atterri.')
        if t > c['expire_le']:
            raise Erreur(410, 'Cette cargaison a expiré.')
        rec = charger_json(c['recompense'], {})
        ev = db.execute('SELECT nom FROM evenements WHERE id=?', (c['evenement_id'],)).fetchone()
        nom_ev = ev['nom'] if ev else 'Cargaison céleste'
        nom_esprit = esprits_jeu().get(rec.get('esprit'), {}).get('nom', rec.get('esprit'))
        cur = db.execute("""INSERT INTO cadeaux(titre, message, pieces, objets, cible, joueur_id, actif, cree_le, expediteur, origine, esprit)
            VALUES (?,?,?,?, 'joueur', ?, 1, ?, ?, 'cargaison', ?)""",
                         (f'Cargaison : {nom_ev}'[:60], f'Tu as ouvert la cargaison ! {nom_esprit} ({RARETES_ESPRIT.get(rec.get("rarete"), "")}) rejoint ta collection.'[:200],
                          entier(rec.get('pieces'), 0, 100000), json.dumps([rec['objet']] if rec.get('objet') else []), jid, t, nom_ev[:40],
                          json.dumps({'type': rec.get('esprit'), 'rarete': rec.get('rarete')})))
        db.execute('INSERT INTO cadeaux_recus(cadeau_id, joueur_id, recu_le) VALUES (?,?,?)', (cur.lastrowid, jid, t))
        db.execute('UPDATE cargaisons SET reclame_par=?, reclame_le=?, cadeau_id=? WHERE id=?', (jid, t, cur.lastrowid, cid))
        db.execute('INSERT INTO esprits_obtenus(joueur_id, type, rarete, source, cree_le) VALUES (?,?,?,?,?)',
                   (jid, rec.get('esprit') or '?', rec.get('rarete') or 'commun', 'cargaison', t))
        l = db.execute('SELECT c.*, r.recu_le, r.ouvert_le FROM cadeaux c JOIN cadeaux_recus r ON r.cadeau_id=c.id AND r.joueur_id=? WHERE c.id=?',
                       (jid, cur.lastrowid)).fetchone()
        db.execute('COMMIT')
    except BaseException:
        db.execute('ROLLBACK')
        raise
    api.joueur_vu(db, jid)
    return 201, {'cadeau': entree_boite(l), 'deja': False}


# ================================================================ export d'un esprit sur un autel
# Comme l'extraction de Fortnite : un esprit capturé en partie ne rejoint la collection que si le joueur va l'exporter
# sur un AUTRE autel (ou gagne la partie avec). Le jeu annonce l'export ; le serveur tire la rareté, la note dans
# esprits_obtenus (source « export:<partie> ») et limite les abus : 3 par partie, 10 par jour.
POIDS_EXPORT = {'commun': 70, 'rare': 22, 'epique': 7, 'legendaire': 1}
EXPORTS_PAR_PARTIE, EXPORTS_PAR_JOUR = 3, 10


def api_esprit_exporter(req, db):
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    pid = str(d.get('partie_id') or '')
    if not RE_ID_PARTIE.fullmatch(pid):
        raise Erreur(400, 'Identifiant de partie invalide.')
    type_ = str(d.get('type') or '')
    esprits = reglages_esprits(db)
    if type_ not in esprits or not esprits[type_]['actif']:
        raise Erreur(400, 'Esprit inconnu.')
    if not limite(db, 'export:' + jid, 30, 3600):
        raise Erreur(429, 'Trop de demandes.')
    if api.sanction_active(db, jid, ('cadeaux', 'suspension')):
        raise Erreur(403, 'Ton compte ne peut pas recevoir de récompense pour le moment.')
    db.execute('BEGIN IMMEDIATE')
    try:
        t = maintenant()
        if un(db, 'SELECT COUNT(*) FROM esprits_obtenus WHERE joueur_id=? AND source=?', jid, 'export:' + pid) >= EXPORTS_PAR_PARTIE:
            raise Erreur(409, f'Tu as déjà exporté {EXPORTS_PAR_PARTIE} esprits pendant cette partie.')
        if un(db, "SELECT COUNT(*) FROM esprits_obtenus WHERE joueur_id=? AND source LIKE 'export:%' AND cree_le>?", jid, t - 86400) >= EXPORTS_PAR_JOUR:
            raise Erreur(429, f"Tu as déjà exporté {EXPORTS_PAR_JOUR} esprits aujourd'hui : reviens demain.")
        rarete = tirer(POIDS_EXPORT) or 'commun'
        nom = esprits_jeu().get(type_, {}).get('nom', type_)
        cur = db.execute("""INSERT INTO cadeaux(titre, message, pieces, objets, cible, joueur_id, actif, cree_le, expediteur, origine, esprit)
            VALUES (?,?,0,'[]', 'joueur', ?, 1, ?, ?, 'export', ?)""",
                         (f'Esprit exporté : {nom}'[:60], f'Tu as exporté {nom} sur un autel : il rejoint ta collection ({RARETES_ESPRIT.get(rarete, rarete)}).'[:200],
                          jid, t, 'Autel des esprits', json.dumps({'type': type_, 'rarete': rarete})))
        db.execute('INSERT INTO cadeaux_recus(cadeau_id, joueur_id, recu_le) VALUES (?,?,?)', (cur.lastrowid, jid, t))
        db.execute('INSERT INTO esprits_obtenus(joueur_id, type, rarete, source, cree_le) VALUES (?,?,?,?,?)', (jid, type_, rarete, 'export:' + pid, t))
        l = db.execute('SELECT c.*, r.recu_le, r.ouvert_le FROM cadeaux c JOIN cadeaux_recus r ON r.cadeau_id=c.id AND r.joueur_id=? WHERE c.id=?',
                       (jid, cur.lastrowid)).fetchone()
        db.execute('COMMIT')
    except BaseException:
        db.execute('ROLLBACK')
        raise
    api.joueur_vu(db, jid)
    return 201, {'cadeau': entree_boite(l)}


# ================================================================ éclats d'esprit (monnaie qui ne sert qu'à améliorer les esprits)
# Le solde de chaque joueur est gardé ICI, d'une partie à l'autre. Le jeu (l'hôte de la partie) compte ce que le joueur
# ramasse ; le joueur l'annonce au serveur (total de la partie, renvoyé autant de fois qu'il veut : seul ce qui manque est
# ajouté), avec un plafond par partie et par jour. Le joueur améliore ses esprits DEPUIS L'ACCUEIL (page Esprits) : il paie
# ici, le serveur calcule le prix selon la rareté de cet esprit dans sa collection, et garde le niveau (table esprits_niveaux).
# En partie, l'esprit capturé a le niveau de son joueur : l'hôte le demande ici (api_esprits_niveaux).
ORDRE_RARETES = ['commun', 'rare', 'epique', 'legendaire']
PRIX_ECLATS = {'commun': (50, 120), 'rare': (80, 200), 'epique': (120, 300), 'legendaire': (200, 500)}  # (★★, ★★★)
ECLATS_PAR_PARTIE, ECLATS_PAR_JOUR = 150, 600
RE_DEMANDE = re.compile(r'[0-9a-f]{12,32}')


def solde_eclats(db, jid):
    l = db.execute('SELECT solde FROM eclats WHERE joueur_id=?', (jid,)).fetchone()
    return l['solde'] if l else 0


def gagnes_aujourdhui(db, jid, t):
    return un(db, 'SELECT COALESCE(SUM(gagnes), 0) FROM eclats_parties WHERE joueur_id=? AND cree_le>?', jid, t - 86400)


def fois(n, mult):
    """n × multiplicateur, arrondi au plus proche (0,5 vers le haut) : 3 éclats × 1,5 = 5."""
    return int(n * mult + 0.5)


def plafonds_eclats(mult):
    """Limites par partie et par jour : montées du même facteur pendant un bonus « éclats d'esprit » de l'admin."""
    return fois(ECLATS_PAR_PARTIE, mult), fois(ECLATS_PAR_JOUR, mult)


DUREE_GARDE_BONUS_ECLATS = 3600  # secondes : une partie garde son bonus d'éclats au plus 1 h après son début


def fermer_bonus_eclats(db):
    """L'admin vient d'arrêter (ou de remplacer) le bonus d'éclats : il s'arrête TOUT DE SUITE, aussi dans les parties en cours.
    Chaque partie qui avait un bonus repart de ce qu'elle a déjà reçu, sans multiplicateur gardé : les éclats déjà comptés
    restent, les suivants sont comptés au multiplicateur du moment (× 1 si plus de bonus)."""
    db.execute("""UPDATE eclats_parties SET seg_gagnes=gagnes, bonus=NULL,
        jeu_total=COALESCE(jeu_total, CAST(gagnes / COALESCE(bonus, 1) AS INTEGER)),
        seg_total=COALESCE(jeu_total, CAST(gagnes / COALESCE(bonus, 1) AS INTEGER)) WHERE bonus IS NOT NULL""")


# Esprit de départ : avant une partie, le joueur choisit un esprit de sa collection et part avec. S'il meurt avec, il le perd :
# son jeu le dit ici (esprits_perdus), et il faut payer des éclats pour le récupérer (prix selon la rareté).
PRIX_RECUPERATION = {'commun': 25, 'rare': 40, 'epique': 60, 'legendaire': 100}


def esprits_perdus(db, jid):
    return [l['type'] for l in db.execute('SELECT type FROM esprits_perdus WHERE joueur_id=? ORDER BY perdu_le', (jid,))]


def rarete_connue(db, jid, type_, declaree):
    """La rareté la plus haute entre celle que le jeu annonce et celle que le serveur connaît (exports, cargaisons)."""
    connues = [r['rarete'] for r in db.execute('SELECT DISTINCT rarete FROM esprits_obtenus WHERE joueur_id=? AND type=?', (jid, type_))]
    return max([declaree if declaree in ORDRE_RARETES else 'commun'] + [r for r in connues if r in ORDRE_RARETES], key=ORDRE_RARETES.index)


def api_esprit_perdre(req, db):
    """Le jeu d'un joueur annonce qu'il est mort avec son esprit de départ : l'esprit est perdu (à récupérer contre des éclats)."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    pid = str(d.get('partie_id') or '')
    if not RE_ID_PARTIE.fullmatch(pid):
        raise Erreur(400, 'Identifiant de partie invalide.')
    type_ = str(d.get('type') or '')
    if type_ not in reglages_esprits(db):
        raise Erreur(400, 'Esprit inconnu.')
    if not limite(db, 'perdre:' + jid, 60, 3600):
        raise Erreur(429, 'Trop de demandes.')
    db.execute('INSERT OR IGNORE INTO esprits_perdus(joueur_id, type, partie_id, perdu_le) VALUES (?,?,?,?)', (jid, type_, pid, maintenant()))
    api.joueur_vu(db, jid)
    return 200, {'perdus': esprits_perdus(db, jid)}


# Règles obligatoires : le jeu ne laisse pas jouer sans les avoir lues jusqu'en bas et acceptées (js/jeu.js, exigerRegles).
# Le serveur garde la version et la date de l'acceptation (une ligne par version) : c'est ce que montre l'espace admin.
def regles_acceptees(db, jid):
    """Dernière version des règles acceptée par ce joueur (0 = jamais), quand, et si c'est la version actuelle."""
    l = db.execute('SELECT version, accepte_le FROM regles_acceptees WHERE joueur_id=? ORDER BY version DESC LIMIT 1', (jid,)).fetchone()
    return {'version': l['version'] if l else 0, 'accepte_le': l['accepte_le'] if l else None,
            'actuelle': api.VERSION_REGLES, 'a_jour': bool(l and l['version'] >= api.VERSION_REGLES)}


def api_regles_accepter(req, db):
    """Le joueur a lu les règles et les accepte : le serveur note la version et la date (la 1re fois seulement)."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    version = entier(d.get('version'), 0, 10 ** 6, 0)
    if version != api.VERSION_REGLES:  # jamais le mot qui fait oublier l'identité du joueur (js/retours.js, avecJeton)
        raise Erreur(409, 'Les règles ont changé : recharge la page et relis la nouvelle version.')
    if not limite(db, 'regles:' + jid, 30, 3600):
        raise Erreur(429, 'Trop de demandes.')
    db.execute('INSERT OR IGNORE INTO regles_acceptees(joueur_id, version, accepte_le, ip_hash) VALUES (?,?,?,?)',
               (jid, version, maintenant(), req.ip_hash))
    api.joueur_vu(db, jid)
    return 200, regles_acceptees(db, jid)


def api_esprit_recuperer(req, db):
    """Récupérer un esprit perdu en payant des éclats (le serveur calcule le prix selon sa rareté)."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    demande = str(d.get('demande') or '')
    if not RE_DEMANDE.fullmatch(demande):
        raise Erreur(400, 'Demande invalide.')
    type_ = str(d.get('type') or '')
    if type_ not in reglages_esprits(db):
        raise Erreur(400, 'Esprit inconnu.')
    if not limite(db, 'recuperer:' + jid, 120, 3600):
        raise Erreur(429, 'Trop de demandes.')
    db.execute('BEGIN IMMEDIATE')
    try:
        t = maintenant()
        l = db.execute('SELECT prix FROM eclats_depenses WHERE joueur_id=? AND demande=?', (jid, demande)).fetchone()
        perdu = db.execute('SELECT 1 FROM esprits_perdus WHERE joueur_id=? AND type=?', (jid, type_)).fetchone()
        if l or not perdu:  # déjà payée, ou pas perdu : rien à payer
            db.execute('COMMIT')
            return 200, {'ok': True, 'deja': True, 'prix': l['prix'] if l else 0, 'solde': solde_eclats(db, jid), 'perdus': esprits_perdus(db, jid)}
        rarete = rarete_connue(db, jid, type_, d.get('rarete'))
        prix = PRIX_RECUPERATION[rarete]
        solde = solde_eclats(db, jid)
        if solde < prix:
            db.execute('COMMIT')
            return 200, {'ok': False, 'prix': prix, 'rarete': rarete, 'solde': solde, 'perdus': esprits_perdus(db, jid)}
        db.execute('INSERT INTO eclats_depenses(joueur_id, demande, partie_id, type, niveau, rarete, prix, cree_le) VALUES (?,?,?,?,0,?,?,?)',
                   (jid, demande, 'recuperation', type_, rarete, prix, t))
        db.execute('UPDATE eclats SET solde=solde-?, depenses=depenses+?, maj_le=? WHERE joueur_id=?', (prix, prix, t, jid))
        db.execute('DELETE FROM esprits_perdus WHERE joueur_id=? AND type=?', (jid, type_))
        db.execute('COMMIT')
    except BaseException:
        db.execute('ROLLBACK')
        raise
    api.joueur_vu(db, jid)
    return 200, {'ok': True, 'prix': prix, 'rarete': rarete, 'solde': solde - prix, 'perdus': esprits_perdus(db, jid)}


def niveaux_esprits(db, jid):
    return {l['type']: l['niveau'] for l in db.execute('SELECT type, niveau FROM esprits_niveaux WHERE joueur_id=? AND niveau>1', (jid,))}


def infos_eclats(db, jid, t):
    mult = api.multiplicateur_bonus(db, 'eclats', t)
    par_partie, par_jour = plafonds_eclats(mult)
    return {'solde': solde_eclats(db, jid), 'prix': {r: list(p) for r, p in PRIX_ECLATS.items()}, 'par_partie': par_partie,
            'par_jour': par_jour, 'aujourdhui': gagnes_aujourdhui(db, jid, t), 'niveaux': niveaux_esprits(db, jid),
            'perdus': esprits_perdus(db, jid), 'prix_recuperation': PRIX_RECUPERATION, 'bonus': mult}


def api_esprits_niveaux(req, db):
    """L'hôte d'une partie demande le niveau des esprits de ses joueurs (par leur référence publique)."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    if not limite(db, 'niveaux:' + jid, 300, 3600):
        raise Erreur(429, 'Trop de demandes.')
    refs = [r for r in (d.get('refs') if isinstance(d.get('refs'), list) else [])[:64] if isinstance(r, str) and re.fullmatch(r'[0-9a-f]{6,24}', r)]
    sortie, perdus = {}, {}
    for ref in refs:
        l = db.execute('SELECT id FROM joueurs WHERE ref=?', (ref,)).fetchone()
        if l:
            sortie[ref] = niveaux_esprits(db, l['id'])
            perdus[ref] = esprits_perdus(db, l['id'])
    return 200, {'niveaux': sortie, 'perdus': perdus}


def api_eclats(req, db):
    jid = api.joueur_obligatoire(req, req.json())
    if not limite(db, 'eclats:' + jid, 300, 3600):
        raise Erreur(429, 'Trop de demandes.')
    return 200, infos_eclats(db, jid, maintenant())


def api_eclats_gagner(req, db):
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    pid = str(d.get('partie_id') or '')
    if not RE_ID_PARTIE.fullmatch(pid):
        raise Erreur(400, 'Identifiant de partie invalide.')
    total = entier(d.get('total'), 0, 100000)
    if not limite(db, 'eclatsg:' + jid, 240, 3600):
        raise Erreur(429, 'Trop de demandes.')
    if api.sanction_active(db, jid, ('cadeaux', 'suspension')):
        raise Erreur(403, 'Ton compte ne peut pas recevoir de récompense pour le moment.')
    db.execute('BEGIN IMMEDIATE')
    try:
        t = maintenant()
        l = db.execute('SELECT gagnes, bonus, cree_le, jeu_total, seg_gagnes, seg_total FROM eclats_parties WHERE joueur_id=? AND partie_id=?',
                       (jid, pid)).fetchone()
        deja = l['gagnes'] if l else 0
        # Bonus « éclats d'esprit » lancé par l'admin : lu ICI (jamais dans la demande du jeu) ; les limites montent du même facteur.
        # Si le bonus finit TOUT SEUL pendant une partie, elle garde son multiplicateur jusqu'au bout, mais au plus 1 heure après
        # son début (un vieil identifiant de partie réutilisé plus tard ne le garde pas). Si l'ADMIN l'arrête ou le remplace,
        # fermer_bonus_eclats efface ce qui était gardé : ça s'arrête tout de suite.
        avant = (l['bonus'] or 1) if l else 1  # multiplicateur du morceau de partie en cours
        garde = avant if l and t - (l['cree_le'] or 0) < DUREE_GARDE_BONUS_ECLATS else 1
        mult = max(api.multiplicateur_bonus(db, 'eclats', t), garde)
        par_partie, par_jour = plafonds_eclats(mult)
        # Le jeu envoie le TOTAL ramassé dans la partie (sans bonus). La partie est comptée par « morceaux » : quand le
        # multiplicateur change (bonus lancé, arrêté ou fini), le nouveau ne s'applique qu'aux éclats ramassés APRÈS
        # (ceux d'avant ne sont jamais multipliés une 2e fois). seg_gagnes / seg_total = reçus / ramassés au début du morceau.
        jeu_deja = l['jeu_total'] if l and l['jeu_total'] is not None else int(deja / avant)
        if l and mult == avant:
            seg_gagnes, seg_total = l['seg_gagnes'] or 0, l['seg_total'] or 0
        else:
            seg_gagnes, seg_total = deja, jeu_deja
        vise = seg_gagnes + fois(max(0, total - seg_total), mult)
        voulu = min(vise, par_partie)
        credit = max(0, min(voulu - deja, par_jour - gagnes_aujourdhui(db, jid, t)))
        if credit or l:
            db.execute("""INSERT INTO eclats_parties(joueur_id, partie_id, gagnes, cree_le, maj_le, bonus, jeu_total, seg_gagnes, seg_total)
                VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(joueur_id, partie_id) DO UPDATE SET gagnes=gagnes+excluded.gagnes,
                maj_le=excluded.maj_le, bonus=excluded.bonus, jeu_total=excluded.jeu_total, seg_gagnes=excluded.seg_gagnes,
                seg_total=excluded.seg_total""",
                       (jid, pid, credit, t, t, mult if mult > 1 else None, max(jeu_deja, total), seg_gagnes, seg_total))
        if credit:
            db.execute("""INSERT INTO eclats(joueur_id, solde, gagnes, maj_le) VALUES (?,?,?,?)
                ON CONFLICT(joueur_id) DO UPDATE SET solde=solde+excluded.solde, gagnes=gagnes+excluded.gagnes, maj_le=excluded.maj_le""", (jid, credit, credit, t))
        db.execute('COMMIT')
    except BaseException:
        db.execute('ROLLBACK')
        raise
    api.joueur_vu(db, jid)
    plafond = deja + credit < vise  # une limite a coupé : le reste de la partie ne compte pas
    # « credites » se compte comme le jeu compte (sans bonus) : sinon le jeu croirait avoir déjà tout envoyé
    credites = max(0, min(total, seg_total + int((deja + credit - seg_gagnes) / mult)))
    return 200, {'solde': solde_eclats(db, jid), 'credites': credites, 'ajoutes': credit, 'plafond': plafond,
                 'bonus': mult, 'par_partie': par_partie, 'par_jour': par_jour}


def api_eclats_depenser(req, db):
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    pid = str(d.get('partie_id') or 'depuisaccueil')  # on améliore depuis l'accueil
    if not RE_ID_PARTIE.fullmatch(pid):
        raise Erreur(400, 'Identifiant de partie invalide.')
    demande = str(d.get('demande') or '')
    if not RE_DEMANDE.fullmatch(demande):
        raise Erreur(400, 'Demande invalide.')
    type_ = str(d.get('type') or '')
    if type_ not in reglages_esprits(db):
        raise Erreur(400, 'Esprit inconnu.')
    niveau = entier(d.get('niveau'), 0, 9)
    if niveau not in (2, 3):
        raise Erreur(400, 'Niveau invalide.')
    declaree = d.get('rarete') if d.get('rarete') in ORDRE_RARETES else 'commun'
    if not limite(db, 'eclatsd:' + jid, 120, 3600):
        raise Erreur(429, 'Trop de demandes.')
    if api.sanction_active(db, jid, ('suspension',)):
        raise Erreur(403, 'Ton compte est suspendu.')
    db.execute('BEGIN IMMEDIATE')
    try:
        t = maintenant()
        l = db.execute('SELECT prix, rarete FROM eclats_depenses WHERE joueur_id=? AND demande=?', (jid, demande)).fetchone()
        if l:  # la même demande renvoyée (réseau coupé) : déjà payée, on ne repaie pas
            db.execute('COMMIT')
            return 200, {'ok': True, 'deja': True, 'prix': l['prix'], 'rarete': l['rarete'], 'solde': solde_eclats(db, jid),
                         'niveau': niveaux_esprits(db, jid).get(type_, 1)}
        actuel = niveaux_esprits(db, jid).get(type_, 1)
        if niveau <= actuel:  # déjà à ce niveau (deux appareils, double clic) : rien à payer
            db.execute('COMMIT')
            return 200, {'ok': True, 'deja': True, 'prix': 0, 'solde': solde_eclats(db, jid), 'niveau': actuel}
        if niveau != actuel + 1:
            raise Erreur(400, 'Améliore d\'abord ton esprit au niveau d\'avant.')
        rarete = rarete_connue(db, jid, type_, declaree)
        prix = PRIX_ECLATS[rarete][niveau - 2]
        solde = solde_eclats(db, jid)
        if solde < prix:
            db.execute('COMMIT')
            return 200, {'ok': False, 'prix': prix, 'rarete': rarete, 'solde': solde, 'niveau': actuel}
        db.execute('INSERT INTO eclats_depenses(joueur_id, demande, partie_id, type, niveau, rarete, prix, cree_le) VALUES (?,?,?,?,?,?,?,?)',
                   (jid, demande, pid, type_, niveau, rarete, prix, t))
        db.execute('UPDATE eclats SET solde=solde-?, depenses=depenses+?, maj_le=? WHERE joueur_id=?', (prix, prix, t, jid))
        db.execute("""INSERT INTO esprits_niveaux(joueur_id, type, niveau, maj_le) VALUES (?,?,?,?)
            ON CONFLICT(joueur_id, type) DO UPDATE SET niveau=excluded.niveau, maj_le=excluded.maj_le""", (jid, type_, niveau, t))
        db.execute('COMMIT')
    except BaseException:
        db.execute('ROLLBACK')
        raise
    api.joueur_vu(db, jid)
    return 200, {'ok': True, 'prix': prix, 'rarete': rarete, 'solde': solde - prix, 'niveau': niveau}


# ================================================================ admin : mon compte, administrateurs, sessions
def regles_mdp(mdp, ident):
    if not isinstance(mdp, str) or len(mdp) < 12:
        raise Erreur(400, 'Mot de passe : 12 caractères au moins.')
    if len(mdp) > 200 or mdp.lower() == ident.lower():
        raise Erreur(400, 'Choisis un autre mot de passe.')


def sessions_de(db, admin_id, jeton_actuel=None):
    t = maintenant()
    return [{'id': 's' + l['jeton_hash'][:10], 'cree_le': l['cree_le'], 'vu_le': l['vu_le'], 'navigateur': l['navigateur'],
             'actuelle': l['jeton_hash'] == jeton_actuel}
            for l in db.execute('SELECT * FROM sessions WHERE admin_id=? AND expire_le>? ORDER BY cree_le DESC', (admin_id, t))]


def admin_compte(req, db):
    s = session_admin(req, db, libre=True)
    connexions = [dict(l) for l in db.execute('SELECT ok, navigateur, cree_le FROM connexions_admin WHERE admin_id=? ORDER BY id DESC LIMIT 20',
                                              (s['admin_id'],))]
    return 200, {'identifiant': s['identifiant'], 'role': s['role'], 'role_nom': api.ROLES[s['role']],
                 'sessions': sessions_de(db, s['admin_id'], s['jeton_hash']), 'connexions': connexions,
                 'doit_changer_mdp': bool(s['doit_changer_mdp']), 'liaison': infos_liaison(db, s['admin_id'])}


def admin_mdp(req, db):
    s = session_admin(req, db, ecriture=True, libre=True)
    d = req.json()
    a = db.execute('SELECT hash_mdp FROM admins WHERE id=?', (s['admin_id'],)).fetchone()
    if not api.verifier_mdp(d.get('ancien') if isinstance(d.get('ancien'), str) else '', a['hash_mdp']):
        raise Erreur(403, 'Mot de passe actuel incorrect.')
    regles_mdp(d.get('nouveau'), s['identifiant'])
    if d.get('nouveau') == d.get('ancien'):
        raise Erreur(400, 'Le nouveau mot de passe doit être différent.')
    db.execute('UPDATE admins SET hash_mdp=?, doit_changer_mdp=0 WHERE id=?', (api.hacher_mdp(d['nouveau']), s['admin_id']))
    db.execute('DELETE FROM sessions WHERE admin_id=? AND jeton_hash<>?', (s['admin_id'], s['jeton_hash']))  # les autres appareils sont déconnectés
    journaliser(db, s, 'mot de passe changé', 'admins', f"admin:{s['admin_id']}", req=req)
    return 200, {'ok': True}


def admin_session_fermer(req, db, sid):
    s = session_admin(req, db, ecriture=True, libre=True)
    l = db.execute('SELECT jeton_hash, admin_id FROM sessions WHERE jeton_hash LIKE ?', (sid[1:] + '%',)).fetchone()
    if not l:
        raise Erreur(404, 'Session introuvable.')
    if l['admin_id'] != s['admin_id'] and s['role'] not in api.PERMISSIONS['admins.gerer']:
        raise Erreur(403, 'Tu ne peux fermer que tes propres sessions.')
    db.execute('DELETE FROM sessions WHERE jeton_hash=?', (l['jeton_hash'],))
    journaliser(db, s, 'session fermée à distance', 'admins', f"admin:{l['admin_id']}", req=req)
    return 200, {'ok': True}


def admin_admins(req, db):
    s = session_admin(req, db, permission='admins.voir')
    t = maintenant()
    admins = []
    for l in db.execute('SELECT * FROM admins ORDER BY id'):
        admins.append({'id': l['id'], 'identifiant': l['identifiant'], 'role': l['role'], 'role_nom': api.ROLES.get(l['role'], l['role']),
                       'actif': bool(l['actif']), 'cree_le': l['cree_le'], 'derniere_connexion': l['derniere_connexion'],
                       'doit_changer_mdp': bool(l['doit_changer_mdp']), 'moi': l['id'] == s['admin_id'],
                       'sessions': un(db, 'SELECT COUNT(*) FROM sessions WHERE admin_id=? AND expire_le>?', l['id'], t),
                       'joueur': qui(db, l['joueur_id']), 'liaison_le': l['liaison_le']})
    connexions = [dict(l) for l in db.execute('SELECT identifiant, ok, navigateur, cree_le FROM connexions_admin ORDER BY id DESC LIMIT 60')]
    return 200, {'admins': admins, 'roles': api.ROLES, 'permissions': {r: api.permissions_de(r) for r in api.ROLES},
                 'connexions': connexions, 'peut_gerer': s['role'] in api.PERMISSIONS['admins.gerer']}


def nb_super_actifs(db, sauf=None):
    return un(db, "SELECT COUNT(*) FROM admins WHERE role='super_admin' AND actif=1 AND id<>?", sauf or -1)


def admin_admin_creer(req, db):
    s = session_admin(req, db, ecriture=True, permission='admins.gerer')
    d = req.json()
    exiger_mdp(db, s, d)
    ident = nettoyer(d.get('identifiant'), 60).lower()
    if not re.fullmatch(r'[a-z0-9._-]{3,60}', ident):
        raise Erreur(400, 'Identifiant : 3 à 60 caractères (lettres, chiffres, . _ -).')
    role = d.get('role')
    if role not in api.ROLES:
        raise Erreur(400, 'Rôle inconnu.')
    if db.execute('SELECT 1 FROM admins WHERE identifiant=?', (ident,)).fetchone():
        raise Erreur(409, 'Cet identifiant existe déjà.')
    provisoire = secrets.token_urlsafe(12)
    cur = db.execute('INSERT INTO admins(identifiant, hash_mdp, role, cree_le, doit_changer_mdp, cree_par) VALUES (?,?,?,?,1,?)',
                     (ident, api.hacher_mdp(provisoire), role, maintenant(), s['admin_id']))
    journaliser(db, s, f'compte admin « {ident} » créé ({api.ROLES[role]})', 'admins', f'admin:{cur.lastrowid}', {'role': role}, req=req)
    # le mot de passe provisoire n'est montré qu'une fois ; il doit être changé à la première connexion
    return 201, {'ok': True, 'id': cur.lastrowid, 'identifiant': ident, 'mot_de_passe_provisoire': provisoire}


def admin_admin_modifier(req, db, aid):
    s = session_admin(req, db, ecriture=True, permission='admins.gerer')
    d = req.json()
    exiger_mdp(db, s, d)
    a = db.execute('SELECT * FROM admins WHERE id=?', (aid,)).fetchone()
    if not a:
        raise Erreur(404, 'Compte introuvable.')
    avant = {'role': a['role'], 'actif': a['actif']}
    role, actif = d.get('role', a['role']), 1 if d.get('actif', a['actif']) else 0
    if role not in api.ROLES:
        raise Erreur(400, 'Rôle inconnu.')
    if a['role'] == 'super_admin' and (role != 'super_admin' or not actif) and not nb_super_actifs(db, sauf=aid):
        raise Erreur(409, 'Il faut garder au moins un super administrateur actif.')
    if aid == s['admin_id'] and not actif:
        raise Erreur(409, 'Tu ne peux pas désactiver ton propre compte.')
    db.execute('UPDATE admins SET role=?, actif=? WHERE id=?', (role, actif, aid))
    reponse = {'ok': True}
    if d.get('delier'):
        db.execute('UPDATE admins SET joueur_id=NULL, joueur_attente=NULL, liaison_demande_le=NULL, liaison_le=NULL WHERE id=?', (aid,))
    if d.get('reinitialiser'):
        provisoire = secrets.token_urlsafe(12)
        db.execute('UPDATE admins SET hash_mdp=?, doit_changer_mdp=1 WHERE id=?', (api.hacher_mdp(provisoire), aid))
        reponse['mot_de_passe_provisoire'] = provisoire
    if not actif or d.get('reinitialiser') or role != a['role']:
        db.execute('DELETE FROM sessions WHERE admin_id=?', (aid,))
    journaliser(db, s, f"compte admin « {a['identifiant']} » modifié" + (' (mot de passe réinitialisé)' if d.get('reinitialiser') else '')
                + (' (compte joueur délié)' if d.get('delier') and a['joueur_id'] else ''),
                'admins', f'admin:{aid}', {'avant': avant, 'apres': {'role': role, 'actif': actif}}, req=req)
    return 200, reponse


def admin_admin_supprimer(req, db, aid):
    s = session_admin(req, db, ecriture=True, permission='admins.gerer')
    d = req.json()
    exiger_mdp(db, s, d)
    a = db.execute('SELECT * FROM admins WHERE id=?', (aid,)).fetchone()
    if not a:
        raise Erreur(404, 'Compte introuvable.')
    if aid == s['admin_id']:
        raise Erreur(409, 'Tu ne peux pas supprimer ton propre compte.')
    if a['role'] == 'super_admin' and not nb_super_actifs(db, sauf=aid):
        raise Erreur(409, 'Il faut garder au moins un super administrateur actif.')
    db.execute('DELETE FROM sessions WHERE admin_id=?', (aid,))
    db.execute('DELETE FROM admins WHERE id=?', (aid,))
    journaliser(db, s, f"compte admin « {a['identifiant']} » supprimé", 'admins', f'admin:{aid}', req=req)
    return 200, {'ok': True}


# ================================================================ liaison staff : compte admin <-> compte joueur
# L'admin tape le code de SON compte joueur dans « Mon compte » ; le jeu de ce compte reçoit une demande et doit
# l'accepter (sinon un admin pourrait lier le compte d'un autre). Une fois lié, le compte joueur porte la Tenue Staff,
# tant que le compte admin existe et reste actif. Un compte joueur = au plus un compte admin.
DUREE_DEMANDE_LIAISON = 7 * 86400


def staff_de(db, jid):
    """Nom du rôle si ce joueur est le compte joueur d'un admin actif, sinon None."""
    l = db.execute('SELECT role FROM admins WHERE joueur_id=? AND actif=1', (jid,)).fetchone() if jid else None
    return api.ROLES.get(l['role'], 'Staff') if l else None


def badge_staff(ref):
    """Preuve que le joueur de cette référence publique est du staff (le serveur seul sait la fabriquer)."""
    return api.hmac.new(api.secret(), ('staff:' + ref).encode(), 'sha256').hexdigest()[:32]


def demande_liaison(db, jid):
    l = db.execute("""SELECT id, role, liaison_demande_le FROM admins WHERE joueur_attente=? AND actif=1 AND liaison_demande_le>?
        ORDER BY liaison_demande_le LIMIT 1""", (jid, maintenant() - DUREE_DEMANDE_LIAISON)).fetchone()
    return {'id': l['id'], 'role_nom': api.ROLES.get(l['role'], 'Staff'), 'demande_le': l['liaison_demande_le']} if l else None


def infos_liaison(db, aid):
    """Pour le panel : le compte joueur lié et la demande en attente."""
    a = db.execute('SELECT joueur_id, joueur_attente, liaison_demande_le, liaison_le FROM admins WHERE id=?', (aid,)).fetchone()
    if not a:
        return None
    attente = a['joueur_attente'] if a['joueur_attente'] and (a['liaison_demande_le'] or 0) > maintenant() - DUREE_DEMANDE_LIAISON else None
    return {'joueur': qui(db, a['joueur_id']), 'liaison_le': a['liaison_le'],
            'attente': qui(db, attente), 'demande_le': a['liaison_demande_le'] if attente else None}


def admin_liaison_demander(req, db):
    s = session_admin(req, db, ecriture=True)  # tous les rôles : chacun lie SON propre compte
    d = req.json()
    if not limite(db, f"liaison:{s['admin_id']}", 20, 3600):
        raise Erreur(429, 'Trop de demandes, réessaie plus tard.')
    jid = joueur_par_code(db, d.get('joueur'))
    if db.execute('SELECT 1 FROM admins WHERE joueur_id=? AND id<>?', (jid, s['admin_id'])).fetchone():
        raise Erreur(409, 'Ce compte joueur est déjà lié à un autre compte admin.')
    a = db.execute('SELECT joueur_id FROM admins WHERE id=?', (s['admin_id'],)).fetchone()
    if a['joueur_id'] == jid:
        raise Erreur(409, 'Ton compte admin est déjà lié à ce compte joueur.')
    db.execute('UPDATE admins SET joueur_attente=?, liaison_demande_le=? WHERE id=?', (jid, maintenant(), s['admin_id']))
    journaliser(db, s, f'demande de liaison staff envoyée au compte joueur {code_court(jid)}', 'admins', 'joueur:' + jid, req=req)
    return 200, {'ok': True, 'liaison': infos_liaison(db, s['admin_id'])}


def admin_liaison_retirer(req, db):
    """Annuler la demande en attente (quoi=demande) ou défaire la liaison (la Tenue Staff repart du compte joueur)."""
    s = session_admin(req, db, ecriture=True, libre=True)
    d = req.json()
    a = db.execute('SELECT joueur_id, joueur_attente FROM admins WHERE id=?', (s['admin_id'],)).fetchone()
    if d.get('quoi') == 'demande':
        db.execute('UPDATE admins SET joueur_attente=NULL, liaison_demande_le=NULL WHERE id=?', (s['admin_id'],))
        if a['joueur_attente']:
            journaliser(db, s, f"demande de liaison staff annulée ({code_court(a['joueur_attente'])})", 'admins', 'joueur:' + a['joueur_attente'], req=req)
    else:
        if not a['joueur_id']:
            raise Erreur(409, "Ton compte admin n'est lié à aucun compte joueur.")
        db.execute('UPDATE admins SET joueur_id=NULL, liaison_le=NULL WHERE id=?', (s['admin_id'],))
        journaliser(db, s, f"liaison staff retirée avec le compte joueur {code_court(a['joueur_id'])}", 'admins', 'joueur:' + a['joueur_id'], req=req)
    return 200, {'ok': True, 'liaison': infos_liaison(db, s['admin_id'])}


def api_liaison_repondre(req, db):
    """Le joueur accepte ou refuse, dans le jeu, la demande de liaison d'un compte admin."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    if not limite(db, 'liaison-rep:' + jid, 30, 3600):
        raise Erreur(429, 'Trop de demandes, réessaie plus tard.')
    aid = entier(d.get('id'), 1, 2 ** 31, 0)
    t = maintenant()
    a = db.execute('SELECT * FROM admins WHERE id=? AND joueur_attente=? AND actif=1 AND liaison_demande_le>?',
                   (aid, jid, t - DUREE_DEMANDE_LIAISON)).fetchone()
    if not a:
        raise Erreur(404, "Cette demande de liaison n'existe plus.")
    acteur = {'admin_id': aid}  # dans le journal, l'action apparaît sur le compte admin concerné
    if d.get('accepter') is True:
        if db.execute('SELECT 1 FROM admins WHERE joueur_id=? AND id<>?', (jid, aid)).fetchone():
            raise Erreur(409, 'Ton compte joueur est déjà lié à un autre compte du staff.')
        db.execute('UPDATE admins SET joueur_id=?, joueur_attente=NULL, liaison_demande_le=NULL, liaison_le=? WHERE id=?', (jid, t, aid))
        journaliser(db, acteur, f'liaison staff acceptée dans le jeu : compte joueur {code_court(jid)} lié', 'admins', 'joueur:' + jid, req=req)
    else:
        db.execute('UPDATE admins SET joueur_attente=NULL, liaison_demande_le=NULL WHERE id=?', (aid,))
        journaliser(db, acteur, f'demande de liaison refusée dans le jeu par {code_court(jid)}', 'admins', 'joueur:' + jid, req=req)
    return 200, {'ok': True, 'staff': infos_staff(db, jid)}


def infos_staff(db, jid):
    role = staff_de(db, jid)
    return {'role_nom': role, 'badge': badge_staff(ref_publique(db, jid))} if role else None


CODE_PARTIE = r'[A-Z0-9]{4,8}'   # Modes : code d'une partie en ligne (4 lettres/chiffres, js/outils.js codeAleatoire)
DUREE_BADGE_PARTIE = 12 * 3600   # Modes : un badge de partie vaut 12 h


def badge_partie(ref, code, exp):
    """Modes : preuve que le joueur de cette référence est du staff ET qu'il héberge LA partie de ce code (jusqu'à exp).
    Le badge staff tout court (badge_staff) passe en clair dans le salon : quelqu'un pouvait le recopier et le montrer
    dans SA partie. Celui-ci est lié au code de la partie : l'invité le fait vérifier avec le code qu'il a lui-même tapé."""
    return api.hmac.new(api.secret(), f'partie:{ref}:{code}:{exp}'.encode(), 'sha256').hexdigest()[:32]


def api_staff_verifier(req, db):
    """L'hôte d'une partie vérifie que les joueurs qui portent la Tenue Staff sont vraiment du staff.
    Modes : une entrée { demande: 'partie', code } = l'hôte du staff demande le badge de SA partie (réponse « partie ») ;
    une entrée { ref, badge, code, exp } = l'invité vérifie le badge de partie de l'hôte (avec le code qu'il a tapé)."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    if not limite(db, 'staff-verif:' + jid, 300, 3600):
        raise Erreur(429, 'Trop de demandes, réessaie plus tard.')
    liste = d.get('liste') if isinstance(d.get('liste'), list) else []
    ok, partie, t = [], None, api.maintenant()
    for e in liste[:32]:
        if not isinstance(e, dict):
            continue
        if e.get('demande') == 'partie':  # Modes : seulement pour soi-même, et seulement si on est vraiment du staff
            code = e.get('code')
            if partie is None and isinstance(code, str) and re.fullmatch(CODE_PARTIE, code) and staff_de(db, jid):
                ref, exp = ref_publique(db, jid), t + DUREE_BADGE_PARTIE
                partie = {'ref': ref, 'code': code, 'exp': exp, 'badge': badge_partie(ref, code, exp)}
            continue
        if not isinstance(e.get('ref'), str) or not isinstance(e.get('badge'), str):
            continue
        ref = e['ref'][:24]
        if not re.fullmatch(r'[0-9a-f]{6,24}', ref):
            continue
        if 'code' in e:  # Modes : badge de partie (lié au code, et pas encore périmé)
            code, exp = e.get('code'), e.get('exp')
            if not (isinstance(code, str) and re.fullmatch(CODE_PARTIE, code) and isinstance(exp, int) and not isinstance(exp, bool)
                    and t <= exp <= t + DUREE_BADGE_PARTIE and api.hmac.compare_digest(e['badge'][:64], badge_partie(ref, code, exp))):
                continue
        elif not api.hmac.compare_digest(e['badge'][:64], badge_staff(ref)):
            continue
        l = db.execute('SELECT id FROM joueurs WHERE ref=?', (ref,)).fetchone()
        if l and staff_de(db, l['id']):
            ok.append(ref)
    rep = {'staff': ok}
    if partie:
        rep['partie'] = partie
    return 200, rep


# ================================================================ admin : journal, sauvegardes, état du serveur
def admin_journal(req, db):
    session_admin(req, db, permission='journal')
    q = req.query
    conds, params = ['1=1'], []
    if q.get('categorie'):
        conds.append('j.categorie = ?'); params.append(q['categorie'][:20])
    if q.get('admin'):
        conds.append('a.identifiant = ?'); params.append(q['admin'][:60].lower())
    if q.get('q'):
        conds.append("(j.action LIKE ? ESCAPE '\\' OR j.cible LIKE ? ESCAPE '\\')"); params += [motif_like(nettoyer(q['q'], 60))] * 2
    where = ' AND '.join(conds)
    total = un(db, f'SELECT COUNT(*) FROM journal j LEFT JOIN admins a ON a.id=j.admin_id WHERE {where}', *params)
    lignes = []
    for l in db.execute(f"""SELECT j.*, a.identifiant FROM journal j LEFT JOIN admins a ON a.id=j.admin_id WHERE {where}
            ORDER BY j.id DESC LIMIT 50 OFFSET ?""", params + [page_de(req) * 50]):
        e = dict(l)
        e.pop('ip_hash', None)
        e['details'] = charger_json(e['details'], None)
        if e.get('cible', '') and str(e['cible']).startswith('joueur:'):
            e['cible_qui'] = qui(db, e['cible'][7:])
            e['cible'] = 'joueur:' + code_court(e['cible'][7:])
        lignes.append(e)
    cats = [r[0] for r in db.execute('SELECT DISTINCT categorie FROM journal WHERE categorie IS NOT NULL AND categorie<>"" ORDER BY 1')]
    return 200, {'total': total, 'page': page_de(req), 'journal': lignes, 'categories': cats}


def admin_sauvegardes(req, db):
    session_admin(req, db, permission='sauvegardes.voir')
    return 200, {'sauvegardes': liste_sauvegardes(), 'taille_base': os.path.getsize(api.BASE) if os.path.exists(api.BASE) else 0}


def admin_sauvegarde_creer(req, db):
    s = session_admin(req, db, ecriture=True, permission='sauvegardes.creer')
    nom = faire_sauvegarde('manuelle')
    journaliser(db, s, f'sauvegarde faite : {nom}', 'sauvegardes', req=req)
    return 201, {'ok': True, 'nom': nom}


def admin_sauvegarde_restaurer(req, db):
    """Restauration contrôlée : super admin, mot de passe + nom tapé, fichier vérifié, sauvegarde de l'état actuel AVANT."""
    s = session_admin(req, db, ecriture=True, permission='sauvegardes.restaurer')
    d = req.json()
    exiger_mdp(db, s, d)
    nom = str(d.get('nom') or '')
    if not RE_SAUV.fullmatch(nom) or not os.path.isfile(os.path.join(DOSSIER_SAUV, nom)):
        raise Erreur(404, 'Sauvegarde introuvable.')
    exiger_confirmation(d, nom[5:20])
    chemin = os.path.join(DOSSIER_SAUV, nom)
    verifier_sauvegarde(chemin)
    avant = faire_sauvegarde('avant-restauration')
    qui = s['identifiant']
    src = sqlite3.connect(f'file:{chemin}?mode=ro', uri=True)
    try:
        src.backup(db)  # remplace le contenu de la base ouverte, page par page, sous verrou
    finally:
        src.close()
    db.executescript(api.SCHEMA)
    api.migrer(db)
    tables_noel(db, forcer=True)  # Noël Givré : une sauvegarde d'avant l'event n'a pas la table du calendrier
    nouvel_an_assurer_tables(db, forcer=True)  # Nouvel An 2027 : tables revérifiées, cadeaux déjà créés relus dans la base restaurée
    db.execute('INSERT INTO journal(admin_id, action, cree_le, categorie, details) VALUES (NULL,?,?,?,?)',
               (f'base restaurée depuis {nom} par {qui} (état d\'avant gardé : {avant})', maintenant(), 'sauvegardes', json.dumps({'par': qui})))
    return 200, {'ok': True, 'restauree': nom, 'sauvegarde_avant': avant}


_controle = {'t': 0, 'resultat': None}


def admin_serveur(req, db):
    session_admin(req, db, permission='serveur')
    t = maintenant()
    if time.time() - _controle['t'] > 600:
        _controle['resultat'] = db.execute('PRAGMA quick_check').fetchone()[0]
        _controle['t'] = time.time()
    mesures = [dict(l) for l in db.execute('SELECT * FROM mesures ORDER BY heure DESC LIMIT 48')]
    durees = sorted(api._durees)
    p95 = durees[int(len(durees) * 0.95) - 1] if len(durees) >= 20 else (durees[-1] if durees else None)
    sauv = liste_sauvegardes()
    autos = [x for x in sauv if x['motif'] == 'auto']
    heure = time.strftime('%Y-%m-%d %H', time.gmtime())
    cette_heure = next((m for m in mesures if m['heure'] == heure), None)
    return 200, {
        'api': {'ok': True, 'version': api.VERSION_API, 'demarre_le': int(api.DEMARRE_LE), 'depuis_s': int(time.time() - api.DEMARRE_LE)},
        'base': {'taille': os.path.getsize(api.BASE) if os.path.exists(api.BASE) else 0, 'controle': _controle['resultat'],
                 'joueurs': un(db, 'SELECT COUNT(*) FROM joueurs')},
        'sauvegardes': {'nb': len(sauv), 'derniere': sauv[0] if sauv else None,
                        'derniere_auto_il_y_a_h': round((time.time() - autos[0]['cree_le']) / 3600, 1) if autos else None},
        'services': {'base': _controle['resultat'] == 'ok', 'relais_turn': bool(api.fournisseur_relais()), 'relais_fournisseur': api.fournisseur_relais(), 'relais_erreur': api._relais.get('erreur'),
                     'catalogue': bool(cat().get('objets')), 'sauvegarde_auto': bool(autos and time.time() - autos[0]['cree_le'] < 2 * 86400)},
        'temps': {'p95_ms': p95, 'moyen_heure_ms': round(cette_heure['total_ms'] / cette_heure['requetes']) if cette_heure else None,
                  'max_heure_ms': cette_heure['max_ms'] if cette_heure else None, 'echantillon': len(durees)},
        'erreurs': {'dernieres_24h': un(db, 'SELECT COUNT(*) FROM erreurs WHERE cree_le>?', t - 86400),
                    'liste': [dict(l) for l in db.execute('SELECT cree_le, route, type, message FROM erreurs ORDER BY id DESC LIMIT 20')]},
        'joueurs_connectes': un(db, 'SELECT COUNT(*) FROM joueurs WHERE vu_le>?', t - 120),
        'mesures': mesures,
    }


# ================================================================ admin : tableau de bord
def admin_tableau(req, db):
    s = session_admin(req, db, permission='tableau')
    t = maintenant()
    voit_retours = s['role'] in api.PERMISSIONS['retours']
    base = api.admin_tableau(req, db)[1] if voit_retours else {'stats': {}, 'par_categorie': {}, 'populaires': [], 'jours': []}
    c250 = cat().get('tous_250', [])
    ev = [dict(id=l['id'], nom=l['nom'], fin=l['fin']) for l in db.execute(
        'SELECT * FROM evenements WHERE actif=1 AND debut<=? AND fin>? ORDER BY debut', (t, t))]
    jours = {}
    debut14 = t - 13 * 86400
    for nom, sql in (('nouveaux', "SELECT date(cree_le,'unixepoch') j, COUNT(*) n FROM joueurs WHERE cree_le>? GROUP BY j"),
                     ('actifs', "SELECT jour j, COUNT(*) n FROM connexions_joueurs WHERE jour >= date(?,'unixepoch') GROUP BY j"),
                     ('parties', "SELECT date(cree_le,'unixepoch') j, COUNT(DISTINCT partie_id) n FROM parties WHERE cree_le>? GROUP BY j"),
                     ('cadeaux_ouverts', "SELECT date(ouvert_le,'unixepoch') j, COUNT(*) n FROM cadeaux_recus WHERE ouvert_le>? GROUP BY j")):
        for l in db.execute(sql, (debut14 - 86400,)):
            jours.setdefault(l['j'], {})[nom] = l['n']
    serie = []
    for i in range(14):
        j = time.strftime('%Y-%m-%d', time.gmtime(debut14 + i * 86400))
        serie.append({'jour': j, **{k: jours.get(j, {}).get(k, 0) for k in ('nouveaux', 'actifs', 'parties', 'cadeaux_ouverts')}})
    activite = []
    for l in db.execute("SELECT cree_le, mode, nb_joueurs, carte FROM parties GROUP BY partie_id ORDER BY cree_le DESC LIMIT 6"):
        activite.append({'quand': l['cree_le'], 'texte': f"Partie {texte_mode(l['mode'], l['carte'])} à {l['nb_joueurs']} joueurs"})  # Modes : noms
    for l in db.execute('SELECT cree_le FROM joueurs ORDER BY cree_le DESC LIMIT 4'):
        activite.append({'quand': l['cree_le'], 'texte': 'Nouveau joueur'})
    for l in db.execute('SELECT r.ouvert_le, c.titre FROM cadeaux_recus r JOIN cadeaux c ON c.id=r.cadeau_id WHERE r.ouvert_le IS NOT NULL ORDER BY r.ouvert_le DESC LIMIT 4'):
        activite.append({'quand': l['ouvert_le'], 'texte': f"Cadeau ouvert : {l['titre']}"})
    for l in db.execute('SELECT reclame_le FROM cargaisons WHERE reclame_le IS NOT NULL ORDER BY reclame_le DESC LIMIT 3'):
        activite.append({'quand': l['reclame_le'], 'texte': 'Cargaison ouverte'})
    if s['role'] in api.PERMISSIONS['journal']:
        for l in db.execute('SELECT j.cree_le, j.action, a.identifiant FROM journal j LEFT JOIN admins a ON a.id=j.admin_id ORDER BY j.id DESC LIMIT 6'):
            activite.append({'quand': l['cree_le'], 'texte': f"{l['identifiant'] or 'serveur'} : {l['action']}"})
    activite.sort(key=lambda a: a['quand'], reverse=True)
    sauv = liste_sauvegardes()
    base['jeu'] = {
        'joueurs': un(db, 'SELECT COUNT(*) FROM joueurs'), 'connectes': un(db, 'SELECT COUNT(*) FROM joueurs WHERE vu_le>?', t - 120),
        'nouveaux_24h': un(db, 'SELECT COUNT(*) FROM joueurs WHERE cree_le>?', t - 86400),
        'nouveaux_7j': un(db, 'SELECT COUNT(*) FROM joueurs WHERE cree_le>?', t - 7 * 86400),
        'actifs_24h': un(db, 'SELECT COUNT(*) FROM joueurs WHERE vu_le>?', t - 86400),
        'parties_24h': un(db, 'SELECT COUNT(DISTINCT partie_id) FROM parties WHERE cree_le>?', t - 86400),
        'cadeaux_envoyes': un(db, 'SELECT COUNT(*) FROM cadeaux'), 'cadeaux_livres': un(db, 'SELECT COUNT(*) FROM cadeaux_recus'),
        'cadeaux_ouverts': un(db, 'SELECT COUNT(*) FROM cadeaux_recus WHERE ouvert_le IS NOT NULL'),
        'cadeaux_en_attente': un(db, 'SELECT COUNT(*) FROM cadeaux_recus WHERE ouvert_le IS NULL AND annule_le IS NULL'),
        'cosmetiques_anciens': len([o for o in cat().get('objets', []) if not o.get('nouveau250')]),
        'cosmetiques_250_livres': len([o for o in c250 if o.get('livre')]), 'cosmetiques_250_total': len(c250),
        'esprits_obtenus': un(db, 'SELECT COUNT(*) FROM esprits_obtenus'),
        'esprits_par_type': {l['type']: l['n'] for l in db.execute('SELECT type, COUNT(*) n FROM esprits_obtenus GROUP BY type')},
        'evenements_actifs': ev,
        'signalements_nouveaux': un(db, "SELECT COUNT(*) FROM signalements WHERE statut='nouveau'"),
        'sanctions_actives': un(db, 'SELECT COUNT(*) FROM sanctions WHERE leve_le IS NULL AND debut<=? AND (fin IS NULL OR fin>?)', t, t),
        'serveur': {'ok': True, 'depuis_s': int(time.time() - api.DEMARRE_LE), 'erreurs_24h': un(db, 'SELECT COUNT(*) FROM erreurs WHERE cree_le>?', t - 86400)},
        'sauvegardes': {'nb': len(sauv), 'derniere': sauv[0]['cree_le'] if sauv else None},
    }
    base['serie14'] = serie
    base['activite'] = activite[:15]
    base['saison'] = stats_saison(db)
    return 200, base


# ================================================================ admin : joueurs, sanctions, signalements
def resume_sanctions(db, jid):
    t = maintenant()
    return [l['type'] for l in db.execute('SELECT DISTINCT type FROM sanctions WHERE joueur_id=? AND leve_le IS NULL AND debut<=? AND (fin IS NULL OR fin>?)',
                                          (jid, t, t))]


def admin_joueurs(req, db):
    session_admin(req, db, permission='joueurs.voir')
    q = nettoyer(req.query.get('q'), 40)
    t = maintenant()
    conds, params = ['1=1'], []
    if q:
        hexa = re.sub(r'[^0-9a-f]', '', q.lower())
        if len(hexa) >= 4 and re.fullmatch(r'[0-9A-Fa-f]{4}-?[0-9A-Fa-f]{0,4}', q):
            conds.append('j.id LIKE ?'); params.append(hexa[:8] + '%')
        else:
            conds.append("""(p.pseudo LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM joueurs_notes n WHERE n.joueur_id=j.id AND (n.surnom LIKE ? ESCAPE '\\' OR n.note LIKE ? ESCAPE '\\'))
                OR EXISTS (SELECT 1 FROM pseudos_joueurs h WHERE h.joueur_id=j.id AND h.pseudo LIKE ? ESCAPE '\\'))""")
            params += [motif_like(q)] * 4
    filtre = req.query.get('filtre')
    if filtre == 'connectes':
        conds.append('j.vu_le > ?'); params.append(t - 120)
    elif filtre == 'nouveaux':
        conds.append('j.cree_le > ?'); params.append(t - 86400)
    elif filtre == 'sanctionnes':
        conds.append('EXISTS (SELECT 1 FROM sanctions s WHERE s.joueur_id=j.id AND s.leve_le IS NULL AND (s.fin IS NULL OR s.fin>?))'); params.append(t)
    elif filtre == 'signales':
        conds.append("EXISTS (SELECT 1 FROM signalements g WHERE g.cible_id=j.id AND g.statut IN ('nouveau','en_cours'))")
    where = ' AND '.join(conds)
    total = un(db, f'SELECT COUNT(*) FROM joueurs j LEFT JOIN profils p ON p.joueur_id=j.id WHERE {where}', *params)
    lignes = db.execute(f"""SELECT j.id, j.cree_le, j.vu_le, p.pseudo, p.niveau,
        (SELECT COUNT(*) FROM parties x WHERE x.joueur_id=j.id) AS parties,
        (SELECT COUNT(*) FROM retours r WHERE r.joueur_id=j.id) AS retours,
        (SELECT COUNT(*) FROM cadeaux_recus c WHERE c.joueur_id=j.id) AS cadeaux,
        (SELECT COUNT(*) FROM signalements g WHERE g.cible_id=j.id) AS signalements
        FROM joueurs j LEFT JOIN profils p ON p.joueur_id=j.id WHERE {where}
        ORDER BY COALESCE(j.vu_le, j.cree_le) DESC LIMIT 50 OFFSET ?""", params + [page_de(req) * 50]).fetchall()
    joueurs = []
    noms = qui_lot(db, [l['id'] for l in lignes])
    for l in lignes:
        j = dict(l)
        j['sanctions'] = resume_sanctions(db, j['id'])
        j['connecte'] = bool(j['vu_le'] and j['vu_le'] > t - 120)
        j['surnom'] = noms[j['id']]['surnom']
        j['code'] = code_court(j.pop('id'))
        joueurs.append(j)
    return 200, {'total': total, 'page': page_de(req), 'joueurs': joueurs}


def nom_objet(cles, noms):
    return [{'cle': c, 'nom': noms.get(c, c)} for c in cles]


def admin_joueur(req, db, code):
    session_admin(req, db, permission='joueurs.voir')
    jid = joueur_par_code(db, code[1:])
    j = db.execute('SELECT * FROM joueurs WHERE id=?', (jid,)).fetchone()
    p = db.execute('SELECT * FROM profils WHERE joueur_id=?', (jid,)).fetchone()
    noms = {o['cle']: o['nom'] for o in tous_les_cosmetiques(db)}
    profil = None
    if p:
        profil = {'pseudo': p['pseudo'], 'niveau': p['niveau'], 'xp': p['xp'], 'pieces': p['pieces'], 'version': p['version'], 'maj_le': p['maj_le'],
                  'possedes': nom_objet(charger_json(p['possedes'], []), noms), 'equipe': charger_json(p['equipe'], {}),
                  'esprits': charger_json(p['esprits'], []), 'stats': charger_json(p['stats'], {})}
    ids_admins = {l['id']: l['identifiant'] for l in db.execute('SELECT id, identifiant FROM admins')}
    sanctions = []
    for l in db.execute('SELECT * FROM sanctions WHERE joueur_id=? ORDER BY id DESC', (jid,)):
        e = dict(l)
        e['par'], e['leve_par_nom'] = ids_admins.get(l['admin_id']) or ('🤖 Robot' if (l['motif'] or '').startswith('🤖') else None), ids_admins.get(l['leve_par'])
        e['active'] = not l['leve_le'] and (not l['fin'] or l['fin'] > maintenant()) and l['debut'] <= maintenant()
        e.pop('joueur_id', None)
        sanctions.append(e)
    signal = lambda col: [{'id': l['id'], 'cree_le': l['cree_le'], 'motif': MOTIFS_SIGNALEMENT.get(l['motif'], l['motif']), 'texte': l['texte'],
                           'statut': l['statut'], 'pseudo': l['cible_pseudo']}
                          for l in db.execute(f'SELECT * FROM signalements WHERE {col}=? ORDER BY id DESC LIMIT 30', (jid,))]
    interventions = [{'cree_le': l['cree_le'], 'action': l['action'], 'par': ids_admins.get(l['admin_id']) or ('🤖 Robot' if l['categorie'] == 'robot' else None)}
                     for l in db.execute('SELECT * FROM journal WHERE cible=? ORDER BY id DESC LIMIT 40', ('joueur:' + jid,))]
    return 200, {
        'code': code_court(jid), 'cree_le': j['cree_le'], 'vu_le': j['vu_le'], 'connecte': bool(j['vu_le'] and j['vu_le'] > maintenant() - 120),
        'staff': (lambda l: {'admin': l['identifiant'], 'role_nom': api.ROLES.get(l['role'], l['role']), 'actif': bool(l['actif'])} if l else None)(
            db.execute('SELECT identifiant, role, actif FROM admins WHERE joueur_id=?', (jid,)).fetchone()),
        'qui': qui(db, jid), 'note': (db.execute('SELECT note FROM joueurs_notes WHERE joueur_id=?', (jid,)).fetchone() or {'note': None})['note'],
        'compte': (lambda c: {'sauvegarde': bool(c and c['sauvegarde']), 'rev': c['rev'] if c else 0, 'maj_le': c['maj_le'] if c else None,
                              'taille': c['taille'] if c else 0, 'code': bool(c and c['code_hash']), 'code_cree_le': c['code_cree_le'] if c else None})(
            db.execute('SELECT * FROM comptes WHERE joueur_id=?', (jid,)).fetchone()),
        'pseudos': [dict(l) for l in db.execute('SELECT pseudo, premier, dernier FROM pseudos_joueurs WHERE joueur_id=? ORDER BY dernier DESC LIMIT 20', (jid,))],
        'profil': profil, 'sanctions': sanctions, 'sanctions_actives': resume_sanctions(db, jid),
        'connexions': [dict(l) for l in db.execute('SELECT jour, premiere, derniere, nb FROM connexions_joueurs WHERE joueur_id=? ORDER BY jour DESC LIMIT 30', (jid,))],
        # Modes : + la carte, et le nom du mode (et de la carte si ce n'est pas l'île) pour la fiche
        'parties': [{**dict(l), 'mode_nom': texte_mode(l['mode'], l['carte'])} for l in db.execute(
            'SELECT cree_le, mode, nb_joueurs, place, kills, duree, carte FROM parties WHERE joueur_id=? ORDER BY cree_le DESC LIMIT 20', (jid,))],
        'cadeaux': [{'id': l['id'], 'titre': l['titre'], 'expediteur': l['expediteur'] or api.EXPEDITEUR_DEFAUT, 'origine': l['origine'],
                     'recu_le': l['recu_le'], 'ouvert_le': l['ouvert_le'], 'annule_le': l['annule_le']}
                    for l in db.execute("""SELECT c.id, c.titre, c.expediteur, c.origine, r.recu_le, r.ouvert_le, r.annule_le FROM cadeaux_recus r
                        JOIN cadeaux c ON c.id=r.cadeau_id WHERE r.joueur_id=? ORDER BY r.recu_le DESC LIMIT 40""", (jid,))],
        'esprits_obtenus': [dict(l) for l in db.execute('SELECT type, rarete, source, cree_le FROM esprits_obtenus WHERE joueur_id=? ORDER BY id DESC LIMIT 40', (jid,))],
        'eclats': (lambda l: {'solde': l['solde'], 'gagnes': l['gagnes'], 'depenses': l['depenses']} if l else {'solde': 0, 'gagnes': 0, 'depenses': 0})(
            db.execute('SELECT * FROM eclats WHERE joueur_id=?', (jid,)).fetchone()),
        'niveaux_esprits': niveaux_esprits(db, jid), 'esprits_perdus': esprits_perdus(db, jid),
        'regles': regles_acceptees(db, jid),
        'regles_historique': [dict(l) for l in db.execute('SELECT version, accepte_le FROM regles_acceptees WHERE joueur_id=? ORDER BY version DESC', (jid,))],
        'signalements_recus': signal('cible_id'), 'signalements_faits': signal('auteur_id'),
        'retours': un(db, 'SELECT COUNT(*) FROM retours WHERE joueur_id=?', jid), 'interventions': interventions,
    }


def admin_joueur_surnom(req, db, code):
    """Surnom + note privée pour reconnaître un joueur (visibles seulement dans l'espace admin, jamais dans le jeu)."""
    s = session_admin(req, db, ecriture=True, permission='joueurs.sanctionner')
    jid = joueur_par_code(db, code[1:])
    d = req.json()
    surnom, note = nettoyer(d.get('surnom'), 30) or None, nettoyer(d.get('note'), 300) or None
    avant = db.execute('SELECT surnom, note FROM joueurs_notes WHERE joueur_id=?', (jid,)).fetchone()
    if surnom or note:
        db.execute('INSERT OR REPLACE INTO joueurs_notes(joueur_id, surnom, note, maj_le, maj_par) VALUES (?,?,?,?,?)', (jid, surnom, note, maintenant(), s['admin_id']))
    else:
        db.execute('DELETE FROM joueurs_notes WHERE joueur_id=?', (jid,))
    journaliser(db, s, f'surnom de {code_court(jid)} : « {surnom or "—"} »', 'joueurs', 'joueur:' + jid,
                {'avant': dict(avant) if avant else None, 'apres': {'surnom': surnom, 'note': note}}, req=req)
    return 200, {'ok': True, 'qui': qui(db, jid)}


def admin_joueur_code_sauvegarde(req, db, code):
    """Un joueur a perdu son code : l'admin en fait un nouveau (montré une fois). Donne accès au compte → super admin / admin."""
    s = session_admin(req, db, ecriture=True, permission='joueurs.compte')
    exiger_confirmation(req.json())
    jid = joueur_par_code(db, code[1:])
    nouveau = nouveau_code_sauvegarde(db, jid)
    journaliser(db, s, f'nouveau code de sauvegarde pour {code_court(jid)}', 'joueurs', 'joueur:' + jid, req=req)
    return 200, {'code': nouveau}


def admin_sanctions(req, db):
    session_admin(req, db, permission='joueurs.voir')
    t = maintenant()
    conds = ['1=1']
    params = []
    if req.query.get('actives') == '1':
        conds.append('s.leve_le IS NULL AND (s.fin IS NULL OR s.fin>?)'); params.append(t)
    ids_admins = {l['id']: l['identifiant'] for l in db.execute('SELECT id, identifiant FROM admins')}
    lignes = []
    lignes_s = db.execute(f"SELECT s.* FROM sanctions s WHERE {' AND '.join(conds)} ORDER BY s.id DESC LIMIT 100 OFFSET ?", params + [page_de(req) * 100]).fetchall()
    noms = qui_lot(db, [l['joueur_id'] for l in lignes_s])
    for l in lignes_s:
        e = dict(l)
        e['joueur_qui'] = noms.get(e['joueur_id'])
        e['joueur'] = code_court(e.pop('joueur_id'))
        e['par'], e['leve_par_nom'] = ids_admins.get(l['admin_id']) or ('🤖 Robot' if (l['motif'] or '').startswith('🤖') else None), ids_admins.get(l['leve_par'])
        e['active'] = not l['leve_le'] and (not l['fin'] or l['fin'] > t)
        lignes.append(e)
    return 200, {'sanctions': lignes, 'types': api.TYPES_SANCTIONS}


def admin_sanction_creer(req, db):
    s = session_admin(req, db, ecriture=True, permission='joueurs.sanctionner')
    d = req.json()
    jid = joueur_par_code(db, d.get('joueur'))
    type_ = d.get('type')
    if type_ not in api.TYPES_SANCTIONS:
        raise Erreur(400, 'Type de sanction inconnu.')
    motif = nettoyer(d.get('motif'), 300)
    if len(motif) < 3:
        raise Erreur(400, 'Écris le motif de la sanction.')
    heures = entier(d.get('duree_heures'), 0, 100000, -1)
    if heures != 0 and heures not in DUREES_SANCTION:
        raise Erreur(400, 'Durée inconnue.')
    if type_ == 'suspension' or (heures == 0 and type_ != 'avertissement'):
        exiger_confirmation(d)
    t = maintenant()
    fin = None if heures == 0 or type_ == 'avertissement' else t + heures * 3600
    cur = db.execute('INSERT INTO sanctions(joueur_id, type, motif, debut, fin, admin_id) VALUES (?,?,?,?,?,?)', (jid, type_, motif, t, fin, s['admin_id']))
    journaliser(db, s, f'sanction « {type_} » pour {code_court(jid)} ({api.texte_fin(fin)}) : {motif}', 'sanctions', 'joueur:' + jid,
                {'type': type_, 'fin': fin, 'motif': motif, 'sanction': cur.lastrowid}, req=req)
    return 201, {'ok': True, 'id': cur.lastrowid}


def admin_sanction_lever(req, db, sid):
    s = session_admin(req, db, ecriture=True, permission='joueurs.sanctionner')
    d = req.json()
    l = db.execute('SELECT * FROM sanctions WHERE id=?', (sid,)).fetchone()
    if not l:
        raise Erreur(404, 'Sanction introuvable.')
    if l['leve_le']:
        raise Erreur(409, 'Cette sanction est déjà levée.')
    motif = nettoyer(d.get('motif'), 200) or 'Levée par un admin'
    db.execute('UPDATE sanctions SET leve_le=?, leve_par=?, leve_motif=? WHERE id=?', (maintenant(), s['admin_id'], motif, sid))
    journaliser(db, s, f"sanction #{sid} « {l['type']} » levée pour {code_court(l['joueur_id'])} : {motif}", 'sanctions', 'joueur:' + l['joueur_id'], req=req)
    return 200, {'ok': True}


def admin_signalements(req, db):
    session_admin(req, db, permission='signalements')
    statut = req.query.get('statut')
    conds, params = ['1=1'], []
    if statut in STATUTS_SIGNALEMENT:
        conds.append('statut=?'); params.append(statut)
    where = ' AND '.join(conds)
    total = un(db, f'SELECT COUNT(*) FROM signalements WHERE {where}', *params)
    lignes = []
    brutes = db.execute(f'SELECT * FROM signalements WHERE {where} ORDER BY id DESC LIMIT 50 OFFSET ?', params + [page_de(req) * 50]).fetchall()
    noms = qui_lot(db, [l['auteur_id'] for l in brutes] + [l['cible_id'] for l in brutes])
    for l in brutes:
        e = dict(l)
        e['auteur_qui'], e['cible_qui'] = noms.get(l['auteur_id']), noms.get(l['cible_id'])
        e['auteur'] = code_court(e.pop('auteur_id'))
        cible = e.pop('cible_id')
        e['cible'] = code_court(cible) if cible else None
        e['cible_deja_signale'] = un(db, 'SELECT COUNT(*) FROM signalements WHERE cible_id=?', cible) if cible else 0
        e['motif_nom'] = MOTIFS_SIGNALEMENT.get(e['motif'], e['motif'])
        lignes.append(e)
    return 200, {'total': total, 'signalements': lignes, 'statuts': STATUTS_SIGNALEMENT, 'motifs': MOTIFS_SIGNALEMENT}


def admin_signalement_modifier(req, db, gid):
    s = session_admin(req, db, ecriture=True, permission='signalements')
    d = req.json()
    l = db.execute('SELECT * FROM signalements WHERE id=?', (gid,)).fetchone()
    if not l:
        raise Erreur(404, 'Signalement introuvable.')
    statut = d.get('statut')
    if statut not in STATUTS_SIGNALEMENT:
        raise Erreur(400, 'Statut inconnu.')
    db.execute('UPDATE signalements SET statut=?, note=?, traite_par=?, traite_le=? WHERE id=?',
               (statut, nettoyer(d.get('note'), 500) or l['note'], s['admin_id'], maintenant(), gid))
    journaliser(db, s, f'signalement #{gid} → {STATUTS_SIGNALEMENT[statut]}', 'signalements',
                ('joueur:' + l['cible_id']) if l['cible_id'] else f'signalement:{gid}', req=req)
    return 200, {'ok': True}


# ================================================================ admin : cadeaux (historique, livraisons, problèmes)
def admin_cadeaux(req, db):
    session_admin(req, db, permission='cadeaux.voir')
    q = nettoyer(req.query.get('q'), 40)
    conds, params = ['1=1'], []
    # les cadeaux que tous leurs destinataires ont ouverts sortent tout seuls de la liste ; « etat=ouverts » les montre quand même
    etat = req.query.get('etat')
    if etat == 'ouverts':
        conds.append('c.archive_le IS NOT NULL')
    elif etat != 'tous':
        conds.append('c.archive_le IS NULL')
    if req.query.get('origine') in ('admin', 'cargaison', 'robot', 'export', 'noel', 'nouvel_an'):
        conds.append('c.origine=?'); params.append(req.query['origine'])
    if q:
        hexa = re.sub(r'[^0-9a-f]', '', q.lower())
        sous = ["c.titre LIKE ? ESCAPE '\\'", "c.expediteur LIKE ? ESCAPE '\\'", "c.code LIKE ? ESCAPE '\\'",
                "EXISTS (SELECT 1 FROM cadeaux_recus r JOIN profils p ON p.joueur_id=r.joueur_id WHERE r.cadeau_id=c.id AND p.pseudo LIKE ? ESCAPE '\\')"]
        params += [motif_like(q)] * 3 + [motif_like(q)]
        if re.fullmatch(r'[0-9A-Fa-f]{4}-?[0-9A-Fa-f]{4}', q):
            sous += ['c.joueur_id LIKE ?', 'EXISTS (SELECT 1 FROM cadeaux_recus r WHERE r.cadeau_id=c.id AND r.joueur_id LIKE ?)']
            params += [hexa + '%'] * 2
        conds.append('(' + ' OR '.join(sous) + ')')
    where = ' AND '.join(conds)
    total = un(db, f'SELECT COUNT(*) FROM cadeaux c WHERE {where}', *params)
    lignes = db.execute(f"""SELECT c.*, a.identifiant AS auteur,
        (SELECT COUNT(*) FROM cadeaux_recus r WHERE r.cadeau_id=c.id) AS recus,
        (SELECT COUNT(*) FROM cadeaux_recus r WHERE r.cadeau_id=c.id AND r.ouvert_le IS NOT NULL) AS ouverts,
        (SELECT COUNT(*) FROM cadeaux_recus r WHERE r.cadeau_id=c.id AND r.ouvert_le IS NULL AND r.annule_le IS NULL) AS en_attente,
        (SELECT COUNT(*) FROM cadeaux_recus r WHERE r.cadeau_id=c.id AND r.annule_le IS NOT NULL) AS annules
        FROM cadeaux c LEFT JOIN admins a ON a.id=c.admin_id WHERE {where} ORDER BY c.id DESC LIMIT 100 OFFSET ?""",
                        params + [page_de(req) * 100]).fetchall()
    sortie = []
    noms = qui_lot(db, [l['joueur_id'] for l in lignes])
    for l in lignes:
        c = api.contenu_cadeau(l)
        c['joueur_qui'] = noms.get(l['joueur_id'])
        c.update({'cible': l['cible'], 'joueur_code': code_court(l['joueur_id']), 'code': api.formater_code(l['code']),
                  'max_utilisations': l['max_utilisations'], 'actif': l['actif'], 'expire_le': l['expire_le'], 'cree_le': l['cree_le'],
                  'recus': l['recus'], 'ouverts': l['ouverts'], 'en_attente': l['en_attente'], 'annules': l['annules'], 'auteur': l['auteur'],
                  'archive_le': l['archive_le']})
        sortie.append(c)
    return 200, {'cadeaux': sortie, 'total': total, 'page': page_de(req), 'joueurs': un(db, 'SELECT COUNT(*) FROM joueurs'), 'expediteur_defaut': api.EXPEDITEUR_DEFAUT,
                 'ouverts_retires': un(db, 'SELECT COUNT(*) FROM cadeaux WHERE archive_le IS NOT NULL')}


def admin_cadeau_livraisons(req, db, cid):
    session_admin(req, db, permission='cadeaux.voir')
    api.cadeau_existant(db, cid)
    brutes = db.execute("""SELECT r.*, p.pseudo FROM cadeaux_recus r LEFT JOIN profils p ON p.joueur_id=r.joueur_id
                  WHERE r.cadeau_id=? ORDER BY r.recu_le DESC LIMIT 300""", (cid,)).fetchall()
    noms = qui_lot(db, [l['joueur_id'] for l in brutes])
    lignes = [{'joueur': code_court(l['joueur_id']), 'pseudo': l['pseudo'], 'qui': noms.get(l['joueur_id']), 'recu_le': l['recu_le'], 'ouvert_le': l['ouvert_le'],
               'annule_le': l['annule_le'], 'remplace_par': l['remplace_par']} for l in brutes]
    return 200, {'livraisons': lignes}


def admin_cadeau_annuler(req, db, cid):
    """Retirer un cadeau PAS ENCORE OUVERT de la boîte d'un joueur (erreur d'envoi)."""
    s = session_admin(req, db, ecriture=True, permission='cadeaux.reparer')
    jid = joueur_par_code(db, req.json().get('joueur'))
    n = db.execute('UPDATE cadeaux_recus SET annule_le=? WHERE cadeau_id=? AND joueur_id=? AND ouvert_le IS NULL AND annule_le IS NULL',
                   (maintenant(), cid, jid)).rowcount
    if not n:
        raise Erreur(409, 'Rien à annuler : ce joueur l\'a déjà ouvert, ou ne l\'a pas reçu.')
    journaliser(db, s, f'cadeau #{cid} retiré de la boîte de {code_court(jid)}', 'cadeaux', 'joueur:' + jid, req=req)
    return 200, {'ok': True}


def admin_cadeau_renvoyer(req, db, cid):
    """Problème de réception : on envoie une COPIE au joueur (nouveau numéro ; l'ancienne livraison non ouverte est retirée)."""
    s = session_admin(req, db, ecriture=True, permission='cadeaux.reparer')
    d = req.json()
    jid = joueur_par_code(db, d.get('joueur'))
    c = db.execute('SELECT * FROM cadeaux WHERE id=?', (cid,)).fetchone()
    if not c:
        raise Erreur(404, 'Cadeau introuvable.')
    r = db.execute('SELECT * FROM cadeaux_recus WHERE cadeau_id=? AND joueur_id=?', (cid, jid)).fetchone()
    if r and r['ouvert_le']:
        exiger_confirmation(d, 'RENVOYER')  # il l'a déjà ouvert : renvoyer = le donner une 2e fois
    vendables = cles_vendables(db)
    objets = [o for o in charger_json(c['objets'], []) if o in vendables]
    t = maintenant()
    cur = db.execute("""INSERT INTO cadeaux(titre, message, pieces, objets, cible, joueur_id, actif, cree_le, admin_id, expediteur, origine, esprit)
        VALUES (?,?,?,?, 'joueur', ?, 1, ?, ?, ?, ?, ?)""", (c['titre'], c['message'], c['pieces'], json.dumps(objets), jid, t, s['admin_id'],
                                                            c['expediteur'], c['origine'], c['esprit']))
    if r and not r['ouvert_le']:
        db.execute('UPDATE cadeaux_recus SET annule_le=?, remplace_par=? WHERE cadeau_id=? AND joueur_id=?', (t, cur.lastrowid, cid, jid))
    journaliser(db, s, f'cadeau #{cid} renvoyé à {code_court(jid)} (copie #{cur.lastrowid})', 'cadeaux', 'joueur:' + jid, req=req)
    return 201, {'ok': True, 'id': cur.lastrowid}


def admin_cadeaux_problemes(req, db):
    session_admin(req, db, permission='cadeaux.voir')
    t = maintenant()
    vendables = cles_vendables(db)
    inconnus = []
    for l in db.execute('SELECT id, titre, objets FROM cadeaux WHERE actif=1'):
        manque = [o for o in charger_json(l['objets'], []) if o not in vendables]
        if manque:
            inconnus.append({'id': l['id'], 'titre': l['titre'], 'objets': manque})
    vieux = [{'cadeau': l['cadeau_id'], 'titre': l['titre'], 'joueur': code_court(l['joueur_id']), 'qui': qui(db, l['joueur_id']), 'recu_le': l['recu_le']}
             for l in db.execute("""SELECT r.*, c.titre FROM cadeaux_recus r JOIN cadeaux c ON c.id=r.cadeau_id
                 WHERE r.ouvert_le IS NULL AND r.annule_le IS NULL AND r.recu_le < ? ORDER BY r.recu_le LIMIT 100""", (t - 7 * 86400,))]
    expires = [{'cadeau': l['cadeau_id'], 'titre': l['titre'], 'joueur': code_court(l['joueur_id'])}
               for l in db.execute("""SELECT r.*, c.titre FROM cadeaux_recus r JOIN cadeaux c ON c.id=r.cadeau_id
                   WHERE r.ouvert_le IS NULL AND r.annule_le IS NULL AND (c.actif=0 OR (c.expire_le IS NOT NULL AND c.expire_le<=?)) LIMIT 100""", (t,))]
    doubles = un(db, """SELECT COUNT(*) FROM (SELECT cadeau_id, joueur_id, COUNT(*) n FROM cadeaux_recus GROUP BY cadeau_id, joueur_id HAVING n > 1)""")
    return 200, {'objets_inconnus': inconnus, 'non_ouverts_7j': vieux, 'expires_non_ouverts': expires, 'doubles_attributions': doubles,
                 'cargaisons_perdues': un(db, 'SELECT COUNT(*) FROM cargaisons WHERE reclame_par IS NULL AND expire_le<?', t)}


# ================================================================ admin : cosmétiques, collections, boutique, promotions
def admin_cosmetiques(req, db):
    session_admin(req, db, permission='cosmetiques.voir')
    q = req.query
    tous = tous_les_cosmetiques(db)
    total = len(tous)
    sel = tous
    if q.get('cat'):
        sel = [o for o in sel if o['cat'] == q['cat']]
    if q.get('rarete'):
        sel = [o for o in sel if o['rarete'] == q['rarete']]
    if q.get('collection'):
        sel = [o for o in sel if str(o.get('collection')) == q['collection']]
    statut = q.get('statut')
    if statut == 'nouveaux':
        sel = [o for o in sel if o['nouveau250']]
    elif statut == 'anciens':
        sel = [o for o in sel if not o['nouveau250'] and not o.get('ajout')]
    elif statut == 'manquants':
        sel = [o for o in sel if not o['livre']]
    elif statut == 'livres':
        sel = [o for o in sel if o['livre']]
    elif statut == 'hors_vente':
        sel = [o for o in sel if not o['en_vente']]
    elif statut == 'modifies':
        sel = [o for o in sel if o['modifie']]
    elif statut == 'ajouts':
        sel = [o for o in sel if o.get('ajout')]
    elif statut == 'collab_saison':  # les objets de la collab de la saison en cours (js/saison.js)
        rar = ((cat().get('saison') or {}).get('collab') or {}).get('rarete')
        sel = [o for o in sel if rar and o['rarete'] == rar and not o['archive']]
    elif statut == 'collab_finie':  # collabs des saisons passées : plus en vente, gardées par leurs possesseurs
        sel = [o for o in sel if o['archive']]
    if q.get('q'):
        m = nettoyer(q['q'], 40).lower()
        sel = [o for o in sel if m in o['nom'].lower() or m in o['id'] or m in (o.get('ref') or '').lower()]
    page = page_de(req)
    # contrôle des identifiants et des ressources
    vus, doublons = set(), []
    for o in tous:
        if o['cle'] in vus:
            doublons.append(o['cle'])
        vus.add(o['cle'])
    par_cat = {}
    for o in tous:
        c = par_cat.setdefault(o['cat'], {'total': 0, 'livres': 0, 'nouveaux': 0, 'nouveaux_livres': 0})
        c['total'] += 1
        c['livres'] += o['livre']
        c['nouveaux'] += o['nouveau250']
        c['nouveaux_livres'] += o['nouveau250'] and o['livre']
    utilises = {(o.get('fichier'), o.get('objet')) for o in tous if o.get('objet')}
    libres = [r for r in cat().get('ressources', []) if (r['fichier'], r['objet']) not in utilises]
    coll = api.lire_reglage(db, 'collections') or {}
    collections = []
    for c in cat().get('collections', []):
        membres = [o for o in tous if o.get('collection') == c['n']]
        r = coll.get(str(c['n']), {})
        collections.append({'n': c['n'], 'nom_origine': c['nom'], 'nom': r.get('nom') or c['nom'], 'visible': r.get('visible', True),
                            'objets': len(membres), 'livres': sum(1 for o in membres if o['livre'])})
    return 200, {'total': total, 'trouves': len(sel), 'page': page, 'cosmetiques': sel[page * 60:(page + 1) * 60],
                 'controle': {'doublons': doublons, 'par_categorie': par_cat, 'manquants': sum(1 for o in tous if not o['livre']),
                              'ressources_libres': libres},
                 'categories': cat().get('categories', []), 'raretes': cat().get('raretes', {}), 'collections': collections,
                 'saison': saison_courte()}


def admin_cosmetique_modifier(req, db):
    s = session_admin(req, db, ecriture=True, permission='cosmetiques.modifier')
    d = req.json()
    cle = str(d.get('cle') or '')
    tous = {o['cle']: o for o in tous_les_cosmetiques(db)}
    if cle not in tous:
        raise Erreur(404, 'Cosmétique inconnu.')
    o = tous[cle]
    avant = db.execute('SELECT * FROM cosmetiques_reglages WHERE cle=?', (cle,)).fetchone()
    avant = dict(avant) if avant else {}
    r = dict(avant) or {'cle': cle}
    if 'nom' in d:
        nom = nettoyer(d['nom'], 40)
        r['nom'] = nom if nom and nom != o['nom_origine'] else None
    if 'description' in d:
        r['description'] = nettoyer(d['description'], 200) or None
    if 'rarete' in d:
        if d['rarete'] and d['rarete'] not in cat().get('raretes', {}):
            raise Erreur(400, 'Rareté inconnue.')
        # Passe : un objet du Passe Royal ou des tournois garde sa rareté (sinon le jeu pourrait le vendre), et aucun autre ne la prend
        if d['rarete'] and d['rarete'] != o['rarete_origine'] and (o['rarete_origine'] in RARETES_EXCLUSIVES or d['rarete'] in RARETES_EXCLUSIVES):
            raise Erreur(409, 'Rareté réservée : les objets du Passe Royal et des tournois gardent leur rareté, et aucun autre objet ne peut la prendre.')
        r['rarete'] = d['rarete'] if d['rarete'] and d['rarete'] != o['rarete_origine'] else None
    if 'prix' in d:
        r['prix'] = None if d['prix'] in (None, '') else entier(d['prix'], 0, 100000)
    if 'en_vente' in d:
        if d['en_vente'] and not o['livre']:
            raise Erreur(409, 'Ce cosmétique n\'a pas encore de modèle : il ne peut pas être mis en vente.')
        if d['en_vente'] and o.get('archive'):
            raise Erreur(409, 'Collab terminée : cet objet ne peut plus être mis en vente (ceux qui l\'ont le gardent, on peut encore l\'offrir en cadeau).')
        if d['en_vente'] and o.get('exclusif') in RARETES_EXCLUSIVES:  # Passe
            raise Erreur(409, 'Exclusif du Passe Royal ou des tournois : cet objet ne se vend jamais (il se gagne seulement en jouant).')
        if d['en_vente'] and o.get('exclusif'):
            raise Erreur(409, 'Exclusif du calendrier de Noël : cet objet ne se vend jamais (on peut encore l\'offrir en cadeau).')
        r['en_vente'] = None if d['en_vente'] is None else (1 if d['en_vente'] else 0)
    if 'collection' in d:
        r['collection'] = None if d['collection'] in (None, '') else entier(d['collection'], 1, 999)
    db.execute("""INSERT OR REPLACE INTO cosmetiques_reglages(cle, nom, description, rarete, prix, en_vente, collection, maj_le, maj_par)
        VALUES (?,?,?,?,?,?,?,?,?)""", (cle, r.get('nom'), r.get('description'), r.get('rarete'), r.get('prix'), r.get('en_vente'),
                                        r.get('collection'), maintenant(), s['admin_id']))
    journaliser(db, s, f'cosmétique {cle} modifié', 'cosmetiques', 'cosmetique:' + cle,
                {'avant': {k: avant.get(k) for k in ('nom', 'description', 'rarete', 'prix', 'en_vente', 'collection')},
                 'apres': {k: r.get(k) for k in ('nom', 'description', 'rarete', 'prix', 'en_vente', 'collection')}}, req=req)
    return 200, {'ok': True}


def slug(texte):
    import unicodedata
    t = texte.replace('œ', 'oe').replace('Œ', 'oe').replace('æ', 'ae')
    t = unicodedata.normalize('NFKD', t).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '_', t).strip('_')[:40]


def admin_cosmetique_ajouter(req, db):
    """Nouvel article de boutique pour un modèle LIVRÉ et pas encore utilisé (jamais d'objet sans ressource)."""
    s = session_admin(req, db, ecriture=True, permission='cosmetiques.modifier')
    d = req.json()
    nom = nettoyer(d.get('nom'), 40)
    if len(nom) < 2:
        raise Erreur(400, 'Donne un nom.')
    rarete = d.get('rarete')
    if rarete not in cat().get('raretes', {}):
        raise Erreur(400, 'Rareté inconnue.')
    if rarete in RARETES_EXCLUSIVES:  # Passe : un article de boutique ne prend jamais la rareté du Passe Royal ou des tournois
        raise Erreur(409, 'Rareté réservée au Passe Royal et aux tournois : choisis une autre rareté.')
    tous = tous_les_cosmetiques(db)
    utilises = {(o.get('fichier'), o.get('objet')) for o in tous if o.get('objet')}
    res = next((r for r in cat().get('ressources', []) if r['objet'] == d.get('objet') and r['fichier'] == d.get('fichier')), None)
    if not res:
        raise Erreur(400, 'Choisis un modèle livré par la session modélisation.')
    if (res['fichier'], res['objet']) in utilises:
        raise Erreur(409, 'Ce modèle est déjà utilisé par un autre cosmétique.')
    id_ = slug(nom)
    cle = res['categorie'] + ':' + id_
    if not id_ or any(o['cle'] == cle for o in tous):
        raise Erreur(409, 'Un cosmétique a déjà ce nom dans cette catégorie.')
    db.execute("""INSERT INTO cosmetiques_ajouts(cle, cat, id, nom, description, rarete, prix, fichier, objet, actif, cree_le, cree_par)
        VALUES (?,?,?,?,?,?,?,?,?,1,?,?)""", (cle, res['categorie'], id_, nom, nettoyer(d.get('description'), 200), rarete,
                                              None if d.get('prix') in (None, '') else entier(d.get('prix'), 0, 100000),
                                              res['fichier'], res['objet'], maintenant(), s['admin_id']))
    journaliser(db, s, f'cosmétique ajouté : {cle}', 'cosmetiques', 'cosmetique:' + cle, {'modele': res}, req=req)
    return 201, {'ok': True, 'cle': cle}


def admin_cosmetique_ajout_actif(req, db):
    s = session_admin(req, db, ecriture=True, permission='cosmetiques.modifier')
    d = req.json()
    n = db.execute('UPDATE cosmetiques_ajouts SET actif=? WHERE cle=?', (1 if d.get('actif') else 0, str(d.get('cle') or ''))).rowcount
    if not n:
        raise Erreur(404, 'Ajout introuvable.')
    journaliser(db, s, f"cosmétique ajouté {d.get('cle')} " + ('activé' if d.get('actif') else 'désactivé'), 'cosmetiques', 'cosmetique:' + str(d.get('cle')), req=req)
    return 200, {'ok': True}


def admin_collection(req, db):
    s = session_admin(req, db, ecriture=True, permission='cosmetiques.modifier')
    d = req.json()
    n = entier(d.get('n'), 1, 999, 0)
    if not any(c['n'] == n for c in cat().get('collections', [])):
        raise Erreur(404, 'Collection inconnue.')
    coll = api.lire_reglage(db, 'collections') or {}
    avant = coll.get(str(n), {})
    coll[str(n)] = {'nom': nettoyer(d.get('nom'), 40) or None, 'visible': bool(d.get('visible', True))}
    api.ecrire_reglage(db, 'collections', coll)
    journaliser(db, s, f'collection n°{n} modifiée', 'cosmetiques', f'collection:{n}', {'avant': avant, 'apres': coll[str(n)]}, req=req)
    return 200, {'ok': True}


def admin_boutique(req, db):
    session_admin(req, db, permission='cosmetiques.voir')
    t = maintenant()
    promos = []
    for l in db.execute('SELECT p.*, a.identifiant FROM promotions p LEFT JOIN admins a ON a.id=p.cree_par ORDER BY p.id DESC LIMIT 100'):
        e = dict(l)
        e['cible_valeurs'] = charger_json(e['cible_valeurs'], [])
        e['en_cours'] = bool(l['actif'] and l['debut'] <= t < l['fin'])
        promos.append(e)
    historique = [{'cree_le': l['cree_le'], 'action': l['action'], 'par': l['identifiant']} for l in db.execute(
        """SELECT j.*, a.identifiant FROM journal j LEFT JOIN admins a ON a.id=j.admin_id
        WHERE j.categorie IN ('boutique','cosmetiques') ORDER BY j.id DESC LIMIT 60""")]
    return 200, {'rotation': api.lire_reglage(db, 'boutique') or {}, 'promotions': promos, 'cibles': CIBLES_PROMO, 'historique': historique}


def admin_boutique_modifier(req, db):
    s = session_admin(req, db, ecriture=True, permission='boutique.modifier')
    d = req.json()
    avant = api.lire_reglage(db, 'boutique') or {}
    vendables = cles_vendables(db)
    epingles = [c for c in (d.get('epingles') or []) if isinstance(c, str) and c in vendables][:4]
    retires = [c for c in (d.get('retires') or []) if isinstance(c, str) and c in vendables][:200]
    nouveau = {'vedettes': entier(d.get('vedettes'), 1, 4, 2), 'quotidiens': entier(d.get('quotidiens'), 4, 16, 8),
               'epingles': epingles, 'retires': retires, 'melange': entier(d.get('melange'), 0, 10 ** 6, 0),
               'nouveautes_jours': entier(d.get('nouveautes_jours'), 0, 60, 14)}
    api.ecrire_reglage(db, 'boutique', nouveau)
    journaliser(db, s, 'rotation de la boutique modifiée', 'boutique', 'boutique', {'avant': avant, 'apres': nouveau}, req=req)
    return 200, {'ok': True, 'rotation': nouveau}


def lire_promo(db, d):
    nom = nettoyer(d.get('nom'), 40)
    if len(nom) < 2:
        raise Erreur(400, 'Donne un nom à la promotion.')
    reduction = entier(d.get('reduction'), 0, 100, 0)
    if not 5 <= reduction <= 90:
        raise Erreur(400, 'Réduction : entre 5 % et 90 %.')
    cible = d.get('cible_type')
    if cible not in CIBLES_PROMO:
        raise Erreur(400, 'Choisis sur quoi porte la promotion.')
    valeurs = [str(v)[:60] for v in (d.get('cible_valeurs') or [])][:100]
    if cible == 'categorie' and not all(v in {c['id'] for c in cat().get('categories', [])} for v in valeurs):
        raise Erreur(400, 'Catégorie inconnue.')
    if cible == 'rarete' and not all(v in cat().get('raretes', {}) for v in valeurs):
        raise Erreur(400, 'Rareté inconnue.')
    if cible == 'objets' and not all(v in cles_vendables(db) for v in valeurs):
        raise Erreur(400, 'Objet inconnu ou pas encore livré.')
    if cible != 'tout' and not valeurs:
        raise Erreur(400, 'Choisis au moins une valeur.')
    debut, fin = entier(d.get('debut'), 0, 2 ** 31), entier(d.get('fin'), 0, 2 ** 31)
    if not debut or fin <= debut or fin - debut > 60 * 86400:
        raise Erreur(400, 'Dates invalides (60 jours maximum).')
    return nom, reduction, cible, valeurs, debut, fin


def admin_promo_creer(req, db):
    s = session_admin(req, db, ecriture=True, permission='boutique.modifier')
    nom, reduction, cible, valeurs, debut, fin = lire_promo(db, req.json())
    cur = db.execute('INSERT INTO promotions(nom, reduction, cible_type, cible_valeurs, debut, fin, actif, cree_le, cree_par) VALUES (?,?,?,?,?,?,1,?,?)',
                     (nom, reduction, cible, json.dumps(valeurs), debut, fin, maintenant(), s['admin_id']))
    journaliser(db, s, f'promotion « {nom} » (-{reduction} %) créée', 'boutique', f'promotion:{cur.lastrowid}',
                {'cible': cible, 'valeurs': valeurs, 'debut': debut, 'fin': fin}, req=req)
    return 201, {'ok': True, 'id': cur.lastrowid}


def admin_promo_modifier(req, db, pid):
    s = session_admin(req, db, ecriture=True, permission='boutique.modifier')
    d = req.json()
    if not db.execute('SELECT 1 FROM promotions WHERE id=?', (pid,)).fetchone():
        raise Erreur(404, 'Promotion introuvable.')
    if set(d) - {'actif'}:
        nom, reduction, cible, valeurs, debut, fin = lire_promo(db, d)
        db.execute('UPDATE promotions SET nom=?, reduction=?, cible_type=?, cible_valeurs=?, debut=?, fin=? WHERE id=?',
                   (nom, reduction, cible, json.dumps(valeurs), debut, fin, pid))
    if 'actif' in d:
        db.execute('UPDATE promotions SET actif=? WHERE id=?', (1 if d['actif'] else 0, pid))
    journaliser(db, s, f'promotion #{pid} modifiée', 'boutique', f'promotion:{pid}', d, req=req)
    return 200, {'ok': True}


def admin_promo_supprimer(req, db, pid):
    s = session_admin(req, db, ecriture=True, permission='boutique.modifier')
    if not db.execute('DELETE FROM promotions WHERE id=?', (pid,)).rowcount:
        raise Erreur(404, 'Promotion introuvable.')
    journaliser(db, s, f'promotion #{pid} supprimée', 'boutique', f'promotion:{pid}', req=req)
    return 200, {'ok': True}


# ================================================================ admin : esprits
def admin_esprits(req, db):
    session_admin(req, db, permission='esprits.voir')
    reg = reglages_esprits(db)
    stats = {}
    for l in db.execute('SELECT type, rarete, COUNT(*) n FROM esprits_obtenus GROUP BY type, rarete'):
        stats.setdefault(l['type'], {})[l['rarete']] = l['n']
    joueurs = {l['type']: l['n'] for l in db.execute('SELECT type, COUNT(DISTINCT joueur_id) n FROM esprits_obtenus GROUP BY type')}
    poids = poids_raretes(db)
    total_poids = sum(poids.values()) or 1
    esprits = []
    for t, defn in esprits_jeu().items():
        r = reg.get(t, {})
        esprits.append({'type': t, **defn, 'actif': r.get('actif', True), 'poids': r.get('poids', 10), 'description_admin': r.get('description'),
                        'obtenus': stats.get(t, {}), 'joueurs': joueurs.get(t, 0)})
    total_types = sum(e['poids'] for e in esprits if e['actif']) or 1
    for e in esprits:
        e['chance_cargaison'] = round(100 * e['poids'] / total_types, 1) if e['actif'] else 0
    return 200, {'esprits': esprits, 'raretes': RARETES_ESPRIT, 'poids_raretes': poids,
                 'chances_raretes': {k: round(100 * v / total_poids, 1) for k, v in poids.items()},
                 'total_obtenus': un(db, 'SELECT COUNT(*) FROM esprits_obtenus')}


def admin_esprits_modifier(req, db):
    s = session_admin(req, db, ecriture=True, permission='esprits.modifier')
    d = req.json()
    if isinstance(d.get('poids_raretes'), dict):
        poids = {k: entier(d['poids_raretes'].get(k), 0, 1000) for k in RARETES_ESPRIT}
        if not sum(poids.values()):
            raise Erreur(400, 'Il faut au moins une rareté possible.')
        avant = poids_raretes(db)
        api.ecrire_reglage(db, 'esprits_raretes', poids)
        journaliser(db, s, 'chances des raretés d\'esprits modifiées', 'esprits', 'esprits:raretes', {'avant': avant, 'apres': poids}, req=req)
    type_ = d.get('type')
    if type_ is not None:
        if type_ not in esprits_jeu():
            raise Erreur(404, 'Esprit inconnu.')
        actuel = reglages_esprits(db)[type_]
        actif = bool(d.get('actif', actuel['actif']))
        if not actif and not any(v['actif'] for k, v in reglages_esprits(db).items() if k != type_):
            raise Erreur(409, 'Il faut garder au moins un esprit disponible.')
        nouveau = {'actif': actif, 'poids': entier(d.get('poids', actuel['poids']), 0, 1000, 10),
                   'description': nettoyer(d['description'], 300) or None if 'description' in d else actuel['description']}
        db.execute('INSERT OR REPLACE INTO esprits_reglages(type, actif, poids, description, maj_le, maj_par) VALUES (?,?,?,?,?,?)',
                   (type_, 1 if nouveau['actif'] else 0, nouveau['poids'], nouveau['description'], maintenant(), s['admin_id']))
        journaliser(db, s, f'esprit « {type_} » modifié', 'esprits', 'esprit:' + type_, {'avant': actuel, 'apres': nouveau}, req=req)
    return 200, {'ok': True}


# ================================================================ programme du jour (mini-événements automatiques)
# Chaque jour, à heures fixes (heure de Paris), un mini-événement d'une heure, tiré au sort par la date : le même
# pour tout le monde, sans que personne ait à le créer. L'admin choisit les heures, la durée et les sortes d'événements.
PROGRAMME_DEFAUT = {'actif': True, 'heures': ['12:30', '17:30', '20:00'], 'duree': 60, 'types': ['pieces', 'cargaison', 'fete', 'mode']}
TYPES_PROGRAMME = {
    'pieces': {'nom': 'Heure dorée', 'icone': '🪙', 'texte': 'Pièces × 2 à la fin de chaque partie'},
    'cargaison': {'nom': 'Cargaison surprise', 'icone': '📦', 'texte': 'Une cargaison tombe dans chaque partie'},
    'fete': {'nom': 'Butin de fête', 'icone': '🎉', 'texte': "Du butin rare partout sur l'île"},
    'mode': {'nom': 'Mode vedette', 'icone': '🎯', 'texte': 'XP × 2 dans le mode du moment'},
}
# Modes : seulement des modes ouverts à TOUS les joueurs. Jamais un mode réservé au staff (Rouges contre Bleus, voir
# MODES_RESERVES plus bas) ni Bataille Flocon : le « mode vedette » serait proposé à des joueurs qui ne peuvent pas y jouer.
MODES_VEDETTES = {'br': 'Battle Royale', 'solo': 'Solo', 'duo': 'Duo', 'trio': 'Trio', 'escouade': 'Escouade',
                  'eclair': 'Éclair', 'melee': 'Mêlée', 'tireurs': "Tireurs d'élite", 'lune': 'Lune'}
RE_HEURE = re.compile(r'([01]\d|2[0-3]):([0-5]\d)')


def decalage_paris(t):
    """Secondes à ajouter à l'heure universelle pour avoir l'heure de Paris (été : dernier dimanche de mars → d'octobre)."""
    an = time.gmtime(t).tm_year

    def dernier_dimanche(mois):
        d = calendar.timegm((an, mois, 31, 1, 0, 0))
        return d - ((time.gmtime(d).tm_wday + 1) % 7) * 86400
    return 7200 if dernier_dimanche(3) <= t < dernier_dimanche(10) else 3600


def reglage_programme(db):
    r = dict(PROGRAMME_DEFAUT)
    r.update({k: v for k, v in (api.lire_reglage(db, 'programme') or {}).items() if k in PROGRAMME_DEFAUT})
    return r


def programme_du_jour(db, t=None, jours=2):
    """Les mini-événements d'aujourd'hui et de demain, dans l'ordre. Rien si le programme est éteint."""
    cfg = reglage_programme(db)
    if not cfg['actif'] or not cfg['heures'] or not cfg['types']:
        return []
    t = maintenant() if t is None else t
    res = []
    for k in range(jours):
        midi = t + k * 86400
        dec = decalage_paris(midi)
        jour = (midi + dec) // 86400               # numéro du jour, à Paris
        minuit = jour * 86400 - dec
        tirage = random.Random(f'natx-programme-{jour}')
        types = [x for x in cfg['types'] if x in TYPES_PROGRAMME]
        tirage.shuffle(types)
        for i, hm in enumerate(sorted(cfg['heures'])):
            h, m = (int(x) for x in hm.split(':'))
            type_ = types[i % len(types)]
            debut = minuit + h * 3600 + m * 60
            ev = {'type': type_, 'debut': debut, 'fin': debut + cfg['duree'] * 60, **TYPES_PROGRAMME[type_]}
            if type_ == 'mode':
                ev['mode'] = tirage.choice(sorted(MODES_VEDETTES))
                ev['texte'] = f"XP × 2 en mode {MODES_VEDETTES[ev['mode']]}"
            res.append(ev)
    return res


def evenement_programme(db, type_, t=None):
    """Le mini-événement de cette sorte en cours en ce moment (ou None)."""
    t = maintenant() if t is None else t
    return next((e for e in programme_du_jour(db, t) if e['type'] == type_ and e['debut'] <= t < e['fin']), None)


def admin_programme(req, db):
    session_admin(req, db, permission='evenements.voir')
    return 200, {'reglage': reglage_programme(db), 'defaut': PROGRAMME_DEFAUT, 'types': TYPES_PROGRAMME,
                 'programme': programme_du_jour(db), 'maintenant': maintenant()}


def admin_programme_modifier(req, db):
    s = session_admin(req, db, ecriture=True, permission='evenements.modifier')
    d = req.json()
    avant = reglage_programme(db)
    heures = sorted({str(h).strip() for h in (d.get('heures') if isinstance(d.get('heures'), list) else [])})
    if len(heures) > 6 or any(not RE_HEURE.fullmatch(h) for h in heures):
        raise Erreur(400, 'Heures invalides : 6 au plus, écrites comme 17:30.')
    duree = entier(d.get('duree'), 15, 180, 60)
    minutes = [int(h[:2]) * 60 + int(h[3:]) for h in heures]
    if any(b - a < duree for a, b in zip(minutes, minutes[1:])) or (len(minutes) > 1 and minutes[0] + 1440 - minutes[-1] < duree):
        raise Erreur(400, 'Deux événements se chevauchent : écarte les heures ou raccourcis la durée.')
    types = [x for x in TYPES_PROGRAMME if x in (d.get('types') if isinstance(d.get('types'), list) else [])]
    actif = bool(d.get('actif'))
    if actif and (not heures or not types):
        raise Erreur(400, 'Pour allumer le programme, il faut au moins une heure et une sorte d\'événement.')
    apres = {'actif': actif, 'heures': heures, 'duree': duree, 'types': types}
    api.ecrire_reglage(db, 'programme', apres)
    journaliser(db, s, 'programme du jour ' + ('allumé' if actif else 'éteint') + f" ({len(heures)} événement(s) par jour)", 'evenements', 'programme',
                {'avant': avant, 'apres': apres}, req=req)
    return 200, {'ok': True, 'reglage': apres, 'programme': programme_du_jour(db)}


# ================================================================ admin : événements et cargaisons
def lire_evenement(db, d):
    nom = nettoyer(d.get('nom'), 60)
    if len(nom) < 2:
        raise Erreur(400, 'Donne un nom à l\'événement.')
    debut, fin = entier(d.get('debut'), 0, 2 ** 31), entier(d.get('fin'), 0, 2 ** 31)
    if not debut or fin <= debut or fin - debut > 120 * 86400:
        raise Erreur(400, 'Dates invalides (120 jours maximum).')
    c = d.get('config') if isinstance(d.get('config'), dict) else {}
    cfg = {'delai_min': entier(c.get('delai_min'), 30, 1500, 90), 'delai_max': entier(c.get('delai_max'), 30, 1500, 210),
           'max_par_partie': entier(c.get('max_par_partie'), 1, 3, 1), 'joueurs_min': entier(c.get('joueurs_min'), 1, 100, 1),
           'pieces_min': entier(c.get('pieces_min'), 0, 5000, 100), 'pieces_max': entier(c.get('pieces_max'), 0, 5000, 300),
           'proba_objet': entier(c.get('proba_objet'), 0, 100, 15)}
    if cfg['delai_max'] < cfg['delai_min']:
        raise Erreur(400, 'La période d\'apparition doit aller du plus petit au plus grand délai.')
    if cfg['pieces_max'] < cfg['pieces_min']:
        raise Erreur(400, 'Pièces : le maximum doit être plus grand que le minimum.')
    vendables = cles_vendables(db)
    objets = [o for o in (c.get('objets') or []) if isinstance(o, str)][:100]
    if any(o not in vendables for o in objets):
        raise Erreur(400, 'Un objet de récompense n\'existe pas (ou pas encore) dans le jeu.')
    cfg['objets'] = objets
    if isinstance(c.get('raretes'), dict):
        poids = {k: entier(c['raretes'].get(k), 0, 1000) for k in RARETES_ESPRIT}
        if sum(poids.values()):
            cfg['raretes'] = poids
    return nom, nettoyer(d.get('description'), 300), debut, fin, 1 if d.get('actif', True) else 0, cfg


def admin_evenements(req, db):
    session_admin(req, db, permission='evenements.voir')
    t = maintenant()
    evs = []
    for l in db.execute('SELECT e.*, a.identifiant FROM evenements e LEFT JOIN admins a ON a.id=e.cree_par ORDER BY e.debut DESC LIMIT 100'):
        e = dict(l)
        e['config'] = config_cargaison(l)
        e['etat'] = 'en cours' if l['actif'] and l['debut'] <= t < l['fin'] else 'programmé' if l['actif'] and l['debut'] > t else \
            'terminé' if l['fin'] <= t else 'désactivé'
        e['tirages'] = un(db, 'SELECT COUNT(*) FROM cargaisons WHERE evenement_id=?', l['id'])
        e['reclames'] = un(db, 'SELECT COUNT(*) FROM cargaisons WHERE evenement_id=? AND reclame_par IS NOT NULL', l['id'])
        e['par_esprit'] = {}
        for c in db.execute('SELECT recompense FROM cargaisons WHERE evenement_id=? AND reclame_par IS NOT NULL', (l['id'],)):
            r = charger_json(c['recompense'], {})
            e['par_esprit'][r.get('esprit', '?')] = e['par_esprit'].get(r.get('esprit', '?'), 0) + 1
        evs.append(e)
    return 200, {'evenements': evs, 'config_defaut': CONFIG_CARGAISON, 'poids_raretes': poids_raretes(db), 'raretes': RARETES_ESPRIT}


def admin_evenement_creer(req, db):
    s = session_admin(req, db, ecriture=True, permission='evenements.modifier')
    nom, desc, debut, fin, actif, cfg = lire_evenement(db, req.json())
    cur = db.execute("""INSERT INTO evenements(type, nom, description, debut, fin, actif, config, cree_le, cree_par, maj_le)
        VALUES ('cargaison',?,?,?,?,?,?,?,?,?)""", (nom, desc, debut, fin, actif, json.dumps(cfg), maintenant(), s['admin_id'], maintenant()))
    journaliser(db, s, f'événement « {nom} » créé', 'evenements', f'evenement:{cur.lastrowid}', {'debut': debut, 'fin': fin, 'config': cfg}, req=req)
    return 201, {'ok': True, 'id': cur.lastrowid}


def admin_evenement_modifier(req, db, eid):
    s = session_admin(req, db, ecriture=True, permission='evenements.modifier')
    d = req.json()
    l = db.execute('SELECT * FROM evenements WHERE id=?', (eid,)).fetchone()
    if not l:
        raise Erreur(404, 'Événement introuvable.')
    if set(d) == {'actif'}:
        db.execute('UPDATE evenements SET actif=?, maj_le=? WHERE id=?', (1 if d['actif'] else 0, maintenant(), eid))
        journaliser(db, s, f"événement « {l['nom']} » " + ('activé' if d['actif'] else 'désactivé'), 'evenements', f'evenement:{eid}', req=req)
        return 200, {'ok': True}
    nom, desc, debut, fin, actif, cfg = lire_evenement(db, d)
    db.execute('UPDATE evenements SET nom=?, description=?, debut=?, fin=?, actif=?, config=?, maj_le=? WHERE id=?',
               (nom, desc, debut, fin, actif, json.dumps(cfg), maintenant(), eid))
    journaliser(db, s, f'événement « {nom} » modifié', 'evenements', f'evenement:{eid}',
                {'avant': {'debut': l['debut'], 'fin': l['fin'], 'config': charger_json(l['config'], {})}, 'apres': {'debut': debut, 'fin': fin, 'config': cfg}}, req=req)
    return 200, {'ok': True}


def admin_evenement_supprimer(req, db, eid):
    s = session_admin(req, db, ecriture=True, permission='evenements.modifier')
    exiger_confirmation(req.json())
    l = db.execute('SELECT * FROM evenements WHERE id=?', (eid,)).fetchone()
    if not l:
        raise Erreur(404, 'Événement introuvable.')
    if un(db, 'SELECT COUNT(*) FROM cargaisons WHERE evenement_id=?', eid):
        raise Erreur(409, 'Cet événement a déjà un historique de cargaisons : désactive-le au lieu de le supprimer.')
    db.execute('DELETE FROM evenements WHERE id=?', (eid,))
    journaliser(db, s, f"événement « {l['nom']} » supprimé", 'evenements', f'evenement:{eid}', req=req)
    return 200, {'ok': True}


def admin_cargaisons(req, db):
    session_admin(req, db, permission='evenements.voir')
    conds, params = ['1=1'], []
    if req.query.get('evenement'):
        conds.append('evenement_id=?'); params.append(entier(req.query['evenement'], 0, 2 ** 31))
    lignes = []
    for l in db.execute(f"SELECT * FROM cargaisons WHERE {' AND '.join(conds)} ORDER BY cree_le DESC LIMIT 100 OFFSET ?", params + [page_de(req) * 100]):
        lignes.append({'id': l['id'], 'evenement_id': l['evenement_id'], 'partie_id': l['partie_id'], 'hote': code_court(l['hote_id']),
                       'hote_qui': qui(db, l['hote_id']), 'reclame_qui': qui(db, l['reclame_par']) if l['reclame_par'] else None,
                       'cree_le': l['cree_le'], 'recompense': charger_json(l['recompense'], {}),
                       'reclame_par': code_court(l['reclame_par']) if l['reclame_par'] else None, 'reclame_le': l['reclame_le'],
                       'etat': 'ouverte' if l['reclame_par'] else ('perdue' if l['expire_le'] < maintenant() else 'en jeu')})
    return 200, {'cargaisons': lignes}


# ================================================================ Noël Givré (event du 20/12/2026 au 03/01/2027)
# Plan : docs/PLAN-EVENT-NOEL.md § 6. Le SERVEUR décide de tout ce qui donne quelque chose : l'heure (la sienne, jamais celle
# du joueur), les cases du calendrier de l'Avent (une seule fois par joueur et par case : c'est la clé primaire de la table qui
# le garantit, même avec deux demandes en même temps), les récompenses (tirées ici) et les éclats (ajoutés ici). Le jeu
# (js/noel.js, js/noel_catalogue.js) n'en garde qu'un APERÇU, pour l'affichage.
# Tout est ici, dans gestion.py : deployer.sh n'envoie que api.py, gestion.py, robot.py et wsgi.py (+ cle_transition.py).
# Compatibilité avec cle_transition.py (transition de clé de décembre 2026) : au chargement, il remplace api.joueur_obligatoire,
# api.joueur_du_jeton et api.hacher_ip. Le joueur est donc TOUJOURS reconnu par api.joueur_obligatoire, cherché dans le module
# api au moment de la demande (jamais une copie gardée au chargement) ; req.ip_hash ne sert qu'aux limites (jamais rangé) ;
# aucune nouvelle signature avec la clé secrète. Les cases sont rangées par joueur_id : un joueur à qui la transition rend son
# identifiant retrouve ses cases.
# Interrupteur de l'admin : réglage « noel » de reglages_jeu = {"mode": "auto" | "on" | "off"} (absent ou inconnu = auto).
#   auto = allumé du 20/12 00:00 au 03/01 23:59:59 (heure de Paris) ; on = tout allumé même hors des dates (pour essayer avant),
#   SAUF le calendrier, qui suit toujours les vraies dates (jamais une case en avance) ; off = tout éteint, calendrier compris.
# Attention aux messages d'erreur : jamais le mot « invalide » hors du 401 du jeton (js/retours.js, avecJeton, ferait oublier
# son identité au joueur).
def heure_paris(an, mois, jour, h=0, mi=0, s=0):
    """Une date et une heure « sur la pendule de Paris » → secondes depuis 1970 (heure universelle)."""
    t = calendar.timegm((an, mois, jour, h, mi, s))
    return t - decalage_paris(t - 3600)


NOEL_NOM = 'Noël Givré'
# « c fini noël » (le propriétaire, 26/12/2026) : Noël Givré est DÉBRANCHÉ du serveur. Le code reste ici pour l'an prochain, mais
# tant que NOEL_BRANCHE vaut False : l'interrupteur vaut toujours « Forcé éteint », GET /api/jeu ne parle plus de Noël, et
# les routes /api/noel/* et /api/admin/noel n'existent pas (404) : personne ne peut ouvrir une case du calendrier, même
# depuis la console, et le panel n'a plus de page « Noël Givré » (admin.js). Pour le rallumer : True ici ET dans admin.js.
NOEL_BRANCHE = False
NOEL_JOURS = (20, 21, 22, 23, 24, 25)
NOEL_OUVERTURES = {j: heure_paris(2026, 12, j) for j in NOEL_JOURS}  # 20/12 00:00 = 1797721200 … 25/12 00:00 = 1798153200
NOEL_DEBUT = NOEL_OUVERTURES[20]
NOEL_JOUR_J = NOEL_OUVERTURES[25]                # la case du 25 (le gros cadeau) et la fin du compte à rebours du jeu
NOEL_FIN = heure_paris(2027, 1, 3, 23, 59, 59)   # 03/01/2027 23:59:59 = 1799017199 : la dernière seconde compte encore
MODES_NOEL = {'auto': 'Automatique', 'on': 'Forcé allumé', 'off': 'Forcé éteint'}
# Les 10 cosmétiques (mêmes clés que js/noel_catalogue.js et que les lignes L(...) de js/boutique.js) : nom, prix en pièces.
# Pas de prix = jamais vendu : les 2 exclusifs du calendrier, offerts par la case du 20 et par celle du 25.
NOEL_OBJETS = {
    'chapeau:bonnet_givre': ('Bonnet Givré', None),
    'chapeau:couronne_de_houx': ('Couronne de Houx', 900),
    'chapeau:bois_givres': ('Bois Givrés', 1200),
    'dos:hotte_a_cadeaux': ('Hotte à Cadeaux', 1000),
    'dos:sapin_voyageur': ('Sapin Voyageur', 1300),
    'dos:ailes_de_givre': ('Ailes de Givre', 1400),
    'pioche:sucre_d_orge': ("Pioche Sucre d'Orge", 800),
    'pioche:pain_d_epices': ("Pioche Pain d'Épices", 900),
    'deltaplane:paquet_volant': ('Paquet Volant', 1100),
    'deltaplane:aurore_givree': ('Aurore Givrée', None),
}
NOEL_EXCLUSIFS = {20: 'chapeau:bonnet_givre', 25: 'deltaplane:aurore_givree'}
NOEL_BOUTIQUE = tuple(c for c, (_, prix) in NOEL_OBJETS.items() if prix is not None)  # les 8 de la Boutique de Noël
# § 6.5 : contenu des cases. « fixe » est toujours donné ; « tirage » = UN SEUL des choix (chances sur 100, total 100).
# pieces / eclats : un nombre, ou (min, max, pas). « objet » : un objet de la Boutique de Noël que le joueur n'a pas encore ;
# s'il les a tous, ou dans le doute (profil inconnu), les pièces de « secours » À LA PLACE de l'objet (le 24 : 1000 🪙 à la
# place de l'objet, en plus des 500 🪙 de la case, comme l'aperçu de js/noel_catalogue.js).
NOEL_CASES = {
    20: {'fixe': {'objets': ('chapeau:bonnet_givre',), 'pieces': 200}, 'tirage': ()},
    21: {'fixe': {}, 'tirage': ((60, {'pieces': (300, 500, 50)}), (40, {'eclats': (60, 100, 10)}))},
    22: {'fixe': {}, 'tirage': ((50, {'pieces': (400, 600, 50)}), (30, {'eclats': (80, 120, 10)}), (20, {'objet': True, 'secours': 800}))},
    23: {'fixe': {}, 'tirage': ((50, {'pieces': (400, 600, 50)}), (30, {'eclats': (80, 120, 10)}), (20, {'objet': True, 'secours': 800}))},
    24: {'fixe': {'pieces': 500}, 'tirage': ((50, {'eclats': 150}), (50, {'objet': True, 'secours': 1000}))},
    25: {'fixe': {'objets': ('deltaplane:aurore_givree',), 'eclats': 250, 'pieces': 1000}, 'tirage': ()},
}
EXPEDITEUR_NOEL = 'Calendrier de Noël'
_tables_noel = set()   # bases où la table du calendrier est déjà vérifiée (une fois par processus)
_verrou_noel = threading.Lock()


COLONNES_NOEL = ('joueur_id', 'jour', 'recompense', 'cadeau_id', 'ouvert_le')
SQL_TABLE_NOEL = """CREATE TABLE IF NOT EXISTS {nom} (
            joueur_id TEXT NOT NULL, jour INTEGER NOT NULL, recompense TEXT NOT NULL, cadeau_id INTEGER,
            ouvert_le INTEGER NOT NULL, PRIMARY KEY (joueur_id, jour))"""


def tables_noel(db, forcer=False):
    """La table du calendrier : créée à la première demande (CREATE TABLE IF NOT EXISTS, une fois par processus et par base).
    La clé primaire (joueur_id, jour) = une seule case par jour et par joueur, garantie par la base elle-même.
    AUCUNE empreinte d'adresse (ip_hash) dans cette table (plan § 6.2) : les limites par adresse passent par la table
    « limites » (limite(db, 'noel:ip:' + …)), et cle_transition.py ne range ainsi pas cette table dans ses « tables ignorées ».
    Une table faite par une version d'essai (avec ip_hash) est refaite sans cette colonne, en gardant toutes les cases."""
    if api.BASE in _tables_noel and not forcer:
        return
    with _verrou_noel:
        db.execute(SQL_TABLE_NOEL.format(nom='noel_calendrier'))
        if 'ip_hash' in {r[1] for r in db.execute('PRAGMA table_info(noel_calendrier)')}:
            _enlever_ip_noel(db)
        db.execute('CREATE INDEX IF NOT EXISTS noel_calendrier_jour ON noel_calendrier(jour, ouvert_le)')
        _tables_noel.add(api.BASE)


def _enlever_ip_noel(db):
    """Refait noel_calendrier sans la colonne ip_hash (copie des cases, tout ou rien : un SAVEPOINT marche aussi bien
    hors transaction que dans une transaction déjà ouverte)."""
    colonnes = ', '.join(COLONNES_NOEL)
    db.execute('SAVEPOINT noel_sans_ip')
    try:
        db.execute('DROP TABLE IF EXISTS noel_calendrier_neuf')
        db.execute(SQL_TABLE_NOEL.format(nom='noel_calendrier_neuf'))
        db.execute(f'INSERT INTO noel_calendrier_neuf({colonnes}) SELECT {colonnes} FROM noel_calendrier')
        db.execute('DROP TABLE noel_calendrier')  # (son index part avec elle ; il est recréé juste après)
        db.execute('ALTER TABLE noel_calendrier_neuf RENAME TO noel_calendrier')
        db.execute('RELEASE noel_sans_ip')
    except BaseException:
        db.execute('ROLLBACK TO noel_sans_ip')
        db.execute('RELEASE noel_sans_ip')
        raise


def heure_noel():
    """L'heure du SERVEUR (cherchée dans api au moment de l'appel)."""
    return api.maintenant()


def mode_noel(db):
    if not NOEL_BRANCHE:  # Noël débranché : toujours éteint, quel que soit le réglage gardé dans la base
        return 'off'
    r = api.lire_reglage(db, 'noel')
    m = r.get('mode') if isinstance(r, dict) else None
    return m if m in MODES_NOEL else 'off'  # rien de réglé = éteint (l'admin choisit « Automatique » lui-même)


def noel_actif(mode, t):
    return mode == 'on' or (mode == 'auto' and NOEL_DEBUT <= t <= NOEL_FIN)


def case_ouvrable_noel(jour, mode, t):
    """Toujours sur les VRAIES dates (même quand l'admin force « on ») ; jamais quand il a tout éteint (« off »)."""
    return mode != 'off' and jour in NOEL_OUVERTURES and NOEL_OUVERTURES[jour] <= t <= NOEL_FIN


def case_du_jour_noel(mode, t):
    """La dernière case qu'on peut ouvrir en ce moment (20 à 25), ou None."""
    ouvrables = [j for j in NOEL_JOURS if case_ouvrable_noel(j, mode, t)]
    return ouvrables[-1] if ouvrables else None


def infos_noel(db, t):
    """Pour GET /api/jeu (js/noel.js, reglerNoelServeur)."""
    m = mode_noel(db)
    return {'mode': m, 'actif': noel_actif(m, t), 'debut': NOEL_DEBUT, 'fin': NOEL_FIN, 'jour': case_du_jour_noel(m, t)}


def _valeur_noel(v):
    if isinstance(v, tuple):  # (min, max, pas) : tiré au hasard ici
        mini, maxi, pas = v
        return mini + pas * _hasard.randint(0, (maxi - mini) // pas)
    return int(v or 0)


def objets_noel_manquants(db, jid):
    """Les objets de la Boutique de Noël que ce joueur n'a pas encore : ceux que son jeu déclare (profils.possedes) et ceux que le
    calendrier lui a déjà donnés. Liste vide dans le doute (pas de profil, profil illisible) : jamais un objet qu'il a peut-être."""
    l = db.execute('SELECT possedes FROM profils WHERE joueur_id=?', (jid,)).fetchone()
    possedes = charger_json(l['possedes'], None) if l else None
    if not isinstance(possedes, list):
        return []
    deja = {c for c in possedes if isinstance(c, str)}
    for r in db.execute('SELECT recompense FROM noel_calendrier WHERE joueur_id=?', (jid,)):
        deja.update(c for c in (charger_json(r['recompense'], {}).get('objets') or []) if isinstance(c, str))
    return [c for c in NOEL_BOUTIQUE if c not in deja]


def tirer_case_noel(db, jid, jour):
    """Ce que contient la case pour ce joueur, tiré ICI (jamais par le jeu) : {pieces, eclats, objets, secours}."""
    case = NOEL_CASES[jour]
    parts = [case['fixe']]
    if case['tirage']:
        x = _hasard.randint(1, sum(chance for chance, _ in case['tirage']))
        for chance, choix in case['tirage']:
            x -= chance
            if x <= 0:
                parts.append(choix)
                break
    rec = {'pieces': 0, 'eclats': 0, 'objets': [], 'secours': False}
    for p in parts:
        rec['pieces'] += _valeur_noel(p.get('pieces'))
        rec['eclats'] += _valeur_noel(p.get('eclats'))
        rec['objets'] += list(p.get('objets') or ())
        if p.get('objet'):
            libres = objets_noel_manquants(db, jid)
            if libres:
                rec['objets'].append(_hasard.choice(libres))
            else:
                rec['pieces'] += p['secours']
                rec['secours'] = True
    return rec


def texte_recompense_noel(rec, long=False):
    """« Bonnet Givré + 200 🪙 » (panel) ou « Bonnet Givré et 200 pièces » (message du cadeau)."""
    morceaux = [NOEL_OBJETS.get(c, (c,))[0] for c in (rec.get('objets') or []) if isinstance(c, str)]
    if rec.get('eclats'):
        morceaux.append(f"{rec['eclats']} éclats d'esprit" if long else f"{rec['eclats']} 💠")
    if rec.get('pieces'):
        morceaux.append(f"{rec['pieces']} pièces" if long else f"{rec['pieces']} 🪙")
    if not morceaux:
        return 'rien'
    return (', '.join(morceaux[:-1]) + ' et ' + morceaux[-1] if len(morceaux) > 1 else morceaux[0]) if long else ' + '.join(morceaux)


def resume_case_noel(jour):
    """Le contenu possible d'une case, en clair (page Noël du panel)."""
    def v(x, unite):
        return f'{x[0]} à {x[1]} {unite}' if isinstance(x, tuple) else f'{x} {unite}'

    def partie(p):
        m = [NOEL_OBJETS.get(c, (c,))[0] for c in p.get('objets') or ()]
        if p.get('eclats'):
            m.append(v(p['eclats'], '💠'))
        if p.get('pieces'):
            m.append(v(p['pieces'], '🪙'))
        if p.get('objet'):
            m.append(f"un objet de la Boutique de Noël pas encore à lui (sinon {p['secours']} 🪙)")
        return ' + '.join(m)
    case = NOEL_CASES[jour]
    tirage = ' · '.join(f'{chance} % : {partie(choix)}' for chance, choix in case['tirage'])
    fixe = partie(case['fixe'])
    return fixe + (f' + ({tirage})' if fixe and tirage else tirage)


def maximums_noel():
    """Le plus qu'un joueur peut recevoir sur les 6 cases (pièces de secours comprises)."""
    haut = lambda v: v[1] if isinstance(v, tuple) else int(v or 0)
    pieces = eclats = 0
    for c in NOEL_CASES.values():
        pieces += haut(c['fixe'].get('pieces'))
        eclats += haut(c['fixe'].get('eclats'))
        if c['tirage']:
            pieces += max(haut(ch.get('pieces')) + (ch.get('secours') or 0) for _, ch in c['tirage'])
            eclats += max(haut(ch.get('eclats')) for _, ch in c['tirage'])
    return {'pieces': pieces, 'eclats': eclats}


def ligne_case_noel(db, jid, jour):
    return db.execute('SELECT * FROM noel_calendrier WHERE joueur_id=? AND jour=?', (jid, jour)).fetchone()


def contenu_case_noel(db, jid, l):
    """Une case déjà ouverte : TOUJOURS le même cadeau (format de la boîte : js/cadeaux.js, appliquerCadeau). Les éclats, eux,
    sont déjà sur le compte du joueur (ajoutés par le serveur à l'ouverture)."""
    rec = charger_json(l['recompense'], {})
    c = db.execute('SELECT c.*, r.recu_le, r.ouvert_le FROM cadeaux c JOIN cadeaux_recus r ON r.cadeau_id=c.id AND r.joueur_id=? WHERE c.id=?',
                   (jid, l['cadeau_id'])).fetchone() if l['cadeau_id'] else None
    return {'jour': l['jour'], 'ouverte_le': l['ouvert_le'], 'cadeau': entree_boite(c) if c else None,
            'eclats': entier(rec.get('eclats'), 0, 100000), 'secours': bool(rec.get('secours'))}


def api_noel_calendrier(req, db):
    """Les 6 cases du joueur (fermée / ouvrable / ouverte avec sa récompense) et l'heure du serveur. Rien n'est donné ici."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)
    if not limite(db, 'noelcal:' + jid, 300, 3600):
        raise Erreur(429, 'Trop de demandes, réessaie plus tard.')
    tables_noel(db)
    t = heure_noel()
    m = mode_noel(db)
    ouvertes = {l['jour']: l for l in db.execute('SELECT * FROM noel_calendrier WHERE joueur_id=?', (jid,))}
    cases = []
    for j in NOEL_JOURS:
        case = {'jour': j, 'ouvrable_le': NOEL_OUVERTURES[j], 'gros': j == 25, 'etat': 'fermee'}
        if j in ouvertes:
            case.update(contenu_case_noel(db, jid, ouvertes[j]), etat='ouverte')
        elif case_ouvrable_noel(j, m, t):
            case['etat'] = 'ouvrable'
        cases.append(case)
    api.joueur_vu(db, jid)
    return 200, {'cases': cases, 'maintenant': t, 'mode': m, 'actif': noel_actif(m, t), 'arrete': m == 'off', 'ferme': t > NOEL_FIN,
                 'debut': NOEL_DEBUT, 'fin': NOEL_FIN, 'jour': case_du_jour_noel(m, t), 'solde_eclats': solde_eclats(db, jid),
                 'prive': bool(api.sanction_active(db, jid, ('cadeaux', 'suspension')))}


def api_noel_ouvrir(req, db):
    """Ouvrir UNE case. Contrôles dans l'ordre du plan (§ 6.4) ; la récompense est tirée et donnée ici, une seule fois."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)                                     # 1. jeton valide (au moment de la demande)
    jour = entier(d.get('jour'), 0, 31)
    if jour not in NOEL_CASES:                                                # 2. une vraie case
        raise Erreur(400, "Cette case n'existe pas : le calendrier va du 20 au 25 décembre.")
    if not limite(db, 'noel:' + jid, 30, 3600) or not limite(db, 'noel:ip:' + req.ip_hash, 150, 3600):  # 3. limites
        raise Erreur(429, 'Trop de demandes, réessaie plus tard.')
    if api.sanction_active(db, jid, ('cadeaux', 'suspension')):              # 4. joueur sanctionné
        raise Erreur(403, 'Ton compte ne peut pas recevoir de cadeaux pour le moment.')
    t = heure_noel()                                                          # 5. heure du SERVEUR + interrupteur
    if mode_noel(db) == 'off':
        raise Erreur(403, "L'événement de Noël est arrêté.")
    if t > NOEL_FIN:
        raise Erreur(410, "Le calendrier est fermé. Rendez-vous l'hiver prochain !")
    if t < NOEL_OUVERTURES[jour]:
        raise Erreur(409, f'Patience ! Cette case s\'ouvre le {jour} décembre.')
    tables_noel(db)
    db.execute('BEGIN IMMEDIATE')                                             # 6. une seule fois (verrou d'écriture)
    try:
        l = ligne_case_noel(db, jid, jour)
        if not l:  # (déjà ouverte : double clic, réponse perdue → le MÊME cadeau plus bas, rien de plus)
            rec = tirer_case_noel(db, jid, jour)                              # 7. tirée par le serveur
            texte = texte_recompense_noel(rec, long=True)
            message = f'Joyeux Noël ! Ton gros cadeau : {texte}.' if jour == 25 else f'Case du {jour} décembre : {texte}.'
            if rec['eclats']:
                message += ' Tes éclats sont déjà dans ta réserve.'
            cur = db.execute("""INSERT INTO cadeaux(titre, message, pieces, objets, cible, joueur_id, actif, cree_le, expediteur, origine)
                VALUES (?,?,?,?, 'joueur', ?, 1, ?, ?, 'noel')""", (f'Calendrier de Noël : {jour} décembre', message[:200], rec['pieces'],
                                                                     json.dumps(rec['objets']), jid, t, EXPEDITEUR_NOEL))
            cid = cur.lastrowid
            # déjà ouvert, comme un code cadeau : il va dans l'historique de la boîte (le jeu le rattrape si la réponse se perd)
            db.execute('INSERT INTO cadeaux_recus(cadeau_id, joueur_id, recu_le, ouvert_le) VALUES (?,?,?,?)', (cid, jid, t, t))
            if rec['eclats']:  # même requête que api_eclats_gagner (le plafond du jour, lui, ne compte que les parties)
                db.execute("""INSERT INTO eclats(joueur_id, solde, gagnes, maj_le) VALUES (?,?,?,?)
                    ON CONFLICT(joueur_id) DO UPDATE SET solde=solde+excluded.solde, gagnes=gagnes+excluded.gagnes, maj_le=excluded.maj_le""",
                           (jid, rec['eclats'], rec['eclats'], t))
            nouvelle = {'jour': jour, 'recompense': json.dumps(rec), 'cadeau_id': cid, 'ouvert_le': t}
            db.execute('INSERT INTO noel_calendrier(joueur_id, jour, recompense, cadeau_id, ouvert_le) VALUES (?,?,?,?,?)',
                       (jid, jour, nouvelle['recompense'], cid, t))  # (pas d'adresse : voir tables_noel)
            archiver_si_fini(db, cid)                                         # 8. pas dans la liste des cadeaux du panel
        db.execute('COMMIT')
    except sqlite3.IntegrityError:
        # deux demandes en même temps : la base n'en garde qu'une (clé primaire) → on annule tout et on renvoie la case déjà ouverte
        db.execute('ROLLBACK')
        l = ligne_case_noel(db, jid, jour)
        if not l:
            raise
    except BaseException:
        db.execute('ROLLBACK')
        raise
    if l:
        return 200, {**contenu_case_noel(db, jid, l), 'solde_eclats': solde_eclats(db, jid), 'deja': True}
    api.joueur_vu(db, jid)
    return 201, {**contenu_case_noel(db, jid, nouvelle), 'solde_eclats': solde_eclats(db, jid), 'deja': False}  # 9.


def admin_noel(req, db):
    """Page « Noël Givré » du panel : l'interrupteur, les dates, les statistiques du calendrier et les 10 cosmétiques."""
    session_admin(req, db, permission='evenements.voir')
    tables_noel(db)
    t = heure_noel()
    m = mode_noel(db)
    cases = {j: {'jour': j, 'ouvrable_le': NOEL_OUVERTURES[j], 'ouvrable': case_ouvrable_noel(j, m, t), 'contenu': resume_case_noel(j),
                 'ouvertes': 0, 'pieces': 0, 'eclats': 0, 'objets': {}, 'secours': 0} for j in NOEL_JOURS}
    for l in db.execute('SELECT jour, recompense FROM noel_calendrier'):
        c = cases.get(l['jour'])
        if not c:
            continue
        rec = charger_json(l['recompense'], {})
        c['ouvertes'] += 1
        c['pieces'] += entier(rec.get('pieces'), 0, 10 ** 6)
        c['eclats'] += entier(rec.get('eclats'), 0, 10 ** 6)
        c['secours'] += bool(rec.get('secours'))
        for o in rec.get('objets') or []:
            if isinstance(o, str):
                c['objets'][o] = c['objets'].get(o, 0) + 1
    dernieres = db.execute('SELECT joueur_id, jour, recompense, ouvert_le FROM noel_calendrier ORDER BY ouvert_le DESC, rowid DESC LIMIT 30').fetchall()
    noms = qui_lot(db, [l['joueur_id'] for l in dernieres])
    au_catalogue = {o['cle'] for o in cat().get('objets', [])}
    objets = []
    for cle, (nom, prix) in NOEL_OBJETS.items():
        categorie, id_ = cle.split(':')
        objets.append({'cle': cle, 'cat': categorie, 'id': id_, 'nom': nom, 'prix': prix,
                       'offert_le': next((j for j, c in NOEL_EXCLUSIFS.items() if c == cle), None),
                       'dans_catalogue': cle in au_catalogue, 'donnes': sum(c['objets'].get(cle, 0) for c in cases.values()),
                       'joueurs': un(db, 'SELECT COUNT(*) FROM profils WHERE instr(possedes, ?) > 0', '"' + cle + '"')})
    liste = list(cases.values())
    return 200, {
        'nom': NOEL_NOM, 'mode': m, 'modes': MODES_NOEL, 'actif': noel_actif(m, t), 'fini': t > NOEL_FIN, 'maintenant': t,
        'debut': NOEL_DEBUT, 'fin': NOEL_FIN, 'jour_j': NOEL_JOUR_J, 'jour': case_du_jour_noel(m, t), 'cases': liste,
        'joueurs': un(db, 'SELECT COUNT(DISTINCT joueur_id) FROM noel_calendrier'),
        'total': {'ouvertes': sum(c['ouvertes'] for c in liste), 'pieces': sum(c['pieces'] for c in liste),
                  'eclats': sum(c['eclats'] for c in liste), 'objets': sum(sum(c['objets'].values()) for c in liste),
                  'secours': sum(c['secours'] for c in liste)},
        'dernieres': [{'qui': noms.get(l['joueur_id']), 'code': code_court(l['joueur_id']), 'jour': l['jour'], 'ouvert_le': l['ouvert_le'],
                       'recompense': texte_recompense_noel(charger_json(l['recompense'], {}))} for l in dernieres],
        'objets': objets, 'catalogue_ok': all(o['dans_catalogue'] for o in objets), 'rarete_ok': 'noel' in cat().get('raretes', {}),
        'maximums': maximums_noel(),
    }


def admin_noel_modifier(req, db):
    """L'interrupteur à 3 positions (auto / on / off), avec confirmation, écrit au journal d'audit."""
    s = session_admin(req, db, ecriture=True, permission='evenements.modifier')
    d = req.json()
    mode = d.get('mode')
    if mode not in MODES_NOEL:
        raise Erreur(400, 'Choisis Automatique, Forcé allumé ou Forcé éteint.')
    exiger_confirmation(d)
    avant = mode_noel(db)
    t = heure_noel()
    if mode != avant:
        api.ecrire_reglage(db, 'noel', {'mode': mode})
        journaliser(db, s, f'Noël Givré : interrupteur « {MODES_NOEL[avant]} » → « {MODES_NOEL[mode]} »', 'evenements', 'noel',
                    {'avant': avant, 'apres': mode}, req=req)
    return 200, {'ok': True, 'mode': mode, 'actif': noel_actif(mode, t), 'inchange': mode == avant}


# ================================================================ Modes : nouveaux modes et nouvelles cartes réservés au staff
# Plan docs/PLAN-MODES-ET-CARTES.md. Décision du propriétaire : 🆚 Rouges contre Bleus et les nouvelles cartes des modes qui
# existaient déjà ne sont proposés QU'AUX joueurs dont le compte est lié au staff (api_boite → « staff », infos_staff).
# Les autres joueurs gardent exactement le jeu d'avant. Un hôte du staff peut inviter n'importe qui : l'invité vérifie le
# badge de l'hôte (api_staff_verifier). Ici, l'admin peut OUVRIR chacun à tout le monde, plus tard, quand il est prêt.
#
# Contrat avec le jeu (lot L1) : GET /api/jeu renvoie « modes_ouverts » = la liste des clés ouvertes à tous (vide par
# défaut = staff seulement). Dans le jeu, un mode ou une carte réservés sont disponibles si etatBoite().staff OU si leur
# clé est dans cette liste. Clés : le nom du mode (« rouges_bleus ») ; « carte:<id> » pour la nouvelle carte d'un mode
# qui existait déjà. Réglage « modes_ouverts » de reglages_jeu = cette liste. Rien de Noël ici (Bataille Flocon et le
# Hameau des Sapins-Givrés sont gardés pour l'an prochain).
# Permission « modes.voir » pour regarder, « modes.modifier » pour changer (super admin et admin), vérifiée à chaque
# requête ; ouvrir à tout le monde demande le mot CONFIRMER ; chaque changement est écrit au journal (catégorie « modes »).
MODES_RESERVES = {
    'rouges_bleus': {'icone': '🆚', 'nom': 'Rouges contre Bleus', 'genre': 'mode', 'mode': 'rouges_bleus', 'carte': 'canyon',
                     'texte': 'Nouveau mode : 2 équipes, réapparition dans sa base, 40 éliminations ou 8 minutes.'},
    'carte:tourbillon': {'icone': '🔁', 'nom': 'Mêlée : Arène Tourbillon', 'genre': 'carte', 'mode': 'melee', 'carte': 'tourbillon',
                         'texte': "Nouvelle carte de la Mêlée : une arène ronde à 3 étages avec une tour au milieu (avant : un coin de l'île)."},
    'carte:camp': {'icone': '🎯', 'nom': "Entraînement : Camp d'Entraînement", 'genre': 'carte', 'mode': 'entrainement', 'carte': 'camp',
                   'texte': "Nouvelle carte de l'Entraînement : stand de tir, atelier de construction, champignons, tour du planeur."},
    'carte:gorges': {'icone': '🔭', 'nom': "Tireurs d'élite : Gorges des Échos", 'genre': 'carte', 'mode': 'tireurs', 'carte': 'gorges',
                     'texte': "Nouvelle carte des Tireurs d'élite : une longue vallée entre deux falaises, des ponts suspendus, des perchoirs."},
    'carte:lune': {'icone': '🌙', 'nom': 'Lune : Cratère Lunaire', 'genre': 'carte', 'mode': 'lune', 'carte': 'lune',
                   'texte': 'Nouvelle carte du mode Lune : des cratères, une station lunaire, une fusée, un ciel étoilé.'},
}


def texte_mode(mode, carte=None):
    """« Rouges contre Bleus (Canyon Coupé) », « Battle Royale » : pour le tableau de bord et la fiche d'un joueur."""
    nom = api.NOMS_MODES.get(mode, mode or '?')
    return f"{nom} ({api.NOMS_CARTES.get(carte, carte)})" if carte and carte != 'ile' else nom


def modes_ouverts(db):
    """Les clés ouvertes à tout le monde, dans l'ordre de MODES_RESERVES. Absent, abîmé ou inconnu : rien (staff seulement)."""
    r = api.lire_reglage(db, 'modes_ouverts')
    liste = {k for k in r if isinstance(k, str)} if isinstance(r, list) else set()
    return [k for k in MODES_RESERVES if k in liste]


def admin_modes(req, db):
    """Page « Nouveaux modes » du panel : chaque mode ou carte réservé, son état et combien de parties on y a joué."""
    session_admin(req, db, permission='modes.voir')
    t = maintenant()
    ouverts = modes_ouverts(db)
    liste = []
    for cle, m in MODES_RESERVES.items():
        # parties envoyées par le jeu : par le mode pour un nouveau mode, par la carte (si le jeu la dit) pour une nouvelle carte
        cond, params = ('mode=?', [m['mode']]) if m['genre'] == 'mode' else ('mode=? AND carte=?', [m['mode'], m['carte']])
        stats = db.execute(f'SELECT COUNT(DISTINCT partie_id), COUNT(DISTINCT joueur_id) FROM parties WHERE {cond} AND cree_le>?', params + [t - 7 * 86400]).fetchone()
        liste.append({'cle': cle, **m, 'nom_mode': api.NOMS_MODES.get(m['mode'], m['mode']), 'nom_carte': api.NOMS_CARTES.get(m['carte'], m['carte']),
                      'ouvert': cle in ouverts, 'parties_7j': stats[0], 'joueurs_7j': stats[1],
                      'parties_total': un(db, f'SELECT COUNT(DISTINCT partie_id) FROM parties WHERE {cond}', *params)})
    return 200, {'modes': liste, 'ouverts': ouverts, 'maintenant': t}


def admin_modes_modifier(req, db):
    """L'interrupteur d'UNE clé : {cle, ouvert: true (tout le monde) | false (staff seulement)}. Ouvrir demande CONFIRMER."""
    s = session_admin(req, db, ecriture=True, permission='modes.modifier')
    d = req.json()
    cle = d.get('cle')
    if not isinstance(cle, str) or cle not in MODES_RESERVES:
        raise Erreur(400, 'Mode ou carte inconnu.')
    ouvert = d.get('ouvert')
    if not isinstance(ouvert, bool):
        raise Erreur(400, 'Choisis « Staff seulement » ou « Tout le monde ».')
    if ouvert:
        exiger_confirmation(d)
    m = MODES_RESERVES[cle]
    db.execute('BEGIN IMMEDIATE')  # deux admins qui cliquent en même temps : aucun changement perdu
    try:
        avant = modes_ouverts(db)
        apres = [k for k in MODES_RESERVES if (k == cle and ouvert) or (k != cle and k in avant)]
        if apres != avant:
            api.ecrire_reglage(db, 'modes_ouverts', apres)
            journaliser(db, s, f"Nouveaux modes : {m['icone']} {m['nom']} → « {'Tout le monde' if ouvert else 'Staff seulement'} »", 'modes', cle,
                        {'cle': cle, 'avant': 'tout le monde' if cle in avant else 'staff seulement',
                         'apres': 'tout le monde' if ouvert else 'staff seulement', 'ouverts': apres}, req=req)
        db.execute('COMMIT')
    except BaseException:
        db.execute('ROLLBACK')
        raise
    return 200, {'ok': True, 'cle': cle, 'ouvert': ouvert, 'inchange': apres == avant, 'ouverts': apres}


# ================================================================ Nouvel An 2027 (recopié de serveur/nouvel_an.py)
# ==== DÉBUT SECTION NOUVEL AN ====
# ================================================================ Nouvel An 2027 · La Nuit des Étincelles (30/12/2026 → 03/01/2027)
# Plan : docs/PLAN-EVENT-NOUVEL-AN.md. Le SERVEUR décide de tout ce qui donne quelque chose, avec SON heure (jamais celle du
# joueur) : les 2 cadeaux « pour tout le monde », les 5 bonnes résolutions (comptées à partir de la table « parties ») et les
# éclats (ajoutés ici). Le jeu (js/nouvel_an.js, js/nouvel_an_catalogue.js) n'en garde qu'un APERÇU, pour l'affichage.
# Compatibilité avec cle_transition.py : le joueur est reconnu par api.joueur_obligatoire, cherché dans api au moment de la
# demande ; aucune table de cette section n'a de colonne ip_hash ; req.ip_hash n'est jamais rangé.
# Interrupteur du panel : réglage « nouvel_an » de reglages_jeu = {"mode": "auto" | "on" | "off"} (absent ou inconnu = auto).
#   auto = allumé du 30/12 00:00 au 03/01 23:59:59 (heure de Paris) ; on = allumé même hors des dates (décor, boutique,
#   bandeau), MAIS le grand feu, les cadeaux et les résolutions suivent toujours les vraies dates ; off = tout éteint
#   (plus de nouveau cadeau créé, plus de résolution récupérable ; les cadeaux déjà créés se gèrent dans la page Cadeaux).
NA_NOM = 'Nouvel An 2027'
NA_SOUS_TITRE = 'La Nuit des Étincelles'
NA_DEBUT = 1798585200          # mer. 30/12/2026 00:00:00 (Paris)
NA_MINUIT = 1798758000         # ven. 01/01/2027 00:00:00 : le grand feu
NA_FIN = 1799017199            # dim. 03/01/2027 23:59:59 : la dernière seconde compte encore
NA_FIN_CADEAUX = 1799621999    # dim. 10/01/2027 23:59:59 : cadeaux dans la boîte et résolutions récupérables jusque-là
NA_DUREE_COMPTE = 10           # compte à rebours des 10 dernières secondes
NA_DUREE_SPECTACLE = 100       # le grand feu dure 100 s
NOUVEL_AN_MODES = {'auto': '🕛 Automatique', 'on': '✅ Allumé', 'off': '⛔ Éteint'}
NOUVEL_AN_PHASES = ('eteint', 'avant', 'compte', 'spectacle', 'apres', 'fini')
NA_EXPEDITEUR = "L'équipe NATX ROYALE"
NA_ORIGINE = 'nouvel_an'       # origine des cadeaux de l'event (page Cadeaux du panel)
# Les 9 cosmétiques (mêmes clés que js/nouvel_an_catalogue.js et que les lignes L(...) de js/boutique.js) : nom, prix en pièces.
# Pas de prix = jamais vendu : offert à tout le monde par un des 2 cadeaux.
NOUVEL_AN_OBJETS = {
    'chapeau:cone_de_minuit': ('Cône de Minuit', None),
    'chapeau:minuit_pile': ('Minuit Pile', 1100),
    'dos:canon_a_confettis': ('Canon à Confettis', 1000),
    'dos:ballons_2027': ('Ballons 2027', 1200),
    'pioche:mirliton_geant': ('Mirliton Géant', 800),
    'pioche:cierge_etincelant': ('Cierge Étincelant', 900),
    'deltaplane:bouquet_final': ('Bouquet Final', 1300),
    'deltaplane:voile_de_minuit': ('Voile de Minuit', 1400),
    'trainee:pluie_d_etincelles': ("Pluie d'Étincelles", None),
}
# Les 2 cadeaux « pour tout le monde » (§ 6.1) : nom = la CLÉ UNIQUE de nouvel_an_cadeaux (jamais 2 cadeaux du même nom).
NA_CADEAUX = (
    {'nom': 'bienvenue', 'titre': '🎉 Prêt pour minuit !', 'court': 'Prêt pour minuit !', 'dispo_le': NA_DEBUT, 'pieces': 200,
     'objets': ('chapeau:cone_de_minuit',),
     'message': "Le Nouvel An arrive sur l'île ! Voici ton Cône de Minuit pour fêter 2027 avec nous."},
    {'nom': 'minuit', 'titre': '🎆 Bonne année 2027 !', 'court': 'Bonne année 2027 !', 'dispo_le': NA_MINUIT, 'pieces': 2027,
     'objets': ('trainee:pluie_d_etincelles',),
     'message': "Bonne année de la part de toute l'équipe ! Une pluie d'étincelles pour commencer l'année en beauté."},
)
# Les 5 bonnes résolutions (§ 6.2), UN SEUL tableau (copié pour l'affichage dans RESOLUTIONS_APERCU de js/nouvel_an_catalogue.js).
# Au plus : 1 700 🪙 + 210 💠 par joueur.
NA_RESOLUTIONS = (
    {'id': 'jouer', 'titre': 'Jouer plus souvent', 'texte': 'Termine 5 parties.', 'but': 5, 'unite': 'parties', 'pieces': 300, 'eclats': 0},
    {'id': 'podium', 'titre': 'Monter sur le podium', 'texte': "Finis 3 fois dans le top 3 (parties d'au moins 4 joueurs, avec au moins un pote).",
     'but': 3, 'unite': 'podiums', 'pieces': 0, 'eclats': 60},
    {'id': 'courage', 'titre': 'Être plus courageux', 'texte': 'Fais 15 éliminations (10 au plus par partie).', 'but': 15,
     'unite': 'éliminations', 'pieces': 400, 'eclats': 0},
    {'id': 'endurance', 'titre': 'Tenir bon', 'texte': 'Survis 30 minutes en tout (20 min au plus par partie).', 'but': 1800,
     'unite': 'secondes', 'pieces': 0, 'eclats': 50},
    {'id': 'toutes', 'titre': 'Tenir toutes ses résolutions', 'texte': 'Récupère les 4 autres résolutions.', 'but': 4,
     'unite': 'résolutions', 'pieces': 1000, 'eclats': 100},
)
NA_IDS_RESOLUTIONS = tuple(r['id'] for r in NA_RESOLUTIONS)
NA_QUATRE = ('jouer', 'podium', 'courage', 'endurance')   # celles que « toutes » demande
# Comptage (§ 6.3, mêmes filtres que le Passe Royal) : 60 s au moins, pas l'entraînement, pas deux parties en même temps,
# 20 parties gardées au plus par jour de Paris ; éliminations plafonnées à 10 et temps de survie à 20 min par partie.
NA_DUREE_MIN = 60
NA_PARTIES_MAX_JOUR = 20
NA_KILLS_MAX = 10
NA_SURVIE_MAX = 1200
# Anti-triche du podium (et donc de « toutes ») : la place et le nombre de joueurs sont envoyés par le jeu, donc un script
# pourrait inventer des podiums. Un podium ne compte que si au moins 2 JOUEURS DIFFÉRENTS ont envoyé la MÊME partie
# (même partie_id, choisi par l'hôte et partagé avec ses invités : POST /api/parties). Une partie seul contre des bots
# compte toujours pour les 3 autres résolutions, mais pas pour le podium.
NA_PODIUM_JOUEURS_MIN = 2
NA_LIMITE_ETAT = (120, 3600)       # POST /api/nouvel_an/etat : 120 par heure et par joueur
NA_LIMITE_RECLAMER = (30, 3600)    # POST /api/nouvel_an/reclamer : 30 par heure et par joueur
NOUVEL_AN_SCHEMA = """
CREATE TABLE IF NOT EXISTS nouvel_an_cadeaux (
  nom TEXT PRIMARY KEY,
  cadeau_id INTEGER NOT NULL,
  cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS nouvel_an_resolutions (
  joueur_id TEXT NOT NULL,
  resolution TEXT NOT NULL,
  reclame_le INTEGER NOT NULL,
  cadeau_id INTEGER,
  pieces INTEGER NOT NULL DEFAULT 0,
  eclats INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (joueur_id, resolution));
CREATE INDEX IF NOT EXISTS nouvel_an_resolutions_date ON nouvel_an_resolutions(reclame_le)
"""
# (pas de commentaire SQL dans NOUVEL_AN_SCHEMA : il est découpé au « ; ». L'index de lecture rapide des parties d'un joueur,
# nouvel_an_index_parties, n'est posé que si celui du Passe Royal (passe_index_parties, le même) n'existe pas déjà.)
_na_tables_pour = set()        # bases où les tables sont déjà vérifiées (une fois par processus)
_na_cadeaux_vus = set()        # (base, nom) des cadeaux déjà créés : GET /api/jeu ne relit plus la base pour eux
_na_verrou = threading.Lock()


def nouvel_an_maintenant():
    """L'heure du SERVEUR, cherchée dans api au moment de l'appel (les tests et le lanceur de test la remplacent)."""
    return api.maintenant()


def _na_temps_precis():
    """L'heure du serveur à la milliseconde. Suit api.maintenant() quand elle est remplacée (tests, horloge décalée) :
    on garde son nombre de secondes et on y ajoute les millièmes de la vraie horloge."""
    for _ in range(3):
        avant = time.time()
        m = nouvel_an_maintenant()
        apres = time.time()
        if int(avant) == int(apres):  # pas à cheval sur deux secondes : m a été lue pendant la même seconde
            break
    return round(avant + (m - int(avant)), 3)


def _na_decalage_paris(t):
    """Secondes à ajouter à l'heure universelle pour avoir l'heure de Paris (été : dernier dimanche de mars → d'octobre)."""
    an = time.gmtime(t).tm_year

    def dernier_dimanche(mois):
        d = calendar.timegm((an, mois, 31, 1, 0, 0))
        return d - ((time.gmtime(d).tm_wday + 1) % 7) * 86400
    return 7200 if dernier_dimanche(3) <= t < dernier_dimanche(10) else 3600


def _na_heure_paris(an, mois, jour, h=0, mi=0, s=0):
    """Une date « sur la pendule de Paris » → secondes depuis 1970 (même formule que heure_paris de gestion.py)."""
    t = calendar.timegm((an, mois, jour, h, mi, s))
    return t - _na_decalage_paris(t - 3600)


def _na_jour_paris(t):
    return time.strftime('%Y-%m-%d', time.gmtime(t + _na_decalage_paris(t)))


def nouvel_an_init(db):
    """Crée les tables (idempotent). Une instruction à la fois : marche aussi DANS une transaction déjà ouverte
    (executescript ferait un COMMIT caché de la transaction de l'appelant)."""
    for instruction in (i.strip() for i in NOUVEL_AN_SCHEMA.split(';')):
        if instruction:
            db.execute(instruction)
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='index' AND name='passe_index_parties'").fetchone():
        db.execute('CREATE INDEX IF NOT EXISTS nouvel_an_index_parties ON parties(joueur_id, cree_le)')


def nouvel_an_assurer_tables(db, forcer=False):
    """Les tables de l'event : créées à la première demande (une fois par processus et par base). forcer=True après la
    restauration d'une sauvegarde : tables revérifiées et cadeaux « déjà créés » oubliés (relus dans la base)."""
    if api.BASE in _na_tables_pour and not forcer:
        return
    with _na_verrou:
        nouvel_an_init(db)
        _na_tables_pour.add(api.BASE)
        if forcer:
            for cle in [k for k in _na_cadeaux_vus if k[0] == api.BASE]:
                _na_cadeaux_vus.discard(cle)


def nouvel_an_mode(db):
    r = api.lire_reglage(db, 'nouvel_an')
    m = r.get('mode') if isinstance(r, dict) else None
    return m if m in NOUVEL_AN_MODES else 'auto'


def _na_actif(mode, t):
    return mode == 'on' or (mode == 'auto' and NA_DEBUT <= t <= NA_FIN)


def _na_phase(mode, t):
    """eteint | avant | compte | spectacle | apres | fini (mêmes noms que js/nouvel_an.js). Les moments du feu suivent
    toujours les VRAIES dates (minuit = NA_MINUIT), même quand l'interrupteur est sur « on »."""
    if mode == 'off':
        return 'eteint'
    if not _na_actif(mode, t):
        return 'fini' if t > NA_FIN else 'eteint'
    if t < NA_MINUIT - NA_DUREE_COMPTE:
        return 'avant'
    if t < NA_MINUIT:
        return 'compte'
    if t < NA_MINUIT + NA_DUREE_SPECTACLE:
        return 'spectacle'
    return 'apres'


def nouvel_an_actif(db, t):
    return _na_actif(nouvel_an_mode(db), t)


def nouvel_an_phase(db, t):
    return _na_phase(nouvel_an_mode(db), t)


def nouvel_an_infos(db, t):
    """Pour GET /api/jeu (js/nouvel_an.js, reglerNouvelAnServeur). Un ancien jeu ignore cette clé."""
    m = nouvel_an_mode(db)
    return {'mode': m, 'actif': _na_actif(m, t), 'phase': _na_phase(m, t), 'debut': NA_DEBUT, 'minuit': NA_MINUIT, 'fin': NA_FIN}


def _na_resolution(rid):
    return next((r for r in NA_RESOLUTIONS if r['id'] == rid), None) if isinstance(rid, str) else None


def _na_objets_catalogue():
    """Les clés que le catalogue du SERVEUR connaît (catalogue.json, refait depuis js/boutique.js par deployer.sh)."""
    c = api.catalogue()
    return {o.get('cle') for o in c.get('objets', []) if isinstance(o, dict)}


def _na_solde_eclats(db, jid):
    l = db.execute('SELECT solde FROM eclats WHERE joueur_id=?', (jid,)).fetchone()
    return l['solde'] if l else 0


def _na_ajouter_eclats(db, jid, n, t):
    """Même requête que le calendrier de Noël et le Passe Royal (le plafond du jour, lui, ne compte que les parties)."""
    db.execute("""INSERT INTO eclats(joueur_id, solde, gagnes, maj_le) VALUES (?,?,?,?)
        ON CONFLICT(joueur_id) DO UPDATE SET solde=solde+excluded.solde, gagnes=gagnes+excluded.gagnes, maj_le=excluded.maj_le""",
               (jid, n, n, t))


# ---------------------------------------------------------------- les 2 cadeaux « pour tout le monde »
def _na_creer_cadeau(db, c, t):
    """Crée UN cadeau « pour tout le monde » s'il n'existe pas encore → (son id, True s'il vient d'être créé). Une seule fois,
    même avec plusieurs demandes en même temps : BEGIN IMMEDIATE (sauf si l'appelant est déjà dans une transaction),
    relecture, puis la clé unique (nom) de nouvel_an_cadeaux."""
    a_moi = not db.in_transaction
    cree = False
    if a_moi:
        db.execute('BEGIN IMMEDIATE')
    try:
        l = db.execute('SELECT cadeau_id FROM nouvel_an_cadeaux WHERE nom=?', (c['nom'],)).fetchone()
        if l:
            cid = l['cadeau_id']
        else:
            cree = True
            cid = db.execute("""INSERT INTO cadeaux(titre, message, pieces, objets, cible, actif, expire_le, cree_le, expediteur, origine)
                VALUES (?,?,?,?, 'tous', 1, ?, ?, ?, ?)""", (c['titre'], c['message'][:200], c['pieces'], json.dumps(list(c['objets'])),
                                                              NA_FIN_CADEAUX, t, NA_EXPEDITEUR, NA_ORIGINE)).lastrowid
            db.execute('INSERT INTO nouvel_an_cadeaux(nom, cadeau_id, cree_le) VALUES (?,?,?)', (c['nom'], cid, t))
            api.journaliser(db, None, f"Nouvel An 2027 : cadeau « {c['court']} » créé pour tout le monde (#{cid})", 'cadeaux',
                            f'cadeau:{cid}', {'nom': c['nom'], 'pieces': c['pieces'], 'objets': list(c['objets']), 'expire_le': NA_FIN_CADEAUX})
        if a_moi:
            db.execute('COMMIT')
    except sqlite3.IntegrityError:
        if not a_moi:
            raise
        db.execute('ROLLBACK')  # (deux serveurs en même temps : la base n'en garde qu'un)
        l = db.execute('SELECT cadeau_id FROM nouvel_an_cadeaux WHERE nom=?', (c['nom'],)).fetchone()
        if not l:
            raise
        cid, cree = l['cadeau_id'], False
    except BaseException:
        if a_moi and db.in_transaction:
            db.execute('ROLLBACK')
        raise
    return cid, cree


def nouvel_an_preparer_cadeaux(db, t):
    """Crée les 2 cadeaux « pour tout le monde » le moment venu (appelée par GET /api/jeu et POST /api/nouvel_an/etat).
    Rien si l'interrupteur est sur « off », avant le début ou après la fin des cadeaux, ni si le catalogue du serveur ne
    connaît pas encore l'objet (le panel le signale : catalogue_ok). Ensuite, la boîte existante (livrer_en_attente) livre
    chaque cadeau UNE fois à chaque joueur. Renvoie les noms des cadeaux créés par CET appel."""
    if t < NA_DEBUT or t >= NA_FIN_CADEAUX:
        return []
    dus = [c for c in NA_CADEAUX if t >= c['dispo_le'] and (api.BASE, c['nom']) not in _na_cadeaux_vus]
    if not dus or nouvel_an_mode(db) == 'off':  # (déjà créés : aucune lecture de la base)
        return []
    connus = None
    crees = []
    try:
        nouvel_an_assurer_tables(db)
        for c in dus:
            if db.execute('SELECT 1 FROM nouvel_an_cadeaux WHERE nom=?', (c['nom'],)).fetchone():
                _na_cadeaux_vus.add((api.BASE, c['nom']))
                continue
            connus = _na_objets_catalogue() if connus is None else connus
            if not all(o in connus for o in c['objets']):
                continue  # un ancien jeu perdrait l'objet : on attend que le catalogue du serveur le connaisse
            if _na_creer_cadeau(db, c, t)[1]:
                crees.append(c['nom'])
            _na_cadeaux_vus.add((api.BASE, c['nom']))
    except sqlite3.OperationalError as e:
        # base occupée trop longtemps (« database is locked ») : GET /api/jeu répond quand même (tout le jeu en dépend) ;
        # rien n'est à moitié écrit (la transaction est annulée) et la prochaine demande réessaie.
        print(f'Nouvel An 2027 : cadeaux pas encore créés ({e}), nouvel essai à la prochaine demande', flush=True)
    return crees


def _na_etat_cadeaux(db, jid, t, prive):
    """Les 2 cadeaux vus par CE joueur : pas_encore | dans_la_boite | ouvert | fini | bloque."""
    crees = {l['nom']: l['cadeau_id'] for l in db.execute('SELECT nom, cadeau_id FROM nouvel_an_cadeaux')}
    sortie = []
    for c in NA_CADEAUX:
        cid = crees.get(c['nom'])
        l = db.execute("""SELECT c.actif, c.expire_le, r.ouvert_le, r.annule_le FROM cadeaux c
            LEFT JOIN cadeaux_recus r ON r.cadeau_id=c.id AND r.joueur_id=? WHERE c.id=?""", (jid, cid)).fetchone() if cid else None
        if l and l['ouvert_le']:
            etat = 'ouvert'
        elif prive:
            etat = 'bloque'
        elif t < c['dispo_le'] or (not cid and t < NA_FIN_CADEAUX):
            etat = 'pas_encore'
        elif t >= NA_FIN_CADEAUX or not l or not l['actif'] or l['annule_le'] or (l['expire_le'] and l['expire_le'] <= t):
            etat = 'fini'
        else:
            etat = 'dans_la_boite'
        sortie.append({'nom': c['nom'], 'titre': c['titre'], 'dispo_le': c['dispo_le'], 'etat': etat})
    return sortie


# ---------------------------------------------------------------- les 5 bonnes résolutions
def _na_refus(p, precedente, du_jour):
    """None si la partie compte, sinon la raison (mêmes règles, dans le même ordre, que xp_de_partie du Passe Royal)."""
    duree = p['duree'] or 0
    if p['mode'] == 'entrainement':
        return 'entraînement'
    if duree < NA_DUREE_MIN:
        return 'partie trop courte'
    if precedente is not None and p['cree_le'] - precedente < 0.8 * min(duree, 1800):
        return "en même temps qu'une autre partie"
    if du_jour >= NA_PARTIES_MAX_JOUR:
        return f'plus de {NA_PARTIES_MAX_JOUR} parties ce jour-là'
    return None


def nouvel_an_progres(db, jid):
    """Les résolutions de ce joueur, comptées À CHAQUE FOIS à partir de la table « parties » (rien n'est stocké pour le
    comptage) : parties enregistrées par le serveur entre NA_DEBUT et NA_FIN, triées par date.
    « joueurs » = combien de joueurs DIFFÉRENTS ont envoyé cette même partie (clé primaire (partie_id, joueur_id) : un
    joueur ne peut l'envoyer qu'une fois) ; lu par la clé primaire, donc rapide.
    → (fait, reclamees, comptees, refusees) : fait = {id: valeur}, reclamees = {id: ligne de nouvel_an_resolutions}."""
    nouvel_an_assurer_tables(db)
    parties = db.execute("""SELECT p.partie_id, p.cree_le, p.mode, p.nb_joueurs, p.place, p.kills, p.duree,
        (SELECT COUNT(DISTINCT q.joueur_id) FROM parties q WHERE q.partie_id=p.partie_id) AS joueurs FROM parties p
        WHERE p.joueur_id=? AND p.cree_le>=? AND p.cree_le<=? ORDER BY p.cree_le, p.partie_id""", (jid, NA_DEBUT, NA_FIN)).fetchall()
    fait = {'jouer': 0, 'podium': 0, 'courage': 0, 'endurance': 0}
    precedente, jours, comptees, refusees = None, {}, 0, 0
    for p in parties:
        jour = _na_jour_paris(p['cree_le'])
        if _na_refus(p, precedente, jours.get(jour, 0)):
            refusees += 1
            continue
        precedente = p['cree_le']
        jours[jour] = jours.get(jour, 0) + 1
        comptees += 1
        fait['jouer'] += 1
        if 1 <= (p['place'] or 0) <= 3 and (p['nb_joueurs'] or 0) >= 4 and (p['joueurs'] or 0) >= NA_PODIUM_JOUEURS_MIN:
            fait['podium'] += 1
        fait['courage'] += min(max(p['kills'] or 0, 0), NA_KILLS_MAX)
        fait['endurance'] += min(max(p['duree'] or 0, 0), NA_SURVIE_MAX)
    reclamees = {l['resolution']: dict(l) for l in db.execute('SELECT * FROM nouvel_an_resolutions WHERE joueur_id=?', (jid,))}
    fait['toutes'] = sum(1 for r in NA_QUATRE if r in reclamees)
    return fait, reclamees, comptees, refusees


def _na_ouvert_aux_reclamations(mode, t):
    return mode != 'off' and NA_DEBUT <= t <= NA_FIN_CADEAUX


def _na_liste_resolutions(fait, reclamees, recuperable):
    """etat : en_cours | tenue (récupérable) | recuperee. « fait » est plafonné au but (pour la barre de progression)."""
    sortie = []
    for r in NA_RESOLUTIONS:
        rec = reclamees.get(r['id'])
        f = fait.get(r['id'], 0)
        etat = 'recuperee' if rec else 'tenue' if f >= r['but'] else 'en_cours'
        sortie.append({'id': r['id'], 'titre': r['titre'], 'texte': r['texte'], 'but': r['but'], 'fait': min(f, r['but']), 'unite': r['unite'],
                       'pieces': r['pieces'], 'eclats': r['eclats'], 'etat': etat, 'recuperable': etat == 'tenue' and recuperable,
                       'recuperee_le': rec['reclame_le'] if rec else None})
    return sortie


def _na_texte_progres(r, fait):
    if r['id'] == 'endurance':
        return f"{min(fait, r['but']) // 60} / {r['but'] // 60} min"
    return f"{min(fait, r['but'])} / {r['but']}"


def _na_texte_recompense(pieces, eclats, long=False):
    morceaux = []
    if pieces:
        morceaux.append(f'{pieces} pièces' if long else f'{pieces} 🪙')
    if eclats:
        morceaux.append(f"{eclats} éclats d'esprit" if long else f'{eclats} 💠')
    return (' et ' if long else ' + ').join(morceaux) or 'rien'


# ---------------------------------------------------------------- routes du jeu
def api_nouvel_an_heure(req, db):
    """L'heure du SERVEUR à la milliseconde (le jeu fait 3 mesures et garde la plus rapide). Ne lit pas la base, n'ouvre
    aucune transaction (beaucoup de joueurs la demandent vers 23:55) : db n'est pas utilisée."""
    return 200, {'t': _na_temps_precis(), 'minuit': NA_MINUIT}


def api_nouvel_an_etat(req, db):
    """Tout l'event pour CE joueur : phase, les 2 cadeaux, les 5 résolutions (comptées ici). Rien n'est donné ici, sauf
    la création des 2 cadeaux « pour tout le monde » quand leur heure est arrivée."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)                                              # jeton (au moment de la requête)
    if not api.limite(db, 'nouvel_an:etat:' + jid, *NA_LIMITE_ETAT):
        raise api.Erreur(429, 'Trop de demandes, réessaie plus tard.')
    nouvel_an_assurer_tables(db)
    t = nouvel_an_maintenant()
    nouvel_an_preparer_cadeaux(db, t)
    m = nouvel_an_mode(db)
    prive = bool(api.sanction_active(db, jid, ('cadeaux', 'suspension')))
    fait, reclamees, comptees, refusees = nouvel_an_progres(db, jid)
    ouvert = _na_ouvert_aux_reclamations(m, t)
    api.joueur_vu(db, jid)
    return 200, {'actif': _na_actif(m, t), 'mode': m, 'phase': _na_phase(m, t), 'maintenant': t,
                 'debut': NA_DEBUT, 'minuit': NA_MINUIT, 'fin': NA_FIN, 'fin_cadeaux': NA_FIN_CADEAUX, 'prive': prive,
                 'reclamable': ouvert and not prive,
                 'cadeaux': _na_etat_cadeaux(db, jid, t, prive),
                 'resolutions': _na_liste_resolutions(fait, reclamees, ouvert and not prive),
                 'parties_comptees': comptees, 'parties_refusees': refusees}


def api_nouvel_an_reclamer(req, db):
    """Récupérer UNE résolution tenue (§ 6.4). Contrôles dans l'ordre du plan, puis la récompense est donnée ici, une seule
    fois : pièces dans un cadeau de la boîte (pas encore ouvert : le joueur l'ouvre), éclats ajoutés par le serveur."""
    d = req.json()
    jid = api.joueur_obligatoire(req, d)                                              # jeton (au moment de la requête)
    if not api.limite(db, 'nouvel_an:reclamer:' + jid, *NA_LIMITE_RECLAMER):
        raise api.Erreur(429, 'Trop de demandes, réessaie plus tard.')
    res = _na_resolution(d.get('resolution'))
    if not res:                                                                       # 1. résolution connue
        raise api.Erreur(400, 'Résolution inconnue.')
    rid = res['id']
    nouvel_an_assurer_tables(db)
    t = nouvel_an_maintenant()
    nouvelle = deja = None
    db.execute('BEGIN IMMEDIATE')                                                     # une seule fois (verrou d'écriture)
    try:
        if nouvel_an_mode(db) == 'off':                                               # 2. interrupteur
            raise api.Erreur(409, "Le Nouvel An est éteint pour l'instant.")
        if t < NA_DEBUT:                                                              # 3. dates (les VRAIES, même sur « on »)
            raise api.Erreur(409, "Le Nouvel An n'a pas encore commencé.")
        if t > NA_FIN_CADEAUX:
            raise api.Erreur(410, 'Trop tard : les résolutions de 2027 sont fermées.')
        if api.sanction_active(db, jid, ('cadeaux', 'suspension')):                  # 4. sanction
            raise api.Erreur(403, "Tes récompenses sont bloquées pour l'instant.")
        deja = db.execute('SELECT * FROM nouvel_an_resolutions WHERE joueur_id=? AND resolution=?', (jid, rid)).fetchone()
        if not deja:                                                                  # 5. déjà récupérée : rien de plus
            fait, _, _, _ = nouvel_an_progres(db, jid)                                # 6. compte refait DANS la transaction
            if fait[rid] < res['but']:
                raise api.Erreur(409, f'Pas encore tenue : {_na_texte_progres(res, fait[rid])}.')
            cid = None                                                                # 7. la récompense
            if res['pieces']:
                message = f"Bravo, tu as tenu ta résolution « {res['titre']} » ! Voici {res['pieces']} pièces."
                if res['eclats']:
                    message += f" Tes {res['eclats']} éclats d'esprit sont déjà dans ta réserve."
                cid = db.execute("""INSERT INTO cadeaux(titre, message, pieces, objets, cible, joueur_id, actif, cree_le, expediteur, origine)
                    VALUES (?,?,?, '[]', 'joueur', ?, 1, ?, ?, ?)""", (f"🎯 Résolution tenue : {res['titre']}", message[:200], res['pieces'],
                                                                      jid, t, NA_EXPEDITEUR, NA_ORIGINE)).lastrowid
                # dans la boîte tout de suite, PAS encore ouvert : le joueur l'ouvre lui-même (POST /api/boite/ouvrir)
                db.execute('INSERT INTO cadeaux_recus(cadeau_id, joueur_id, recu_le) VALUES (?,?,?)', (cid, jid, t))
            if res['eclats']:
                _na_ajouter_eclats(db, jid, res['eclats'], t)
            db.execute('INSERT INTO nouvel_an_resolutions(joueur_id, resolution, reclame_le, cadeau_id, pieces, eclats) VALUES (?,?,?,?,?,?)',
                       (jid, rid, t, cid, res['pieces'], res['eclats']))              # la CLÉ UNIQUE (joueur_id, resolution)
            nouvelle = {'cadeau_id': cid, 'pieces': res['pieces'], 'eclats': res['eclats'], 'reclame_le': t}
        db.execute('COMMIT')
    except sqlite3.IntegrityError:
        # deux demandes en même temps : la base n'en garde qu'une (clé primaire) → tout est annulé, on renvoie la 1re
        db.execute('ROLLBACK')
        nouvelle = None
        deja = db.execute('SELECT * FROM nouvel_an_resolutions WHERE joueur_id=? AND resolution=?', (jid, rid)).fetchone()
        if not deja:
            raise
    except BaseException:
        if db.in_transaction:
            db.execute('ROLLBACK')
        raise
    l = nouvelle or deja
    fait, reclamees, _, _ = nouvel_an_progres(db, jid)
    api.joueur_vu(db, jid)
    return 200, {'ok': True, 'deja': nouvelle is None, 'resolution': rid, 'cadeau_id': l['cadeau_id'], 'pieces': l['pieces'],
                 'eclats': l['eclats'], 'solde_eclats': _na_solde_eclats(db, jid),
                 'resolutions': _na_liste_resolutions(fait, reclamees, True)}


# ---------------------------------------------------------------- panel admin (page « 🎆 Nouvel An 2027 »)
def _na_qui_lot(db, jids):
    """Même format que les autres pages du panel : qui_lot de gestion.py, cherchée au moment de l'appel."""
    import gestion as _na_g
    return _na_g.qui_lot(db, jids)


def admin_nouvel_an(req, db):
    """L'interrupteur, les dates, les 2 cadeaux, les 5 résolutions, les dernières récupérées et les 9 cosmétiques."""
    api.session_admin(req, db, permission='evenements.voir')
    nouvel_an_assurer_tables(db)
    t = nouvel_an_maintenant()
    m = nouvel_an_mode(db)
    crees = {l['nom']: l for l in db.execute('SELECT * FROM nouvel_an_cadeaux')}
    cadeaux = []
    for c in NA_CADEAUX:
        l = crees.get(c['nom'])
        e = {'nom': c['nom'], 'titre': c['titre'], 'dispo_le': c['dispo_le'], 'contenu': _na_texte_recompense(c['pieces'], 0) + ' + '
             + ', '.join(NOUVEL_AN_OBJETS[o][0] for o in c['objets']), 'cadeau_id': None, 'cree_le': None, 'actif': None, 'recus': 0, 'ouverts': 0}
        if l:
            r = db.execute("""SELECT c.actif, (SELECT COUNT(*) FROM cadeaux_recus r WHERE r.cadeau_id=c.id AND r.annule_le IS NULL) AS recus,
                (SELECT COUNT(*) FROM cadeaux_recus r WHERE r.cadeau_id=c.id AND r.ouvert_le IS NOT NULL) AS ouverts FROM cadeaux c WHERE c.id=?""",
                           (l['cadeau_id'],)).fetchone()
            e.update(cadeau_id=l['cadeau_id'], cree_le=l['cree_le'], actif=bool(r['actif']) if r else False,
                     recus=r['recus'] if r else 0, ouverts=r['ouverts'] if r else 0)
        cadeaux.append(e)
    par_res = {l['resolution']: l['n'] for l in db.execute('SELECT resolution, COUNT(*) AS n FROM nouvel_an_resolutions GROUP BY resolution')}
    resolutions = [{'id': r['id'], 'titre': r['titre'], 'texte': r['texte'], 'but': r['but'], 'unite': r['unite'], 'pieces': r['pieces'],
                    'eclats': r['eclats'], 'recuperees': par_res.get(r['id'], 0)} for r in NA_RESOLUTIONS]
    tot = db.execute('SELECT COALESCE(SUM(pieces), 0), COALESCE(SUM(eclats), 0), COUNT(DISTINCT joueur_id) FROM nouvel_an_resolutions').fetchone()
    dernieres = db.execute('SELECT * FROM nouvel_an_resolutions ORDER BY reclame_le DESC, rowid DESC LIMIT 30').fetchall()
    noms = _na_qui_lot(db, [l['joueur_id'] for l in dernieres])
    titres = {r['id']: r['titre'] for r in NA_RESOLUTIONS}
    connus = _na_objets_catalogue()
    offerts = {o: c['court'] for c in NA_CADEAUX for o in c['objets']}
    objets = []
    for cle, (nom, prix) in NOUVEL_AN_OBJETS.items():
        categorie, id_ = cle.split(':')
        objets.append({'cle': cle, 'cat': categorie, 'id': id_, 'nom': nom, 'prix': prix,
                       'offert': f'cadeau « {offerts[cle]} »' if cle in offerts else None, 'dans_catalogue': cle in connus})
    return 200, {
        'nom': NA_NOM, 'sous_titre': NA_SOUS_TITRE, 'mode': m, 'modes': NOUVEL_AN_MODES, 'actif': _na_actif(m, t), 'phase': _na_phase(m, t),
        'debut': NA_DEBUT, 'minuit': NA_MINUIT, 'fin': NA_FIN, 'fin_cadeaux': NA_FIN_CADEAUX, 'maintenant': t,
        'cadeaux': cadeaux, 'resolutions': resolutions,
        'total': {'pieces': tot[0], 'eclats': tot[1], 'joueurs': tot[2],
                  'parties_event': db.execute('SELECT COUNT(*) FROM parties WHERE cree_le>=? AND cree_le<=?', (NA_DEBUT, NA_FIN)).fetchone()[0]},
        'maximums': {'pieces': sum(r['pieces'] for r in NA_RESOLUTIONS), 'eclats': sum(r['eclats'] for r in NA_RESOLUTIONS),
                     'cadeaux_pieces': sum(c['pieces'] for c in NA_CADEAUX)},
        'dernieres': [{'quand': l['reclame_le'], 'qui': noms.get(l['joueur_id']), 'code': api.code_court(l['joueur_id']),
                       'resolution': titres.get(l['resolution'], l['resolution']), 'recompense': _na_texte_recompense(l['pieces'], l['eclats'])}
                      for l in dernieres],
        'objets': objets, 'catalogue_ok': all(o['dans_catalogue'] for o in objets),
        'rarete_ok': 'nouvel_an' in (api.catalogue().get('raretes') or {}),
    }


def admin_nouvel_an_modifier(req, db):
    """L'interrupteur à 3 positions (auto / on / off) : evenements.modifier, jeton anti-CSRF, mot CONFIRMER, journal d'audit."""
    s = api.session_admin(req, db, ecriture=True, permission='evenements.modifier')
    d = req.json()
    mode = d.get('mode')
    if not isinstance(mode, str) or mode not in NOUVEL_AN_MODES:
        raise api.Erreur(400, 'Choisis Automatique, Allumé ou Éteint.')
    api.exiger_confirmation(d)
    t = nouvel_an_maintenant()
    db.execute('BEGIN IMMEDIATE')  # deux admins qui cliquent en même temps : un seul changement écrit au journal
    try:
        avant = nouvel_an_mode(db)
        if mode != avant:
            api.ecrire_reglage(db, 'nouvel_an', {'mode': mode})
            api.journaliser(db, s, f'Nouvel An 2027 : interrupteur « {NOUVEL_AN_MODES[avant]} » → « {NOUVEL_AN_MODES[mode]} »',
                            'evenements', 'nouvel_an', {'avant': avant, 'apres': mode}, req=req)
        db.execute('COMMIT')
    except BaseException:
        if db.in_transaction:
            db.execute('ROLLBACK')
        raise
    return 200, {'ok': True, 'mode': mode, 'actif': _na_actif(mode, t), 'phase': _na_phase(mode, t), 'inchange': mode == avant}


NOUVEL_AN_ROUTES = [
    ('GET', r'/api/nouvel_an/heure', api_nouvel_an_heure, True),          # Nouvel An 2027 : heure précise du serveur
    ('POST', r'/api/nouvel_an/etat', api_nouvel_an_etat, True),           # cadeaux + résolutions du joueur
    ('POST', r'/api/nouvel_an/reclamer', api_nouvel_an_reclamer, True),   # récupérer une résolution tenue
    ('GET', r'/api/admin/nouvel_an', admin_nouvel_an, False),             # page « 🎆 Nouvel An 2027 » du panel
    ('POST', r'/api/admin/nouvel_an', admin_nouvel_an_modifier, False),   # interrupteur auto / on / off
]
# ==== FIN SECTION NOUVEL AN ====


# ================================================================ routes (passent avant celles d'api.py)
ROUTES = [
    ('GET', r'/api/jeu', api_jeu, True),
    ('POST', r'/api/boite', api_boite, True),
    ('POST', r'/api/boite/ouvrir', api_boite_ouvrir, True),
    ('POST', r'/api/boite/avertissement', api_avertissement_lu, True),
    ('POST', r'/api/profil', api_profil, True),
    ('POST', r'/api/signalements', api_signalement, True),
    ('POST', r'/api/cargaison', api_cargaison, True),
    ('POST', r'/api/compte/charger', api_compte_charger, True),
    ('POST', r'/api/compte/sauvegarder', api_compte_sauvegarder, True),
    ('POST', r'/api/compte/code', api_compte_code, True),
    ('POST', r'/api/compte/recuperer', api_compte_recuperer, True),
    ('POST', r'/api/cargaison/reclamer', api_cargaison_reclamer, True),
    ('POST', r'/api/esprit/exporter', api_esprit_exporter, True),
    ('POST', r'/api/eclats', api_eclats, True),
    ('POST', r'/api/eclats/gagner', api_eclats_gagner, True),
    ('POST', r'/api/eclats/depenser', api_eclats_depenser, True),
    ('POST', r'/api/esprits/niveaux', api_esprits_niveaux, True),
    ('POST', r'/api/esprit/perdre', api_esprit_perdre, True),
    ('POST', r'/api/esprit/recuperer', api_esprit_recuperer, True),
    ('POST', r'/api/regles/accepter', api_regles_accepter, True),
    ('POST', r'/api/boite/liaison', api_liaison_repondre, True),
    ('POST', r'/api/staff/verifier', api_staff_verifier, True),
    ('GET', r'/api/admin/tableau', admin_tableau, False),
    ('GET', r'/api/admin/serveur', admin_serveur, False),
    ('GET', r'/api/admin/compte', admin_compte, False),
    ('POST', r'/api/admin/mdp', admin_mdp, False),
    ('POST', r'/api/admin/liaison', admin_liaison_demander, False),
    ('DELETE', r'/api/admin/liaison', admin_liaison_retirer, False),
    ('DELETE', r'/api/admin/sessions/(s[0-9a-f]{10})', admin_session_fermer, False),
    ('GET', r'/api/admin/admins', admin_admins, False),
    ('POST', r'/api/admin/admins', admin_admin_creer, False),
    ('POST', r'/api/admin/admins/(\d+)', admin_admin_modifier, False),
    ('DELETE', r'/api/admin/admins/(\d+)', admin_admin_supprimer, False),
    ('GET', r'/api/admin/journal', admin_journal, False),
    ('GET', r'/api/admin/sauvegardes', admin_sauvegardes, False),
    ('POST', r'/api/admin/sauvegardes', admin_sauvegarde_creer, False),
    ('POST', r'/api/admin/sauvegardes/restaurer', admin_sauvegarde_restaurer, False),
    ('GET', r'/api/admin/joueurs', admin_joueurs, False),
    ('GET', r'/api/admin/joueurs/(j[0-9a-fA-F]{8})', admin_joueur, False),
    ('POST', r'/api/admin/joueurs/(j[0-9a-fA-F]{8})/surnom', admin_joueur_surnom, False),
    ('POST', r'/api/admin/joueurs/(j[0-9a-fA-F]{8})/code-sauvegarde', admin_joueur_code_sauvegarde, False),
    ('GET', r'/api/admin/sanctions', admin_sanctions, False),
    ('POST', r'/api/admin/sanctions', admin_sanction_creer, False),
    ('POST', r'/api/admin/sanctions/(\d+)/lever', admin_sanction_lever, False),
    ('GET', r'/api/admin/signalements', admin_signalements, False),
    ('POST', r'/api/admin/signalements/(\d+)', admin_signalement_modifier, False),
    ('GET', r'/api/admin/cadeaux', admin_cadeaux, False),
    ('GET', r'/api/admin/cadeaux/problemes', admin_cadeaux_problemes, False),
    ('GET', r'/api/admin/cadeaux/(\d+)/livraisons', admin_cadeau_livraisons, False),
    ('POST', r'/api/admin/cadeaux/(\d+)/annuler', admin_cadeau_annuler, False),
    ('POST', r'/api/admin/cadeaux/(\d+)/renvoyer', admin_cadeau_renvoyer, False),
    ('GET', r'/api/admin/cosmetiques', admin_cosmetiques, False),
    ('POST', r'/api/admin/cosmetiques', admin_cosmetique_modifier, False),
    ('POST', r'/api/admin/cosmetiques/ajouts', admin_cosmetique_ajouter, False),
    ('POST', r'/api/admin/cosmetiques/ajouts/actif', admin_cosmetique_ajout_actif, False),
    ('POST', r'/api/admin/collections', admin_collection, False),
    ('GET', r'/api/admin/boutique', admin_boutique, False),
    ('POST', r'/api/admin/boutique', admin_boutique_modifier, False),
    ('POST', r'/api/admin/promotions', admin_promo_creer, False),
    ('POST', r'/api/admin/promotions/(\d+)', admin_promo_modifier, False),
    ('DELETE', r'/api/admin/promotions/(\d+)', admin_promo_supprimer, False),
    ('GET', r'/api/admin/esprits', admin_esprits, False),
    ('POST', r'/api/admin/esprits', admin_esprits_modifier, False),
    ('GET', r'/api/admin/programme', admin_programme, False),
    ('POST', r'/api/admin/programme', admin_programme_modifier, False),
    ('GET', r'/api/admin/evenements', admin_evenements, False),
    ('POST', r'/api/admin/evenements', admin_evenement_creer, False),
    ('POST', r'/api/admin/evenements/(\d+)', admin_evenement_modifier, False),
    ('DELETE', r'/api/admin/evenements/(\d+)', admin_evenement_supprimer, False),
    ('GET', r'/api/admin/cargaisons', admin_cargaisons, False),
    ('GET', r'/api/admin/modes', admin_modes, False),          # Modes : nouveaux modes et cartes réservés au staff
    ('POST', r'/api/admin/modes', admin_modes_modifier, False),
]
if NOEL_BRANCHE:  # Noël Givré, débranché le 26/12/2026 (« c fini noël ») : ces 4 routes n'existent pas tant que c'est False
    ROUTES += [
        ('POST', r'/api/noel/calendrier', api_noel_calendrier, True),   # calendrier de l'Avent
        ('POST', r'/api/noel/ouvrir', api_noel_ouvrir, True),
        ('GET', r'/api/admin/noel', admin_noel, False),                 # interrupteur + statistiques du calendrier
        ('POST', r'/api/admin/noel', admin_noel_modifier, False),
    ]
ROUTES += NOUVEL_AN_ROUTES  # Nouvel An 2027 : /api/nouvel_an/heure, /etat, /reclamer, /api/admin/nouvel_an
