// Nouvel An 2027 · La Nuit des Étincelles : le CŒUR de l'event (plan docs/PLAN-EVENT-NOUVEL-AN.md § 1 et § 2.1).
// Dates, phases, heure du SERVEUR (mesurée finement), interrupteur de l'admin, compte à rebours, petits feux du soir,
// réglages de test (seulement sur localhost).
//
// Ce module n'importe RIEN : jeu.js, boutique.js, menus.js, nouvel_an_accueil.js, nouvel_an_decor.js… peuvent tous
// l'importer sans boucle. Il ne décide de RIEN qui donne quelque chose (cadeaux, résolutions : c'est le serveur) et
// n'écrit rien dans le localStorage.
//
// L'heure : TOUJOURS celle du serveur, jamais celle du PC ou du téléphone.
// - GET /api/jeu (cadeaux.js) donne `maintenant` à la seconde près : c'est l'heure « grossière » du départ ;
// - GET /api/nouvel_an/heure donne l'heure du serveur avec les millièmes : 3 mesures espacées de 300 ms, on garde celle
//   dont l'aller-retour est le plus court et on ajoute la moitié de cet aller-retour ;
// - ensuite l'horloge avance avec performance.now() (elle ne saute pas si quelqu'un change l'heure du PC).
// Sans serveur joignable : heureServeur() vaut NaN et l'event reste éteint (on ne fait pas confiance à l'heure du PC).

// Dates en secondes Unix (Paris = UTC+1 en hiver), vérifiées avec Python le 26/12/2026 (calendar.timegm(...) - 3600)
export const NOUVEL_AN = Object.freeze({
  cle: 'nouvel_an', nom: 'Nouvel An 2027', sousTitre: 'La Nuit des Étincelles', annee: 2027,
  debut: 1798585200,      // mercredi 30/12/2026 00:00:00 (Paris)
  minuit: 1798758000,     // vendredi 01/01/2027 00:00:00 (Paris) : le grand feu
  fin: 1799017199,        // dimanche 03/01/2027 23:59:59 (Paris) : dernière seconde de l'event
  finCadeaux: 1799621999, // dimanche 10/01/2027 23:59:59 (Paris) : cadeaux et résolutions récupérables jusque-là
  dureeCompte: 10, dureeSpectacle: 100, avertissement: 300,
});
export const MODES_NOUVEL_AN = Object.freeze(['auto', 'on', 'off']);
export const PHASES_NOUVEL_AN = Object.freeze(['eteint', 'avant', 'compte', 'spectacle', 'apres', 'fini']);

const N = NOUVEL_AN;
const APRES_FIN = N.fin + 1; // (la dernière seconde 23:59:59 compte en entier)
const MODES = new Set(MODES_NOUVEL_AN);

