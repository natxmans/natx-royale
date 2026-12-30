// Briques pour fabriquer les cartes des modes (plan docs/PLAN-MODES-ET-CARTES.md § 4.3 et § 4.5).
// Le contrat d'une carte est écrit en tête de js/cartes.js : le lire avant d'écrire une carte.
//
// Règles de ce fichier :
// - seulement l'API publique de Monde (m.C.boite, m.C.cylindre, m.C.cone, m.C.sphere, m.ajouterBoite, Monde.cylindre,
//   m.Lum, m.ajouterMaison) et rampe() de lieux.js ;
// - AUCUN Math.random, AUCUNE date : tout ce qui sort d'ici est identique chez l'hôte et chez chaque invité ;
// - les petites nuances de couleur viennent d'un hachage de la position, jamais de m.rng (ajouter une caisse ne décale
//   donc pas les autres tirages de la carte) ;
// - les maisons sont posées avec force:true et SANS modèle (aucun tirage lié à modeles/integration.json).
//
// Ce fichier peut aussi être importé par un fichier de mode (js/mode_*.js) : pour chemin(), les points du graphe…
import { Monde } from './monde.js';
import { rampe as rampeLieux } from './lieux.js';
import { hasard, creerBruit, borner } from './outils.js';
import { HERBE, FORET, CHEMIN, SABLE, NEIGE, ROCHE, UNI } from './realisme.js';

// (repris ici pour que les cartes n'aient qu'un seul import d'outils)
export { hasard, creerBruit, borner, HERBE, FORET, CHEMIN, SABLE, NEIGE, ROCHE, UNI };

