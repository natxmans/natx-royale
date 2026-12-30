// Nouvel An 2027 · La Nuit des Étincelles : l'ACCUEIL et le CHEF D'ORCHESTRE de l'event (plan docs/PLAN-EVENT-NOUVEL-AN.md
// § 2.5, § 5.4, § 6, § 7).
// - bandeau « NOUVEL AN 2027 » dans la carte d'event de l'accueil A (#placeEvent, en haut de la colonne de gauche ; sans
//   #placeEvent : en haut de #sceneJouer, comme avant) : compte à rebours jusqu'à minuit (heure du SERVEUR), puis
//   « Bonne année 2027 ! · Résolutions 2/5 · Fin dans 2 j 3 h » ; un clic ouvre la fenêtre de l'event ;
// - bouton 🎆 à côté de la boîte de cadeaux (#btnBoite), avec une pastille quand une résolution est à récupérer ;
// - fenêtre « Nouvel An 2027 » (3 onglets : Ce soir, Cadeaux, Résolutions) ;
// - les 10 dernières secondes : gros chiffres dorés au milieu de l'accueil (petits en haut en partie), puis l'écran
//   « Bonne année 2027 ! » avec des confettis ;
// - le feu d'artifice (js/nouvel_an_feux.js, chargé seulement quand il sert) : grand feu de minuit, petits feux du soir,
//   « Revoir le feu de minuit » ; préférence du joueur pour les feux EN PARTIE (Tous / Minuit seulement / Aucun) ;
//   ACCUEIL A : l'île n'est plus dessinée sur l'accueil (page Jouer) ; le feu y est dessiné dans un calque à lui, au fond du
//   lobby (#fondLobby, derrière le perso et sous les panneaux), placé dans la zone libre entre les colonnes ;
// - accueil A : une touche de fête légère dans le fond du lobby (guirlande, étincelles, ciel qui s'assombrit pendant les
//   feux), en CSS seulement : aucun modèle 3D en plus ;
// - le décor de fête sur l'île (js/nouvel_an_decor.js), posé / enlevé hors partie quand l'event s'allume / s'éteint (l'île
//   se voit encore sur les autres pages du menu ; en partie, jeu.js pose le décor « de partie » dans debutPartie).
// Tout est ajouté en JavaScript (rien dans index.html sauf #placeEvent et la grille de la Boutique) et SEULEMENT quand l'event
// est allumé : le reste de l'année, rien n'est téléchargé (ni nouvel_an.css, ni images, ni feux). Allumer / éteindre marche
// en direct.
//
// Ce module ne DÉCIDE de rien qui donne quelque chose : les cadeaux et les résolutions sont vérifiés par le SERVEUR
// (POST /api/nouvel_an/etat et /reclamer). Le localStorage ne garde que la préférence d'affichage des feux.
//
// Branchement (jeu.js, juste après initCadeaux(...)) : voir le plan § 11.2.
import * as THREE from 'three'; // (accueil A : le calque du feu dans le lobby ; three est déjà chargé par jeu.js)
import {
  NOUVEL_AN, configurerNouvelAn, reglerNouvelAnServeur, reglerModeNouvelAn, heureServeur, nouvelAnActif, phaseNouvelAn,
  modeNouvelAn, compteARebours, texteCompte, texteDuree, fenetresPetitsFeux, petitsFeuxEntre, surNouvelAn, lireTestLocal,
} from './nouvel_an.js';
import { AJOUTS_MODELES_NOUVEL_AN, CADEAUX_APERCU, RESOLUTIONS_APERCU, cosmetiqueNouvelAn } from './nouvel_an_catalogue.js';
import { appliquerDecorNouvelAn, retirerDecorNouvelAn, majDecorNouvelAn, etatDecorNouvelAn } from './nouvel_an_decor.js';
import { enregistrerAjouts } from './modeles.js';
import { reglerMusiqueAccueil, son as jouerSon, NOMS_SONS, NOMS_MUSIQUES } from './sons.js';
import { surBoite, etatServeurJeu, verifierBoite } from './cadeaux.js';
import { URL_API, chargerEtatJeu } from './retours.js';

const N = NOUVEL_AN;
const $ = s => document.querySelector(s);
const urlNA = f => new URL('../modeles/interface/nouvel_an/' + f, import.meta.url).href;
const mouvementReduit = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const borner = (v, a, b) => Math.max(a, Math.min(b, v));
const d2 = n => String(n).padStart(2, '0');
const nombre = n => Math.round(Number(n) || 0).toLocaleString('fr-FR');
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
function maj(n, t) { if (n && n.textContent !== t) n.textContent = t; }
const ms = () => performance.now();

let ctx = null;
let dom = null;             // éléments de l'accueil (créés au premier allumage)
let actifAffiche = null;    // ce qui est affiché (true / false), pour ne refaire le travail qu'au changement
let musiqueMise = false;    // la musique de l'accueil a été changée par nous
const TEST = lireTestLocal();

// ---------- Préférence des feux EN PARTIE (seulement un choix d'affichage : rien n'est donné) ----------
const CLE_PREF = 'natx-royale-nouvel-an';
export const PREFS_FEUX = Object.freeze({ tous: 'Tous', minuit: 'Minuit seulement', aucun: 'Aucun' });
export function lirePrefFeux() {
  try { const p = JSON.parse(localStorage.getItem(CLE_PREF) || 'null'); return p && PREFS_FEUX[p.feux] ? p.feux : 'tous'; }
  catch (e) { return 'tous'; }
}
export function reglerPrefFeux(v) {
  if (!PREFS_FEUX[v]) return lirePrefFeux();
  try { localStorage.setItem(CLE_PREF, JSON.stringify({ feux: v })); } catch (e) { /* stockage plein ou interdit : tant pis */ }
  if (dom) majPref();
  return v;
}

// ---------- Les sons (en attendant les vrais fichiers, des sons déjà dans le jeu : plan § 10) ----------
// (« scintille » n'est pas un nom de sons.js, c'est un fichier : le crépitement joue « esprit_rare », comme nouvel_an_feux.js)
const REPLIS_SONS = Object.freeze({
  feu_depart: ['roquette', 0.375], feu_boum: ['explosion', 0.45], feu_boum_loin: ['explosion', 0.18], feu_crepitement: ['esprit_rare', 0.7],
  compte_tic: ['clic', 1], bonne_annee: ['gros_lot', 1], cotillon: ['papier_cadeau', 1], confettis: ['papier_dechire', 1], resolution: ['niveau', 1],
});
const journalSons = []; // les 40 derniers sons demandés (pour les tests)
function sonFete(nom, vol = 1) {
  if (typeof document !== 'undefined' && document.hidden) return; // onglet caché : aucun son
  let n = nom, v = vol;
  if (!NOMS_SONS.includes(nom) && REPLIS_SONS[nom]) { n = REPLIS_SONS[nom][0]; v = vol * REPLIS_SONS[nom][1]; }
  journalSons.push({ nom, joue: n, vol: Math.round(v * 100) / 100, t: Math.round(heureServeur() * 10) / 10 });
  if (journalSons.length > 40) journalSons.shift();
  try {
    if (typeof ctx?.sonVolume === 'function') ctx.sonVolume(n, v);
    else jouerSon(n, v);
  } catch (e) { /* un son qui rate ne casse rien */ }
}

// ---------- Parler au serveur (sans toucher à js/retours.js, comme js/passe.js) ----------
const CLE_JOUEUR = 'natx-royale-joueur';
const DELAI_MAX = 9000;
const attendre = d => new Promise(r => setTimeout(r, d));
function jeton() {
  try { const j = JSON.parse(localStorage.getItem(CLE_JOUEUR) || 'null'); return j && typeof j.jeton === 'string' ? j.jeton : null; }
  catch (e) { return null; }
}
const erreur = (message, code) => Object.assign(new Error(message), { code });
async function demander(chemin, corps = {}, essai = 0) {
  if (!URL_API) throw erreur('📡 Le Nouvel An a besoin d\'Internet.', 0);
  const j = jeton();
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
  if (r.status === 401 && essai === 0) { await attendre(ctx?.attente401 ?? 10000); return demander(chemin, corps, 1); }
  if (!r.ok) throw erreur(typeof d.erreur === 'string' && d.erreur ? d.erreur : 'Le serveur a refusé la demande.', r.status);
  return d;
}

// ---------- L'état du joueur (cadeaux et résolutions), lu sur le serveur ----------
let etatJoueur = null;     // dernière réponse de POST /nouvel_an/etat
let lectureEtat = null;    // promesse en cours
let derniereLecture = -Infinity, erreurEtat = null;
function lireEtat({ silencieux = true } = {}) {
  if (lectureEtat) return lectureEtat;
  derniereLecture = ms();
  const p = demander('/nouvel_an/etat').then(d => {
    recevoirEtat(d);
    erreurEtat = null;
    return d;
  }).catch(e => {
    erreurEtat = e.message;
    if (!silencieux && fenetreOuverte()) majFenetre();
    return null;
  }).finally(() => { lectureEtat = null; });
  lectureEtat = p;
  return p;
}
function recevoirEtat(d) {
  if (!d || typeof d !== 'object') return;
  etatJoueur = { ...d, resolutions: Array.isArray(d.resolutions) ? d.resolutions : [], cadeaux: Array.isArray(d.cadeaux) ? d.cadeaux : [] };
  if (typeof d.mode === 'string') reglerModeNouvelAn(d.mode); // (l'interrupteur, tout frais)
  majPastille();
  if (fenetreOuverte()) majFenetre();
}
const resolutionsTenues = () => (etatJoueur ? etatJoueur.resolutions.filter(r => r.etat === 'tenue').length : 0);
const resolutionsRecuperees = () => (etatJoueur ? etatJoueur.resolutions.filter(r => r.etat === 'recuperee').length : null);

