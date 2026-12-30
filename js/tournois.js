// Tournois automatiques (saison 2 « Le Grand Réveil ») — page « ⚔️ Tournois » de l'accueil.
// - Prochains tournois (heure de Paris, compte à rebours, format, récompenses), inscription / désinscription,
//   « ✋ Je suis là ! » dans le dernier quart d'heure (format Duel seulement : le serveur n'a pas de format en équipe) ;
// - tableau en direct (colonnes par tour, mon chemin surligné, match en cours qui pulse), lisible sur téléphone ;
// - bandeau « ⚔️ Ton match est prêt ! » au-dessus de TOUTES les pages du menu, et pendant une autre partie ;
// - entrée automatique dans la salle du match (jeu.js crée / rejoint la salle avec reseau.heberger / reseau.rejoindre,
//   qui existent déjà : AUCUNE modification de PeerJS) ;
// - envoi du résultat de chaque manche (repris après un rechargement), score de la série, résultat final, récompenses.
//
// Le SERVEUR décide de tout (serveur/tournois.py, docs/PLAN-TOURNOIS.md) : ce fichier affiche ses réponses et lui envoie
// ce que le jeu a vu. Il ne donne JAMAIS rien tout seul : ni gemme, ni victoire, ni place dans le tableau.
// On interroge le serveur seulement quand c'est utile (inscrit, ou tournoi en cours : l'intervalle est donné par le
// serveur), et la liste publique quand la page est ouverte (et toutes les 90 s sur l'accueil, pour la carte #tournoiAccueil).
//
// Branchement (FAIT le 28 déc. 2026 dans l'accueil A : jeu.js, hote.js, index.html) — jeu.js, juste après initCadeaux(...) :
//   initTournois({ profil, menus, son: n => { initSons(); son(n); }, toast, reglages,
//     entrerDansMatch: m => entrerDansMatchTournoi(m), enPartie: () => $('#menu').classList.contains('cache'),
//     quitterPartie: () => { try { reseau.fermer(); } catch (e) { /* rien */ } location.href = location.pathname + '?tournoi=suite'; },
//     exigerRegles: f => exigerRegles(f) });
import { URL_API } from './retours.js';
import { objet, sauverProfil, retirerExclusifsNonConfirmes } from './boutique.js';

const $ = s => document.querySelector(s);
const CLE_JOUEUR = 'natx-royale-joueur';        // la même clé que retours.js (on la lit, on ne la crée ni ne l'efface jamais)
const CLE_ENTREE = 'natx-tournoi-manche';       // sessionStorage : la manche où le jeu est entré { match, manche, essai, code, role }
const CLE_RESULTAT = 'natx-tournoi-resultat';   // sessionStorage : résultat pas encore reçu par le serveur (renvoyé au rechargement)
const CLE_FAITS = 'natx-tournoi-faits';         // sessionStorage : manches dont le serveur a bien reçu notre résultat
const CLE_VUS = 'natx-tournoi-vus';             // localStorage : annonces déjà faites (annulation, récompenses) — affichage seulement
const ENTREE_AUTO = 10;                          // secondes avant l'entrée automatique dans la salle du match
const ATTENTE_ERREUR = [10, 20, 30, 60];         // serveur muet : on réessaie de moins en moins souvent
const ISSUES = ['gagne', 'perdu', 'egalite', 'interrompue'];
const RE_PARTIE = /^[0-9a-z]{8,32}$/;             // même règle que serveur/tournois.py (sinon le serveur refuse)
const TROPHEES = { corail: 'Trophée de Corail', ecume: 'Trophée d\'Écume', aurore: 'Trophée de l\'Aurore' };
const OBJETS = { 'dos:etendard_des_vainqueurs': 'Étendard des Vainqueurs', 'pioche:sceptre_des_duels': 'Sceptre des Duels' };
const FINS = ['objectif', 'adversaire_parti', 'hote_perdu', 'temps'];
const connu = k => { const [c, i] = String(k).split(':'); return !!objet(c, i); }; // le jeu (boutique.js) connaît-il cet objet ?
// Formats connus (le serveur peut en annoncer d'autres : ils s'affichent avec leur nom)
const FORMATS = {
  duel: { nom: 'Duel', court: 'Mêlée 1 contre 1', texte: 'Mêlée en 1 contre 1, sans bot : le premier à 3 éliminations gagne la manche. Finale en 2 manches gagnantes.' },
};
const MODES = { melee: 'Mêlée', solo: 'Battle Royale' };
// Valeurs du plan (PLAN-TOURNOIS.md § 3.1) : affichées seulement si le serveur ne donne pas les siennes
const RECOMPENSES_DEFAUT = { jouer: 3, victoire: 5, finaliste: 5, champion: 12, bonus8: 8, jour_max: 45, semaine_max: 120, connexions_min: 3 };
const ETATS_MATCH = {
  vide: '', attente: 'en attente', appel: '⚔️ appelé', en_cours: '🔴 en cours', fini: '', forfait: 'forfait',
  double_forfait: 'double forfait', exempt: 'exempté', litige: '⚖️ litige', decide: 'décidé', annule: 'annulé',
};
const ETATS_MOI = {
  inscrit: 'Inscrit', absent: 'Absent (pas de « Je suis là ! »)', retire: 'Désinscrit', en_lice: 'En lice', elimine: 'Éliminé',
  finaliste: 'Finaliste', champion: 'Champion', disqualifie: 'Disqualifié',
};

let ctx = null;
const S = {
  decalage: 0,            // heure du serveur − heure du navigateur (secondes) : pour les comptes à rebours, jamais pour décider
  liste: null,            // GET /api/tournois
  tableau: null,          // GET /api/tournois/<id>
  moi: null,              // POST /api/tournois/moi
  palmares: null,         // POST /api/tournois/palmares
  palmaresT: 0,
  reseau: 'attente',      // attente | ok | coupe
  erreurs: 0,
  refus: null,            // { tournoi, texte, code } : dernier refus du serveur (inscription, présence…)
  occupe: new Set(),      // demandes en cours : un double clic n'envoie jamais deux fois
  minuteurMoi: 0, minuteurPage: 0, minuteurTic: 0, prochainMoi: null,
  pageOuverte: false,
  onglet: 'prochains',    // onglet visible sur téléphone
  alerte: null,           // { type: 'match' | 'presence' | 'depart', cle, match, autoA, vasY }
  autoDe: new Map(),      // match → heure (performance.now) de l'entrée automatique
  debutManche: new Map(), // manche → heure (performance.now) où elle commence (pause de 20 s entre deux manches)
  tentes: new Map(),      // manche → heure (performance.now) où le jeu a essayé d'y entrer (une fois par chargement de page)
  menuDepuis: 0,          // le menu est visible depuis cette heure (performance.now)
  vuPartie: false,        // depuis l'entrée dans le match, le jeu a bien quitté le menu (salon, partie ou écran de fin)
  entree: null,           // dernière manche où le jeu est entré (copie de sessionStorage)
  entreeIci: false,       // le jeu est entré dans une salle de tournoi pendant CE chargement de page
  departPrevu: 0,         // quitter la partie finie pour aller au match suivant (heure performance.now)
  envoi: null,            // { cle, p } : envoi du résultat en cours (jamais deux en même temps)
  moiEnCours: null,       // demande « moi » en cours (promesse)
  moiSuivante: null,      // la demande « moi » qui repartira juste après
  dernierResultat: null,  // { match, manche, essai, t, texte } : pour « Contester » pendant 3 min
  contestation: null,     // { texte } formulaire ouvert
  confirmDesinsc: 0,      // tournoi dont la désinscription attend une confirmation
  ecouteurs: new Set(),
  signatureMatch: '',
  signatures: {},
  suite: false,           // arrivé par ?tournoi=suite (retour d'un match)
  titre: null, titreTexte: null, clignoteT: 0,
  annonces: new Set(),    // sons / vibrations déjà faits (une fois par alerte)
  departFait: false,
  listeAccueilT: 0,        // Accueil A : dernière lecture de la liste pour la carte du prochain tournoi (performance.now)
};

// ---------- Petits outils ----------
function el(tag, classe, texte) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined && texte !== null) e.textContent = String(texte);
  return e;
}
const borner = (v, a, b) => Math.min(b, Math.max(a, v));
const nombre = v => (Number.isFinite(+v) ? +v : 0);
const maintenant = () => Date.now() / 1000 + S.decalage;
const mouvementReduit = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const texteSur = (v, n = 40) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);
function maj(n, t) { if (n && n.textContent !== t) n.textContent = t; }
function lireJson(stockage, cle, defaut) { try { const v = JSON.parse(stockage.getItem(cle) || 'null'); return v == null ? defaut : v; } catch (e) { return defaut; } }
function ecrireJson(stockage, cle, v) { try { if (v == null) stockage.removeItem(cle); else stockage.setItem(cle, JSON.stringify(v)); } catch (e) { /* stockage bloqué */ } }
const sess = () => { try { return window.sessionStorage; } catch (e) { return null; } };
const local = () => { try { return window.localStorage; } catch (e) { return null; } };
function lireS(cle, d) { const s = sess(); return s ? lireJson(s, cle, d) : d; }
function ecrireS(cle, v) { const s = sess(); if (s) ecrireJson(s, cle, v); }
function dejaVu(cle) {
  const l = local(); const vus = l ? lireJson(l, CLE_VUS, []) : [];
  if (Array.isArray(vus) && vus.includes(cle)) return true;
  if (l) ecrireJson(l, CLE_VUS, [...(Array.isArray(vus) ? vus : []), cle].slice(-40));
  return false;
}
const pseudoJoueur = () => texteSur((ctx && ctx.reglages && ctx.reglages.pseudo) || ($('#pseudo') && $('#pseudo').value) || '', 16).trim();
// Inscription : compte tout neuf sans pseudo encore choisi → le jeu tire maintenant le pseudo au hasard (« Joueur853 »),
// le même que celui qu'il prendra en partie (jeu.js lirePseudo) ; sinon le serveur l'inscrirait sous « Joueur »
function pseudoPourInscription() {
  let p = pseudoJoueur();
  if (!p && ctx && typeof ctx.lirePseudo === 'function') { try { p = texteSur(ctx.lirePseudo(), 16).trim(); } catch (e) { /* rien */ } }
  return p;
}
const toast = (t, d) => { try { ctx && ctx.toast && ctx.toast(t, d); } catch (e) { /* rien */ } };
const son = n => { try { ctx && ctx.son && ctx.son(n); } catch (e) { /* rien */ } };
const enPartie = () => { try { return !!(ctx && ctx.enPartie && ctx.enPartie()); } catch (e) { return false; } };

// Heure de Paris (le calendrier des tournois est en heure de Paris)
let fmtParis = null;
function paris(t) {
  const d = new Date(t * 1000);
  try {
    fmtParis = fmtParis || new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'long', hourCycle: 'h23' });
    const o = {};
    for (const p of fmtParis.formatToParts(d)) o[p.type] = p.value;
    return o;
  } catch (e) {
    return { year: String(d.getFullYear()), month: String(d.getMonth() + 1), day: String(d.getDate()), hour: String(d.getHours()), minute: String(d.getMinutes()).padStart(2, '0'), weekday: '' };
  }
}
const heure = t => { const p = paris(t); return `${+p.hour} h ${p.minute}`; };
function jour(t) {
  const cle = p => p.year + p.month + p.day, b = paris(t);
  if (cle(b) === cle(paris(maintenant()))) return 'Aujourd\'hui';
  if (cle(b) === cle(paris(maintenant() + 86400))) return 'Demain';
  return (b.weekday ? b.weekday[0].toUpperCase() + b.weekday.slice(1) + ' ' : '') + (+b.day);
}
function duree(s) {
  s = Math.max(0, Math.round(s));
  if (s >= 2 * 86400) return Math.floor(s / 86400) + ' j';
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
// Compte à rebours mis à jour chaque seconde par tic() (data-fin = heure du serveur visée)
function compte(fin, avant = '', apres = '') {
  const s = el('span', 'tn-compte');
  s.dataset.fin = String(fin); s.dataset.avant = avant; s.dataset.apres = apres;
  s.textContent = avant + duree(fin - maintenant()) + apres;
  return s;
}
function nomTour(tour, nb) {
  const r = nombre(nb) - nombre(tour);
  if (nb && r === 0) return 'Finale';
  if (nb && r === 1) return 'Demi-finales';
  if (nb && r === 2) return 'Quarts de finale';
  if (nb && r === 3) return 'Huitièmes de finale';
  return tour === 1 ? '1er tour' : `${tour}e tour`;
}

// ---------- Parler au serveur (sans toucher à retours.js) ----------
function jeton() {
  try { const j = JSON.parse(localStorage.getItem(CLE_JOUEUR) || 'null'); return j && typeof j.jeton === 'string' ? j.jeton : null; } catch (e) { return null; }
}
function erreur(texte, code, donnees) { return Object.assign(new Error(texte), { code, donnees }); }
async function appel(chemin, corps = null) {
  if (!URL_API) throw erreur('📡 Les tournois ont besoin d\'Internet.', 0);
  let j = null;
  if (corps) {
    j = jeton();
    if (!j) throw erreur('⏳ Ton identité de joueur se prépare : réessaie dans un instant.', 0);
  }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const minuteur = setTimeout(() => { try { ctrl && ctrl.abort(); } catch (e) { /* rien */ } }, 12000);
  let r;
  try {
    r = await fetch(URL_API + chemin, corps
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...corps, jeton: j }), signal: ctrl ? ctrl.signal : undefined }
      : { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
  } catch (e) {
    S.reseau = 'coupe';
    throw erreur('📡 Pas de connexion au serveur des tournois.', 0);
  } finally { clearTimeout(minuteur); }
  let d = {};
  try { d = await r.json(); } catch (e) { d = {}; }
  if (d && Number.isFinite(d.maintenant)) S.decalage = d.maintenant - Date.now() / 1000;
  if (r.status >= 500) { S.reseau = 'coupe'; throw erreur('📡 Le serveur des tournois a un souci : réessaie dans un instant.', r.status, d); }
  S.reseau = 'ok';
  if (!r.ok) throw erreur(typeof d.erreur === 'string' && d.erreur ? d.erreur : 'Le serveur a refusé la demande.', r.status, d);
  return d || {};
}
// une seule demande à la fois par action (double clic, deux minuteurs…)
async function uneFois(cle, f) {
  if (S.occupe.has(cle)) return undefined;
  S.occupe.add(cle);
  majPage();
  try { return await f(); } finally { S.occupe.delete(cle); majPage(); }
}