// ---------- Petits calculs ----------
// Distance entre deux points de la grille du terrain (2,5 m sur la grille de l'île)
export const pas = m => (2 * m.DEMI) / (m.N - 1);
// Transition douce de 0 (x <= a) à 1 (x >= b)
export const lisse = (a, b, x) => { const t = borner((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// Nombre entre 0 et 1 tiré de la position (même réponse partout, sans toucher à m.rng)
export function hache(x, z, k = 0) {
  let h = Math.imul((Math.round(x * 100) | 0) ^ 0x2545f491, 0x9e3779b1);
  h = Math.imul(h ^ (Math.round(z * 100) | 0) ^ Math.imul(k | 0, 0x85ebca6b), 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const nuance = (x, z) => (hache(x, z, 3) - 0.5) * 0.03;
const ordre = (a, b) => (a <= b ? [a, b] : [b, a]);
// Hauteur du sol pour poser un objet. Carte en miroir (m.symetrieX = true, à poser au début de genererTerrain) : le plus
// haut des deux côtés, pour que l'objet et son reflet soient à la même hauteur (la grille du relief coupe chaque case
// selon la même diagonale à l'ouest et à l'est : entre deux points de la grille, le sol n'y est pas tout à fait pareil).
const sol = (m, x, z) => (m.symetrieX ? Math.max(m.hauteurTerrain(x, z), m.hauteurTerrain(-x, z)) : m.hauteurTerrain(x, z));
// Angle « ry » d'un joueur placé en (x, z) qui regarde vers (vx, vz) (le jeu avance vers -sin(ry), -cos(ry))
export const regarder = (x, z, vx, vz) => Math.round(Math.atan2(-(vx - x), -(vz - z)) * 1000) / 1000;

// ---------- Symétrie (cartes en miroir) ----------
// fn(s, i) est appelée 2 fois : s = 1, i = 0 (l'original), puis s = -1, i = 1 (le reflet de l'autre côté de x = 0).
// Exemple : O.miroirX(s => O.fortNeige(this, s * -62, 0, { sens: s }))
export const miroirX = fn => [fn(1, 0), fn(-1, 1)];
// Pareil de l'autre côté de z = 0
export const miroirZ = fn => [fn(1, 0), fn(-1, 1)];
// Reflets d'une liste de points { x, z, ry } (apparitions…) de l'autre côté de x = 0, ou de z = 0
export const refleterX = points => points.map(p => ({ ...p, x: -p.x, ...(p.ry !== undefined ? { ry: -p.ry } : {}) }));
export const refleterZ = points => points.map(p => ({ ...p, z: -p.z, ...(p.ry !== undefined ? { ry: Math.round((Math.PI - p.ry) * 1000) / 1000 } : {}) }));

// ---------- Terrain ----------
// Zones de biome prêtes à l'emploi (pour zoneNeige / zoneDesert) : aucune, ou toute la carte
export const NULLE_PART = { x: 0, z: 0, r: 0 };
export const PARTOUT = { x: 0, z: 0, r: 1e6 };

// Remplit m.H avec une fonction de hauteur h(x, z) (en mètres). À appeler dans genererTerrain().
// Pose aussi montagne, montagnes, zoneNeige et zoneDesert (lus par d'autres méthodes de Monde) :
// ceux donnés dans « zones », sinon des valeurs neutres (pas de montagne, ni neige ni désert).
// Rappel : sol jouable entre 2 et 40 m, eau à 0 m ou moins.
export function terrainDepuis(m, h, zones = {}) {
  const N = m.N, D = m.DEMI, P = pas(m), H = m.H;
  for (let iz = 0; iz < N; iz++) {
    const z = -D + iz * P;
    for (let ix = 0; ix < N; ix++) H[iz * N + ix] = h(-D + ix * P, z);
  }
  m.montagnes = zones.montagnes ?? m.montagnes ?? [];
  m.montagne = zones.montagne ?? m.montagne ?? (m.montagnes[0] || { x: 0, z: 0, r: 0, h: 0 });
  m.zoneNeige = zones.zoneNeige ?? m.zoneNeige ?? NULLE_PART;
  m.zoneDesert = zones.zoneDesert ?? m.zoneDesert ?? NULLE_PART;
  return H;
}

// Poids des textures du sol (pour poidsSol) : une seule couche, ou une couche mélangée par-dessus (k de 0 à 1)
export function poidsUnique(w, couche) { w.fill(0); w[couche] = 1; return w; }
export function melangerPoids(w, couche, k) {
  if (k <= 0) return w;
  k = Math.min(1, k);
  for (let j = 0; j < w.length; j++) w[j] *= 1 - k;
  w[couche] += k;
  return w;
}

// ---------- Boîtes ----------
// Boîte solide dessinée (on la touche, on marche dessus). Renvoie la boîte, ou null si elle est trop fine.
// dessin:false = elle bloque mais on ne la voit pas (un modèle ou un autre dessin la montre déjà).
export function solide(m, x0, y0, z0, x1, y1, z1, couleur = '#9a958c', { type = 'maison', dessin = true } = {}) {
  [x0, x1] = ordre(x0, x1); [y0, y1] = ordre(y0, y1); [z0, z1] = ordre(z0, z1);
  if (x1 - x0 < 0.005 || y1 - y0 < 0.005 || z1 - z0 < 0.005) return null;
  const b = dessin ? m.C.boite(x0, y0, z0, x1, y1, z1, couleur, nuance(x0, z0))
    : { minX: x0, minY: y0, minZ: z0, maxX: x1, maxY: y1, maxZ: z1, couleur, dessin: false };
  if (!b) return null;
  b.solide = true; b.type = type;
  m.ajouterBoite(b);
  return b;
}
// Boîte de décor seulement (on passe au travers)
export function deco(m, x0, y0, z0, x1, y1, z1, couleur = '#9a958c') {
  [x0, x1] = ordre(x0, x1); [y0, y1] = ordre(y0, y1); [z0, z1] = ordre(z0, z1);
  return m.C.boite(x0, y0, z0, x1, y1, z1, couleur);
}
// Mur de collision sans dessin (bords de carte, coins à fermer). type 'invisible' : le jeu peut l'ignorer pour les tirs.
export function invisible(m, x0, y0, z0, x1, y1, z1, type = 'invisible') {
  [x0, x1] = ordre(x0, x1); [y0, y1] = ordre(y0, y1); [z0, z1] = ordre(z0, z1);
  if (x1 - x0 < 0.005 || y1 - y0 < 0.005 || z1 - z0 < 0.005) return null;
  const b = { minX: x0, minY: y0, minZ: z0, maxX: x1, maxY: y1, maxZ: z1, solide: true, type, invisible: true };
  m.ajouterBoite(b);
  return b;
}
// Cercle de murs invisibles de rayon R autour de (cx, cz) : des colonnes rondes qui se chevauchent (on glisse dessus).
export function murCercle(m, cx, cz, R, { bas = -5, haut = 80, ecart = 2, epaisseur = 1.2 } = {}) {
  const n = Math.max(8, Math.ceil((2 * Math.PI * (R + epaisseur)) / ecart)), liste = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = Monde.cylindre(cx + Math.cos(a) * (R + epaisseur), cz + Math.sin(a) * (R + epaisseur), epaisseur, bas, haut, { type: 'invisible', invisible: true });
    m.ajouterBoite(b);
    liste.push(b);
  }
  return liste;
}
// Partie qui brille (lampe, étoile, guirlande) : dessinée dans le décor lumineux, sans collision
export function lumiere(m, x0, y0, z0, x1, y1, z1, couleur = '#ffe2a0') {
  [x0, x1] = ordre(x0, x1); [y0, y1] = ordre(y0, y1); [z0, z1] = ordre(z0, z1);
  const b = { minX: x0, minY: y0, minZ: z0, maxX: x1, maxY: y1, maxZ: z1, couleur };
  m.Lum.push(b);
  return b;
}
// Colonne ronde solide (cylindre dessiné + collision ronde de la même taille), du bas y0 jusqu'à y0 + h
export function colonne(m, x, y0, z, r, h, couleur = '#9a958c', { seg = 14, dessin = true, type = 'maison' } = {}) {
  if (dessin) m.C.cylindre(x, y0, z, r, r, h, couleur, seg);
  const b = Monde.cylindre(x, z, r, y0, y0 + h, { type });
  m.ajouterBoite(b);
  return b;
}
// Dalle solide de w × d centrée en (x, z), dont le DESSUS est à la hauteur y
export function plateforme(m, x, z, w, d, y, couleur = '#9a6b3f', { epaisseur = 0.3, type = 'maison' } = {}) {
  return solide(m, x - w / 2, y - epaisseur, z - d / 2, x + w / 2, y, z + d / 2, couleur, { type });
}

// ---------- Pentes ----------
// Rampe droite (le long de x ou de z) de (xa, za, ya) à (xb, zb, yb), comme dans les lieux de l'île
export function rampe(m, xa, za, ya, xb, zb, yb, larg = 2, couleur = '#9a6b3f', dessin = true) {
  return rampeLieux(m, xa, za, ya, xb, zb, yb, larg, couleur, dessin);
}
// Escalier droit (le long de x ou de z) : on monte en douceur (rampe invisible), on voit des marches de 30 cm au plus.
export function escalier(m, xa, za, ya, xb, zb, yb, larg = 1.6, couleur = '#8a5a2b') {
  rampeLieux(m, xa, za, ya, xb, zb, yb, larg, couleur, false);
  const surX = Math.abs(xb - xa) > Math.abs(zb - za);
  const [bx, bz, by, hx, hz, hy] = ya <= yb ? [xa, za, ya, xb, zb, yb] : [xb, zb, yb, xa, za, ya];
  const n = Math.max(2, Math.ceil((hy - by) / 0.3));
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, y = by + (hy - by) * t1;
    if (surX) deco(m, bx + (hx - bx) * t0, by - 0.15, za - larg / 2, bx + (hx - bx) * t1, y, za + larg / 2, couleur);
    else deco(m, xa - larg / 2, by - 0.15, bz + (hz - bz) * t0, xa + larg / 2, y, bz + (hz - bz) * t1, couleur);
  }
}

// ---------- Murs, forts, tours, ponts ----------
// Muret de (x0, z0) à (x1, z1), haut de h, épais de ep. Droit le long de x ou de z = une seule boîte ;
// en biais = une suite de petits blocs. Pied : y (sinon le sol le plus bas le long du mur, moins 30 cm) ;
// dessus : pied + h (sur une pente, le dessus suit le sol le plus haut). Renvoie la liste des boîtes.
export function muret(m, x0, z0, x1, z1, h, { ep = 0.5, couleur = '#cfc6b8', y = null, dessus = null, type = 'maison' } = {}) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 2));
  let bas = Infinity, hautSol = -Infinity;
  for (let i = 0; i <= n; i++) { const t = i / n, hs = sol(m, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); bas = Math.min(bas, hs); hautSol = Math.max(hautSol, hs); }
  const y0 = y ?? bas - 0.3, y1 = y !== null ? y + h : hautSol + h;
  const liste = [];
  const poser = (ax0, az0, ax1, az1) => {
    const b = solide(m, ax0, y0, az0, ax1, y1, az1, couleur, { type });
    if (b) liste.push(b);
    if (b && dessus) deco(m, b.minX - 0.04, y1, b.minZ - 0.04, b.maxX + 0.04, y1 + 0.12, b.maxZ + 0.04, dessus);
  };
  if (Math.abs(z1 - z0) < 1e-6) poser(Math.min(x0, x1), z0 - ep / 2, Math.max(x0, x1), z0 + ep / 2);
  else if (Math.abs(x1 - x0) < 1e-6) poser(x0 - ep / 2, Math.min(z0, z1), x0 + ep / 2, Math.max(z0, z1));
  else {
    const k = Math.max(1, Math.ceil(L / ep));
    for (let i = 0; i < k; i++) {
      const t = (i + 0.5) / k, cx = x0 + (x1 - x0) * t, cz = z0 + (z1 - z0) * t, d = Math.max(ep, L / k) / 2;
      poser(cx - d, cz - d, cx + d, cz + d);
    }
  }
  return liste;
}

