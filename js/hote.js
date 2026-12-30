// Le "cerveau" de la partie : tourne chez celui qui héberge (ou en solo).
// Il décide des dégâts, des constructions, du butin, de la zone et fait jouer les bots.
import { hasard, angleVers, arrondi, borner } from './outils.js';
import { OBJETS, RARETES, tirerButin, LISTE_ARMES, butinRavitaillement } from './armes.js';
import { rayonBoite, DEMI, CASE } from './monde.js';
import { creerPlanZone, etatZone, creerDirigeable, posDirigeable, cibleConstruction, PV_CONSTR, memeEquipe, posRavito, MODES, modeValide, VITESSES_ZONE, DEFIS_ENTRAINEMENT, posCargaison, CARGO, modeChoisi, carteDuMode } from './partage.js';
import { nettoyerLook, lookAuHasard, LOOK_DEFAUT, lookAStaff, retirerStaffDuLook } from './boutique.js';
import { URL_API, verifierStaff, niveauxEsprits } from './retours.js';
import { VERSION_REGLES } from './regles.js';
import { SAISON, GRAINE_ILE } from './saison.js';
import { bonusEnCours } from './cadeaux.js'; // bonus « Butin de fête » lancé depuis l'espace admin
import { moduleDe, appeler } from './modes.js'; // Modes : crochets des nouveaux modes
import { ficheCarte, signatureCarte, VERSION_CONTENU } from './cartes.js'; // Modes : cartes des modes
import * as O from './carte_outils.js'; // Modes : graphe des bots (chemin)
// Modes : les bots savent maintenant rebondir sur les champignons (majBot, cartes de mode) : un saut du graphe coûte
// donc 8 m de plus qu'un pas (au lieu de 1000 = jamais), comme prévu dans js/carte_outils.js.
O.reglerCoutSaut(8);
// rareté de collection de chaque esprit (aspect seulement) et référence publique (signalements) : vérifiées ici
const RARETES_OK = new Set(['commun', 'rare', 'epique', 'legendaire']);
function nettoyerEsp(e) {
  const r = {};
  if (e && typeof e === 'object') for (const [t, v] of Object.entries(e)) if (typeof t === 'string' && t.length < 16 && RARETES_OK.has(v)) r[t] = v;
  return r;
}
const nettoyerRef = r => (typeof r === 'string' && /^[0-9a-f]{12}$/.test(r) ? r : null);
// esprit de départ : un esprit de sa collection (annoncée), choisi dans l'accueil
const nettoyerDepart = (t, esp) => (typeof t === 'string' && ESPRITS[t] && esp && esp[t] ? t : null);
// niveau de chaque esprit (améliorés depuis l'accueil) : { type: 2 ou 3 } ; l'hôte les revérifie auprès du serveur au début de la partie
function nettoyerNiv(n) {
  const r = {};
  if (n && typeof n === 'object') for (const [t, v] of Object.entries(n).slice(0, 80)) if (typeof t === 'string' && t.length < 16 && (v === 2 || v === 3)) r[t] = v;
  return r;
}
const nettoyerBadge = b => (typeof b === 'string' && /^[0-9a-f]{32}$/.test(b) ? b : null);
import { ESPRITS, espritAuHasard, placerSanctuaires, RECHARGE_SANCTUAIRE, DUREE_ESPRIT_TOMBE, EXPORT, PORTEE_CAPTURE, CARAPACE, REGEN, BOURGEON, VITESSE_MOBILITE,
  FEU, GLACE, FOUDRE, VENT, NATURE, OMBRE, ETOILE, don, pouvoirDe, NIVEAUX, ECLATS, niveauDe, forceEsprit, rechargeEsprit, plusFort, pouvoirAuNiveau } from './esprits.js';
// Les ronces de Racine, écrites comme les pièges des esprits « à réglages »
const PIEGE_RONCES = { rayon: NATURE.rayon, degats: NATURE.degats, gel: [NATURE.duree, NATURE.facteur], vie: NATURE.vie, max: NATURE.max };

const NOMS_BOTS = ['Patate', 'Croquette', 'Tartiflette', 'Grumeau', 'Moustache', 'Biscotte', 'Pépito', 'Cornichon',
  'Raclette', 'Chaussette', 'Gaufrette', 'Nougat', 'Saucisson', 'Crumble', 'Pistache', 'Bretzel', 'Kiwi', 'Radis',
  'Brioche', 'Panda', 'Flan', 'Navet', 'Clafoutis', 'Mammouth', 'Pingouin', 'Tofu', 'Cookie', 'Hérisson', 'Bigoudi', 'Pruneau'];