// ---------- Réglages de test (SEULEMENT sur localhost) ----------
// ?nouvelan=1 / ?nouvelan=0 : forcé allumé / éteint (comme « on » / « off »), sans toucher au serveur
// ?nouvelan_minuit=30       : fait comme si minuit était dans 30 secondes (compté depuis le chargement de la page)
// ?nouvelan_heure=1798821000 : fait comme si l'heure du serveur était celle-là au chargement de la page
// ?nouvelan_qualite=basse    : force la qualité du feu (basse, moyenne, haute)
// Avec ?nouvelan_minuit ou ?nouvelan_heure, l'heure est entièrement « jouée » par la page (le serveur garde sa vraie heure,
// et ses refus restent les vrais) : utile pour essayer le compte à rebours sans attendre le 31 décembre.
const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
export function lireTestLocal(lieu = typeof location !== 'undefined' ? location : null) {
  const vide = { force: null, decalage: 0, qualite: null, heure: null, minuitDans: null, local: false };
  try {
    if (!lieu || !HOTES_LOCAUX.has(String(lieu.hostname || ''))) return vide;
    const p = new URLSearchParams(lieu.search || '');
    const v = p.get('nouvelan');
    const nombre = cle => { const x = p.get(cle); if (x === null || x.trim() === '') return null; const n = Number(x); return Number.isFinite(n) ? n : null; };
    const minuitDans = nombre('nouvelan_minuit');
    let heure = nombre('nouvelan_heure');
    if (heure !== null && heure < 1.5e9) heure = null; // (une heure qui n'a pas de sens est ignorée)
    const q = p.get('nouvelan_qualite');
    return {
      force: v === '1' ? true : v === '0' ? false : null,
      decalage: 0,
      qualite: ['basse', 'moyenne', 'haute'].includes(q) ? q : null,
      heure: minuitDans !== null ? N.minuit - minuitDans : heure, // heure « jouée » au chargement de la page
      minuitDans,
      local: true,
    };
  } catch (e) {
    return vide;
  }
}
const TEST = lireTestLocal();
if (TEST.force !== null) console.info(`Nouvel An 2027 forcé ${TEST.force ? 'ALLUMÉ' : 'ÉTEINT'} par l'adresse (?nouvelan=…, essai en local)`);
if (TEST.heure !== null) console.info(`Nouvel An 2027 : heure jouée par l'adresse (essai en local), ${TEST.minuitDans !== null ? `minuit dans ${TEST.minuitDans} s` : 'heure ' + TEST.heure}`);

// ---------- Réglages (une fois, par nouvel_an_accueil.js) ----------
let urlApi = null;
let fetchFn = typeof globalThis.fetch === 'function' ? (...a) => globalThis.fetch(...a) : null;
let horloge = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()); // ms qui ne sautent jamais
let modeServeur = 'auto';
let infosServeur = null; // dernière clé `nouvel_an` reçue du serveur (pour déboguer)

// `horloge` (ms) : seulement pour les pages de test (par défaut performance.now())
export function configurerNouvelAn({ urlApi: u = urlApi, fetch: f, horloge: h } = {}) {
  urlApi = typeof u === 'string' && u ? u.replace(/\/+$/, '') : null;
  if (typeof f === 'function') fetchFn = f;
  if (typeof h === 'function') { horloge = h; if (TEST.heure !== null) base = { serveur: TEST.heure, perf: h() }; }
  demarrerMinuterie();
}

// ---------- L'horloge du serveur ----------
// base = { serveur: secondes du serveur, perf: horloge() au même moment } ; null tant que rien n'est connu
let base = TEST.heure !== null ? { serveur: TEST.heure, perf: horloge() } : null;
let precision = null;           // ± secondes (moitié de l'aller-retour) de la dernière mesure fine ; null = pas encore
let derniereMesure = -Infinity; // horloge() de la dernière mesure fine réussie
let dernierEssai = -Infinity;   // horloge() du dernier essai (réussi ou pas)
let mesureEnCours = null;
let lissage = null;             // { ecart (s), depuis (ms) } : recalage en douceur pendant le spectacle (voir recaler)
let routeAbsente = false;       // GET /nouvel_an/heure a répondu 404 (serveur pas encore branché) : on ne la redemande plus
const reponsesVues = new WeakSet();

const brut = () => (base ? base.serveur + (horloge() - base.perf) / 1000 : NaN);
function ecartLissage(p = horloge()) {
  if (!lissage) return 0;
  const e = lissage.ecart * Math.pow(0.9, Math.max(0, p - lissage.depuis) / 1000); // 10 % de l'écart rattrapé par seconde
  if (Math.abs(e) < 0.005) { lissage = null; return 0; }
  return e;
}
export function heureServeur() {
  if (!base) return NaN;
  const p = horloge();
  return base.serveur + (p - base.perf) / 1000 + ecartLissage(p);
}
export const precisionHeure = () => precision;

