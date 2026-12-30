// Passe Royal (voie Gratuite + voie Premium) et gemmes 💎 : la page « 👑 Passe » du menu, le bouton « 💎 Gemmes du jour »,
// le solde 💎 de l'en-tête et la ligne « 👑 +X XP de passe » de l'écran de fin.
// Le SERVEUR décide de tout (serveur/passe_royal.py, docs/PLAN-PASSE-ROYAL.md § 4) : solde, tirage du jour, XP, paliers,
// achat du Premium, récompenses. Ce fichier affiche ses réponses et n'accorde JAMAIS rien tout seul (rien ne vient du
// localStorage, sauf l'identité anonyme du joueur, lue et jamais créée ni effacée ici).
// Les gemmes se gagnent seulement en jouant : jamais d'argent réel, aucune page de paiement.
//
// Branchement (FAIT le 28 déc. 2026 dans l'accueil A ; voir docs/PLAN-PASSE-ROYAL.md § 8) :
//   jeu.js : import { initPasse, apresPartie as apresPartiePasse } from './passe.js';
//            juste après initCadeaux(...) :
//              initPasse({ profil, menus, son: n => { initSons(); son(n); }, toast, surEclats: () => chargerSoldeEclats() });
//            dans donnerRecompense : signalerPartie({...}).then(() => apresPartiePasse(etat.partieId));
//   index.html : onglet « 👑 Passe » (#pastillePasse), #gemmesEntete dans .droite-entete, page vide #pagePasse,
//                ligne "./js/passe.js" dans la carte des imports. passe.css est chargée ICI (même ?v= que ce fichier).
//   menus.js : 'passe' dans la liste de montrerPage (la page est dessinée dès qu'elle devient visible).
//   Accueil A : le pli « Passe Royal » #passeAccueil (colonne de gauche) est rempli ici (majAccueil) : palier, barre d'XP,
//   prochaine récompense, bouton « Gemmes du jour » et « Voir le passe › » ; caché tant que le serveur n'a rien dit.
import { URL_API } from './retours.js';
import { objet, sauverProfil, CATEGORIES, retirerExclusifsNonConfirmes } from './boutique.js';
import { appliquerCadeau, synchroniserProfil } from './cadeaux.js';
import { vignette as vignetteJeu } from './icones.js';

const $ = s => document.querySelector(s);
const CLE_JOUEUR = 'natx-royale-joueur';   // la même clé que retours.js (lue seulement)
const DELAI_MAX = 12000;                    // au-delà, on arrête d'attendre le serveur (serveur muet)
const RELIRE_MS = 180000;                   // page ouverte et visible : relue toutes les 3 minutes
const RARETE_PASSE = { nom: 'Passe Royal', couleur: '#ff6f3c' };
const mouvementReduit = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const petitEcran = () => typeof matchMedia === 'function' && matchMedia('(max-width: 820px), (max-height: 520px)').matches;
const urlJeu = f => new URL('../' + f, import.meta.url).href;

// ---------- Les 14 cosmétiques exclusifs (noms du plan § 2.3 ; boutique.js les connaîtra après le branchement) ----------
const INFOS = {
  'chapeau:couronne_de_maree': ['Couronne de Marée', 'Des vagues figées et une perle d\'aurore.'],
  'chapeau:bonnet_de_nuit_etoile': ['Bonnet de Nuit Étoilé', 'Encore cinq minutes…'],
  'dos:bip_ensommeille': ['Bip Ensommeillé', 'Bip fait la sieste sur ton dos.'],
  'emote:grand_etirement': ['Grand Étirement', 'Un bâillement, un étirement, et le soleil se lève.'],
  'pioche:trident_de_corail': ['Trident de Corail', 'Trois branches de corail sur du bois flotté.'],
  'dos:lanterne_a_esprit': ['Lanterne à Esprit', 'Un petit esprit se réveille dans la lanterne.'],
  'dos:coquille_eveillee': ['Coquille Éveillée', 'Elle ouvre un œil…'],
  'trainee:ecume_d_aurore': ['Écume d\'Aurore', 'Bulles et étoiles couleur lever de soleil.'],
  'pioche:reveil_matin': ['Réveil-Matin', 'Il sonne à chaque coup.'],
  'chapeau:masque_esprit_ancien': ['Masque de l\'Esprit Ancien', 'Des runes qui brillent dans la pierre.'],
  'deltaplane:raie_des_profondeurs': ['Raie des Profondeurs', 'Une raie manta qui plane au-dessus de l\'île.'],
  'trainee:bulles_de_lagon': ['Bulles de Lagon', 'Des bulles qui remontent vers le ciel.'],
  'emote:reveil_de_l_ile': ['Réveil de l\'Île', 'Fais sortir une île de la mer.'],
  'tenue:gardien_du_grand_reveil': ['Gardien du Grand Réveil', 'La tenue finale du Passe Royal.'],
};
export const OBJETS_PASSE = Object.keys(INFOS);
const ENSEMBLE = new Set(['chapeau:couronne_de_maree', 'pioche:trident_de_corail', 'dos:coquille_eveillee', 'trainee:ecume_d_aurore',
  'deltaplane:raie_des_profondeurs', 'tenue:gardien_du_grand_reveil']);
const NOM_VOIE = { gratuit: 'Gratuit', premium: 'Premium' };

// ---------- État (toujours la dernière réponse du serveur) ----------
let ctx = null;
let etat = null;            // dernière réponse de POST /api/passe (null = pas encore de réponse)
let decalage = 0;           // heure du serveur − heure du joueur (secondes) : comptes à rebours seulement
let solde = null;           // dernier solde de gemmes donné par le serveur
let erreurLecture = null;   // message de la dernière lecture ratée (null si la dernière a marché)
let lecture = null;         // la lecture en cours (une seule à la fois)
let dom = null;
let choix = null;           // carte choisie : { palier, voie }
let pageOuverte = false;
let dernierRelu = 0;
let centrer = true;         // au premier dessin : la piste se place sur le palier actuel
const ecouteursGemmes = new Set();
const nouvellesVues = new Map(); // partie_id → { xp, bonus, raison } (vu dans les réponses du serveur)
const nomsServeur = {};          // noms des objets du passe envoyés par le serveur (« noms_objets »)
const occupe = { jour: false, achat: false, recup: false };

const heureServeur = () => Date.now() / 1000 + decalage;
const entier = v => (Number.isFinite(+v) && v !== null && v !== '' ? Math.floor(+v) : 0);
const nombre = n => entier(n).toLocaleString('fr-FR');
const attendre = ms => new Promise(r => setTimeout(r, ms));
const connu = k => { const [c, i] = String(k).split(':'); return !!objet(c, i); }; // le jeu connaît-il cet objet ?
export const soldeGemmes = () => solde;
export function surGemmes(f) { if (typeof f === 'function') ecouteursGemmes.add(f); }

// ---------- Parler au serveur (sans toucher à js/retours.js : plan § 6.7) ----------
function jeton() {
  try { const j = JSON.parse(localStorage.getItem(CLE_JOUEUR) || 'null'); return j && typeof j.jeton === 'string' ? j.jeton : null; }
  catch (e) { return null; }
}
const erreur = (message, code) => Object.assign(new Error(message), { code });
async function demander(chemin, corps = {}, essai = 0) {
  const j = jeton();
  if (!URL_API) throw erreur('📡 Le Passe Royal a besoin d\'Internet.', 0);
  if (!j) throw erreur('📡 Connexion au serveur en cours… Réessaie dans un instant.', 0);
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const minuteur = ctrl ? setTimeout(() => ctrl.abort(), DELAI_MAX) : 0;
  let r, d = {};
  try {
    r = await fetch(URL_API + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ ...corps, jeton: j }), ...(ctrl ? { signal: ctrl.signal } : {}) });
    try { d = await r.json(); } catch (e) { d = {}; }
  } catch (e) {
    throw erreur(e && e.name === 'AbortError' ? '📡 Le serveur ne répond pas. Réessaie dans un instant.' : '📡 Pas de connexion au serveur. Réessaie dans un instant.', 0);
  } finally { clearTimeout(minuteur); }
  if (!d || typeof d !== 'object') d = {};
  // identité plus reconnue : retours.js en redemande une tout seul ; on attend 10 s et on réessaie UNE fois
  if (r.status === 401 && essai === 0) { await attendre(10000); return demander(chemin, corps, 1); }
  if (!r.ok) throw erreur(typeof d.erreur === 'string' && d.erreur ? d.erreur : 'Le serveur a refusé la demande.', r.status);
  return d;
}