// ---------- Ce que le serveur dit de MOI (interrogé en boucle pendant un tournoi) ----------
// écran de fin d'une partie (de tournoi ou pas) : le joueur ne joue plus, il peut partir tout de suite vers son match
const finVisible = () => { const f = $('#fin'); return !!f && !f.classList.contains('cache'); };
function dispo() {
  if (document.body && document.body.classList.contains('cinematique')) return false;
  return !enPartie() || finVisible();
}
function ecran() {
  if (document.hidden) return 'cache';
  if (enPartie()) return 'partie';
  return S.pageOuverte ? 'tournois' : 'menu';
}
function interrogerMoi() {
  if (!ctx) return Promise.resolve();
  if (S.moiEnCours) {
    // une demande est déjà partie (avec l'écran d'il y a un instant) : UNE autre repart juste après, pour tous ceux qui attendent
    if (!S.moiSuivante) S.moiSuivante = S.moiEnCours.then(() => { S.moiSuivante = null; return interrogerMoi(); });
    return S.moiSuivante;
  }
  S.moiEnCours = demanderMoi().finally(() => { S.moiEnCours = null; });
  return S.moiEnCours;
}
async function demanderMoi() {
  clearTimeout(S.minuteurMoi);
  const d = await uneFois('moi', async () => {
    try { return await appel('/tournois/moi', { dispo: dispo(), ecran: ecran() }); }
    catch (e) { return e; }
  });
  if (d === undefined) return; // une autre demande est déjà partie
  let prochain = null;
  if (d instanceof Error) {
    S.erreurs++;
    const suivi = !!(S.moi && S.moi.intervalle);
    if (d.code === 401) prochain = S.erreurs <= 2 ? 10 : null;     // identité pas encore reconnue : un essai de plus
    else if (d.code === 429) prochain = 30;
    else if (d.code === 0 || d.code >= 500) prochain = suivi || S.alerte || S.pageOuverte ? ATTENTE_ERREUR[Math.min(S.erreurs - 1, ATTENTE_ERREUR.length - 1)] : null;
    majTout();
  } else {
    S.erreurs = 0;
    appliquerMoi(d);
    // un résultat attend encore (serveur muet au moment de l'envoi) : il repart dès que le serveur répond
    const att = lireS(CLE_RESULTAT, null);
    if (att && att.match && !S.envoi) envoyerResultat(att);
    prochain = Number.isFinite(+d.intervalle) && +d.intervalle > 0 ? borner(+d.intervalle, 2, 120) : null;
  }
  S.prochainMoi = prochain;
  if (prochain) S.minuteurMoi = setTimeout(interrogerMoi, prochain * 1000);
}
function appliquerMoi(d) {
  S.moi = d && typeof d === 'object' ? d : null;
  const t = S.moi && S.moi.tournoi;
  // annonces une seule fois (affichage : le serveur a déjà tout décidé)
  if (t && t.etat === 'annule' && S.moi.message && !dejaVu('annule:' + t.id)) { toast(S.moi.message, 6000); son('message'); }
  const r = S.moi && S.moi.recompenses;
  if (r && Array.isArray(r.objets)) rangerDansCasier(r.objets); // à chaque fois (sans effet si déjà dans le casier)
  if (t && r && !dejaVu('recompenses:' + t.id)) {
    const x = texteRecompenses(r, S.moi.moi);
    toast(`${x.titre}${x.gemmes ? ' ' + x.gemmes : ''}`, 6000);
    son(x.champion ? 'victoire' : 'cadeau');
    try { ctx.surRecompenses && ctx.surRecompenses(r); } catch (e) { /* rien */ }
    S.palmaresT = -1e9; // le palmarès a changé : relu à la prochaine ouverture de la page
  }
  // le match a changé (nouvelle manche d'une série, nouveau code…) : jeu.js est prévenu
  const m = S.moi && S.moi.match;
  if (m && m.manche) {
    const cle = cleManche(m);
    if (!S.debutManche.has(cle)) S.debutManche.set(cle, performance.now() + borner(nombre(m.manche.commence_dans), 0, 120) * 1000);
    // même salle pour la manche suivante (le serveur garde la salle quand la manche d'avant a bien marché) : on y est déjà
    const e = S.entree;
    if (S.entreeIci && e && e.match === m.id && e.code === m.manche.code && (e.manche !== m.manche.numero || e.essai !== m.manche.essai)) {
      S.entree = { ...e, manche: m.manche.numero, essai: m.manche.essai, role: m.manche.role, t: Math.round(maintenant()) };
      ecrireS(CLE_ENTREE, S.entree);
      S.tentes.set(cleManche(m), performance.now());
    }
  }
  const sig = m ? JSON.stringify([m.id, m.etat, m.score, m.manche && [m.manche.numero, m.manche.essai, m.manche.etat, m.manche.code, m.manche.salle_ouverte, m.manche.role]]) : '';
  if (sig !== S.signatureMatch) {
    S.signatureMatch = sig;
    for (const f of S.ecouteurs) { try { f(m ? copie(m) : null); } catch (e) { console.warn('surMatch :', e); } }
  }
  // tournoi en cours : le tableau est relu (si la page est ouverte)
  if (S.pageOuverte && t && ['en_cours', 'tirage', 'fini'].includes(t.etat) && (!S.tableau || !S.tableau.tournoi || S.tableau.tournoi.id !== t.id)) chargerTableau(t.id);
  majDecision();
  majTout();
}
// Le résultat envoyé attendait la décision du serveur (il attend les DEUX résultats et les deux parties, ~20 s) : dès que
// /moi montre la manche (ou le match, ou le tournoi) décidée, la ligne « ⚔️ Tournoi » de l'écran de fin et « Dernière
// manche » de la page sont remises à jour, avec le nouveau score. Affichage seulement : c'est le serveur qui a décidé.
function majDecision() {
  const dr = S.dernierResultat, d = S.moi;
  if (!dr || dr.decide || !d) return;
  const m = d.match, t = d.tournoi, moi = d.moi;
  if (!m || m.id !== dr.match) return;
  const dm = m.derniere_manche;
  const manche = dm && dm.numero === dr.manche && dm.gagnant ? dm : null;
  const matchFini = ETATS_FINIS.includes(m.etat) && !!m.gagnant;
  const pourquoi = c => (c && c !== 'terrain' ? ` (${texteComment(c)})` : '');
  let texte = null;
  if (matchFini && m.gagnant === 'toi') {
    texte = (t && t.etat === 'fini' && moi && moi.etat === 'champion' ? '🏆 Champion ! Tu as gagné le tournoi !' : '✅ Match gagné ! Attends ton prochain adversaire…') + pourquoi(m.comment);
  } else if (matchFini) {
    texte = (moi && moi.etat === 'finaliste' ? '🥈 Finaliste ! Finale perdue.' : '❌ Match perdu : tu es éliminé.') + pourquoi(m.comment);
  } else if (manche) {
    texte = (manche.gagnant === 'toi' ? '✅ Manche gagnée !' : '❌ Manche perdue.') + pourquoi(manche.comment);
  } else if (m.etat === 'litige') {
    texte = '⚖️ Vos résultats ne sont pas d\'accord : le staff regarde (sinon tirage au sort dans quelques minutes).';
  } else if (m.manche && m.manche.numero === dr.manche && m.manche.essai > dr.essai) {
    texte = '🔁 La manche va être rejouée (nouvelle salle).';
  }
  if (!texte) return;
  dr.decide = matchFini || !!manche;
  if (texte === dr.texte) return;
  dr.texte = texte;
  if ($('#finTournoi')) afficherFin(texte);
}
const copie = o => { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return null; } };

// ---------- Liste publique, tableau, palmarès (seulement quand la page est ouverte) ----------
async function chargerListe() {
  const d = await uneFois('liste', async () => { try { return await appel('/tournois'); } catch (e) { return e; } });
  if (d === undefined) return;
  if (!(d instanceof Error)) S.liste = d;
  const id = idTableau();
  if (id && S.pageOuverte) await chargerTableau(id);
  majTout();
}
function idTableau() {
  const t = S.moi && S.moi.tournoi;
  if (t && ['en_cours', 'tirage', 'fini'].includes(t.etat)) return t.id;
  const l = S.liste;
  if (l && l.en_cours && l.en_cours.id) return l.en_cours.id;
  const fini = l && Array.isArray(l.derniers) ? l.derniers.find(x => x && x.etat !== 'annule' && x.id) : null;
  return fini ? fini.id : null;
}
async function chargerTableau(id) {
  if (!Number.isInteger(+id) || +id <= 0) return;
  const d = await uneFois('tableau', async () => { try { return await appel('/tournois/' + (+id)); } catch (e) { return e; } });
  if (d && !(d instanceof Error)) S.tableau = d;
  majTout();
}
async function chargerPalmares(force = false) {
  if (!force && S.palmares && performance.now() - S.palmaresT < 120000) return;
  const d = await uneFois('palmares', async () => { try { return await appel('/tournois/palmares', {}); } catch (e) { return e; } });
  if (d && !(d instanceof Error)) {
    S.palmares = d; S.palmaresT = performance.now();
    // objets rattrapés par le serveur (1er ou 3e tournoi gagné) + tous ceux déjà donnés : remis dans le casier s'ils manquent
    const neufs = rangerDansCasier([...(Array.isArray(d.objets_offerts) ? d.objets_offerts : []), ...(Array.isArray(d.mes_objets) ? d.mes_objets : [])]);
    if (neufs.length) { toast(`🎁 ${neufs.map(o => OBJETS[o]).join(', ')} : dans ton casier !`, 5000); son('cadeau'); }
    // Accueil A (correctif du 29 déc. 2026) : « mes_objets » = TOUS les objets des tournois que le serveur m'a donnés ;
    // un objet des tournois dans le casier sans lui (casier du navigateur modifié à la main…) est retiré et déséquipé
    if (Array.isArray(d.mes_objets)) verifierCasier([...(Array.isArray(d.objets_offerts) ? d.objets_offerts : []), ...d.mes_objets]);
  }
  majTout();
}
function verifierCasier(liste) {
  const p = ctx && ctx.profil;
  const retires = retirerExclusifsNonConfirmes(p, Object.keys(OBJETS), liste);
  if (!retires.length) return;
  console.warn('[tournois] objets des tournois pas donnés par le serveur, retirés du casier :', retires.join(', '));
  try { sauverProfil(p); } catch (e) { console.warn(e); }
  try {
    const m = ctx.menus;
    const menuVisible = !document.getElementById('menu')?.classList.contains('cache');
    if (m) { m.surLook?.(); if (menuVisible && m.page === 'jouer') m.montrerPerso?.(); else if (menuVisible && m.page === 'casier') m.dessinerCasier?.(); }
  } catch (e) { console.warn(e); }
}

// Casier : les cosmétiques des tournois arrivent dans un cadeau DÉJÀ OUVERT sur le serveur, que rien d'autre n'applique
// au profil. Quand le serveur les annonce (récompenses de /moi, palmarès), on les ajoute à profil.possedes (+ « nouveau »)
// et on sauve le profil — rien d'autre (ni pièces ni gemmes). Seulement les 2 objets des tournois, et seulement si le jeu
// les connaît (boutique.js) : un objet inconnu sera rangé après la mise à jour du jeu. Renvoie les objets ajoutés.
function rangerDansCasier(liste) {
  const p = ctx && ctx.profil;
  if (!p || !Array.isArray(p.possedes) || !Array.isArray(liste)) return [];
  const ajoutes = [];
  for (const k of liste) {
    if (typeof k !== 'string' || !OBJETS[k] || p.possedes.includes(k) || ajoutes.includes(k) || !connu(k)) continue;
    p.possedes.push(k);
    if (Array.isArray(p.nouveautes) && !p.nouveautes.includes(k)) p.nouveautes.push(k);
    ajoutes.push(k);
  }
  if (ajoutes.length) { try { sauverProfil(p); } catch (e) { console.warn(e); } }
  return ajoutes;
}