// Récupérer une résolution : UNE demande à la fois par résolution (double clic = une seule demande). Le serveur vérifie tout
// et ne donne qu'une fois (BEGIN IMMEDIATE + clé unique) ; « deja » = déjà donnée (réponse perdue) : rien de plus.
const enCours = new Set();
export async function reclamerResolution(id) {
  if (enCours.has(id)) return { ok: false, occupe: true };
  enCours.add(id);
  if (fenetreOuverte()) majFenetre();
  try {
    const d = await demander('/nouvel_an/reclamer', { resolution: id });
    if (Array.isArray(d.resolutions)) {
      etatJoueur = { ...(etatJoueur || {}), resolutions: d.resolutions, cadeaux: etatJoueur?.cadeaux || [] };
    } else if (etatJoueur) {
      const r = etatJoueur.resolutions.find(x => x.id === id);
      if (r) r.etat = 'recuperee';
    }
    if (!d.deja) {
      sonFete('resolution', 0.8);
      const apercu = RESOLUTIONS_APERCU.find(r => r.id === id);
      const gains = [d.pieces > 0 ? `${nombre(d.pieces)} 🪙 dans ta boîte` : '', d.eclats > 0 ? `${nombre(d.eclats)} 💠` : ''].filter(Boolean).join(' + ');
      ctx?.toast?.(`🎯 Résolution tenue${apercu ? ' : ' + apercu.titre : ''} !${gains ? ' ' + gains : ''}`, 3600);
    }
    // les pièces arrivent par la boîte de cadeaux (le serveur a créé un cadeau) ; les éclats sont déjà sur le serveur
    if (d.pieces > 0 || d.cadeau_id) { try { Promise.resolve(verifierBoite()).catch(() => {}); } catch (e) { /* boîte pas prête */ } }
    if (d.eclats > 0 || Number.isFinite(d.solde_eclats)) { try { ctx?.surEclats?.(Number.isFinite(d.solde_eclats) ? d.solde_eclats : null); } catch (e) { /* rien */ } }
    return { ok: true, deja: !!d.deja, reponse: d };
  } catch (e) {
    ctx?.toast?.(e.message, 3200);
    // « Pas encore tenue », « éteint », « trop tard » : on relit l'état (la carte se remet juste)
    if (e.code >= 400 && e.code < 500 && e.code !== 429) lireEtat();
    return { ok: false, code: e.code, message: e.message };
  } finally {
    enCours.delete(id);
    majPastille();
    if (fenetreOuverte()) majFenetre();
  }
}

// ---------- nouvel_an.css : chargé au premier allumage, avec le même ?v=N que ce fichier ----------
// La feuille de style est chargée seulement quand l'event s'allume. Tant qu'elle n'est pas arrivée, le bandeau et le bouton
// restent cachés (sinon on verrait un instant une image géante sans mise en page). Si elle ne vient pas (réseau), on les
// montre quand même au bout de 4 s.
let cssPret = false;
function chargerCss() {
  if (document.getElementById('cssNouvelAn')) return;
  const v = new URL(import.meta.url).searchParams.get('v');
  const l = document.createElement('link');
  l.id = 'cssNouvelAn';
  l.rel = 'stylesheet';
  l.href = new URL('../nouvel_an.css', import.meta.url).href + (v ? '?v=' + encodeURIComponent(v) : '');
  const pret = () => { if (cssPret) return; cssPret = true; montrerElements(); };
  l.addEventListener('load', pret);
  l.addEventListener('error', pret);
  setTimeout(pret, 4000);
  document.head.append(l);
}
function montrerElements() {
  if (!dom) return;
  const voir = actifAffiche === true && cssPret;
  dom.bouton.classList.toggle('cache', !voir);
  dom.banniere.classList.toggle('cache', !voir);
  // accueil A : la carte d'event (#placeEvent) se montre seulement quand elle a quelque chose à montrer
  const place = dom.banniere.parentElement;
  if (place && place.id === 'placeEvent') place.classList.toggle('cache', !place.querySelector(':scope > :not(.cache)'));
  if (voir) majBanniere();
}
function image(fichier, { classe = '', l = 64, h = 64, alt = '', secours = '' } = {}) {
  const i = document.createElement('img');
  i.src = urlNA(fichier); i.width = l; i.height = h; i.alt = alt; i.draggable = false; i.decoding = 'async';
  if (classe) i.className = classe;
  i.onerror = () => { const s = document.createElement('span'); s.className = (classe ? classe + ' ' : '') + 'secours-na'; s.textContent = secours || alt; i.replaceWith(s); };
  return i;
}

// ---------- Les éléments de l'accueil ----------
function construire() {
  if (dom) return dom;
  // bouton 🎆 à côté de la boîte de cadeaux
  const bouton = document.createElement('button');
  bouton.id = 'btnNouvelAn';
  bouton.type = 'button';
  bouton.className = 'petit bouton-nouvel-an cache';
  bouton.title = 'Nouvel An 2027';
  bouton.setAttribute('aria-label', 'Nouvel An 2027 : la fenêtre de l\'event');
  const pastille = document.createElement('span');
  pastille.className = 'pastille-nouvel-an cache';
  bouton.append(image('icone_nouvel_an.svg', { alt: '', secours: '🎆' }), pastille);
  const boite = $('#btnBoite');
  if (boite && boite.parentNode) boite.parentNode.insertBefore(bouton, boite);
  else ($('.droite-entete') || $('#menu') || document.body).append(bouton);
  bouton.onclick = () => { ctx.son?.('clic'); ouvrirNouvelAn(); };

  // bandeau : accueil A = la carte d'event en haut de la colonne de gauche (#placeEvent) ; sinon en haut de la scène du
  // personnage (comme avant)
  const place = $('#placeEvent');
  const banniere = document.createElement('button');
  banniere.id = 'nouvelAnBanniere';
  banniere.type = 'button';
  banniere.className = 'banniere-nouvel-an cache';
  banniere.setAttribute('aria-label', 'Nouvel An 2027 : ouvrir la fenêtre de l\'event');
  const pic = document.createElement('picture');
  const source = document.createElement('source');
  // (accueil A : la colonne a toujours la même largeur, le grand bandeau y tient ; seul le téléphone debout, où la carte
  // prend toute la largeur en une petite ligne, prend celui du téléphone)
  source.media = place ? '(max-width: 600px) and (orientation: portrait)' : '(max-width: 640px), (max-height: 520px)';
  source.srcset = urlNA('banniere_nouvel_an_mobile.svg');
  const img = document.createElement('img');
  img.className = 'banniere-nouvel-an-img'; img.src = urlNA('banniere_nouvel_an.svg'); img.width = 1600; img.height = 400; img.alt = 'Nouvel An 2027'; img.draggable = false;
  img.onerror = () => banniere.classList.add('sans-image'); // secours : le titre écrit
  pic.append(source, img);
  const secours = document.createElement('span'); secours.className = 'titre-nouvel-an-secours'; secours.textContent = 'NOUVEL AN 2027';
  const compte = document.createElement('span'); compte.className = 'compte-banniere-na';
  const compteDebut = document.createElement('span'); compteDebut.className = 'debut';
  const compteLong = document.createElement('b'); compteLong.className = 'long';
  const compteCourt = document.createElement('b'); compteCourt.className = 'court';
  compte.append(compteDebut, compteLong, compteCourt);
  const phrase = document.createElement('span'); phrase.className = 'phrase-nouvel-an';
  const pastilleBanniere = document.createElement('span'); pastilleBanniere.className = 'pastille-nouvel-an pastille-banniere-na cache';
  banniere.append(pic, secours, compte, phrase, pastilleBanniere);
  const scene = $('#sceneJouer');
  if (place) place.append(banniere);
  else if (scene) scene.prepend(banniere); else $('#pageJouer')?.prepend(banniere);
  banniere.onclick = () => { ctx.son?.('clic'); ouvrirNouvelAn(); };

  // calque du compte à rebours (10 dernières secondes) et écran « Bonne année 2027 ! »
  const calque = document.createElement('div');
  calque.id = 'compteNouvelAn';
  calque.className = 'compte-nouvel-an cache';
  calque.setAttribute('aria-hidden', 'true');
  const chiffres = document.createElement('div'); chiffres.className = 'chiffres-na';
  calque.append(chiffres);
  const bonne = document.createElement('div');
  bonne.id = 'bonneAnneeNouvelAn';
  bonne.className = 'bonne-annee-nouvel-an cache';
  bonne.setAttribute('role', 'status');
  bonne.append(image('bonne_annee_2027.svg', { classe: 'bonne-annee-img', l: 1200, h: 400, alt: 'Bonne année 2027 !', secours: 'BONNE ANNÉE 2027 !' }));
  document.body.append(calque, bonne);

  dom = { bouton, pastille, pastilleBanniere, banniere, compteDebut, compteLong, compteCourt, phrase, calque, chiffres, bonne, fenetre: null, chiffreAffiche: null };
  return dom;
}

// ---------- Le bandeau (chaque seconde) ----------
function majBanniere(t = heureServeur()) {
  if (!dom || dom.banniere.classList.contains('cache')) return;
  const ph = phaseNouvelAn(t), c = compteARebours(t);
  dom.banniere.classList.toggle('apres-minuit-na', !c); // (pas « passe » : c'est la classe du Passe Royal, passe.css)
  if (c && ph !== 'spectacle' && ph !== 'apres') {
    maj(dom.compteDebut, c.total <= N.dureeCompte ? '🕛 ' : '🕛 Minuit dans ');
    maj(dom.compteLong, texteCompte(t));
    maj(dom.compteCourt, c.total <= N.dureeCompte ? String(c.total) : c.jours ? `${c.jours} j ${d2(c.heures)}:${d2(c.minutes)}` : `${d2(c.heures)}:${d2(c.minutes)}:${d2(c.secondes)}`);
  } else if (Number.isFinite(t)) {
    maj(dom.compteDebut, '🎆 Bonne année 2027 !'); maj(dom.compteLong, ''); maj(dom.compteCourt, '');
  } else {
    maj(dom.compteDebut, '🎆 La Nuit des Étincelles'); maj(dom.compteLong, ''); maj(dom.compteCourt, '');
  }
  maj(dom.phrase, phraseBanniere(t, ph));
}
function phraseBanniere(t, ph) {
  if (!Number.isFinite(t)) return 'Le grand feu d\'artifice, c\'est à minuit pile !';
  if (ph === 'compte') return 'Prépare-toi… le feu va partir !';
  if (ph === 'spectacle') return 'Lève les yeux : le grand feu a commencé !';
  if (t < N.minuit) return t < N.minuit - 3600 ? 'Le grand feu d\'artifice, c\'est à minuit pile, pour tout le monde en même temps !' : 'Plus qu\'une heure avant le grand feu !';
  if (!feu.vu && revoirPossible(t) && t < N.minuit + 6 * 3600) return 'Tu as raté le feu ? Revoir le feu de minuit';
  const r = resolutionsRecuperees(), bouts = [];
  if (r !== null) bouts.push(`Résolutions ${r}/${RESOLUTIONS_APERCU.length}`);
  if (t <= N.fin) bouts.push('Fin dans ' + texteDuree(N.fin + 1 - t));
  return bouts.join(' · ') || 'Bonne année sur l\'île !';
}
function majPastille() {
  if (!dom) return;
  const n = resolutionsTenues();
  for (const p of [dom.pastille, dom.pastilleBanniere]) { maj(p, n > 9 ? '9+' : String(n)); p.classList.toggle('cache', !n); }
  dom.bouton.title = n ? `Nouvel An 2027 : ${n} résolution${n > 1 ? 's' : ''} à récupérer !` : 'Nouvel An 2027';
}