// ---------- Lire le passe ----------
// frais = true : attend la lecture déjà en cours puis en fait une nouvelle (après une partie, la partie doit y être)
function lirePasse({ frais = false } = {}) {
  if (lecture && !frais) return lecture;
  const avant = lecture ? lecture.catch(() => null) : Promise.resolve();
  const p = avant.then(() => demander('/passe')).then(d => { recevoirEtat(d); erreurLecture = null; return d; })
    .catch(e => { erreurLecture = e.message; if (dom) majPage(); majAccueil(); throw e; })
    .finally(() => { if (lecture === p) lecture = null; });
  lecture = p;
  return p;
}
export function relirePasse() { return lirePasse({ frais: true }).catch(() => null); } // pour tournois.js (après des gemmes gagnées)

function lireRecompense(r) {
  r = r && typeof r === 'object' ? r : {};
  return { pieces: entier(r.pieces), eclats: entier(r.eclats), gemmes: entier(r.gemmes),
    objets: Array.isArray(r.objets) ? r.objets.filter(k => typeof k === 'string').slice(0, 6) : [], recu: r.recu === true };
}
function recevoirEtat(d) {
  if (!d || typeof d !== 'object') return;
  if (Number.isFinite(+d.maintenant) && +d.maintenant > 0) decalage = +d.maintenant - Date.now() / 1000;
  const paliers = new Map();
  for (const p of Array.isArray(d.paliers) ? d.paliers : []) {
    const n = entier(p && p.palier);
    if (n >= 1 && n <= 100) paliers.set(n, { palier: n, gratuit: lireRecompense(p.gratuit), premium: lireRecompense(p.premium) });
  }
  const gj = d.gemmes_jour && typeof d.gemmes_jour === 'object' ? d.gemmes_jour : {};
  etat = {
    etat: typeof d.etat === 'string' ? d.etat : 'ouvert', saison: entier(d.saison) || 2, nom: typeof d.nom === 'string' ? d.nom : '',
    debut: entier(d.debut), fin: entier(d.fin), recup: entier(d.recuperable_jusqu_a),
    xp: entier(d.xp), palier: Math.max(1, entier(d.palier)), dans: entier(d.xp_dans_palier), pour: entier(d.xp_pour_suivant),
    premium: d.premium === true, prix: entier(d.prix_premium),
    gemmesJour: { actif: gj.actif !== false, pris: gj.pris === true, gemmes: gj.gemmes == null ? null : entier(gj.gemmes), prochain: entier(gj.prochain) },
    aujourdhui: d.aujourdhui && typeof d.aujourdhui === 'object' ? { xp: entier(d.aujourdhui.xp), max: entier(d.aujourdhui.max), parties: entier(d.aujourdhui.parties) } : null,
    aRecuperer: (Array.isArray(d.a_recuperer) ? d.a_recuperer : []).filter(a => a && (a.voie === 'gratuit' || a.voie === 'premium'))
      .map(a => ({ palier: entier(a.palier), voie: a.voie })),
    paliers,
    bonus: d.bonus && typeof d.bonus === 'object' ? { paliers: entier(d.bonus.paliers), xpProchain: d.bonus.xp_prochain == null ? null : entier(d.bonus.xp_prochain) } : null,
  };
  if (d.noms_objets && typeof d.noms_objets === 'object') {
    for (const [k, v] of Object.entries(d.noms_objets)) if (typeof v === 'string' && v) nomsServeur[k] = v.slice(0, 60);
  }
  for (const n of Array.isArray(d.nouvelles) ? d.nouvelles : []) {
    if (!n || n.partie_id == null) continue;
    const id = String(n.partie_id), vu = nouvellesVues.get(id);
    nouvellesVues.set(id, { xp: (vu ? vu.xp : 0) + entier(n.xp), bonus: (vu ? vu.bonus : 0) + entier(n.bonus),
      raison: typeof n.raison === 'string' ? n.raison : (vu ? vu.raison : null) });
  }
  while (nouvellesVues.size > 60) nouvellesVues.delete(nouvellesVues.keys().next().value);
  if (Number.isFinite(+d.gemmes) && d.gemmes !== null) majSolde(+d.gemmes);
  if (Array.isArray(d.objets_obtenus)) { reparerCasier(d.objets_obtenus); verifierCasier(d.objets_obtenus); }
  dernierRelu = Date.now();
  majPastille();
  if (dom) majPage();
  majAccueil();
}

// Casier qui se répare : un objet du passe déjà livré par le serveur mais absent du profil (profil effacé, autre
// navigateur avec le même compte) est remis, SANS rien d'autre (ni pièces ni éclats en double).
function reparerCasier(liste) {
  const p = ctx && ctx.profil;
  if (!p || !Array.isArray(p.possedes)) return;
  let change = false;
  for (const k of liste) {
    if (typeof k !== 'string' || !INFOS[k] || p.possedes.includes(k) || !connu(k)) continue;
    p.possedes.push(k);
    if (Array.isArray(p.nouveautes) && !p.nouveautes.includes(k)) p.nouveautes.push(k);
    change = true;
  }
  if (change) sauverProfil(p);
}

// Accueil A (correctif du 29 déc. 2026) : et l'inverse. Un objet du passe dans le casier que le SERVEUR n'a pas donné à ce
// joueur (casier du navigateur modifié à la main…) est retiré et déséquipé. Seulement les objets du passe que le serveur
// connaît (« noms_objets » de la saison en cours) : un objet d'une autre saison n'est jamais touché.
function verifierCasier(liste) {
  const p = ctx && ctx.profil;
  const portee = Object.keys(nomsServeur).filter(k => INFOS[k]);
  const retires = retirerExclusifsNonConfirmes(p, portee, liste);
  if (!retires.length) return;
  console.warn('[passe] objets du passe pas donnés par le serveur, retirés du casier :', retires.join(', '));
  sauverProfil(p);
  try {
    const m = ctx.menus;
    const menuVisible = !document.getElementById('menu')?.classList.contains('cache');
    if (m) { m.surLook?.(); if (menuVisible && m.page === 'jouer') m.montrerPerso?.(); else if (menuVisible && m.page === 'casier') m.dessinerCasier?.(); }
  } catch (e) { console.warn(e); }
}

// ---------- Solde 💎 (en-tête, page, écouteurs) ----------
function majSolde(n) {
  n = Math.max(0, entier(n));
  const change = n !== solde;
  solde = n;
  for (const el of document.querySelectorAll('.gemmes b, #gemmesEntete b')) el.textContent = nombre(n);
  $('#gemmesEntete')?.classList.remove('cache');
  if (dom) { dom.solde.textContent = nombre(n); majActions(); }
  if (change) for (const f of ecouteursGemmes) { try { f(n); } catch (e) { console.warn(e); } }
}

// ---------- Ce qu'il y a à faire (pastille de l'onglet) ----------
const gemmesJourDispo = () => !!etat && etat.gemmesJour.actif && (!etat.gemmesJour.pris || (etat.gemmesJour.prochain > 0 && heureServeur() >= etat.gemmesJour.prochain));
const peutRecuperer = () => !!etat && (etat.etat === 'ouvert' || etat.etat === 'recuperation');
function objetsDe(a) { const p = etat && etat.paliers.get(a.palier); return p ? p[a.voie].objets : []; }
const livrables = () => (peutRecuperer() ? etat.aRecuperer.filter(a => objetsDe(a).every(connu)) : []);
const enAttente = () => (peutRecuperer() ? etat.aRecuperer.filter(a => !objetsDe(a).every(connu)) : []);
function majPastille() {
  const el = $('#pastillePasse');
  if (!el) return;
  const n = livrables().length, faire = gemmesJourDispo() || n > 0;
  el.textContent = n > 0 ? (n > 9 ? '9+' : String(n)) : '!';
  el.classList.toggle('cache', !faire);
  const b = el.closest('button');
  if (b) b.title = faire ? (n ? `Passe Royal : ${n} récompense${n > 1 ? 's' : ''} à récupérer` : 'Passe Royal : tes gemmes du jour t\'attendent') : 'Passe Royal';
}