// Fort de neige en U : un mur du fond et deux murs de côté, ouvert du côté « sens » (1 : vers +x, -1 : vers -x).
// (x, z) = milieu du fort ; larg = largeur (le long de z) ; prof = profondeur (le long de x).
export function fortNeige(m, x, z, { larg = 26, prof = 12, h = 1.4, ep = 0.9, sens = 1, couleur = '#eef4fa', dessus = '#ffffff', y = null } = {}) {
  const xf = x - sens * prof / 2, xa = x + sens * prof / 2;
  const o = { ep, couleur, dessus, y };
  const murs = [
    ...muret(m, xf, z - larg / 2, xf, z + larg / 2, h, o),
    ...muret(m, xf, z - larg / 2, xa, z - larg / 2, h, o),
    ...muret(m, xf, z + larg / 2, xa, z + larg / 2, h, o),
  ];
  return { murs, fond: xf, avant: xa, x, z, larg, prof };
}

// Tour carrée pleine, avec une rampe pour monter dessus et un petit parapet.
// cote = largeur ; rampe = côté où la rampe arrive ('+x', '-x', '+z', '-z') ; parapet = hauteur (0 = aucun).
export function tour(m, x, z, { h = 3, cote = 3, couleur = '#e9eff6', rampe: cote_ = '+x', larg = 1.6, parapet = 0.8, y = null } = {}) {
  const y0 = y ?? sol(m, x, z), haut = y0 + h, c = cote / 2, L = Math.max(2, h * 2);
  solide(m, x - c, y0 - 0.5, z - c, x + c, haut, z + c, couleur);
  const R = { '+x': [x + c + L, z, x + c, z], '-x': [x - c - L, z, x - c, z], '+z': [x, z + c + L, x, z + c], '-z': [x, z - c - L, x, z - c] }[cote_];
  if (!R) throw new Error(`tour : côté de rampe inconnu « ${cote_} »`);
  rampeLieux(m, R[0], R[1], sol(m, R[0], R[1]), R[2], R[3], haut, larg, couleur, true);
  if (parapet > 0) {
    const e = 0.25, t = larg / 2 + 0.1;
    // [x0, z0, x1, z1] de chaque côté ; le côté de la rampe garde une ouverture au milieu
    const cotes = { '-z': [[x - c, z - c, x + c, z - c + e]], '+z': [[x - c, z + c - e, x + c, z + c]], '-x': [[x - c, z - c, x - c + e, z + c]], '+x': [[x + c - e, z - c, x + c, z + c]] };
    const [a0, b0, a1, b1] = cotes[cote_][0];
    cotes[cote_] = cote_[1] === 'x' ? [[a0, b0, a1, z - t], [a0, z + t, a1, b1]] : [[a0, b0, x - t, b1], [x + t, b0, a1, b1]];
    for (const liste of Object.values(cotes)) for (const [p0, q0, p1, q1] of liste) solide(m, p0, haut, q0, p1, haut + parapet, q1, couleur);
  }
  return { x, z, haut };
}

