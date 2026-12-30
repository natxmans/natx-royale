// Carte « Gorges des Échos » (id gorges) du mode 🔭 Tireurs d'élite (lot L9, docs/PLAN-MODES-ET-CARTES.md § 2 et § 5).
// Une longue vallée en S entre deux falaises d'environ 30 m, une rivière au fond, 3 ponts suspendus, des perchoirs
// (4 tours de guet en bois, 3 rochers plats au bord des falaises, les 2 plateformes d'un téléphérique arrêté, avec sa
// cabine coincée au-dessus du vide), le Hameau des Mineurs (4 maisons) au fond de la vallée, la Mine des Échos qui
// traverse la falaise (du hameau jusqu'au plateau), 4 ravins et 4 passerelles. Lignes de vue très longues d'un plateau à
// l'autre, mais des rochers et des bosquets pour se cacher.
// Zone jouable : 320 × 320 m (rayon de jeu 160 m, centré sur (0, 0)) ; au-delà, des montagnes puis la mer.
//
// Règles suivies (contrat en tête de js/cartes.js) :
// - tout est fabriqué en CODE, à l'identique chez l'hôte et chez chaque invité : aucun Math.random, aucune date, rien
//   qui dépende de la qualité graphique ou des modèles chargés. Le hasard vient de O.hasard(graine + k) (un tirage à part
//   pour chaque sorte d'objet) ou de O.hache (la position) ; this.rng ne sert qu'aux maisons (O.maison) ;
// - les modèles livrés (tour de guet, tente, feu de camp, souche, lanterne) ne changent que le DESSIN : les boîtes de
//   collision sont les mêmes avec ou sans eux (comme dans js/lieux.js) ;
// - x vers l'est, z vers le sud ; « côté +z » = rive sud, « côté -z » = rive nord.
//
// Briques en plus de js/carte_outils.js (gardées ICI, comme le demande le plan) : barre (poutre ou câble entre deux
// points), tourGuet (même tour que js/lieux.js), rocherPlat, pontSuspendu, gareTelepherique, tente, praticable
// (un bot peut-il marcher tout droit de A à B ?).
import * as THREE from 'three';
import { Monde } from './monde.js';
import * as O from './carte_outils.js';

const FORME = { demi: 180 };   // ignoré avant le lot L6 (monde paramétrable)
const RAYON_JEU = 160;

// ---------- La vallée ----------
// Milieu de la vallée : z = 45 sin(π x / 150), de x = -150 à x = +150 (un S). « t » = repère le long de la vallée (≈ x).
const AMPL = 45, LONG = 150;
const zMilieu = t => AMPL * Math.sin(Math.PI * t / LONG);
const penteMilieu = t => AMPL * Math.PI / LONG * Math.cos(Math.PI * t / LONG);
// Point à la distance d du milieu de la vallée, du côté s (+1 : côté +z, -1 : côté -z), en face du repère t
function cote(t, d, s) { const p = penteMilieu(t), n = Math.hypot(1, p); return [t - s * d * p / n, zMilieu(t) + s * d / n]; }
// Direction (de longueur 1) qui s'éloigne de la vallée, du côté s, au repère t
function dehors(t, s) { const p = penteMilieu(t), n = Math.hypot(1, p); return [-s * p / n, s / n]; }
const LIGNE = [];
for (let t = -LONG; t <= LONG + 1e-9; t += 3) LIGNE.push([t, zMilieu(t)]);
// Distance au milieu de la vallée (d), repère du point le plus proche (t), côté (s) : calcul direct (pour quelques points)
function infoVallee(x, z) {
  let d = 1e9, t = 0, s = 1;
  for (let i = 0; i < LIGNE.length - 1; i++) {
    const [ax, az] = LIGNE[i], [bx, bz] = LIGNE[i + 1];
    if (ax > x + 130 || bx < x - 130) continue;
    const dx = bx - ax, dz = bz - az;
    const u = O.borner(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const e = Math.hypot(x - ax - dx * u, z - az - dz * u);
    if (e < d) { d = e; t = ax + dx * u; s = dx * (z - az) - dz * (x - ax) >= 0 ? 1 : -1; }
  }
  return [d, t, s];
}
const HAMEAU_T = -118;                                                   // le hameau est dans une cuvette, côté +z
const etroit = t => 7 * Math.exp(-((t / 24) ** 2));                     // les Étroits (milieu de la vallée)
const cuvette = (t, s) => (s > 0 ? 17 * Math.exp(-(((t - HAMEAU_T) / 21) ** 2)) : 0);
// Distance du pied de la falaise, sans le petit bruit (pour placer les ravins et la mine)
const piedFixe = (t, s) => 20 - etroit(t) + cuvette(t, s);
// Ravins : [t, côté, longueur] (on y monte du fond de la vallée jusqu'au plateau)
const RAVINS = [[-50, 1, 50], [50, -1, 50], [-30, -1, 50], [30, 1, 50]];
const PONTS_X = [-80, 0, 80];                                            // les 3 ponts suspendus, le long de z
const PASSERELLES_T = [-118, -40, 40, 118];                              // passerelles au-dessus de la rivière
const MAISONS = [[-121, -7, 'chalet'], [-110, 0, 'pierre'], [-90, -21, 'chalet'], [-133, 3, 'pierre', 1]];   // [x, z, style, porte (sinon : vers la place)]
const TOURS = [[-40, 60], [40, -60], [-100, -85], [55, 100]];
const ROCHERS_PLATS = [[-70, -1], [70, 1], [-12, 1]];
const GARES = { a: [115, 80], b: [100, -8] };                            // téléphérique : a (côté +z), b (côté -z)
const CAMP = [-60, 100];

// ---------- Couleurs ----------
const BOIS = '#8a5a2b', BOIS_F = '#5f3d1e', BOIS_C = '#b5834a', BOIS_P = '#7a4e25';
const ROC = '#8d8476', ROC_F = '#6f6a60', ROC_C = '#a9a092', CORDE = '#5a4630', METAL = '#55595f';
const STRATES = ['#a89a86', '#958877', '#b8ab95', '#8c7f6e'];
const TMP = new THREE.Color();

// ---------- Petites briques ----------
const r2 = v => Math.round(v * 100) / 100;
// Poutre ou câble (boîte de section e × e) entre deux points, dessin seulement
const M4 = new THREE.Matrix4(), VA = new THREE.Vector3(), VB = new THREE.Vector3(), HAUT = new THREE.Vector3(0, 1, 0), COTE_X = new THREE.Vector3(1, 0, 0);
function barre(m, x0, y0, z0, x1, y1, z1, e, couleur) {
  VA.set(x0, y0, z0); VB.set(x1, y1, z1);
  const L = VA.distanceTo(VB);
  if (L < 0.02) return;
  const g = new THREE.BoxGeometry(e, e, L);
  M4.lookAt(VA, VB, Math.abs(y1 - y0) > 0.98 * L ? COTE_X : HAUT);
  M4.setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  g.applyMatrix4(M4);
  m.C.geos.push(m.C.colorer(g, couleur));
}
// Un bot peut-il marcher tout droit de (ax, az) à (bx, bz) ? (pas d'eau, pas de pente trop raide, pas de mur ni de maison)
function praticable(m, ax, az, bx, bz) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 0.8)), pas = L / n;
  let hp = m.hauteurTerrain(ax, az), libre = true;
  const test = (x, z, hs) => b => {
    if (!libre || !b.solide || b.rampe || b.maxY < hs + 0.65 || b.minY > hs + 1.7) return;
    if (b.cyl ? Math.hypot(x - b.cx, z - b.cz) < b.r + 0.5 : x + 0.5 > b.minX && x - 0.5 < b.maxX && z + 0.5 > b.minZ && z - 0.5 < b.maxZ) libre = false;
  };
  for (let i = 1; i <= n; i++) {
    const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n, hs = m.hauteurTerrain(x, z);
    if (hs < 0.4 || Math.abs(hs - hp) > pas * 1.5) return false;
    hp = hs;
    if (m.maisons.some(q => x > q.x0 - 0.8 && x < q.x1 + 0.8 && z > q.z0 - 0.8 && z < q.z1 + 0.8)) return false;
    m.pourBoites(x - 0.5, z - 0.5, x + 0.5, z + 0.5, test(x, z, hs));
    if (!libre) return false;
  }
  return true;
}
const distSeg = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
  const u = O.borner(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
  return Math.hypot(x - ax - dx * u, z - az - dz * u);
};