// ---------- Actions du joueur (toujours la réponse du serveur avant d'afficher quoi que ce soit) ----------
async function sInscrire(t) {
  const corps = { tournoi: t.id, pseudo: pseudoPourInscription() };
  const d = await uneFois('inscription:' + t.id, async () => { try { return await appel('/tournois/inscription', corps); } catch (e) { return e; } });
  if (d === undefined) return;
  if (d instanceof Error) { refuser(t, d); return; }
  S.refus = null;
  son('clic');
  toast(d.present ? '✔ Inscrit et présent ! Garde le jeu ouvert.' : '✔ Inscrit ! Reviens dire « Je suis là ! » dans le dernier quart d\'heure.', 4000);
  await interrogerMoi();
  chargerListe();
}
async function seDesinscrire(t) {
  const d = await uneFois('desinscription:' + t.id, async () => { try { return await appel('/tournois/desinscription', { tournoi: t.id }); } catch (e) { return e; } });
  if (d === undefined) return;
  S.confirmDesinsc = 0;
  if (d instanceof Error) { refuser(t, d); return; }
  S.refus = null;
  toast('Tu es désinscrit. À une prochaine fois !', 3000);
  await interrogerMoi();
  chargerListe();
}
async function direPresent(t) {
  const d = await uneFois('presence:' + t.id, async () => { try { return await appel('/tournois/presence', { tournoi: t.id }); } catch (e) { return e; } });
  if (d === undefined) return;
  if (d instanceof Error) { refuser(t, d); return; }
  S.refus = null;
  son('clic');
  toast('✋ C\'est noté : tu es présent ! Garde le jeu ouvert.', 4000);
  await interrogerMoi();
  chargerListe();
}
function refuser(t, e) {
  S.refus = { tournoi: t ? t.id : null, texte: e.message, code: e.code };
  if (e.code !== 0) son('message');
  majTout();
}

// ---------- Le match : alerte, entrée dans la salle, résultat ----------
const cleManche = m => (m && m.manche ? `${m.id}:${m.manche.numero}:${m.manche.essai}` : '');
function dansCeMatch(m) {
  // le jeu est dans la salle de ce match (salon, partie ou écran de fin) : pas d'alerte
  return !!(m && m.manche && S.entreeIci && S.entree && S.entree.match === m.id && S.entree.code === m.manche.code && enPartie());
}
function peutEntrer(m) {
  const mc = m && m.manche;
  if (!mc || typeof mc.code !== 'string' || !mc.code) return false;
  if (mc.role === 'hote') return mc.etat === 'prete' || mc.etat === 'ouverte';
  return !!mc.salle_ouverte && (mc.etat === 'ouverte' || mc.etat === 'complete');
}
function matchPret(m) { return !!(m && (m.etat === 'appel' || (m.etat === 'en_cours' && m.manche && ['prete', 'ouverte', 'complete'].includes(m.manche.etat)))); }
const texteAlerte = a => (a ? (a.type === 'match' ? '⚔️ Ton match est prêt !' : '⚔️ Je suis là ?') : null);
function calculerAlerte() {
  const d = S.moi, m = d && d.match, t = d && d.tournoi, moi = d && d.moi;
  if (m && matchPret(m) && !dansCeMatch(m)) {
    if (!S.autoDe.has(m.id)) S.autoDe.set(m.id, performance.now() + (S.suite ? 3 : ENTREE_AUTO) * 1000);
    return { type: 'match', cle: 'match:' + m.id, match: m };
  }
  if (t && moi && moi.etat === 'inscrit' && !moi.present && t.etat === 'inscriptions') {
    const tp = t.presence_le || (tournoiDeListe(t.id) || {}).presence_le, tf = t.fermeture_le || (tournoiDeListe(t.id) || {}).fermeture_le;
    if (tp && maintenant() >= tp && (!tf || maintenant() < tf)) return { type: 'presence', cle: 'presence:' + t.id, tournoi: t };
  }
  return null;
}
function majAlerte() {
  const a = calculerAlerte();
  const avant = S.alerte;
  if (a && avant && avant.cle === a.cle) a.vasY = avant.vasY; // « J'y vais ! » déjà cliqué pour ce match
  S.alerte = a;
  if (a && (!avant || avant.cle !== a.cle) && !S.annonces.has(a.cle)) {
    S.annonces.add(a.cle);
    son(a.type === 'match' ? 'zone' : 'message');
    if (a.type === 'match') {
      try { if (!ctx.reglages || ctx.reglages.vibrations !== false) navigator.vibrate && navigator.vibrate(200); } catch (e) { /* pas de vibreur */ }
      if (S.pageOuverte) choisirOnglet('moi'); // téléphone : l'onglet « Moi » s'ouvre tout seul
    }
  }
  if (!a) S.departPrevu = 0;
  clignoterTitre(texteAlerte(a));
  dessinerAlerte();
}
function verifierEntree() {
  const a = S.alerte;
  if (!a || a.type !== 'match' || !ctx) { S.departPrevu = 0; return; }
  const m = a.match;
  if (enPartie()) {
    // écran de fin, ou salle de tournoi d'avant (le serveur a changé de salle) : on part tout seul vers le match après un
    // compte à rebours ; pendant une autre partie qui se joue encore : seulement le bouton « Quitter et y aller »
    if (!(finVisible() || S.entreeIci)) return;
    if (!S.departPrevu) S.departPrevu = Math.max(performance.now() + ENTREE_AUTO * 1000, S.debutManche.get(cleManche(m)) || 0);
    const enAttente = !!lireS(CLE_RESULTAT, null); // résultat pas encore reçu : on lui laisse 10 s de plus (il est gardé de toute façon)
    if (a.vasY || performance.now() >= S.departPrevu + (enAttente ? 10000 : 0)) partirVersMatch();
    return;
  }
  S.departPrevu = 0; S.departFait = false;
  if (!peutEntrer(m) || S.tentes.has(cleManche(m))) return;
  const auto = Math.max(S.autoDe.get(m.id) || 0, S.debutManche.get(cleManche(m)) || 0);
  if (performance.now() < (S.debutManche.get(cleManche(m)) || 0)) return; // pause entre deux manches : même « J'y vais ! » attend
  if (a.vasY || performance.now() >= auto) entrer(m);
}
function entrer(m) {
  const cle = cleManche(m);
  if (!cle || S.tentes.has(cle)) return;
  S.tentes.set(cle, performance.now());
  S.menuDepuis = 0; S.vuPartie = false;
  S.entree = { match: m.id, manche: m.manche.numero, essai: m.manche.essai, code: m.manche.code, role: m.manche.role, t: Math.round(maintenant()) };
  ecrireS(CLE_ENTREE, S.entree);
  if (typeof ctx.entrerDansMatch !== 'function') { toast('⚠️ Le jeu ne sait pas encore entrer dans un match de tournoi.', 4000); return; }
  S.entreeIci = true;
  son('clic');
  try {
    const r = ctx.entrerDansMatch(copie(m));
    if (r && typeof r.catch === 'function') r.catch(e => console.warn('Entrée dans le match :', e));
  } catch (e) { console.warn('Entrée dans le match :', e); }
  majTout();
}
function partirVersMatch() {
  if (S.departFait) return; // (remis à zéro quand le menu revient)
  S.departFait = true;
  try { if (ctx.quitterPartie) ctx.quitterPartie(); else location.href = location.pathname + '?tournoi=suite'; } catch (e) { location.href = location.pathname + '?tournoi=suite'; }
  setTimeout(interrogerMoi, 300); // (si le jeu revient au menu sans recharger la page) : « je suis disponible » tout de suite
}
function cliquerJyVais() {
  const a = S.alerte;
  if (!a) return;
  son('clic');
  if (a.type === 'presence') { if (a.tournoi) direPresent(a.tournoi); return; }
  const m = a.match, cle = cleManche(m);
  if (enPartie()) {
    // déjà dans la salle de CE match (double clic pendant l'entrée) : rien ; sinon « Quitter et y aller »
    if (S.entreeIci && S.entree && m && m.manche && S.entree.code === m.manche.code) return;
    a.vasY = true;
    partirVersMatch();
    return;
  }
  a.vasY = true;
  // le jeu a déjà essayé d'entrer il y a plus de 8 s mais il est encore dans le menu (règles à accepter, salle ratée…) : on réessaie
  if (S.tentes.has(cle) && performance.now() - S.tentes.get(cle) > 8000) S.tentes.delete(cle);
  verifierEntree();
  interrogerMoi(); // dispo tout de suite : le serveur crée la salle dès que les deux sont prêts
}

// Jeu → serveur : la salle du match (seul l'hôte dit ouverte / complete / en_jeu / echec ; seul l'invité dit echec_rejoindre)
export function salleTournoi(match, etat, detail) {
  const m = match && match.manche ? match : (S.moi && S.moi.match) || null;
  if (!m || !m.manche || !['ouverte', 'complete', 'en_jeu', 'echec', 'echec_rejoindre'].includes(etat)) return Promise.resolve(null);
  const corps = { match: m.id, manche: m.manche.numero, essai: m.manche.essai, etat };
  if (etat === 'en_jeu') {
    if (!RE_PARTIE.test(String(detail || ''))) { console.warn('salleTournoi : partie_id illisible', detail); return Promise.resolve(null); }
    corps.partie_id = String(detail);
  } else if (detail) corps.detail = texteSur(detail instanceof Error ? detail.message || detail.type : detail, 60);
  if (etat === 'echec' || etat === 'echec_rejoindre') {
    S.entreeIci = false; // la salle n'existe pas : le serveur va donner un nouveau code (rôles échangés)
    toast('📡 La salle du match n\'a pas pu s\'ouvrir : nouvel essai avec un autre code…', 4000);
  }
  const envoyer = async essai => {
    try {
      const d = await appel('/tournois/salle', corps);
      if (d && d.match && S.moi && S.moi.match && S.moi.match.id === d.match.id) { S.moi.match = d.match; appliquerMoi(S.moi); }
      setTimeout(interrogerMoi, 300);
      return d;
    }
    catch (e) {
      if ((e.code === 0 || e.code >= 500) && essai < 3) { await new Promise(r => setTimeout(r, 2000 * (essai + 1))); return envoyer(essai + 1); }
      console.warn('Salle du tournoi :', e.message);
      return null;
    }
  };
  return envoyer(0);
}