// Nouvelle heure du serveur. Pendant le compte à rebours et le grand feu, l'horloge ne recule JAMAIS d'un coup de plus
// de 0,25 s (le plan permet 2 s) : elle se recale en douceur (10 % de l'écart par seconde), pour que le feu ne saute pas.
function recaler(serveur, perf) {
  if (TEST.heure !== null) return; // (heure jouée par l'adresse : le serveur ne la change pas)
  if (!Number.isFinite(serveur) || serveur < 1.5e9) return;
  const avant = heureServeur();
  base = { serveur, perf };
  lissage = null;
  if (Number.isFinite(avant)) {
    const ecart = avant - brut(); // > 0 : la nouvelle heure est EN ARRIÈRE de celle qu'on affichait
    const ph = phaseNouvelAn(avant);
    if (ecart > 0.25 && ecart < 8 && (ph === 'compte' || ph === 'spectacle')) lissage = { ecart, depuis: horloge() };
  }
}

// La réponse de GET /api/jeu (l'objet entier) : e.maintenant (secondes, entier) et e.nouvel_an ({ mode, actif, phase, … }).
// L'heure d'un objet n'est lue qu'une fois (une réponse déjà vue est ANCIENNE : son heure décalerait l'horloge).
export function reglerNouvelAnServeur(e) {
  if (!e || typeof e !== 'object') return;
  if (!reponsesVues.has(e)) {
    reponsesVues.add(e);
    if (Number.isFinite(e.maintenant) && e.maintenant > 1.5e9) {
      // heure à la seconde près (+ 0,5 : le serveur arrondit vers le bas). Prise seulement s'il n'y a pas de mesure fine,
      // ou si la mesure fine est fausse de plus de 3 s (PC mis en veille : performance.now() peut s'arrêter pendant la veille)
      const grossiere = e.maintenant + 0.5, t = heureServeur();
      if (precision === null || !Number.isFinite(t) || Math.abs(grossiere - t) > 3) {
        if (precision !== null) precision = null; // (on redemandera une mesure fine)
        recaler(grossiere, horloge());
      }
    }
  }
  // l'interrupteur : une clé absente (ancien serveur) = « auto », comme pour Noël
  const n = e.nouvel_an;
  infosServeur = n && typeof n === 'object' ? n : null;
  modeServeur = infosServeur && MODES.has(n.mode) ? n.mode : 'auto';
  verifierChangement();
}
// Pour nouvel_an_accueil.js : l'interrupteur lu dans une autre réponse (POST /api/nouvel_an/etat)
export function reglerModeNouvelAn(mode) {
  if (MODES.has(mode) && mode !== modeServeur) { modeServeur = mode; verifierChangement(); }
}

const attendre = ms => new Promise(r => setTimeout(r, ms));
// Mesure fine (3 essais, voir le haut du fichier). Renvoie une promesse { ok, precision } ; jamais d'exception.
export function synchroniserHeure({ force = false } = {}) {
  if (mesureEnCours) return mesureEnCours;
  if (!urlApi || !fetchFn) return Promise.resolve({ ok: false, precision });
  if (!force && horloge() - derniereMesure < 60000 && precision !== null) return Promise.resolve({ ok: true, precision });
  dernierEssai = horloge();
  mesureEnCours = (async () => {
    let meilleur = null;
    for (let i = 0; i < 3; i++) {
      if (i) await attendre(300);
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const minuteur = ctrl ? setTimeout(() => ctrl.abort(), 4000) : 0;
      try {
        const p0 = horloge();
        const r = await fetchFn(urlApi + '/nouvel_an/heure', { cache: 'no-store', ...(ctrl ? { signal: ctrl.signal } : {}) });
        const d = r && r.ok ? await r.json() : null;
        const p1 = horloge();
        const t = d && Number(d.t);
        if (Number.isFinite(t) && t > 1.5e9 && p1 >= p0) {
          const aller = (p1 - p0) / 1000;
          if (!meilleur || aller < meilleur.aller) meilleur = { t: t + aller / 2, perf: p1, aller };
        } else if (r && r.status === 404) { routeAbsente = true; break; } // (ancien serveur sans la route : inutile d'insister)
      } catch (e) { /* pas de réseau, serveur muet : on essaie encore */ }
      finally { clearTimeout(minuteur); }
    }
    if (!meilleur) return { ok: false, precision };
    recaler(meilleur.t, meilleur.perf);
    precision = meilleur.aller / 2;
    derniereMesure = horloge();
    verifierChangement();
    return { ok: true, precision };
  })().finally(() => { mesureEnCours = null; });
  return mesureEnCours;
}