// Tour de guet en bois (la même que js/lieux.js) : deux volées de rampes, une plateforme à 6 m, un coffre en haut.
// Renvoie les points du graphe des bots (du pied jusqu'en haut).
function tourGuet(m, x, z, k) {
  const h = m.hauteurTerrain(x, z), Y1 = h + 3, Y2 = h + 6, LX = 3.5, LZ = 3.2;
  const toit = ['#7a3b2e', '#3d5a7a', '#5b6b3a'][k % 3];
  const modele = m.poserDecor('tour_de_guet', x, h, z, 0, { toit_tour: toit });
  const P = (x0, y0, z0, x1, y1, z1, c) => O.solide(m, x0, y0, z0, x1, y1, z1, c, { dessin: !modele });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P(x + sx * LX - 0.2, h - 1.5, z + sz * LZ - 0.2, x + sx * LX + 0.2, Y2 + 3.2, z + sz * LZ + 0.2, BOIS_F);
  O.rampe(m, x - 2.4, z - 2.2, h, x + 2.0, z - 2.2, Y1, 2, BOIS_C, !modele);     // volée 1 : du sol au palier
  P(x + 2.0, Y1 - 0.25, z - LZ, x + LX, Y1, z + LZ, BOIS);                        // palier
  O.rampe(m, x + 2.0, z + 2.2, Y1, x - 2.4, z + 2.2, Y2, 2, BOIS_C, !modele);     // volée 2 : du palier à la plateforme
  P(x - LX, Y2 - 0.3, z - LZ, x + LX, Y2, z + 1.2, BOIS);                         // plateforme (trou au-dessus de la volée 2)
  P(x - LX, Y2 - 0.3, z + 1.2, x - 2.4, Y2, z + LZ, BOIS);
  P(x + 2.0, Y2 - 0.3, z + 1.2, x + LX, Y2, z + LZ, BOIS);
  P(x - LX, Y2, z - LZ, x + LX, Y2 + 1, z - LZ + 0.12, BOIS_C);                   // garde-corps (on se cache derrière)
  P(x - LX, Y2, z + LZ - 0.12, x + LX, Y2 + 1, z + LZ, BOIS_C);
  P(x - LX, Y2, z - LZ, x - LX + 0.12, Y2 + 1, z + LZ, BOIS_C);
  P(x + LX - 0.12, Y2, z - LZ, x + LX, Y2 + 1, z + LZ, BOIS_C);
  P(x - 2.4, Y2, z + 1.2, x + 2.0, Y2 + 1, z + 1.32, BOIS_C);
  if (!modele) {
    for (const s of [-1, 1]) m.C.tournee(0.12, 0.16, Math.hypot(LZ * 2, 3), x + s * LX, Y1 + 1.5, z, s * Math.atan2(3, LZ * 2), 0, 0, BOIS_F);
    O.deco(m, x - LX - 0.3, Y2 + 3.05, z - LZ - 0.3, x + LX + 0.3, Y2 + 3.2, z + LZ + 0.3, BOIS_F);
    m.C.cone(x, Y2 + 3.2, z, 5.6, 2.1, toit, 4, 0, Math.PI / 4);
    O.lumiere(m, x - 0.12, Y2 + 2.6, z - 0.12, x + 0.12, Y2 + 2.9, z + 0.12, '#ffe2a0');
    O.deco(m, x - 0.03, Y2 + 2.9, z - 0.03, x + 0.03, Y2 + 3.05, z + 0.03, '#2b2d33');
  }
  O.coffre(m, x - 0.6, z - 2.2, { y: Y2, rot: Math.PI });
  O.pointButin(m, x + 1.6, z - 1, { y: Y2 });
  O.pointButin(m, x - 0.4, z + 0.2, { y: h });
  return { x, z, h, haut: Y2, chemin: [[x - 4.2, z - 2.2, h], [x + 2.75, z - 2.2, Y1], [x + 2.75, z + 2.2, Y1], [x - 2.95, z + 2.2, Y2], [x - 2.9, z - 1.4, Y2]] };
}

// Rocher plat au bord d'une falaise (perchoir) : une grosse dalle de roche et des marches taillées du côté du plateau.
// (vx, vz) : direction du plateau (d'où l'on arrive). Renvoie le dessus et les points du graphe des bots.
function rocherPlat(m, x, z, vx, vz) {
  const h = m.hauteurTerrain(x, z), H = 2.4, R = 3.3;
  O.colonne(m, x, h - 3, z, R, H + 3, ROC, { seg: 9 });
  m.C.cylindre(x, h + H - 0.05, z, R - 0.25, R + 0.15, 0.3, ROC_C, 9);
  for (let k = 0; k < 5; k++) {                                 // éclats de roche au pied
    const a = O.hache(x, z, 40 + k) * 6.28, d = R + 0.6, s = 0.35 + O.hache(x, z, 50 + k) * 0.4, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    O.deco(m, px - s, m.hauteurTerrain(px, pz) - 0.2, pz - s, px + s, m.hauteurTerrain(px, pz) + s * 0.9, pz + s, k % 2 ? ROC_F : ROC_C);
  }
  // marches (le long de l'axe le plus proche de la direction du plateau)
  const surX = Math.abs(vx) >= Math.abs(vz), sg = surX ? Math.sign(vx) : Math.sign(vz);
  const L = 5.6, bord = R - 0.4;
  const [xa, za, xb, zb] = surX ? [x + sg * (bord + L), z, x + sg * bord, z] : [x, z + sg * (bord + L), x, z + sg * bord];
  O.escalier(m, xa, za, m.hauteurTerrain(xa, za), xb, zb, h + H, 1.8, ROC_F);
  O.pointButin(m, x, z, { y: h + H });
  const dehorsX = surX ? sg : 0, dehorsZ = surX ? 0 : sg;
  return { x, z, y: h + H, chemin: [[xa + dehorsX * 1.5, za + dehorsZ * 1.5, m.hauteurTerrain(xa + dehorsX * 1.5, za + dehorsZ * 1.5)], [xb, zb, h + H], [x, z, h + H]] };
}

// Pont suspendu le long de z (à x = X) : tablier en planches de za à zb (dessus à ya et yb aux bouts, creux de 1 m au
// milieu), garde-corps en planches, pylônes de bois aux deux bouts, câbles et suspentes (dessin seulement).
function pontSuspendu(m, X, za, ya, zb, yb, { n = 14, creux = 1, larg = 3 } = {}) {
  const l = larg / 2, yT = u => ya + (yb - ya) * u - creux * 4 * u * (1 - u);
  for (let i = 0; i < n; i++) {
    const u0 = i / n, u1 = (i + 1) / n, y = yT((u0 + u1) / 2), z0 = za + (zb - za) * u0, z1 = za + (zb - za) * u1;
    O.solide(m, X - l, y - 0.35, z0, X + l, y, z1, i % 2 ? BOIS : BOIS_P);
    for (const s of [-1, 1]) {                                  // garde-corps : une planche à hauteur de poitrine
      const xr = X + s * (l - 0.08);
      O.solide(m, xr - 0.08, y + 0.82, z0, xr + 0.08, y + 1.0, z1, BOIS_C);
      O.deco(m, xr - 0.06, y, z0, xr + 0.06, y + 0.82, z0 + 0.12, BOIS_F);
    }
  }
  // pylônes et câbles porteurs
  const hp = 4.6, yc = u => ya + hp + (yb - ya) * u - (hp - 1.4 + creux) * 4 * u * (1 - u);
  for (const [z, y, sg] of [[za, ya, -1], [zb, yb, 1]]) {
    for (const s of [-1, 1]) O.colonne(m, X + s * (l + 0.35), y - 1.2, z + sg * 0.4, 0.22, hp + 1.4, BOIS_F, { seg: 8 });
    O.deco(m, X - l - 0.6, y + hp - 0.1, z + sg * 0.4 - 0.2, X + l + 0.6, y + hp + 0.25, z + sg * 0.4 + 0.2, BOIS_F);
    for (const s of [-1, 1]) barre(m, X + s * (l + 0.35), y + hp, z + sg * 0.4, X + s * (l + 0.35), y - 0.5, z + sg * 4.5, 0.06, CORDE); // haubans
  }
  const nc = 10;
  for (const s of [-1, 1]) {
    const xc = X + s * (l + 0.35);
    for (let i = 0; i < nc; i++) {
      const u0 = i / nc, u1 = (i + 1) / nc;
      barre(m, xc, yc(u0), za + (zb - za) * u0, xc, yc(u1), za + (zb - za) * u1, 0.09, CORDE);
    }
    for (let i = 1; i < n; i++) {                               // suspentes
      const u = i / n, z = za + (zb - za) * u;
      O.deco(m, xc - 0.025, yT(u) - 0.1, z - 0.025, xc + 0.025, yc(u), z + 0.025, CORDE);
    }
  }
  return { X, za, zb, ya, yb, yMilieu: yT(0.5) };
}