// ---------- La fenêtre « Nouvel An 2027 » ----------
let ongletOuvert = 'soir';
const fenetreOuverte = () => !!(dom && dom.fenetre && !dom.fenetre.classList.contains('cache'));
function construireFenetre() {
  if (dom.fenetre) return dom.fenetre;
  const f = document.createElement('div');
  f.id = 'fenetreNouvelAn';
  f.className = 'ecran cache fenetre-menu fenetre-nouvel-an';
  f.setAttribute('role', 'dialog');
  f.setAttribute('aria-labelledby', 'titreNouvelAn2027');
  f.innerHTML = `
  <div class="boite boite-nouvel-an">
    <div class="tete-na">
      <img class="logo-na" src="${urlNA('logo_nouvel_an_2027.svg')}" width="720" height="283" alt="" draggable="false">
      <div class="titres-na"><h2 id="titreNouvelAn2027">Nouvel An 2027</h2><p class="petit-texte">La Nuit des Étincelles · du 30 décembre au 3 janvier</p></div>
    </div>
    <div class="onglets-na" role="tablist">
      <button type="button" role="tab" data-onglet="soir">🎆 Ce soir</button>
      <button type="button" role="tab" data-onglet="cadeaux">🎁 Cadeaux</button>
      <button type="button" role="tab" data-onglet="resolutions">🎯 Résolutions <span class="pastille-onglet-na cache"></span></button>
    </div>
    <section class="panneau-na" data-panneau="soir">
      <p class="compte-fenetre-na"><span class="debut"></span><b></b></p>
      <ul class="horaires-na">
        <li>🎆 <b>Le grand feu d'artifice</b> : le 31 décembre à minuit pile, pour tout le monde en même temps.</li>
        <li>✨ <b>Des petits feux</b> : le 1<sup>er</sup> janvier de 0 h 02 à 1 h, puis le soir du 1<sup>er</sup> au 3 janvier, de 17 h 30 à 23 h 30.</li>
        <li>🎁 <b>Cadeaux et résolutions</b> : jusqu'au dimanche 10 janvier.</li>
      </ul>
      <button type="button" class="gros violet revoir-na cache">🎆 Revoir le feu de minuit</button>
      <div class="pref-na"><span>Feux d'artifice en partie :</span>
        <div class="choix-pref-na" role="radiogroup" aria-label="Feux d'artifice en partie">
          ${Object.entries(PREFS_FEUX).map(([k, v]) => `<button type="button" role="radio" data-pref="${k}">${v}</button>`).join('')}
        </div>
        <p class="petit-texte">À l'accueil, tu vois toujours le feu. En partie, il est loin dans le ciel et ne cache rien.</p>
      </div>
    </section>
    <section class="panneau-na cache" data-panneau="cadeaux">
      <p class="petit-texte">Deux cadeaux pour tout le monde : ils arrivent dans ta boîte de cadeaux 🎁.</p>
      <div class="cadeaux-na"></div>
    </section>
    <section class="panneau-na cache" data-panneau="resolutions">
      <p class="petit-texte">Seules les parties de plus d'une minute comptent (pas l'entraînement).</p>
      <div class="resolutions-na"></div>
      <p class="petit-texte info-resolutions-na"></p>
    </section>
    <p class="msg-na petit-texte cache" role="status"></p>
    <div class="boutons-cadeau">
      <button type="button" class="gros jaune boutique-na">🛒 Boutique du Nouvel An</button>
      <button type="button" class="petit fermer-na">✔ Fermer</button>
    </div>
  </div>`;
  document.body.append(f);
  dom.fenetre = f;
  const logo = f.querySelector('.logo-na');
  logo.onerror = () => logo.remove();
  for (const b of f.querySelectorAll('[data-onglet]')) b.onclick = () => { ctx.son?.('clic'); montrerOnglet(b.dataset.onglet); };
  for (const b of f.querySelectorAll('[data-pref]')) b.onclick = () => { ctx.son?.('clic'); reglerPrefFeux(b.dataset.pref); };
  f.querySelector('.fermer-na').onclick = () => fermerNouvelAn();
  f.addEventListener('pointerdown', e => { if (e.target === f) fermerNouvelAn(); });
  f.addEventListener('keydown', e => { if (e.key === 'Escape') fermerNouvelAn(); });
  f.querySelector('.revoir-na').onclick = () => { fermerNouvelAn(); revoirFeuDeMinuit(); };
  f.querySelector('.boutique-na').onclick = () => {
    fermerNouvelAn();
    ctx.son?.('clic');
    try { ctx.menus?.montrerPage?.('boutique'); } catch (e) { /* menus pas prêts */ }
    setTimeout(() => ($('#titreNouvelAn') || $('#grilleNouvelAn'))?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 120);
  };
  // clics dans les listes (cartes refaites à chaque mise à jour)
  f.querySelector('.resolutions-na').addEventListener('click', e => {
    const b = e.target.closest('[data-recuperer]');
    if (b && !b.disabled) reclamerResolution(b.dataset.recuperer);
  });
  f.querySelector('.cadeaux-na').addEventListener('click', e => {
    if (e.target.closest('[data-boite]')) { fermerNouvelAn(); $('#btnBoite')?.click(); }
  });
  return f;
}
function montrerOnglet(nom) {
  if (!dom.fenetre) return;
  ongletOuvert = ['soir', 'cadeaux', 'resolutions'].includes(nom) ? nom : 'soir';
  for (const b of dom.fenetre.querySelectorAll('[data-onglet]')) { const a = b.dataset.onglet === ongletOuvert; b.classList.toggle('actif', a); b.setAttribute('aria-selected', a ? 'true' : 'false'); }
  for (const p of dom.fenetre.querySelectorAll('[data-panneau]')) p.classList.toggle('cache', p.dataset.panneau !== ongletOuvert);
  majFenetre();
}
export function ouvrirNouvelAn(onglet = null) {
  if (!ctx || actifAffiche !== true) return false;
  construire();
  construireFenetre();
  dom.fenetre.classList.remove('cache');
  sonFete('cotillon', 0.6);
  montrerOnglet(onglet || (resolutionsTenues() ? 'resolutions' : ongletOuvert));
  lireEtat({ silencieux: false });
  dom.fenetre.querySelector('.fermer-na')?.focus?.({ preventScroll: true });
  return true;
}
export function fermerNouvelAn() { if (dom && dom.fenetre) dom.fenetre.classList.add('cache'); }