// ---------- Petits outils d'affichage ----------
function h(tag, props = {}, ...enfants) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'texte') e.textContent = v;
    else if (k.startsWith('on')) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of enfants) if (c != null && c !== false) e.append(c);
  return e;
}
function texteDuree(s) {
  s = Math.max(0, Math.floor(s));
  if (s >= 2 * 86400) return `${Math.floor(s / 86400)} j`;
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
  if (s >= 60) return `${Math.floor(s / 60)} min`;
  return 'moins d\'1 min';
}
function dateParis(t) { // « 4 janvier », « 1er mars » (heure de Paris)
  let d;
  try { d = new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }); }
  catch (e) { d = new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); }
  return d.replace(/^1 /, '1er ');
}
function nomObjet(k) {
  const [c, i] = k.split(':');
  const o = objet(c, i);
  return o ? o.nom : (INFOS[k] ? INFOS[k][0] : nomsServeur[k] || i);
}
function descObjet(k) {
  const [c, i] = k.split(':');
  const o = objet(c, i);
  return (o && o.desc) || (INFOS[k] ? INFOS[k][1] : '');
}
const categorie = k => CATEGORIES.find(c => c.id === k.split(':')[0]) || { un: 'Objet', icone: '🎁' };
const vide = r => !r || (!r.pieces && !r.eclats && !r.gemmes && !r.objets.length);

// Vignettes du passe (session 3D, fichier neuf) : modeles/admin/vignettes_passe.json (« par_cle », le nom du fichier livré).
// Si elles ne sont pas encore livrées : l'icône de la catégorie (aucune image devinée, donc aucune erreur 404).
let vignettesPasse = null;
function chargerVignettes() {
  fetch(urlJeu('modeles/admin/vignettes_passe.json?v=1')).then(r => (r.ok ? r.json() : null))
    .then(d => { vignettesPasse = (d && d.par_cle && typeof d.par_cle === 'object') ? d.par_cle : {}; if (dom && etat) majPiste(); })
    .catch(() => { vignettesPasse = {}; });
}
function urlVignette(k) {
  const v = vignettesPasse && typeof vignettesPasse[k] === 'string' ? urlJeu('modeles/admin/' + vignettesPasse[k] + '?v=1') : null;
  return v || vignetteJeu(k);
}
// l'image d'une récompense : vignette, sinon une grosse icône
function imageRecompense(r, grand = false) {
  const boite = h('span', { class: 'passe-img' + (grand ? ' grande' : '') });
  if (r.objets.length) {
    const k = r.objets[0], url = urlVignette(k);
    if (url) {
      const img = h('img', { alt: '', loading: 'lazy', draggable: 'false' });
      img.onerror = () => img.replaceWith(h('span', { class: 'passe-ico', texte: categorie(k).icone }));
      img.src = url;
      boite.append(img);
    } else boite.append(h('span', { class: 'passe-ico', texte: categorie(k).icone }));
  } else boite.append(h('span', { class: 'passe-ico', texte: r.gemmes ? '💎' : r.pieces ? '🪙' : '💠' }));
  return boite;
}
function lignesMontants(r) {
  const l = [];
  if (r.pieces) l.push(`${nombre(r.pieces)} 🪙`);
  if (r.eclats) l.push(`${nombre(r.eclats)} 💠`);
  if (r.gemmes) l.push(`${nombre(r.gemmes)} 💎`);
  return l;
}
const texteRecompense = r => [...r.objets.map(nomObjet), ...lignesMontants(r)].join(' + ');

// ---------- La page ----------
function chargerCss() {
  if (document.getElementById('cssPasse')) return;
  const v = new URL(import.meta.url).searchParams.get('v');
  document.head.append(h('link', { id: 'cssPasse', rel: 'stylesheet', href: urlJeu('passe.css') + (v ? '?v=' + encodeURIComponent(v) : '') }));
}

function construire() {
  const page = $('#pagePasse');
  if (!page) return null;
  if (dom && page.contains(dom.racine)) return dom;
  chargerCss();
  const d = {};
  d.titreSaison = h('small', { class: 'passe-saison' });
  d.fin = h('span', { class: 'passe-fin' });
  d.solde = h('b', { texte: solde === null ? '…' : nombre(solde) });
  d.btnJour = h('button', { type: 'button', class: 'gros passe-btn-jour', 'aria-label': 'Prendre mes gemmes du jour', onclick: () => { son('clic'); gemmesDuJour(); } });
  d.tete = h('header', { class: 'passe-tete' },
    h('h2', { class: 'passe-titre' }, h('span', { class: 'passe-couronne', 'aria-hidden': 'true', texte: '👑' }), ' PASSE ROYAL ', d.titreSaison),
    d.fin,
    h('span', { class: 'passe-solde', title: 'Tes gemmes : elles se gagnent en jouant (jamais avec de l\'argent)' }, '💎 ', d.solde),
    d.btnJour);
  d.palier = h('span', { class: 'passe-palier' });
  d.barreRemplie = h('i');
  d.barreTexte = h('span');
  d.barre = h('div', { class: 'passe-barre', role: 'progressbar', 'aria-label': 'XP du palier' }, d.barreRemplie, d.barreTexte);
  d.jour = h('span', { class: 'passe-jour' });
  d.progres = h('div', { class: 'passe-progres' }, d.palier, d.barre, d.jour);
  // aperçu de la récompense choisie (à gauche sur ordinateur ; fenêtre par-dessus sur téléphone)
  d.scene = h('div', { class: 'scene3d passe-scene', id: 'scenePasse' });
  d.imgApercu = h('div', { class: 'passe-apercu-img' });
  d.badge = h('span', { class: 'badge passe-badge' });
  d.nom = h('h3', { class: 'passe-nom' });
  d.sousTitre = h('p', { class: 'passe-sous-titre' });
  d.desc = h('p', { class: 'passe-desc' });
  d.etatCarte = h('p', { class: 'passe-etat-carte' });
  d.fermerApercu = h('button', { type: 'button', class: 'petit passe-fermer-apercu', 'aria-label': 'Fermer l\'aperçu', texte: '✖ Fermer', onclick: () => fermerApercuMobile() });
  d.apercu = h('aside', { class: 'boite passe-apercu', 'aria-label': 'Aperçu de la récompense' },
    d.scene, d.imgApercu, h('div', { class: 'passe-apercu-infos' }, d.badge, d.nom, d.sousTitre, d.desc, d.etatCarte), d.fermerApercu);
  d.piste = h('div', { class: 'passe-piste', tabindex: '0', role: 'list', 'aria-label': 'Les paliers du Passe Royal' });
  const fleche = (sens, txt) => h('button', { type: 'button', class: 'passe-fleche', 'aria-label': sens < 0 ? 'Paliers précédents' : 'Paliers suivants', texte: txt,
    onclick: () => { son('clic'); d.piste.scrollBy({ left: sens * Math.max(120, d.piste.clientWidth * 0.8), behavior: mouvementReduit() ? 'auto' : 'smooth' }); } });
  d.voies = h('div', { class: 'passe-voies', 'aria-hidden': 'true' }, h('span', { class: 'v-num' }), h('span', { class: 'v-gratuit', texte: 'GRATUIT' }), h('span', { class: 'v-premium', texte: '👑 PREMIUM' }));
  d.pisteVide = h('p', { class: 'passe-piste-vide cache' });
  d.pisteBoite = h('div', { class: 'boite passe-piste-boite' }, d.voies, fleche(-1, '◀'), d.piste, fleche(1, '▶'), d.pisteVide);
  d.corps = h('div', { class: 'passe-corps' }, d.apercu, d.pisteBoite);
  d.btnRecup = h('button', { type: 'button', class: 'gros vert passe-btn-recup', onclick: () => { son('clic'); recuperer(); } });
  d.btnPremium = h('button', { type: 'button', class: 'gros jaune passe-btn-premium', onclick: () => { son('clic'); confirmerPremium(); } });
  d.msg = h('p', { class: 'passe-msg', role: 'status', 'aria-live': 'polite' });
  d.actions = h('footer', { class: 'passe-actions' }, d.btnRecup, d.btnPremium, d.msg);
  d.voileTexte = h('p');
  d.voileBouton = h('button', { type: 'button', class: 'gros bleu', texte: '🔄 Réessayer', onclick: () => { son('clic'); lirePasse({ frais: true }).catch(() => {}); majPage(); } });
  d.voile = h('div', { class: 'passe-voile cache' }, h('div', { class: 'boite' }, h('h3', { texte: '👑 Passe Royal' }), d.voileTexte, d.voileBouton));
  d.roulette = h('div', { class: 'passe-roulette cache', 'aria-live': 'assertive' });
  d.dore = h('div', { class: 'passe-dore cache', 'aria-hidden': 'true' }, h('b', { texte: '👑 PREMIUM DÉBLOQUÉ !' }));
  d.racine = h('div', { class: 'passe', 'data-etat': 'chargement' }, d.tete, d.progres, d.corps, d.actions, d.voile, d.roulette, d.dore);
  page.replaceChildren(d.racine);
  // la piste : molette verticale = défilement de côté ; taille des cartes selon la hauteur disponible
  d.piste.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { d.piste.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  d.piste.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { d.piste.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * 140 }); e.preventDefault(); }
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => majTaille()).observe(d.pisteBoite);
  addEventListener('resize', () => majTaille()); // (aussi : téléphone tourné, fenêtre agrandie)
  dom = d;
  centrer = true;
  return d;
}