// ---------- Interrupteur et phases ----------
export const modeNouvelAn = () => (TEST.force === true ? 'on' : TEST.force === false ? 'off' : modeServeur);

export function nouvelAnActif(t = heureServeur()) {
  const m = modeNouvelAn();
  if (m === 'on') return true;
  if (m === 'off') return false;
  return Number.isFinite(t) && t >= N.debut && t < APRES_FIN;
}

export function phaseNouvelAn(t = heureServeur()) {
  const m = modeNouvelAn();
  if (m === 'off') return 'eteint';
  if (!Number.isFinite(t)) return m === 'on' ? 'avant' : 'eteint';
  if (m === 'auto') {
    if (t < N.debut) return 'eteint';
    if (t >= APRES_FIN) return 'fini';
  }
  if (t < N.minuit - N.dureeCompte) return 'avant';
  if (t < N.minuit) return 'compte';
  if (t < N.minuit + N.dureeSpectacle) return 'spectacle';
  return 'apres';
}

export const secondesAvantMinuit = (t = heureServeur()) => N.minuit - t;

// Compte à rebours jusqu'à minuit, arrondi VERS LE HAUT (on n'affiche jamais « 0 » avant minuit pile) ;
// null à minuit et après (ou si l'heure n'est pas connue)
export function compteARebours(t = heureServeur()) {
  const total = Math.ceil(N.minuit - t);
  if (!(total > 0)) return null;
  return { total, jours: Math.floor(total / 86400), heures: Math.floor((total % 86400) / 3600), minutes: Math.floor((total % 3600) / 60), secondes: total % 60 };
}
const d2 = n => String(n).padStart(2, '0');
// « 1 j 04 h 12 min » (plus d'une heure), « 00:12:09 » (la dernière heure), « 7 » (les 10 dernières secondes), '' après
export function texteCompte(t = heureServeur()) {
  const c = compteARebours(t);
  if (!c) return '';
  if (c.total <= N.dureeCompte) return String(c.total);
  if (c.total > 3600) return c.jours ? `${c.jours} j ${d2(c.heures)} h ${d2(c.minutes)} min` : `${c.heures} h ${d2(c.minutes)} min`;
  return `${d2(c.heures)}:${d2(c.minutes)}:${d2(c.secondes)}`;
}
// « 2 j 3 h », « 3 h 12 min », « 5 min », « 12 s » (pour « Fin dans … »)
export function texteDuree(sec) {
  const n = Math.max(0, Math.ceil(Number(sec) || 0));
  const j = Math.floor(n / 86400), h = Math.floor((n % 86400) / 3600), m = Math.floor((n % 3600) / 60), s = n % 60;
  if (j) return h ? `${j} j ${h} h` : `${j} j`;
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  if (m) return `${m} min`;
  return `${s} s`;
}

// Heure de Paris (règle de l'Union européenne : heure d'été du dernier dimanche de mars 01:00 UTC au dernier dimanche
// d'octobre 01:00 UTC). Calcul de calendrier seulement : l'heure donnée est celle du SERVEUR.
const dernierDimanche = (annee, mois) => { const d = new Date(Date.UTC(annee, mois + 1, 0)); return Date.UTC(annee, mois, d.getUTCDate() - d.getUTCDay(), 1) / 1000; };
export function heureParis(t = heureServeur()) {
  if (!Number.isFinite(t)) return null;
  const a = new Date(t * 1000).getUTCFullYear();
  const ete = t >= dernierDimanche(a, 2) && t < dernierDimanche(a, 9);
  const d = new Date((Math.floor(t) + (ete ? 7200 : 3600)) * 1000);
  return { annee: d.getUTCFullYear(), mois: d.getUTCMonth() + 1, jour: d.getUTCDate(), heure: d.getUTCHours(), minute: d.getUTCMinutes(), seconde: d.getUTCSeconds(), ete };
}