function majPref() {
  if (!dom || !dom.fenetre) return;
  const p = lirePrefFeux();
  for (const b of dom.fenetre.querySelectorAll('[data-pref]')) { const a = b.dataset.pref === p; b.classList.toggle('actif', a); b.setAttribute('aria-checked', a ? 'true' : 'false'); }
}
function majFenetre() {
  if (!dom || !dom.fenetre) return;
  const f = dom.fenetre, t = heureServeur(), ph = phaseNouvelAn(t);
  // Ce soir
  const cf = f.querySelector('.compte-fenetre-na');
  if (ph === 'avant' || ph === 'compte') { maj(cf.querySelector('.debut'), '🕛 Minuit dans '); maj(cf.querySelector('b'), texteCompte(t) || '…'); }
  else if (ph === 'spectacle') { maj(cf.querySelector('.debut'), '🎆 '); maj(cf.querySelector('b'), 'C\'est le grand feu !'); }
  else if (Number.isFinite(t)) { maj(cf.querySelector('.debut'), '🎆 '); maj(cf.querySelector('b'), 'Bonne année 2027 !'); }
  else { maj(cf.querySelector('.debut'), '📡 '); maj(cf.querySelector('b'), 'Connexion au serveur…'); }
  f.querySelector('.revoir-na').classList.toggle('cache', !revoirPossible(t) || !!feu.revoir);
  majPref();
  // pastille de l'onglet Résolutions
  const n = resolutionsTenues(), po = f.querySelector('.pastille-onglet-na');
  maj(po, String(n)); po.classList.toggle('cache', !n);
  // message (erreur de lecture)
  const msg = f.querySelector('.msg-na');
  maj(msg, erreurEtat && !etatJoueur ? erreurEtat : '');
  msg.classList.toggle('cache', !(erreurEtat && !etatJoueur));
  if (ongletOuvert === 'cadeaux') dessinerCadeaux(t);
  if (ongletOuvert === 'resolutions') dessinerResolutions();
}
const TEXTES_CADEAU = {
  pas_encore: ['🔒', 'Pas encore'], dans_la_boite: ['🎁', 'Dans ta boîte'], ouvert: ['✅', 'Ouvert'], fini: ['⌛', 'Terminé'], bloque: ['⛔', 'Bloqué pour l\'instant'],
};
function dessinerCadeaux(t) {
  const el = dom.fenetre.querySelector('.cadeaux-na');
  const html = CADEAUX_APERCU.map(c => {
    const s = etatJoueur?.cadeaux.find(x => x.nom === c.nom);
    let etat = s && TEXTES_CADEAU[s.etat] ? s.etat : null;
    let texte;
    if (etat) texte = TEXTES_CADEAU[etat];
    else if (Number.isFinite(t) && t < c.dispoLe) { etat = 'pas_encore'; texte = TEXTES_CADEAU.pas_encore; }
    else texte = ['📡', 'Connexion au serveur…'];
    if (etat === 'pas_encore') texte = ['🔒', c.nom === 'minuit' ? 'À minuit pile' : 'Le 30 décembre'];
    const objets = c.objets.map(k => cosmetiqueNouvelAn(k)?.nom || k).join(', ');
    const ouvert = etat === 'ouvert';
    return `<div class="cadeau-na${c.nom === 'minuit' ? ' gros' : ''} etat-${etat || 'inconnu'}">
      <img src="${urlNA(`cadeau_${c.nom}_${ouvert ? 'ouvert' : 'ferme'}.svg`)}" width="160" height="160" alt="" draggable="false" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'secours-na img-cadeau-na',textContent:'🎁'}))">
      <b class="titre-cadeau-na">${esc(c.titre)}</b>
      <span class="contenu-cadeau-na">${nombre(c.pieces)} 🪙 + ${esc(objets)}</span>
      <span class="etat-cadeau-na">${texte[0]} ${esc(texte[1])}</span>
      ${etat === 'dans_la_boite' ? '<button type="button" class="petit vert" data-boite="1">Ouvrir ma boîte</button>' : ''}
    </div>`;
  }).join('');
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
const texteUnite = (n, unite) => (unite === 'secondes' ? `${Math.floor((Number(n) || 0) / 60)} min` : nombre(n));
function dessinerResolutions() {
  const el = dom.fenetre.querySelector('.resolutions-na');
  const liste = etatJoueur && etatJoueur.resolutions.length ? etatJoueur.resolutions : null;
  const html = RESOLUTIONS_APERCU.map(a => {
    const s = liste ? liste.find(x => x.id === a.id) : null;
    const but = Number(s?.but ?? a.but) || 1, fait = Math.min(but, Math.max(0, Number(s?.fait) || 0));
    const etat = s ? s.etat : 'inconnu';
    const pieces = Number(s?.pieces ?? a.pieces) || 0, eclats = Number(s?.eclats ?? a.eclats) || 0;
    const gain = [pieces ? `${nombre(pieces)} 🪙` : '', eclats ? `${nombre(eclats)} 💠` : ''].filter(Boolean).join(' + ');
    const occupe = enCours.has(a.id);
    let action = '';
    if (etat === 'tenue') action = `<button type="button" class="petit vert" data-recuperer="${esc(a.id)}"${occupe ? ' disabled' : ''}>${occupe ? '…' : 'Récupérer'}</button>`;
    else if (etat === 'recuperee') action = '<span class="fait-na">✅ Récupérée</span>';
    return `<div class="resolution-na etat-${esc(etat)}">
      <img src="${urlNA(`resolution_${a.id}.svg`)}" width="96" height="96" alt="" draggable="false" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'secours-na img-resolution-na',textContent:'${a.icone}'}))">
      <div class="texte-resolution-na"><b>${esc(s?.titre || a.titre)}</b><span>${esc(s?.texte || a.texte)}</span>
        <div class="barre-na" role="progressbar" aria-valuemin="0" aria-valuemax="${but}" aria-valuenow="${fait}"><i style="width:${Math.round(fait / but * 100)}%"></i></div>
        <small>${liste ? `${texteUnite(fait, a.unite)} / ${texteUnite(but, a.unite)}` : '…'} · ${gain}</small></div>
      <div class="action-na">${action}</div>
    </div>`;
  }).join('');
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  const info = dom.fenetre.querySelector('.info-resolutions-na');
  let texte = '';
  if (!liste) texte = erreurEtat || '📡 Ta progression s\'affiche quand le serveur répond.';
  else if (Number.isFinite(etatJoueur.parties_comptees)) {
    texte = `Parties comptées : ${nombre(etatJoueur.parties_comptees)}`;
    if (etatJoueur.parties_refusees > 0) texte += ` · pas comptées : ${nombre(etatJoueur.parties_refusees)} (trop courtes, entraînement ou trop d'un coup)`;
  }
  maj(info, texte);
}

// ---------- Le feu d'artifice ----------
// feu.module : null (pas encore demandé), une promesse (en cours), le module, ou false (fichier absent : pas de feu, le reste marche)
const feu = { module: null, moteur: null, grand: null, grandCache: false, grandVisible: 0, vu: false, bouquets: [], tBouquets: NaN, revoir: null,
  revoirDebut: NaN, cadre: null, cadreCote: null, camera: null, enPartie: false, qualite: null, erreur: null, lancesBouquets: 0 };
function chargerFeux() {
  if (feu.module !== null) return feu.module;
  const charger = typeof ctx?.chargerFeux === 'function' ? ctx.chargerFeux : () => import('./nouvel_an_feux.js');
  feu.module = Promise.resolve().then(charger).then(m => {
    if (!m || typeof m.MoteurFeux !== 'function' || typeof m.Spectacle !== 'function') throw new Error('module des feux incomplet');
    feu.module = m;
    return m;
  }).catch(e => {
    console.info('Nouvel An 2027 : pas de feu d\'artifice (js/nouvel_an_feux.js absent ou cassé)', (e && e.message) || e);
    feu.erreur = String((e && e.message) || e);
    feu.module = false;
    return false;
  });
  return feu.module;
}
const moduleFeux = () => (feu.module && typeof feu.module === 'object' && typeof feu.module.then !== 'function' ? feu.module : null);
function qualiteFeu(enPartie, q) {
  const m = moduleFeux();
  let nom = TEST.qualite || (['basse', 'moyenne', 'haute'].includes(q) ? q : ctx?.reglages?.qualite) || 'moyenne';
  if (!['basse', 'moyenne', 'haute'].includes(nom)) nom = 'moyenne';
  // Accueil A (correction du 30 déc. 2026) : dans le lobby, la qualité basse donnait un grand feu trop maigre (quelques
  // gerbes blanches, une fusée sur deux). Le lobby ne dessine pas l'île : le feu y passe en « moyenne » (gerbes de couleur,
  // toutes les fusées), sur le calque à 1 pixel par point en basse (ratioLobby). Le garde-fou du spectacle redescend
  // tout seul d'un cran si l'appareil peine. En partie et sur l'ancien accueil : rien ne change.
  if (!enPartie && feu.lobby && nom === 'basse') nom = 'moyenne';
  return enPartie && m && typeof m.qualiteUnCranPlusBas === 'function' ? m.qualiteUnCranPlusBas(nom) : enPartie ? ({ haute: 'moyenne', moyenne: 'basse' }[nom] || 'basse') : nom;
}
function moteur(enPartie, q) {
  if (feu.moteur) return feu.moteur;
  const m = moduleFeux();
  if (!m) { chargerFeux(); return null; }
  if (!ctx.scene) return null;
  try {
    feu.moteur = new m.MoteurFeux(ctx.scene, { qualite: qualiteFeu(enPartie, q), son: (n, v) => sonFete(n, v), sonsConnus: NOMS_SONS, lumiere: ctx.lumiereFeux });
    feu.qualite = feu.moteur.nomQualite;
  } catch (e) {
    console.warn('Nouvel An 2027 : moteur de feux pas créé', e);
    feu.erreur = String(e && e.message || e);
    feu.module = false;
    feu.moteur = null;
  }
  return feu.moteur;
}
// Le cadre (où le feu se passe), recalculé à chaque fusée : la caméra de l'accueil tourne
function cadreFeu(mode, graine = 0) {
  const m = moduleFeux();
  if (!m) return null;
  if (mode === 'cote') return (feu.cadreCote = m.creerCadre('cote', feu.camera, { centre: { x: 0, z: 0 }, sol: 0, graine, dans: feu.cadreCote }));
  feu.cadre = m.creerCadre(mode, feu.camera, { centre: { x: 0, z: 0 }, sol: 0, dans: feu.cadre });
  if (mode === 'accueil' && feu.cadre) {
    // (accueil A : la fusée qui part est-elle un chiffre de « 2027 » ? le spectacle lance sa fusée n° « prochain »)
    const s = feu.revoir || feu.grand, f = s && Array.isArray(s.programme) ? s.programme[s.prochain] : null;
    if (!(feu.lobby && versLobby(feu.cadre, !!f && f.type === 'chiffre'))) versZoneLibre(feu.cadre);
  }
  return feu.cadre;
}
// À l'accueil, le feu se place au-dessus de la zone libre de la page Jouer (#sceneJouer), pas derrière le panneau du menu
// (téléphone en paysage : le panneau prend la moitié gauche). Page Jouer cachée, ou zone déjà au milieu : rien ne change.
function versZoneLibre(c) {
  try {
    const cam = feu.camera, z = document.getElementById('sceneJouer'), L = innerWidth;
    if (!cam || !z || !(L > 50) || !cam.projectionMatrix || typeof c.origine.clone !== 'function') return;
    const r = z.getBoundingClientRect();
    if (!(r.width > 40 && r.height > 40)) return;
    const cible = (r.left + r.right) / L - 1, demi = r.width / L; // (-1 = bord gauche de l'écran, +1 = bord droit)
    if (Math.abs(cible) < 0.2) return; // (ordinateur : la zone est presque au milieu, le feu reste comme avant)
    const v = (feu.vZone || (feu.vZone = c.origine.clone())).copy(c.origine);
    v.y = c.sol + (c.altitude.bas + c.altitude.haut) / 2;
    v.project(cam);
    if (!Number.isFinite(v.x) || v.z <= -1 || v.z >= 1) return;
    const d = Math.hypot(c.origine.x - cam.position.x, c.origine.z - cam.position.z);
    const w = d * Math.tan((cam.fov || 72) * Math.PI / 360) * (cam.aspect || L / innerHeight); // demi-largeur vue (m), à la distance du feu
    c.origine.addScaledVector(c.droite, (cible - v.x) * w);
    c.ecart = borner(Math.min(c.ecart, demi * w * 0.78 - 20), 30, 160);
    c.echelle = borner(c.ecart / 160, 0.45, 1);
  } catch (e) { /* le cadre reste celui du milieu */ }
}

// ---------- Accueil A : le feu dans le fond du lobby ----------
// Sur l'accueil A, l'île n'est pas dessinée : le feu (les MÊMES particules, vues par la MÊME caméra qui tourne au-dessus
// de l'île) est dessiné dans un calque à lui (#fondLobby > canvas.feux-lobby), derrière le perso et sous les panneaux.
// Le cadre est posé dans la zone libre : entre les deux colonnes (ordinateur, téléphone couché) ou entre la carte du haut et
// les boutons du bas (téléphone debout), sous la barre du haut ; les éclats dans le haut de cette zone (autour de la tête
// du perso et au-dessus), les fusées partent du bas de l'écran (de derrière la scène).
const LOBBY = Object.freeze({
  hautMin: 10,      // px sous la barre du haut (ou sous la carte du haut) : rien au-dessus
  basZone: 0.52,    // les éclats les plus bas : à 52 % de la hauteur de la zone libre
  calmeMax: 30,     // s sans feu (et hors des moments de feux) : le calque est rendu (mémoire de la carte graphique libérée)
  tete: 0.12,       // le haut de la tête du perso (casquette comprise) : 12 % de la hauteur de sa scène (caméra fixe d'apercu.js)
});
const lobby = { zone: null, zoneT: -Infinity, canvas: null, rendu: null, l: 0, h: 0, ratio: 1, qui: null, calme: 0, voile: null,
  opaciteVoile: -1, fete: null, erreur: null, rendus: 0, cree: 0, grandFeu: false };
const DEBOUT_NA = '(max-width: 600px) and (orientation: portrait)'; // (téléphone debout : la même règle que accueil.css et nouvel_an.css)
function surLobbyDom() {
  const f = document.getElementById('fondLobby'), menu = document.getElementById('menu'), page = document.getElementById('pageJouer');
  return !!f && !!menu && !menu.classList.contains('cache') && !!page && !page.classList.contains('cache');
}
// La zone libre de l'accueil A, en px CSS (mesurée au plus 2 fois par seconde : le cadre est demandé à chaque fusée)
function zoneLobby() {
  const t = ms();
  if (lobby.zone && t - lobby.zoneT < 500) return lobby.zone;
  const L = innerWidth, H = innerHeight;
  if (!(L > 50 && H > 50)) return null;
  const ent = document.querySelector('#menu > .entete'), cg = document.querySelector('#pageJouer .col-gauche'), cd = document.querySelector('#pageJouer .col-droite');
  const re = ent && ent.getBoundingClientRect(), rg = cg && cg.getBoundingClientRect(), rd = cd && cd.getBoundingClientRect();
  let haut = re && re.height > 0 ? re.bottom : 0, bas = H, gauche = 0, droite = L;
  // (téléphone debout, pendant le grand feu : la carte du haut s'efface, nouvel_an.css → elle ne compte plus ; la même règle
  // que le CSS, pas l'opacité du moment : elle s'efface en 0,6 s)
  const cgEffacee = !!lobby.grandFeu && typeof matchMedia === 'function' && matchMedia(DEBOUT_NA).matches;
  if ((rg && rg.width > L * 0.6) || (rd && rd.width > L * 0.6)) { // téléphone debout : la carte du haut au-dessus, les boutons en dessous
    if (rg && rg.height > 0 && !cgEffacee) haut = Math.max(haut, rg.bottom);
    if (rd && rd.height > 0) bas = Math.min(bas, rd.top);
  } else {
    if (rg && rg.width > 0) gauche = Math.max(gauche, rg.right);
    if (rd && rd.width > 0) droite = Math.min(droite, rd.left);
  }
  haut += LOBBY.hautMin;
  if (droite - gauche < 80) { gauche = 0; droite = L; } // (écran trop étroit : tout l'écran)
  if (bas - haut < 80) { haut = Math.min(haut, H * 0.2); bas = Math.max(bas, H * 0.8); }
  lobby.zone = { gauche, droite, haut, bas, L, H };
  lobby.zoneT = t;
  return lobby.zone;
}
// L'altitude (m) d'un point au-dessus de l'origine du cadre qui tombe à la hauteur py (px CSS) de l'écran (recherche par
// moitiés : la caméra regarde un peu vers le bas, plus haut = plus haut à l'écran, tant que le point est devant elle)
function altitudePourPx(c, cam, py, H) {
  const cible = 1 - 2 * py / H;
  const v = feu.vAlt || (feu.vAlt = c.origine.clone());
  let bas = -1500, haut = 1200;
  for (let i = 0; i < 28; i++) {
    const m = (bas + haut) / 2;
    v.copy(c.origine); v.y = m; v.project(cam);
    if (v.y < cible) bas = m; else haut = m;
  }
  return (bas + haut) / 2;
}
// Le cadre 'accueil' déplacé dans la zone libre du lobby. Renvoie false (et ne change rien) si ça ne se calcule pas.
// chiffre = la fusée est un chiffre de « 2027 » : il s'écrit AU-DESSUS de la tête du perso (pas derrière elle).
function versLobby(c, chiffre = false) {
  const cam = feu.camera, z = zoneLobby();
  if (!cam || !z || !cam.projectionMatrix || typeof c.origine.clone !== 'function') return false;
  const avant = { o: c.origine.clone(), ecart: c.ecart, echelle: c.echelle, bas: c.altitude.bas, haut: c.altitude.haut, sol: c.sol };
  try {
    cam.updateMatrixWorld(); // (sur l'accueil A, le jeu ne dessine pas l'île : la caméra n'est pas mise à jour ailleurs)
    const { L, H } = z;
    // 1) de côté : le milieu du feu au milieu de la zone libre, largeur limitée à la zone (comme versZoneLibre)
    const cible = (z.gauche + z.droite) / L - 1, demi = (z.droite - z.gauche) / L;
    const v = feu.vZone || (feu.vZone = c.origine.clone());
    v.copy(c.origine); v.y = c.sol + (c.altitude.bas + c.altitude.haut) / 2;
    v.project(cam);
    if (!Number.isFinite(v.x) || v.z <= -1 || v.z >= 1) throw new Error('hors champ');
    const d = Math.hypot(c.origine.x - cam.position.x, c.origine.z - cam.position.z);
    const tanV = Math.tan((cam.fov || 60) * Math.PI / 360);
    const w = d * tanV * (cam.aspect || L / H); // demi-largeur vue (m) à la distance du feu
    c.origine.addScaledVector(c.droite, (cible - v.x) * w);
    c.ecart = borner(demi * w * 0.78 - 20, 24, 160);
    c.echelle = borner(c.ecart / 160, 0.3, 1); // (pas de plancher à 0,45 : « 2027 » ne se chevauche pas sur un écran étroit)
    // 2) en hauteur : les éclats dans le haut de la zone libre (une demi-pivoine de marge sous la barre du haut)
    const pxParM = H / (2 * tanV * Math.max(1, d));
    const marge = Math.max(40 * c.echelle * pxParM, 26 * c.echelle * pxParM + 6); // (rayon d'une pivoine ; moitié d'un chiffre)
    const yHaut = z.haut + marge;
    const yBas = Math.max(yHaut + 30, z.haut + (z.bas - z.haut) * LOBBY.basZone);
    const altHaut = altitudePourPx(c, cam, yHaut, H), altBas = altitudePourPx(c, cam, yBas, H);
    if (!Number.isFinite(altHaut) || !Number.isFinite(altBas) || altHaut < altBas + 5) throw new Error('zone trop petite');
    c.altitude.haut = altHaut; c.altitude.bas = altBas;
    // 3) les fusées montent du bas de l'écran (de derrière la scène du perso)
    const sol = altitudePourPx(c, cam, H + 12, H);
    c.sol = Math.min(Number.isFinite(sol) ? sol : c.sol, altBas - 30);
    c.origine.y = c.sol;
    // 4) un chiffre de « 2027 » : entre la barre du haut (ou la carte du haut) et la tête du perso, plus petit s'il le faut,
    // et au-dessus du perso de côté (sans sortir de la zone libre). Place trop petite : il reste comme les éclats.
    const rs = chiffre ? document.getElementById('sceneJouer')?.getBoundingClientRect() : null;
    if (rs && rs.width > 80 && rs.height > 80) {
      const yTop = z.haut - LOBBY.hautMin + 8, yBot = rs.top + rs.height * LOBBY.tete - 4, dispo = yBot - yTop;
      const altC = dispo >= 16 ? altitudePourPx(c, cam, (yTop + yBot) / 2, H) : NaN;
      if (Number.isFinite(altC) && altC > c.sol + 30) {
        // (un chiffre fait 52 m × échelle de haut, debout : sa hauteur à l'écran pour l'échelle 1, mesurée avec la caméra ;
        // + 6 px pour l'épaisseur des points)
        v.copy(c.origine); v.y = altC + 26; v.project(cam); const yh = v.y;
        v.copy(c.origine); v.y = altC - 26; v.project(cam);
        const pxUn = (yh - v.y) * H / 2;
        const ech = borner(Math.min(c.echelle, pxUn > 1 ? (dispo - 6) / pxUn : c.echelle), 0.3, 1);
        c.ecart *= ech / c.echelle; c.echelle = ech; // (les chiffres plus petits se rapprochent d'autant : « 2027 » garde sa forme)
        c.altitude.haut = c.altitude.bas = altC;
        const demi4 = (0.36 * c.ecart + 16 * c.echelle) * pxParM; // (px : du milieu de « 2027 » au bord du dernier chiffre)
        const xc = z.droite - z.gauche > 2 * demi4 ? borner((rs.left + rs.right) / 2, z.gauche + demi4, z.droite - demi4) : (z.gauche + z.droite) / 2;
        v.copy(c.origine); v.y = altC; v.project(cam);
        if (Number.isFinite(v.x)) c.origine.addScaledVector(c.droite, (2 * xc / L - 1 - v.x) * w);
      }
    }
    c.lobby = true;
    return true;
  } catch (e) {
    c.origine.copy(avant.o); c.ecart = avant.ecart; c.echelle = avant.echelle; c.altitude.bas = avant.bas; c.altitude.haut = avant.haut; c.sol = avant.sol;
    c.lobby = false;
    return false;
  }
}

// Le calque du feu (un petit moteur de dessin à lui, créé une minute avant le feu et rendu après 30 s de calme)
const ratioLobby = q => Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, q === 'haute' ? 1.5 : q === 'basse' ? 1 : 1.25);
function tailleLobby(q) {
  const f = document.getElementById('fondLobby');
  const l = Math.max(1, Math.round((f && f.clientWidth) || innerWidth)), h = Math.max(1, Math.round((f && f.clientHeight) || innerHeight));
  const r = ratioLobby(TEST.qualite || q || ctx?.reglages?.qualite);
  return { l, h, r, px: Math.max(1, Math.round(h * r)) };
}
function creerRenduLobby(q) {
  if (lobby.rendu) return lobby.rendu;
  if (lobby.erreur) return null;
  const f = document.getElementById('fondLobby');
  if (!f) return null;
  try {
    const c = document.createElement('canvas');
    c.className = 'feux-lobby';
    c.setAttribute('aria-hidden', 'true');
    c.style.visibility = 'hidden';
    f.append(c);
    const r = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false });
    r.setClearColor(0x000000, 1); // (noir + « screen » dans le CSS : le noir ne se voit pas, la lumière s'ajoute au fond)
    lobby.canvas = c; lobby.rendu = r; lobby.l = 0; lobby.h = 0; lobby.qui = null; lobby.calme = 0; lobby.cree++;
    regleTailleLobby(q);
    // le matériau du feu préparé tout de suite (pas d'à-coup à la première fusée)
    const pts = feu.moteur && feu.moteur.points;
    if (pts && feu.camera) { const vis = pts.visible; pts.visible = true; try { r.compile(pts, feu.camera); } catch (e) { /* préparé à la première image */ } pts.visible = vis; }
    return r;
  } catch (e) {
    console.info('Nouvel An 2027 : pas de calque du feu dans le lobby', (e && e.message) || e);
    lobby.erreur = String((e && e.message) || e);
    libererLobby();
    return null;
  }
}
function regleTailleLobby(q) {
  if (!lobby.rendu) return;
  const t = tailleLobby(q);
  if (t.l === lobby.l && t.h === lobby.h && t.r === lobby.ratio) return;
  lobby.l = t.l; lobby.h = t.h; lobby.ratio = t.r;
  lobby.rendu.setPixelRatio(t.r);
  lobby.rendu.setSize(t.l, t.h, false);
}
function libererLobby() {
  if (lobby.rendu) { try { lobby.rendu.dispose(); lobby.rendu.forceContextLoss(); } catch (e) { /* rien */ } }
  if (lobby.canvas) lobby.canvas.remove();
  lobby.rendu = null; lobby.canvas = null; lobby.l = 0; lobby.h = 0; lobby.qui = null; lobby.calme = 0;
}
// La touche de fête du lobby (CSS seulement) : un voile qui assombrit le ciel pendant les feux, une guirlande d'ampoules et
// quelques étincelles qui scintillent. Rien de 3D, rien de téléchargé (nouvel_an.css est déjà là).
function decorerLobby(oui) {
  const f = document.getElementById('fondLobby');
  if (!f) return;
  f.classList.toggle('fete-nouvel-an', !!oui);
  if (!oui) {
    for (const el of [lobby.voile, lobby.fete]) if (el) el.remove();
    lobby.voile = null; lobby.fete = null; lobby.opaciteVoile = -1;
    marquerGrandFeu(false);
    libererLobby();
    return;
  }
  if (!lobby.voile) {
    lobby.voile = document.createElement('div');
    lobby.voile.className = 'voile-nouvel-an';
    lobby.voile.style.opacity = '0';
    f.append(lobby.voile);
  }
  if (!lobby.fete) {
    const fete = document.createElement('div');
    fete.className = 'fete-lobby-na';
    // deux festons de guirlande (0 → 50 %, 50 → 100 %), 9 ampoules chacun ; quelques étincelles dans le ciel
    const COUL = ['#ffd23f', '#fff6d8', '#ff4f9a', '#3fe0ff'];
    let html = '<svg class="fil-na" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">'
      + '<path d="M0 6 Q250 86 500 6 Q750 86 1000 6" fill="none" stroke="rgba(255,236,170,.55)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>';
    let n = 0;
    for (const debut of [0, 0.5]) {
      for (let i = 1; i <= 9; i++) {
        const x = i / 10, y = 6 + 160 * x * (1 - x); // (sur le fil : la courbe « Q » du chemin SVG, creux de 40 au milieu)
        html += `<i class="ampoule-na" style="left:${((debut + x * 0.5) * 100).toFixed(2)}%;top:${y.toFixed(1)}%;--c:${COUL[n % COUL.length]};--r:${(-(n * 0.37) % 2.4).toFixed(2)}s"></i>`;
        n++;
      }
    }
    for (let i = 0; i < 10; i++) {
      const h = hacherEtincelle(i);
      html += `<b class="etincelle-na" style="left:${(6 + (h % 880) / 10).toFixed(1)}%;top:${(14 + ((h >>> 10) % 300) / 10).toFixed(1)}%;--d:${(2.2 + ((h >>> 20) % 18) / 10).toFixed(1)}s;--r:${(-((h >>> 5) % 30) / 10).toFixed(1)}s"></b>`;
    }
    fete.innerHTML = html;
    f.append(fete);
    lobby.fete = fete;
  }
  // (ordre dans #fondLobby : aurore, rayons, lucioles, voile, guirlande, calque du feu)
  if (lobby.canvas) f.append(lobby.canvas);
}
// #menu.grand-feu-na pendant le grand feu vu dans le lobby (nouvel_an.css : téléphone debout, la carte du haut s'efface)
function marquerGrandFeu(oui) {
  if (lobby.grandFeu === oui) return;
  lobby.grandFeu = oui;
  document.getElementById('menu')?.classList.toggle('grand-feu-na', oui);
  lobby.zoneT = -Infinity; // (la zone libre change : mesurée de nouveau)
}
const hacherEtincelle = i => { let h = Math.imul(i + 0x2027, 0x9e3779b1) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b) >>> 0; return (h ^ (h >>> 13)) >>> 0; };