// Station de téléphérique : plateforme à 7 m sur pilotis, escalier, toit, grande roue du câble.
// (ex, ez) : direction de l'escalier (côté plateau, '+x', '-x', '+z' ou '-z'). Renvoie la plateforme et le graphe.
function gareTelepherique(m, x, z, cote_, k) {
  const h = m.hauteurTerrain(x, z), Y = h + 7, W = 7, l = W / 2;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) O.solide(m, x + sx * (l - 0.3) - 0.22, h - 1.5, z + sz * (l - 0.3) - 0.22, x + sx * (l - 0.3) + 0.22, Y + 3.6, z + sz * (l - 0.3) + 0.22, BOIS_F);
  O.plateforme(m, x, z, W, W, Y, BOIS, { epaisseur: 0.35 });
  // croisillons sous la plateforme
  for (const s of [-1, 1]) { barre(m, x - l + 0.3, h, z + s * (l - 0.3), x + l - 0.3, Y - 0.4, z + s * (l - 0.3), 0.14, BOIS_F); barre(m, x + s * (l - 0.3), h, z - l + 0.3, x + s * (l - 0.3), Y - 0.4, z + l - 0.3, 0.14, BOIS_F); }
  // escalier : le long d'un côté, il arrive au bord de la plateforme (ouverture dans le garde-corps)
  const L = 14, e = 1.2;
  const [xa, za, xb, zb] = {
    '+x': [x + l + L, z + l - e, x + l, z + l - e], '-x': [x - l - L, z - l + e, x - l, z - l + e],
    '+z': [x - l + e, z + l + L, x - l + e, z + l], '-z': [x + l - e, z - l - L, x + l - e, z - l],
  }[cote_];
  O.escalier(m, xa, za, m.hauteurTerrain(xa, za), xb, zb, Y, 1.8, BOIS_P);
  // garde-corps : 4 côtés, avec une ouverture là où l'escalier arrive
  const g = 1.0, ep = 0.12;
  const murs = { '-z': [x - l, z - l, x + l, z - l + ep], '+z': [x - l, z + l - ep, x + l, z + l], '-x': [x - l, z - l, x - l + ep, z + l], '+x': [x + l - ep, z - l, x + l, z + l] };
  for (const [nom, [x0, z0, x1, z1]] of Object.entries(murs)) {
    if (nom === cote_) {
      if (nom[1] === 'x') { O.solide(m, x0, Y, z0, x1, Y + g, Math.min(z1, za - 1.1), BOIS_C); O.solide(m, x0, Y, Math.max(z0, za + 1.1), x1, Y + g, z1, BOIS_C); }
      else { O.solide(m, x0, Y, z0, Math.min(x1, xa - 1.1), Y + g, z1, BOIS_C); O.solide(m, Math.max(x0, xa + 1.1), Y, z0, x1, Y + g, z1, BOIS_C); }
    } else O.solide(m, x0, Y, z0, x1, Y + g, z1, BOIS_C);
  }
  // toit à deux pentes et machinerie
  const toit = ['#7a3b2e', '#3d5a7a'][k % 2];
  for (const s of [-1, 1]) m.C.tournee(W + 0.8, 0.14, W / 2 + 0.6, x, Y + 4.25, z + s * (W / 4 + 0.05), s * 0.42, 0, 0, toit);
  O.deco(m, x - l - 0.3, Y + 3.5, z - 0.12, x + l + 0.3, Y + 4.85, z + 0.12, BOIS_F);
  m.C.cylindre(x, Y + 0.3, z, 0.5, 0.7, 1.6, METAL, 10);
  O.lumiere(m, x - 0.15, Y + 3.0, z - 0.15, x + 0.15, Y + 3.35, z + 0.15, '#ffd890');
  O.coffre(m, x - 1.6, z - 1.6, { y: Y, rot: 0 });
  O.pointButin(m, x + 1.4, z + 1.2, { y: Y });
  O.pointButin(m, x, z + l + 3, {});
  const dx = Math.sign(xa - xb), dz = Math.sign(za - zb);
  return { x, z, h, y: Y, roue: [x, Y + 2.7, z], chemin: [[xa + dx * 1.6, za + dz * 1.6, m.hauteurTerrain(xa + dx * 1.6, za + dz * 1.6)], [xb - dx * 0.9, zb - dz * 0.9, Y], [x, z, Y]] };
}

// Tente de toile (décor : on peut se cacher dedans), comme dans js/lieux.js. L'ouverture regarde +z tourné de « cap ».
function tente(m, x, z, h, cap, toile, toileF) {
  if (m.poserDecor('tente', x, h, z, cap + Math.PI, { toile })) return;
  const c = Math.cos(cap), s = Math.sin(cap);
  const P = (lx, ly, lz) => [x + lx * c + lz * s, h + ly, z - lx * s + lz * c];
  const W = 1.35, Ht = 1.65, L = 3.1, pan = Math.hypot(W, Ht), ang = Math.atan2(Ht, W);
  for (const k of [-1, 1]) { const [px, py, pz] = P(k * W / 2, Ht / 2, 0); m.C.tournee(pan, 0.07, L, px, py, pz, 0, cap, -k * ang, toile); }
  m.C.triangle(P(-W, 0, -L / 2), P(W, 0, -L / 2), P(0, Ht, -L / 2), toileF);
  for (const k of [-1, 1]) m.C.triangle(P(k * W, 0, L / 2), P(k * W * 0.42, 0, L / 2), P(0, Ht, L / 2), toileF);
  const [px, py, pz] = P(0, Ht + 0.02, 0);
  m.C.tournee(0.09, 0.09, L + 0.35, px, py, pz, 0, cap, 0, BOIS_F);
}

// Feu de camp (cercle de pierres, bûches, flammes), dessin seulement
function feuDeCamp(m, x, z, a0) {
  const h = m.hauteurTerrain(x, z);
  if (!m.poserDecor('feu_de_camp', x, h, z, a0)) {
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; O.deco(m, x + Math.cos(a) * 0.75 - 0.17, h - 0.05, z + Math.sin(a) * 0.75 - 0.17, x + Math.cos(a) * 0.75 + 0.17, h + 0.24, z + Math.sin(a) * 0.75 + 0.17, k % 2 ? ROC : ROC_F); }
    m.C.tournee(1.1, 0.16, 0.16, x, h + 0.14, z, 0, 0.5, 0.12, '#4a2f17'); m.C.tournee(1.1, 0.16, 0.16, x, h + 0.2, z, 0, 2.1, -0.12, '#4a2f17');
    O.lumiere(m, x - 0.24, h + 0.2, z - 0.24, x + 0.24, h + 0.62, z + 0.24, '#ff8a1f');
    O.lumiere(m, x - 0.12, h + 0.5, z - 0.12, x + 0.12, h + 0.95, z + 0.12, '#ffd23f');
  }
  m.anim.fumees.push({ x, y: h + 1.1, z });
}

// Tas de rondins (couché le long de x), solide
function rondins(m, x, z) {
  const h = m.hauteurTerrain(x, z);
  for (const [dz, dy] of [[-0.55, 0.32], [0, 0.32], [0.55, 0.32], [-0.28, 0.85], [0.28, 0.85], [0, 1.36]]) m.C.cylindre(x, h + dy, z + dz, 0.3, 0.3, 3.6, dy > 1 ? '#9b6a3f' : '#8a5a2b', 9, 0, 0, Math.PI / 2);
  O.solide(m, x - 1.8, h - 0.2, z - 0.85, x + 1.8, h + 1.62, z + 0.85, BOIS, { dessin: false });
}

// ================================================================================================
class CarteGorges extends Monde {
  constructor(g) {
    super(g, FORME);
    O.finirCarte(this, {
      rayonJeu: RAYON_JEU, apparition: 'dirigeable', apparitions: { libre: this.apparitionsSol },
      zoneCarte: null, centreEsprits: { x: 0, z: 0 }, mer: true, ilesLointaines: false,
      vueAccueil: { r: 235, h: 150 }, ambiance: {}, yVide: -30,
      objectifs: { pointsBots: this.perches, ponts: this.ponts.map(p => ({ x: p.X, z: r2((p.za + p.zb) / 2), y: r2(p.yMilieu) })) },
    });
  }

  // ----- Grille : numéro du point le plus proche -----
  indice(x, z) {
    const P = O.pas(this), N = this.N;
    const ix = O.borner(Math.round((x + this.DEMI) / P), 0, N - 1), iz = O.borner(Math.round((z + this.DEMI) / P), 0, N - 1);
    return iz * N + ix;
  }
  // Hauteur du plateau (avec les montagnes du bord, au-delà de 166 m du centre)
  plateau(x, z) {
    const b = this.bruits, r = Math.hypot(x, z);
    return 31 + (b.plat1(x / 85 + 20, z / 85 + 20) - 0.5) * 6 + (b.plat2(x / 23, z / 23) - 0.5) * 1.6 + 20 * O.lisse(166, 215, r);
  }
  // Distances du pied et du haut de la falaise (avec le bruit)
  piedHaut(x, z, t, s) {
    const b = piedFixe(t, s) + (this.bruits.larg(x / 30 + 5, z / 30 + 5) - 0.5) * 4;
    return [b, b + 10 - etroit(t) * 0.25];
  }
  // Hauteur d'un point, sans les ravins ni la mine ; this._f = part de falaise (0 : fond, 1 : plateau, -1 : rivière)
  hauteurPoint(x, z, d, t, s) {
    const r = Math.hypot(x, z);
    let h;
    if (d < 7.5) { h = -1.4 + 3.7 * O.lisse(4, 7.5, d); this._f = -1; }
    else {
      const [b, hh] = this.piedHaut(x, z, t, s), br = this.bruits;
      const k = O.lisse(b, hh, d + (br.roche(x / 9, z / 9) - 0.5) * 3);
      const f = 2.3 + (d - 7.5) * 0.07 + (br.fond(x / 11, z / 11) - 0.5) * 1.4 * O.lisse(8.5, 12, d);
      h = f + (this.plateau(x, z) - f) * k;
      this._f = k;
    }
    return h + (-7 - h) * O.lisse(255, 320, r);
  }
  hauteurBrute(x, z) { const [d, t, s] = infoVallee(x, z); return this.hauteurPoint(x, z, d, t, s); }