function majTaille() {
  if (!dom) return;
  const hPiste = dom.piste.clientHeight;
  if (!hPiste) return;
  const petit = hPiste < 260, num = petit ? 16 : 22, gap = petit ? 4 : 6;
  const c = Math.max(48, Math.min(150, Math.floor((hPiste - num - 2 * gap - 6) / 2)));
  dom.racine.style.setProperty('--carte', c + 'px');
  dom.racine.style.setProperty('--num', num + 'px');
  dom.racine.style.setProperty('--ecart', gap + 'px');
}

function majPage() {
  if (!dom) return;
  const e = etat;
  dom.racine.dataset.etat = e ? e.etat : (erreurLecture ? 'erreur' : 'chargement');
  // voile : pas encore de réponse, ou pas de serveur du tout
  if (!e) {
    dom.voile.classList.remove('cache');
    dom.voileTexte.textContent = !URL_API ? '📡 Le Passe Royal a besoin d\'Internet.' : erreurLecture || 'Chargement du Passe Royal…';
    dom.voileBouton.classList.toggle('cache', !URL_API || !erreurLecture);
    return;
  }
  dom.voile.classList.add('cache');
  majTete();
  majProgres();
  majPiste();
  majActions();
  // avertissement « infos anciennes » : affiché tant que la dernière lecture a raté, retiré dès qu'une lecture marche
  if (erreurLecture && !dom.msg.dataset.garde) { montrerMessage('📡 Pas de réponse du serveur : les infos affichées peuvent être anciennes.', 'erreur', false); dom.msg.dataset.lecture = '1'; }
  else if (!erreurLecture && dom.msg.dataset.lecture === '1') montrerMessage('');
}

function majTete() {
  const e = etat;
  dom.titreSaison.textContent = '';
  dom.titreSaison.append('· ', h('span', { class: 'mot-saison', texte: `Saison ${e.saison} ` }), e.nom ? `« ${e.nom} »` : '');
  majComptes();
  if (solde !== null) dom.solde.textContent = nombre(solde);
}
// textes qui changent avec l'heure (appelé chaque seconde quand la page est ouverte)
function majComptes() {
  if (!dom || !etat) return;
  const e = etat, t = heureServeur();
  const fin = { bientot: `Ouvre le ${dateParis(e.debut)} · dans ${texteDuree(e.debut - t)}`, ouvert: `⏳ Fin dans ${texteDuree(e.fin - t)}`,
    recuperation: `Récupère tes paliers avant le ${dateParis(e.recup)}`, fini: 'Saison terminée', arrete: 'Arrêté pour le moment' }[e.etat] || '';
  if (dom.fin.textContent !== fin) dom.fin.textContent = fin;
  majBoutonJour();
}
function majBoutonJour() {
  if (!dom || !etat) return;
  const g = etat.gemmesJour, b = dom.btnJour;
  let txt, actif = false, cls = 'jaune';
  if (occupe.jour) txt = '💎 …';
  else if (!g.actif) { txt = '💎 Gemmes du jour arrêtées'; cls = 'gris'; }
  else if (gemmesJourDispo()) { txt = '💎 Gemmes du jour'; actif = true; }
  else {
    const dans = texteDuree(g.prochain - heureServeur());
    txt = petitEcran() ? `✔ ${g.gemmes ?? '?'} 💎 · ${dans}` : `✔ ${g.gemmes ?? '?'} 💎 aujourd'hui · reviens dans ${dans}`;
    cls = 'gris';
  }
  if (b.dataset.txt !== txt) { b.dataset.txt = txt; b.textContent = txt; }
  b.disabled = !actif;
  b.classList.toggle('jaune', cls === 'jaune'); b.classList.toggle('gris', cls === 'gris');
  b.classList.toggle('pulse', actif && !mouvementReduit());
  b.setAttribute('aria-label', actif ? 'Prendre mes gemmes du jour (le serveur tire entre 1 et 10 gemmes)' : txt);
}

function majProgres() {
  const e = etat;
  const fini = e.pour <= 0, bonus = e.palier >= 50 && !fini; // après le palier 50 : un palier bonus toutes les 2 000 XP
  dom.palier.textContent = '';
  dom.palier.append('Palier ', h('b', { texte: String(e.palier) }), fini ? ' · MAX' : bonus ? ` · bonus ${(e.bonus ? e.bonus.paliers : 0) + 1}` : ` → ${e.palier + 1}`);
  const k = fini ? 1 : Math.max(0, Math.min(1, e.dans / e.pour));
  dom.barreRemplie.style.width = Math.round(k * 100) + '%';
  dom.barreTexte.textContent = fini ? `${nombre(e.xp)} XP · tout est gagné !` : `${nombre(e.dans)} / ${nombre(e.pour)} XP`;
  dom.barre.setAttribute('aria-valuemin', '0'); dom.barre.setAttribute('aria-valuemax', String(fini ? 1 : e.pour)); dom.barre.setAttribute('aria-valuenow', String(fini ? 1 : e.dans));
  const a = e.aujourdhui;
  const parts = [];
  if (a && a.max) parts.push(`Aujourd'hui : ${nombre(a.xp)} / ${nombre(a.max)} XP`);
  if (e.bonus && e.bonus.paliers) parts.push(`Paliers bonus : ${e.bonus.paliers}`);
  dom.jour.textContent = e.etat === 'bientot' ? 'Joue dès l\'ouverture pour monter de palier' : parts.join(' · ');
}

// état d'une carte : vide | recu | dispo | attente | cadenas | loin
function etatCarte(p, voie) {
  const pal = etat.paliers.get(p), r = pal && pal[voie];
  if (vide(r)) return 'vide';
  if (r.recu) return 'recu';
  if (voie === 'premium' && !etat.premium) return 'cadenas';
  if (p > etat.palier) return 'loin';
  if (!peutRecuperer()) return 'loin';
  return r.objets.every(connu) ? 'dispo' : 'attente';
}
const TEXTE_ETAT = { recu: '✔ Reçu', dispo: '🎁 À récupérer !', attente: '⏳ Recharge la page du jeu pour le récupérer', cadenas: '🔒 Débloque le Premium pour l\'avoir', loin: '' };