// ---------- Petits feux du soir (seulement en phase « apres ») ----------
// Fenêtres (heure de Paris) : le 01/01 de 00:02 à 01:00, puis les 01/01, 02/01 et 03/01 de 17:30 à 23:30.
const FENETRES_FEUX = Object.freeze([
  [N.minuit + 120, N.minuit + 3600],
  ...[0, 1, 2].map(j => [N.minuit + j * 86400 + 63000, N.minuit + j * 86400 + 84600]),
]);
export const fenetresPetitsFeux = () => FENETRES_FEUX.map(f => [...f]);
export function soireeDeFeux(t = heureServeur()) {
  if (!Number.isFinite(t)) return false;
  for (const [a, b] of FENETRES_FEUX) if (t >= a && t < b) return true;
  return false;
}

// Entier 32 bits (sans signe) qui ne dépend QUE de a, b, c (des entiers) : le même dans tous les navigateurs.
// Jamais Math.random : sert aux petits feux (même bouquet au même moment pour tout le monde) et au décor de l'île.
export function hacherNouvelAn(a, b = 0, c = 0) {
  let h = Math.imul((a | 0) ^ 0x2c1b3c6d, 0x85ebca6b) ^ Math.imul(((b | 0) + 0x7f4a7c15) | 0, 0xc2b2ae35) ^ Math.imul(((c | 0) + 0x165667b1) | 0, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

// Bouquets prévus entre t0 (exclu) et t1 (compris), heure du serveur : [{ t, graine, fusees }], triés.
// Tranches de 90 s comptées depuis minuit ; tranche s : h = hacherNouvelAn(s, 2027) ; pas de bouquet si h % 3 === 0 ;
// sinon départ à minuit + 90 s + (h >>> 8) % 60, avec 3 + (h >>> 16) % 4 fusées, gardé seulement pendant une soirée de feux.
// En moyenne un bouquet toutes les 2 min 15 s. Aucun message réseau : tout le monde calcule la même chose.
export function petitsFeuxEntre(t0, t1) {
  const r = [];
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) return r;
  const a = Math.max(t0, N.minuit, t1 - 7 * 86400); // (jamais plus d'une semaine d'un coup)
  const s0 = Math.max(0, Math.floor((a - N.minuit - 60) / 90)), s1 = Math.floor((t1 - N.minuit) / 90);
  for (let s = s0; s <= s1; s++) {
    const h = hacherNouvelAn(s, 2027);
    if (h % 3 === 0) continue;
    const t = N.minuit + 90 * s + ((h >>> 8) % 60);
    if (t <= t0 || t > t1 || !soireeDeFeux(t)) continue;
    r.push({ t, graine: h, fusees: 3 + ((h >>> 16) % 4) });
  }
  return r;
}

// ---------- Prévenir quand l'event s'allume, s'éteint ou change de phase ----------
// f({ actif, phase, mode }) ; vérifié chaque seconde (UNE seule minuterie pour tous) ; renvoie une fonction pour arrêter.
const ecouteurs = new Set();
let dernier = null; // 'actif|phase|mode'
let minuterie = null;
let mesure2355 = null; // moment (s) choisi au hasard entre 23:55:00 et 23:56:00 pour la mesure fine d'avant minuit
let mesure2355Faite = false;
function verifierChangement() {
  const t = heureServeur(), etat = { actif: nouvelAnActif(t), phase: phaseNouvelAn(t), mode: modeNouvelAn() };
  const cle = `${etat.actif}|${etat.phase}|${etat.mode}`;
  if (cle === dernier) return;
  dernier = cle;
  for (const f of [...ecouteurs]) {
    try { f(etat); } catch (e) { console.warn('Nouvel An 2027 : un écouteur a planté', e); }
  }
}
export function surNouvelAn(f) {
  if (typeof f !== 'function') return () => {};
  ecouteurs.add(f);
  demarrerMinuterie();
  return () => ecouteurs.delete(f);
}
const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
// Chaque seconde : changement de phase, et mesures fines de l'heure quand il le faut (seulement autour de l'event)
function tic() {
  verifierChangement();
  if (!urlApi || !visible() || mesureEnCours) return;
  const t = heureServeur(), ph = phaseNouvelAn(t), p = horloge();
  // heure encore inconnue (GET /api/jeu pas encore arrivé) : une mesure fine tout de suite, puis toutes les 2 min au plus
  if (!base) { if (!routeAbsente && p - dernierEssai > 120000) synchroniserHeure({ force: true }); return; }
  if (ph === 'eteint' || ph === 'fini') return;
  // serveur sans la route (404 : ancien serveur) : UN seul nouvel essai toutes les 10 min (il a peut-être été mis à jour)
  if (routeAbsente) { if (p - dernierEssai > 600000) { routeAbsente = false; synchroniserHeure({ force: true }); } return; }
  // la mesure fine d'avant minuit, à un moment tiré au hasard entre 23:55 et 23:56 (pas tous les joueurs à la même seconde)
  if (mesure2355 === null) mesure2355 = N.minuit - N.avertissement + Math.random() * 60;
  if (!mesure2355Faite && t >= mesure2355 && t < N.minuit - 30) { mesure2355Faite = true; synchroniserHeure({ force: true }); return; }
  // première mesure fine, puis toutes les 10 min ; toujours 30 s au moins entre deux essais (réussis ou ratés : un serveur
  // en panne, une erreur 5xx ou 429 ne doivent pas faire redemander l'heure chaque seconde)
  if (p - dernierEssai > 30000 && (precision === null || p - derniereMesure > 600000)) synchroniserHeure({ force: true });
}
function demarrerMinuterie() {
  if (minuterie || typeof setInterval !== 'function') return;
  minuterie = setInterval(tic, 1000);
  if (typeof document !== 'undefined') {
    // l'onglet revient : nouvelle mesure si la dernière a plus d'une minute
    document.addEventListener('visibilitychange', () => {
      if (!visible()) return;
      verifierChangement();
      const ph = phaseNouvelAn();
      const p = horloge();
      if (urlApi && !routeAbsente && ph !== 'eteint' && ph !== 'fini' && p - derniereMesure > 60000 && p - dernierEssai > 30000) synchroniserHeure({ force: true });
    });
  }
}

// Pour déboguer (console, page de test) : tout l'état
export function infosNouvelAn() {
  const t = heureServeur();
  return {
    mode: modeNouvelAn(), modeServeur, test: { ...TEST }, urlApi, heure: t, precision, lissage: ecartLissage(),
    actif: nouvelAnActif(t), phase: phaseNouvelAn(t), compte: texteCompte(t), soiree: soireeDeFeux(t),
    paris: heureParis(t), mesureFine: derniereMesure > -Infinity ? Math.round((horloge() - derniereMesure) / 1000) + ' s' : 'jamais',
    serveur: infosServeur, ecouteurs: ecouteurs.size,
  };
}

// Pages de test SEULEMENT (.claude/tests/test_nouvel_an.html) : oublie l'heure et l'interrupteur appris du serveur
export function reinitialiserNouvelAn() {
  base = TEST.heure !== null ? { serveur: TEST.heure, perf: horloge() } : null;
  precision = null; derniereMesure = -Infinity; dernierEssai = -Infinity; lissage = null; routeAbsente = false;
  modeServeur = 'auto'; infosServeur = null; mesure2355 = null; mesure2355Faite = false; dernier = null;
}