// Chaque image (fin de majNouvelAn) : voile du ciel, et le feu dessiné dans le calque du lobby quand on est sur l'accueil A
function majLobby(dt, o) {
  const mo = feu.moteur, pts = mo && !mo.detruit ? mo.points : null;
  const ici = !!feu.lobby;
  marquerGrandFeu(ici && !!feu.grandFenetre);
  // voile : le ciel du lobby s'assombrit pendant les feux (comme le ciel de fête de l'île)
  if (lobby.voile) {
    const n = ici ? Math.round(nuitAccueilNouvelAn() * 50) / 50 : 0;
    if (n !== lobby.opaciteVoile) { lobby.opaciteVoile = n; lobby.voile.style.opacity = String(Math.round(n * 0.82 * 100) / 100); }
  }
  // qui dessine les particules : le lobby ou le jeu. Au changement, tout le tampon est renvoyé à la carte graphique de celui
  // qui reprend (chacun a sa copie : sans ça, celle qui n'a pas servi garderait de vieilles particules)
  const qui = ici ? 'lobby' : 'jeu';
  if (pts && qui !== lobby.qui && mo.tampon) { mo.tampon.clearUpdateRanges(); mo.tampon.needsUpdate = true; }
  lobby.qui = qui;
  // le calque existe une minute avant le grand feu, pendant les petits feux, « Revoir » et tant que des particules vivent
  const besoin = ici && !!pts && (feu.fenetreFeux || pts.visible);
  if (besoin && !lobby.rendu) creerRenduLobby(o.qualite);
  if (!lobby.rendu) return;
  if (besoin) lobby.calme = 0; else lobby.calme += Math.max(0, dt || 0);
  if (!ici || lobby.calme > LOBBY.calmeMax || !pts) { if (lobby.calme > LOBBY.calmeMax || !pts || !actifAffiche) libererLobby(); else lobby.canvas.style.visibility = 'hidden'; return; }
  const voir = pts.visible;
  if (lobby.canvas.style.visibility !== (voir ? 'visible' : 'hidden')) lobby.canvas.style.visibility = voir ? 'visible' : 'hidden';
  if (!voir) return;
  regleTailleLobby(o.qualite);
  try {
    lobby.rendu.render(pts, feu.camera);
    lobby.rendus++;
  } catch (e) {
    console.warn('Nouvel An 2027 : le calque du feu du lobby a planté', e);
    lobby.erreur = String((e && e.message) || e);
    libererLobby();
  }
}
function arreterFeux(detruire = false) {
  for (const s of [feu.grand, feu.revoir, ...feu.bouquets]) if (s) { try { s.arreter(); } catch (e) { /* rien */ } }
  feu.grand = null; feu.revoir = null; feu.bouquets = []; feu.tBouquets = NaN; feu.grandCache = false; feu.revoirDebut = NaN;
  if (detruire && feu.moteur) { try { feu.moteur.dispose(); } catch (e) { /* rien */ } feu.moteur = null; }
}
const revoirPossible = t => Number.isFinite(t) && nouvelAnActif(t) && t >= N.minuit + N.dureeSpectacle && feu.module !== false && !!ctx?.scene;