  // ----- Terrain -----
  genererTerrain() {
    const N = this.N, D = this.DEMI, P = O.pas(this), g = this.graine;
    const B = k => O.creerBruit(O.hasard(g + k));
    this.bruits = { plat1: B(1), plat2: B(2), fond: B(3), roche: B(4), larg: B(5), foret: B(6) };
    // 1) distance de chaque point de la grille au milieu de la vallée (segment par segment, seulement autour de chacun)
    const dist = new Float32Array(N * N).fill(1e9), rep = new Float32Array(N * N), cot = new Int8Array(N * N).fill(1);
    const RD = 125;
    for (let i = 0; i < LIGNE.length - 1; i++) {
      const [ax, az] = LIGNE[i], [bx, bz] = LIGNE[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - RD + D) / P)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + RD + D) / P));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - RD + D) / P)), j1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + RD + D) / P));
      for (let iz = j0; iz <= j1; iz++) {
        const z = -D + iz * P;
        for (let ix = i0; ix <= i1; ix++) {
          const x = -D + ix * P, k = iz * N + ix;
          let u = ((x - ax) * dx + (z - az) * dz) / L2; u = u < 0 ? 0 : u > 1 ? 1 : u;
          const d = Math.hypot(x - ax - dx * u, z - az - dz * u);
          if (d < dist[k]) { dist[k] = d; rep[k] = ax + dx * u; cot[k] = dx * (z - az) - dz * (x - ax) >= 0 ? 1 : -1; }
        }
      }
    }
    // 2) les ravins : une pente douce taillée dans la falaise, du fond jusqu'au plateau
    this.ravins = RAVINS.map(([t, s, L]) => {
      const [bx, bz] = cote(t, piedFixe(t, s) - 5, s), [nx, nz] = dehors(t, s);
      return { t, s, bx, bz, nx, nz, L, w: 4.5, yB: this.hauteurBrute(bx, bz), yE: this.plateau(bx + nx * L, bz + nz * L) - 0.3 };
    });
    // 3) le relief
    this._falaise = new Float32Array(N * N); this._marque = new Uint8Array(N * N);
    O.terrainDepuis(this, (x, z) => {
      const k = this.indice(x, z);
      let h = this.hauteurPoint(x, z, dist[k], rep[k], cot[k]);
      this._falaise[k] = this._f;
      for (const rv of this.ravins) { const s = this.surfaceRavin(rv, x, z); if (s < h) { h = s; this._marque[k] = 1; } }
      return h;
    }, { montagnes: [], zoneNeige: O.NULLE_PART, zoneDesert: O.NULLE_PART });
    this.H0 = this.H.slice();      // relief avant la mine (son toit reprend cette hauteur)
    this.creuserMine();
    // la rivière (pour le décor des berges : algues, bois flotté…)
    this.rivieres = [LIGNE.map(p => [p[0], p[1]])];
    this.riviere = this.rivieres[0];
  }
  surfaceRavin(rv, x, z) {
    const vx = x - rv.bx, vz = z - rv.bz, a = vx * rv.nx + vz * rv.nz;
    if (a < -10 || a > rv.L + 26) return Infinity;
    const l = Math.abs(vx * rv.nz - vz * rv.nx);
    if (l > 40) return Infinity;
    const base = a <= 0 ? rv.yB : a >= rv.L ? rv.yE + (a - rv.L) * 0.25 : rv.yB + (rv.yE - rv.yB) * a / rv.L;
    return base + Math.max(0, l - rv.w) * 3;
  }
  // La mine : une tranchée droite (le long de z) creusée du fond de la cuvette du hameau jusqu'au plateau,
  // couverte d'un toit de roche (genererLieux) : de dehors, on voit une entrée dans la falaise.
  creuserMine() {
    const N = this.N, D = this.DEMI, P = O.pas(this);
    const [bx, bz] = cote(HAMEAU_T, piedFixe(HAMEAU_T, 1) - 4, 1);
    const x = -D + Math.round((bx + D) / P) * P;                 // sur une ligne de la grille : sol plat de 5 m
    const zA = bz, yA = this.hauteurTerrain(x, zA);
    const zB = zA + (this.plateau(x, zA + 55) - yA) / 0.5, yB = this.hauteurTerrain(x, zB);
    this.mine = { x, zA, zB, yA, yB };
    const i0 = Math.max(0, Math.floor((x - 9 + D) / P)), i1 = Math.min(N - 1, Math.ceil((x + 9 + D) / P));
    const j0 = Math.max(0, Math.floor((zA - 2 + D) / P)), j1 = Math.min(N - 1, Math.ceil((zB + D) / P));
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const px = -D + ix * P, pz = -D + iz * P, k = iz * N + ix;
      const s = this.fondMine(pz) + Math.max(0, Math.abs(px - x) - 3.2) * 30;
      if (s < this.H[k]) { this.H[k] = s; this._marque[k] = 2; }
    }
  }
  fondMine(z) { const M = this.mine; return M.yA + (M.yB - M.yA) * O.borner((z - M.zA) / (M.zB - M.zA), 0, 1); }
  creuserRiviere() {}
  creuserLac() {}
  genererRoutes() {}
  genererSecrets() {}

  // Distance réelle du haut de la falaise (on part du milieu de la vallée vers le côté s, jusqu'au plateau)
  bordReel(t, s) {
    for (let d = 8; d < 70; d += 0.5) {
      const [x, z] = cote(t, d, s);
      if (this.hauteurTerrain(x, z) > this.plateau(x, z) - 0.8) return d;
    }
    return 40;
  }
  piedReel(t, s) {
    for (let d = 8; d < 60; d += 0.5) {
      const [x, z] = cote(t, d, s);
      if (this.hauteurTerrain(x, z) > 7) return d - 3;
    }
    return 18;
  }
  reserver(x0, z0, x1, z1) { this.reserves.push({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) }); }

  // ----- Lieux, maisons, ponts, perchoirs, mine, téléphérique (+ le graphe des bots à la fin) -----
  genererLieux() {
    this.perches = []; this.ponts = [];
    const sol = (x, z) => this.hauteurTerrain(x, z);
    // --- le Hameau des Mineurs (au fond de la cuvette) ---
    const [px, pz] = cote(HAMEAU_T, 22, 1);
    this.place = { x: px, z: pz };
    MAISONS.forEach(([x, z, style, choix]) => {
      const porte = choix ?? (Math.abs(px - x) > Math.abs(pz - z) ? (px < x ? 2 : 3) : (pz < z ? 0 : 1));
      O.maison(this, x, z, { style, porte, w: 8, d: 8, etage: false });
    });
    O.lieu(this, 'Hameau des Mineurs', r2(px), r2(pz), 24);
    // --- la Mine des Échos ---
    this.construireMine();
    // --- les ponts suspendus ---
    const noms = ['Pont des Vautours', 'Les Étroits', 'Pont Branlant'];
    PONTS_X.forEach((X, i) => {
      const z0 = zMilieu(X);
      const bout = sens => {
        let z = z0;
        while (Math.abs(z - z0) < 90 && sol(X, z) < this.plateau(X, z) - 0.6) z += sens * 0.5;
        return z + sens * 1.0;
      };
      const za = bout(-1), zb = bout(1), ya = sol(X, za), yb = sol(X, zb);
      this.aplanir(X - 2.5, za - 3.5, X + 2.5, za + 0.3, ya, 3);
      this.aplanir(X - 2.5, zb - 0.3, X + 2.5, zb + 3.5, yb, 3);
      this.ponts.push(pontSuspendu(this, X, za, ya, zb, yb));
      O.lieu(this, noms[i], X, r2(z0), 20);
      O.pointButin(this, X, r2(za + (zb - za) * 0.42), { y: this.ponts[i].yMilieu });
      this.reserver(X - 3, za - 5, X + 3, zb + 5);
    });
    // --- les passerelles au-dessus de la rivière ---
    this.passerelles = PASSERELLES_T.map(t => {
      const x = Math.round(t * 2) / 2, z0 = zMilieu(x);
      const bout = sens => { let z = z0; while (Math.abs(z - z0) < 30 && sol(x, z) < 2.0) z += sens * 0.5; return z + sens * 1.2; };
      const za = bout(-1), zb = bout(1), y = Math.max(sol(x, za), sol(x, zb)) + 0.25;
      O.pont(this, x, za, x, zb, y, { larg: 2.4, garde: 0.9, piliers: 5, couleur: BOIS, couleurPilier: BOIS_F });
      this.reserver(x - 2, za - 1, x + 2, zb + 1);
      return { x, za, zb, y };
    });
    // --- les tours de guet ---
    this.tours = TOURS.map(([x, z], k) => {
      this.aplanir(x - 4.5, z - 4.5, x + 4.5, z + 4.5, sol(x, z), 4);
      const tg = tourGuet(this, x, z, k);
      this.perches.push({ x: r2(tg.chemin[4][0]), y: r2(tg.haut), z: r2(tg.chemin[4][1]) });
      this.reserver(x - 6, z - 5, x + 6, z + 5);
      return tg;
    });
    O.lieu(this, 'Belvédère du Faucon', TOURS[1][0], TOURS[1][1], 14);
    O.lieu(this, 'Corniche du Guet', TOURS[2][0], TOURS[2][1], 14);
    // --- les rochers plats au bord des falaises ---
    this.rochersPlats = ROCHERS_PLATS.map(([t, s]) => {
      const d = this.bordReel(t, s) + 4.2, [x, z] = cote(t, d, s), [nx, nz] = dehors(t, s);
      const rp = rocherPlat(this, r2(x), r2(z), nx, nz);
      this.perches.push({ x: rp.x, y: r2(rp.y), z: rp.z });
      this.reserver(x - 5, z - 5, x + 5, z + 5);
      return rp;
    });
    // --- le téléphérique arrêté ---
    this.construireTelepherique();
    // --- le Camp des Bûcherons ---
    this.construireCamp();
    // --- la cascade, au bout est de la vallée (décor) ---
    this.construireCascade();
    // --- le graphe des bots (tout ce qui bloque est posé, sauf les arbres et les rochers, qui l'éviteront) ---
    this.construireGraphe();
  }

  construireMine() {
    const M = this.mine, x = M.x, sol = (px, pz) => this.hauteurTerrain(px, pz);
    // hauteur du relief d'avant la mine (le toit la reprend)
    const H = this.H; this.H = this.H0;
    const avant = (px, pz) => this.hauteurTerrain(px, pz);
    const toits = [];
    for (let z = M.zA; z < M.zB - 1; z += 2.5) {
      const z1 = Math.min(z + 2.5, M.zB);
      let haut = -Infinity;
      for (const ox of [-5.4, -2.5, 0, 2.5, 5.4]) for (const oz of [z, z1]) haut = Math.max(haut, avant(x + ox, oz));
      toits.push([z, z1, haut]);
    }
    this.H = H;
    let entree = null, sortie = null;
    for (const [z0, z1, haut] of toits) {
      const bas = this.fondMine(z1) + 2.9;
      if (haut - bas < 0.5) continue;
      // un bloc de roche du plafond de la galerie jusqu'au relief d'avant (la tranchée ne se voit pas de dehors)
      O.solide(this, x - 5.6, bas, z0, x + 5.6, haut + 0.06, z1, '#8b8a86');
      if (entree === null) entree = z0;
      sortie = z1;
    }
    M.entree = entree; M.sortie = sortie;
    // étais de bois tous les 5 m, lanternes, rails
    for (let z = (entree ?? M.zA) + 1; z < (sortie ?? M.zB) - 0.5; z += 5) {
      const y = this.fondMine(z), plafond = y + 2.9;
      for (const s of [-1, 1]) O.deco(this, x + s * 2.35 - 0.14, y - 0.3, z - 0.14, x + s * 2.35 + 0.14, plafond, z + 0.14, BOIS_F);
      O.deco(this, x - 2.55, plafond - 0.3, z - 0.16, x + 2.55, plafond, z + 0.16, BOIS);
      if (Math.round(z) % 2 === 0) O.lumiere(this, x - 0.14, plafond - 0.75, z - 0.14 + 0.4, x + 0.14, plafond - 0.4, z + 0.14 + 0.4, '#ffcf70');
    }
    for (const s of [-0.55, 0.55]) {
      barre(this, x + s, M.yA + 0.08, M.zA - 3, x + s, M.yA + 0.08, M.zA, 0.09, '#6b6f76');
      barre(this, x + s, M.yA + 0.08, M.zA, x + s, M.yB + 0.08, M.zB, 0.09, '#6b6f76');
    }
    for (let z = M.zA - 2; z < M.zB; z += 1.6) { const y = this.fondMine(z); O.deco(this, x - 0.85, y - 0.05, z - 0.12, x + 0.85, y + 0.05, z + 0.12, '#5a3a1e'); }
    // cadre de l'entrée (côté hameau) et de la sortie (sur le plateau)
    for (const [z, sens] of [[(entree ?? M.zA) - 0.2, 1], [(sortie ?? M.zB) + 0.2, -1]]) {
      const y = this.fondMine(z);
      for (const s of [-1, 1]) O.solide(this, x + s * 2.6 - 0.25, y - 0.5, z - 0.25, x + s * 2.6 + 0.25, y + 3.4, z + 0.25, BOIS_F);
      O.deco(this, x - 3.2, y + 3.1, z - 0.3, x + 3.2, y + 3.6, z + 0.3, BOIS_F);
      O.deco(this, x - 1.4, y + 3.65, z - 0.06 * sens, x + 1.4, y + 4.35, z + 0.06 * sens, '#d9c28f');  // panneau
      O.lumiere(this, x - 0.15, y + 2.4, z - 0.15 - 0.3 * sens, x + 0.15, y + 2.75, z + 0.15 - 0.3 * sens, '#ffcf70');
    }
    // wagonnet devant l'entrée, caisses, chevalement à la sortie
    // (le wagonnet a déraillé à côté des rails : il ne bouche pas l'entrée)
    const xw = x - 4.6, zw = M.zA - 4.5, yw = sol(xw, zw);
    O.solide(this, xw - 0.75, yw + 0.35, zw - 1.0, xw + 0.75, yw + 1.35, zw + 1.0, '#6b6f76');
    for (const s of [-1, 1]) for (const oz of [-0.6, 0.6]) this.C.cylindre(xw + s * 0.78, yw + 0.3, zw + oz, 0.28, 0.28, 0.12, '#2b2d33', 10, 0, 0, Math.PI / 2);
    O.deco(this, xw - 0.6, yw + 1.35, zw - 0.85, xw + 0.6, yw + 1.55, zw + 0.85, '#4a4038');
    O.caisse(this, x + 4.5, M.zA - 4, { s: 1.1 }); O.caisse(this, x + 5.3, M.zA - 2.5, { s: 0.9, couleur: '#a8743f' });
    const zs = (sortie ?? M.zB) + 4, ys = sol(x, zs);
    for (const s of [-1, 1]) { barre(this, x + s * 2.6, ys, zs - 1.5, x + s * 0.4, ys + 7, zs, 0.25, BOIS_F); barre(this, x + s * 2.6, ys, zs + 1.5, x + s * 0.4, ys + 7, zs, 0.25, BOIS_F); }
    this.C.cylindre(x, ys + 7, zs, 1.3, 1.3, 0.22, METAL, 16, 0, 0, Math.PI / 2);
    // butin : dans la mine (un coffre doré au milieu) et à la sortie
    const zm = M.zA + (M.zB - M.zA) * 0.55;
    O.coffre(this, x + 1.4, zm, { y: this.fondMine(zm), rot: -Math.PI / 2, dore: true });
    for (const f of [0.3, 0.75]) { const z = M.zA + (M.zB - M.zA) * f; O.pointButin(this, x - 1.2, z, { y: this.fondMine(z) }); }
    O.pointButin(this, x + 2.5, zs + 2, {});
    O.lieu(this, 'Mine des Échos', r2(x), r2(zs + 4), 14);
    this.reserver(x - 7, M.zA - 6, x + 7, M.zB + 9);
  }

  construireTelepherique() {
    const A = GARES.a, B = GARES.b;
    this.aplanir(A[0] - 5, A[1] - 5, A[0] + 5, A[1] + 5, this.hauteurTerrain(A[0], A[1]), 4);
    this.aplanir(B[0] - 5, B[1] - 5, B[0] + 5, B[1] + 5, this.hauteurTerrain(B[0], B[1]), 4);
    const ga = gareTelepherique(this, A[0], A[1], '+z', 0), gb = gareTelepherique(this, B[0], B[1], '-z', 1);
    this.gares = [ga, gb];
    for (const g of this.gares) { this.perches.push({ x: g.x, y: r2(g.y), z: g.z }); this.reserver(g.x - 6, g.z - 6, g.x + 6, g.z + 6); }
    this.reserver(A[0] - 3, A[1] + 3, A[0] + 3, A[1] + 20); this.reserver(B[0] - 3, B[1] - 20, B[0] + 3, B[1] - 3);
    // deux câbles (dessin), avec un creux au milieu
    const [ax, ay, az] = ga.roue, [bx, by, bz] = gb.roue, L = Math.hypot(bx - ax, bz - az);
    const px = -(bz - az) / L, pz = (bx - ax) / L, creux = 6;
    const pos = (u, s) => [ax + (bx - ax) * u + px * s * 0.9, ay + (by - ay) * u - creux * 4 * u * (1 - u), az + (bz - az) * u + pz * s * 0.9];
    for (const s of [-1, 1]) for (let i = 0; i < 16; i++) { const p = pos(i / 16, s), q = pos((i + 1) / 16, s); barre(this, ...p, ...q, 0.1, '#2b2d33'); }
    for (const g of this.gares) this.C.cylindre(g.roue[0], g.roue[1], g.roue[2], 1.5, 1.5, 0.25, METAL, 16, 0, Math.atan2(bx - ax, bz - az), Math.PI / 2);
    // la cabine, arrêtée au-dessus du vide (on peut se poser sur son toit en sautant du dirigeable : coffre doré)
    const u = 0.46, [cx, cy, cz] = pos(u, 0), y0 = cy - 4.2;
    O.solide(this, cx - 1.4, y0, cz - 1.4, cx + 1.4, y0 + 2.5, cz + 1.4, '#c0392b');
    O.solide(this, cx - 1.55, y0 + 2.5, cz - 1.55, cx + 1.55, y0 + 2.75, cz + 1.55, '#f3ecdc');
    for (const [x0, z0, x1, z1] of [[-1.42, -1.0, -1.38, 1.0], [1.38, -1.0, 1.42, 1.0], [-1.0, -1.42, 1.0, -1.38], [-1.0, 1.38, 1.0, 1.42]]) this.V.push({ minX: cx + x0, minY: y0 + 1.1, minZ: cz + z0, maxX: cx + x1, maxY: y0 + 2.2, maxZ: cz + z1 });
    O.deco(this, cx - 0.08, y0 + 2.75, cz - 0.08, cx + 0.08, cy, cz + 0.08, METAL);
    O.deco(this, cx - 0.9, cy - 0.15, cz - 0.15, cx + 0.9, cy + 0.15, cz + 0.15, METAL);
    O.coffre(this, cx, cz, { y: y0 + 2.75, dore: true });
    this.cabine = { x: r2(cx), y: r2(y0 + 2.75), z: r2(cz) };
    O.lieu(this, 'Téléphérique Endormi', B[0], B[1], 16);
  }

  construireCamp() {
    const [x, z] = CAMP, h = this.hauteurTerrain(x, z);
    this.aplanir(x - 9, z - 9, x + 9, z + 9, h, 6);
    const toiles = [['#c8553d', '#9c3f2c'], ['#3d7ac8', '#2c5a96'], ['#d9a441', '#a87b2a']];
    for (let k = 0; k < 3; k++) {
      const a = 0.6 + k * 2.1, tx = x + Math.cos(a) * 5, tz = z + Math.sin(a) * 5;
      tente(this, tx, tz, this.hauteurTerrain(tx, tz), Math.atan2(-Math.cos(a), -Math.sin(a)), ...toiles[k]);
      O.pointButin(this, tx, tz, {});
    }
    feuDeCamp(this, x, z, 0.4);
    rondins(this, x - 8, z - 4); rondins(this, x + 7.5, z + 5.5);
    const sx = x + 3.2, sz = z - 6.5, sh = this.hauteurTerrain(sx, sz);
    if (!this.poserDecor('souche', sx, sh, sz, 0.8)) this.C.cylindre(sx, sh - 0.2, sz, 0.45, 0.55, 0.75, BOIS_F, 9);
    O.colonne(this, sx, sh - 0.2, sz, 0.45, 0.75, BOIS_F, { dessin: false });
    barre(this, sx - 0.1, sh + 0.55, sz, sx + 0.5, sh + 1.25, sz + 0.2, 0.07, '#6b4423');   // la hache plantée
    O.deco(this, sx - 0.12, sh + 0.45, sz - 0.03, sx + 0.12, sh + 0.75, sz + 0.03, METAL);
    O.caisse(this, x - 3, z + 7, { s: 1.1 }); O.caisse(this, x - 1.7, z + 7.4, { s: 0.9, couleur: '#a8743f' });
    O.coffre(this, x + 2.2, z + 2.6, { rot: 0.4 });
    const lx = x - 6, lz = z + 3, lh = this.hauteurTerrain(lx, lz);
    const lanterne = this.poserDecor('lanterne_piquet', lx, lh, lz, 0);
    O.solide(this, lx - 0.07, lh - 0.3, lz - 0.07, lx + 0.07, lh + 2.1, lz + 0.07, BOIS_F, { dessin: !lanterne });
    if (!lanterne) O.lumiere(this, lx - 0.16, lh + 1.75, lz - 0.16, lx + 0.16, lh + 2.1, lz + 0.16, '#ffcf70');
    O.lieu(this, 'Camp des Bûcherons', x, z, 18);
    this.reserver(x - 11, z - 9, x + 11, z + 9);
  }

  construireCascade() {
    // le bout est de la vallée : la rivière sort de la falaise en cascade. L'eau suit la pente de la falaise
    // (des bandes d'eau posées 0,35 m au-dessus de la roche), avec de l'écume en bas.
    const [ax, az] = LIGNE[LIGNE.length - 2], [bx, bz] = LIGNE[LIGNE.length - 1], L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L, uz = (bz - az) / L, sol = d => this.hauteurTerrain(bx + ux * d, bz + uz * d);
    let d0 = 0;
    while (d0 < 40 && sol(d0) < 1.5) d0 += 0.5;
    let d1 = d0;
    while (d1 < 70 && sol(d1) < this.plateau(bx + ux * d1, bz + uz * d1) - 1) d1 += 0.5;
    const pts = [];
    for (let d = d0 - 1.5; d <= d1 + 3; d += 1.5) pts.push([bx + ux * d, Math.max(0.1, sol(d)) + 0.35, bz + uz * d]);
    for (let i = 0; i < pts.length - 1; i++) {
      planche(this, pts[i], pts[i + 1], 6, 0.3, i % 2 ? '#cfe8f5' : '#bfe0f0');
      planche(this, pts[i], pts[i + 1], 3.2, 0.42, '#eef8fd');
    }
    for (let k = 0; k < 7; k++) {
      const a = (k / 6 - 0.5) * 6, px = bx + ux * (d0 - 2) - uz * a, pz = bz + uz * (d0 - 2) + ux * a;
      this.C.sphere(px, 0.3, pz, 0.9 + O.hache(px, pz, 60) * 0.7, '#f4fbff', 1, 0.55, 1, 8);
    }
    this.cascade = { x: r2(bx + ux * d0), z: r2(bz + uz * d0) };
  }


  // ----- Graphe des bots : berges, plateaux, ponts, passerelles, ravins, mine, tours, rochers, gares, maisons -----
  construireGraphe() {
    const nv = this.nav = { noeuds: [], liens: [], sauts: [] };
    const sol = (x, z) => this.hauteurTerrain(x, z);
    const pt = (x, z, y = sol(x, z)) => O.noeud(this, r2(x), r2(z), r2(y));
    const lier = (a, b) => O.lien(this, a, b);
    const P = i => nv.noeuds[i];
    const sur = (i, j) => praticable(this, P(i)[0], P(i)[1], P(j)[0], P(j)[1]);
    // raccroche le point i aux points les plus proches d'une liste (jusqu'à n liens, à moins de dMax)
    const raccrocher = (i, liste, n = 2, dMax = 48) => {
      const tries = liste.filter(j => j !== i).map(j => [j, Math.hypot(P(j)[0] - P(i)[0], P(j)[1] - P(i)[1])]).filter(e => e[1] < dMax).sort((a, b) => a[1] - b[1]);
      let k = 0;
      for (const [j] of tries) { if (k >= n) break; if (sur(i, j)) { lier(i, j); k++; } }
      return k;
    };
    // 1) le fond de la vallée : un chemin sur chaque berge, et les deux bouts (autour de la source et de la cascade)
    const berges = { 1: [], '-1': [] };
    for (const s of [1, -1]) {
      for (let t = -150; t <= 150; t += 18.75) {
        const pied = this.piedReel(t, s);
        let d = O.borner((7.5 + pied) / 2, 10, 16), [x, z] = cote(t, d, s);
        if (!this.libreDeMaison(x, z, 1.5)) { d = 10; [x, z] = cote(t, d, s); }       // pas dans une maison du hameau
        const h = sol(x, z);
        if (Math.hypot(x, z) > 166 || h < 1.2 || h > 7 || !this.libreDeMaison(x, z, 1.5)) continue;
        berges[s].push(pt(x, z));
      }
      for (let i = 1; i < berges[s].length; i++) if (sur(berges[s][i - 1], berges[s][i])) lier(berges[s][i - 1], berges[s][i]);
    }
    const fond = [...berges[1], ...berges[-1]];
    for (const [t, u] of [[-LONG, -1], [LONG, 1]]) {
      const [ax, az] = u < 0 ? LIGNE[1] : LIGNE[LIGNE.length - 2], [bx, bz] = u < 0 ? LIGNE[0] : LIGNE[LIGNE.length - 1], L = Math.hypot(bx - ax, bz - az);
      const x = bx + (bx - ax) / L * 13, z = bz + (bz - az) / L * 13;
      if (sol(x, z) < 1.2 || sol(x, z) > 8) continue;
      const i = pt(x, z); raccrocher(i, fond, 2, 40); fond.push(i);
    }
    // 2) les plateaux : une grille de 30 m
    const plateaux = [];
    for (let gz = -150; gz <= 150; gz += 30) for (let gx = -150; gx <= 150; gx += 30) {
      const x = gx + (gz % 60 === 0 ? 0 : 15), z = gz;
      if (Math.hypot(x, z) > 152) continue;
      const k = this.indice(x, z), h = sol(x, z);
      if (this._falaise[k] < 0.995 || this._marque[k] || h < 24) continue;
      if (Math.abs(sol(x + 2, z) - sol(x - 2, z)) > 2 || Math.abs(sol(x, z + 2) - sol(x, z - 2)) > 2) continue;
      if (!this.libreDeMaison(x, z, 1.5) || !this.zoneLibre(x, z, 1.2)) continue;
      plateaux.push(pt(x, z));
    }
    for (const i of plateaux) for (const j of plateaux) {
      if (j <= i) continue;
      const d = Math.hypot(P(j)[0] - P(i)[0], P(j)[1] - P(i)[1]);
      if (d < 36 && sur(i, j)) lier(i, j);
    }
    // 3) les ponts suspendus : un point avant chaque bout, un au milieu du tablier
    for (const p of this.ponts) {
      const a = pt(p.X, p.za - 3.5), m = pt(p.X, (p.za + p.zb) / 2, p.yMilieu), b = pt(p.X, p.zb + 3.5);
      lier(a, m); lier(m, b);
      raccrocher(a, plateaux, 2); raccrocher(b, plateaux, 2);
    }
    // 4) les passerelles
    for (const q of this.passerelles) {
      const a = pt(q.x, q.za - 1.5), b = pt(q.x, q.zb + 1.5);
      lier(a, b);
      raccrocher(a, fond, 2, 30); raccrocher(b, fond, 2, 30);
    }
    // 5) les ravins : en bas, au milieu, en haut
    for (const rv of this.ravins) {
      const at = a => [rv.bx + rv.nx * a, rv.bz + rv.nz * a];
      const bas = pt(...at(-3)), mil = pt(...at(rv.L * 0.5)), haut = pt(...at(rv.L + 7));
      lier(bas, mil); lier(mil, haut);
      raccrocher(bas, fond, 2, 30); raccrocher(haut, plateaux, 2);
    }
    // 6) la mine
    {
      const M = this.mine, x = M.x, zIn = f => M.zA + (M.zB - M.zA) * f;
      const bas = pt(x, M.zA - 4), m1 = pt(x, zIn(0.3), this.fondMine(zIn(0.3))), m2 = pt(x, zIn(0.7), this.fondMine(zIn(0.7))), haut = pt(x, (M.sortie ?? M.zB) + 7);
      O.chaine(this, bas, m1, m2, haut);
      raccrocher(bas, fond, 2, 30); raccrocher(haut, plateaux, 2);
    }
    // 7) les tours de guet, les rochers plats, les gares du téléphérique (le pied est raccroché aux plateaux)
    for (const tg of [...this.tours, ...this.rochersPlats, ...this.gares]) {
      const ids = tg.chemin.map(([x, z, y]) => pt(x, z, y));
      O.chaine(this, ...ids);
      raccrocher(ids[0], plateaux, 2);
    }
    // autour des tours : deux coins à l'ouest (le côté du pied de la rampe), pour en faire le tour sans buter sur les poteaux
    for (const tg of this.tours) {
      const pied = nv.noeuds.findIndex(n => n[0] === r2(tg.chemin[0][0]) && n[1] === r2(tg.chemin[0][1]));
      for (const sz of [-1, 1]) {
        const x = tg.x - 7, z = tg.z + sz * 7;
        if (sol(x, z) < 20) continue;
        const c = pt(x, z);
        if (pied >= 0 && sur(c, pied)) lier(c, pied);
        raccrocher(c, plateaux, 2, 50);
      }
    }
    // 8) les maisons du hameau : un point devant la porte, un dedans
    {
      const place = pt(this.place.x, this.place.z), hameau = [place];
      raccrocher(place, fond, 3, 40);
      for (const q of this.maisons) {
        const mx = (q.x0 + q.x1) / 2, mz = (q.z0 + q.z1) / 2;
        const [dx, dz] = [[0, -1], [0, 1], [-1, 0], [1, 0]][q.porte];
        const [px, pz] = [[mx, q.z0], [mx, q.z1], [q.x0, mz], [q.x1, mz]][q.porte];
        const dehorsI = pt(px + dx * 1.8, pz + dz * 1.8), dedans = pt(px - dx * 2.6, pz - dz * 2.6, q.h0);
        lier(dehorsI, dedans);
        raccrocher(dehorsI, [...hameau, ...fond], 2, 40);
        hameau.push(dehorsI);
      }
    }
    // on garde seulement ce qu'on peut atteindre depuis le premier point (les autres sont retirés)
    this.elaguerGraphe();
    // couloirs : arbres, rochers et champignons n'y seront pas posés
    this.couloirs = [...nv.liens, ...nv.sauts].map(([a, b]) => [P(a)[0], P(a)[1], P(b)[0], P(b)[1]]);
  }
  elaguerGraphe() {
    const nv = this.nav, n = nv.noeuds.length, adj = Array.from({ length: n }, () => []);
    for (const [a, b] of nv.liens) { adj[a].push(b); adj[b].push(a); }
    for (const [a, b] of nv.sauts) adj[a].push(b);
    const vu = new Uint8Array(n), pile = [0]; vu[0] = 1;
    while (pile.length) for (const v of adj[pile.pop()]) if (!vu[v]) { vu[v] = 1; pile.push(v); }
    const nouveau = new Int32Array(n).fill(-1);
    let k = 0;
    for (let i = 0; i < n; i++) if (vu[i]) nouveau[i] = k++;
    this.navRetires = n - k;
    nv.noeuds = nv.noeuds.filter((_, i) => vu[i]);
    nv.liens = nv.liens.filter(([a, b]) => vu[a] && vu[b]).map(([a, b]) => [nouveau[a], nouveau[b]]);
    nv.sauts = nv.sauts.filter(([a, b]) => vu[a] && vu[b]).map(([a, b]) => [nouveau[a], nouveau[b]]);
  }
  // loin des chemins des bots ?
  horsCouloir(x, z, marge) {
    for (const [ax, az, bx, bz] of this.couloirs || []) {
      if (Math.min(ax, bx) - marge > x || Math.max(ax, bx) + marge < x || Math.min(az, bz) - marge > z || Math.max(az, bz) + marge < z) continue;
      if (distSeg(x, z, ax, az, bx, bz) < marge) return false;
    }
    return true;
  }
  // un point du sol libre pour un objet de rayon r : pas dans l'eau, pas sur une falaise, loin des constructions et des chemins
  coinLibre(x, z, r, { hMin = 1.6, pente = 1.2 } = {}) {
    const h = this.hauteurTerrain(x, z);
    if (h < hMin || Math.hypot(x, z) > 200) return false;
    const k = this.indice(x, z);
    if (this._marque[k]) return false;
    if (Math.abs(this.hauteurTerrain(x + 1.5, z) - this.hauteurTerrain(x - 1.5, z)) > pente * 3 || Math.abs(this.hauteurTerrain(x, z + 1.5) - this.hauteurTerrain(x, z - 1.5)) > pente * 3) return false;
    if (!this.libreDeMaison(x, z, r + 1.5) || this.dansLieu(x, z, -6)) return false;
    if (!this.horsCouloir(x, z, r + 1.2) || !this.zoneLibre(x, z, r + 0.6)) return false;
    return true;
  }

  // ----- Arbres (bosquets de sapins sur les plateaux, feuillus au fond) et rochers (pour se cacher) -----
  genererArbresRochers() {
    const r = O.hasard(this.graine + 31), foret = this.bruits.foret;
    let n = 0;
    for (let essai = 0; essai < 6000 && n < 175; essai++) {
      const x = (r() * 2 - 1) * 185, z = (r() * 2 - 1) * 185, u = r(), s = 0.85 + r() * 0.55, esp = r();
      const R = Math.hypot(x, z), h = this.hauteurTerrain(x, z), k = this.indice(x, z), f = this._falaise[k];
      if (R > 188 || (R > 160 && h > 46)) continue;
      const surPlateau = f >= 0.995 && h > 24, auFond = f >= 0 && f < 0.02 && h > 1.8 && h < 6;
      if (!surPlateau && !auFond) continue;
      const dense = foret(x / 45, z / 45);
      if (surPlateau ? (dense < 0.56 && u > 0.05) : u > 0.18) continue;
      if (!this.coinLibre(x, z, 1.2 * s)) continue;
      O.arbre(this, r2(x), r2(z), auFond ? 'feuillu' : esp < 0.74 ? 'sapin' : 'feuillu', r2(s));
      n++;
    }
    // rochers : la moitié près du bord des falaises (pour les tireurs), le reste partout
    const q = O.hasard(this.graine + 32);
    let m = 0;
    for (let essai = 0; essai < 4000 && m < 95; essai++) {
      const t = (q() * 2 - 1) * 150, s = q() < 0.5 ? 1 : -1, x0 = (q() * 2 - 1) * 158, z0 = (q() * 2 - 1) * 158, bord = q() < 0.5, taille = 1.1 + q() * 1.4;
      let x = x0, z = z0;
      if (bord) [x, z] = cote(t, this.piedHaut(...cote(t, 30, s), t, s)[1] + 3 + q() * 12, s);
      if (Math.hypot(x, z) > 158) continue;
      if (!this.coinLibre(x, z, taille)) continue;
      O.rocher(this, r2(x), r2(z), r2(taille));
      m++;
    }
  }

  // ----- Butin : maisons, puis le fond de la vallée et les plateaux (environ 60 points en tout) -----
  genererPointsButin() {
    const r = O.hasard(this.graine + 33);
    for (const q of this.maisons) for (let k = 0; k < 2; k++) this.pointsButin.push({ x: r2(q.x0 + 1.5 + r() * (q.w - 3)), z: r2(q.z0 + 1.5 + r() * (q.d - 3)), y: q.h0 + 0.1 });
    let fond = 0, haut = 0;
    for (let essai = 0; essai < 3000 && (fond < 14 || haut < 16); essai++) {
      const x = (r() * 2 - 1) * 155, z = (r() * 2 - 1) * 155;
      if (Math.hypot(x, z) > 152 || !this.coinLibre(x, z, 0.4)) continue;
      const f = this._falaise[this.indice(x, z)], h = this.hauteurTerrain(x, z);
      if (f >= 0 && f < 0.02 && h < 6 && fond < 14) { O.pointButin(this, r2(x), r2(z)); fond++; }
      else if (f >= 0.995 && h > 24 && haut < 16 && this.pointsButin.every(p => Math.hypot(p.x - x, p.z - z) > 18)) { O.pointButin(this, r2(x), r2(z)); haut++; }
    }
  }

  // ----- Champignons (au bord des plateaux : on saute et on plane au-dessus de la vallée), fontaines, apparitions -----
  genererBonus() {
    this.trampolines = []; this.sources = [];
    // (on essaie plusieurs places, un peu plus loin du bord à chaque fois, jusqu'à en trouver une libre)
    for (const [t, s] of [[-105, -1], [-62, 1], [22, -1], [104, 1], [-138, 1], [128, -1]]) {
      const bord = this.bordReel(t, s);
      for (const [dt, dd] of [[0, 6], [4, 6], [-4, 6], [0, 9], [6, 9], [-6, 9], [0, 13]]) {
        const [x, z] = cote(t + dt, bord + dd, s);
        if (this.coinLibre(x, z, 1.4)) { O.champignon(this, r2(x), r2(z)); break; }
      }
    }
    for (const [t, d, s] of [[-140, 13, 1], [6, 10, -1], [96, 12, 1]]) {
      for (const dt of [0, 5, -5, 10]) {
        const [x, z] = cote(t + dt, d, s);
        if (this.coinLibre(x, z, 1.4)) { O.champignon(this, r2(x), r2(z)); break; }
      }
    }
    // fontaines de soin : sur la place du hameau et au camp
    const fontaine = (x, z) => this.sources.push({ id: this.sources.length, x: r2(x), y: r2(this.hauteurTerrain(x, z)), z: r2(z) });
    fontaine(this.place.x - 3, this.place.z + 2);
    fontaine(CAMP[0] - 4, CAMP[1] - 5);
    // coffres dorés : la cabine et la mine (posés dorés) ; un coffre de tour sur deux
    let k = 0;
    for (const c of this.coffres) if (!c.dore && Math.abs(c.y - this.hauteurTerrain(c.x, c.z)) > 4) c.dore = k++ % 2 === 0;
    // apparitions au sol (pour les modes qui en ont besoin) : des points du graphe, au fond et sur les plateaux,
    // seulement à ciel ouvert (le lot L1 pose le joueur avec un rayon lâché de y = 160 : un point dans la mine, sous
    // 17 m de roche, le mettrait en haut de la falaise)
    const N = this.nav.noeuds, libre = [];
    const pas = Math.max(1, Math.floor(N.length / 30));   // (répartis sur toute la carte)
    for (let i = 0; i < N.length && libre.length < 24; i += pas) {
      const [x, z, y] = N[i];
      if (Math.abs(y - this.hauteurTerrain(x, z)) > 0.3 || Math.hypot(x, z) > RAYON_JEU - 8 || this.hauteurTerrain(x, z) < 1.5) continue;
      if (!O.cielOuvert(this, x, z)) continue;
      libre.push({ x, z, ry: O.regarder(x, z, 0, 0) });
    }
    this.apparitionsSol = libre;
  }

  // ----- Sol -----
  biome() { return 'prairie'; }
  couleurSol(x, z, h, n, c) {
    const k = this.indice(x, z), f = this._falaise[k], mq = this._marque[k], r = Math.hypot(x, z);
    if (h < 0.4) return c.set(n > 0.5 ? '#8c8a70' : '#7e7c64');                     // lit de la rivière
    if (mq === 2) return c.set(n > 0.5 ? '#6e5a44' : '#62503c');                    // sol de la mine
    if (mq === 1) return c.set(n > 0.5 ? '#a8957a' : '#9c896e');                    // éboulis des ravins
    if (f < 0) return c.set(n > 0.5 ? '#cdbb92' : '#c2ae85');                       // berges
    if (f > 0.04 && f < 0.97) return c.set(STRATES[Math.floor(h / 2.2 + (n - 0.5) * 1.6) & 3]); // falaise : strates
    if (h > 49 + n * 2) return c.set(n > 0.5 ? '#f2f5f8' : '#e4eaf0');              // neige des sommets
    if (h < 1.2) return c.set('#e6d4a2');                                           // plage (au loin)
    c.setHSL(0.24 + n * 0.07, 0.42, 0.33 + n * 0.09);                               // herbe
    if (r > 170) c.lerp(TMP.set('#8f8a80'), O.lisse(170, 215, r) * 0.55);           // montagnes du bord
    return c;
  }
  poidsSol(x, z, h, w) {
    const k = this.indice(x, z), f = this._falaise[k], mq = this._marque[k], r = Math.hypot(x, z);
    if (h < 1.2 || f < 0) return O.poidsUnique(w, O.SABLE);
    if (mq === 2) return O.poidsUnique(w, O.CHEMIN);
    if (mq === 1) return O.melangerPoids(O.poidsUnique(w, O.CHEMIN), O.ROCHE, 0.5);
    if (f > 0.04 && f < 0.97) return O.poidsUnique(w, O.ROCHE);
    if (h > 50) return O.poidsUnique(w, O.NEIGE);
    O.poidsUnique(w, O.HERBE);
    if (r > 170) O.melangerPoids(w, O.ROCHE, O.lisse(170, 215, r) * 0.6);
    return w;
  }
}

// Planche (dessin) posée de p0 à p1 : large de « larg » à l'horizontale, épaisse de « ep »
function planche(m, p0, p1, larg, ep, couleur) {
  VA.set(...p0); VB.set(...p1);
  const L = VA.distanceTo(VB);
  if (L < 0.02) return;
  const g = new THREE.BoxGeometry(larg, ep, L);
  M4.lookAt(VA, VB, HAUT);
  M4.setPosition((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2);
  g.applyMatrix4(M4);
  m.C.geos.push(m.C.colorer(g, couleur));
}

// pret: true depuis le lot L1 (26 déc. 2026) : vraie partie de Tireurs d'élite jouée jusqu'au bout (20 bots, staff
// seulement, aucun bot bloqué plus de 10 s, aucune erreur). Qualité basse : plus légère que l'île (règle d'avant le lot
// L6) ; le budget d'après L6 demande encore de fusionner et d'alléger arbres et rochers (175 objets, 352 726 triangles).
export default { id: 'gorges', nom: 'Gorges des Échos', version: 1, graine: 270412, pret: true, Classe: CarteGorges };