// Jeu → serveur : le résultat d'une manche (les deux joueurs l'envoient). Gardé jusqu'à la réponse du serveur.
export function finDeManche(resultat = {}) {
  const ref = mancheJouee();
  const r = {
    match: Number.isInteger(+resultat.match) && +resultat.match > 0 ? +resultat.match : ref && ref.match,
    manche: Number.isInteger(+resultat.manche) && +resultat.manche > 0 ? +resultat.manche : ref && ref.manche,
    essai: Number.isInteger(+resultat.essai) && +resultat.essai > 0 ? +resultat.essai : ref && ref.essai,
    partie_id: RE_PARTIE.test(String(resultat.partie_id || '')) ? String(resultat.partie_id) : null,
    issue: ISSUES.includes(resultat.issue) ? resultat.issue : 'interrompue',
    fin: FINS.includes(resultat.fin) ? resultat.fin : 'adversaire_parti',
    mes_kills: borner(Math.trunc(nombre(resultat.mes_kills)), 0, 50),
    ses_kills: borner(Math.trunc(nombre(resultat.ses_kills)), 0, 50),
  };
  if (!r.match || !r.manche || !r.essai) return Promise.resolve(null);
  const cle = `${r.match}:${r.manche}:${r.essai}`;
  const faits = lireS(CLE_FAITS, []);
  if (Array.isArray(faits) && faits.includes(cle)) return Promise.resolve(null); // déjà reçu par le serveur
  ecrireS(CLE_RESULTAT, r);
  afficherFin('⏳ Envoi du résultat au serveur…');
  return envoyerResultat(r);
}
const cleRes = r => `${r.match}:${r.manche}:${r.essai}`;
function envoyerResultat(r) {
  const cle = cleRes(r);
  if (S.envoi && S.envoi.cle === cle) return S.envoi.p;
  const avant = S.envoi ? S.envoi.p.catch(() => null) : Promise.resolve();
  const p = avant.then(() => essayerResultat(r, 0)).finally(() => { if (S.envoi && S.envoi.p === p) S.envoi = null; });
  S.envoi = { cle, p };
  return p;
}
function oublierResultat(r) { const att = lireS(CLE_RESULTAT, null); if (att && cleRes(att) === cleRes(r)) ecrireS(CLE_RESULTAT, null); }
function mancheJouee() {
  const m = S.moi && S.moi.match, e = S.entree || lireS(CLE_ENTREE, null);
  if (m && m.manche && e && e.match === m.id && e.code === m.manche.code) return { match: m.id, manche: m.manche.numero, essai: m.manche.essai };
  return e ? { match: e.match, manche: e.manche, essai: e.essai } : null;
}
async function essayerResultat(r, essai) {
  let d;
  try { d = await appel('/tournois/resultat', r); }
  catch (e) {
    if ((e.code === 0 || e.code >= 500 || e.code === 429) && essai < 5) {
      afficherFin('📡 Résultat pas encore reçu par le serveur : nouvel essai…');
      await new Promise(ok => setTimeout(ok, [3, 6, 12, 20, 30][essai] * 1000));
      return essayerResultat(r, essai + 1);
    }
    if (e.code === 0 || e.code >= 500) { afficherFin('📡 Le résultat partira tout seul dès que le serveur répond (garde le jeu ouvert).'); return null; }
    oublierResultat(r); // refusé pour de bon (déjà envoyé autrement, manche inconnue…) : on ne le renvoie plus
    afficherFin('⚠️ ' + e.message);
    return null;
  }
  oublierResultat(r);
  const faits = lireS(CLE_FAITS, []);
  ecrireS(CLE_FAITS, [...(Array.isArray(faits) ? faits : []), cleRes(r)].slice(-30));
  const dec = d && d.decision;
  const texte = !dec ? '⏳ Résultat envoyé. Le serveur attend celui de ton adversaire (et vos deux parties)…'
    : dec.gagnant === 'toi' ? '✅ Manche gagnée !' : dec.gagnant === 'adversaire' ? '❌ Manche perdue.'
      : dec.comment === 'litige' ? '⚖️ Vos résultats ne sont pas d\'accord : le staff regarde (sinon tirage au sort dans quelques minutes).' : '🔁 La manche va être rejouée (nouvelle salle).';
  const plein = texte + (dec && dec.gagnant && dec.comment && dec.comment !== 'terrain' ? ` (${texteComment(dec.comment)})` : '');
  const dr = { match: r.match, manche: r.manche, essai: r.essai, t: performance.now(), texte: plein, comment: dec && dec.comment, decide: !!(dec && dec.gagnant) };
  S.dernierResultat = dr;
  if (d && d.match && S.moi) { S.moi.match = d.match; appliquerMoi(S.moi); } // (peut déjà remettre dr.texte à jour : majDecision)
  afficherFin(dr.texte);
  setTimeout(interrogerMoi, 500);
  return d;
}
const ETATS_FINIS = ['fini', 'forfait', 'double_forfait', 'decide', 'exempt', 'annule']; // Tournois
const texteComment = c => ({ terrain: 'sur le terrain', forfait: 'forfait', double_forfait: 'double forfait', exempt: 'exemption', hasard: 'tirage au sort',
  staff: 'décision du staff', regle: 'règles du tournoi', abandon: 'adversaire parti', connexion: 'connexion impossible, tirage au sort',
  litige: 'litige', disqualification: 'disqualification', rejouer: 'rejouée', echec_salle: 'salle en panne',
  accord: 'd\'accord, mais partie pas confirmée : sans gemme de victoire' }[c] || texteSur(c, 40));
// Écran de fin de partie : une ligne sur le tournoi (créée ici, rien à ajouter dans index.html)
function afficherFin(texte) {
  const boite = $('#fin .boite');
  if (!boite) return;
  let n = $('#finTournoi');
  if (!n) {
    n = el('div', 'tn-fin'); n.id = 'finTournoi'; n.setAttribute('role', 'status');
    const avant = boite.querySelector(':scope > .fin-colonnes') || $('#finStats');
    if (avant && avant.parentNode === boite) boite.insertBefore(n, avant); else boite.append(n);
  }
  n.replaceChildren(el('b', null, '⚔️ Tournoi'), el('span', null, texte));
  const m = S.moi && S.moi.match;
  if (m && m.score && m.adversaire && m.manches_gagnantes > 1) n.append(el('small', null, `Série : Toi ${nombre(m.score[0])} – ${nombre(m.score[1])} ${texteSur(m.adversaire.pseudo, 16)}`));
}

// Relire tout de suite (retour au menu après une partie, page de test…) : ma situation, et la liste si la page est ouverte
export function rafraichirTournois() {
  if (!ctx) return Promise.resolve();
  return Promise.all([interrogerMoi(), S.pageOuverte ? chargerListe() : null]);
}
export function surMatch(f) { if (typeof f === 'function') S.ecouteurs.add(f); return () => S.ecouteurs.delete(f); }
export function matchActuel() { return S.moi && S.moi.match ? copie(S.moi.match) : null; }
// Pour les tests (et la console) : un résumé de l'état, en lecture seule
export function etatTournois() {
  return copie({ reseau: S.reseau, erreurs: S.erreurs, prochainMoi: S.prochainMoi, pageOuverte: S.pageOuverte, onglet: S.onglet, alerte: S.alerte ? { type: S.alerte.type, cle: S.alerte.cle, vasY: !!S.alerte.vasY } : null,
    entree: S.entree, entreeIci: S.entreeIci, tentes: [...S.tentes.keys()], refus: S.refus, occupe: [...S.occupe], moi: S.moi, liste: S.liste, tableau: S.tableau, palmares: S.palmares,
    resultatEnAttente: lireS(CLE_RESULTAT, null), dernierResultat: S.dernierResultat && { ...S.dernierResultat } });
}

// ---------- Démarrage ----------
export function initTournois(o = {}) {
  if (ctx) return;
  ctx = { ...o };
  chargerCss();
  const params = new URLSearchParams(location.search);
  S.suite = params.get('tournoi') === 'suite';
  S.entree = lireS(CLE_ENTREE, null);
  // la page s'ouvre (et se ferme) avec les onglets du menu (menus.surPage, ajouté par le branchement)
  try { if (ctx.menus && ctx.menus.surPage && typeof ctx.menus.surPage.add === 'function') ctx.menus.surPage.add(nom => (nom === 'tournois' ? dessinerTournois() : fermerPage())); } catch (e) { /* rien */ }
  // retour d'un match : l'hôte a disparu pendant la manche → « interrompue » (le serveur décide : rejeu ou victoire)
  const enAttente = lireS(CLE_RESULTAT, null);
  if (S.suite && params.get('erreur') === 'hote' && !enAttente && S.entree) {
    const cle = `${S.entree.match}:${S.entree.manche}:${S.entree.essai}`, faits = lireS(CLE_FAITS, []);
    if (!(Array.isArray(faits) && faits.includes(cle))) ecrireS(CLE_RESULTAT, { match: S.entree.match, manche: S.entree.manche, essai: S.entree.essai, partie_id: null, issue: 'interrompue', fin: 'hote_perdu', mes_kills: 0, ses_kills: 0 });
  }
  const aEnvoyer = lireS(CLE_RESULTAT, null);
  if (aEnvoyer && aEnvoyer.match) setTimeout(() => envoyerResultat(aEnvoyer), 800); // la réponse s'était perdue
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !S.prochainMoi && !S.occupe.has('moi')) interrogerMoi(); // retour sur l'onglet : on relit
  });
  addEventListener('resize', () => { if (A) A.sig = ''; dessinerAlerte(); });
  setTimeout(interrogerMoi, S.suite ? 300 : 3000);
  // Accueil A (correctif du 29 déc. 2026) : le palmarès une fois au démarrage (pas seulement à l'ouverture de la page) :
  // le casier garde seulement les objets des tournois que le serveur a vraiment donnés (et rattrape ceux qui manquent)
  setTimeout(() => { if (!S.palmares) chargerPalmares(); }, S.suite ? 2500 : 6000);
  S.listeAccueilT = performance.now() - 17000; // Accueil A : 1re lecture de la liste ~3 s après le démarrage
  if (S.suite) setTimeout(() => ouvrirTournois(), 400);
  S.minuteurTic = setInterval(tic, 1000);
}
export function ouvrirTournois() {
  if (ctx && ctx.menus && typeof ctx.menus.montrerPage === 'function' && ctx.menus.surPage) ctx.menus.montrerPage('tournois');
  else dessinerTournois();
}
function chargerCss() {
  if (document.getElementById('cssTournois')) return;
  const v = new URL(import.meta.url).searchParams.get('v');
  const l = document.createElement('link');
  l.id = 'cssTournois'; l.rel = 'stylesheet';
  l.href = new URL('../tournois.css', import.meta.url).href + (v ? '?v=' + encodeURIComponent(v) : '');
  document.head.append(l);
}

// La page est ouverte (onglet « Tournois ») : liste + tableau + palmarès, relus toutes les 30 s (tableau : 8 s en direct)
export function dessinerTournois() {
  if (!ctx) return;
  construirePage();
  S.pageOuverte = true;
  majTout();
  chargerListe();
  chargerPalmares();
  if (!S.prochainMoi && !S.occupe.has('moi')) interrogerMoi();
  clearInterval(S.minuteurPage);
  let n = 0;
  S.minuteurPage = setInterval(() => {
    if (!pageVisible()) { fermerPage(); return; }
    n++;
    const direct = S.liste && S.liste.en_cours;
    if (n % 4 === 0) chargerListe();                                 // toutes les 32 s
    else if (direct && idTableau()) chargerTableau(idTableau());      // toutes les 8 s pendant un tournoi
  }, 8000);
}
function pageVisible() { const p = $('#pageTournois'); return !!(p && !p.classList.contains('cache') && !($('#menu') && $('#menu').classList.contains('cache'))); }
function fermerPage() {
  const avant = S.pageOuverte;
  S.pageOuverte = false; clearInterval(S.minuteurPage); S.minuteurPage = 0;
  if (avant && ctx) dessinerAlerte(); // le bandeau revient tout de suite sur les autres pages
}

// Chaque seconde : comptes à rebours, entrée automatique, rappels
function tic() {
  if (!ctx) return;
  if (S.pageOuverte && !pageVisible()) fermerPage();
  else if (!S.pageOuverte && D && D.page && pageVisible()) dessinerTournois(); // le menu revient sur la page Tournois (sans montrerPage)
  // Le jeu est-il encore dans la salle du match ? (dans le vrai jeu, quitter une partie recharge la page : ceci est une sécurité)
  // revenu au menu depuis 5 s après y être entré → non ; resté dans le menu 30 s sans jamais y entrer (connexion ratée) → non
  if (enPartie()) { S.menuDepuis = 0; if (S.entreeIci) S.vuPartie = true; }
  else if (!S.menuDepuis) S.menuDepuis = performance.now();
  else if (S.entreeIci && performance.now() - S.menuDepuis > (S.vuPartie ? 5000 : 30000)) S.entreeIci = false;
  // Accueil A : la carte du prochain tournoi ; la liste (GET public) est relue toutes les 90 s quand le menu est affiché
  // (toutes les 20 s tant qu'elle n'est jamais arrivée), jamais pendant une partie
  if (!S.pageOuverte && !document.hidden && !enPartie() && performance.now() - S.listeAccueilT > (S.liste ? 90000 : 20000)) { S.listeAccueilT = performance.now(); chargerListe(); }
  if (!enPartie()) majCarteAccueil();
  majComptes();
  // la fenêtre « Je suis là ! » s'ouvre à l'heure dite, même sans nouvelle réponse du serveur
  const avant = S.alerte && S.alerte.cle;
  const apres = (calculerAlerte() || {}).cle;
  if (avant !== apres) majTout();
  verifierEntree();
  placerAlerte();
}

function majComptes() {
  const t = maintenant();
  for (const n of document.querySelectorAll('#pageTournois [data-fin], #alerteTournoi [data-fin], #avertTournoi [data-fin], #tournoiAccueil [data-fin]')) {
    maj(n, (n.dataset.avant || '') + duree(+n.dataset.fin - t) + (n.dataset.apres || ''));
  }
  // compte à rebours de l'entrée automatique (en secondes, pas l'heure du serveur)
  if (S.alerte && S.alerte.type === 'match') {
    const m = S.alerte.match;
    const fin = enPartie() ? S.departPrevu || performance.now() + ENTREE_AUTO * 1000 : Math.max(S.autoDe.get(m.id) || 0, S.debutManche.get(cleManche(m)) || 0);
    for (const auto of document.querySelectorAll('#alerteTournoi .tn-auto, #pageTournois .tn-auto')) maj(auto, `${Math.max(0, Math.ceil((fin - performance.now()) / 1000))} s`);
  }
}

// ---------- Titre de l'onglet qui clignote (marche même si l'onglet est derrière) ----------
function clignoterTitre(texte) {
  if (texte === S.titreTexte) return; // déjà en train de clignoter avec ce texte
  S.titreTexte = texte;
  clearInterval(S.clignoteT); S.clignoteT = 0;
  if (S.titre !== null) document.title = S.titre;
  if (!texte) { S.titre = null; return; }
  S.titre = document.title;
  const base = S.titre;
  let i = 0;
  document.title = texte;
  S.clignoteT = setInterval(() => { document.title = ++i % 2 ? base : texte; }, 1000);
}