// Pont droit (le long de x ou de z) de (xa, za) à (xb, zb), tablier dont le dessus est à la hauteur y,
// garde-corps de chaque côté (garde = hauteur, 0 = aucun), piliers jusqu'au sol tous les « piliers » mètres.
export function pont(m, xa, za, xb, zb, y, { larg = 4, couleur = '#9a6b3f', garde = 1, piliers = 10, couleurPilier = '#8f9399' } = {}) {
  const surX = Math.abs(xb - xa) >= Math.abs(zb - za);
  const [a0, a1] = surX ? ordre(xa, xb) : ordre(za, zb), c = surX ? za : xa, l = larg / 2;
  const B = (p0, y0, q0, p1, y1, q1, col, sol_ = true) => (surX ? (sol_ ? solide(m, p0, y0, q0, p1, y1, q1, col) : deco(m, p0, y0, q0, p1, y1, q1, col))
    : (sol_ ? solide(m, q0, y0, p0, q1, y1, p1, col) : deco(m, q0, y0, p0, q1, y1, p1, col)));
  const tablier = B(a0, y - 0.4, c - l, a1, y, c + l, couleur);
  if (garde > 0) for (const s of [-1, 1]) B(a0, y, c + s * l - (s > 0 ? 0.15 : 0), a1, y + garde, c + s * l + (s < 0 ? 0.15 : 0), '#6b4423');
  if (piliers > 0 && a1 - a0 > 2) {
    // (à 1 m des bouts : on laisse la place à un escalier ou une rampe qui arrive sur le pont)
    const p0 = a0 + 1, p1 = a1 - 1, n = Math.max(1, Math.round((p1 - p0) / piliers));
    for (let i = 0; i <= n; i++) {
      const p = p0 + ((p1 - p0) * i) / n, [px, pz] = surX ? [p, c] : [c, p], hs = sol(m, px, pz);
      if (hs < y - 1.2) colonne(m, px, hs - 1, pz, 0.45, y - 0.4 - (hs - 1), couleurPilier, { seg: 10 });
    }
  }
  return tablier;
}

// ---------- Objets ----------
// Caisse solide de s mètres de côté (on peut monter dessus)
export function caisse(m, x, z, { s = 1, y = null, couleur = '#b5834a', bande = '#8a5a33' } = {}) {
  const h0 = y ?? sol(m, x, z) - 0.05;
  const b = solide(m, x - s / 2, h0, z - s / 2, x + s / 2, h0 + s, z + s / 2, couleur);
  deco(m, x - s / 2 - 0.02, h0 + s * 0.42, z - s / 2 - 0.02, x + s / 2 + 0.02, h0 + s * 0.54, z + s / 2 + 0.02, bande);
  return b;
}

// Wagon de train arrêté, le long de x ou de z. sorte : 'bois' (couvert), 'citerne', 'plat' (plate-forme chargée).
// Renvoie la hauteur du dessus (pour y poser des points de passage ou du butin).
export function wagon(m, x, z, { axe = 'x', long = 10, larg = 2.8, sorte = 'bois', couleur = '#b03a2e', y = null } = {}) {
  const y0 = y ?? sol(m, x, z), hl = long / 2, hw = larg / 2, surX = axe === 'x';
  const B = (a0, y0_, b0, a1, y1_, b1, col, o = {}) => (surX ? solide(m, x + a0, y0_, z + b0, x + a1, y1_, z + b1, col, o) : solide(m, x + b0, y0_, z + a0, x + b1, y1_, z + a1, col, o));
  const Dd = (a0, y0_, b0, a1, y1_, b1, col) => (surX ? deco(m, x + a0, y0_, z + b0, x + a1, y1_, z + b1, col) : deco(m, x + b0, y0_, z + a0, x + b1, y1_, z + a1, col));
  // châssis (on peut grimper dessus) et roues
  B(-hl, y0 + 0.6, -hw, hl, y0 + 1.2, hw, '#3a3d44');
  for (const a of [-(hl - 1.3), -(hl - 2.5), hl - 2.5, hl - 1.3]) for (const s of [-1, 1]) {
    const [wx, wz] = surX ? [x + a, z + s * (hw - 0.25)] : [x + s * (hw - 0.25), z + a];
    m.C.roue(wx, y0 + 0.42, wz, 0.42, 0.22, surX);
  }
  if (sorte === 'citerne') {
    const r = Math.min(1.25, hw - 0.1);
    if (surX) m.C.cylindre(x, y0 + 1.2 + r, z, r, r, long - 0.8, couleur, 16, 0, 0, Math.PI / 2);
    else m.C.cylindre(x, y0 + 1.2 + r, z, r, r, long - 0.8, couleur, 16, Math.PI / 2, 0, 0);
    B(-hl + 0.4, y0 + 1.2, -r * 0.85, hl - 0.4, y0 + 1.2 + 2 * r * 0.92, r * 0.85, couleur, { dessin: false });
    Dd(-0.5, y0 + 1.2 + 2 * r - 0.1, -0.5, 0.5, y0 + 1.4 + 2 * r, 0.5, '#2f3238');
    return y0 + 1.2 + 2 * r * 0.92;
  }
  if (sorte === 'plat') {
    caisse(m, surX ? x - hl / 2 : x, surX ? z : z - hl / 2, { s: 1.6, y: y0 + 1.2 });
    caisse(m, surX ? x + hl / 3 : x, surX ? z : z + hl / 3, { s: 1.2, y: y0 + 1.2, couleur: '#8b5a2b' });
    return y0 + 1.2;
  }
  // wagon couvert en bois : caisse, toit plus sombre, porte coulissante
  B(-hl + 0.15, y0 + 1.2, -hw + 0.1, hl - 0.15, y0 + 3.5, hw - 0.1, couleur);
  Dd(-hl, y0 + 3.5, -hw, hl, y0 + 3.7, hw, '#2f3238');
  Dd(-0.9, y0 + 1.4, -hw + 0.05, 0.9, y0 + 3.2, hw - 0.05, '#6b4423');
  return y0 + 3.7;
}

// Banc (assise solide basse, dossier en décor), le long de x ou de z
export function banc(m, x, z, { axe = 'x', long = 2, couleur = '#8a5a2b', y = null } = {}) {
  const y0 = y ?? sol(m, x, z), l = long / 2, surX = axe === 'x';
  const [ax, az] = surX ? [l, 0.25] : [0.25, l];
  const b = solide(m, x - ax, y0, z - az, x + ax, y0 + 0.48, z + az, couleur);
  if (surX) deco(m, x - l, y0 + 0.48, z + 0.2, x + l, y0 + 1.0, z + 0.3, couleur);
  else deco(m, x + 0.2, y0 + 0.48, z - l, x + 0.3, y0 + 1.0, z + l, couleur);
  return b;
}