// Accueil seulement, après le grand feu : rejoue le programme de minuit en local (à l'heure du serveur + 1,5 s)
export function revoirFeuDeMinuit() {
  const t = heureServeur();
  if (!ctx || !revoirPossible(t) || feu.enPartie || feu.revoir) return false;
  const m = moduleFeux();
  if (!m) { chargerFeux().then(ok => { if (ok) revoirFeuDeMinuit(); }); return true; }
  const mo = moteur(false, null);
  if (!mo) return false;
  for (const b of feu.bouquets) b.arreter();
  feu.bouquets = [];
  feu.revoir = new m.Spectacle(mo, m.programmeMinuit(), t + 1.5, () => cadreFeu('accueil'));
  feu.revoirDebut = t;
  sonFete('confettis', 0.5);
  return true;
}

function majFeux(t, ph, actif, enPartie, o) {
  feu.fenetreFeux = false; feu.grandFenetre = false;
  if (!actif || !Number.isFinite(t) || !ctx.scene || feu.module === false) { if (feu.moteur || feu.grand) arreterFeux(!actif); return; }
  const pref = lirePrefFeux();
  const voirMinuit = !enPartie || pref !== 'aucun';
  const voirPetits = (!enPartie || pref === 'tous') && !(enPartie && typeof ctx.matchTournoi === 'function' && ctx.matchTournoi());
  // (le moteur est prêt une minute avant minuit : le fichier des feux a le temps d'arriver)
  const tempsGrand = t >= N.minuit - 60 && t < N.minuit + N.dureeSpectacle + 30 && ph !== 'eteint' && ph !== 'fini';
  const petits = ph === 'apres' && !feu.revoir && fenetresPetitsFeux().some(([a, b]) => t >= a - 8 && t < b + 10);
  feu.fenetreFeux = tempsGrand || (petits && voirPetits) || !!feu.revoir || feu.bouquets.length > 0; // (accueil A : le calque du lobby est prêt)
  // (accueil A, téléphone debout : du coup de minuit aux dernières fusées, et pendant « Revoir », la carte du haut s'efface)
  feu.grandFenetre = (tempsGrand && t >= N.minuit && t < N.minuit + N.dureeSpectacle + 6) || !!feu.revoir;
  if (!tempsGrand && !petits && !feu.revoir && !feu.bouquets.length) {
    if (feu.moteur) feu.moteur.maj(t, feu.camera, hauteurImage(o), soirFeux(enPartie, o)); // (les dernières particules s'éteignent)
    return;
  }
  const mo = moteur(enPartie, o.qualite);
  if (!mo) return; // (module en cours de chargement)
  const m = moduleFeux();
  // qualité : celle du joueur à l'accueil, un cran plus bas en partie ; changée seulement quand rien ne vit (pas de trou)
  const q = qualiteFeu(enPartie, o.qualite);
  if (q !== feu.qualite && !(mo.derniereMort > t)) { mo.reglerQualite(q); feu.qualite = q; }
  // le grand feu de minuit
  if (tempsGrand && !feu.grand && t < N.minuit + N.dureeSpectacle) {
    feu.grand = new m.Spectacle(mo, m.programmeMinuit(), N.minuit, () => cadreFeu(feu.enPartie ? 'partie' : 'accueil'));
    feu.grandVisible = 0;
  }
  if (feu.grand) {
    if (voirMinuit) {
      const avant = feu.grand.etat;
      const e = feu.grand.maj(t, feu.camera);
      feu.grandCache = false;
      if (e === 'en_cours' && avant === 'en_cours') { feu.grandVisible += Math.min(0.5, o.dt || 0); if (feu.grandVisible > 20) feu.vu = true; }
      if (e === 'fini') feu.grand = null;
    } else {
      if (!feu.grandCache) { feu.grandCache = true; mo.vider(); }
      if (t >= N.minuit + N.dureeSpectacle + 5) feu.grand = null;
    }
  }
  // « Revoir le feu de minuit » (accueil seulement)
  if (feu.revoir) {
    if (enPartie) { feu.revoir.arreter(); feu.revoir = null; feu.revoirDebut = NaN; }
    else if (feu.revoir.maj(t, feu.camera) === 'fini') { feu.revoir = null; feu.vu = true; }
  }
  // petits feux du soir : les bouquets prévus pour tout le monde (petitsFeuxEntre), lancés à leur heure
  if (petits && voirPetits) {
    const de = Math.max(Number.isFinite(feu.tBouquets) ? feu.tBouquets : -Infinity, t - 8);
    if (t > de) {
      for (const b of petitsFeuxEntre(de, t)) {
        const fusees = enPartie ? Math.max(2, b.fusees - 2) : b.fusees;
        const g = b.graine;
        feu.bouquets.push(new m.Spectacle(mo, m.programmeBouquet(g, fusees), b.t, () => cadreFeu(feu.enPartie ? 'cote' : 'accueil', g)));
        feu.lancesBouquets++;
      }
      feu.tBouquets = t;
    }
  } else if (feu.bouquets.length && !voirPetits) {
    for (const b of feu.bouquets) b.arreter();
    feu.bouquets = [];
  }
  if (!petits || !voirPetits) feu.tBouquets = NaN;
  if (feu.bouquets.length) feu.bouquets = feu.bouquets.filter(b => b.maj(t, feu.camera) !== 'fini');
  mo.maj(t, feu.camera, hauteurImage(o), soirFeux(enPartie, o));
}
function hauteurImage(o) {
  if (feu.lobby) return tailleLobby(o && o.qualite).px; // (accueil A : la hauteur du calque du lobby, en pixels)
  if (o && o.hauteurPx > 0) return o.hauteurPx;
  const c = ctx?.renderer?.domElement;
  if (c && c.height > 0) return c.height;
  return (typeof innerHeight === 'number' ? innerHeight : 800) * Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 1.5);
}
// (accueil A : le fond du lobby est toujours un ciel de nuit, le feu y garde ses couleurs de nuit)
const soirFeux = (enPartie, o) => (enPartie ? borner(Number(o.soir) || 0, 0, 1) : feu.lobby ? 1 : Math.max(nuitAccueilNouvelAn(), 0));