// ---------- Dessin ----------
function tournoiDeListe(id) {
  const l = S.liste;
  if (!l) return null;
  for (const t of [...(Array.isArray(l.prochains) ? l.prochains : []), l.en_cours, ...(Array.isArray(l.derniers) ? l.derniers : [])]) if (t && t.id === id) return t;
  return null;
}
function monInscription(t) {
  const d = S.moi;
  if (!d) return null;
  if (d.tournoi && d.moi && d.tournoi.id === t.id) return d.moi.etat && d.moi.etat !== 'retire' ? d.moi : null;
  // inscrit à un autre tournoi (le serveur ne détaille que le plus proche) : « inscrit », présence pas encore connue
  if (Array.isArray(d.mes_inscriptions) && d.mes_inscriptions.includes(t.id)) return { etat: 'inscrit', present: false, autre: true };
  return null;
}
function majTout() {
  majAlerte();
  majPage();
  majAvertissement();
  majPastilles();
  majCarteAccueil();
}
function majPastilles() {
  const d = S.moi, a = S.alerte;
  const live = !!(d && d.tournoi && d.tournoi.etat === 'en_cours' && d.moi && ['en_lice', 'inscrit'].includes(d.moi.etat) && d.moi.present);
  const p = $('#pastilleTournoi');
  if (p) { maj(p, a ? '!' : 'LIVE'); p.classList.toggle('cache', !a && !live); }
  if (D) { D.ong.moi.p.classList.toggle('cache', !(a && a.type === 'match')); D.ong.prochains.p.classList.toggle('cache', !(a && a.type === 'presence')); }
}

// Bandeau fixe : au-dessus de toutes les pages du menu (sous la barre du haut), ou en haut de l'écran pendant une partie
let A = null;
// sous la barre du haut du menu (les onglets restent cliquables) ; en haut de l'écran pendant une partie ; en bas sur la page
// Tournois d'un téléphone. Recalculé chaque seconde : la barre du haut peut changer de hauteur (polices, pastilles…)
function placerAlerte() {
  if (!A || A.boite.classList.contains('cache')) return;
  if (A.boite.classList.contains('tn-bas')) { if (A.boite.style.top) A.boite.style.top = ''; return; }
  const ent = !enPartie() && $('#menu .entete');
  const bas = ent ? ent.getBoundingClientRect().bottom : 0;
  const top = (bas > 0 && bas < innerHeight / 2 ? Math.round(bas + 6) : 8) + 'px';
  if (A.boite.style.top !== top) A.boite.style.top = top;
}
function dessinerAlerte() {
  const a = S.alerte;
  const partie = enPartie();
  // page Tournois ouverte avec la colonne « Moi » visible : le même bouton et les mêmes comptes à rebours y sont déjà,
  // pas de bandeau par-dessus la page
  const surPage = !partie && S.pageOuverte && !!D && D.colM.offsetParent !== null;
  if (!a || surPage) { if (A) { A.boite.classList.add('cache'); A.sig = ''; } document.body.classList.remove('tn-alerte-active', 'tn-alerte-bas'); return; }
  if (!A) {
    const boite = el('div', 'tn-alerte cache'); boite.id = 'alerteTournoi'; boite.setAttribute('role', 'alert');
    const ico = el('span', 'tn-alerte-ico', '⚔️');
    const txt = el('div', 'tn-alerte-texte');
    const titre = el('b'); const sous = el('small');
    txt.append(titre, sous);
    const bouton = el('button', 'gros jaune tn-alerte-bouton'); bouton.type = 'button';
    bouton.onclick = cliquerJyVais;
    const voir = el('button', 'petit tn-alerte-voir', 'Tableau'); voir.type = 'button';
    voir.onclick = () => { son('clic'); ouvrirTournois(); };
    boite.append(ico, txt, bouton, voir);
    document.body.append(boite);
    A = { boite, titre, sous, bouton, voir, sig: '' };
  }
  A.boite.classList.toggle('en-partie', partie);
  A.boite.classList.toggle('presence', a.type === 'presence');
  // page Tournois sur un téléphone (onglet Prochains ou Tableau) : en bas, pour ne pas cacher les onglets de la page
  const enBas = !partie && S.pageOuverte;
  A.boite.classList.toggle('tn-bas', enBas);
  A.boite.classList.remove('cache');
  document.body.classList.add('tn-alerte-active');
  document.body.classList.toggle('tn-alerte-bas', enBas); // la page Tournois laisse la place du bandeau en bas
  placerAlerte();
  const tente = !!(a.match && S.tentes.has(cleManche(a.match)));
  const sig = JSON.stringify([a.cle, a.type, partie, finVisible(), S.entreeIci, a.vasY, tente, a.match && [a.match.etat, a.match.manche && [a.match.manche.code, a.match.manche.etat, a.match.manche.salle_ouverte], a.match.limite_presence, a.match.score], S.occupe.has('presence:' + (a.tournoi && a.tournoi.id))]);
  if (sig === A.sig) return;
  A.sig = sig;
  A.voir.classList.toggle('cache', partie || S.pageOuverte);
  if (a.type === 'presence') {
    const t = a.tournoi, l = tournoiDeListe(t.id) || t;
    maj(A.titre, `Le tournoi de ${heure(l.debut || t.debut)} commence bientôt !`);
    A.sous.replaceChildren(el('span', null, 'Dis « Je suis là ! » sinon tu ne seras pas dans le tableau · fermeture dans '), compte(l.fermeture_le || (l.debut || t.debut) - 120));
    maj(A.bouton, S.occupe.has('presence:' + t.id) ? '…' : '✋ Je suis là !');
    A.bouton.disabled = S.occupe.has('presence:' + t.id);
    return;
  }
  const m = a.match, adv = (m.adversaire && texteSur(m.adversaire.pseudo, 16)) || 'ton adversaire';
  const nomT = texteSur(m.nom_tour, 30) || nomTour(m.tour, S.tableau && S.tableau.tournoi && S.tableau.tournoi.nb_tours);
  const depart = partie && (S.entreeIci || finVisible()); // départ automatique (écran de fin ou ancienne salle)
  maj(A.titre, partie && !depart ? 'Ton match de tournoi est prêt ! Quitte cette partie.' : 'Ton match de tournoi est prêt !');
  const morceaux = [el('span', null, `${nomT} contre ${adv}`)];
  if (m.manches_gagnantes > 1) morceaux.push(el('span', null, ` · Série en ${m.manches_gagnantes} manches gagnantes : ${nombre(m.score && m.score[0])} – ${nombre(m.score && m.score[1])}`));
  if (depart) morceaux.push(el('span', null, ' · Départ vers la salle dans '), el('b', 'tn-auto'));
  else if (!partie && peutEntrer(m) && tente) morceaux.push(el('span', null, ' · Le jeu n\'a pas pu entrer : clique pour réessayer'));
  else if (!partie && peutEntrer(m)) morceaux.push(el('span', null, ' · Entrée automatique dans '), el('b', 'tn-auto'));
  else if (!partie && m.etat === 'appel') morceaux.push(el('span', null, a.vasY ? ' · En attente de ton adversaire…' : ' · Le jeu t\'emmène dans la salle dès que vous êtes prêts'));
  else if (!partie && m.manche && m.manche.role !== 'hote' && !m.manche.salle_ouverte) morceaux.push(el('span', null, ' · Ton adversaire ouvre la salle…'));
  if (m.etat === 'appel' && m.limite_presence) morceaux.push(el('span', null, ' · Forfait dans '), compte(m.limite_presence));
  A.sous.replaceChildren(...morceaux);
  maj(A.bouton, partie && !depart ? '🏃 Quitter et y aller' : partie ? '⚔️ Y aller maintenant' : a.vasY && !peutEntrer(m) ? '⏳ Connexion…' : '⚔️ J\'y vais !');
  A.bouton.disabled = !partie && !!a.vasY && !peutEntrer(m);
  majComptes();
}

// ---------- Accueil A : la carte du prochain tournoi (#tournoiAccueil, en haut de la colonne de droite) ----------
// Le tournoi où je suis inscrit d'abord, sinon le prochain du calendrier. Un clic ouvre la page Tournois (data-aller,
// js/accueil.js). Cachée tant que la liste n'est pas arrivée, et quand les tournois sont arrêtés.
let CA = null;
function tournoiPourAccueil() {
  const l = S.liste;
  if (!l || l.actif === false) return null;
  const now = maintenant(), finis = ['fini', 'annule'];
  const t = S.moi && S.moi.tournoi;
  if (t && !finis.includes(t.etat) && monInscription(t)) return { ...t, ...(tournoiDeListe(t.id) || {}) };
  const prochains = (Array.isArray(l.prochains) ? l.prochains : []).filter(x => x && x.id && !finis.includes(x.etat) && nombre(x.debut) > 0)
    .sort((a, b) => nombre(a.debut) - nombre(b.debut));
  const avenir = prochains.find(x => nombre(x.debut) > now - 30);
  return avenir || (l.en_cours && !finis.includes(l.en_cours.etat) ? l.en_cours : prochains[0] || null);
}
function majCarteAccueil() {
  const c = $('#tournoiAccueil');
  if (!c || !ctx) return;
  const t = tournoiPourAccueil();
  if (!t) { c.classList.add('cache'); CA = null; return; }
  const now = maintenant(), ins = monInscription(t);
  const f = FORMATS[t.format] || { nom: texteSur(t.format, 20) || 'Tournoi', court: MODES[t.mode] || texteSur(t.mode, 20) };
  const enCours = ['en_cours', 'tirage'].includes(t.etat) || now >= nombre(t.debut);
  const presence = !!ins && !ins.present && ['annonce', 'inscriptions'].includes(t.etat) && now >= (t.presence_le || t.debut - 900) && now < (t.fermeture_le || t.debut - 120);
  const sig = JSON.stringify([t.id, t.etat, t.nb_inscrits, t.max_joueurs, ins && [ins.etat, !!ins.present], enCours, presence, jour(t.debut)]);
  c.classList.remove('cache');
  if (CA && CA.sig === sig && c.firstChild) return;
  CA = { sig };
  const icone = el('span', 'icone-tournoi'); icone.append(el('i', 'ic-masque'));
  const texte = el('span', 'texte-tournoi');
  const quand = jour(t.debut), auj = /^aujourd/i.test(quand); // « aujourd'hui » se voit déjà au décompte : la ligne reste courte
  const libelle = enCours ? `${ins ? 'Ton tournoi' : 'Tournoi'} · en direct` : `${ins ? 'Ton tournoi' : 'Prochain tournoi'}${auj ? '' : ' · ' + quand.toLowerCase()}`;
  // Accueil A (correctif du 29 déc.) : « Prochain tournoi · demain » était coupé par « … » (PC et téléphone) : « Tournoi · demain »
  // (le texte entier reste dans le title et l'aria-label)
  const petit = el('small', null, !enCours && !ins && !auj ? `Tournoi · ${quand.toLowerCase()}` : libelle);
  const titre = el('b', null, `${f.nom} · ${heure(t.debut)}`);
  const max = nombre(t.max_joueurs);
  const court = String(f.court || '').replace(/^Mêlée en /, '').replace(/^Mêlée /, '');
  let details = `${court ? court + ' · ' : ''}${nombre(t.nb_inscrits)}${max ? '/' + max : ''} inscrit${nombre(t.nb_inscrits) > 1 ? 's' : ''}`;
  if (ins) details = `${ins.present ? '✔ Présent' : '✔ Inscrit'} · ${details}`;
  texte.append(petit, titre, el('span', 'details-tournoi', details));
  const droite = el('span', 'compte-tournoi');
  if (enCours) { droite.classList.add('direct'); droite.append(el('small', null, ins && ins.present ? 'garde le jeu' : 'tableau'), el('b', null, 'LIVE')); }
  else if (presence) { droite.classList.add('appel'); droite.append(el('small', null, 'à faire'), el('b', null, '✋ Je suis là')); }
  else {
    const b = el('b', 'decompte-tournoi', duree(nombre(t.debut) - now));
    b.dataset.fin = String(nombre(t.debut));
    droite.append(el('small', null, 'dans'), b);
  }
  c.replaceChildren(icone, texte, droite);
  c.classList.toggle('inscrit', !!ins); c.classList.toggle('appel', presence); c.classList.toggle('direct', enCours);
  c.setAttribute('aria-label', `${libelle} : ${titre.textContent}, ${details}. Ouvrir la page Tournois`);
  c.title = `${libelle} : ${titre.textContent} · ${details} (clic : voir les tournois)`; // Accueil A (correctif du 29 déc.) : le texte entier
}