function majPiste() {
  const e = etat;
  const liste = [...e.paliers.values()].sort((a, b) => a.palier - b.palier);
  dom.pisteVide.classList.toggle('cache', liste.length > 0);
  dom.pisteVide.textContent = e.etat === 'arrete' ? 'Le Passe Royal est arrêté pour le moment.' : 'Les paliers arrivent…';
  const scroll = dom.piste.scrollLeft;
  const frag = document.createDocumentFragment();
  for (const pal of liste) {
    const p = pal.palier;
    const col = h('div', { class: 'passe-col' + (p <= e.palier ? ' atteint' : '') + (p === e.palier ? ' actuel' : ''), role: 'listitem', 'data-palier': p });
    col.append(h('span', { class: 'passe-num', texte: String(p) }));
    for (const voie of ['gratuit', 'premium']) {
      const r = pal[voie], st = etatCarte(p, voie);
      if (st === 'vide') { col.append(h('span', { class: 'passe-carte vide ' + voie })); continue; }
      const titre = texteRecompense(r);
      const carte = h('button', { type: 'button', class: `passe-carte ${voie} e-${st}` + (r.objets.length ? ' objet' : ''),
        'aria-label': `Palier ${p}, voie ${NOM_VOIE[voie]} : ${titre}. ${TEXTE_ETAT[st] || (p > e.palier ? 'Pas encore atteint.' : '')}`,
        onclick: () => { son('clic'); choisir(p, voie, true); } });
      carte.append(imageRecompense(r));
      carte.append(h('span', { class: 'passe-carte-txt', texte: r.objets.length ? nomObjet(r.objets[0]) : lignesMontants(r).join(' · ') }));
      if (st === 'recu') carte.append(h('span', { class: 'passe-coche', 'aria-hidden': 'true', texte: '✔' }));
      if (st === 'cadenas') carte.append(h('span', { class: 'passe-cadenas', 'aria-hidden': 'true', texte: '🔒' }));
      if (st === 'dispo') carte.append(h('span', { class: 'passe-dispo', 'aria-hidden': 'true', texte: '!' }));
      if (choix && choix.palier === p && choix.voie === voie) carte.classList.add('choisie');
      col.append(carte);
    }
    frag.append(col);
  }
  dom.piste.replaceChildren(frag);
  majTaille();
  if (!choix) choix = choixParDefaut();
  majApercu();
  if (centrer && liste.length) {
    const c = dom.piste.querySelector('.passe-col.actuel');
    if (c && dom.piste.clientWidth) { // (la page doit être affichée pour mesurer : sinon on réessaie au prochain dessin)
      centrer = false;
      const rc = c.getBoundingClientRect(), rp = dom.piste.getBoundingClientRect();
      dom.piste.scrollLeft = Math.max(0, dom.piste.scrollLeft + rc.left - rp.left - dom.piste.clientWidth / 2 + rc.width / 2);
    }
  } else dom.piste.scrollLeft = scroll;
}

// au départ : le prochain cosmétique à gagner (sinon la tenue finale)
function choixParDefaut() {
  const liste = [...etat.paliers.values()].sort((a, b) => a.palier - b.palier);
  for (const pal of liste) {
    if (pal.palier <= etat.palier) continue;
    for (const v of ['premium', 'gratuit']) if (pal[v].objets.length) return { palier: pal.palier, voie: v };
  }
  const der = liste[liste.length - 1];
  return der ? { palier: der.palier, voie: 'premium' } : null;
}

function choisir(p, voie, clic = false) {
  choix = { palier: p, voie };
  for (const c of dom.piste.querySelectorAll('.passe-carte.choisie')) c.classList.remove('choisie');
  const col = dom.piste.querySelector(`.passe-col[data-palier="${p}"]`);
  col?.querySelector('.passe-carte.' + voie)?.classList.add('choisie');
  if (clic && petitEcran()) dom.apercu.classList.add('ouvert'); // téléphone : l'aperçu s'ouvre par-dessus
  majApercu();
}
function fermerApercuMobile() { if (dom) dom.apercu.classList.remove('ouvert'); }

function majApercu() {
  if (!dom || !etat || !choix) return;
  const pal = etat.paliers.get(choix.palier);
  if (!pal) return;
  const r = pal[choix.voie], st = etatCarte(choix.palier, choix.voie);
  const k = r.objets[0] || null;
  dom.badge.textContent = k ? RARETE_PASSE.nom : (r.gemmes ? 'Gemmes' : r.pieces ? 'Pièces' : 'Éclats d\'esprit');
  dom.badge.style.setProperty('--rarete', k ? RARETE_PASSE.couleur : r.gemmes ? '#2bb9c9' : r.pieces ? '#e0a200' : '#5d7bff');
  dom.nom.textContent = k ? nomObjet(k) : lignesMontants(r).join(' + ');
  dom.sousTitre.textContent = `${k ? categorie(k).un + ' · ' : ''}Palier ${choix.palier} · voie ${NOM_VOIE[choix.voie]}${k && ENSEMBLE.has(k) ? ' · ensemble « Gardien du Réveil »' : ''}`;
  dom.desc.textContent = k ? descObjet(k) + (r.objets.length > 1 ? ` (+ ${r.objets.slice(1).map(nomObjet).join(', ')})` : '') + (lignesMontants(r).length ? ` + ${lignesMontants(r).join(' + ')}` : '')
    : r.gemmes ? 'Des gemmes pour le Premium du Passe Royal (elles se gagnent en jouant).' : r.pieces ? 'Des pièces pour la Boutique.' : 'Des éclats pour améliorer tes esprits.';
  const reste = choix.palier - etat.palier;
  dom.etatCarte.textContent = TEXTE_ETAT[st] || (st === 'loin' && reste > 0 ? `Encore ${reste} palier${reste > 1 ? 's' : ''} à monter` : '');
  dom.etatCarte.dataset.etat = st;
  // 3D si le jeu connaît l'objet (après le branchement) ; sinon la vignette ou une grosse icône.
  // Jamais quand la page est cachée : le personnage 3D est partagé avec l'accueil, la boutique et le casier.
  const avec3D = !!k && pageVisible() && montrer3D(k);
  dom.scene.classList.toggle('cache', !avec3D);
  dom.imgApercu.classList.toggle('cache', avec3D);
  if (!avec3D) dom.imgApercu.replaceChildren(imageRecompense(r, true));
}
function montrer3D(k) {
  const m = ctx && ctx.menus;
  const [c, i] = k.split(':');
  const o = objet(c, i);
  if (!m || !m.apercu || typeof m.montrerPerso !== 'function' || !o || c === 'trainee') return false;
  if (petitEcran() && !dom.apercu.classList.contains('ouvert')) return false; // téléphone : seulement dans la fenêtre d'aperçu
  try {
    dom.scene.classList.remove('cache');
    m.apercu.monter(dom.scene);
    m.montrerPerso(typeof m.cadragePour === 'function' ? m.cadragePour(o) : 'corps', { ...ctx.profil.equipe, [c]: i }, c === 'emote' ? i : null);
    return true;
  } catch (e) { console.warn('Aperçu 3D du passe :', e); return false; }
}

function majActions() {
  if (!dom || !etat) return;
  const e = etat, n = livrables().length, att = enAttente().length;
  // Récupérer
  const r = dom.btnRecup;
  r.disabled = occupe.recup || n === 0;
  r.textContent = occupe.recup ? '🎁 …' : n ? `🎁 Récupérer (${n})` : att ? '⏳ Recharge la page pour récupérer' : '🎁 Rien à récupérer';
  r.setAttribute('aria-label', n ? `Récupérer ${n} récompense${n > 1 ? 's' : ''} du Passe Royal` : r.textContent);
  // Premium
  const b = dom.btnPremium;
  let txt, ok = false, cls = 'gris';
  if (e.premium) { txt = '👑 Premium débloqué ✔'; cls = 'or'; }
  else if (occupe.achat) txt = '👑 …';
  else if (e.etat === 'bientot') txt = `👑 Premium : ${nombre(e.prix)} 💎 (dès le ${dateParis(e.debut)})`;
  else if (e.etat !== 'ouvert') txt = '👑 Premium plus en vente pour cette saison';
  else if (solde === null) txt = `👑 Premium : ${nombre(e.prix)} 💎`;
  else if (solde < e.prix) txt = `👑 Premium : il te manque ${nombre(e.prix - solde)} 💎`;
  else { txt = `👑 Débloquer le Premium : ${nombre(e.prix)} 💎`; ok = true; cls = 'jaune'; }
  b.textContent = txt;
  b.disabled = !ok;
  b.classList.toggle('jaune', cls === 'jaune'); b.classList.toggle('gris', cls === 'gris'); b.classList.toggle('or', cls === 'or');
  b.setAttribute('aria-label', txt + (ok ? ' (les gemmes se gagnent en jouant, ce n\'est jamais de l\'argent)' : ''));
}

let minuteurMsg = 0;
function montrerMessage(texte, type = '', effacer = true) {
  // Accueil A : page du passe pas ouverte (bouton « Gemmes du jour » du pli) : un petit message en bas de l'écran
  if (!dom || !pageOuverte) { if (texte && type !== 'ok' && effacer) ctx?.toast?.(texte, 4500); if (!dom) return; }
  clearTimeout(minuteurMsg);
  dom.msg.textContent = texte || '';
  dom.msg.dataset.type = type;
  dom.msg.dataset.garde = texte ? '1' : '';
  dom.msg.dataset.lecture = '';
  if (texte && effacer) minuteurMsg = setTimeout(() => { if (dom) { dom.msg.textContent = ''; dom.msg.dataset.garde = ''; } }, 7000);
}
const son = n => { try { ctx?.son?.(n); } catch (e) { /* pas de son */ } };