// Lampadaire : poteau fin solide + lanterne qui brille
export function lampadaire(m, x, z, { couleur = '#ffe2a0', h = 3.6, poteau = '#2b2d33', y = null } = {}) {
  const y0 = y ?? sol(m, x, z);
  const b = solide(m, x - 0.1, y0, z - 0.1, x + 0.1, y0 + h, z + 0.1, poteau);
  deco(m, x - 0.32, y0 + h, z - 0.32, x + 0.32, y0 + h + 0.12, z + 0.32, poteau);
  lumiere(m, x - 0.22, y0 + h - 0.5, z - 0.22, x + 0.22, y0 + h, z + 0.22, couleur);
  return b;
}

// Bonhomme de neige (3 boules, nez carotte, chapeau, écharpe), bloc solide invisible autour
export function bonhommeNeige(m, x, z, { echarpe = '#d63031', y = null } = {}) {
  const h = y ?? sol(m, x, z);
  m.C.sphere(x, h + 0.55, z, 0.6, '#f6f9fc');
  m.C.sphere(x, h + 1.4, z, 0.45, '#f6f9fc');
  m.C.sphere(x, h + 2.05, z, 0.32, '#f6f9fc');
  m.C.cone(x, h + 2.05, z - 0.42, 0.06, 0.3, '#ff7b1a', 8, -Math.PI / 2);
  m.C.sphere(x - 0.11, h + 2.13, z - 0.27, 0.04, '#111111');
  m.C.sphere(x + 0.11, h + 2.13, z - 0.27, 0.04, '#111111');
  m.C.cylindre(x, h + 2.3, z, 0.22, 0.22, 0.32, '#1b1d24', 12);
  deco(m, x - 0.36, h + 1.65, z - 0.36, x + 0.36, h + 1.75, z + 0.36, echarpe);
  return solide(m, x - 0.5, h, z - 0.5, x + 0.5, h + 2.2, z + 0.5, '#f6f9fc', { dessin: false });
}

// Maison de l'île (mêmes murs, toits, portes, fenêtres, étages) : TOUJOURS force:true et sans modèle.
// style : 'normal', 'chalet', 'adobe', 'grange', 'pierre', 'entrepot' ; porte : 0 = vers -z, 1 = +z, 2 = -x, 3 = +x.
// À appeler dans genererLieux() : Monde la construit juste après. Appelée plus tard (genererArbresRochers…),
// passer construire:true. Renvoie la maison, ou null si elle chevauche une autre maison.
export function maison(m, x, z, { style = 'normal', porte, w, d, etage, construire = false } = {}) {
  const o = { style, force: true };
  if (porte !== undefined) o.porte = porte;
  if (w) o.w = w;
  if (d) o.d = d;
  if (etage !== undefined) o.etage = etage;
  const mm = m.ajouterMaison(x, z, o);
  if (mm && construire) m.construireMaison(mm);
  return mm;
}

// ---------- Nature (même structure que genererArbresRochers de monde.js) ----------
export const ESPECES = ['feuillu', 'sapin', 'sapinNeige', 'palmier', 'cactus'];
// Arbre qu'on peut couper (tronc solide rond). teinte : 0 à 1 (par défaut, tirée de la position).
export function arbre(m, x, z, espece = 'sapin', s = 1, teinte = hache(x, z, 7)) {
  if (!ESPECES.includes(espece)) throw new Error(`arbre : espèce inconnue « ${espece} » (${ESPECES.join(', ')})`);
  const h = sol(m, x, z);
  const a = { id: m.arbres.length, x, z, y: h - 0.2, s, espece, sapin: espece === 'sapin' || espece === 'sapinNeige', pv: 100, vivant: true, teinte };
  const larg = espece === 'cactus' ? 0.5 : espece === 'palmier' ? 0.35 : 0.45, haut = espece === 'palmier' ? 6.5 : espece === 'cactus' ? 3.0 : 3.4;
  a.boite = Monde.cylindre(x, z, larg * s, h - 1, h + haut * s, { type: 'arbre', id: a.id });
  m.ajouterBoite(a.boite);
  m.arbres.push(a);
  return a;
}
// Rocher qu'on peut casser (cylindre de la largeur du rocher dessiné)
export function rocher(m, x, z, s = 1.5, rot = hache(x, z, 9) * 6.28) {
  const h = sol(m, x, z);
  const ro = { id: m.rochers.length, x, z, y: h, s, rot, pv: 150, vivant: true, teinte: hache(x, z, 11), biome: m.biome(x, z) };
  ro.boite = Monde.cylindre(x, z, 0.98 * s, h - 1, h + 0.78 * s, { type: 'rocher', id: ro.id });
  m.ajouterBoite(ro.boite);
  m.rochers.push(ro);
  return ro;
}

// ---------- Butin, coffres, champignons, lieux ----------
// Coffre (dore : coffre doré). y : hauteur du sol sous le coffre (par défaut, le terrain).
export function coffre(m, x, z, { y = null, rot = 0, dore = false } = {}) {
  const c = { id: m.coffres.length, x, y: y ?? sol(m, x, z), z, rot, ouvert: false, dore: !!dore };
  m.coffres.push(c);
  return c;
}
// Point de butin. fixe = { objet, rarete } : toujours cet objet (râtelier) ; retour = secondes avant qu'il revienne.
// (Monde repose ensuite chaque point sur ce qu'il y a juste en dessous : sol, plancher, rampe.)
export function pointButin(m, x, z, { y = null, fixe = null, retour = null, bonus = false } = {}) {
  const p = { x, y: (y ?? sol(m, x, z)) + 0.1, z, bonus };
  if (fixe) p.fixe = { objet: fixe.objet, rarete: fixe.rarete ?? 0 };
  if (retour) p.retour = retour;
  m.pointsButin.push(p);
  return p;
}
// Champignon rebondissant. À appeler dans genererBonus() APRÈS « this.trampolines = [] ».
export function champignon(m, x, z, { y = null } = {}) {
  const t = { id: (m.trampolines || (m.trampolines = [])).length, x, y: y ?? sol(m, x, z), z, anim: 0 };
  m.trampolines.push(t);
  return t;
}
// Lieu nommé (carte 2D, annonces, destinations des bots)
export function lieu(m, nom, x, z, rayon, { type = 'carte', sol: s = null } = {}) {
  const l = { type, nom, x, z, rayon, sol: s, biomes: [], h: sol(m, x, z) };
  m.lieux.push(l);
  return l;
}