// Avertissement sous les boutons « Jouer » : présent à un tournoi, le match peut être appelé à tout moment
let AV = null;
function majAvertissement() {
  const d = S.moi, t = d && d.tournoi, moi = d && d.moi;
  const actif = !!(t && moi && moi.present && ['inscriptions', 'tirage', 'en_cours'].includes(t.etat) && ['inscrit', 'en_lice'].includes(moi.etat));
  if (!actif) { if (AV) AV.classList.add('cache'); return; }
  if (!AV) {
    const boutons = $('#pageJouer .boutons');
    if (!boutons || !boutons.parentNode) return;
    AV = el('button', 'tn-avert cache'); AV.id = 'avertTournoi'; AV.type = 'button';
    AV.onclick = () => { son('clic'); ouvrirTournois(); };
    boutons.parentNode.insertBefore(AV, boutons.nextSibling);
  }
  const l = tournoiDeListe(t.id) || t;
  maj(AV, `⚔️ Tu es dans le tournoi de ${heure(l.debut || t.debut)} : ton match peut être appelé à tout moment. Garde le jeu ouvert !`);
  AV.title = 'Voir le tournoi';
  AV.classList.remove('cache');
}

// ---------- La page « ⚔️ Tournois » ----------
let D = null;
function construirePage() {
  let page = $('#pageTournois');
  if (!page) { // (le branchement l'ajoute dans index.html ; sinon on la crée, cachée)
    page = el('section', 'page cache'); page.id = 'pageTournois'; page.setAttribute('aria-label', 'Tournois');
    ($('#menu') || document.body).append(page);
  }
  if (D && D.page === page && page.contains(D.cols)) return D;
  page.replaceChildren();
  page.classList.add('page-tournois');
  const onglets = el('div', 'tn-onglets'); onglets.setAttribute('role', 'tablist');
  const ong = {};
  for (const [id, texte] of [['prochains', '📅 Prochains'], ['tableau', '🏆 Tableau'], ['moi', '⚔️ Moi']]) {
    const b = el('button', 'tn-onglet', texte); b.type = 'button'; b.dataset.tn = id; b.setAttribute('role', 'tab');
    const p = el('span', 'tn-pastille cache', '!');
    b.append(p);
    b.onclick = () => { son('clic'); choisirOnglet(id); };
    ong[id] = { b, p };
    onglets.append(b);
  }
  const cols = el('div', 'tn-colonnes');
  const colP = el('div', 'tn-col tn-col-prochains boite'); colP.dataset.tn = 'prochains';
  const titreP = el('div', 'tn-titre'); titreP.append(el('h3', null, '📅 Prochains tournois'));
  const reseau = el('span', 'tn-reseau cache'); titreP.append(reseau);
  const cartes = el('div', 'tn-cartes');
  const refus = el('div', 'tn-refus cache'); refus.setAttribute('role', 'status');
  colP.append(titreP, cartes, refus);
  const colT = el('div', 'tn-col tn-col-tableau boite'); colT.dataset.tn = 'tableau';
  const titreT = el('div', 'tn-titre'); const hT = el('h3', null, '🏆 Tableau'); const sousT = el('span', 'tn-sous');
  titreT.append(hT, sousT);
  const arbre = el('div', 'tn-arbre'); arbre.tabIndex = 0; arbre.setAttribute('aria-label', 'Tableau du tournoi');
  colT.append(titreT, arbre);
  const colM = el('div', 'tn-col tn-col-moi'); colM.dataset.tn = 'moi';
  const sit = el('div', 'boite tn-situation'); sit.setAttribute('aria-live', 'polite');
  const palm = el('div', 'boite tn-palmares');
  colM.append(sit, palm);
  cols.append(colP, colT, colM);
  page.append(onglets, cols);
  D = { page, cols, ong, colP, colT, colM, cartes, refus, reseau, hT, sousT, arbre, sit, palm };
  S.signatures = {};
  choisirOnglet(S.onglet);
  return D;
}
function choisirOnglet(id) {
  S.onglet = ['prochains', 'tableau', 'moi'].includes(id) ? id : 'prochains';
  if (!D) return;
  for (const [k, o] of Object.entries(D.ong)) { o.b.classList.toggle('actif', k === S.onglet); o.b.setAttribute('aria-selected', String(k === S.onglet)); }
  for (const c of [D.colP, D.colT, D.colM]) c.classList.toggle('tn-visible', c.dataset.tn === S.onglet);
  if (ctx) dessinerAlerte(); // la colonne « Moi » vient d'apparaître (ou de partir) : bandeau caché ou montré
}
const sansHeure = o => (o && typeof o === 'object' ? { ...o, maintenant: 0, intervalle: 0 } : o);
function majPage() {
  if (!D || !ctx) return;
  // chaque morceau n'est redessiné que si ses données ont changé (les comptes à rebours bougent tout seuls avec tic())
  const actions = [...S.occupe].filter(c => !['moi', 'liste', 'tableau', 'palmares'].includes(c));
  const t = maintenant(), l = S.liste;
  // les boutons changent à heure fixe (ouverture, « Je suis là ! », fermeture, début) : on note seulement ces étapes
  const phases = l && Array.isArray(l.prochains) ? l.prochains.map(x => x && [x.id, t >= x.inscriptions_le, t >= x.presence_le, t >= x.fermeture_le, t >= x.debut]) : null;
  const sigs = {
    prochains: JSON.stringify([sansHeure(l), S.moi && [S.moi.tournoi, S.moi.moi, S.moi.mes_inscriptions], actions, S.refus, S.confirmDesinsc, S.reseau, phases]),
    tableau: JSON.stringify([sansHeure(S.tableau), S.moi && S.moi.match && [S.moi.match.id, S.moi.match.adversaire && S.moi.match.adversaire.pseudo], l && l.en_cours, l && l.derniers, l && l.prochains && l.prochains[0] && l.prochains[0].debut]),
    moi: JSON.stringify([sansHeure(S.moi), S.alerte && [S.alerte.cle, S.alerte.vasY, S.alerte.match && S.tentes.has(cleManche(S.alerte.match))], finVisible(), S.dernierResultat && [S.dernierResultat.texte, S.dernierResultat.manche, S.dernierResultat.conteste], !!S.contestation, actions, S.reseau, S.entreeIci, enPartie()]),
    palmares: JSON.stringify([S.palmares, S.reseau]),
  };
  if (sigs.prochains !== S.signatures.prochains) { S.signatures.prochains = sigs.prochains; dessinerProchains(); }
  if (sigs.tableau !== S.signatures.tableau) { S.signatures.tableau = sigs.tableau; dessinerTableau(); }
  if (sigs.moi !== S.signatures.moi) { S.signatures.moi = sigs.moi; dessinerSituation(); }
  if (sigs.palmares !== S.signatures.palmares) { S.signatures.palmares = sigs.palmares; dessinerPalmares(); }
  const coupe = S.reseau === 'coupe';
  D.reseau.classList.toggle('cache', !coupe);
  maj(D.reseau, coupe ? '📡 hors ligne' : '');
}