// ---------- Gemmes du jour (le nombre vient TOUJOURS du serveur) ----------
async function gemmesDuJour() {
  if (occupe.jour) return;
  occupe.jour = true; majBoutonJour(); majAccueil();
  try {
    const d = await demander('/gemmes/jour');
    if (Number.isFinite(+d.maintenant) && +d.maintenant > 0) decalage = +d.maintenant - Date.now() / 1000;
    const n = entier(d.gemmes), prochain = entier(d.prochain);
    if (etat) etat.gemmesJour = { actif: true, pris: true, gemmes: n, prochain };
    if (d.deja) {
      if (Number.isFinite(+d.solde) && d.solde !== null) majSolde(+d.solde);
      montrerMessage(`Déjà pris aujourd'hui : ${n} 💎. Reviens dans ${texteDuree(prochain - heureServeur())}.`);
    } else {
      await roulette(n);
      if (Number.isFinite(+d.solde) && d.solde !== null) majSolde(+d.solde);
      son('coffre');
      ctx?.toast?.(`💎 +${n} gemme${n > 1 ? 's' : ''} du jour !`, 3500);
      montrerMessage(`+${n} 💎 ! Reviens demain pour un nouveau tirage.`, 'ok');
    }
  } catch (e) {
    montrerMessage(e.code === 0 && !/ne répond pas/.test(e.message) ? '📡 Les gemmes ont besoin d\'Internet.' : e.message, 'erreur');
  }
  occupe.jour = false;
  majBoutonJour(); majPastille(); majAccueil();
}
// petite roulette 1 → 10 qui s'arrête sur le nombre DÉJÀ donné par le serveur (de l'animation, rien d'autre)
function roulette(n) {
  if (!dom || !pageOuverte) return Promise.resolve(); // depuis l'accueil : pas de roulette (le solde de l'en-tête bouge)
  const el = dom.roulette, chiffre = h('b', { class: 'passe-roulette-n', 'data-sans-icone': '', texte: '?' });
  el.replaceChildren(h('span', { class: 'passe-roulette-titre', texte: 'Gemmes du jour' }), h('div', { class: 'passe-roulette-ligne' }, chiffre, h('span', { class: 'passe-roulette-gemme', texte: '💎' })));
  el.classList.remove('cache', 'fini');
  const valide = n >= 1 && n <= 10;
  const fin = () => {
    chiffre.textContent = String(n);
    el.classList.add('fini');
    el.append(h('span', { class: 'passe-roulette-plus', texte: `+${n} 💎 !` }));
    return attendre(1400).then(() => el.classList.add('cache'));
  };
  if (mouvementReduit() || !valide || document.hidden) return fin();
  // minuteries (pas requestAnimationFrame : il s'arrête quand la page n'est pas affichée, et le bouton resterait bloqué)
  return new Promise(ok => {
    const t0 = Date.now(), duree = 1200;
    let k = 1 + Math.floor(Math.random() * 10), fini = false; // Math.random : l'animation seulement, le nombre vient du serveur
    const terminer = () => { if (!fini) { fini = true; fin().then(ok); } };
    const garde = setTimeout(terminer, duree + 400); // fin garantie, même si les minuteries sont ralenties
    const pas = () => {
      if (fini) return;
      const x = (Date.now() - t0) / duree;
      if (x >= 1) { clearTimeout(garde); terminer(); return; }
      k = k % 10 + 1; chiffre.textContent = String(k);
      if (x > 0.15) son('clic');
      setTimeout(pas, 40 + 260 * x * x);
    };
    pas();
  });
}

// ---------- Achat du Premium (avec des gemmes seulement ; le serveur vérifie tout) ----------
let fenetre = null;
function fenetrePasse() {
  if (fenetre) return fenetre;
  const titre = h('h2', { id: 'titrePassePopup' }), corps = h('div', { class: 'passe-popup-corps' });
  const non = h('button', { type: 'button', class: 'gros gris' }), oui = h('button', { type: 'button', class: 'gros jaune' });
  const boite = h('div', { class: 'boite passe-popup' }, titre, corps, h('div', { class: 'passe-popup-boutons' }, non, oui));
  const fond = h('div', { class: 'ecran fenetre-menu passe-fenetre cache', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'titrePassePopup' }, boite);
  fond.addEventListener('pointerdown', e => { if (e.target === fond) non.click(); });
  fond.addEventListener('keydown', e => { if (e.key === 'Escape') non.click(); });
  document.body.append(fond);
  fenetre = { fond, titre, corps, non, oui };
  return fenetre;
}
// ouvre la fenêtre ; renvoie une promesse : true (oui) / false (non)
function demanderFenetre({ titre, lignes, oui, non = 'Annuler', delaiOui = 0, seulOk = false }) {
  const f = fenetrePasse();
  f.titre.textContent = titre;
  f.corps.replaceChildren(...lignes.map(l => (typeof l === 'string' ? h('p', { texte: l }) : l)));
  f.non.textContent = non; f.oui.textContent = oui;
  f.non.classList.toggle('cache', seulOk);
  f.fond.classList.remove('cache');
  return new Promise(ok => {
    let fini = false;
    const finir = v => { if (fini) return; fini = true; f.fond.classList.add('cache'); f.oui.onclick = f.non.onclick = null; clearTimeout(t); ok(v); };
    f.oui.disabled = delaiOui > 0;
    const t = delaiOui > 0 ? setTimeout(() => { f.oui.disabled = false; f.oui.focus(); }, delaiOui) : 0;
    f.oui.onclick = () => { f.oui.disabled = true; son('clic'); finir(true); }; // un seul clic
    f.non.onclick = () => { son('clic'); finir(false); };
    (seulOk || delaiOui === 0 ? f.oui : f.non).focus();
  });
}

async function confirmerPremium() {
  if (!etat || occupe.achat || etat.premium) return;
  const prix = etat.prix, s = solde ?? 0, atteints = Math.max(0, etat.palier);
  if (s < prix) { montrerMessage(`Il te manque ${nombre(prix - s)} 💎. Prends tes gemmes du jour et joue les tournois pour en gagner.`); return; }
  const prixEl = h('p', { class: 'passe-popup-prix' }, 'Prix : ', h('b', { texte: `${nombre(prix)} 💎` }));
  const oui = await demanderFenetre({
    titre: '👑 Débloquer le Passe Royal Premium ?',
    lignes: [prixEl, `Tu as ${nombre(s)} 💎 → il t'en restera ${nombre(s - prix)}.`,
      atteints > 1 ? `Les récompenses Premium des ${atteints} paliers que tu as déjà atteints seront à récupérer tout de suite.`
        : atteints === 1 ? 'Les récompenses Premium du palier que tu as déjà atteint seront à récupérer tout de suite.'
          : 'Les récompenses Premium de chaque palier atteint seront à récupérer.',
      h('p', { class: 'petit-texte', texte: 'Les gemmes se gagnent en jouant : ce n\'est jamais de l\'argent.' })],
    oui: 'Oui, débloquer', delaiOui: 1000,
  });
  if (oui) acheterPremium(prix);
}
async function acheterPremium(prix) {
  if (occupe.achat) return;
  occupe.achat = true; majActions();
  try {
    const d = await demander('/passe/acheter', { prix });
    if (Number.isFinite(+d.gemmes) && d.gemmes !== null) majSolde(+d.gemmes);
    if (etat) etat.premium = d.premium === true || etat.premium;
    if (d.deja) montrerMessage('Tu as déjà le Premium ✔');
    else {
      son('niveau');
      await animationDoree();
      montrerMessage('👑 Premium débloqué ! Récupère tes récompenses Premium.', 'ok');
    }
    occupe.achat = false;
    await lirePasse({ frais: true }).catch(() => {});
    dom?.btnRecup.classList.toggle('clignote', livrables().length > 0 && !mouvementReduit());
  } catch (e) {
    occupe.achat = false;
    if (e.code === 409 && /prix/i.test(e.message)) {
      await lirePasse({ frais: true }).catch(() => {});
      montrerMessage(`${e.message} Nouveau prix : ${etat ? nombre(etat.prix) : '?'} 💎.`, 'erreur');
    } else {
      montrerMessage(e.message, 'erreur');
      if (e.code === 409) lirePasse({ frais: true }).catch(() => {});
    }
  }
  occupe.achat = false;
  majActions();
}
function animationDoree() {
  if (!dom || mouvementReduit()) return Promise.resolve();
  dom.dore.classList.remove('cache');
  return attendre(1600).then(() => dom.dore.classList.add('cache'));
}