// ---------- Apparitions ----------
// n points de (x0, z0) à (x1, z1), tournés vers (vx, vz)
export function apparitionsLigne(x0, z0, x1, z1, n, vx = 0, vz = 0) {
  return Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? i / (n - 1) : 0.5, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    return { x, z, ry: regarder(x, z, vx, vz) };
  });
}
// n points sur un arc de cercle (angles en radians de a0 à a1), tournés vers (vx, vz) (par défaut, le centre)
export function apparitionsCercle(cx, cz, rayon, n, a0 = 0, a1 = Math.PI * 2, vx = cx, vz = cz) {
  const plein = Math.abs(a1 - a0 - Math.PI * 2) < 1e-9;
  return Array.from({ length: n }, (_, i) => {
    const a = a0 + (a1 - a0) * (plein ? i / n : n > 1 ? i / (n - 1) : 0.5);
    const x = Math.round((cx + Math.cos(a) * rayon) * 100) / 100, z = Math.round((cz + Math.sin(a) * rayon) * 100) / 100;
    return { x, z, ry: regarder(x, z, vx, vz) };
  });
}

// ---------- Graphe de chemins des bots ----------
// m.nav = { noeuds: [[x, z]] ou [[x, z, y]], liens: [[a, b]] (dans les 2 sens), sauts: [[a, b]] (de a vers b, en sautant) }
const nav = m => m.nav || (m.nav = { noeuds: [], liens: [], sauts: [] });
// Ajoute un point (y : seulement s'il y a des étages) ; renvoie son numéro
export function noeud(m, x, z, y = null) {
  const n = nav(m);
  n.noeuds.push(y === null ? [x, z] : [x, z, y]);
  return n.noeuds.length - 1;
}
// Relie deux points (on marche de l'un à l'autre dans les deux sens)
export function lien(m, a, b) { nav(m).liens.push([a, b]); return [a, b]; }
// Relie a vers b en sautant (champignon, rebord…) : seulement dans ce sens
export function saut(m, a, b) { nav(m).sauts.push([a, b]); return [a, b]; }
// Relie une suite de points : chaine(m, a, b, c) = lien(a, b) + lien(b, c)
export function chaine(m, ...points) { for (let i = 1; i < points.length; i++) lien(m, points[i - 1], points[i]); }

const MAX_NAV = 200;          // points au plus dans un graphe
const ATTEINT = 2.2;          // à moins de 2,2 m d'un point, il est atteint
const GARDE = 2000;           // une route calculée est gardée 2 s
const GRAPHES = new WeakMap(); // nav → { adj, sauts, taille, routes }
const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1], (p[2] ?? 0) - (q[2] ?? 0));
const horloge = () => (typeof performance !== 'undefined' ? performance.now() : 0);

// Coût en plus d'un lien « saut » (en mètres de marche). Aujourd'hui, les bots de hote.js ne rebondissent JAMAIS sur un
// champignon (seul jeu.js le fait, et seulement pour TON joueur) : un saut normal de bot (vy 9) monte d'environ 1,6 m,
// pas assez pour les gradins (4 m) ni le plateau du canyon (11 m). Tant que c'est comme ça, un saut coûte très cher :
// l'A* ne le prend que s'il n'y a AUCUN autre chemin (parcours de champignons du Camp, par exemple).
// LOT L1 : quand les bots rebondiront (vy = 24 sur un champignon quand chemin() renvoie saut:true, la même règle que
// jeu.js), appeler reglerCoutSaut(8) au chargement de hote.js : un saut redevient presque aussi bon qu'un raccourci.
export const COUT_SAUT_SANS_REBOND = 1000;
let coutSaut = COUT_SAUT_SANS_REBOND;
export function reglerCoutSaut(c) { if (Number.isFinite(c) && c >= 0) coutSaut = c; return coutSaut; }
export const coutDesSauts = () => coutSaut;