const COULEURS_BOTS = ['#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#1abc9c', '#3498db', '#9b59b6', '#e84393', '#95a5a6', '#6c5ce7', '#00cec9', '#fd79a8'];
const ERREUR_BOTS = [0.1, 0.055, 0.025];
const VALEUR_ARME = { pistolet: 1, smg: 2, pompe: 2.6, fusil: 3, sniper: 2.4 };
const valeurArme = a => (VALEUR_ARME[a.objet] || 0) + (a.rarete || 0) * 0.8;
const propre = (t, max) => String(t || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

export class Hote {
  constructor(reseau, jeu) {
    this.reseau = reseau;
    this.jeu = jeu;
    this.salon = new Map();
    this.options = { bots: 39, difficulte: 1, mode: 'br', vitesseZone: 'normale', matsDepart: 0, fete: false, entrainement: false };
    this.regles = MODES.br; this.objectif = 0;
    this.chatT = new Map();
    this.enCours = false;
    this.joueurs = new Map();
    reseau.surMessageHote = (de, m) => this.recevoir(de, m);
    reseau.surDepart = id => this.depart(id);
  }

  diffuserSalon() {
    // Modes : l'hôte du staff ajoute son « badge de partie » (donné par le serveur, lié au code de la partie : js/jeu.js,
    // badgeDePartie) ; l'invité le fait vérifier avant d'accepter un mode ou une carte réservés. Rien pour les autres.
    const bp = this.jeu && this.jeu.badgePartie ? this.jeu.badgePartie() : null;
    this.reseau.diffuser({
      t: 'salon', code: this.reseau.code, enCours: this.enCours, options: this.options,
      joueurs: bp ? [...this.salon.values()].map(p => (p.hote ? { ...p, bp } : p)) : [...this.salon.values()],
    });
  }

  depart(id) {
    const p = this.salon.get(id);
    this.salon.delete(id);
    if (this.enCours) {
      const j = this.joueurs.get(id);
      if (j && j.vivant) this.eliminer(id, null, 'deconnexion');
      if (p) this.reseau.diffuser({ t: 'info', texte: p.nom + ' a quitté la partie' });
    }
    this.diffuserSalon();
  }

  // Tenue Staff : seulement pour les vrais comptes du staff. Le joueur envoie la preuve (badge) que le serveur lui a donnée,
  // l'hôte la fait vérifier par le serveur ; sans preuve valable, la tenue est remplacée par la tenue de base pour tout le monde.
  controlerStaff(de) {
    const p = this.salon.get(de);
    if (!p || !lookAStaff(p.look)) return; // une pièce de l'ensemble Staff suffit (tenue, casquette, pioche, skin d'arme…)
    const cle = (p.ref || '') + ':' + (p.badge || '');
    if (p.staffOk === cle) return; // déjà vérifié : c'est bien du staff
    if (!URL_API || !p.ref || !p.badge || p.staffNon === cle) { retirerStaffDuLook(p.look); return; }
    if (p.staffVerif === cle) return; // vérification en cours
    p.staffVerif = cle;
    verifierStaff([{ ref: p.ref, badge: p.badge }]).then(d => {
      const q = this.salon.get(de);
      if (!q) return;
      if (Array.isArray(d.staff) && d.staff.includes(q.ref)) { q.staffOk = cle; return; }
      q.staffNon = cle;
      if (retirerStaffDuLook(q.look)) this.diffuserSalon();
    }).catch(() => { const q = this.salon.get(de); if (q) q.staffVerif = null; }); // serveur injoignable : on ne punit pas un vrai staff
  }

  recevoir(de, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'bonjour') {
      // même saison = même île : sinon les deux jeux construiraient des îles différentes (murs invisibles, coffres décalés…)
      if (m.saison !== SAISON) {
        if (de !== this.reseau.monId) {
          this.reseau.envoyerA(de, m.saison === undefined ? { t: 'reglesRequises', version: VERSION_REGLES + 1 } : { t: 'versionRequise', saison: SAISON });
          setTimeout(() => this.reseau.exclure(de), 200);
        }
        return;
      }
      // règles obligatoires : un joueur qui ne les a pas acceptées (ou dont le jeu est trop vieux) n'entre pas dans le salon
      if (!(Number(m.regles) >= VERSION_REGLES)) {
        if (de !== this.reseau.monId) {
          this.reseau.envoyerA(de, { t: 'reglesRequises', version: VERSION_REGLES });
          setTimeout(() => this.reseau.exclure(de), 200);
        }
        return;
      }
      // Tournois : le salon d'un match n'accepte que l'adversaire attendu (sa ref publique est donnée par le serveur)
      if (this.tournoi && de !== this.reseau.monId && !this.tournoi.attendus.includes(nettoyerRef(m.ref))) {
        this.reseau.envoyerA(de, { t: 'info', texte: 'Ce salon est un match de tournoi.' });
        setTimeout(() => this.reseau.exclure(de), 200);
        return;
      }
      let nom = propre(m.nom, 16) || 'Joueur';
      // deux joueurs avec le même pseudo : on ajoute un numéro
      const pris = new Set([...this.salon.values()].filter(p => p.id !== de).map(p => p.nom));
      if (pris.has(nom)) { let k = 2; while (pris.has(nom.slice(0, 13) + ' ' + k)) k++; nom = nom.slice(0, 13) + ' ' + k; }
      this.salon.set(de, { id: de, nom, couleur: /^#[0-9a-f]{6}$/i.test(m.couleur) ? m.couleur : '#3498db', hote: de === this.reseau.monId, look: nettoyerLook(m.look),
        esp: nettoyerEsp(m.esp), niv: nettoyerNiv(m.niv), ref: nettoyerRef(m.ref), badge: nettoyerBadge(m.staff) });
      this.salon.get(de).depart = nettoyerDepart(m.depart, this.salon.get(de).esp);
      this.controlerStaff(de);
      this.reseau.envoyerA(de, { t: 'bienvenue', id: de, enCours: this.enCours, saison: SAISON });
      this.diffuserSalon();
      return;
    }
    if (m.t === 'look') {
      const p = this.salon.get(de);
      if (p) {
        p.look = nettoyerLook(m.look); p.esp = nettoyerEsp(m.esp); p.niv = nettoyerNiv(m.niv); p.depart = nettoyerDepart(m.depart, p.esp); if (/^#[0-9a-f]{6}$/i.test(m.couleur)) p.couleur = m.couleur;
        if (!p.ref) p.ref = nettoyerRef(m.ref);
        p.badge = nettoyerBadge(m.staff) || p.badge;
        this.controlerStaff(de);
        this.diffuserSalon();
      }
      return;
    }
    if (m.t === 'ping') { this.reseau.envoyerA(de, { t: 'pong', c: +m.c || 0 }); return; }
    if (m.t === 'chat') {
      const p = this.salon.get(de);
      const texte = propre(m.texte, 80);
      const maintenant = performance.now();
      if (!p || !texte || maintenant - (this.chatT.get(de) || 0) < 600) return;
      this.chatT.set(de, maintenant);
      this.reseau.diffuser({ t: 'chat', id: de, nom: p.nom, couleur: p.couleur, texte, rapide: !!m.rapide });
      return;
    }
    if (m.t === 'exclure') {
      // seul l'hôte peut exclure quelqu'un
      if (de !== this.reseau.monId || m.id === this.reseau.monId || !this.salon.has(m.id)) return;
      const p = this.salon.get(m.id);
      this.reseau.exclure(m.id);
      this.depart(m.id);
      this.reseau.diffuser({ t: 'info', texte: p.nom + ' a été exclu' });
      return;
    }
    if (!this.enCours) return;
    const j = this.joueurs.get(de);
    switch (m.t) {
      case 'etat':
        if (j && j.vivant) {
          j.x = +m.x || 0; j.y = +m.y || 0; j.z = +m.z || 0; j.ry = +m.ry || 0; j.rx = +m.rx || 0;
          j.f = m.f | 0; j.a = String(m.a || ''); j.ph = String(m.ph || 'sol'); j.em = String(m.em || '').slice(0, 20);
        }
        break;
      case 'touche':
        // l'arme annoncée doit être un vrai objet du jeu (sinon : pioche), pour qu'un joueur ne s'invente pas une arme « zone » ou « esprit »
        if (j && j.vivant) this.blesser(m.cible, borner(+m.deg || 0, 0, 260), de, typeof m.arme === 'string' && Object.hasOwn(OBJETS, m.arme) ? m.arme : 'pioche', m.tete);
        break;
      case 'explosion': {
        // un explosif à la fois, pas trop loin du lanceur
        if (!j || !j.vivant || !OBJETS[m.arme] || !OBJETS[m.arme].rayon) break;
        if (this.temps - (j.boumT ?? -9) < 0.5) break;
        const x = +m.x || 0, y = +m.y || 0, z = +m.z || 0;
        if (Math.hypot(x - j.x, z - j.z) > 400) break;
        j.boumT = this.temps;
        this.exploser(de, x, y, z, m.arme);
        break;
      }
      case 'projectile':
        if (j && j.vivant && Array.isArray(m.o) && Array.isArray(m.v)) this.reseau.diffuser({ t: 'projectile', type: m.type === 'grenade' ? 'grenade' : 'roquette', o: m.o.slice(0, 3).map(Number), v: m.v.slice(0, 3).map(Number), duree: borner(+m.duree || 0, 0, 10), par: de });
        break;
      case 'chute':
        if (j && j.vivant) this.blesser(de, borner(+m.deg || 0, 0, 100), null, 'chute');
        break;
      case 'ouvrirRavito': this.ouvrirRavito(de, m.id | 0); break;
      case 'ouvrirCargo': this.ouvrirCargo(de, String(m.id || '')); break;
      case 'esprit': {
        const sa = this.sanctuaires && this.sanctuaires[m.id | 0];
        if (!j || !j.vivant || !sa || !sa.dispo) break;
        // même règle que pour ramasser : près du sanctuaire (position de l'hôte, ou celle envoyée si elle est crédible)
        const pres = (x, y, z) => Math.hypot(sa.x - x, sa.z - z) <= PORTEE_CAPTURE + 1.5 && Math.abs(sa.y - y) <= 3;
        const mx = +m.x, my = +m.y, mz = +m.z;
        const credible = Number.isFinite(mx) && Number.isFinite(mz) && Math.hypot(mx - j.x, mz - j.z) <= 6 && Math.abs(my - j.y) <= 4;
        if (pres(j.x, j.y, j.z) || (credible && pres(mx, my, mz))) this.capturer(j, sa);
        break;
      }
      case 'pouvoir': this.pouvoir(j, m); break;
      case 'degatsConstr': this.abimer(m.cle, borner(+m.deg || 0, 0, 300)); break;
      case 'construire': if (j && j.vivant) this.construire(de, m); break;
      case 'recolte': this.recolter(m.type, m.id | 0, +m.deg || 0); break;
      case 'ramasser': {
        const b = this.butins.get(m.id);
        if (!j || !j.vivant) break;
        if (!b) { this.reseau.envoyerA(de, { t: 'refusRamasser', id: m.id, raison: 'parti' }); break; }
        // l'hôte vérifie que le joueur est vraiment à côté (anti-triche). La position envoyée avec la demande
        // compte aussi (l'hôte a un peu de retard sur un téléphone ou une connexion lente), si elle est crédible.
        const loin = b.objet === 'munitions' || b.objet === 'materiaux' || b.objet === 'eclats' ? Math.max(4.5, don(j.esprit, 'aimant', 0) + 1.5) : 4.5; // Magno (aimant)
        const pres = (x, y, z) => Math.hypot(b.x - x, b.z - z) <= loin && Math.abs(b.y - y) <= 3.5;
        const mx = +m.x, my = +m.y, mz = +m.z;
        const credible = Number.isFinite(mx) && Number.isFinite(my) && Number.isFinite(mz) && Math.hypot(mx - j.x, mz - j.z) <= 6 && Math.abs(my - j.y) <= 4;
        if (!pres(j.x, j.y, j.z) && !(credible && pres(mx, my, mz))) { this.reseau.envoyerA(de, { t: 'refusRamasser', id: m.id, raison: 'loin' }); break; }
        this.butins.delete(m.id);
        this.reseau.diffuser({ t: 'butin-', id: m.id, par: de, b });
        if (b.objet === 'eclats' && !this.options.entrainement) this.donnerEclats(j, (j.eclats | 0) + Math.max(1, b.qte | 0), Math.max(1, b.qte | 0));
        break;
      }
      case 'exporter': {
        // Export d'un esprit vers la collection : sur un vrai autel, différent de celui où il a été pris, 3 par partie au plus
        const sa = this.sanctuaires && this.sanctuaires[m.id | 0];
        if (!j || !j.vivant || !j.esprit || j.esprit.choisi || !sa || sa.tombe || this.options.entrainement) break;
        if (sa.id === j.esprit.autel || (j.exports | 0) >= EXPORT.parPartie) break;
        const pres = (x, y, z) => Math.hypot(sa.x - x, sa.z - z) <= PORTEE_CAPTURE + 1.5 && Math.abs(sa.y - y) <= 3;
        const mx = +m.x, my = +m.y, mz = +m.z;
        const credible = Number.isFinite(mx) && Number.isFinite(mz) && Math.hypot(mx - j.x, mz - j.z) <= 6 && Math.abs(my - j.y) <= 4;
        if (!pres(j.x, j.y, j.z) && !(credible && pres(mx, my, mz))) break;
        const type = j.esprit.type;
        j.esprit = null; j.exports = (j.exports | 0) + 1;
        this.reseau.diffuser({ t: 'espritLibre', id: de });
        this.reseau.diffuser({ t: 'exporte', id: de, type, s: sa.id });
        break;
      }
      case 'ouvrir': {
        const c = this.monde.coffres[m.id | 0];
        if (j && j.vivant && c && Math.hypot(c.x - j.x, c.z - j.z) < 5 && Math.abs(c.y - j.y) < 3.5) this.ouvrirCoffre(m.id | 0);
        break;
      }
      case 'jeter':
        for (const it of (m.objets || []).slice(0, 8)) {
          if (!OBJETS[it.objet] || it.objet === 'eclats') continue;
          const a = Math.random() * 6.28, d = m.objets.length > 1 ? 0.6 + Math.random() * 1.2 : 0.8;
          this.creerButin({ objet: it.objet, rarete: it.rarete | 0, qte: it.qte | 0, mun: it.mun | 0 }, +m.x + Math.cos(a) * d, +m.y + 0.1, +m.z + Math.sin(a) * d);
        }
        break;
      case 'soin':
        if (j && j.vivant) {
          const plafond = borner(+m.plafond || 100, 0, 100);
          if (m.pv && j.pv < plafond) j.pv = Math.min(plafond, j.pv + borner(+m.pv, 0, 100));
          if (m.b && j.bouclier < plafond) j.bouclier = Math.min(plafond, j.bouclier + borner(+m.b, 0, 100));
          this.reseau.diffuser({ t: 'pv', id: de, pv: j.pv, b: j.bouclier });
        }
        break;
      case 'tir':
        this.reseau.diffuser({ t: 'tir', o: m.o, d: m.d, a: m.a, par: de });
        break;
    }
  }

  // ---------- Début de partie ----------
  demarrer() {
    const graine = Math.floor(Math.random() * 1e9);
    // identifiant de la partie (relié aux avis envoyés à la fin)
    this.partieId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    // Tournois : un match = Mêlée 1 contre 1 sur l'île, sans bot ni esprit de départ ; « point décisif » remis à zéro
    if (this.tournoi) { Object.assign(this.options, { mode: 'melee', bots: 0, carte: null, fete: false, entrainement: false }); for (const p of this.salon.values()) p.depart = null; }
    this.pointDecisif = false;
    // Modes : mode et carte. Un mode ou une carte réservés ne sont lancés que si l'hôte y a accès (staff vérifié par le
    // serveur, ou ouverts à tous par l'espace admin) ; sinon, Battle Royale / l'île, comme avant.
    const acces = this.jeu.acces ? this.jeu.acces() : null;
    this.options.mode = modeChoisi(modeValide(this.options.mode), acces);
    const fiche = ficheCarte(carteDuMode(this.options.mode, this.options.carte, acces));
    this.carte = fiche.id;
    const monde = this.jeu.preparerMonde(fiche.graine, fiche.id); // l'île de la saison (ou la carte du mode) ; la graine tirée sert au butin, à la zone, au dirigeable
    this.monde = monde;
    const surCarte = this.surCarte = !!monde.carteFinie; // Modes : une carte de mode (sinon : l'île, exactement comme avant)
    const sig = surCarte ? signatureCarte(monde) : null; // Modes : empreinte de la carte neuve (l'invité compare la sienne)
    this.module = moduleDe(this.options.mode); // Modes : null pour les 10 modes d'avant
    const R = this.rayon = surCarte ? monde.rayonJeu : DEMI; // Modes
    const r = hasard(graine ^ 0x5bd1e995);
    this.r = r;
    this.joueurs.clear();
    let n = 0;
    this.options.entrainement = this.options.mode === 'entrainement';
    const regles = this.regles = MODES[this.options.mode]; // ce que le mode change (voir partage.js)
    const taille = regles.taille;
    // équipes : les joueurs du salon d'abord (les potes ensemble), puis les bots complètent
    // Modes : avec « equipes » (Rouges contre Bleus), tout le monde est réparti en alternance (1, 2, 1, 2…)
    const nbEquipes = this.nbEquipes = regles.equipes | 0;
    const equipeDe = k => (nbEquipes > 1 ? 1 + (k % nbEquipes) : taille > 1 ? 1 + Math.floor(k / taille) : 0);
    const couleurEquipe = e => (nbEquipes > 1 && regles.couleursEquipes ? regles.couleursEquipes[e - 1] : null);
    for (const p of this.salon.values()) {
      const j = this.nouveauJoueur(p.id, p.nom, p.couleur, false, n); j.look = p.look; j.esp = p.esp || {}; j.nivEsp = p.niv || {}; j.depart = p.depart || null; j.ref = p.ref || null; j.equipe = equipeDe(n); n++; this.joueurs.set(p.id, j);
      if (couleurEquipe(j.equipe)) j.couleur = couleurEquipe(j.equipe); // Modes
    }
    const noms = NOMS_BOTS.slice().sort(() => Math.random() - 0.5);
    const placesMannequins = surCarte && this.options.entrainement && monde.objectifs && Array.isArray(monde.objectifs.mannequins) ? monde.objectifs.mannequins : null; // Modes : Camp
    for (let k = 0; k < this.options.bots; k++) {
      const id = 'bot' + k;
      const nomBot = this.options.entrainement ? 'Mannequin ' + (k + 1) : 'Bot ' + noms[k % noms.length];
      const b = this.nouveauJoueur(id, nomBot, COULEURS_BOTS[k % COULEURS_BOTS.length], true, n);
      b.look = lookAuHasard(); b.equipe = equipeDe(n); n++;
      if (couleurEquipe(b.equipe)) b.couleur = couleurEquipe(b.equipe); // Modes
      b.mannequin = this.options.entrainement;
      if (b.mannequin && placesMannequins && placesMannequins.length) {
        // Modes : au Camp, les mannequins sont plantés sur leurs places (stand de tir), décalés s'il y en a plus que de places
        const pl = placesMannequins[k % placesMannequins.length], tour = Math.floor(k / placesMannequins.length);
        const x = pl.x + (tour ? Math.cos(k * 2.4) * 1.5 * tour : 0), z = pl.z + (tour ? Math.sin(k * 2.4) * 1.5 * tour : 0);
        b.x = x; b.z = z; b.y = this.solCarte(x, z, pl.y) + 0.2; b.ph = 'sol'; b.ry = Number.isFinite(pl.ry) ? pl.ry : 0;
        b.placeMannequin = { x: b.x, y: b.y, z: b.z, ry: b.ry };
      } else if (b.mannequin) {
        // un mannequin est planté au sol près du centre (il ne saute pas du dirigeable)
        const p = this.pointTerre(r, 0, 0, 40);
        const h = monde.lancerRayon(p.x, 160, p.z, 0, -1, 0, 320);
        b.x = p.x; b.z = p.z; b.y = (h ? h.y : monde.hauteurTerrain(p.x, p.z)) + 0.2; b.ph = 'sol'; b.ry = r() * Math.PI * 2;
      }
      this.joueurs.set(id, b);
    }
    // Modes : carte « au sol » : chacun démarre sur sa place d'apparition (pas de dirigeable)
    const auSol = this.auSol = surCarte && monde.apparition === 'sol';
    if (auSol) this.placerAuSol();
    this.nbUnites = new Set([...this.joueurs.values()].map(j => (j.equipe ? 'e' + j.equipe : j.id))).size;
    this.butins = new Map(); this.prochainButin = 1;
    const listeButins = [];
    // butin de fête : coché dans le salon, voulu par le mode (Éclair), événement « butin de fête » du programme du jour,
    // ou bonus « Butin de fête » lancé depuis l'espace admin. Lu ICI, au début de la partie : c'est l'hôte qui tire
    // tout le butin (au sol et dans les coffres) et l'envoie aux autres, donc c'est pareil pour tous les joueurs.
    const feteJour = !this.options.entrainement && !!((this.jeu.evenementDuJour && this.jeu.evenementDuJour('fete')) || bonusEnCours('fete'));
    const fete = this.fete = !!(this.options.fete || regles.fete || feteJour);
    this.butinsFixes = []; // Modes : armes posées par la carte (râteliers), qui reviennent « retour » secondes après avoir été prises
    for (const pt of monde.pointsButin) {
      if (surCarte && pt.fixe) { // Modes
        const b = this.creerButin({ objet: pt.fixe.objet, rarete: pt.fixe.rarete | 0, ...this.quantiteFixe(pt.fixe.objet) }, pt.x, pt.y, pt.z, false);
        listeButins.push(b);
        this.butinsFixes.push({ pt, id: b.id, revient: 0 });
        continue;
      }
      if (surCarte && regles.butin === 'carte') continue; // Modes : seulement le butin posé par la carte
      if (pt.bonus || fete || r() < 0.75) listeButins.push(this.creerButin(tirerButin(r, !!pt.bonus, fete), pt.x, pt.y, pt.z, false));
    }
    // éclats d'esprit posés un peu partout (un point de butin sur 8 environ)
    if (!this.options.entrainement) for (const pt of monde.pointsButin) {
      if (Math.random() < ECLATS.sol) listeButins.push(this.creerButin({ objet: 'eclats', rarete: 3, qte: ECLATS.tas }, pt.x + 0.7, pt.y, pt.z + 0.5, false));
    }
    // Modes : sur une carte de mode, les bots ne visent que les objets POSÉS par la carte (au départ, et les armes des
    // râteliers qui reviennent), pas les armes jetées qui s'entassent autour des râteliers (null sur l'île : comme avant)
    this.butinsPoses = surCarte ? new Set(listeButins.map(b => b.id)) : null;
    this.dirigeable = auSol ? null : surCarte ? creerDirigeable(r, null, monde) : creerDirigeable(r); // Modes
    this.zone = creerPlanZone(r, monde, this.options);
    // Mêlée : la zone est petite, le dirigeable passe au-dessus (sur l'île seulement : une carte de mode a sa propre zone)
    const centreFixe = regles.zoneFixe && !surCarte ? { x: this.zone[0].x0, z: this.zone[0].z0 } : null;
    if (centreFixe) this.dirigeable = creerDirigeable(r, centreFixe);
    // objectif d'éliminations (toujours moins que le nombre de joueurs)
    this.objectif = regles.objectif ? Math.max(3, Math.min(regles.objectif, this.joueurs.size - 1)) : 0;
    if (regles.objectifEquipe) this.objectif = regles.objectifEquipe; // Modes : points d'équipe (Rouges contre Bleus)
    this.scores = nbEquipes > 1 ? new Array(nbEquipes + 1).fill(0) : null; // Modes : [_, Rouges, Bleus]
    this.prolongation = false; this.modeT = 0; this.modeEnvoi = '';
    this.ravitos = new Map(); this.prochainRavito = 1;
    this.cargo = null;
    // (saison 2 : île 4× plus grande → 5 ravitaillements, aux moments des étapes de la zone, plus longues)
    this.planRavitos = surCarte || regles.ravitos === false ? [] // Modes : pas de ravitaillements sur une carte de mode
      : this.options.entrainement ? [25, 90, 160] : [110, 220, 330, 440, 550].map(t => t * (VITESSES_ZONE[this.options.vitesseZone] || 1));
    this.soinT = 0;
    this.constrPV = new Map();
    this.arbresPV = new Map(); this.rochersPV = new Map();
    this.coffresOuverts = new Set();
    // Sanctuaires des esprits élémentaires
    const nbSanct = this.options.entrainement ? 4 : Math.max(9, Math.min(16, 7 + Math.ceil(this.joueurs.size / 5)));
    if (surCarte) this.sanctuaires = this.autelsDeCarte(r, nbSanct).map(sa => ({ ...sa, dispo: true, retour: 0 })); // Modes
    else this.sanctuaires = placerSanctuaires(monde, r, nbSanct, this.options.entrainement ? { x: 0, z: 0 } : centreFixe)
      .map(sa => ({ ...sa, dispo: true, retour: 0 }));
    this.espritT = 0;
    this.pieges = []; this.prochainPiege = 1; this.differes = []; // ronces posées, effets de pouvoirs à venir
    this.nuages = []; this.prochainNuage = 1; // nuages posés par un pouvoir (lave, poison, pluie de soin…)
    this.temps = 0; this.envoiT = 0; this.zoneT = 0; this.fixesT = 0;
    this.enCours = true; this.fini = false;
    // Les bots : où et quand ils sautent, et leur arme
    const lieux = monde.lieux;
    const armeDepart = surCarte && (regles.depart || []).find(d => OBJETS[d.objet] && OBJETS[d.objet].type === 'arme'); // Modes
    for (const b of this.joueurs.values()) {
      if (!b.bot) continue;
      if (surCarte) { // Modes : sur une carte de mode, les bots visent un point de la carte
        b.sautT = this.dirigeable ? 3 + r() * (this.dirigeable.duree - 6) : 0;
        b.dest = b.mannequin ? { x: b.x, z: b.z } : this.destCarte(b, r);
      } else {
        b.sautT = 3 + r() * (this.dirigeable.duree - 6);
        const l = lieux.length && r() < 0.6 ? lieux[Math.floor(r() * lieux.length)] : null;
        b.dest = b.mannequin ? this.pointTerre(r, 0, 0, 40) : centreFixe ? this.pointTerre(r, centreFixe.x, centreFixe.z, regles.zoneFixe * 0.7)
          : l ? { x: l.x + (r() - 0.5) * 40, z: l.z + (r() - 0.5) * 40 } : this.pointTerre(r, 0, 0, DEMI * 0.7);
      }
      const armes = regles.armes || LISTE_ARMES;
      const objet = armes[Math.floor(r() * armes.length)];
      b.arme = { objet, rarete: Math.floor(r() * 3) };
      if (armeDepart && !regles.armes) b.arme = { objet: armeDepart.objet, rarete: armeDepart.rarete | 0 }; // Modes : la même arme que les joueurs
      b.mun = OBJETS[b.arme.objet].chargeur; b.mats = 120 + this.options.difficulte * 60;
      b.soins = r() < 0.5 ? 1 : 0; b.gourdes = r() < 0.4 ? 1 : 0;
      if (regles.construction === false) b.mats = 0; // Modes : pas de construction dans ce mode
    }
    if (this.module) appeler(this.module, 'hote', 'preparer', this); // Modes : rôles des bots, autels du mode…
    const o = this.options;
    this.reseau.diffuser({
      t: 'debut', graine, ile: GRAINE_ILE, saison: SAISON, partieId: this.partieId, dirigeable: this.dirigeable, zone: this.zone, difficulte: o.difficulte,
      options: { mode: o.mode, entrainement: !!o.entrainement, matsDepart: o.entrainement ? 999 : Math.max(o.matsDepart | 0, regles.mats | 0), fete: fete, vitesseZone: o.vitesseZone, objectif: this.objectif },
      joueurs: [...this.joueurs.values()].map(j => ({ id: j.id, nom: j.nom, couleur: j.couleur, bot: j.bot, n: j.n, look: j.look, equipe: j.equipe, mannequin: !!j.mannequin, ref: j.ref || null,
        ...(surCarte ? { x: arrondi(j.x), y: arrondi(j.y), z: arrondi(j.z), ry: arrondi(j.ry), ph: j.ph } : {}) })), // Modes : place de départ
      butins: listeButins,
      esprits: this.sanctuaires.map(sa => ({ id: sa.id, x: sa.x, y: sa.y, z: sa.z, type: sa.type, dispo: true })),
      // Modes : la carte (l'invité la fabrique et compare son empreinte), les équipes et les scores
      ...(surCarte ? { carte: fiche.id, carteV: fiche.version, sig, contenu: VERSION_CONTENU, equipes: nbEquipes, scores: this.scores } : {}),
    });
    this.verifierNiveaux();
    if (!(surCarte && regles.reapparition)) this.donnerEspritsDepart(); // Modes : pas d'esprit de départ dans un mode à réapparition d'une carte de mode
    // Entraînement : les défis de chaque joueur
    this.defis = new Map();
    if (this.options.entrainement) {
      for (const j of this.joueurs.values()) {
        if (j.bot) continue;
        const d = Object.fromEntries(DEFIS_ENTRAINEMENT.map(x => [x.id, 0]));
        this.defis.set(j.id, d);
        this.reseau.envoyerA(j.id, { t: 'defis', d });
      }
    }
    this.diffuserSalon();
  }

  // ---------- Modes : outils des cartes de mode ----------
  // Hauteur du sol sous (x, z) : un rayon lâché d'en haut (toits, ponts et socles compris)
  solCarte(x, z, y = null) {
    const haut = Number.isFinite(y) ? y + 3 : 160;
    const h = this.monde.lancerRayon(x, haut, z, 0, -1, 0, haut + 60);
    return h ? h.y : this.monde.hauteurTerrain(x, z);
  }
  // Quantité d'un objet posé par la carte (munitions, soins…)
  quantiteFixe(objet) {
    const def = OBJETS[objet];
    if (!def) return {};
    if (def.type === 'arme') return { mun: def.chargeur };
    if (objet === 'munitions') return { qte: 30 };
    if (objet === 'materiaux') return { qte: 30 };
    return { qte: 1 };
  }
  // Une place d'apparition pour chaque joueur (par équipe s'il y a des équipes) ; s'il y a plus de joueurs que de
  // places, les suivants sont décalés de 1,5 m en cercle autour des places déjà prises.
  placerAuSol() {
    const ap = this.monde.apparitions || {};
    const libre = Array.isArray(ap.libre) && ap.libre.length ? ap.libre : (ap.equipes || []).flat();
    const pris = new Map();
    for (const j of this.joueurs.values()) {
      if (j.mannequin) continue;
      const liste = this.nbEquipes > 1 && ap.equipes && ap.equipes[j.equipe - 1] && ap.equipes[j.equipe - 1].length ? ap.equipes[j.equipe - 1] : libre;
      if (!liste.length) continue;
      const k = pris.get(liste) || 0; pris.set(liste, k + 1);
      this.poser(j, liste, k);
    }
  }
  poser(j, liste, k) {
    const pl = liste[k % liste.length], tour = Math.floor(k / liste.length);
    const a = k * 2.4, x = pl.x + (tour ? Math.cos(a) * 1.5 * tour : 0), z = pl.z + (tour ? Math.sin(a) * 1.5 * tour : 0);
    j.x = x; j.z = z; j.y = this.solCarte(x, z) + 0.05; j.ph = 'sol'; j.auSol = false; j.vx = j.vy = j.vz = 0;
    j.ry = Number.isFinite(pl.ry) ? pl.ry : Math.atan2(x, z); // (sans direction : il regarde vers le centre)
  }
  // Les autels d'une carte de mode : exactement sur objectifs.autels (y = dessus du socle) ; sinon répartis sur la carte
  autelsDeCarte(r, nb) {
    const M = this.monde, A = M.objectifs && Array.isArray(M.objectifs.autels) ? M.objectifs.autels : null;
    const voulu = typeof this.regles.esprits === 'number' ? this.regles.esprits : nb;
    if (A && A.length) {
      const liste = placerSanctuaires(M, r, Math.min(voulu, A.length), { x: 0, z: 0 }); // (seulement pour tirer les esprits)
      return A.slice(0, voulu).map((a, i) => ({ id: i, x: arrondi(a.x), y: arrondi(this.solCarte(a.x, a.z, Number.isFinite(a.y) ? a.y + 2 : null)), z: arrondi(a.z),
        type: (liste[i] && liste[i].type) || espritAuHasard(r) }));
    }
    if (M.apparition === 'sol') return placerSanctuaires(M, r, Math.min(voulu, 6), M.centreEsprits || { x: 0, z: 0 });
    return placerSanctuaires(M, r, Math.min(voulu, 10), null, this.rayon * 0.9);
  }
  // Où va un bot sur une carte de mode : l'objectif du mode, un perchoir de la carte, ou un point dans la zone
  destCarte(b, r = Math.random) {
    const o = this.module ? appeler(this.module, 'hote', 'botObjectif', this, b) : null;
    if (o && Number.isFinite(o.x) && Number.isFinite(o.z)) return { x: o.x, z: o.z, y: Number.isFinite(o.y) ? o.y : null };
    const obj = this.monde.objectifs || {};
    const pts = Array.isArray(obj.pointsBots) ? obj.pointsBots : null;
    if (pts && pts.length && r() < 0.5) { const p = pts[Math.floor(r() * pts.length)]; return { x: p.x, z: p.z, y: Number.isFinite(p.y) ? p.y : null }; }
    const z = this.zone ? etatZone(this.zone, this.temps || 0) : { cx: 0, cz: 0, cr: this.rayon };
    const p = this.pointTerre(r, z.cx, z.cz, Math.max(10, Math.min(z.cr, this.rayon) * 0.7));
    return { x: p.x, z: p.z, y: null };
  }

  nouveauJoueur(id, nom, couleur, bot, n) {
    return {
      id, nom, couleur, bot, n, vivant: true, pv: 100, bouclier: 0, kills: 0, eclats: 0,
      x: 0, y: 112, z: 0, ry: 0, rx: 0, f: 0, a: '', ph: 'dirigeable', em: '',
      vx: 0, vy: 0, vz: 0, auSol: false,
      tirT: 0, rechargeT: 0, vueT: Math.random(), strafe: 1, strafeT: 0, bloqueT: 0, px: 0, pz: 0, detourT: 0, coince: 0, constrT: 0, destT: 20,
    };
  }

  pointTerre(r, cx, cz, rayon) {
    for (let k = 0; k < 30; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rayon;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (this.monde.hauteurTerrain(x, z) > 1.5) return { x, z };
    }
    return { x: cx, z: cz };
  }

  creerButin(item, x, y, z, envoyer = true) {
    // mode avec une seule sorte d'arme (Tireurs d'élite) : les autres armes deviennent celle-là, les grenades des munitions
    const permises = this.regles && this.regles.armes;
    if (permises && OBJETS[item.objet]) {
      const type = OBJETS[item.objet].type;
      if (type === 'arme' && !permises.includes(item.objet)) { const o = permises[Math.floor(Math.random() * permises.length)]; item = { ...item, objet: o, mun: OBJETS[o].chargeur }; }
      else if (type === 'lancer') item = { objet: 'munitions', rarete: 0, qte: 20 };
    }
    const b = { id: this.prochainButin++, objet: item.objet, rarete: item.rarete | 0, qte: item.qte | 0, mun: item.mun | 0, x: arrondi(x), y: arrondi(y), z: arrondi(z) };
    this.butins.set(b.id, b);
    if (envoyer) this.reseau.diffuser({ t: 'butin+', b });
    return b;
  }

  ouvrirCoffre(id) {
    const c = this.monde.coffres[id];
    if (!c || this.coffresOuverts.has(id)) return;
    this.coffresOuverts.add(id);
    this.reseau.diffuser({ t: 'coffreX', id });
    const r = Math.random, fete = !!this.fete;
    const items = [tirerButin(r, true, fete), r() < 0.5 ? { objet: 'munitions', qte: 40 } : tirerButin(r, true, fete), { objet: 'materiaux', qte: 30 },
      { objet: 'eclats', rarete: 3, qte: c.dore ? ECLATS.coffreDore : ECLATS.coffre }];
    // coffre doré : une arme épique ou légendaire en plus
    if (c.dore) {
      let a = tirerButin(r, true, true);
      for (let k = 0; k < 6 && OBJETS[a.objet].type !== 'arme'; k++) a = tirerButin(r, true, true);
      if (OBJETS[a.objet].type === 'arme') a.rarete = Math.max(3, a.rarete);
      items.unshift(a);
    }
    this.eparpiller(items, c.x, c.y, c.z, c.rot);
  }

  // Les objets sortent en arc de cercle devant le coffre / la caisse
  eparpiller(items, x, y, z, rot = Math.random() * 6.28) {
    items.forEach((it, n) => {
      const a = rot + (n - (items.length - 1) / 2) * 0.75;
      this.creerButin(it, x - Math.sin(a) * 1.4, y + 0.1, z - Math.cos(a) * 1.4);
    });
  }

  // ---------- Ravitaillements ----------
  lancerRavito() {
    const z = etatZone(this.zone, this.temps);
    const p = this.pointTerre(Math.random, z.cx, z.cz, Math.max(15, Math.min(z.cr, DEMI) * 0.6));
    const h = this.monde.lancerRayon(p.x, 160, p.z, 0, -1, 0, 320);
    const sol = h ? h.y : this.monde.hauteurTerrain(p.x, p.z);
    const rv = { id: this.prochainRavito++, x: arrondi(p.x), z: arrondi(p.z), sol: arrondi(sol), y0: 150, t0: arrondi(this.temps), ouvert: false };
    this.ravitos.set(rv.id, rv);
    this.reseau.diffuser({ t: 'ravito+', r: rv });
  }
  ouvrirRavito(de, id) {
    const rv = this.ravitos.get(id);
    const j = this.joueurs.get(de);
    if (!rv || rv.ouvert || !j || !j.vivant) return;
    if (!posRavito(rv, this.temps).pose || Math.hypot(j.x - rv.x, j.z - rv.z) > 5) return;
    rv.ouvert = true;
    this.reseau.diffuser({ t: 'ravitoX', id });
    this.eparpiller([...butinRavitaillement(Math.random), { objet: 'eclats', rarete: 3, qte: ECLATS.ravito }], rv.x, rv.sol, rv.z);
  }

  // ---------- Cargaison (événement de l'espace admin) ----------
  // Le SERVEUR a déjà choisi l'esprit et la récompense (réponse de /api/cargaison) ; l'hôte choisit où et quand elle tombe,
  // et qui l'ouvre en premier. Seul celui-là reçoit la signature pour réclamer sa récompense au serveur.
  programmerCargaison(srv) {
    if (!this.enCours || this.cargo || !srv || !/^[0-9a-f]{16}$/.test(String(srv.id))) return false;
    if (this.surCarte) return false; // Modes : pas de cargaison sur une carte de mode
    const tLargage = this.temps + Math.max(30, Math.min(1500, +srv.delai || 120));
    const z = etatZone(this.zone, tLargage + 20);
    const p = this.pointTerre(Math.random, z.cx, z.cz, Math.max(12, Math.min(z.cr, DEMI) * 0.5));
    const h = this.monde.lancerRayon(p.x, 160, p.z, 0, -1, 0, 320);
    const sol = h ? h.y : this.monde.hauteurTerrain(p.x, p.z);
    this.cargo = {
      id: srv.id, sig: String(srv.sig || ''), x: arrondi(p.x), z: arrondi(p.z), sol: arrondi(sol), cap: arrondi(Math.random() * Math.PI * 2),
      tLargage: arrondi(tLargage), esprit: ESPRITS[srv.esprit] ? srv.esprit : 'soin', rarete: srv.rarete || 'commun', nom: String(srv.nom || 'Cargaison').slice(0, 40), ouverte: false,
    };
    this.reseau.diffuser({ t: 'cargo', c: this.cargoPublic() });
    return true;
  }
  cargoPublic() { const { sig, ...c } = this.cargo; return c; } // la signature ne part jamais à tout le monde
  ouvrirCargo(de, id) {
    const c = this.cargo, j = this.joueurs.get(de);
    if (!c || c.id !== id || c.ouverte || !j || !j.vivant || j.bot) return;
    if (posCargaison(c, this.temps).caisse.etat !== 'posee' || Math.hypot(j.x - c.x, j.z - c.z) > CARGO.portee + 2 || Math.abs(j.y - c.sol) > 4) return;
    c.ouverte = true; c.par = de;
    this.reseau.diffuser({ t: 'cargoX', id: c.id, par: de, esprit: c.esprit, rarete: c.rarete });
    // l'esprit de la caisse rejoint celui qui l'a ouverte, pour la partie
    j.esprit = { type: c.esprit, pret: this.temps + 3 };
    this.reseau.diffuser({ t: 'esprit', s: -1, par: j.id, type: c.esprit, pret: arrondi(j.esprit.pret), rar: c.rarete });
    if (de === this.reseau.monId) this.jeu.signatureCargo?.(c.id, c.sig);
    else this.reseau.envoyerA(de, { t: 'cargoSig', id: c.id, sig: c.sig });
  }

  // ---------- Explosions (roquettes, grenades) ----------
  exploser(auteur, x, y, z, arme, def = OBJETS[arme]) {
    const R = def.rayon, M = this.monde;
    const a = this.joueurs.get(auteur);
    this.reseau.diffuser({ t: 'boum', x: arrondi(x), y: arrondi(y), z: arrondi(z), r: R, a: arme, par: auteur, ...(def.esprit ? { e: def.esprit } : {}) });
    const touches = [];
    for (const j of this.joueurs.values()) {
      if (!j.vivant || j.ph === 'dirigeable' || j.id === auteur || memeEquipe(a, j)) continue;
      const cy = j.y + 0.9, d = Math.hypot(j.x - x, cy - y, j.z - z);
      if (d > R + 0.5) continue;
      // à l'abri derrière un mur ou une colline : rien
      const L = Math.max(0.01, d), dx = (j.x - x) / L, dy = (cy - y) / L, dz = (j.z - z) / L;
      const h = M.lancerRayon(x - dx * 0.2, y - dy * 0.2, z - dz * 0.2, dx, dy, dz, L);
      if (h && h.t < L - 0.6) continue;
      touches.push(j);
      if (def.degats) this.blesser(j.id, def.degats * (1 - Math.max(0, d - 1) / (R + 0.5) * 0.65), auteur, arme, false);
    }
    // les constructions proches cassent
    for (const cle of [...this.constrPV.keys()]) {
      const c = M.constructions.get(cle);
      if (!c || !c.mesh) continue;
      const q = c.mesh.position, d = Math.hypot(q.x - x, q.y - y, q.z - z);
      if (d < R + 2) this.abimer(cle, 120 + 380 * (1 - d / (R + 2)));
    }
    return touches;
  }

  recolter(type, id, deg) {
    if (type === 'arbre') {
      const a = this.monde.arbres[id]; if (!a || !a.vivant) return;
      const pv = (this.arbresPV.get(id) ?? 100) - deg;
      this.arbresPV.set(id, pv);
      if (pv <= 0) this.reseau.diffuser({ t: 'arbreX', id });
    } else if (type === 'rocher') {
      const ro = this.monde.rochers[id]; if (!ro || !ro.vivant) return;
      const pv = (this.rochersPV.get(id) ?? 150) - deg;
      this.rochersPV.set(id, pv);
      if (pv <= 0) this.reseau.diffuser({ t: 'rocherX', id });
    }
  }

  construire(de, m) {
    if (typeof m.cle !== 'string' || this.constrPV.has(m.cle) || !PV_CONSTR[m.type]) {
      this.reseau.envoyerA(de, { t: 'refusConstr', cle: m.cle });
      return false;
    }
    const pv = PV_CONSTR[m.type];
    this.constrPV.set(m.cle, pv);
    this.reseau.diffuser({ t: 'constr', c: { cle: m.cle, type: m.type, axe: m.axe, i: m.i | 0, j: m.j | 0, k: m.k | 0, d: m.d | 0, pv }, par: de });
    this.avancerDefi(de, 'constr');
    return true;
  }

  abimer(cle, deg) {
    let pv = this.constrPV.get(cle);
    if (pv === undefined) return;
    pv -= deg;
    if (pv <= 0) { this.constrPV.delete(cle); this.reseau.diffuser({ t: 'constrX', cle }); }
    else { this.constrPV.set(cle, pv); this.reseau.diffuser({ t: 'constrPV', cle, pv }); }
  }

  blesser(id, deg, auteur, arme, tete) {
    const j = this.joueurs.get(id);
    if (!j || !j.vivant || j.ph === 'dirigeable' || this.fini) return;
    if (this.surCarte && this.temps < (j.protegeJusqua || 0)) return; // Modes : protégé juste après sa réapparition
    // pas de tir ami entre coéquipiers
    if (auteur && auteur !== id && memeEquipe(this.joueurs.get(auteur), j)) return;
    const tireur = auteur && auteur !== id ? this.joueurs.get(auteur) : null;
    const avecArme = arme !== 'esprit'; // les bonus des esprits comptent pour les armes, pas pour les pouvoirs
    // Braise (feu) : +10 % de dégâts
    if (tireur && avecArme && tireur.esprit && tireur.esprit.type === 'feu') deg *= plusFort(1, FEU.bonus, forceEsprit(tireur.esprit));
    // un esprit amélioré (★★, ★★★) : ses pouvoirs font plus mal
    if (tireur && arme === 'esprit') deg *= forceEsprit(tireur.esprit);
    // Les 50 esprits « à réglages » : ce que le tireur ajoute avec ses armes, ce que la victime encaisse en moins
    const E = tireur ? tireur.esprit : null, V = j.esprit;
    if (tireur && avecArme) {
      deg *= don(E, 'degats', 1);
      if (tete) deg *= don(E, 'tete', 1);
      const bas = don(E, 'degatsBas');
      if (bas && tireur.pv < bas[0]) deg *= bas[1];
      if (OBJETS[arme] && OBJETS[arme].rayon) deg *= don(E, 'explosion', 1);
      if (arme === 'pioche') deg *= don(E, 'pioche', 1);
      const bt = this.buffDe(tireur);
      if (bt && bt.degats) deg *= bt.degats;
    }
    if (arme === 'zone') {
      // Suie (cendre) : la zone fait moins mal (1 dégât sur 2 quand elle n'en fait qu'un)
      const k = don(V, 'zone', 1);
      if (k !== 1) { j.zoneReste = (j.zoneReste || 0) + deg * k; deg = Math.floor(j.zoneReste); j.zoneReste -= deg; }
    } else if (arme !== 'chute') {
      deg *= don(V, 'resiste', 1);
      const bv = this.buffDe(j);
      if (bv && bv.resiste) deg *= bv.resiste;
    }
    deg = Math.round(deg);
    if (deg <= 0) return;
    let reste = deg;
    const avaitBouclier = j.bouclier > 0;
    if (j.bouclier > 0) { const a = Math.min(j.bouclier, reste); j.bouclier -= a; reste -= a; }
    j.pv -= reste;
    // Lumi (étoile), Séraph (ange) : une fois par partie, l'esprit sauve son joueur d'un coup mortel
    let sauve = false;
    const pvSauve = V ? (V.type === 'etoile' ? Math.min(60, Math.round(ETOILE.pv * forceEsprit(V))) : don(V, 'sauve', 0)) : 0;
    if (j.pv <= 0 && pvSauve && !j.sauve && !this.options.entrainement) { j.sauve = sauve = true; j.pv = pvSauve; }
    this.reseau.diffuser({
      t: 'pv', id, pv: Math.max(0, j.pv), b: j.bouclier, de: auteur, deg, tete: !!tete,
      x: arrondi(j.x), y: arrondi(j.y), z: arrondi(j.z), casse: avaitBouclier && j.bouclier <= 0, ...(sauve ? { sauve: true } : {}),
    });
    // Givrette (glace) : ses tirs ralentissent celui qui est touché
    if (tireur && avecArme && j.pv > 0 && tireur.esprit && tireur.esprit.type === 'glace') this.ralentir(j, GLACE.touche * forceEsprit(tireur.esprit), GLACE.facteurTouche);
    if (tireur && avecArme) {
      const gel = don(E, 'gelTouche'), poison = don(E, 'poisonTouche'), vol = don(E, 'volVie', 0), epines = don(V, 'epines', 0);
      if (gel && j.pv > 0) this.ralentir(j, gel[0], gel[1]);
      // Sporo (spore) : le poison ronge un peu de vie chaque seconde
      if (poison && j.pv > 0) j.poison = { tics: poison[0], dps: poison[1], par: tireur.id };
      // Morsi (vampire) : une partie des dégâts soigne le tireur
      if (vol && tireur.vivant && tireur.pv > 0 && tireur.pv < 100) {
        tireur.pv = Math.min(100, tireur.pv + Math.max(1, Math.round(deg * vol)));
        this.reseau.diffuser({ t: 'pv', id: tireur.id, pv: tireur.pv, b: tireur.bouclier });
      }
      // Récifa (corail) : une partie des dégâts revient au tireur (sans jamais l'éliminer)
      if (epines && tireur.vivant) { const retour = Math.min(Math.round(deg * epines), tireur.pv + tireur.bouclier - 1); if (retour > 0) this.blesser(tireur.id, retour, id, 'esprit', false); }
    }
    // faire des dégâts fait réapparaître celui qui était invisible (Suie, Shino)
    if (tireur) { const bi = this.buffDe(tireur); if (bi && bi.invisible) this.finBuff(tireur); }
    if (j.pv <= 0 && this.options.entrainement) { this.reapparaitre(j, auteur); return; }
    if (j.pv <= 0 && this.regles.reapparition) { this.marquer(j, auteur, arme); return; }
    if (j.bot && auteur && auteur !== id) this.reactionBot(j, auteur);
    if (j.pv <= 0) this.eliminer(id, auteur, arme);
  }

  eliminer(id, auteur, arme) {
    const j = this.joueurs.get(id);
    if (!j || !j.vivant) return;
    j.vivant = false; j.pv = 0; j.poison = null; j.buff = null;
    // son esprit le quitte… et reste là où il est tombé : le premier qui passe peut le prendre
    if (j.esprit) { const type = j.esprit.type, niv = niveauDe(j.esprit); j.esprit = null; this.reseau.diffuser({ t: 'espritLibre', id }); this.lacherEsprit(type, j.x, j.y, j.z, niv); }
    let vivants = 0;
    for (const p of this.joueurs.values()) if (p.vivant) vivants++;
    const k = auteur && auteur !== id ? this.joueurs.get(auteur) : null;
    if (k) {
      k.kills++;
      // Zap (foudre) : chaque élimination rend du bouclier
      if (k.vivant && k.esprit && k.esprit.type === 'foudre' && k.bouclier < 100) {
        k.bouclier = Math.min(100, k.bouclier + Math.round(FOUDRE.bouclier * forceEsprit(k.esprit)));
        this.reseau.diffuser({ t: 'pv', id: k.id, pv: k.pv, b: k.bouclier });
      }
      this.bonusElimination(k);
      const regain = this.regles.regain | 0; // Solo et Éclair : une élimination rend des PV
      if (regain && k.vivant) {
        const pv = Math.min(regain, 100 - k.pv);
        k.pv += pv; k.bouclier = Math.min(100, k.bouclier + regain - pv);
        this.reseau.diffuser({ t: 'pv', id: k.id, pv: k.pv, b: k.bouclier, regain });
      }
      if (k.bot && Math.random() < 0.6) { k.emT = 2.5; k.em = (k.look && k.look.emote) || 'salut'; }
    }
    const dist = k ? Math.round(Math.hypot(k.x - j.x, k.y - j.y, k.z - j.z)) : 0;
    this.reseau.diffuser({ t: 'elim', v: id, k: k ? auteur : null, a: arme || '', place: vivants + 1, vivants, kills: k ? k.kills : 0, dist });
    this.lacherEclats(j);
    if (j.bot) {
      const items = [{ objet: j.arme.objet, rarete: j.arme.rarete, mun: OBJETS[j.arme.objet].chargeur }, { objet: 'munitions', qte: 30 }];
      if (j.mats > 0) items.push({ objet: 'materiaux', qte: j.mats });
      if (j.soins > 0 || Math.random() < 0.4) items.push({ objet: 'soin', rarete: 1, qte: Math.max(1, j.soins || 0) });
      if (j.gourdes > 0) items.push({ objet: 'minigourde', rarete: 2, qte: j.gourdes * 2 });
      this.eparpiller(items, j.x, j.y, j.z);
    }
  }

  // ---------- Boucle (appelée à chaque image chez l'hôte) ----------
  tick(dt) {
    if (!this.enCours) return;
    dt = Math.min(dt, 0.1);
    this.temps += dt;
    if (this.surCarte) this.tickCarte(dt); // Modes
    for (const j of this.joueurs.values()) if (j.bot && j.vivant) this.majBot(j, dt);
    // pouvoirs des esprits : ce qui arrive un instant plus tard (boule de feu, éclair qui saute), et les ronces posées
    while (this.differes.length && this.temps >= this.differes[0].t) this.differes.shift().f();
    if (this.pieges.length) this.majPieges();
    if (this.nuages.length) this.majNuages();
    // Ravitaillements qui tombent du ciel
    while (this.planRavitos.length && this.temps >= this.planRavitos[0]) { this.planRavitos.shift(); this.lancerRavito(); }
    // Fontaines de soin : +3 PV toutes les demi-secondes
    this.soinT += dt;
    if (this.soinT >= 0.5) {
      this.soinT = 0;
      for (const j of this.joueurs.values()) {
        if (!j.vivant || j.pv >= 100 || j.ph !== 'sol') continue;
        for (const so of this.monde.sources || []) {
          if (Math.hypot(j.x - so.x, j.z - so.z) < 1.9 && Math.abs(j.y - so.y) < 1.6) {
            j.pv = Math.min(100, j.pv + 3);
            this.reseau.diffuser({ t: 'pv', id: j.id, pv: j.pv, b: j.bouclier, fontaine: true });
            break;
          }
        }
      }
    }

    // Esprits : les autels vides en refont un ; Pousse (soin) et Gardien (protection) font remonter vie / bouclier
    this.espritT += dt;
    if (this.espritT >= 1 && this.sanctuaires) {
      this.espritT -= 1;
      for (const sa of this.sanctuaires) {
        // l'esprit d'un joueur éliminé que personne n'a pris s'en va au bout d'une minute
        if (sa.tombe && sa.dispo && this.temps >= sa.expire) { sa.dispo = false; this.reseau.diffuser({ t: 'sanctuaire-', s: sa.id }); continue; }
        if (sa.dispo || this.temps < sa.retour) continue;
        sa.dispo = true;
        sa.type = espritAuHasard(); // seulement parmi les esprits que l'admin a laissés allumés
        sa.niv = 1;
        this.reseau.diffuser({ t: 'sanctuaire', s: sa.id, type: sa.type });
      }
      for (const j of this.joueurs.values()) {
        if (!j.vivant) continue;
        let change = false;
        const r0 = j.esprit && REGEN[j.esprit.type], fr = r0 ? forceEsprit(j.esprit) : 1;
        const r = r0 && { max: Math.min(100, Math.round(r0.max * (1 + (fr - 1) * 0.6))), pas: Math.round(r0.pas * fr) };
        if (r && j.esprit.type === 'soin' && j.pv < r.max && j.pv > 0) { j.pv = Math.min(r.max, j.pv + r.pas); change = true; }
        else if (r && j.esprit.type === 'protection' && j.bouclier < r.max) { j.bouclier = Math.min(r.max, j.bouclier + r.pas); change = true; }
        // les 50 esprits « à réglages » : vie et bouclier qui remontent tout seuls, auréole de Séraph
        const rp = don(j.esprit, 'regenPv'), rb = don(j.esprit, 'regenBouclier'), bf = this.buffDe(j);
        if (rp && j.pv > 0 && j.pv < rp[0]) { j.pv = Math.min(rp[0], j.pv + rp[1]); change = true; }
        if (rb && j.bouclier < rb[0]) { j.bouclier = Math.min(rb[0], j.bouclier + rb[1]); change = true; }
        if (bf && bf.regen && j.pv > 0 && j.pv < 100) { j.pv = Math.min(100, j.pv + bf.regen); change = true; }
        if (change) this.reseau.diffuser({ t: 'pv', id: j.id, pv: j.pv, b: j.bouclier, regen: true });
        // les bots aussi reçoivent les matériaux de Chênou
        if (j.bot && j.esprit) j.mats = Math.min(999, (j.mats || 0) + don(j.esprit, 'mats', 0));
        // le poison de Sporo
        if (j.poison) { const p = j.poison; if (--p.tics <= 0) j.poison = null; this.blesser(j.id, p.dps, p.par, 'esprit', false); }
      }
    }

    // Dégâts de la zone, une fois par seconde
    this.zoneT += dt;
    if (this.zoneT >= 1) {
      this.zoneT -= 1;
      const z = etatZone(this.zone, this.temps);
      for (const j of this.joueurs.values()) {
        if (!j.vivant || j.ph === 'dirigeable') continue;
        if (this.regles.zoneFixe && j.ph !== 'sol') continue; // Mêlée : la zone est petite, on a le temps d'y descendre en deltaplane
        if (Math.hypot(j.x - z.x, j.z - z.z) > z.r) this.blesser(j.id, z.deg, null, 'zone');
      }
    }

    // Tournois : limite de temps d'une manche. Plus d'éliminations → gagné ; égalité → « point décisif » 2 min, puis égalité
    if (this.tournoi && !this.fini && this.temps > this.tournoi.dureeJeu) {
      const [a, b] = [...this.joueurs.values()].sort((x, y) => y.kills - x.kills);
      if (a && (!b || a.kills > b.kills)) {
        this.fini = true;
        this.recompenserVictoire([a]);
        this.reseau.diffuser({ t: 'fin', gagnant: a.id, nom: a.nom, kills: a.kills, equipe: 0, gagnants: [a.id], temps: true });
      } else if (this.temps > this.tournoi.dureeJeu + 120) {
        this.fini = true;
        this.reseau.diffuser({ t: 'fin', gagnant: null, nom: null, kills: a ? a.kills : 0, equipe: 0, gagnants: [], egalite: true, temps: true });
      } else if (!this.pointDecisif) {
        this.pointDecisif = true;
        this.reseau.diffuser({ t: 'info', texte: '⚡ Point décisif : la prochaine élimination gagne !' });
      }
    }
    // Victoire ?
    if (!this.fini && this.temps > 3 && this.scores) { // Modes : par équipes, il ne reste qu'une équipe (les autres sont parties)
      const eq = new Set([...this.joueurs.values()].filter(j => j.vivant).map(j => j.equipe));
      if (this.nbUnites > 1 && eq.size <= 1) this.finirEquipes([...eq][0] || 0);
    }
    if (!this.fini && this.temps > 3 && !this.scores) {
      const vivants = [...this.joueurs.values()].filter(j => j.vivant);
      const unites = new Set(vivants.map(j => (j.equipe ? 'e' + j.equipe : j.id)));
      const seuil = this.nbUnites > 1 ? 1 : 0;
      if (unites.size <= seuil) {
        this.fini = true;
        const g = vivants[0];
        this.recompenserVictoire(vivants);
        this.reseau.diffuser({ t: 'fin', gagnant: g ? g.id : null, nom: g ? g.nom : null, kills: g ? g.kills : 0, equipe: g ? g.equipe : 0, gagnants: vivants.map(v => v.id) });
      }
    }

    // Photo de la partie envoyée 20 fois par seconde
    this.envoiT += dt;
    if (this.envoiT >= 0.05) {
      this.envoiT = 0;
      const liste = [];
      for (const j of this.joueurs.values()) {
        if (!j.vivant) continue;
        liste.push([j.id, arrondi(j.x), arrondi(j.y), arrondi(j.z), arrondi(j.ry), arrondi(j.rx), j.f, j.a, j.ph, j.em || '']);
      }
      this.reseau.diffuser({ t: 'snap', tm: arrondi(this.temps), j: liste });
    }
  }

  // ---------- Intelligence des bots ----------
  majBot(b, dt) {
    const M = this.monde;
    if (b.ph === 'dirigeable') {
      const p = posDirigeable(this.dirigeable, this.temps);
      b.x = p.x; b.y = p.y - 4; b.z = p.z;
      if (this.temps >= b.sautT || this.temps >= this.dirigeable.duree) { b.ph = 'chute'; b.vy = 0; }
      return;
    }
    if (b.ph === 'chute' || b.ph === 'planeur') {
      const dx = b.dest.x - b.x, dz = b.dest.z - b.z, d = Math.hypot(dx, dz) || 1;
      const vh = (b.ph === 'chute' ? 18 : 13) * Math.min(1, d / 8);
      b.vx = dx / d * vh; b.vz = dz / d * vh;
      b.ry = angleVers(b.ry, Math.atan2(-dx, -dz), Math.min(1, dt * 3));
      if (b.ph === 'chute') {
        b.vy = Math.max(b.vy - 30 * dt, -40);
        if (b.y - M.hauteurTerrain(b.x, b.z) < 75) b.ph = 'planeur';
      } else b.vy = -7;
      M.deplacer(b, dt);
      if (b.auSol) { b.ph = 'sol'; b.vx = b.vz = 0; }
      b.a = b.arme.objet + ':' + b.arme.rarete;
      b.f = b.auSol ? 1 : 0;
      return;
    }

    if (b.mannequin) { this.majMannequin(b, dt); return; }
    if (this.surCarte) { // Modes
      if (b.y < (M.yVide ?? -1e9)) { this.blesser(b.id, 999, null, 'chute'); return; } // tombé dans le vide
      if (this.temps < (b.attenteJusqua || 0)) { b.vx = b.vz = 0; b.vy -= 25 * dt; M.deplacer(b, dt); b.f = 1; return; } // attend sa réapparition
    }
    // Au sol : en train de se soigner (immobile)
    if (b.soinT > 0) {
      b.soinT -= dt;
      b.vx = b.vz = 0; b.vy -= 25 * dt;
      M.deplacer(b, dt);
      b.f = 1 | 8;
      if (b.soinT <= 0) {
        if (b.soinType === 'soin') { b.soins--; b.pv = Math.min(100, b.pv + 40); } else { b.gourdes--; b.bouclier = Math.min(100, b.bouclier + 50); }
        b.a = b.arme.objet + ':' + b.arme.rarete;
        this.reseau.diffuser({ t: 'pv', id: b.id, pv: b.pv, b: b.bouclier });
      }
      return;
    }
    // Au sol : petite danse après une élimination
    if (b.emT > 0) {
      b.emT -= dt;
      b.vx = b.vz = 0; b.vy -= 25 * dt;
      M.deplacer(b, dt);
      if (b.emT <= 0) b.em = '';
      b.f = 1;
      return;
    }
    b.vueT -= dt;
    if (b.vueT <= 0) { b.vueT = 0.3 + Math.random() * 0.25; this.chercherCible(b); this.espritBot(b); this.ramasserEclatsBot(b); }
    const z = etatZone(this.zone, this.temps);
    const distProchaine = Math.hypot(b.x - z.cx, b.z - z.cz);
    const distActuelle = Math.hypot(b.x - z.x, b.z - z.z);
    const fuirZone = distActuelle > z.r - 4 || (distProchaine > z.cr * 0.9 && (z.retrecit || z.dans < 40));
    let mx = 0, mz = 0;
    const t = b.cible ? this.joueurs.get(b.cible) : null;
    if (t && t.vivant && !fuirZone) {
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 1;
      b.ry = angleVers(b.ry, Math.atan2(-dx, -dz), Math.min(1, dt * 7));
      b.rx = Math.atan2((t.y + 1.2) - (b.y + 1.5), d);
      const def = OBJETS[b.arme.objet];
      const ideal = b.arme.objet === 'pompe' ? 5 : b.arme.objet === 'sniper' ? 50 : b.arme.objet === 'smg' ? 10 : 20;
      const avance = !b.voit ? 1 : d > ideal + 5 ? 1 : d < ideal - 4 ? -0.7 : 0;
      b.strafeT -= dt;
      if (b.strafeT <= 0) { b.strafe = Math.random() < 0.5 ? -1 : 1; b.strafeT = 0.7 + Math.random() * 1.4; }
      mx = dx / d * avance - dz / d * b.strafe * 0.8;
      mz = dz / d * avance + dx / d * b.strafe * 0.8;
      if (this.surCarte && !b.voit) { // Modes : sans le voir, il le rejoint par le graphe (escaliers, ponts, champignons)
        const c = O.chemin(M, b.x, b.z, t.x, t.z, b.y, t.y), ex = c.x - b.x, ez = c.z - b.z, de = Math.hypot(ex, ez) || 1;
        mx = ex / de; mz = ez / de;
      }
      if (b.auSol && Math.random() < dt * 0.5) b.vy = 8.5;
      this.botTire(b, t, d, def, dt);
    } else {
      // Se soigner quand il n'y a personne autour
      if (!fuirZone && b.auSol && ((b.pv < 65 && b.soins > 0) || (b.bouclier < 50 && b.gourdes > 0)) && Math.random() < dt * 2) {
        b.soinType = b.pv < 65 && b.soins > 0 ? 'soin' : 'gourde';
        b.soinT = b.soinType === 'soin' ? 3 : 2;
        b.a = (b.soinType === 'soin' ? 'soin' : 'bouclier') + ':1';
        return;
      }
      // Aller chercher un ravitaillement ou un meilleur objet
      b.butinT = (b.butinT || 0) - dt;
      if (!fuirZone && b.butinT <= 0) { b.butinT = 1; this.viserButin(b, z); }
      if (b.objectif) {
        const o = b.objectif, dObj = Math.hypot(o.x - b.x, o.z - b.z);
        if (dObj < (o.ravito ? 3 : 1.6)) { this.prendreObjectif(b); b.objectif = null; }
        else if (this.surCarte && this.objectifSansProgres(b, o, dObj, dt)) { b.objectif = null; b.dest = null; b.destT = 0; } // Modes
        else { b.dest = { x: o.x, z: o.z }; b.destT = 8; }
      }
      if (fuirZone) { b.objectif = null; b.dest = { x: z.cx + (Math.random() - 0.5) * z.cr * 0.5, z: z.cz + (Math.random() - 0.5) * z.cr * 0.5 }; }
      b.destT -= dt;
      if (!b.dest || b.destT <= 0 || Math.hypot(b.dest.x - b.x, b.dest.z - b.z) < 4) {
        if (this.surCarte) { b.dest = this.destCarte(b); b.destT = this.module ? 2 + Math.random() : 8 + Math.random() * 8; } // Modes
        else {
          b.dest = this.pointTerre(Math.random, z.cx, z.cz, Math.max(10, z.cr * 0.75));
          b.destT = 12 + Math.random() * 12;
        }
      }
      // Modes : sur une carte de mode, il suit le graphe de la carte jusqu'à sa destination
      const vers = this.surCarte ? O.chemin(M, b.x, b.z, b.dest.x, b.dest.z, b.y, Number.isFinite(b.dest.y) ? b.dest.y : null) : b.dest;
      // Modes : arrivé sur une arme posée par la carte (râtelier, où le mode l'a envoyé) : il la prend
      if (this.surCarte && Math.hypot(b.dest.x - b.x, b.dest.z - b.z) < 1.8) {
        for (const it of this.butins.values()) {
          if (!LISTE_ARMES.includes(it.objet) || it.objet === b.arme.objet || Math.hypot(it.x - b.dest.x, it.z - b.dest.z) > 1.2 || Math.abs(it.y - b.y) > 2.5) continue;
          if (this.butinsPoses && !this.butinsPoses.has(it.id)) continue; // Modes : pas une arme jetée
          b.objectif = { butin: it.id, x: it.x, z: it.z }; this.prendreObjectif(b); b.objectif = null; b.destT = 0;
          break;
        }
      }
      const dx = vers.x - b.x, dz = vers.z - b.z, d = Math.hypot(dx, dz) || 1;
      mx = dx / d; mz = dz / d;
      b.ry = angleVers(b.ry, Math.atan2(-dx, -dz), Math.min(1, dt * 5));
      b.rx *= 0.9;
      b.rechargeT = Math.max(0, b.rechargeT - dt);
      if (b.rechargeT === 0 && b.mun <= 0) b.mun = OBJETS[b.arme.objet].chargeur;
    }
    // Contourner un obstacle
    if (b.detourT > 0) { b.detourT -= dt; const ox = mx; mx = -mz * b.cote; mz = ox * b.cote; }
    const elan = this.buffDe(b);
    const vit = (b.dansEau && !(b.esprit && (b.esprit.type === 'eau' || don(b.esprit, 'nage'))) ? 3.5 : 6.3) * (b.esprit && b.esprit.type === 'mobilite' ? plusFort(1, VITESSE_MOBILITE, forceEsprit(b.esprit)) : 1)
      * don(b.esprit, 'vitesse', 1) * (elan && elan.vitesse ? elan.vitesse : 1)
      * (this.temps < (b.gelJusqua || 0) ? b.gelFacteur : 1); // gelé par Givrette ou pris dans les ronces
    const n = Math.hypot(mx, mz);
    if (this.temps < (b.pousseJusqua || 0)) { /* emporté par une bourrasque : il ne dirige plus rien */ }
    else if (n > 0.01) { b.vx = mx / n * vit; b.vz = mz / n * vit; } else { b.vx *= 0.8; b.vz *= 0.8; }
    b.vy -= 25 * (this.regles.gravite || 1) * dt; // mode Lune : gravité faible
    b.bloqueT += dt;
    if (b.bloqueT > 0.6) {
      const bouge = Math.hypot(b.x - b.px, b.z - b.pz);
      if (n > 0.01 && bouge < 1.2) {
        b.coince++;
        if (b.auSol) b.vy = 9;
        if (b.coince >= 2) { b.detourT = 1.2 + Math.random(); b.cote = Math.random() < 0.5 ? -1 : 1; b.coince = 0; }
      } else b.coince = 0;
      b.px = b.x; b.pz = b.z; b.bloqueT = 0;
    }
    M.deplacer(b, dt);
    // Modes : champignons rebondissants (même règle que pour les joueurs, dans jeu.js)
    if (this.surCarte) for (const tr of M.trampolines || []) {
      if (Math.abs(b.x - tr.x) > 1.3 || Math.abs(b.z - tr.z) > 1.3) continue;
      if (Math.hypot(b.x - tr.x, b.z - tr.z) < 1.25 && b.y < tr.y + 1.25 && b.y > tr.y - 0.6 && b.vy <= 0.5) { b.vy = 24; b.auSol = false; b.y = tr.y + 1.26; b.rebonds = (b.rebonds | 0) + 1; }
    }
    b.a = b.arme.objet + ':' + b.arme.rarete;
    b.f = (b.auSol ? 1 : 0) | (t && b.voit ? 2 : 0);
  }

  // Esprits pour les bots : capturer en passant, et se servir du pouvoir au bon moment
  espritBot(b) {
    if (!this.sanctuaires || b.mannequin) return;
    if (!b.esprit) {
      for (const sa of this.sanctuaires) if (sa.dispo && Math.hypot(sa.x - b.x, sa.z - b.z) < PORTEE_CAPTURE && Math.abs(sa.y - b.y) < 3) { this.capturer(b, sa); return; }
      return;
    }
    if (this.temps < b.esprit.pret) return;
    const t = b.cible ? this.joueurs.get(b.cible) : null;
    const d = t ? Math.hypot(t.x - b.x, t.z - b.z) : Infinity;
    const type = b.esprit.type;
    if ((type === 'soin' && b.pv < 55) || (type === 'protection' && t && b.bouclier < 30) || (type === 'batisseur' && t && b.voit && d < 30 && b.auSol)
      || (type === 'feu' && t && b.voit && d > 6 && d < 35) || (type === 'glace' && t && d < 9) || (type === 'foudre' && t && b.voit && d < 22)
      || (type === 'vent' && t && d < 6) || (type === 'nature' && t && d < 14 && b.auSol) || (type === 'ombre' && t && b.pv < 45)
      || (type === 'etoile' && t && b.voit && d > 5 && d < 13 && b.auSol)) { this.pouvoir(b, { ry: b.ry, rx: b.rx }); return; }
    // les 50 esprits « à réglages » : le bon moment dépend de la sorte de pouvoir
    const A = pouvoirDe(type);
    if (!A) return;
    const vu = !!(t && b.voit);
    let ok = false;
    switch (A.t) {
      case 'boule': ok = vu && d > 4 && d < A.portee * 0.85; break;
      case 'frappe': ok = vu && d > 6 && d < A.portee * 0.85; break;
      case 'nuage': ok = A.soin ? b.pv < 60 : A.portee ? vu && d > 4 && d < A.portee * 0.85 : !!t && d < A.rayon; break;
      case 'onde': ok = !!t && d < A.rayon * 0.8; break;
      case 'chaine': ok = vu && d < A.portee * 0.85; break;
      case 'soin': ok = A.pv ? b.pv < 55 : !!t && b.bouclier < 40; break;
      case 'buff': ok = A.regen ? b.pv < 60 : A.invisible ? !!t && b.pv < 50 : vu; break;
      case 'dash': ok = vu && d > 4 && d < A.distance * 0.9 && b.auSol; break;
      case 'bond': ok = !!t && b.pv < 40 && b.auSol; break;
      case 'teleport': ok = vu && d > 14 && d < A.portee + 12; break;
      case 'echange': ok = vu && d > 12 && d < A.portee && b.auSol; break;
      case 'piege': ok = !!t && d < 14 && b.auSol; break;
      case 'objet': ok = !t && b.auSol && Math.random() < 0.2; break;
      case 'murs': ok = vu && d < 30 && b.auSol; break;
      case 'clone': ok = !!t && b.pv < 45; break;
    }
    if (ok) this.pouvoir(b, { ry: b.ry, rx: b.rx });
  }

  // Objectif du bot : un ravitaillement posé, ou un objet utile au sol
  viserButin(b, z) {
    let best = null, bd = 120;
    // Modes : sur une carte de mode, pas un objectif abandonné il y a moins de 10 s (objectifSansProgres)
    const ignore = cle => !!(this.surCarte && b.ignorer && b.ignorer.cle === cle && this.temps < b.ignorer.jusqua);
    for (const rv of this.ravitos.values()) {
      if (rv.ouvert || !posRavito(rv, this.temps).pose || ignore('r' + rv.id)) continue; // Modes : ignore
      const d = Math.hypot(rv.x - b.x, rv.z - b.z);
      if (d < bd && Math.hypot(rv.x - z.x, rv.z - z.z) < z.r - 5) { bd = d; best = { ravito: rv.id, x: rv.x, z: rv.z }; }
    }
    // un esprit libre pas trop loin (s'il n'en a pas encore)
    if (!best && !b.esprit && !b.mannequin && this.sanctuaires) {
      bd = 55;
      for (const sa of this.sanctuaires) {
        const d = Math.hypot(sa.x - b.x, sa.z - b.z);
        if (sa.dispo && d < bd && Math.hypot(sa.x - z.x, sa.z - z.z) < z.r - 5 && !ignore('s' + sa.id)) { bd = d; best = { sanctuaire: sa.id, x: sa.x, z: sa.z }; } // Modes : ignore
      }
    }
    if (!best) {
      bd = 28;
      // Modes : sur une carte de mode, les objets déjà visés par un autre bot (ils se poussaient sur place devant le râtelier)
      const vises = this.surCarte ? new Set([...this.joueurs.values()].filter(j => j.bot && j !== b && j.vivant && j.objectif && j.objectif.butin !== undefined).map(j => j.objectif.butin)) : null;
      for (const it of this.butins.values()) {
        const d = Math.hypot(it.x - b.x, it.z - b.z);
        if (d > bd || Math.abs(it.y - b.y) > 5) continue;
        if (this.butinsPoses && !this.butinsPoses.has(it.id)) continue; // Modes : seulement les objets posés par la carte
        if (vises && (vises.has(it.id) || ignore('b' + it.id))) continue; // Modes
        let utile = false;
        if (LISTE_ARMES.includes(it.objet)) utile = valeurArme(it) > valeurArme(b.arme) + 0.5;
        else if (it.objet === 'soin' || it.objet === 'pansements') utile = b.soins < 3;
        else if (it.objet === 'bouclier' || it.objet === 'minigourde') utile = b.gourdes < 2;
        else if (it.objet === 'eclats') utile = true;
        if (utile) { bd = d; best = { butin: it.id, x: it.x, z: it.z }; }
      }
    }
    b.objectif = best;
  }
  // Modes : sur une carte de mode, un bot qui n'avance plus vers son objectif (poussé par les autres devant un râtelier,
  // objet sur une corniche…) l'abandonne au bout de 3 s, et ne le vise plus pendant 10 s (viserButin)
  objectifSansProgres(b, o, d, dt) {
    const cle = o.butin !== undefined ? 'b' + o.butin : o.ravito !== undefined ? 'r' + o.ravito : 's' + o.sanctuaire;
    const s = b.suiviObjectif;
    if (!s || s.cle !== cle) { b.suiviObjectif = { cle, d, t: 0 }; return false; }
    if (d < s.d - 1) { s.d = d; s.t = 0; return false; }
    s.t += dt;
    if (s.t < 3) return false;
    b.ignorer = { cle, jusqua: this.temps + 10 };
    b.suiviObjectif = null;
    return true;
  }
  prendreObjectif(b) {
    const o = b.objectif;
    if (o.ravito) { this.ouvrirRavito(b.id, o.ravito); return; }
    if (o.sanctuaire !== undefined) { const sa = this.sanctuaires[o.sanctuaire]; if (sa && sa.dispo) this.capturer(b, sa); return; }
    const it = this.butins.get(o.butin);
    if (!it) return;
    this.butins.delete(it.id);
    this.reseau.diffuser({ t: 'butin-', id: it.id, par: b.id });
    if (LISTE_ARMES.includes(it.objet)) {
      this.creerButin({ objet: b.arme.objet, rarete: b.arme.rarete, mun: OBJETS[b.arme.objet].chargeur }, b.x + 0.5, b.y + 0.1, b.z);
      b.arme = { objet: it.objet, rarete: it.rarete }; b.mun = OBJETS[it.objet].chargeur; b.rechargeT = 0;
    } else if (it.objet === 'soin' || it.objet === 'pansements') b.soins += 1;
    else if (it.objet === 'eclats') b.eclats = Math.min(999, (b.eclats | 0) + Math.max(1, it.qte | 0));
    else b.gourdes += 1;
  }

  chercherCible(b) {
    const M = this.monde;
    let meilleur = null, md = Infinity, voit = false;
    const portee = b.arme.objet === 'sniper' ? 130 : 80;
    for (const j of this.joueurs.values()) {
      if (j === b || !j.vivant || j.ph === 'dirigeable' || j.ph === 'chute' || memeEquipe(b, j)) continue;
      if (this.temps < (j.leurreJusqua || 0)) continue; // Minuit (ombre) vient de laisser un clone : on l'a perdu de vue
      if (this.temps < (j.protegeJusqua || 0)) continue; // Modes : protégé juste après sa réapparition
      let d = Math.hypot(j.x - b.x, j.y - b.y, j.z - b.z);
      if (d > portee) continue;
      if (j.id === b.agresseur) d *= 0.5;
      if (d >= md) continue;
      const ox = b.x, oy = b.y + 1.5, oz = b.z;
      let dx = j.x - ox, dy = j.y + 1.2 - oy, dz = j.z - oz;
      const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
      const h = M.lancerRayon(ox, oy, oz, dx, dy, dz, L);
      const visible = !h || h.t > L - 0.6;
      if (visible || (j.id === b.agresseur && L < 50)) { meilleur = j; md = d; voit = visible; }
    }
    b.cible = meilleur ? meilleur.id : null;
    b.voit = voit;
  }

  botTire(b, t, d, def, dt) {
    b.tirT -= dt;
    if (b.rechargeT > 0) { b.rechargeT -= dt; if (b.rechargeT <= 0) b.mun = def.chargeur; return; }
    if (!b.voit || d > def.portee * 0.85 || b.tirT > 0) return;
    if (b.mun <= 0) { b.rechargeT = def.recharge; return; }
    const diff = this.options.difficulte;
    b.tirT = (1 / def.cadence) * (1.1 + Math.random() * 0.7) + (diff === 0 ? 0.35 : diff === 1 ? 0.1 : 0);
    const ox = b.x - Math.cos(b.ry) * 0.3, oy = b.y + 1.45, oz = b.z + Math.sin(b.ry) * 0.3;
    const viseTete = Math.random() < 0.15 + diff * 0.08;
    let dx = t.x - ox, dy = t.y + (viseTete ? 1.85 : 1.1) - oy, dz = t.z - oz;
    const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
    const bouge = t.f & 1 ? 0.015 : 0.03;
    const err = ERREUR_BOTS[diff] + def.disp * 0.4 + bouge + Math.min(0.03, d / 3000);
    let fin = null;
    for (let p = 0; p < (def.plombs || 1); p++) {
      const ex = dx + (Math.random() - 0.5) * 2 * err, ey = dy + (Math.random() - 0.5) * 2 * err, ez = dz + (Math.random() - 0.5) * 2 * err;
      const n = Math.hypot(ex, ey, ez);
      fin = this.tirerRayon(b.id, ox, oy, oz, ex / n, ey / n, ez / n, def, b.arme);
    }
    b.mun--;
    this.reseau.diffuser({ t: 'tir', o: [arrondi(ox), arrondi(oy), arrondi(oz)], d: fin, a: b.arme.objet, par: b.id });
  }

  // Tir fait par l'hôte (pour les bots)
  tirerRayon(auteur, ox, oy, oz, dx, dy, dz, def, arme) {
    const M = this.monde;
    const portee = def.portee;
    const h = M.lancerRayon(ox, oy, oz, dx, dy, dz, portee);
    let best = h ? h.t : portee, cible = null, tete = false;
    const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
    for (const j of this.joueurs.values()) {
      if (j.id === auteur || !j.vivant || j.ph === 'dirigeable') continue;
      if (Math.abs(j.x - ox) > best + 2 && Math.abs(j.z - oz) > best + 2) continue;
      const hc = (j.f & 16) ? 1.15 : 1.6; // accroupi : plus petit
      const corps = { minX: j.x - 0.45, maxX: j.x + 0.45, minY: j.y, maxY: j.y + hc, minZ: j.z - 0.45, maxZ: j.z + 0.45 };
      const tt = { minX: j.x - 0.3, maxX: j.x + 0.3, minY: j.y + hc, maxY: j.y + hc + 0.55, minZ: j.z - 0.3, maxZ: j.z + 0.3 };
      const a = rayonBoite(corps, ox, oy, oz, ix, iy, iz), c = rayonBoite(tt, ox, oy, oz, ix, iy, iz);
      if (c !== null && c < best) { best = c; cible = j; tete = true; }
      if (a !== null && a < best) { best = a; cible = j; tete = false; }
    }
    if (cible) {
      let deg = def.degats * RARETES[arme.rarete || 0].mult;
      if (def.plombs) deg *= borner(1 - (best - 7) / 35, 0.25, 1);
      if (tete) deg *= def.multTete || 1.8;
      this.blesser(cible.id, deg, auteur, arme.objet, tete);
    } else if (h && h.boite && h.boite.type === 'constr') {
      this.abimer(h.boite.cle, def.degats * (def.plombs ? 0.6 : 1));
    }
    return [arrondi(ox + dx * best), arrondi(oy + dy * best), arrondi(oz + dz * best)];
  }

  // ---------- Esprits élémentaires ----------
  // L'esprit d'un joueur éliminé (bot ou humain) reste au sol, là où il est tombé. Il se prend comme sur un autel.
  lacherEsprit(type, x, y, z, niv = 1) {
    if (!this.sanctuaires || !ESPRITS[type]) return;
    const h = this.monde.lancerRayon(x, y + 1.5, z, 0, -1, 0, 400);
    const sol = Math.max(h ? h.y : this.monde.hauteurTerrain(x, z), 0); // jamais sous l'eau
    const sa = { id: this.sanctuaires.length, x: arrondi(x), y: arrondi(sol), z: arrondi(z), type, dispo: true, retour: Infinity, tombe: true, expire: this.temps + DUREE_ESPRIT_TOMBE, niv };
    this.sanctuaires.push(sa);
    this.reseau.diffuser({ t: 'sanctuaire+', s: { id: sa.id, x: sa.x, y: sa.y, z: sa.z, type, dispo: true, tombe: true, niv } });
  }

  // Éclats d'esprit : la monnaie de la partie qui sert seulement à améliorer son esprit. C'est l'hôte qui les compte
  // (ramassés, payés, lâchés) et qui dit au joueur combien il en a.
  // Pour un joueur, j.eclats = ce qu'il a GAGNÉ dans cette partie (son jeu l'annonce au serveur, qui le garde) ;
  // pour un bot, ce qu'il a en poche (il le dépense pendant la partie et le lâche s'il est éliminé).
  donnerEclats(j, n, plus = 0, victoire = false) {
    j.eclats = Math.max(0, Math.min(9999, n | 0));
    if (!j.bot) this.reseau.envoyerA(j.id, { t: 'eclats', n: j.eclats, ...(plus ? { plus } : {}), ...(victoire ? { victoire: true } : {}) });
  }
  // Un joueur éliminé fait tomber des éclats (5, ou 1 en Mêlée où l'on réapparaît sans arrêt). Il ne perd pas les siens :
  // ils sont déjà gardés sur le serveur. Un bot lâche en plus ce qu'il avait en poche.
  lacherEclats(j) {
    if (!j || j.mannequin || this.options.entrainement) return;
    const n = (this.regles.reapparition ? ECLATS.eliminationMelee : ECLATS.elimination) + (j.bot ? j.eclats | 0 : 0);
    if (j.bot) j.eclats = 0;
    if (n <= 0) return;
    const a = Math.random() * 6.28;
    this.creerButin({ objet: 'eclats', rarete: 3, qte: n }, j.x + Math.cos(a) * 0.9, j.y + 0.1, j.z + Math.sin(a) * 0.9);
  }

  // Un bot ramasse les éclats qu'il frôle en passant (comme un joueur), même en plein combat
  ramasserEclatsBot(b) {
    if (b.mannequin || b.ph !== 'sol') return;
    for (const it of this.butins.values()) {
      if (it.objet !== 'eclats' || Math.abs(it.x - b.x) > 2.2 || Math.abs(it.z - b.z) > 2.2) continue;
      if (Math.hypot(it.x - b.x, it.z - b.z) > 2.2 || Math.abs(it.y - b.y) > 2.5) continue;
      this.butins.delete(it.id);
      this.reseau.diffuser({ t: 'butin-', id: it.id, par: b.id });
      b.eclats = Math.min(999, (b.eclats | 0) + Math.max(1, it.qte | 0));
    }
  }

  // Les gagnants reçoivent des éclats en plus (les joueurs : ajoutés à ce qu'ils ont gagné dans la partie)
  recompenserVictoire(liste) {
    if (this.options.entrainement) return;
    for (const j of liste) if (j && !j.bot) this.donnerEclats(j, (j.eclats | 0) + ECLATS.victoire, ECLATS.victoire, true);
  }

  // Le niveau des esprits de chaque joueur (améliorés depuis l'accueil) : chacun l'annonce en arrivant dans le salon,
  // et l'hôte le revérifie auprès du serveur (qui le garde) : ce que le serveur répond remplace ce qui a été annoncé.
  verifierNiveaux() {
    const humains = [...this.joueurs.values()].filter(j => !j.bot && j.ref);
    if (!URL_API || !humains.length) return;
    niveauxEsprits(humains.map(j => j.ref)).then(d => {
      const n = (d && d.niveaux) || {}, perdus = (d && d.perdus) || {};
      for (const j of humains) {
        j.nivEsp = nettoyerNiv(n[j.ref] || {});
        // un esprit de départ que le serveur sait perdu (mort avec lui) : il n'a pas le droit de partir avec
        if (j.esprit && j.esprit.choisi && (perdus[j.ref] || []).includes(j.esprit.type)) {
          j.esprit = null; j.depart = null;
          this.reseau.diffuser({ t: 'espritLibre', id: j.id, retire: true });
          continue;
        }
        // un esprit déjà capturé avant la réponse : remis au bon niveau
        if (j.vivant && j.esprit && !j.esprit.tombe) {
          const bon = Math.max(j.esprit.nivTombe || 1, j.nivEsp[j.esprit.type] || 1);
          if (bon !== niveauDe(j.esprit)) { j.esprit.niv = bon; this.reseau.diffuser({ t: 'espritNiv', id: j.id, niv: bon }); }
        }
      }
    }).catch(() => { /* serveur injoignable : on garde ce que les joueurs ont annoncé */ });
  }
  // Esprit de départ : chaque joueur qui en a choisi un part avec lui (au niveau qu'il lui a donné) dès le dirigeable.
  // S'il meurt avec, il le perd : son jeu le dit au serveur (il faudra payer des éclats pour le récupérer).
  donnerEspritsDepart() {
    for (const j of this.joueurs.values()) {
      if (j.bot || !j.depart || !ESPRITS[j.depart]) continue;
      const niv = Math.max(1, Math.min(NIVEAUX.max, (j.nivEsp && j.nivEsp[j.depart]) || 1));
      j.esprit = { type: j.depart, pret: this.temps + 3, autel: -1, niv, nivTombe: 1, choisi: true };
      this.reseau.diffuser({ t: 'esprit', s: -1, par: j.id, type: j.depart, pret: arrondi(j.esprit.pret), rar: (j.esp && j.esp[j.depart]) || null, niv, choisi: true });
    }
  }
  // Niveau d'un esprit pour un bot : plus il est difficile, plus ses esprits sont souvent améliorés
  niveauBot() {
    const r = Math.random(), d = this.options.difficulte | 0;
    return d === 2 ? (r < 0.1 ? 3 : r < 0.35 ? 2 : 1) : d === 1 ? (r < 0.15 ? 2 : 1) : 1;
  }

  capturer(j, sa) {
    if (!sa.dispo || !j.vivant) return false;
    sa.dispo = false;
    sa.retour = sa.tombe ? Infinity : this.temps + RECHARGE_SANCTUAIRE; // un esprit tombé ne revient pas : ce n'est pas un autel
    // un seul esprit à la fois : l'ancien repart
    // le niveau : celui que le joueur a donné à cet esprit depuis l'accueil (un bot : au hasard selon la difficulté) ;
    // un esprit tombé garde le sien s'il est plus haut
    const tombe = sa.tombe ? Math.max(1, Math.min(NIVEAUX.max, sa.niv | 0 || 1)) : 1;
    const propre = j.bot ? (j.mannequin ? 1 : this.niveauBot()) : (j.nivEsp && j.nivEsp[sa.type]) || 1;
    const niv = Math.max(tombe, propre);
    j.esprit = { type: sa.type, pret: this.temps + 3, autel: sa.id, niv, nivTombe: tombe }; // autel = où il a été pris (pour l'export, il en faut un autre)
    this.reseau.diffuser({ t: 'esprit', s: sa.id, par: j.id, type: sa.type, pret: arrondi(j.esprit.pret), rar: (j.esp && j.esp[sa.type]) || null, niv });
    this.avancerDefi(j.id, 'esprit');
    return true;
  }

  pouvoir(j, m) {
    if (!j || !j.vivant || !j.esprit || this.temps < j.esprit.pret || j.ph === 'dirigeable') return;
    const type = j.esprit.type, niv = niveauDe(j.esprit), f = forceEsprit(j.esprit);
    j.esprit.pret = this.temps + rechargeEsprit(j.esprit);
    const ry = Number.isFinite(+(m && m.ry)) ? +m.ry : j.ry;
    const rx = borner(Number.isFinite(+(m && m.rx)) ? +m.rx : j.rx || 0, -1.45, 1.45);
    // Les 10 esprits ajoutés : ce que l'hôte calcule AVANT d'annoncer le pouvoir (les autres joueurs en ont besoin pour l'afficher)
    const A = pouvoirAuNiveau(pouvoirDe(type), niv); // les 50 esprits « à réglages » (soins, objets et durées selon le niveau)
    // Fort express, Igloo : les murs entourent la case du joueur. Un joueur dit où il est (l'hôte peut avoir un peu de retard) ;
    // un bot au bord de sa case se recentre, sinon un mur le pousserait dehors.
    if (type === 'batisseur' || (A && A.t === 'murs' && A.forme === 'bunker')) {
      const mp = m && Array.isArray(m.p) ? m.p.slice(0, 3).map(Number) : null;
      if (!j.bot && mp && mp.every(Number.isFinite) && Math.hypot(mp[0] - j.x, mp[2] - j.z) <= 3 && Math.abs(mp[1] - j.y) <= 4) { j.x = mp[0]; j.y = mp[1]; j.z = mp[2]; }
      else if (j.bot) { const dedans = v => { const c = Math.floor(v / CASE) * CASE; return Math.min(Math.max(v, c + 0.7), c + CASE - 0.7); }; j.x = dedans(j.x); j.z = dedans(j.z); }
    }
    const px = j.x, py = j.y, pz = j.z; // d'où part le pouvoir (certains pouvoirs déplacent le joueur)
    const plus = A ? this.preparerGenerique(j, A, type, ry, rx, m) : this.preparerPouvoir(j, type, ry, rx, m);
    if (plus && plus.vide) j.esprit.pret = this.temps + 4; // rien à viser : le pouvoir revient vite
    this.reseau.diffuser({ t: 'pouvoir', par: j.id, type, x: arrondi(px), y: arrondi(py), z: arrondi(pz), ry: arrondi(ry), pret: arrondi(j.esprit.pret), niv, ...(plus || {}) });
    if (A) { if (!(plus && plus.vide)) this.appliquerGenerique(j, A, type, ry); return; }
    if (type === 'soin') {
      // Bourgeon : soigne le joueur et ses coéquipiers proches
      for (const e of this.joueurs.values()) {
        if (!e.vivant || e.pv >= 100 || (e !== j && !(memeEquipe(j, e) && Math.hypot(e.x - j.x, e.z - j.z) <= BOURGEON.rayon))) continue;
        e.pv = Math.min(100, e.pv + Math.round(BOURGEON.pv * f));
        this.reseau.diffuser({ t: 'pv', id: e.id, pv: e.pv, b: e.bouclier });
      }
    } else if (type === 'protection') {
      j.bouclier = Math.min(100, j.bouclier + Math.round(CARAPACE * f));
      this.reseau.diffuser({ t: 'pv', id: j.id, pv: j.pv, b: j.bouclier });
    } else if (type === 'batisseur') {
      // Fort express : 4 murs autour du joueur (gratuits)
      for (const dy of this.etagesMurs(j.y)) for (let k = 0; k < 4; k++) this.construire(j.id, cibleConstruction(this.monde, 'mur', j.x, j.y + dy, j.z, ry + k * Math.PI / 2, 0));
    } else this.pouvoirAjoute(j, type, ry);
    // Filou (mobilité), Tic-Tac (temps), Goutte (eau) : le joueur se déplace lui-même ; Zyeuto (vision) : seulement de l'affichage chez le joueur
  }

  // ---------- Les 10 esprits ajoutés (21 nov. 2026) ----------
  // Ennemis vivants autour d'un joueur (pas ses coéquipiers, pas ceux encore dans le dirigeable)
  ennemisAutour(j, rayon, x = j.x, y = j.y, z = j.z) {
    const liste = [];
    for (const e of this.joueurs.values()) {
      if (e === j || !e.vivant || e.ph === 'dirigeable' || memeEquipe(j, e)) continue;
      const d = Math.hypot(e.x - x, e.y - y, e.z - z);
      if (d <= rayon) liste.push([d, e]);
    }
    return liste.sort((a, b) => a[0] - b[0]).map(c => c[1]);
  }
  // Ralentir quelqu'un (gel de Givrette, ronces de Racine) : son propre jeu applique le ralenti, l'hôte le fait pour les bots
  ralentir(j, duree, facteur) {
    if (!j || !j.vivant) return;
    if (this.temps < (j.gelJusqua || 0) && j.gelFacteur <= facteur && j.gelJusqua >= this.temps + duree) return; // déjà plus ralenti que ça
    j.gelJusqua = this.temps + duree; j.gelFacteur = facteur;
    this.reseau.diffuser({ t: 'gel', id: j.id, duree, f: facteur });
  }
  // Pousser quelqu'un (bourrasque de Zephyr)
  pousser(j, vx, vy, vz) {
    if (j.bot) { j.vx = vx; j.vy = vy; j.vz = vz; j.auSol = false; j.pousseJusqua = this.temps + 0.7; }
    this.reseau.diffuser({ t: 'pousse', id: j.id, v: [arrondi(vx), arrondi(vy), arrondi(vz)] });
  }
  differer(delai, f) {
    this.differes.push({ t: this.temps + delai, f });
    this.differes.sort((a, b) => a.t - b.t);
  }
  // Explosion d'un pouvoir (même calcul que les roquettes : à l'abri derrière un mur, on ne prend rien)
  exploserPouvoir(auteur, x, y, z, rayon, degats) { this.exploser(auteur, x, y, z, 'esprit', { rayon, degats }); }

  preparerPouvoir(j, type, ry, rx, m) {
    const M = this.monde;
    if (type === 'feu') {
      // Boule de feu : droit devant, jusqu'au premier mur, au sol ou au premier ennemi
      const ox = j.x, oy = j.y + 1.5, oz = j.z;
      const dx = -Math.sin(ry) * Math.cos(rx), dy = Math.sin(rx), dz = -Math.cos(ry) * Math.cos(rx);
      const h = M.lancerRayon(ox, oy, oz, dx, dy, dz, FEU.portee);
      let dist = h ? Math.max(0.5, h.t - 0.3) : FEU.portee;
      for (const e of this.ennemisAutour(j, FEU.portee)) {
        const ex = e.x - ox, ey = e.y + 1 - oy, ez = e.z - oz;
        const t = ex * dx + ey * dy + ez * dz; // distance le long du tir
        if (t < 1 || t > dist) continue;
        if (Math.hypot(ex - dx * t, ey - dy * t, ez - dz * t) < 1.1) dist = t;
      }
      const x = ox + dx * dist, y = oy + dy * dist, z = oz + dz * dist, duree = dist / FEU.vitesse;
      this.differer(duree, () => this.exploserPouvoir(j.id, x, y, z, FEU.rayon, FEU.degats));
      return { o: [arrondi(ox), arrondi(oy), arrondi(oz)], b: [arrondi(x), arrondi(y), arrondi(z)], duree: arrondi(duree) };
    }
    if (type === 'foudre') {
      // Éclair en chaîne : le plus proche que l'on voit, puis il saute deux fois
      const pts = [[arrondi(j.x), arrondi(j.y + 1.6), arrondi(j.z)]], touches = [];
      let de = j, portee = FOUDRE.portee;
      for (let k = 0; k < FOUDRE.degats.length; k++) {
        const cible = this.ennemisAutour(j, portee, de.x, de.y, de.z).find(e => {
          if (touches.includes(e)) return false;
          if (k > 0) return true;
          const ox = j.x, oy = j.y + 1.5, oz = j.z;
          let dx = e.x - ox, dy = e.y + 1.2 - oy, dz = e.z - oz;
          const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
          const h = M.lancerRayon(ox, oy, oz, dx, dy, dz, L);
          return !h || h.t > L - 0.6;
        });
        if (!cible) break;
        touches.push(cible);
        pts.push([arrondi(cible.x), arrondi(cible.y + 1.2), arrondi(cible.z)]);
        de = cible; portee = FOUDRE.saut;
      }
      if (!touches.length) return { vide: true };
      touches.forEach((e, k) => this.differer(0.08 * k, () => this.blesser(e.id, FOUDRE.degats[k], j.id, 'esprit', false)));
      return { pts };
    }
    if (type === 'temps') {
      // Retour : le joueur s'est déjà déplacé lui-même ; on montre l'arrivée aux autres
      const a = m && Array.isArray(m.a) ? m.a.slice(0, 3).map(Number) : null;
      return a && a.every(Number.isFinite) ? { a: a.map(arrondi) } : null;
    }
    return null;
  }

  // Les effets décidés par l'hôte (après l'annonce du pouvoir)
  pouvoirAjoute(j, type, ry) {
    if (type === 'glace') {
      for (const e of this.ennemisAutour(j, GLACE.rayon)) this.ralentir(e, GLACE.duree, GLACE.facteur);
    } else if (type === 'vent') {
      for (const e of this.ennemisAutour(j, VENT.rayon)) {
        const d = Math.hypot(e.x - j.x, e.z - j.z) || 1;
        this.pousser(e, (e.x - j.x) / d * VENT.force, VENT.haut, (e.z - j.z) / d * VENT.force);
        this.blesser(e.id, VENT.degats, j.id, 'esprit', false);
      }
    } else if (type === 'nature') {
      // Ronces : un piège à ses pieds (2 au plus par joueur, le plus vieux s'en va)
      this.poserPiege(j, PIEGE_RONCES, 'nature');
    } else if (type === 'ombre') {
      // Clone : les bots perdent le vrai joueur de vue quelques secondes
      this.perdreDeVue(j, OMBRE.oubli);
    } else if (type === 'chance') {
      // Jackpot : une arme rare ou plus, ou de quoi se soigner, tombe devant lui
      const r = Math.random;
      let it = tirerButin(r, true, true);
      for (let k = 0; k < 8 && !['arme', 'soin'].includes(OBJETS[it.objet].type); k++) it = tirerButin(r, true, true);
      if (OBJETS[it.objet].type === 'arme') it.rarete = Math.max(2, it.rarete | 0);
      this.creerButin(it, j.x - Math.sin(ry) * 2, j.y + 0.1, j.z - Math.cos(ry) * 2);
    } else if (type === 'etoile') {
      // Étoile filante : ceux qui sont sur le trajet (14 m droit devant, jusqu'au premier mur) prennent 20
      const dx = -Math.sin(ry), dz = -Math.cos(ry);
      const h = this.monde.lancerRayon(j.x, j.y + 1, j.z, dx, 0, dz, ETOILE.distance);
      const dist = h ? h.t : ETOILE.distance;
      for (const e of this.ennemisAutour(j, ETOILE.distance + 2)) {
        const t = (e.x - j.x) * dx + (e.z - j.z) * dz;
        if (t < 0 || t > dist + 1 || Math.abs(e.y - j.y) > 3) continue;
        if (Math.hypot(e.x - j.x - dx * t, e.z - j.z - dz * t) <= ETOILE.largeur) this.blesser(e.id, ETOILE.degats, j.id, 'esprit', false);
      }
      // un bot fonce vraiment (les joueurs se déplacent eux-mêmes)
      if (j.bot) { j.vx = dx * 40; j.vz = dz * 40; j.pousseJusqua = this.temps + ETOILE.duree; }
    }
  }

  retirerPiege(p, declenche) {
    const i = this.pieges.indexOf(p);
    if (i < 0) return;
    this.pieges.splice(i, 1);
    this.reseau.diffuser({ t: 'piege-', id: p.id, x: p.x, y: p.y, z: p.z, declenche: !!declenche, type: p.type });
  }
  // Un piège à ses pieds (ronces, oursin, mine) : chaque joueur en a un nombre limité, le plus vieux s'en va
  poserPiege(j, def, type) {
    const miens = this.pieges.filter(p => p.par === j.id);
    if (miens.length >= def.max) this.retirerPiege(miens[0], false);
    const p = { id: this.prochainPiege++, par: j.id, x: arrondi(j.x), y: arrondi(j.y), z: arrondi(j.z), fin: this.temps + def.vie, pret: this.temps + 0.8, def, type };
    this.pieges.push(p);
    this.reseau.diffuser({ t: 'piege+', p: { id: p.id, par: p.par, x: p.x, y: p.y, z: p.z, type } });
  }
  // Les bots perdent quelqu'un de vue pendant un moment (clone, invisibilité)
  perdreDeVue(j, duree) {
    j.leurreJusqua = this.temps + duree;
    for (const b of this.joueurs.values()) if (b.bot && b.cible === j.id) { b.cible = null; b.voit = false; b.agresseur = null; }
  }
  // Les pièges attendent qu'un ennemi marche dessus
  majPieges() {
    for (const p of [...this.pieges]) {
      if (this.temps >= p.fin) { this.retirerPiege(p, false); continue; }
      if (this.temps < p.pret) continue;
      const poseur = this.joueurs.get(p.par);
      for (const e of this.joueurs.values()) {
        if (!e.vivant || e.id === p.par || e.ph !== 'sol' || (poseur && memeEquipe(poseur, e))) continue;
        if (Math.hypot(e.x - p.x, e.z - p.z) > p.def.rayon || Math.abs(e.y - p.y) > 1.8) continue;
        this.retirerPiege(p, true);
        if (p.def.explose) this.exploser(p.par, p.x, p.y + 0.4, p.z, 'esprit', { rayon: p.def.explose, degats: p.def.degats, esprit: p.type }); // la mine de Clac
        else { if (p.def.gel) this.ralentir(e, p.def.gel[0], p.def.gel[1]); this.blesser(e.id, p.def.degats, p.par, 'esprit', false); }
        break;
      }
    }
  }

  // ---------- Les 50 esprits « à réglages » (22 nov. 2026) ----------
  // Leur pouvoir est décrit dans esprits.js (a : { t: sorte, … }) ; une seule fonction par sorte de pouvoir.
  buffDe(j) { return j && j.buff && this.temps < j.buff.fin ? j.buff : null; }
  finBuff(j) {
    if (!j.buff) return;
    if (j.buff.invisible) j.leurreJusqua = 0;
    j.buff = null;
    this.reseau.diffuser({ t: 'buffFin', id: j.id });
  }
  // Ce qu'une élimination rapporte (PV, bouclier ; les matériaux d'un joueur, c'est son propre jeu qui les ajoute)
  bonusElimination(k) {
    if (!k || !k.vivant || !k.esprit) return;
    const pv = don(k.esprit, 'killPv', 0), bo = don(k.esprit, 'killBouclier', 0);
    if (k.bot) k.mats = Math.min(999, (k.mats || 0) + don(k.esprit, 'killMats', 0));
    if ((pv && k.pv < 100) || (bo && k.bouclier < 100)) {
      k.pv = Math.min(100, k.pv + pv); k.bouclier = Math.min(100, k.bouclier + bo);
      this.reseau.diffuser({ t: 'pv', id: k.id, pv: k.pv, b: k.bouclier });
    }
  }
  // Les murs se posent sur une grille de 4 m de haut : quand le joueur est en haut d'une case, le mur ne dépasse presque pas du sol.
  // Les pouvoirs qui posent des murs ajoutent alors l'étage du dessus (sinon la tête dépasse, ou le toit cogne).
  etagesMurs(y) {
    const depasse = (Math.floor((y + 0.6) / CASE) + 1) * CASE - y; // hauteur de mur au-dessus des pieds
    return depasse < 2.3 ? [0, CASE] : [0];
  }
  // Est-ce que a voit b (aucun mur entre les deux) ?
  voitJoueur(a, b) {
    const ox = a.x, oy = a.y + 1.5, oz = a.z;
    let dx = b.x - ox, dy = b.y + 1.2 - oy, dz = b.z - oz;
    const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
    const h = this.monde.lancerRayon(ox, oy, oz, dx, dy, dz, L);
    return !h || h.t > L - 0.6;
  }
  // Le sol sous un point (pour y poser un nuage, y faire tomber un météore) ; jamais sous l'eau
  solSous(x, y, z) {
    const h = this.monde.lancerRayon(x, y + 0.5, z, 0, -1, 0, 400);
    return Math.max(h ? h.y : this.monde.hauteurTerrain(x, z), 0);
  }
  // Le point visé : droit devant le regard, jusqu'au premier mur ou au sol (ou au bout de la portée)
  viser(j, ry, rx, portee) {
    const ox = j.x, oy = j.y + 1.5, oz = j.z;
    const dx = -Math.sin(ry) * Math.cos(rx), dy = Math.sin(rx), dz = -Math.cos(ry) * Math.cos(rx);
    const h = this.monde.lancerRayon(ox, oy, oz, dx, dy, dz, portee);
    const dist = h ? Math.max(0.5, h.t - 0.3) : portee;
    return { ox, oy, oz, dx, dy, dz, dist, x: ox + dx * dist, y: oy + dy * dist, z: oz + dz * dist };
  }
  // Une explosion de pouvoir : dégâts (à l'abri derrière un mur, on ne prend rien), puis gel et poussée pour ceux qui sont touchés
  impact(j, x, y, z, A, type) {
    for (const e of this.exploser(j.id, x, y, z, 'esprit', { rayon: A.rayon, degats: A.degats, esprit: type })) {
      if (!e.vivant) continue;
      if (A.gel) this.ralentir(e, A.gel[0], A.gel[1]);
      if (A.pousse) { const d = Math.hypot(e.x - x, e.z - z) || 1; this.pousser(e, (e.x - x) / d * A.pousse, A.pousse * 0.45, (e.z - z) / d * A.pousse); }
    }
  }

  // Ce que l'hôte calcule AVANT d'annoncer le pouvoir (les autres joueurs en ont besoin pour l'afficher)
  preparerGenerique(j, A, type, ry, rx, m) {
    const P3 = (x, y, z) => [arrondi(x), arrondi(y), arrondi(z)];
    const cibleBot = j.bot && j.cible ? this.joueurs.get(j.cible) : null; // un bot vise directement son adversaire
    const auSol = portee => { // le point du sol visé
      if (cibleBot && Math.hypot(cibleBot.x - j.x, cibleBot.z - j.z) <= portee) return { x: cibleBot.x, y: this.solSous(cibleBot.x, cibleBot.y + 1, cibleBot.z), z: cibleBot.z };
      const v = this.viser(j, ry, rx, portee);
      return { x: v.x, y: this.solSous(v.x, v.y, v.z), z: v.z };
    };
    switch (A.t) {
      case 'boule': {
        // part droit devant, s'arrête au premier mur, au sol ou au premier ennemi, puis explose
        const v = this.viser(j, ry, rx, A.portee);
        let dist = v.dist;
        for (const e of this.ennemisAutour(j, A.portee)) {
          const ex = e.x - v.ox, ey = e.y + 1 - v.oy, ez = e.z - v.oz;
          const t = ex * v.dx + ey * v.dy + ez * v.dz; // distance le long du tir
          if (t < 1 || t > dist) continue;
          if (Math.hypot(ex - v.dx * t, ey - v.dy * t, ez - v.dz * t) < 1.1) dist = t;
        }
        const x = v.ox + v.dx * dist, y = v.oy + v.dy * dist, z = v.oz + v.dz * dist, duree = dist / A.vitesse;
        this.differer(duree, () => this.impact(j, x, y, z, A, type));
        return { o: P3(v.ox, v.oy, v.oz), b: P3(x, y, z), duree: arrondi(duree) };
      }
      case 'frappe': {
        // tombe du ciel un instant plus tard, là où l'on vise (plusieurs fois pour une éruption)
        const c = auSol(A.portee), pts = [];
        for (let k = 0; k < (A.n || 1); k++) {
          const a = Math.random() * Math.PI * 2, d = k ? (0.35 + Math.random() * 0.65) * (A.ecart || 0) : 0;
          const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, y = k ? this.solSous(x, c.y + 6, z) : c.y;
          pts.push(P3(x, y, z));
          this.differer(A.delai + k * 0.22, () => this.impact(j, x, y + 0.4, z, A, type));
        }
        return { c: pts };
      }
      case 'nuage': {
        // reste au sol quelques secondes : à mes pieds (portée 0) ou là où je vise
        const c = A.portee ? auSol(A.portee) : { x: j.x, y: this.solSous(j.x, j.y + 1, j.z), z: j.z };
        this.nuages.push({ id: this.prochainNuage++, par: j.id, x: c.x, y: c.y, z: c.z, def: A, tic: this.temps + 0.5, tics: Math.max(1, Math.round(A.duree)) });
        return { n: P3(c.x, c.y, c.z) };
      }
      case 'chaine': {
        // le plus proche que l'on voit, puis ça saute d'ennemi en ennemi
        const pts = [P3(j.x, j.y + 1.6, j.z)], touches = [];
        let de = j, portee = A.portee;
        for (let k = 0; k < A.degats.length; k++) {
          const cible = this.ennemisAutour(j, portee, de.x, de.y, de.z).find(e => !touches.includes(e) && (k > 0 || this.voitJoueur(j, e)));
          if (!cible) break;
          touches.push(cible);
          pts.push(P3(cible.x, cible.y + 1.2, cible.z));
          de = cible; portee = A.saut;
        }
        if (!touches.length) return { vide: true };
        touches.forEach((e, k) => this.differer(0.08 * k, () => this.blesser(e.id, A.degats[k], j.id, 'esprit', false)));
        // Morsi (vampire) : la morsure rend autant de PV
        if (A.vol) this.differer(0.1, () => { if (j.vivant && j.pv < 100) { j.pv = Math.min(100, j.pv + Math.round(A.degats[0] * A.vol)); this.reseau.diffuser({ t: 'pv', id: j.id, pv: j.pv, b: j.bouclier }); } });
        return { pts };
      }
      case 'teleport': {
        if (j.bot) {
          // un bot se rapproche de son adversaire (il s'arrête à 5 m)
          if (!cibleBot) return { vide: true };
          const dx = cibleBot.x - j.x, dz = cibleBot.z - j.z, d = Math.hypot(dx, dz) || 1, pas = Math.min(A.portee, Math.max(0, d - 5));
          const x = j.x + dx / d * pas, z = j.z + dz / d * pas, y = this.solSous(x, Math.max(j.y, cibleBot.y) + 2, z) + 0.1;
          j.x = x; j.y = y; j.z = z; j.vx = j.vy = j.vz = 0;
          return { a: P3(x, y, z) };
        }
        // un joueur s'est déjà déplacé lui-même (c'est son déplacement) : on montre l'arrivée aux autres, si elle est crédible
        const a = m && Array.isArray(m.a) ? m.a.slice(0, 3).map(Number) : null;
        return a && a.every(Number.isFinite) && Math.hypot(a[0] - j.x, a[1] - j.y, a[2] - j.z) <= A.portee + 8 ? { a: a.map(arrondi) } : null;
      }
      case 'echange': {
        // échange de place avec l'ennemi le plus proche que l'on voit
        const e = j.ph === 'sol' ? this.ennemisAutour(j, A.portee).find(e => e.ph === 'sol' && this.voitJoueur(j, e)) : null;
        if (!e) return { vide: true };
        const pa = P3(j.x, j.y, j.z), pb = P3(e.x, e.y, e.z);
        [j.x, j.y, j.z, e.x, e.y, e.z] = [e.x, e.y, e.z, j.x, j.y, j.z];
        for (const q of [j, e]) { q.vx = q.vy = q.vz = 0; if (q.bot && !q.mannequin) { q.dest = { x: q.x, z: q.z }; q.px = q.x; q.pz = q.z; } }
        return { e: e.id, pa, pb };
      }
    }
    return null;
  }

  // Les effets décidés par l'hôte, APRÈS l'annonce du pouvoir
  appliquerGenerique(j, A, type, ry) {
    const fx = -Math.sin(ry), fz = -Math.cos(ry);
    switch (A.t) {
      case 'onde':
        // tout autour de soi : dégâts, gel, poussée (une force négative attire)
        for (const e of this.ennemisAutour(j, A.rayon)) {
          if (A.pousse) {
            const d = Math.hypot(e.x - j.x, e.z - j.z) || 1, f = A.pousse[0] < 0 ? A.pousse[0] * Math.min(1, d / 8) : A.pousse[0];
            this.pousser(e, (e.x - j.x) / d * f, A.pousse[1], (e.z - j.z) / d * f);
          }
          if (A.gel) this.ralentir(e, A.gel[0], A.gel[1]);
          if (A.degats) this.blesser(e.id, A.degats, j.id, 'esprit', false);
        }
        break;
      case 'soin':
        // pour soi, et pour ses coéquipiers proches si le pouvoir a un rayon
        for (const e of this.joueurs.values()) {
          if (!e.vivant || (e !== j && !(A.rayon && memeEquipe(j, e) && Math.hypot(e.x - j.x, e.z - j.z) <= A.rayon))) continue;
          const pv = Math.min(100, e.pv + (A.pv || 0)), b = Math.min(100, e.bouclier + (A.bouclier || 0));
          if (pv === e.pv && b === e.bouclier) continue;
          e.pv = pv; e.bouclier = b;
          this.reseau.diffuser({ t: 'pv', id: e.id, pv, b });
        }
        break;
      case 'buff':
        // un coup de pouce de quelques secondes (la vitesse, c'est le jeu du joueur qui l'applique)
        j.buff = { fin: this.temps + A.duree, degats: A.degats || 0, resiste: A.resiste || 0, regen: A.regen || 0, vitesse: A.vitesse || 0, invisible: !!A.invisible };
        if (A.invisible) this.perdreDeVue(j, A.duree);
        break;
      case 'dash': {
        // ceux qui sont sur le trajet (tout droit, jusqu'au premier mur) sont touchés
        const h = this.monde.lancerRayon(j.x, j.y + 1, j.z, fx, 0, fz, A.distance);
        const dist = h ? h.t : A.distance;
        for (const e of this.ennemisAutour(j, A.distance + 2)) {
          const t = (e.x - j.x) * fx + (e.z - j.z) * fz;
          if (t < 0 || t > dist + 1 || Math.abs(e.y - j.y) > 3) continue;
          if (Math.hypot(e.x - j.x - fx * t, e.z - j.z - fz * t) <= 1.6) this.blesser(e.id, A.degats, j.id, 'esprit', false);
        }
        if (j.bot) { j.vx = fx * A.distance / A.duree; j.vz = fz * A.distance / A.duree; j.pousseJusqua = this.temps + A.duree; } // un bot fonce vraiment
        break;
      }
      case 'bond':
        if (j.bot) { j.vy = A.haut; j.vx = fx * A.avant; j.vz = fz * A.avant; j.auSol = false; j.pousseJusqua = this.temps + 0.6; }
        break;
      case 'piege': this.poserPiege(j, A, type); break;
      case 'objet': {
        // des objets tombent devant soi, côte à côte
        const n = A.objets.length;
        A.objets.forEach((it, k) => { const c = (k - (n - 1) / 2) * 0.9; this.creerButin({ ...it }, j.x + fx * 2 + fz * c, j.y + 0.1, j.z + fz * 2 - fx * c); });
        break;
      }
      case 'murs': {
        const M = this.monde;
        const etages = this.etagesMurs(j.y);
        if (A.forme === 'bunker') {
          // 4 murs autour de soi et un toit (posé au-dessus du dernier étage de murs)
          for (const dy of etages) for (let k = 0; k < 4; k++) this.construire(j.id, cibleConstruction(M, 'mur', j.x, j.y + dy, j.z, ry + k * Math.PI / 2, 0));
          this.construire(j.id, cibleConstruction(M, 'sol', j.x, j.y + etages[etages.length - 1], j.z, ry, 1));
        } else {
          // 3 murs côte à côte, devant soi
          for (const dy of etages) {
            const c = cibleConstruction(M, 'mur', j.x, j.y + dy, j.z, ry, 0);
            this.construire(j.id, c);
            for (const s of [-1, 1]) this.construire(j.id, cibleConstruction(M, 'mur', j.x + (c.axe === 'z' ? s * CASE : 0), j.y + dy, j.z + (c.axe === 'x' ? s * CASE : 0), ry, 0));
          }
        }
        break;
      }
      case 'clone': this.perdreDeVue(j, OMBRE.oubli); break;
      // vision : seulement de l'affichage chez le joueur ; téléportation, échange, bond et élan : le joueur se déplace lui-même
    }
  }

  // Nuages posés par un pouvoir (lave, poison, encre, pluie de soin) : une fois par seconde, ils touchent ceux qui sont dedans
  majNuages() {
    for (let i = this.nuages.length - 1; i >= 0; i--) {
      const n = this.nuages[i];
      if (this.temps < n.tic) continue;
      n.tic += 1;
      const A = n.def, auteur = this.joueurs.get(n.par);
      for (const e of this.joueurs.values()) {
        if (!e.vivant || e.ph === 'dirigeable' || Math.hypot(e.x - n.x, e.z - n.z) > A.rayon || Math.abs(e.y - n.y) > 4) continue;
        if (e.id === n.par || (auteur && memeEquipe(auteur, e))) {
          if (A.soin && e.pv > 0 && e.pv < 100) { e.pv = Math.min(100, e.pv + A.soin); this.reseau.diffuser({ t: 'pv', id: e.id, pv: e.pv, b: e.bouclier }); }
          continue;
        }
        if (A.gel) this.ralentir(e, 1.3, A.gel);
        if (A.dps) this.blesser(e.id, A.dps, n.par, 'esprit', false);
      }
      if (--n.tics <= 0) this.nuages.splice(i, 1);
    }
  }

  // ---------- Entraînement ----------
  majMannequin(b, dt) {
    // planté sur son poteau : il ne marche pas, il se tourne vers le joueur le plus proche (cible face à lui)
    let proche = null, pd = 45;
    for (const j of this.joueurs.values()) {
      if (j.bot || !j.vivant) continue;
      const d = Math.hypot(j.x - b.x, j.z - b.z);
      if (d < pd) { pd = d; proche = j; }
    }
    if (proche) b.ry = angleVers(b.ry, Math.atan2(-(proche.x - b.x), -(proche.z - b.z)), Math.min(1, dt * 1.5));
    b.vx = b.vz = 0; b.vy -= 25 * dt;
    this.monde.deplacer(b, dt);
    b.a = ''; b.f = b.auSol ? 1 : 0;
  }

  // Mêlée : une élimination ne sort personne de la partie. Le tireur marque un point, la victime réapparaît
  // dans la zone ; le premier à l'objectif gagne.
  marquer(j, auteur, arme) {
    const k = auteur && auteur !== j.id ? this.joueurs.get(auteur) : null;
    if (k) { k.kills++; this.bonusElimination(k); if (k.bot && Math.random() < 0.4) { k.emT = 2.5; k.em = (k.look && k.look.emote) || 'salut'; } }
    // Modes : par équipes, le point va à l'équipe du tireur (ou à l'équipe d'en face s'il n'y a pas de tireur : chute…)
    let eq = 0;
    if (this.scores) { eq = k && k.equipe ? k.equipe : j.equipe === 1 ? 2 : 1; this.scores[eq] = (this.scores[eq] | 0) + 1; }
    const regain = this.surCarte ? this.regles.regain | 0 : 0; // Modes : une élimination rend des PV (Rouges contre Bleus)
    if (regain && k && k.vivant) {
      const pv = Math.min(regain, 100 - k.pv);
      k.pv += pv; k.bouclier = Math.min(100, k.bouclier + regain - pv);
      this.reseau.diffuser({ t: 'pv', id: k.id, pv: k.pv, b: k.bouclier, regain });
    }
    const dist = k ? Math.round(Math.hypot(k.x - j.x, k.y - j.y, k.z - j.z)) : 0;
    this.reseau.diffuser({ t: 'frag', v: j.id, k: k ? k.id : null, a: arme || '', kills: k ? k.kills : 0, dist, x: arrondi(j.x), y: arrondi(j.y), z: arrondi(j.z), ...(this.scores ? { eq, scores: this.scores } : {}) });
    this.lacherEclats(j);
    if (j.esprit && j.esprit.choisi) {
      const type = j.esprit.type, niv = niveauDe(j.esprit);
      j.esprit = null;
      this.reseau.diffuser({ t: 'espritLibre', id: j.id });
      this.lacherEsprit(type, j.x, j.y, j.z, niv);
    }
    this.reapparaitre(j, null);
    j.ph = 'sol'; // même s'il tombait encore du dirigeable
    if (j.bot) { j.cible = null; j.voit = false; j.agresseur = null; j.objectif = null; j.dest = { x: j.x, z: j.z }; j.destT = 0; j.soinT = 0; j.mun = OBJETS[j.arme.objet].chargeur; j.rechargeT = 0; }
    if (this.scores) { // Modes : l'équipe qui atteint l'objectif (ou marque pendant le « point en or ») gagne
      if (!this.fini && (this.scores[eq] >= this.objectif || this.prolongation)) this.finirEquipes(eq);
      return;
    }
    if (k && this.objectif && (k.kills >= this.objectif || (this.tournoi && this.temps > this.tournoi.dureeJeu)) && !this.fini) { // Tournois : point décisif
      this.fini = true;
      this.recompenserVictoire([k]);
      this.reseau.diffuser({ t: 'fin', gagnant: k.id, nom: k.nom, kills: k.kills, equipe: 0, gagnants: [k.id], melee: true });
    }
  }

  reapparaitre(j, auteur) {
    const a = auteur && auteur !== j.id ? this.joueurs.get(auteur) : null;
    if (j.mannequin) {
      if (a) { a.kills++; this.avancerDefi(a.id, 'mannequins'); }
      this.reseau.diffuser({ t: 'mannequin', id: j.id, par: auteur || null, x: arrondi(j.x), y: arrondi(j.y), z: arrondi(j.z) });
    }
    if (this.surCarte) { this.replacer(j); return; } // Modes
    // au centre de l'île (entraînement) ou quelque part dans la zone (Mêlée)
    const zf = this.regles.zoneFixe ? etatZone(this.zone, this.temps) : null;
    const p = zf ? this.pointTerre(Math.random, zf.x, zf.z, zf.r * 0.8) : this.pointTerre(Math.random, 0, 0, j.mannequin ? 45 : 30);
    const h = this.monde.lancerRayon(p.x, 160, p.z, 0, -1, 0, 320);
    j.x = p.x; j.z = p.z; j.y = (h ? h.y : this.monde.hauteurTerrain(p.x, p.z)) + 0.5; j.vx = j.vz = j.vy = 0;
    j.pv = 100; j.bouclier = 0; j.poison = null;
    this.reseau.diffuser({ t: 'pv', id: j.id, pv: 100, b: 0, reap: true });
    if (!j.bot) this.reseau.envoyerA(j.id, { t: 'reapparition', x: arrondi(j.x), y: arrondi(j.y), z: arrondi(j.z) });
  }

  // ---------- Modes : réapparition, état public et fin d'une partie sur une carte de mode ----------
  // Réapparition sur une carte de mode : un mannequin revient sur sa place ; un joueur sur une place d'apparition (de son
  // équipe), la plus loin des ennemis parmi 6 ; par équipes, il attend « delaiReapparition » secondes, puis il est
  // protégé « protection » secondes.
  replacer(j) {
    const R = this.regles;
    if (j.mannequin && j.placeMannequin) { const p = j.placeMannequin; j.x = p.x; j.y = p.y; j.z = p.z; j.ry = p.ry; }
    else {
      const ap = this.monde.apparitions || {};
      const eqs = Array.isArray(ap.equipes) ? ap.equipes : [];
      let liste = this.nbEquipes > 1 && eqs[j.equipe - 1] && eqs[j.equipe - 1].length ? eqs[j.equipe - 1] : Array.isArray(ap.libre) && ap.libre.length ? ap.libre : eqs.flat();
      if (!liste.length) liste = [{ x: 0, z: 0 }];
      let best = liste[0], bd = -1;
      for (let k = 0; k < Math.min(6, liste.length); k++) {
        const p = liste[Math.floor(Math.random() * liste.length)];
        let dmin = 1e9;
        for (const e of this.joueurs.values()) if (e !== j && e.vivant && !e.mannequin && !memeEquipe(e, j)) dmin = Math.min(dmin, Math.hypot(e.x - p.x, e.z - p.z));
        if (dmin > bd) { bd = dmin; best = p; }
      }
      this.poser(j, [best], 0);
      j.x += (Math.random() - 0.5) * 1.2; j.z += (Math.random() - 0.5) * 1.2; // (deux joueurs sur la même place)
    }
    j.vx = j.vz = j.vy = 0;
    j.pv = 100; j.bouclier = 0; j.poison = null;
    const attente = j.mannequin ? 0 : R.delaiReapparition || 0;
    j.attenteJusqua = this.temps + attente;
    j.protegeJusqua = this.temps + attente + (j.mannequin ? 0 : R.protection || 0);
    this.reseau.diffuser({ t: 'pv', id: j.id, pv: 100, b: 0, reap: true });
    if (!j.bot) this.reseau.envoyerA(j.id, { t: 'reapparition', x: arrondi(j.x), y: arrondi(j.y), z: arrondi(j.z), ry: arrondi(j.ry), attente, protection: R.protection || 0 });
  }

  // Chaque image, sur une carte de mode : crochet tick du mode, butin de la carte qui revient, fin à la durée, état public
  tickCarte(dt) {
    if (this.module) appeler(this.module, 'hote', 'tick', this, dt);
    this.fixesT += dt;
    if (this.fixesT >= 1) {
      this.fixesT = 0;
      for (const f of this.butinsFixes || []) {
        if (!f.pt.retour || this.butins.has(f.id)) continue;
        if (!f.revient) { f.revient = this.temps + f.pt.retour; continue; }
        if (this.temps < f.revient) continue;
        const b = this.creerButin({ objet: f.pt.fixe.objet, rarete: f.pt.fixe.rarete | 0, ...this.quantiteFixe(f.pt.fixe.objet) }, f.pt.x, f.pt.y, f.pt.z);
        f.id = b.id; f.revient = 0;
        if (this.butinsPoses) this.butinsPoses.add(b.id); // Modes
      }
    }
    const R = this.regles;
    if (this.scores && !this.fini && R.duree && this.temps >= R.duree + (this.prolongation ? R.prolongation || 0 : 0)) {
      const a = this.scores[1] | 0, b = this.scores[2] | 0;
      if (a !== b) this.finirEquipes(a > b ? 1 : 2);
      else if (!this.prolongation && R.prolongation) { this.prolongation = true; this.reseau.diffuser({ t: 'info', texte: '⚖️ Égalité ! Point en or : la prochaine élimination gagne.' }); }
      else this.finirEquipes(0);
    }
    // état public du mode (scores, chrono, crochet « public ») : envoyé quand il change, 4 fois par seconde au plus
    this.modeT += dt;
    if (this.modeT >= 0.25) {
      this.modeT = 0;
      const etat = { scores: this.scores, fin: R.duree ? R.duree + (this.prolongation ? R.prolongation || 0 : 0) : 0, prolongation: this.prolongation,
        p: this.module ? appeler(this.module, 'hote', 'public', this) || null : null };
      const texte = JSON.stringify(etat);
      if (texte !== this.modeEnvoi) { this.modeEnvoi = texte; this.reseau.diffuser({ t: 'mode', ...etat }); }
    }
  }

  // Fin d'une partie par équipes : e = l'équipe gagnante (0 = match nul)
  finirEquipes(e) {
    if (this.fini) return;
    this.fini = true;
    const gagnants = [...this.joueurs.values()].filter(j => e && j.equipe === e);
    if (gagnants.length) this.recompenserVictoire(gagnants.filter(j => j.vivant));
    const meilleur = gagnants.slice().sort((a, b) => b.kills - a.kills)[0] || null;
    this.reseau.diffuser({ t: 'fin', gagnant: meilleur ? meilleur.id : null, nom: meilleur ? meilleur.nom : null, kills: meilleur ? meilleur.kills : 0, equipe: e,
      gagnants: gagnants.map(j => j.id), scores: this.scores, nul: !e, equipes: true, mode: this.options.mode });
  }

  avancerDefi(id, cle) {
    if (!this.options.entrainement || this.fini || !this.defis) return;
    const d = this.defis.get(id);
    const def = DEFIS_ENTRAINEMENT.find(x => x.id === cle);
    if (!d || !def || d[cle] >= def.n) return;
    d[cle]++;
    this.reseau.envoyerA(id, { t: 'defis', d });
    if (DEFIS_ENTRAINEMENT.every(x => d[x.id] >= x.n)) {
      this.fini = true;
      const j = this.joueurs.get(id);
      this.reseau.diffuser({ t: 'fin', gagnant: id, nom: j.nom, kills: j.kills, equipe: 0, gagnants: [id], entrainement: true });
    }
  }

  reactionBot(b, auteur) {
    if (b.mannequin) return;
    b.agresseur = auteur;
    b.vueT = 0;
    b.emT = 0; b.em = '';
    if (b.ph !== 'sol' || b.mats < 10 || this.temps - b.constrT < 2.5 || Math.random() > [0.25, 0.45, 0.75][this.options.difficulte]) return;
    const a = this.joueurs.get(auteur);
    if (!a) return;
    b.constrT = this.temps;
    const ry = Math.atan2(-(a.x - b.x), -(a.z - b.z));
    const c = cibleConstruction(this.monde, 'mur', b.x, b.y, b.z, ry, 0);
    if (this.construire(b.id, c)) b.mats -= 10;
    if (Math.random() < 0.4 && b.mats >= 10) {
      const r2 = cibleConstruction(this.monde, 'rampe', b.x, b.y, b.z, ry, 0);
      if (this.construire(b.id, r2)) b.mats -= 10;
    }
    // les bots difficiles s'enferment parfois dans une petite boîte
    if (this.options.difficulte === 2 && Math.random() < 0.35 && b.mats >= 30) {
      for (const dr of [Math.PI / 2, -Math.PI / 2, Math.PI]) {
        const c = cibleConstruction(this.monde, 'mur', b.x, b.y, b.z, ry + dr, 0);
        if (this.construire(b.id, c)) b.mats -= 10;
      }
    }
  }

  retourSalon() {
    this.enCours = false;
    this.reseau.diffuser({ t: 'retourSalon' });
    this.diffuserSalon();
  }
}