// ---------- Récupérer les paliers atteints ----------
async function recuperer() {
  if (occupe.recup || !etat) return;
  occupe.recup = true; majActions();
  dom?.btnRecup.classList.remove('clignote');
  try {
    const d = await demander('/passe/recuperer', { connus: OBJETS_PASSE.filter(connu) });
    const c = d.cadeau && typeof d.cadeau === 'object' ? d.cadeau : null;
    let res = null;
    // pièces et objets : par la boîte de cadeaux (un cadeau déjà ouvert sur le serveur, numéro noté dans le profil :
    // jamais donné deux fois ; si la réponse s'était perdue, cadeaux.js le rattraperait tout seul)
    if (c && Number.isInteger(c.id)) {
      res = appliquerCadeau(ctx.profil, c);
      try { synchroniserProfil(true); } catch (e) { /* pas de compte en ligne */ }
      ctx.menus?.majPieces?.(true);
    }
    if (Array.isArray(d.objets_obtenus)) { reparerCasier(d.objets_obtenus); verifierCasier(d.objets_obtenus); }
    if (Number.isFinite(+d.solde_gemmes) && d.solde_gemmes !== null) majSolde(+d.solde_gemmes);
    if (entier(d.eclats) > 0) { try { ctx.surEclats?.(Number.isFinite(+d.solde_eclats) ? +d.solde_eclats : null); } catch (e) { /* rien */ } }
    const attente = Array.isArray(d.en_attente) ? d.en_attente.length : 0;
    if (c) {
      son('cadeau');
      const lignes = [];
      if (res && !res.deja && res.pieces) lignes.push(`+${nombre(res.pieces)} 🪙`);
      if (entier(d.eclats)) lignes.push(`+${nombre(d.eclats)} 💠`);
      if (entier(d.gemmes_gagnees)) lignes.push(`+${nombre(d.gemmes_gagnees)} 💎`);
      for (const o of (res && res.nouveaux) || []) lignes.push(`🎉 ${o.nom}`);
      if (res && res.deja) lignes.push('(Ce cadeau était déjà dans ton profil.)');
      if (!Number.isInteger(c.id)) lignes.push('Tes pièces et tes objets arrivent par la boîte de cadeaux 🎁.');
      if (attente) lignes.push(`⏳ ${attente} récompense${attente > 1 ? 's attendent' : ' attend'} : recharge la page du jeu pour ${attente > 1 ? 'les ' : 'l\''}avoir.`);
      demanderFenetre({ titre: `🎁 ${typeof c.titre === 'string' && c.titre ? c.titre : 'Passe Royal'}`, lignes: lignes.length ? lignes : ['Récompenses récupérées !'], oui: 'Super !', seulOk: true });
    } else if (attente) montrerMessage(`⏳ ${attente} récompense${attente > 1 ? 's attendent' : ' attend'} un objet que ton jeu ne connaît pas encore : recharge la page.`);
    else montrerMessage('Tout est déjà récupéré ✔');
  } catch (e) {
    montrerMessage(e.code === 0 ? '📡 Pas de réponse : rien n\'a été donné. Réessaie dans un instant.' : e.message, 'erreur');
  }
  occupe.recup = false;
  await lirePasse({ frais: true }).catch(() => {});
  majActions();
}

// ---------- Accueil A : le pli « Passe Royal » (colonne de gauche ; look dans accueil.css + passe.css) ----------
// Tout vient de la dernière réponse du serveur. Caché tant qu'il n'a rien dit (pas de clignotement au démarrage),
// et quand le passe est arrêté ou fini. Serveur muet : le pli le dit (le reste de l'accueil marche comme avant).
let accueil = null;
function construireAccueil() {
  const pli = $('#passeAccueil');
  if (!pli) return null;
  if (accueil && accueil.pli === pli && pli.contains(accueil.tete)) return accueil;
  const a = { pli };
  a.premium = h('span', { class: 'voie-premium cache', texte: 'Premium' });
  a.barreI = h('i');
  a.barre = h('div', { class: 'barre-xp passe', role: 'progressbar', 'aria-label': 'XP de passe', 'aria-valuemin': '0' }, a.barreI);
  a.num = h('b', { texte: '—' });
  a.palier = h('span', { class: 'palier-passe' }, h('small', { texte: 'palier' }), a.num);
  a.alerte = h('span', { class: 'pastille-new pastille-pli cache', texte: '!' });
  a.tete = h('div', { class: 'tete-pli' }, h('i', { class: 'ic-masque ic-passe pastille-icone', 'aria-hidden': 'true' }),
    h('div', { class: 'texte-tete' }, h('b', {}, 'Passe Royal ', a.premium), a.barre), a.palier, a.alerte);
  a.texte = h('p', { class: 'petit-texte texte-passe' });
  a.jourTexte = h('span', { class: 'texte-jour', texte: 'Du jour' });
  a.jourPastille = h('span', { class: 'pastille-new cache', texte: '!' });
  a.btnJour = h('button', { type: 'button', class: 'petit gemmes-jour', 'data-sans-icone': '', onclick: () => { son('clic'); gemmesDuJour(); } },
    h('img', { src: urlJeu('modeles/interface/passe/gemme.svg'), alt: '', width: '18', height: '18', draggable: 'false' }), a.jourTexte, a.jourPastille);
  a.btnVoir = h('button', { type: 'button', class: 'petit jaune', 'data-aller': 'passe', texte: 'Voir le passe ›' });
  a.corps = h('div', { class: 'corps-pli' }, a.texte, h('div', { class: 'actions-passe' }, a.btnJour, a.btnVoir));
  pli.replaceChildren(a.tete, a.corps);
  pli.setAttribute('aria-label', 'Passe Royal');
  accueil = a;
  return a;
}
// la prochaine récompense (voie gratuite, ou Premium si le joueur l'a) : un nom court
function texteCourt(r) {
  if (!r) return '';
  if (r.objets.length) return nomObjet(r.objets[0]);
  if (r.gemmes) return `${nombre(r.gemmes)} gemmes`;
  if (r.pieces) return `${nombre(r.pieces)} pièces`;
  if (r.eclats) return `${nombre(r.eclats)} éclats`;
  return '';
}
function majAccueil() {
  if (!ctx) return;
  const e = etat;
  const montrer = e ? !['arrete', 'fini'].includes(e.etat) : !!erreurLecture;
  const pli = $('#passeAccueil');
  if (!pli) return;
  if (!montrer) { pli.classList.add('cache'); return; }
  const a = construireAccueil();
  pli.classList.remove('cache');
  if (!e) { // pas encore de réponse du serveur (serveur muet, pas d'identité…)
    a.num.textContent = '—'; a.barreI.style.width = '0%'; a.premium.classList.add('cache');
    a.texte.textContent = erreurLecture || 'Chargement du Passe Royal…';
    a.btnJour.classList.add('cache'); a.alerte.classList.add('cache');
    return;
  }
  const fini = e.pour <= 0, t = heureServeur();
  a.premium.classList.toggle('cache', !e.premium);
  a.num.textContent = String(e.palier);
  const k = e.etat === 'bientot' ? 0 : fini ? 1 : Math.max(0, Math.min(1, e.dans / Math.max(1, e.pour)));
  a.barreI.style.width = Math.round(k * 100) + '%';
  a.barre.setAttribute('aria-valuemax', String(fini ? 1 : e.pour)); a.barre.setAttribute('aria-valuenow', String(fini ? 1 : e.dans));
  const n = livrables().length;
  let texte;
  if (e.etat === 'bientot') texte = `Ouvre le ${dateParis(e.debut)} (dans ${texteDuree(e.debut - t)}). Tes gemmes du jour, c'est déjà possible !`;
  else if (e.etat === 'recuperation') texte = `Saison finie : récupère tes paliers avant le ${dateParis(e.recup)}.`;
  else if (fini) texte = `${nombre(e.xp)} XP de passe : tout est gagné !`;
  else {
    const p = e.paliers.get(e.palier + 1), r = p && (e.premium ? (vide(p.premium) ? p.gratuit : p.premium) : (vide(p.gratuit) ? p.premium : p.gratuit));
    const nom = texteCourt(r);
    texte = `${nombre(e.dans)} / ${nombre(e.pour)} XP de passe${nom ? ` · palier ${e.palier + 1} : ${nom}` : ''}`;
    const auj = e.aujourdhui;
    if (auj && auj.max && auj.xp >= auj.max) texte += ' · plafond du jour atteint';
  }
  if (n) texte = `🎁 ${n} récompense${n > 1 ? 's' : ''} à récupérer ! ` + texte;
  if (a.texte.textContent !== texte) a.texte.textContent = texte;
  const v = n ? `Récupérer (${n}) ›` : 'Voir le passe ›';
  if (a.btnVoir.textContent !== v) a.btnVoir.textContent = v;
  // gemmes du jour
  const g = e.gemmesJour, dispo = gemmesJourDispo();
  a.btnJour.classList.toggle('cache', !g.actif);
  a.btnJour.disabled = occupe.jour || !dispo;
  // Accueil A (correctif du 29 déc.) : « ✔ 9 · 5 h 12 » était coupé par « … » (PC et téléphone) : « ✔ 9 », le compte à rebours dans le title
  const tj = occupe.jour ? '…' : dispo ? 'Du jour' : `✔ ${g.gemmes ?? '?'}`; // la gemme dessinée dit déjà « gemmes »
  if (a.jourTexte.textContent !== tj) a.jourTexte.textContent = tj;
  a.btnJour.title = dispo ? 'Prendre mes gemmes du jour (le serveur tire entre 1 et 10 gemmes)' : `Déjà pris aujourd'hui${g.gemmes != null ? ` (${g.gemmes} gemme${g.gemmes > 1 ? 's' : ''})` : ''} : reviens dans ${texteDuree(g.prochain - t)}`;
  a.jourPastille.classList.toggle('cache', !dispo || occupe.jour);
  a.alerte.classList.toggle('cache', !(dispo || n));
  pli.classList.toggle('a-faire', !!(dispo || n));
}
let essaiAccueil = Date.now(); // dernière lecture lancée pour le pli (serveur muet : une nouvelle toutes les 15 s)
const accueilVisible = () => { const m = $('#menu'), j = $('#pageJouer'); return !!m && !m.classList.contains('cache') && !!j && !j.classList.contains('cache'); };