function graphe(n) {
  const taille = n.noeuds.length * 1e6 + (n.liens || []).length * 1e3 + (n.sauts || []).length;
  let G = GRAPHES.get(n);
  if (G && G.taille === taille && G.coutSaut === coutSaut) return G;
  const adj = n.noeuds.map(() => []), sauts = new Set();
  const ok = i => Number.isInteger(i) && i >= 0 && i < n.noeuds.length;
  for (const [a, b] of n.liens || []) if (ok(a) && ok(b) && a !== b) { const c = dist(n.noeuds[a], n.noeuds[b]); adj[a].push([b, c]); adj[b].push([a, c]); }
  for (const [a, b] of n.sauts || []) if (ok(a) && ok(b) && a !== b) { adj[a].push([b, dist(n.noeuds[a], n.noeuds[b]) + coutSaut]); sauts.add(a * 4096 + b); }
  G = { adj, sauts, taille, coutSaut, routes: new Map() };
  GRAPHES.set(n, G);
  return G;
}
// Le point du graphe le plus proche de (x, z) (y compte double s'il est connu des deux côtés)
export function noeudProche(m, x, z, y = null) {
  const N = m && m.nav && m.nav.noeuds;
  if (!N || !N.length) return -1;
  let best = -1, bd = Infinity;
  for (let i = 0; i < N.length; i++) {
    const p = N[i], dy = y !== null && p[2] !== undefined ? (p[2] - y) * 2 : 0;
    const d = (p[0] - x) ** 2 + (p[1] - z) ** 2 + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
// Route A* de a vers b (numéros de points), ou null s'il n'y en a pas. 200 points explorés au plus.
export function routeNav(m, a, b) {
  const n = m && m.nav;
  if (!n || !n.noeuds || a < 0 || b < 0 || a >= n.noeuds.length || b >= n.noeuds.length) return null;
  if (a === b) return [a];
  const G = graphe(n), N = n.noeuds, cle = a * 4096 + b, t = horloge();
  const garde = G.routes.get(cle);
  if (garde && t - garde.t < GARDE) return garde.route;
  const g = new Float64Array(N.length).fill(Infinity), de = new Int32Array(N.length).fill(-1), ferme = new Uint8Array(N.length);
  const f = i => g[i] + dist(N[i], N[b]);
  const ouverts = [a];
  g[a] = 0;
  for (let explores = 0; ouverts.length && explores < MAX_NAV;) {
    let k = 0;
    for (let i = 1; i < ouverts.length; i++) if (f(ouverts[i]) < f(ouverts[k])) k = i;
    const u = ouverts[k];
    ouverts[k] = ouverts[ouverts.length - 1]; ouverts.pop();
    if (ferme[u]) continue;
    ferme[u] = 1; explores++;
    if (u === b) break;
    for (const [v, c] of G.adj[u]) {
      if (ferme[v] || g[u] + c >= g[v]) continue;
      g[v] = g[u] + c; de[v] = u; ouverts.push(v);
    }
  }
  let route = null;
  if (ferme[b]) { route = []; for (let u = b; u !== -1; u = de[u]) route.push(u); route.reverse(); }
  if (G.routes.size > 500) G.routes.clear();
  G.routes.set(cle, { route, t });
  return route;
}
// Prochain point où aller pour un bot en (x, z) qui veut aller en (dx, dz) : { x, z, saut, noeud }.
// saut = true : le bout de chemin qui commence ici se fait en sautant. Sans graphe (ou sans route) : tout droit.
// y et dy (facultatifs) : hauteurs du bot et de la destination, pour les cartes à étages.
// (Une cible à moins de 4 m à plat n'est « tout droit » que si elle est aussi à la même hauteur, à 2 m près : un bot au
//  fond du canyon, sous le Pont du Milieu, qui vise le coffre doré 15 m plus haut doit passer par le graphe.)
export function chemin(m, x, z, dx, dz, y = null, dy = null) {
  const droit = { x: dx, z: dz, saut: false };
  const n = m && m.nav;
  if (!n || !n.noeuds || !n.noeuds.length) return droit;
  if (Math.hypot(dx - x, dz - z) < 4 && (y === null || dy === null || Math.abs(dy - y) < 2)) return droit;
  const a = noeudProche(m, x, z, y), b = noeudProche(m, dx, dz, dy);
  if (a === b) return droit;
  const route = routeNav(m, a, b);
  if (!route) return droit;
  const N = n.noeuds, G = graphe(n);
  let i = 0;
  const pa = N[route[0]];
  if (Math.hypot(pa[0] - x, pa[1] - z) < ATTEINT) i = 1;
  else if (route.length > 1) {
    const pb = N[route[1]], ab = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    if (!G.sauts.has(route[0] * 4096 + route[1])) {
      // déjà passé le premier point (on est plus près du suivant que lui) : on file au suivant
      if (Math.hypot(pb[0] - x, pb[1] - z) < ab) i = 1;
    } else if (ab > 1e-6) {
      // en plein saut : parti du point de saut, sur la ligne qui va vers l'arrivée (à moins de 3 m) :
      // on continue vers l'arrivée (sinon le bot serait renvoyé au champignon au milieu de son saut)
      const ux = (pb[0] - pa[0]) / ab, uz = (pb[1] - pa[1]) / ab;
      const t = (x - pa[0]) * ux + (z - pa[1]) * uz, ecart = Math.abs((x - pa[0]) * uz - (z - pa[1]) * ux);
      if (t > 0 && t < ab + ATTEINT && ecart < 3) i = 1;
    }
  }
  if (i >= route.length) return droit;
  const p = N[route[i]];
  return { x: p[0], z: p[1], saut: i > 0 && G.sauts.has(route[i - 1] * 4096 + route[i]), noeud: route[i] };
}

// ---------- Champs de carte (plan § 4.3) ----------
// Valeurs par défaut = comportement de l'île. (Le champ « carte » est posé par preparerMonde, pas ici.)
export function defautsCarte(m) {
  return {
    rayonJeu: m.DEMI, apparition: 'dirigeable', apparitions: null, zoneCarte: null, nav: null, objectifs: {},
    centreEsprits: null, mer: true, ilesLointaines: true, vueAccueil: { r: 330, h: 120 }, ambiance: {}, yVide: -30,
    formesObjets: null,
  };
}
export const CHAMPS_CARTE = Object.keys(defautsCarte({ DEMI: 0 }));

// Liste des problèmes d'une carte finie (vide = tout va bien)
export function verifierCarte(m) {
  const pb = [];
  const R = m.rayonJeu;
  if (!(typeof R === 'number' && R > 0 && R <= m.DEMI)) pb.push(`rayonJeu doit être entre 0 et ${m.DEMI} (reçu ${R})`);
  if (m.apparition !== 'dirigeable' && m.apparition !== 'sol') pb.push(`apparition doit être 'dirigeable' ou 'sol' (reçu ${m.apparition})`);
  const ap = m.apparitions, points = [];
  if (ap !== null) {
    if (typeof ap !== 'object') pb.push('apparitions doit être { libre: [...], equipes: [[...], [...]] }');
    else {
      if (ap.libre !== undefined && !Array.isArray(ap.libre)) pb.push('apparitions.libre doit être une liste');
      if (ap.equipes !== undefined && !(Array.isArray(ap.equipes) && ap.equipes.every(Array.isArray))) pb.push('apparitions.equipes doit être une liste de listes');
      points.push(...(Array.isArray(ap.libre) ? ap.libre : []), ...(Array.isArray(ap.equipes) ? ap.equipes.flat() : []));
    }
  }
  if (m.apparition === 'sol' && !points.length) pb.push("apparition 'sol' mais aucune apparition");
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) { pb.push('apparition sans x ou z'); break; }
    if (typeof R === 'number' && Math.hypot(p.x, p.z) > R) pb.push(`apparition (${p.x}, ${p.z}) hors de rayonJeu`);
    if (m.hauteurTerrain(p.x, p.z) < -0.3) pb.push(`apparition (${p.x}, ${p.z}) dans l'eau`);
  }
  const zc = m.zoneCarte;
  if (zc !== null && !(zc && (zc.type === 'aucune' || (zc.type === 'fixe' && [zc.x, zc.z, zc.r].every(Number.isFinite))))) pb.push("zoneCarte doit être null, { type: 'aucune' } ou { type: 'fixe', x, z, r }");
  const n = m.nav;
  if (n !== null) {
    if (!n || !Array.isArray(n.noeuds)) pb.push('nav doit être { noeuds, liens, sauts }');
    else {
      const k = n.noeuds.length, ok = i => Number.isInteger(i) && i >= 0 && i < k;
      if (k > MAX_NAV) pb.push(`nav : ${k} points (${MAX_NAV} au plus)`);
      for (const [a, b] of [...(n.liens || []), ...(n.sauts || [])]) if (!ok(a) || !ok(b)) { pb.push(`nav : lien vers un point qui n'existe pas (${a}, ${b})`); break; }
      // tous les points doivent être joignables depuis le premier (liens dans les 2 sens, sauts dans leur sens)
      if (k) {
        const G = graphe(n), vu = new Uint8Array(k), pile = [0];
        vu[0] = 1;
        while (pile.length) for (const [v] of G.adj[pile.pop()]) if (!vu[v]) { vu[v] = 1; pile.push(v); }
        const seuls = [...vu].map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
        if (seuls.length) pb.push(`nav : ${seuls.length} point(s) qu'on ne peut pas atteindre depuis le point 0 (${seuls.slice(0, 8).join(', ')})`);
        // … et on doit pouvoir REVENIR de chaque point jusqu'au point 0 (sinon un bot reste coincé là-haut)
        const inv = n.noeuds.map(() => []);
        G.adj.forEach((l, a) => { for (const [b] of l) inv[b].push(a); });
        const retour = new Uint8Array(k), pile2 = [0];
        retour[0] = 1;
        while (pile2.length) for (const v of inv[pile2.pop()]) if (!retour[v]) { retour[v] = 1; pile2.push(v); }
        const coinces = [...retour].map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
        if (coinces.length) pb.push(`nav : ${coinces.length} point(s) d'où l'on ne peut pas revenir au point 0 (${coinces.slice(0, 8).join(', ')})`);
      }
    }
  }
  if (!m.objectifs || typeof m.objectifs !== 'object') pb.push('objectifs doit être un objet');
  else if (m.objectifs.autels !== undefined) {
    // objectifs.autels : le lot L1 pose un autel exactement sur chaque point (contrat de cartes.js)
    const A = m.objectifs.autels;
    if (!Array.isArray(A) || !A.length) pb.push('objectifs.autels doit être une liste de { x, z } (ou ne pas exister)');
    else for (const a of A) {
      if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.z)) { pb.push('objectifs.autels : point sans x ou z'); break; }
      if (typeof R === 'number' && Math.hypot(a.x, a.z) > R) pb.push(`autel (${a.x}, ${a.z}) hors de rayonJeu`);
      if (!cielOuvert(m, a.x, a.z, 0.3)) pb.push(`autel (${a.x}, ${a.z}) sous un toit ou dans un objet`);
    }
  }
  if (!Number.isFinite(m.yVide)) pb.push('yVide doit être un nombre');
  if (!m.vueAccueil || !Number.isFinite(m.vueAccueil.r) || !Number.isFinite(m.vueAccueil.h)) pb.push('vueAccueil doit être { r, h }');
  if (!m.ambiance || typeof m.ambiance !== 'object') pb.push('ambiance doit être un objet');
  return pb;
}