// ---------- Ciel de fête de l'accueil (plan § 7) ----------
// 0,9 pendant le grand feu (montée de T0 − 60 à T0 − 45, descente en 20 s après la fin), 0,6 pendant les petits feux du
// soir (montée / descente en 10 s ; juste après le grand feu, les petits feux prennent le relais sans trou), 0 sinon.
const montee = (t, a, d) => borner((t - a) / d, 0, 1);
export function cielDeFeteNouvelAn(t) {
  if (!Number.isFinite(t) || !nouvelAnActif(t)) return 0;
  const M = N.minuit, fin = M + N.dureeSpectacle;
  let n = 0;
  if (t >= M - 60 && t < fin + 20) n = 0.9 * Math.min(montee(t, M - 60, 15), 1 - montee(t, fin, 20));
  for (const [a, b] of fenetresPetitsFeux()) {
    const relais = a <= fin + 30; // (la fenêtre de 00:02 : pas de montée, elle suit le grand feu)
    const debut = relais ? fin : a;
    if (t >= debut && t < b) n = Math.max(n, 0.6 * Math.min(relais ? 1 : montee(t, a, 10), 1 - montee(t, b - 10, 10)));
  }
  return n;
}
export function nuitAccueilNouvelAn() {
  if (!ctx || actifAffiche !== true) return 0;
  const t = heureServeur();
  let n = cielDeFeteNouvelAn(t);
  if (feu.revoir && Number.isFinite(feu.revoirDebut)) n = Math.max(n, 0.9 * montee(t, feu.revoirDebut - 1, 3));
  return n;
}

// ---------- Le compte à rebours des 10 dernières secondes et « Bonne année 2027 ! » ----------
const cinematique = () => document.body.classList.contains('cinematique');
function chiffresDe(n) {
  const el = dom.chiffres;
  el.textContent = '';
  for (const c of String(n)) el.append(image(`chiffre_${c}.svg`, { classe: 'chiffre-na', l: 120, h: 160, alt: c, secours: c }));
  el.setAttribute('data-n', String(n));
}
function majCompte(t, ph, enPartie) {
  if (!dom) return;
  const c = ph === 'compte' ? compteARebours(t) : null;
  const voir = !!c && c.total <= N.dureeCompte && !cinematique() && actifAffiche === true;
  dom.calque.classList.toggle('cache', !voir);
  dom.calque.classList.toggle('en-partie', !!enPartie);
  if (!voir) { if (!c) dom.chiffreAffiche = null; return; }
  if (dom.chiffreAffiche !== c.total) {
    const premier = dom.chiffreAffiche === null;
    dom.chiffreAffiche = c.total;
    chiffresDe(c.total);
    dom.calque.classList.remove('tic'); void dom.calque.offsetWidth; dom.calque.classList.add('tic');
    if (!premier || c.total === N.dureeCompte) sonFete('compte_tic', c.total <= 3 ? 1 : 0.6);
    majBanniere(); // (le petit compte du bandeau change en même temps que le gros chiffre)
  }
}
const bonneAnnee = { vue: false, debut: -Infinity, duree: 0, enPartie: false, confettis: null };
function majBonneAnnee(t, ph, enPartie, dt) {
  if (!dom) return;
  // une seule fois par page, dans la première minute de 2027 (arrivée en retard : tout de suite)
  if (!bonneAnnee.vue && actifAffiche === true && ph === 'spectacle' && t >= N.minuit && t < N.minuit + 60) {
    bonneAnnee.vue = true;
    bonneAnnee.debut = ms();
    bonneAnnee.enPartie = !!enPartie;
    bonneAnnee.duree = enPartie ? 3000 : 5000;
    dom.bonne.classList.remove('cache', 'retrecit');
    dom.bonne.classList.toggle('en-partie', !!enPartie);
    sonFete('bonne_annee', 0.8);
    sonFete('confettis', 0.6);
    majBanniere(t);
    if (!enPartie && !mouvementReduit()) {
      const basse = (TEST.qualite || ctx.reglages?.qualite) === 'basse';
      bonneAnnee.confettis = new Confettis($('#menu') && !$('#menu').classList.contains('cache') ? $('#menu') : document.body, basse ? 120 : 300);
    }
  }
  if (bonneAnnee.debut > -Infinity) {
    const age = ms() - bonneAnnee.debut;
    if (age > bonneAnnee.duree - 700 && !bonneAnnee.enPartie && !dom.bonne.classList.contains('retrecit')) {
      // (il rejoint le bandeau : accueil A, la carte d'event en haut à gauche ; sinon en haut au milieu)
      const r = !dom.banniere.classList.contains('cache') ? dom.banniere.getBoundingClientRect() : null;
      if (r && r.width > 0 && r.height > 0) {
        dom.bonne.style.setProperty('--x-retrecit', Math.round(r.left + r.width / 2) + 'px');
        dom.bonne.style.setProperty('--y-retrecit', Math.round(r.top + r.height / 2) + 'px');
      } else { dom.bonne.style.removeProperty('--x-retrecit'); dom.bonne.style.removeProperty('--y-retrecit'); }
      dom.bonne.classList.add('retrecit');
    }
    if (age > bonneAnnee.duree || cinematique()) { dom.bonne.classList.add('cache'); bonneAnnee.debut = -Infinity; }
  }
  if (bonneAnnee.confettis && !bonneAnnee.confettis.maj(Math.min(0.1, Math.max(0, dt || 0)))) { bonneAnnee.confettis.detruire(); bonneAnnee.confettis = null; }
}
// Confettis 2D sur un canvas posé SOUS les panneaux de l'accueil (premier enfant de #menu) ; avancés par majNouvelAn
// (donc arrêtés quand l'onglet est caché) ; générateur local toujours le même (aucun Math.random)
class Confettis {
  constructor(parent, n) {
    this.c = document.createElement('canvas');
    this.c.className = 'confettis-nouvel-an';
    parent.prepend(this.c);
    this.g = this.c.getContext('2d');
    this.age = 0; this.vie = 5;
    let s = 0x2027;
    const R = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const C = ['#ffd23f', '#ff4f9a', '#3fe0ff', '#9b5cff', '#5dff8a', '#fff6d8', '#ff9a1f'];
    this.liste = Array.from({ length: n }, (_, i) => ({ x: R(), y: -0.1 - R() * 0.9, vx: (R() - 0.5) * 0.12, vy: 0.18 + R() * 0.22, a: R() * 6.28, va: (R() - 0.5) * 9,
      w: 5 + R() * 6, h: 8 + R() * 8, c: C[i % C.length], o: R() * 6.28 }));
    this.redim();
  }
  redim() {
    const r = this.c.getBoundingClientRect(), k = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 2);
    this.l = Math.max(1, r.width || innerWidth); this.h = Math.max(1, r.height || innerHeight);
    this.c.width = Math.round(this.l * k); this.c.height = Math.round(this.h * k);
    this.g.setTransform(k, 0, 0, k, 0, 0);
  }
  maj(dt) {
    this.age += dt;
    if (this.age > this.vie) return false;
    const g = this.g, L = this.l, H = this.h, fondu = borner((this.vie - this.age) / 0.8, 0, 1);
    g.clearRect(0, 0, L, H);
    g.globalAlpha = fondu;
    for (const p of this.liste) {
      p.x += (p.vx + Math.sin(this.age * 2 + p.o) * 0.02) * dt; p.y += p.vy * dt; p.a += p.va * dt;
      if (p.y > 1.1) continue;
      g.save();
      g.translate(p.x * L, p.y * H);
      g.rotate(p.a);
      g.scale(1, Math.abs(Math.cos(p.a * 0.7)) * 0.8 + 0.2);
      g.fillStyle = p.c;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
    }
    g.globalAlpha = 1;
    return true;
  }
  detruire() { this.c.remove(); }
}

// ---------- Allumer / éteindre (au démarrage, et en direct quand l'admin ou l'heure change) ----------
function appliquer(actif) {
  if (actif === actifAffiche) return;
  actifAffiche = actif;
  if (actif) { chargerCss(); construire(); }
  document.body.classList.toggle('nouvel-an-actif', actif);
  if (dom) {
    montrerElements();
    $('#sceneJouer')?.classList.toggle('avec-nouvel-an', actif);
    if (!actif) { dom.calque.classList.add('cache'); dom.bonne.classList.add('cache'); fermerNouvelAn(); }
  }
  // musique de l'accueil : celle du Nouvel An SEULEMENT si sons.js la connaît (sinon la musique normale reste)
  if (actif && NOMS_MUSIQUES.includes('nouvel_an')) { reglerMusiqueAccueil('nouvel_an'); musiqueMise = true; }
  else if (!actif && musiqueMise) { reglerMusiqueAccueil(null); musiqueMise = false; }
  if (!actif) {
    arreterFeux(true);
    if (bonneAnnee.confettis) { bonneAnnee.confettis.detruire(); bonneAnnee.confettis = null; }
  }
  decorerLobby(actif); // accueil A : la touche de fête du lobby (et le calque du feu rendu quand l'event s'éteint)
  majDecor(true);
  if (actif) {
    majBanniere();
    majPastille();
    // l'état du joueur (cadeaux, résolutions), une fois, sans ralentir le démarrage
    setTimeout(() => { if (actifAffiche) lireEtat(); }, 1500);
  }
}