// ---------- Fin de partie : « 👑 +X XP de passe » (la valeur du serveur, sinon rien) ----------
function ligneFin() {
  let el = document.getElementById('finXpPasse');
  if (el) return el;
  el = h('p', { id: 'finXpPasse', class: 'fin-xp-passe cache', role: 'status' });
  // à côté de #finPieces, pas dedans : jeu.js réécrit #finPieces quand l'écran de fin s'affiche
  const fp = document.getElementById('finPieces'), col = fp && fp.closest('.fin-colonnes');
  if (col && col.parentNode) col.parentNode.insertBefore(el, col);
  else if (fp && fp.parentNode) fp.parentNode.insertBefore(el, fp.nextSibling);
  else (document.querySelector('#fin .boite') || document.body).append(el);
  // l'écran de fin se ferme : la ligne disparaît (elle ne doit jamais apparaître à la partie suivante)
  const fin = document.getElementById('fin');
  if (fin && typeof MutationObserver === 'function') new MutationObserver(() => { if (fin.classList.contains('cache')) { el.classList.add('cache'); el.textContent = ''; } }).observe(fin, { attributes: true, attributeFilter: ['class'] });
  return el;
}
export async function apresPartie(partieId) {
  if (!ctx || partieId == null || partieId === '') return;
  const id = String(partieId), el = ligneFin();
  el.classList.add('cache'); el.textContent = ''; el.dataset.partie = id;
  const avant = etat ? etat.palier : null;
  let d;
  try { d = await lirePasse({ frais: true }); } catch (e) { return; } // pas de réponse : rien (jamais un chiffre deviné)
  if (el.dataset.partie !== id || !etat || !d) return;
  if (etat.etat !== 'ouvert') return;
  const n = nouvellesVues.get(id);
  if (!n) return;
  const a = etat.aujourdhui;
  let texte;
  if (n.xp > 0) {
    texte = `👑 +${nombre(n.xp)} XP de passe (palier ${etat.palier}${etat.pour > 0 ? ` · ${nombre(etat.dans)} / ${nombre(etat.pour)}` : ''})`;
    if (n.bonus > 0) texte += ` · dont +${nombre(n.bonus)} pour ta 1re partie du jour`;
    if (/plafond/i.test(n.raison || '')) texte += ' · plafond du jour atteint';
  }
  else if ((a && a.max && a.xp >= a.max) || /plafond/i.test(n.raison || '')) texte = `👑 Plafond du jour atteint (${nombre(a && a.max ? a.max : 1500)} XP)`;
  else texte = `👑 Pas d'XP de passe : ${n.raison || 'cette partie ne compte pas'}`;
  el.textContent = texte;
  if (avant !== null && etat.palier > avant) {
    el.append(h('br'), h('b', { texte: `👑 Palier ${etat.palier} atteint ! Va le récupérer dans l'onglet Passe.` }));
    son('niveau');
  }
  el.classList.remove('cache');
}

// ---------- Ouvrir / fermer la page ----------
function ouvrirPage() {
  if (!construire()) return;
  if (!pageOuverte) centrer = true; // à chaque ouverture : la piste se place sur le palier actuel
  pageOuverte = true;
  majPage();
  if (!lecture || Date.now() - dernierRelu > 5000) lirePasse({ frais: true }).catch(() => {});
}
function fermerPage() { pageOuverte = false; fermerApercuMobile(); }
function pageVisible() {
  const p = $('#pagePasse'), m = $('#menu');
  return !!p && !p.classList.contains('cache') && (!m || !m.classList.contains('cache'));
}
export function dessinerPasse() { ouvrirPage(); }

// ---------- Démarrage ----------
// ctx = { profil, menus, son, toast, surEclats } ; surEclats(solde | null) : des éclats 💠 ont été ajoutés par le serveur
export function initPasse(c = {}) {
  if (ctx) return;
  ctx = { ...c };
  chargerCss(); // tout de suite : les gemmes de l'en-tête et la ligne de fin de partie en ont besoin aussi
  chargerVignettes();
  if (c.menus && c.menus.surPage instanceof Set) c.menus.surPage.add(nom => { if (nom === 'passe') ouvrirPage(); else if (pageOuverte) fermerPage(); });
  // la page est aussi suivie directement (marche même sans menus.surPage) : visible → dessinée, cachée → fermée
  const page = $('#pagePasse');
  if (page && typeof MutationObserver === 'function') {
    const suivre = () => { const v = pageVisible(); if (v && !pageOuverte) ouvrirPage(); else if (!v && pageOuverte) fermerPage(); };
    new MutationObserver(suivre).observe(page, { attributes: true, attributeFilter: ['class'] });
    const menu = $('#menu');
    if (menu) new MutationObserver(suivre).observe(menu, { attributes: true, attributeFilter: ['class'] });
    if (pageVisible()) ouvrirPage();
  }
  if (!URL_API) return;
  // une première lecture, en douce, pour la pastille et les gemmes de l'en-tête
  setTimeout(() => { if (!etat) lirePasse().catch(() => {}); }, 3000);
  setInterval(() => {
    majPastille();
    if (document.visibilityState !== 'hidden' && accueilVisible()) { // Accueil A : le pli suit l'heure ; sans réponse, on redemande
      if (accueil) majAccueil();
      if (!etat && !lecture && Date.now() - essaiAccueil > 15000) { essaiAccueil = Date.now(); lirePasse().catch(() => {}); }
    }
    if (!pageOuverte || document.visibilityState === 'hidden') return;
    majComptes();
    if (Date.now() - dernierRelu > RELIRE_MS && !lecture) lirePasse().catch(() => {});
  }, 1000);
}

// Pour les tests et la console
export const etatPasse = () => ({ etat: etat && { ...etat, paliers: etat.paliers.size }, solde, pageOuverte, choix, occupe: { ...occupe }, erreur: erreurLecture });