// Le point (x, z) est-il « à ciel ouvert » ? Un rayon lâché de très haut (y = 160, comme le lot L1 pour poser un joueur
// qui apparaît) doit retomber sur le sol à cet endroit, à `marge` mètres près, et pas sur un toit ou un rocher.
export function cielOuvert(m, x, z, marge = 0.3) {
  const h = m.hauteurTerrain(x, z), hit = m.lancerRayon(x, 160, z, 0, -1, 0, 320);
  return !hit || hit.type === 'terrain' || hit.y <= h + marge;
}

// Pose les champs de carte (à appeler dans le constructeur, APRÈS super(...)) et les vérifie (problèmes en console).
// Un champ déjà rempli pendant la fabrication (nav avec noeud/lien…, objectifs…) est gardé s'il n'est pas redonné ici.
export function finirCarte(m, champs = {}) {
  const def = defautsCarte(m), nom = (m.constructor && m.constructor.name) || 'carte';
  for (const k of Object.keys(champs)) if (!(k in def)) console.warn(`[${nom}] champ de carte inconnu « ${k} » (champs : ${CHAMPS_CARTE.join(', ')})`);
  for (const k of Object.keys(def)) {
    if (champs[k] !== undefined) m[k] = champs[k];
    else if (m[k] === undefined) m[k] = def[k];
  }
  m.carteFinie = true;
  m.problemesCarte = verifierCarte(m);
  for (const p of m.problemesCarte) console.warn(`[${nom}] ${p}`);
  return m;
}