// Le décor de fête : posé / enlevé HORS PARTIE seulement. En partie, jeu.js pose le décor « de partie » dans debutPartie
// (partie: true : le même pour toutes les qualités) ; revenu à l'accueil, on remet celui de l'accueil (avec les stands).
let decorDemande = null;
function majDecor(force = false) {
  if (!ctx || !ctx.scene || typeof ctx.monde !== 'function') return;
  if (typeof ctx.enJeu === 'function' && ctx.enJeu()) return;
  const m = ctx.monde();
  if (actifAffiche === true && m) {
    const q = ctx.reglages?.qualite || 'haute';
    const cle = m, ed = etatDecorNouvelAn();
    if (force || decorDemande !== cle || !ed.pose || ed.partie || ed.qualite !== q) {
      decorDemande = cle;
      appliquerDecorNouvelAn({ scene: ctx.scene, monde: m, qualite: q });
    }
  } else if (decorDemande !== null || force) {
    decorDemande = null;
    retirerDecorNouvelAn();
  }
}

// ---------- L'interrupteur de l'admin, aussi PENDANT les parties (comme noel_accueil.js) ----------
// cadeaux.js relit GET /api/jeu toutes les 3 min au menu ; en partie, la clé « nouvel_an » n'est pas rafraîchie : on relit
// NOUS-MÊMES GET /api/jeu quand elle a plus de 4 min (une seule demande à la fois), et on range la réponse dans l'état de
// cadeaux.js (sinon ses écouteurs remettraient l'ancien réglage).
const RELIRE_MS = 240000;
let vu = { etat: null, na: null, quand: 0 };
let relecture = null, dernierEssaiRelecture = -Infinity;
function noterEtatServeur(quand = ms()) {
  const e = etatServeurJeu();
  if (e && (e !== vu.etat || e.nouvel_an !== vu.na)) vu = { etat: e, na: e.nouvel_an, quand };
}
export function relireNouvelAnEnPartie({ maintenant = ms() } = {}) {
  if (relecture || !ctx || !URL_API || !nouvelAnActif()) return null;
  const menu = $('#menu');
  if (!menu || !menu.classList.contains('cache') || document.visibilityState === 'hidden') return null;
  noterEtatServeur(maintenant);
  if (maintenant - Math.max(vu.quand, dernierEssaiRelecture) < RELIRE_MS) return null;
  dernierEssaiRelecture = maintenant;
  relecture = chargerEtatJeu().then(d => {
    if (!d || typeof d !== 'object') return null;
    const e = etatServeurJeu();
    if (e && typeof e === 'object') e.nouvel_an = d.nouvel_an;
    noterEtatServeur(maintenant);
    reglerNouvelAnServeur(d);
    return d;
  }).catch(() => null).finally(() => { relecture = null; });
  return relecture;
}
// L'état de cadeaux.js n'est donné à nouvel_an.js que s'il est NOUVEAU (sinon une vieille réponse remettrait un vieux réglage)
let etatRegle = { etat: null, na: undefined };
function reglerDepuisCadeaux() {
  const e = etatServeurJeu();
  if (!e || typeof e !== 'object' || (e === etatRegle.etat && e.nouvel_an === etatRegle.na)) return;
  if (!('maintenant' in e) && !('nouvel_an' in e)) return; // (pas encore lu)
  etatRegle = { etat: e, na: e.nouvel_an };
  reglerNouvelAnServeur(e);
}

// ---------- Chaque image (jeu.js, fin de miseAJour) ----------
// { enPartie, ecran, camera, soir (0 à 1, la nuit de la partie), qualite, hauteurPx (facultatif : renderer.domElement.height) }
export function majNouvelAn(dt = 0, o = {}) {
  if (!ctx) return;
  const t = heureServeur(), ph = phaseNouvelAn(t), actif = nouvelAnActif(t) && actifAffiche === true;
  const enPartie = o.enPartie ?? (typeof ctx.enJeu === 'function' ? !!ctx.enJeu() : false);
  feu.enPartie = !!enPartie;
  feu.camera = o.camera || ctx.camera || feu.camera;
  // accueil A (o.accueil = jeu.js : écran du menu, page Jouer) : l'île n'est pas dessinée, le feu va dans le calque du lobby
  feu.lobby = !enPartie && actifAffiche === true && !!o.accueil && surLobbyDom();
  majCompte(t, ph, enPartie);
  majBonneAnnee(t, ph, enPartie, dt);
  majFeux(t, ph, actif, enPartie, { ...o, dt });
  majLobby(dt, o);
  if (actif) {
    const fete = feu.grand && !feu.grandCache && (ph === 'spectacle') ? 0.85 : 0;
    majDecorNouvelAn(feu.camera, t, Math.max(enPartie ? borner(Number(o.soir) || 0, 0, 1) : nuitAccueilNouvelAn(), fete));
  }
}

// ---------- Chaque seconde ----------
let menuVuCache = false;
function tic() {
  const t = heureServeur();
  if (actifAffiche) {
    majBanniere(t);
    if (fenetreOuverte()) majFenetre();
    // l'état du joueur : toutes les 5 min au menu, et au retour du menu après une partie (la partie compte peut-être)
    const menu = $('#menu'), auMenu = !!menu && !menu.classList.contains('cache') && document.visibilityState !== 'hidden';
    if (!auMenu) menuVuCache = true;
    else if ((menuVuCache && ms() - derniereLecture > 15000) || ms() - derniereLecture > 300000) { menuVuCache = false; lireEtat(); }
    // le cadeau de minuit : relire l'état une fois, à un moment au hasard dans la minute qui suit le grand feu
    if (!relireApresMinuit.fait && Number.isFinite(t) && t >= N.minuit + N.dureeSpectacle + relireApresMinuit.delai && t < N.minuit + 3600) {
      relireApresMinuit.fait = true;
      lireEtat();
    }
  }
  if (!actifAffiche && bonneAnnee.debut > -Infinity) { dom?.bonne.classList.add('cache'); bonneAnnee.debut = -Infinity; }
  majDecor();
  relireNouvelAnEnPartie();
}
const relireApresMinuit = { fait: false, delai: 5 + Math.random() * 55 };

// ---------- Démarrage ----------
// ctx = { scene, camera, profil, menus, son, toast, reglages, surEclats, monde, enJeu } (plan § 2.5) ; facultatifs :
// renderer (taille de l'image), lumiereFeux (THREE.PointLight déjà dans la scène), matchTournoi (() => bool : pas de petits
// feux pendant un match de tournoi), sonVolume ((nom, volume) => …), chargerFeux (tests), attente401 (tests).
export function initNouvelAn(c = {}) {
  if (ctx) return;
  ctx = { ...c, son: typeof c.son === 'function' ? c.son : () => {} };
  configurerNouvelAn({ urlApi: URL_API });
  // les 8 cosmétiques 3D du Nouvel An (modeles/nouvel_an_v001.glb, chargés seulement quand on les voit).
  // Toujours, même après l'event : ceux qui les ont les gardent dans leur casier.
  enregistrerAjouts(AJOUTS_MODELES_NOUVEL_AN);
  // heure du serveur et interrupteur : après chaque lecture de GET /api/jeu (cadeaux.js prévient ses écouteurs)
  surBoite(() => { noterEtatServeur(); reglerDepuisCadeaux(); });
  reglerDepuisCadeaux();
  surNouvelAn(e => { appliquer(e.actif); if (actifAffiche) majBanniere(); });
  appliquer(nouvelAnActif());
  setInterval(tic, 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden' && actifAffiche) majBanniere(); });
  if (typeof addEventListener === 'function') addEventListener('resize', () => { bonneAnnee.confettis?.redim(); lobby.zoneT = -Infinity; });
}

// Pour les tests et la console
export function etatAccueilNouvelAn() {
  const t = heureServeur();
  const mo = feu.moteur;
  return {
    actif: actifAffiche, phase: phaseNouvelAn(t), mode: modeNouvelAn(), heure: t,
    resolutions: etatJoueur ? etatJoueur.resolutions.map(r => ({ id: r.id, etat: r.etat, fait: r.fait, but: r.but })) : null,
    cadeaux: etatJoueur ? etatJoueur.cadeaux.map(x => ({ nom: x.nom, etat: x.etat })) : null,
    erreurEtat, enCours: [...enCours],
    feu: {
      module: feu.module === null ? null : feu.module === false ? 'absent' : moduleFeux() ? 'charge' : 'chargement', erreur: feu.erreur,
      moteur: mo && typeof mo.infos === 'function' ? mo.infos() : null,
      grand: feu.grand ? { etat: feu.grand.etat, lancees: feu.grand.lancees, rattrapees: feu.grand.rattrapees, cache: feu.grandCache } : null,
      revoir: feu.revoir ? { etat: feu.revoir.etat, lancees: feu.revoir.lancees } : null,
      bouquets: feu.bouquets.length, bouquetsLances: feu.lancesBouquets, vu: feu.vu,
    },
    prefFeux: lirePrefFeux(),
    compte: dom ? { visible: !dom.calque.classList.contains('cache'), chiffre: dom.chiffreAffiche, enPartie: dom.calque.classList.contains('en-partie') } : null,
    bonneAnnee: { vue: bonneAnnee.vue, visible: !!dom && !dom.bonne.classList.contains('cache'), enPartie: bonneAnnee.enPartie, confettis: bonneAnnee.confettis ? bonneAnnee.confettis.liste.length : 0 },
    banniere: dom ? { visible: !dom.banniere.classList.contains('cache'), debut: dom.compteDebut.textContent, compte: dom.compteLong.textContent, court: dom.compteCourt.textContent, phrase: dom.phrase.textContent,
      place: dom.banniere.parentElement ? dom.banniere.parentElement.id || null : null } : null,
    lobby: { ici: !!feu.lobby, grandFeu: !!lobby.grandFeu, calque: !!lobby.rendu, visible: !!(lobby.canvas && lobby.canvas.style.visibility === 'visible'), rendus: lobby.rendus, cree: lobby.cree,
      taille: lobby.rendu ? [lobby.l, lobby.h, lobby.ratio] : null, voile: lobby.voile ? Number(lobby.voile.style.opacity) : null, fete: !!lobby.fete,
      cadre: feu.cadre ? { lobby: !!feu.cadre.lobby, ecart: Math.round(feu.cadre.ecart), echelle: Math.round(feu.cadre.echelle * 100) / 100,
        bas: Math.round(feu.cadre.altitude.bas), haut: Math.round(feu.cadre.altitude.haut), sol: Math.round(feu.cadre.sol) } : null,
      zone: lobby.zone ? { g: Math.round(lobby.zone.gauche), d: Math.round(lobby.zone.droite), h: Math.round(lobby.zone.haut), b: Math.round(lobby.zone.bas) } : null,
      erreur: lobby.erreur },
    bouton: dom ? { visible: !dom.bouton.classList.contains('cache'), pastille: dom.pastille.classList.contains('cache') ? 0 : dom.pastille.textContent } : null,
    fenetre: fenetreOuverte() ? ongletOuvert : null,
    nuit: nuitAccueilNouvelAn(), musique: musiqueMise,
    decor: etatDecorNouvelAn(),
    sons: journalSons.slice(-20),
  };
}