// Colonne « Prochains tournois » : 3 cartes au plus
function dessinerProchains() {
  const l = S.liste;
  D.cartes.replaceChildren();
  if (!l) {
    D.cartes.append(el('p', 'tn-vide', S.reseau === 'coupe' ? '📡 Pas de connexion au serveur des tournois. Nouvel essai dans quelques secondes…' : '⏳ Chargement des tournois…'));
  } else if (l.actif === false) {
    D.cartes.append(el('p', 'tn-vide', '⏸️ Les tournois sont arrêtés pour le moment. Reviens bientôt !'));
  } else {
    // le tournoi où je suis inscrit d'abord (il peut ne plus être dans les « prochains » s'il vient de commencer)
    const liste = (Array.isArray(l.prochains) ? l.prochains : []).filter(t => t && t.id && t.etat !== 'fini');
    const mien = S.moi && S.moi.tournoi && monInscription(S.moi.tournoi) ? S.moi.tournoi.id : null;
    liste.sort((a, b) => (b.id === mien) - (a.id === mien) || nombre(a.debut) - nombre(b.debut));
    const montres = liste.slice(0, 3);
    if (!montres.length) D.cartes.append(el('p', 'tn-vide', 'Aucun tournoi prévu pour le moment.'));
    for (const t of montres) D.cartes.append(carteTournoi(t));
  }
  const r = S.refus;
  D.refus.classList.toggle('cache', !r);
  if (r) {
    D.refus.replaceChildren(el('b', null, r.code === 0 ? '📡 Pas de réponse du serveur' : '🤔 Pourquoi je ne peux pas m\'inscrire ?'), el('span', null, r.texte));
    if (/r[èe]gles/i.test(r.texte) && ctx.exigerRegles) {
      const b = el('button', 'petit', '📜 Lire les règles'); b.type = 'button';
      b.onclick = () => { son('clic'); try { ctx.exigerRegles(() => { S.refus = null; majTout(); }); } catch (e) { /* rien */ } };
      D.refus.append(b);
    }
    const x = el('button', 'tn-fermer', '✖'); x.type = 'button'; x.title = 'Fermer'; x.setAttribute('aria-label', 'Fermer ce message');
    x.onclick = () => { S.refus = null; majTout(); };
    D.refus.append(x);
  }
}
function carteTournoi(t) {
  const now = maintenant(), ins = monInscription(t);
  const f = FORMATS[t.format] || { nom: texteSur(t.format, 20) || 'Tournoi', court: MODES[t.mode] || texteSur(t.mode, 20), texte: texteSur(t.texte, 80) };
  const c = el('article', 'tn-carte');
  c.dataset.tournoi = String(t.id);
  c.classList.add('etat-' + texteSur(t.etat, 20));
  if (ins) c.classList.add('inscrit');
  if (ins && ins.present) c.classList.add('present');
  const haut = el('div', 'tn-carte-haut');
  haut.append(el('b', 'tn-heure', `${jour(t.debut)} ${heure(t.debut)}`));
  const quand = el('span', 'tn-quand');
  if (t.etat === 'annule') quand.textContent = 'Annulé';
  else if (t.etat === 'en_cours' || t.etat === 'tirage' || now >= t.debut) quand.textContent = '🔴 En cours';
  else quand.append(compte(t.debut, 'dans '));
  haut.append(quand);
  c.append(haut);
  c.append(el('div', 'tn-nom', texteSur(t.nom, 60) || `Tournoi ${f.nom}`));
  const format = el('div', 'tn-format');
  const max = nombre(t.max_joueurs);
  format.append(el('span', 'tn-format-nom', `⚔️ ${f.nom} · ${f.court}`), el('span', 'tn-places', `👥 ${nombre(t.nb_inscrits)}${max ? ' / ' + max : ''}`));
  format.title = `${f.texte}${t.min_joueurs ? ` Il faut au moins ${nombre(t.min_joueurs)} joueurs présents, sinon le tournoi est annulé.` : ''}`;
  c.append(format);
  const rc = { ...RECOMPENSES_DEFAUT, ...(t.recompenses && typeof t.recompenses === 'object' ? t.recompenses : {}) };
  const recomp = el('div', 'tn-recomp', `💎 ${rc.jouer} pour jouer · +${rc.victoire} par match gagné · 🏆 +${rc.champion}${rc.bonus8 ? ` (+${rc.bonus8} à 8 joueurs)` : ''} · titres et trophées`);
  // barème et plafonds envoyés par le serveur (tournoi.recompenses) ; les valeurs par défaut ne servent que si un vieux serveur ne les donne pas
  recomp.title = `Récompenses (données par le serveur à la fin du tournoi) : ${rc.jouer} 💎 si tu joues au moins une manche, +${rc.victoire} 💎 par match gagné sur le terrain, +${rc.finaliste} 💎 pour le finaliste, +${rc.champion} 💎 pour le champion${rc.bonus8 ? ` (+${rc.bonus8} 💎 s'il y a 8 joueurs ou plus)` : ''}. Gemmes de victoire et bonus seulement s'il y a au moins ${nombre(rc.connexions_min) || 3} joueurs de connexions différentes, et si les parties de vos deux jeux sont bien arrivées. Plafonds : ${nombre(rc.jour_max) || 45} 💎 par jour, ${nombre(rc.semaine_max) || 120} par semaine.`;
  c.append(recomp);
  if (t.etat === 'annule') { c.append(el('p', 'tn-note', '😕 ' + (texteSur(t.raison, 120) || 'Tournoi annulé.'))); return c; }
  const actions = el('div', 'tn-actions');
  const note = el('p', 'tn-note');
  const occ = k => S.occupe.has(k + ':' + t.id);
  const bouton = (texte, classe, f2, cle) => { const b = el('button', 'gros ' + classe, occ(cle) ? '…' : texte); b.type = 'button'; b.disabled = occ(cle); b.onclick = () => { son('clic'); f2(); }; return b; };
  // même calcul que le serveur (inscriptions_ouvertes) avec son heure : les boutons changent pile à l'heure, sans attendre la liste
  const ouvert = ['annonce', 'inscriptions'].includes(t.etat) && now < (t.fermeture_le || t.debut - 120) && now >= (t.inscriptions_le || 0);
  const presence = now >= (t.presence_le || t.debut - 900);
  if (!ins) {
    if (now < (t.inscriptions_le || 0)) {
      const b = el('button', 'gros gris', `Inscriptions à ${heure(t.inscriptions_le || t.debut - 3600)}`); b.type = 'button'; b.disabled = true; actions.append(b);
      note.append(el('span', null, 'Ouverture dans '), compte(t.inscriptions_le || t.debut - 3600));
    } else if (!ouvert) {
      const b = el('button', 'gros gris', t.etat === 'en_cours' || t.etat === 'tirage' ? 'En cours' : 'Inscriptions fermées'); b.type = 'button'; b.disabled = true; actions.append(b);
      if (t.etat === 'en_cours') { const v = el('button', 'petit', '🏆 Voir le tableau'); v.type = 'button'; v.onclick = () => { son('clic'); chargerTableau(t.id); choisirOnglet('tableau'); }; actions.append(v); }
    } else if (max && nombre(t.nb_inscrits) >= max) {
      const b = el('button', 'gros gris', 'Complet'); b.type = 'button'; b.disabled = true; actions.append(b);
    } else {
      actions.append(bouton('✍️ S\'inscrire', 'vert', () => sInscrire(t), 'inscription'));
      note.textContent = presence ? 'Tu seras présent tout de suite.' : `« Je suis là ! » à partir de ${heure(t.presence_le || t.debut - 900)}.`;
    }
  } else {
    if (ins.present) {
      const b = el('button', 'gros bleu', '✔ Présent'); b.type = 'button'; b.disabled = true; actions.append(b);
      note.textContent = t.etat === 'en_cours' ? 'Le tournoi a commencé : garde le jeu ouvert !' : 'Garde le jeu ouvert : sans nouvelles de toi, c\'est forfait.';
    } else if (ouvert && presence) {
      const b = bouton('✋ Je suis là !', 'jaune tn-clignote', () => direPresent(t), 'presence');
      actions.append(b);
      note.append(el('span', null, 'Sinon tu ne seras pas dans le tableau. Fermeture dans '), compte(t.fermeture_le || t.debut - 120));
    } else if (ouvert) {
      const b = el('button', 'gros bleu', '✔ Inscrit'); b.type = 'button'; b.disabled = true; actions.append(b);
      note.append(el('span', null, `Reviens à ${heure(t.presence_le || t.debut - 900)} pour dire « Je suis là ! » (dans `), compte(t.presence_le || t.debut - 900, '', ')'));
    } else {
      const b = el('button', 'gros gris', ins.etat === 'absent' ? 'Absent' : 'Inscrit'); b.type = 'button'; b.disabled = true; actions.append(b);
    }
    if (ouvert) {
      const conf = S.confirmDesinsc === t.id;
      const b = el('button', 'petit tn-desinsc' + (conf ? ' rouge' : ''), occ('desinscription') ? '…' : conf ? 'Sûr ? Clique encore' : 'Se désinscrire');
      b.type = 'button'; b.disabled = occ('desinscription');
      b.onclick = () => {
        son('clic');
        if (S.confirmDesinsc !== t.id) { S.confirmDesinsc = t.id; majTout(); setTimeout(() => { if (S.confirmDesinsc === t.id) { S.confirmDesinsc = 0; majTout(); } }, 4000); return; }
        seDesinscrire(t);
      };
      actions.append(b);
    }
  }
  c.append(actions);
  if (note.textContent || note.childNodes.length) c.append(note);
  return c;
}
// Colonne « Tableau » : une colonne par tour, des boîtes de match ; défile dans sa boîte s'il est trop grand
function dessinerTableau() {
  const d = S.tableau;
  D.arbre.replaceChildren();
  if (!d || !d.tournoi || !Array.isArray(d.tableau)) {
    maj(D.hT, '🏆 Tableau'); maj(D.sousT, '');
    const vide = el('div', 'tn-explication');
    const l = S.liste, prochain = l && Array.isArray(l.prochains) ? l.prochains.find(t => t && t.etat !== 'annule' && t.etat !== 'fini') : null;
    vide.append(el('p', 'tn-vide', prochain ? `Pas de tournoi en cours. Le prochain : ${jour(prochain.debut).toLowerCase()} à ${heure(prochain.debut)}.` : 'Pas de tournoi en cours.'));
    const etapes = el('ol', 'tn-etapes');
    for (const [ico, txt] of [['✍️', 'Inscris-toi dans l\'heure qui précède le tournoi.'], ['✋', 'Dans le dernier quart d\'heure, clique « Je suis là ! ».'],
      ['⚔️', 'Quand ton match est prêt, le jeu t\'emmène tout seul dans la salle : 1 contre 1, le premier à 3 éliminations.'],
      ['🏆', 'Gagne pour passer au tour suivant. La finale se joue en 2 manches gagnantes.'], ['💎', 'Le serveur donne les gemmes, les titres et les trophées à la fin.']]) {
      const li = el('li'); li.append(el('span', 'tn-etape-ico', ico), el('span', null, txt)); etapes.append(li);
    }
    vide.append(etapes);
    D.arbre.append(vide);
    return;
  }
  const t = d.tournoi;
  maj(D.hT, `🏆 ${texteSur(t.nom, 50) || 'Tableau'}`);
  // le champion : le détail du serveur ne le donne pas tout seul → classement (etat « champion »), sinon la liste des derniers tournois
  const ch = t.champion || (Array.isArray(d.classement) && (d.classement.find(x => x && x.etat === 'champion') || {}).pseudo) || (tournoiDeListe(t.id) || {}).champion;
  const etat = t.etat === 'fini' ? (ch ? `Terminé · 👑 ${texteSur(ch, 16)}` : 'Terminé') : t.etat === 'annule' ? 'Annulé' : t.etat === 'en_cours' ? '🔴 En direct' : '';
  maj(D.sousT, [etat, t.presents ? `${nombre(t.presents)} joueurs` : ''].filter(Boolean).join(' · '));
  const nbTours = nombre(t.nb_tours) || Math.max(0, ...d.tableau.map(m => nombre(m.tour)));
  const monMatch = S.moi && S.moi.tournoi && S.moi.tournoi.id === t.id ? S.moi.match : null;
  // mon pseudo (le serveur ne le redonne pas) : l'autre côté de mon match, celui qui n'est pas mon adversaire
  let monPseudo = S.moi && S.moi.moi && typeof S.moi.moi.pseudo === 'string' ? S.moi.moi.pseudo : null;
  const ligneMoi = monMatch ? d.tableau.find(x => x && x.id === monMatch.id) : null;
  if (!monPseudo && ligneMoi && monMatch.adversaire) {
    const adv = monMatch.adversaire.pseudo;
    monPseudo = ligneMoi.a && ligneMoi.b ? (ligneMoi.a.pseudo === adv ? ligneMoi.b.pseudo : ligneMoi.a.pseudo) : null;
  }
  if (monPseudo) S.monPseudo = monPseudo;
  const grille = el('div', 'tn-grille');
  grille.style.setProperty('--tours', String(Math.max(1, nbTours)));
  for (let tour = 1; tour <= nbTours; tour++) {
    const col = el('div', 'tn-tour');
    col.append(el('div', 'tn-tour-nom', nomTour(tour, nbTours)));
    const matchs = el('div', 'tn-tour-matchs');
    for (const m of d.tableau.filter(x => nombre(x.tour) === tour).sort((a, b) => nombre(a.position) - nombre(b.position))) {
      const b = el('div', 'tn-match etat-' + texteSur(m.etat, 20));
      const estMoi = (monMatch && monMatch.id === m.id)
        || (!!monPseudo && ((m.a && m.a.pseudo === monPseudo) || (m.b && m.b.pseudo === monPseudo)));
      if (estMoi) b.classList.add('moi');
      if (m.manches_gagnantes > 1) b.classList.add('serie');
      for (const cote of ['a', 'b']) {
        const j = m[cote], ligne = el('div', 'tn-ligne');
        if (m.gagnant === cote) ligne.classList.add('gagne');
        else if (m.gagnant && j) ligne.classList.add('perd');
        if (j && j.tete) ligne.append(el('span', 'tn-tete', String(nombre(j.tete))));
        const nom = el('span', 'tn-pseudo', j ? texteSur(j.pseudo, 16) || 'Joueur' : m.etat === 'exempt' ? 'exempté' : '—');
        if (!j) ligne.classList.add('vide');
        if (j && monPseudo && j.pseudo === monPseudo) nom.classList.add('toi');
        ligne.append(nom);
        if (j && j.titre) ligne.append(el('small', 'tn-titre-joueur', texteSur(j.titre, 24)));
        const score = m[cote === 'a' ? 'score_a' : 'score_b'];
        if (j && ['fini', 'en_cours', 'decide'].includes(m.etat) || (j && nombre(score) > 0)) ligne.append(el('i', 'tn-score', String(nombre(score))));
        b.append(ligne);
      }
      const e = ETATS_MATCH[m.etat] || '';
      const commentaire = m.comment && m.comment !== 'terrain' ? texteComment(m.comment) : '';
      if (e || commentaire || m.manches_gagnantes > 1) {
        const pied = el('div', 'tn-match-etat', [e, commentaire && m.etat !== m.comment ? commentaire : '', m.manches_gagnantes > 1 ? `${m.manches_gagnantes} manches gagnantes` : ''].filter(Boolean).join(' · '));
        b.append(pied);
      }
      b.title = `${nomTour(tour, nbTours)} · ${(m.a && texteSur(m.a.pseudo, 16)) || '—'} contre ${(m.b && texteSur(m.b.pseudo, 16)) || '—'}${e ? ' · ' + e : ''}`;
      matchs.append(b);
    }
    col.append(matchs);
    grille.append(col);
  }
  D.arbre.append(grille);
  // le match en cours (le mien d'abord) est amené au centre de la boîte
  // (à la main, dans la boîte seulement : scrollIntoView ferait aussi bouger la page et le menu)
  const cible = D.arbre.querySelector('.tn-match.moi.etat-appel, .tn-match.moi.etat-en_cours, .tn-match.moi, .tn-match.etat-en_cours');
  if (cible) requestAnimationFrame(() => {
    const a = D.arbre.getBoundingClientRect(), c = cible.getBoundingClientRect();
    if (c.right > a.right || c.left < a.left) D.arbre.scrollLeft += c.left - a.left - (a.width - c.width) / 2;
    if (c.bottom > a.bottom || c.top < a.top) D.arbre.scrollTop += c.top - a.top - (a.height - c.height) / 2;
  });
}

// Colonne « Moi » : mon état, mon adversaire, la série, « J'y vais ! », le résultat final
function dessinerSituation() {
  const d = S.moi, s = D.sit;
  s.replaceChildren(el('h3', null, '⚔️ Moi'));
  const t = d && d.tournoi, moi = d && d.moi, m = d && d.match;
  if (!d || !t || !moi) {
    s.append(el('p', 'tn-statut', S.reseau === 'coupe' && !d ? '📡 Hors ligne' : 'Pas inscrit'));
    s.append(el('p', 'tn-conseil', S.reseau === 'coupe' && !d ? 'Le serveur des tournois ne répond pas. Rien n\'est perdu : la page réessaie toute seule.'
      : 'Choisis un tournoi dans « Prochains » et inscris-toi. Les tournois sont gratuits : tout se gagne en jouant.'));
    if (d && d.message) s.append(el('p', 'tn-message', texteSur(d.message, 200)));
    return;
  }
  const l = tournoiDeListe(t.id) || t;
  s.append(el('p', 'tn-tournoi', `${texteSur(t.nom, 60) || 'Tournoi'} · ${jour(l.debut || t.debut)} ${heure(l.debut || t.debut)}`));
  let statut = ETATS_MOI[moi.etat] || texteSur(moi.etat, 30);
  if (moi.etat === 'en_lice' && m) statut += ' · ' + (texteSur(m.nom_tour, 30) || nomTour(m.tour, S.tableau && S.tableau.tournoi && S.tableau.tournoi.nb_tours));
  if (moi.etat === 'elimine' && moi.tour) statut += ' · ' + nomTour(moi.tour, S.tableau && S.tableau.tournoi && S.tableau.tournoi.nb_tours).toLowerCase();
  if (moi.etat === 'champion') statut = '👑 Champion !';
  if (t.etat === 'annule') statut = '😕 Tournoi annulé';
  const st = el('p', 'tn-statut etat-' + texteSur(moi.etat, 20), statut);
  s.append(st);
  if (m && m.adversaire && !['fini', 'forfait', 'double_forfait', 'decide', 'exempt'].includes(m.etat)) {
    const adv = el('p', 'tn-adversaire');
    adv.append(el('span', null, 'Contre '), el('b', null, texteSur(m.adversaire.pseudo, 16) || 'Joueur'));
    if (m.adversaire.titre) adv.append(el('small', null, ' · ' + texteSur(m.adversaire.titre, 24)));
    s.append(adv);
  }
  if (m && m.adversaire && Array.isArray(m.score)) {
    const serie = el('div', 'tn-serie');
    serie.append(el('span', 'tn-serie-nom', m.manches_gagnantes > 1 ? `Série en ${m.manches_gagnantes} manches gagnantes` : 'Match en 1 manche'));
    const sc = el('div', 'tn-serie-score');
    sc.append(el('span', 'tn-serie-moi', 'Toi'), el('b', null, `${nombre(m.score[0])} – ${nombre(m.score[1])}`), el('span', 'tn-serie-adv', texteSur(m.adversaire.pseudo, 16)));
    serie.append(sc);
    if (m.manche && m.manche.numero && !['fini', 'forfait', 'double_forfait', 'decide'].includes(m.etat)) {
      const debut = S.debutManche.get(cleManche(m)) || 0;
      const ligne = el('span', 'tn-serie-manche', `Manche ${nombre(m.manche.numero)}${m.manche.essai > 1 ? ` (essai ${nombre(m.manche.essai)})` : ''}${m.manche.role === 'hote' ? ' · tu héberges' : ''}`);
      if (debut > performance.now() + 1000) ligne.append(el('span', null, ' · commence dans '), compte(maintenant() + (debut - performance.now()) / 1000));
      serie.append(ligne);
    }
    const dm = m.derniere_manche;
    if (dm && dm.gagnant) serie.append(el('span', 'tn-serie-manche', `Manche ${nombre(dm.numero)} : ${dm.gagnant === 'toi' ? '✅ gagnée' : '❌ perdue'}${dm.comment && dm.comment !== 'terrain' ? ` (${texteComment(dm.comment)})` : ''}`));
    // Tournois : un match fini SANS manche jouée (forfait, tirage au sort…) dit comment il s'est fini
    if (!(dm && dm.gagnant) && ETATS_FINIS.includes(m.etat) && m.comment && m.comment !== 'terrain')
      serie.append(el('span', 'tn-serie-manche', m.comment === 'forfait'
        ? (m.gagnant === 'toi' ? '✅ Ton adversaire n\'est pas venu : match gagné par forfait (sans gemme de victoire).' : '❌ Match perdu par forfait.')
        : `${m.gagnant === 'toi' ? '✅ Match gagné' : m.gagnant ? '❌ Match perdu' : '🤝 Match sans gagnant'} (${texteComment(m.comment)})`));
    s.append(serie);
  }
  const a = S.alerte;
  if (a && a.type === 'match') {
    const partie = enPartie();
    const b = el('button', 'gros jaune tn-jyvais', partie ? '🏃 Quitter et y aller' : a.vasY && !peutEntrer(a.match) ? '⏳ Connexion…' : '⚔️ J\'y vais !');
    b.type = 'button'; b.disabled = !partie && !!a.vasY && !peutEntrer(a.match);
    b.onclick = cliquerJyVais;
    s.append(b);
    const mm = a.match, tente = !!(mm && S.tentes.has(cleManche(mm)));
    const info = el('p', 'tn-conseil tn-entree');
    if (partie) info.append(el('span', null, S.entreeIci || finVisible() ? '🏃 Départ vers la salle dans ' : '🏃 Quitte ta partie pour aller à ton match.'));
    else if (peutEntrer(mm) && tente) info.append(el('span', null, '⚠️ Le jeu n\'a pas pu entrer : clique pour réessayer.'));
    else if (peutEntrer(mm)) info.append(el('span', null, '⚔️ Entrée automatique dans '));
    else if (mm.etat === 'appel') info.append(el('span', null, a.vasY ? '⏳ En attente de ton adversaire…' : '⏳ Le jeu t\'emmène dans la salle dès que vous êtes prêts.'));
    else if (mm.manche && mm.manche.role !== 'hote' && !mm.manche.salle_ouverte) info.append(el('span', null, '⏳ Ton adversaire ouvre la salle…'));
    if ((partie && (S.entreeIci || finVisible())) || (!partie && peutEntrer(mm) && !tente)) info.append(el('b', 'tn-auto'));
    if (info.childNodes.length) s.append(info);
    if (m && m.etat === 'appel' && m.limite_presence) { const p = el('p', 'tn-conseil'); p.append(el('span', null, '⏱️ Forfait si tu n\'es pas prêt dans '), compte(m.limite_presence)); s.append(p); }
  } else if (a && a.type === 'presence') {
    const b = el('button', 'gros jaune tn-clignote', S.occupe.has('presence:' + t.id) ? '…' : '✋ Je suis là !'); b.type = 'button';
    b.disabled = S.occupe.has('presence:' + t.id); b.onclick = cliquerJyVais;
    s.append(b);
  } else if (m && m.manche && m.manche.etat === 'en_jeu' && !dansCeMatch(m)) {
    s.append(el('p', 'tn-message', '🎮 Ta manche est en cours sans toi : le serveur décide (rejouer ou forfait) dans un instant.'));
  } else if (m && m.etat === 'exempt' && moi.etat === 'en_lice') {
    s.append(el('p', 'tn-message', '🎟️ Exemption : tu passes directement au tour suivant (sans gemmes pour ce tour).'));
  } else if (!d.message && moi.etat === 'en_lice' && t.etat === 'en_cours' && (!m || ['vide', 'attente', 'fini', 'forfait', 'decide'].includes(m.etat))) {
    s.append(el('p', 'tn-message', '⏳ Ton prochain adversaire n\'est pas encore connu : reste dans le menu, le jeu te préviendra.'));
  }
  // match prêt : le bouton et la ligne du dessus disent déjà tout (le message du serveur dirait la même chose)
  if (d.message && !(a && a.type === 'match')) s.append(el('p', 'tn-message', texteSur(d.message, 200)));
  // alerte en cours : la colonne « Moi » prend toute la hauteur (le palmarès revient après)
  D.colM.classList.toggle('tn-alerte-moi', !!a);
  const r = d.recompenses;
  if (r) {
    const x = texteRecompenses(r, moi);
    const bloc = el('div', 'tn-recompenses' + (x.champion ? ' champion' : ''));
    bloc.append(el('b', null, x.titre));
    if (x.gemmes) bloc.append(el('span', 'tn-gemmes', x.gemmes));
    for (const ligne of x.lignes) bloc.append(el('span', null, ligne));
    s.append(bloc);
  } else if (t.etat === 'fini' && moi.etat !== 'absent') {
    s.append(el('p', 'tn-conseil', '⏳ Le serveur prépare les récompenses…'));
  }
  // « Contester » : pendant 3 minutes après une manche (le tournoi ne s'arrête pas)
  const dr = S.dernierResultat;
  const drIci = dr && ((m && m.id === dr.match) || (S.tableau && S.tableau.tournoi && S.tableau.tournoi.id === t.id && Array.isArray(S.tableau.tableau) && S.tableau.tableau.some(x => x && x.id === dr.match)));
  if (drIci && performance.now() - dr.t < 180000) {
    const zone = el('div', 'tn-contester');
    zone.append(el('span', null, `Dernière manche : ${dr.texte}`));
    if (S.contestation) {
      const f = el('form', 'tn-contester-form');
      const champ = el('textarea'); champ.maxLength = 200; champ.rows = 2; champ.placeholder = 'Explique ce qui s\'est passé (200 caractères au plus)';
      champ.value = S.contestation.texte || '';
      champ.oninput = () => { S.contestation.texte = champ.value; };
      const ok = el('button', 'petit jaune', S.occupe.has('contester') ? '…' : 'Envoyer'); ok.type = 'submit'; ok.disabled = S.occupe.has('contester');
      const non = el('button', 'petit', 'Annuler'); non.type = 'button'; non.onclick = () => { S.contestation = null; majTout(); };
      f.onsubmit = e => { e.preventDefault(); contester(dr, champ.value); };
      f.append(champ, ok, non);
      zone.append(f);
      setTimeout(() => { try { champ.focus(); champ.setSelectionRange(champ.value.length, champ.value.length); } catch (e) { /* rien */ } }, 0);
    } else if (!dr.conteste) {
      const b = el('button', 'petit', '⚠️ Contester'); b.type = 'button'; b.onclick = () => { S.contestation = { texte: '' }; majTout(); };
      zone.append(b);
    } else zone.append(el('small', null, '✔ Contestation envoyée : le staff va vérifier. Le tournoi continue.'));
    s.append(zone);
  }
  if (!a && moi.present && ['inscriptions', 'tirage', 'en_cours'].includes(t.etat) && ['inscrit', 'en_lice'].includes(moi.etat)) s.append(el('p', 'tn-conseil', '📱 Garde le jeu ouvert pendant le tournoi : sans nouvelles de toi pendant 2 min, c\'est forfait.'));
}
async function contester(dr, texte) {
  texte = String(texte || '').trim().slice(0, 200);
  if (texte.length < 3) { toast('Écris quelques mots pour expliquer.', 2500); return; }
  const d = await uneFois('contester', async () => { try { return await appel('/tournois/contester', { match: dr.match, manche: dr.manche, texte }); } catch (e) { return e; } });
  if (d === undefined) return;
  if (d instanceof Error) { toast('⚠️ ' + d.message, 4000); return; }
  dr.conteste = true; S.contestation = null;
  toast('✔ Contestation envoyée au staff. Le tournoi continue.', 4000);
  majTout();
}
function texteRecompenses(r, moi) {
  const place = r.etat || r.place || (moi && moi.etat);
  const champion = place === 'champion';
  const titre = typeof r.texte === 'string' && r.texte ? r.texte.slice(0, 80)
    : champion ? '🏆 Champion !' : place === 'finaliste' || place === 'co_finaliste' ? '🥈 Finaliste !' : '⚔️ Tournoi terminé';
  const lignes = [];
  const g = Math.max(0, Math.trunc(nombre(r.gemmes)));
  if (nombre(r.xp) > 0) lignes.push(`👑 +${Math.trunc(nombre(r.xp))} XP de passe`);
  if (r.titre) lignes.push(`🏷️ Titre : ${texteSur(r.titre, 30)}`);
  if (r.trophee) { const tr = typeof r.trophee === 'object' ? r.trophee.nom : TROPHEES[r.trophee] || r.trophee; lignes.push(`🏆 ${texteSur(tr, 40)}`); }
  if (Array.isArray(r.objets) && r.objets.length) {
    const tous = r.objets.every(o => typeof o === 'string' && OBJETS[o] && connu(o));
    lignes.push(`🎁 ${r.objets.map(o => OBJETS[o] || 'objet exclusif').join(', ')} ${tous ? '(dans ton casier)' : '(rangé dans ton casier à la prochaine mise à jour du jeu)'}`);
  }
  if (r.pas_versees) lignes.push('⏳ Gemmes indisponibles pour le moment : elles seront versées plus tard, rien n\'est perdu.');
  if (r.connexions) lignes.push(`👥 Seulement ${Math.trunc(nombre(r.connexions))} connexion${nombre(r.connexions) > 1 ? 's' : ''} différente${nombre(r.connexions) > 1 ? 's' : ''} dans ce tournoi : pas de gemmes de victoire ni de bonus.`);
  if (nombre(r.gemmes_retenues) > 0) lignes.push(`⏸️ ${Math.trunc(nombre(r.gemmes_retenues))} 💎 retenues (${texteSur(r.raison || r.raison_retenue, 60) || (r.plafond ? 'plafond du jour ou de la semaine atteint' : r.en_attente ? 'le staff vérifie' : 'retenues')})`);
  if (r.en_attente) lignes.push('⏳ Bonus de finale en attente : le staff vérifie (même connexion).');
  if (!g && !lignes.length) lignes.push('Pas de gemmes cette fois (il faut jouer au moins une vraie manche).');
  return { titre, champion, gemmes: g ? `+${g} 💎` : '', lignes };
}
function dessinerPalmares() {
  const p = S.palmares, s = D.palm;
  s.replaceChildren(el('h3', null, '🏅 Palmarès'));
  if (!p) { s.append(el('p', 'tn-vide', S.reseau === 'coupe' ? '📡 Hors ligne' : '⏳ Chargement…')); return; }
  const moi = p.moi || {};
  const ligne = el('div', 'tn-palm-moi');
  ligne.append(el('span', null, moi.meilleur_titre ? `🏷️ ${texteSur(moi.meilleur_titre, 30)}` : '🏷️ Pas encore de titre'));
  ligne.append(el('span', null, `⭐ ${nombre(moi.points)} pts`));
  const trophees = Array.isArray(moi.trophees) ? moi.trophees : [];
  ligne.append(el('span', null, `🏆 ${trophees.length} trophée${trophees.length > 1 ? 's' : ''}`));
  if (nombre(moi.matchs_gagnes)) ligne.append(el('span', null, `⚔️ ${nombre(moi.matchs_gagnes)} match${nombre(moi.matchs_gagnes) > 1 ? 's' : ''} gagné${nombre(moi.matchs_gagnes) > 1 ? 's' : ''}`));
  s.append(ligne);
  const top = el('ol', 'tn-top');
  const cl = Array.isArray(p.classement) ? p.classement.slice(0, 10) : [];
  for (const c of cl) {
    const li = el('li', c.moi ? 'moi' : '');
    li.append(el('span', 'tn-top-nom', texteSur(c.pseudo, 16) || 'Joueur'));
    if (c.titre) li.append(el('small', null, texteSur(c.titre, 24)));
    li.append(el('b', null, `${nombre(c.points)} pts`));
    top.append(li);
  }
  if (!cl.length) s.append(el('p', 'tn-vide', 'Classement des Duels : personne pour l\'instant. Sois le premier !'));
  else { s.append(el('div', 'tn-sous-titre', 'Classement des Duels (saison 2)')); s.append(top); }
}
