// Accueil A (27 déc. 2026) : le nouvel accueil « lobby » (maquette .claude/maquettes/accueil_a.*, choix du 27 déc. 2026).
// Ce fichier ne fait que l'AFFICHAGE de l'accueil : fond du lobby, menus déroulants, plis (niveau, défis, passe),
// places « + Inviter », bulle du pseudo, carte du mode choisi et fenêtre du choix du mode (tuiles + FICHE du mode).
// Il ne décide de rien : le choix du mode passe par jeu.js (ctx.choisir), tout ce qui donne quelque chose reste au serveur.
// La fenêtre des modes : un clic sur une tuile montre la fiche du mode ; seul « ✔ Sélectionner » choisit le mode.
import { MODES, creerPlanZone, carteDuMode } from './partage.js';
import { CARTES } from './cartes.js';
import { OBJETS } from './armes.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const echapper = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const petitEcran = () => matchMedia('(max-height: 520px), (max-width: 900px)').matches; // comme accueil.css
const heureMinute = t => new Date(t * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
let C = null;          // ce que jeu.js donne (menus, son, acces, vedette, carteVoulue, modeActuel, choisir)
let modeVu = null;     // le mode dont la fiche est montrée

// ---------- Icônes des modes (maquette B) : carré de la couleur du mode + icône en trait blanc ----------
const SPRITE = 'modeles/interface/icones/icones.svg?v=1';
const TRACES = {
  trident: '<path d="M12 3v18M9 21h6"/><path d="M5 4v4.5a7 7 0 0 0 14 0V4"/><path d="M12 3l-1.6 2.4M12 3l1.6 2.4"/>',
  eclair: '<path d="M13.5 2.5L4.5 13.5h6.5l-1.5 8 9-11h-6.5z"/>',
  boucle: '<path d="M4.5 11a7.5 7.5 0 0 1 13-4.6M19.5 13a7.5 7.5 0 0 1-13 4.6"/><path d="M18 2.8v3.8h-3.8M6 21.2v-3.8h3.8"/>',
  lunette: '<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  lune: '<path d="M19.5 14.6A8 8 0 1 1 9.4 4.5a6.3 6.3 0 0 0 10.1 10.1z"/><path d="M17.5 3.5v2.6M16.2 4.8h2.6"/>',
  epees: '<path d="M4 3h3l9 9M20 3h-3l-9 9"/><path d="M14 14l4 4M10 14l-4 4M16.5 19.5l3-3M7.5 19.5l-3-3"/>',
};
const ICONE_MODE = { br: 'i:couronne', solo: 'i:joueur', duo: 'i:joueurs', trio: 'trident', escouade: 'i:bouclier', eclair: 'eclair',
  melee: 'boucle', tireurs: 'lunette', lune: 'lune', entrainement: 'i:cible', rouges_bleus: 'epees', reveillon: 'i:horloge' };
// le dessin seul (svg) ; un mode inconnu garde son émoji
export function svgMode(id) {
  const n = ICONE_MODE[id];
  if (!n) return `<span class="emoji-mode">${echapper((MODES[id] && MODES[id].icone) || '🎮')}</span>`;
  if (n.startsWith('i:')) return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="${SPRITE}#i-${n.slice(2)}"/></svg>`;
  return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${TRACES[n]}</svg>`;
}
export const iconeMode = id => `<span class="ic-mode" aria-hidden="true">${svgMode(id)}</span>`;

// ---------- Ce que dit la fiche d'un mode ----------
const nomObjet = o => (OBJETS[o] ? OBJETS[o].nom : o).toLowerCase();
const minutes = s => { const m = Math.round(s / 60); return m <= 1 ? '1 min' : `${m} min`; };
// durée d'une partie sur l'île : la fin du dernier rétrécissement de la zone (le même calcul que l'hôte)
function dureeZone(id) {
  const r = MODES[id];
  try {
    const plan = creerPlanZone(Math.random, { hauteurTerrain: () => 2, lieux: [] }, { mode: id, vitesseZone: r.zone });
    const fin = plan.length ? plan[plan.length - 1].fin : 0;
    return fin > 0 && fin < 1e6 ? fin : 0;
  } catch (e) { return 0; }
}
function lignesFiche(id) {
  const r = MODES[id], acces = C.acces(), carte = carteDuMode(id, C.carteVoulue(id), acces);
  const total = (r.bots | 0) + 1;
  const joueurs = r.equipes ? `${r.equipes} équipes · toi + ${r.bots} bots`
    : r.taille > 1 ? `${total} joueurs en équipes de ${r.taille}` : `${total} joueurs · chacun pour soi`;
  const sousJoueurs = r.equipes || r.taille > 1 ? '' : `toi + ${r.bots} bots`;
  let duree;
  if (id === 'entrainement') duree = 'Sans limite : réussis les 3 défis';
  else if (r.duree) duree = `${minutes(r.duree)} au plus${r.objectifEquipe ? ` (ou ${r.objectifEquipe} points)` : ''}`;
  else if (r.objectif) duree = `Jusqu'à ${r.objectif} éliminations`;
  else if (carte !== 'ile') duree = 'Selon la carte';
  else { const s = dureeZone(id); duree = s ? `≈ ${minutes(s)} au plus (la zone se ferme)` : '—'; }
  const nomCarte = (CARTES[carte] && CARTES[carte].nom) || 'Île';
  const regles = [];
  if (r.taille > 1) regles.push('🚫 Pas de tir ami');
  // Accueil A (correctif du 29 déc.) : pas une pastille qui répète le nom du mode (« Rouges contre Bleus ») : la taille des équipes
  if (r.equipes) {
    const noms = Array.isArray(r.nomsEquipes) ? r.nomsEquipes.join(' contre ') : '';
    const simple = t => String(t).toLowerCase().replace(/[^a-zà-ÿ]/g, '');
    regles.push(noms && simple(noms) !== simple(r.nom) ? `🆚 ${noms}` : `🆚 ${r.equipes} équipes de ${Math.ceil(total / r.equipes)}`);
  }
  if (r.reapparition) regles.push(`🔁 Tu réapparais${r.delaiReapparition ? ` en ${r.delaiReapparition} s` : ''}`);
  if (r.objectif) regles.push(`🏆 Premier à ${r.objectif} éliminations`);
  if (r.objectifEquipe) regles.push(`🏆 ${r.objectifEquipe} points pour gagner`);
  if (r.regain) regles.push(`❤️ +${r.regain} PV par élimination`);
  if (Array.isArray(r.armes) && r.armes.length) regles.push(`🔫 Seulement : ${r.armes.map(nomObjet).join(', ')}`);
  if (Array.isArray(r.depart) && r.depart.length) regles.push(`🎒 Départ : ${r.depart.map(d => nomObjet(d.objet)).join(', ')}`);
  if (r.gravite) regles.push(`🌙 Gravité × ${String(r.gravite).replace('.', ',')}`);
  if (r.sansChute) regles.push('🪂 Les chutes ne font pas mal');
  if (r.fete) regles.push('🎉 Butin rare partout');
  if (r.mats) regles.push(`🪵 ${r.mats} matériaux au départ`);
  if (r.construction === false) regles.push('🧱 Pas de construction');
  if (id === 'entrainement') regles.push('🛡️ Pas de zone', '♾️ Munitions à volonté');
  else if (r.zoneFixe && carte === 'ile') regles.push('📍 Petite zone qui ne bouge pas');
  else if (r.zone === 'eclair') regles.push('⚡ La zone fonce');
  else if (r.zone === 'rapide') regles.push('⏩ Zone rapide');
  return { r, joueurs, sousJoueurs, duree, nomCarte, nouvelleCarte: carte !== 'ile' && !r.reserve, regles };
}

// ---------- Fenêtre du choix du mode ----------
const fenetre = () => $('#fenetreModes');
const ouverte = () => { const f = fenetre(); return !!f && !f.classList.contains('cache'); };
function marquerTuiles() {
  const actuel = C ? C.modeActuel() : null;
  for (const b of $$('#choixModes [data-mode]')) { b.classList.toggle('vu', b.dataset.mode === modeVu); b.setAttribute('aria-pressed', b.dataset.mode === modeVu ? 'true' : 'false'); b.classList.toggle('choisi', b.dataset.mode === actuel); }
}
function dessinerFiche() {
  const el = $('#ficheMode');
  if (!el || !C || !modeVu || !MODES[modeVu]) return;
  const id = modeVu, L = lignesFiche(id), actuel = C.modeActuel() === id, v = C.vedette();
  const vedette = !!(v && v.mode === id);
  el.dataset.mode = id;
  el.innerHTML = `<div class="fiche-tete">${iconeMode(id)}<div class="fiche-titre"><h4 id="titreFicheMode">${echapper(L.r.nom)}</h4><small>${echapper(L.r.court)}</small>`
    + `<div class="badges-fiche">${vedette ? `<span class="badge-xp" title="Programme du jour${v.fin ? ' : jusqu\'à ' + heureMinute(v.fin) : ''}">XP × 2 en ce moment</span>` : ''}`
    + `${L.r.reserve ? '<span class="badge-staff">Réservé au staff</span>' : ''}${actuel ? '<span class="badge-choisi">Ton mode</span>' : ''}</div></div></div>`
    + `<p class="fiche-regle">${echapper(L.r.regle)}</p>`
    + `<ul class="fiche-infos"><li style="display:contents"><b>Joueurs</b><span>${echapper(L.joueurs)}${L.sousJoueurs ? ` <small>(${echapper(L.sousJoueurs)})</small>` : ''}</span></li>`
    + `<li style="display:contents"><b>Durée</b><span>${echapper(L.duree)}</span></li>`
    + `<li style="display:contents"><b>Carte</b><span>${echapper(L.nomCarte)}${L.nouvelleCarte ? ' <small>(nouvelle carte, staff)</small>' : ''}</span></li></ul>`
    + `<ul class="fiche-regles">${L.regles.map(t => `<li>${echapper(t)}</li>`).join('')}</ul>`
    + `<div class="fiche-actions"><button class="gros ${actuel ? 'deja' : 'vert'}" id="btnSelectionnerMode" data-selectionner="${echapper(id)}">${actuel ? '✔ Sélectionné' : '✔ Sélectionner'}</button></div>`;
  el.classList.remove('cache');
  el.setAttribute('aria-labelledby', 'titreFicheMode');
}
// un clic sur une tuile (jeu.js) : la fiche, SANS changer le mode
export function montrerFicheMode(id) {
  if (!C || !MODES[id]) return;
  modeVu = id;
  dessinerFiche();
  marquerTuiles();
  fenetre().classList.add('avec-fiche'); // téléphone : la fiche à la place de la grille
  if (petitEcran()) $('#btnSelectionnerMode')?.focus({ preventScroll: true });
}
function majVedetteFenetre() {
  const el = $('#infoVedette'), v = C && C.vedette();
  if (!el) return;
  const m = v && MODES[v.mode];
  el.classList.toggle('cache', !m);
  el.textContent = m ? `⭐ Mode vedette : XP × 2 en ${m.nom}${v.fin ? ` jusqu'à ${heureMinute(v.fin)}` : ''}` : '';
}
export function ouvrirModes() {
  if (!C) return;
  const f = fenetre();
  modeVu = C.modeActuel();
  dessinerFiche();
  marquerTuiles();
  majVedetteFenetre();
  f.classList.remove('avec-fiche'); // téléphone : d'abord la grille ; PC : la grille + la fiche du mode choisi
  f.classList.remove('cache');
  $('#carteMode')?.setAttribute('aria-expanded', 'true');
  const t = $(`#choixModes [data-mode="${modeVu}"]`) || $('#choixModes button');
  t?.focus({ preventScroll: true });
}
export function fermerModes() {
  const f = fenetre();
  if (!f || f.classList.contains('cache')) return;
  f.classList.add('cache');
  f.classList.remove('avec-fiche');
  $('#carteMode')?.setAttribute('aria-expanded', 'false');
  $('#carteMode')?.focus({ preventScroll: true });
}
function retourGrille() {
  fenetre().classList.remove('avec-fiche');
  ($(`#choixModes [data-mode="${modeVu}"]`) || $('#choixModes button'))?.focus({ preventScroll: true });
}

// ---------- La carte du mode choisi (en bas à droite) : jeu.js l'appelle à chaque changement de mode ----------
export function majAccueilMode(mode) {
  const r = MODES[mode], c = $('#carteMode');
  if (!r || !c) return;
  const v = C && C.vedette();
  c.dataset.mode = mode;
  c.querySelector('.illu-mode').innerHTML = svgMode(mode);
  c.querySelector('.nom-mode').textContent = r.nom;
  c.querySelector('.nom-mode').classList.toggle('long', r.nom.length > 14); // « Rouges contre Bleus » : un peu plus petit
  c.querySelector('.court-mode').textContent = r.court;
  c.querySelector('.joueurs-mode').textContent = r.equipes ? `Mode · ${r.equipes} équipes` : `Mode · ${(r.bots | 0) + 1} joueurs`;
  c.querySelector('.badge-vedette').classList.toggle('cache', !(v && v.mode === mode));
  c.title = `Mode : ${r.nom} (clic : changer de mode)`;
  $('#descMode')?.setAttribute('data-nom', r.nom);
  if (ouverte()) { majVedetteFenetre(); dessinerFiche(); }
  marquerTuiles();
}
// Éclats d'esprit 💠 dans le porte-monnaie (le solde vient du serveur, jeu.js le donne)
export function majEclatsAccueil(n) {
  const b = $('#eclatsEntete b');
  if (b) b.textContent = Number.isFinite(n) ? Math.max(0, n | 0).toLocaleString('fr-FR') : '—';
}

// ---------- Le reste de l'accueil ----------
function lucioles() {
  const z = $('#fondLobby .lucioles');
  if (!z || z.childElementCount) return;
  const couleurs = ['#5ef3ff', '#b79bff', '#ffd23f', '#ff4f9a', '#fff6d8'];
  for (let i = 0; i < 14; i++) { // peu de lucioles : léger sur téléphone
    const l = document.createElement('i');
    l.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;--t:${(3 + Math.random() * 4).toFixed(1)}px;--c:${couleurs[i % couleurs.length]};--d:${(12 + Math.random() * 12).toFixed(1)}s;--r:${(-Math.random() * 20).toFixed(1)}s;--x:${(Math.random() * 80 - 40).toFixed(0)}px`;
    z.append(l);
  }
}
function fermerTout(sauf) {
  for (const d of $$('#menu details[open]')) if (!sauf || !d.contains(sauf)) d.removeAttribute('open');
  for (const b of ['#popGroupe', '#popPseudo']) { const el = $(b); if (el && (!sauf || !el.contains(sauf))) el.classList.add('cache'); }
}
function ouvrirPli(pli, ouvrir = !pli.classList.contains('ouvert')) {
  for (const p of $$('#colProfil .pli')) if (p !== pli) p.classList.remove('ouvert');
  pli.classList.toggle('ouvert', ouvrir);
  if (pli.id === 'pliNiveau' && !ouvrir) $('#colProfil').classList.remove('ouvert');
}
const pageExiste = nom => !!document.getElementById('page' + nom[0].toUpperCase() + nom.slice(1));

export function initAccueil(ctx) {
  C = ctx;
  lucioles();
  // Accueil A (correctif du 29 déc.) : téléphone tenu debout, la colonne de droite est SOUS le perso ; sa hauteur (carte du
  // prochain tournoi, avertissement d'un match…) remonte le perso et sa plaque (accueil.css, --h-col-droite)
  // (mesurée tout de suite, à chaque changement dans la colonne et à chaque changement de taille : marche aussi onglet caché)
  const colD = $('#pageJouer .col-droite');
  if (colD) {
    let derniere = '';
    const mesurer = () => {
      if ($('#menu').classList.contains('cache') || $('#pageJouer').classList.contains('cache')) return; // en partie : rien à mesurer
      const h = colD.offsetHeight, v = Math.ceil(h) + 'px';
      if (h > 0 && v !== derniere) { derniere = v; $('#pageJouer').style.setProperty('--h-col-droite', v); }
    };
    mesurer();
    addEventListener('resize', mesurer);
    if (typeof MutationObserver === 'function') new MutationObserver(mesurer).observe(colD, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    if (typeof ResizeObserver === 'function') new ResizeObserver(mesurer).observe(colD);
    if (C.menus && C.menus.surPage instanceof Set) C.menus.surPage.add(nom => { if (nom === 'jouer') mesurer(); });
  }
  // aller vers une page (porte-monnaie, « Tout voir »…) ; une page pas encore branchée (passe, tournois) : rien
  document.addEventListener('click', e => {
    const a = e.target.closest('#menu [data-aller]');
    if (!a || !pageExiste(a.dataset.aller)) return;
    C.son('clic'); fermerTout(); C.menus.montrerPage(a.dataset.aller);
  });
  // menus déroulants (⋯ Plus, ☰) et bulles : un seul ouvert, fermés en cliquant ailleurs ou sur un choix
  for (const d of $$('#menu details')) d.addEventListener('toggle', () => { if (d.open) fermerTout(d); });
  document.addEventListener('pointerdown', e => {
    if (e.target.closest('#plaqueNom, .place-pote, [data-cliquer], [data-focus]')) return;
    fermerTout(e.target);
  });
  for (const b of $$('#menu details .liste-menu button, #menu details .liste-plus button')) b.addEventListener('click', () => fermerTout());
  if (C.menus && C.menus.surPage instanceof Set) C.menus.surPage.add(nom => { fermerTout(); if (nom !== 'jouer') fermerModes(); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (ouverte()) { if (petitEcran() && fenetre().classList.contains('avec-fiche')) retourGrille(); else fermerModes(); return; }
    fermerTout();
  });
  // la pile repliée (niveau, défis, passe) : une seule ouverte à la fois
  for (const pli of $$('#colProfil .pli')) pli.addEventListener('click', e => {
    if (e.target.closest('.corps-pli button, [data-aller], a')) return;
    if (e.target.closest('.corps-pli') && pli.classList.contains('ouvert')) return;
    C.son('clic'); ouvrirPli(pli);
  });
  // ⭐ niveau (en haut) et « Profil » (menu ☰) : le pli Niveau s'ouvre (jeu.js met #colProfil.ouvert)
  $('#btnProfil')?.addEventListener('click', () => { if (C.menus.page !== 'jouer') C.menus.montrerPage('jouer'); ouvrirPli($('#pliNiveau'), true); });
  $('#ouvrirNiveau')?.addEventListener('click', () => { C.son('clic'); $('#btnProfil').click(); });
  $('#btnFermerProfil')?.addEventListener('click', () => ouvrirPli($('#pliNiveau'), false));
  $('#btnPerso')?.addEventListener('click', () => { for (const p of $$('#colProfil .pli')) p.classList.remove('ouvert'); });
  // pseudo : bulle sous le nom
  $('#plaqueNom')?.addEventListener('click', () => {
    const p = $('#popPseudo');
    p.classList.toggle('cache');
    if (!p.classList.contains('cache')) { $('#pseudo').focus(); $('#pseudo').select(); }
  });
  $('#pseudo')?.addEventListener('keydown', e => { if (e.key === 'Enter') $('#popPseudo').classList.add('cache'); });
  $('#okPseudo')?.addEventListener('click', () => $('#popPseudo').classList.add('cache'));
  // places « + Inviter » : la bulle « Jouer entre potes » (Créer une partie / J'ai un code)
  for (const p of $$('.place-pote')) p.addEventListener('click', () => { C.son('clic'); $('#popGroupe').classList.toggle('cache'); });
  for (const b of $$('#popGroupe [data-cliquer]')) b.addEventListener('click', () => { $('#popGroupe').classList.add('cache'); $(b.dataset.cliquer).click(); });
  for (const b of $$('#popGroupe [data-focus]')) b.addEventListener('click', () => { $('#popGroupe').classList.add('cache'); const i = $(b.dataset.focus); i.focus(); i.select(); });
  $('#fermerGroupe')?.addEventListener('click', () => $('#popGroupe').classList.add('cache'));
  // choix du mode
  $('#carteMode')?.addEventListener('click', () => { C.son('clic'); ouvrirModes(); });
  $('#btnFermerModes')?.addEventListener('click', () => { C.son('clic'); fermerModes(); });
  $('#btnRetourModes')?.addEventListener('click', () => { C.son('clic'); retourGrille(); });
  fenetre()?.addEventListener('pointerdown', e => { if (e.target === fenetre()) fermerModes(); });
  $('#ficheMode')?.addEventListener('click', e => {
    const b = e.target.closest('[data-selectionner]');
    if (!b) return;
    const id = b.dataset.selectionner;
    if (MODES[id] && C.modeActuel() !== id) C.choisir(id); else C.son('clic');
    fermerModes();
  });
}
