// Carte « Cratère Lunaire » (id lune) du mode 🌙 Lune (lot L9, docs/PLAN-MODES-ET-CARTES.md § 2 et § 5).
// Un sol de poussière grise plein de cratères (3 géants, 17 plus petits dont un champ de météorites), des rochers,
// un ciel noir étoilé avec une grosse planète bleue. Au milieu des cratères, la Station Pleine-Lune (base originale) :
// des modules ronds reliés par des tubes sur pilotis (on passe dessous), une serre sous un dôme de verre (on y entre par
// deux portes), un observatoire avec un escalier (perchoir), des panneaux solaires ; plus loin, les Antennes Bavardes,
// le Rocher du Lapin (perchoir) et le Pas de Tir avec sa fusée et sa tour de lancement à 3 étages (perchoir).
// Pas d'arbres, pas de mer : c'est fait pour les grands sauts (gravité faible du mode Lune).
// Zone jouable : 360 × 360 m (rayon de jeu 180 m, centré sur (0, 0)) ; au-delà, des collines de poussière.
//
// Règles suivies (contrat en tête de js/cartes.js) :
// - tout est fabriqué en CODE, à l'identique chez l'hôte et chez chaque invité : aucun Math.random, aucune date, rien
//   qui dépende de la qualité graphique ou des modèles chargés. Le hasard vient de O.hasard(graine + k) ou de O.hache ;
// - le ciel (étoiles, planète, dôme de verre transparent) est du DESSIN seulement, ajouté dans creerDecor ;
// - x vers l'est, z vers le sud.
//
// Briques en plus de js/carte_outils.js (gardées ICI, comme le demande le plan) : barre, module, tube, domeVerre,
// portique (tour de lancement à étages), fusee, antenne, caillou (bloc de roche), praticable (un bot peut-il marcher tout droit de A à B ?),
// et le ciel lunaire (creerCielLunaire).
import * as THREE from 'three';
import { Monde } from './monde.js';
import * as O from './carte_outils.js';

const FORME = { demi: 200 };   // ignoré avant le lot L6 (monde paramétrable)
const RAYON_JEU = 180;

// ---------- Le plan ----------
const S = [40, -30];          // Station Pleine-Lune (module central)
const DOME = [40, -60];       // la serre sous verre (au nord de la station)
const R_DOME = 12;
const TIR = [100, -78];       // Pas de Tir (fusée + tour de lancement)
const LAPIN = [-128, -18];    // Rocher du Lapin
const ANTENNES = [-25, -12];  // Antennes Bavardes
const CHAMP = [15, 118];      // Champ de Météorites
// Les 3 cratères géants (R : rayon, D : profondeur, Hr : hauteur du rebord, pic : piton au milieu)
const GEANTS = [
  { nom: 'Grand Cratère', x: -70, z: 55, R: 46, D: 11, Hr: 5, pic: 9 },
  { nom: 'Cratère Crumble', x: 85, z: 80, R: 34, D: 9, Hr: 4, pic: 0 },
  { nom: 'Cratère Galet', x: -60, z: -95, R: 38, D: 10, Hr: 4.5, pic: 5 },
];

// ---------- Couleurs ----------
const BLANC = '#e9edf1', BLANC_C = '#f6f8fa', GRIS = '#9aa1a9', ACIER = '#5d646d', ACIER_F = '#3f454d';
const ROUGE = '#c8402e', ORANGE = '#e8862a', JAUNE = '#f2c230', BETON = '#73767c', VIOLET = '#7b4fd6';
const POUSSIERE = new THREE.Color('#a9a7a2'), TMP = new THREE.Color();

// ---------- Petites briques ----------
const r2 = v => Math.round(v * 100) / 100;
const smax = (a, b, k) => (a + b + Math.sqrt((a - b) * (a - b) + k * k)) / 2;   // maximum « arrondi »
const M4 = new THREE.Matrix4(), VA = new THREE.Vector3(), VB = new THREE.Vector3(), HAUT = new THREE.Vector3(0, 1, 0), COTE_X = new THREE.Vector3(1, 0, 0);
// Poutre (boîte de section e × e) entre deux points, dessin seulement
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
// Un bot peut-il marcher tout droit de (ax, az) à (bx, bz) ? (pas de pente trop raide, pas de mur ni de bâtiment)
function praticable(m, ax, az, bx, bz) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 0.8)), pas = L / n;
  let hp = m.hauteurTerrain(ax, az), libre = true;
  const test = (x, z, hs) => b => {
    if (!libre || !b.solide || b.rampe || b.maxY < hs + 0.65 || b.minY > hs + 1.7) return;
    if (b.cyl ? Math.hypot(x - b.cx, z - b.cz) < b.r + 0.5 : x + 0.5 > b.minX && x - 0.5 < b.maxX && z + 0.5 > b.minZ && z - 0.5 < b.maxZ) libre = false;
  };
  for (let i = 1; i <= n; i++) {
    const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n, hs = m.hauteurTerrain(x, z);
    if (Math.abs(hs - hp) > pas * 1.5) return false;
    hp = hs;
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

// Module rond de la station : cylindre blanc, bande de couleur, hublots allumés, toit en dôme aplati (ou plat).
// sauf : côtés sans hublot (là où arrive un tube) parmi '+x', '-x', '+z', '-z'.
function module(m, x, z, y, r, H, bande, { plat = false, sauf = [] } = {}) {
  m.C.cylindre(x, y - 0.6, z, r, r, H + 0.6, BLANC, 22);
  m.C.cylindre(x, y + H * 0.62, z, r + 0.06, r + 0.06, 0.5, bande, 22);
  m.C.cylindre(x, y - 0.6, z, r + 0.12, r + 0.12, 0.9, GRIS, 22);                 // socle
  O.colonne(m, x, y - 1, z, r, H + 1, BLANC, { dessin: false, seg: 22 });
  if (plat) {
    m.C.cylindre(x, y + H - 0.05, z, r + 0.2, r + 0.2, 0.3, GRIS, 22);
  } else {
    m.C.sphere(x, y + H, z, r * 0.98, BLANC_C, 1, 0.26, 1, 22);
    m.ajouterBoite(Monde.cylindre(x, z, r * 0.78, y + H, y + H + r * 0.17, { type: 'maison' }));
    m.ajouterBoite(Monde.cylindre(x, z, r * 0.45, y + H + r * 0.17, y + H + r * 0.25, { type: 'maison' }));
  }
  const hy = y + H * 0.38;
  for (const [nom, dx, dz] of [['+x', 1, 0], ['-x', -1, 0], ['+z', 0, 1], ['-z', 0, -1]]) {
    if (sauf.includes(nom)) continue;
    for (const k of [-1, 1]) {
      const t = k * r * 0.42, px = x + dx * (r - 0.12) + (dz ? t : 0), pz = z + dz * (r - 0.12) + (dx ? t : 0);
      const ex = dx ? 0.3 : 0.55, ez = dz ? 0.3 : 0.55;
      O.lumiere(m, px - ex, hy - 0.35, pz - ez, px + ex, hy + 0.35, pz + ez, '#ffe6a8');
      O.deco(m, px - ex - 0.08, hy - 0.45, pz - ez - 0.08, px + ex + 0.08, hy - 0.33, pz + ez + 0.08, ACIER);
    }
  }
}
// Tube de liaison sur pilotis, droit le long de x ou de z, de a à b (on passe dessous : bas du tube à y + 2,3 m)
function tube(m, surX, a, b, c, y) {
  const [a0, a1] = a < b ? [a, b] : [b, a], L = a1 - a0, m0 = (a0 + a1) / 2, yc = y + 3.5;
  if (surX) {
    O.solide(m, a0, y + 2.3, c - 1.3, a1, y + 4.7, c + 1.3, BLANC, { dessin: false });
    m.C.cylindre(m0, yc, c, 1.2, 1.2, L, BLANC, 14, 0, 0, Math.PI / 2);
  } else {
    O.solide(m, c - 1.3, y + 2.3, a0, c + 1.3, y + 4.7, a1, BLANC, { dessin: false });
    m.C.cylindre(c, yc, m0, 1.2, 1.2, L, BLANC, 14, Math.PI / 2, 0, 0);
  }
  const n = Math.max(1, Math.round(L / 3));
  for (let i = 0; i <= n; i++) {
    const p = a0 + 0.3 + (L - 0.6) * i / n;
    if (surX) m.C.cylindre(p, yc, c, 1.32, 1.32, 0.25, GRIS, 14, 0, 0, Math.PI / 2);
    else m.C.cylindre(c, yc, p, 1.32, 1.32, 0.25, GRIS, 14, Math.PI / 2, 0, 0);
  }
  for (let i = 1; i < Math.max(2, Math.round(L / 4)); i++) {     // pilotis (décor : on ne s'y cogne pas)
    const p = a0 + L * i / Math.max(2, Math.round(L / 4));
    for (const s of [-1, 1]) {
      const [px, pz] = surX ? [p, c + s * 0.9] : [c + s * 0.9, p];
      O.deco(m, px - 0.12, m.hauteurTerrain(px, pz) - 0.3, pz - 0.12, px + 0.12, y + 2.4, pz + 0.12, ACIER);
    }
  }
}
// Dôme de verre (la serre) : un mur bas de panneaux blancs (avec 2 portes, à l'est et à l'ouest), puis une coupole de
// verre (dessinée dans creerDecor). Collisions : une colonne par panneau, et 4 disques empilés pour la coupole.
function domeVerre(m, x, z, y, R) {
  const n = 36, portes = [0, Math.PI];
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) / n * Math.PI * 2;
    if (portes.some(p => Math.abs(Math.atan2(Math.sin(a - p), Math.cos(a - p))) < 0.13)) continue;
    const px = x + Math.cos(a) * R, pz = z + Math.sin(a) * R;
    m.C.tournee(2.15, 4.2, 0.3, px, y + 1.9, pz, 0, -a - Math.PI / 2, 0, BLANC);
    m.C.tournee(2.2, 0.35, 0.36, px, y + 3.3, pz, 0, -a - Math.PI / 2, 0, '#7fb3d5');
    O.colonne(m, px, y - 1, pz, 1.15, 5, BLANC, { dessin: false });
  }
  for (const p of portes) {                                       // cadres des portes
    for (const s of [-1, 1]) {
      const a = p + s * 0.16, px = x + Math.cos(a) * R, pz = z + Math.sin(a) * R;
      O.solide(m, px - 0.3, y - 0.5, pz - 0.3, px + 0.3, y + 4.2, pz + 0.3, ACIER);
    }
    const px = x + Math.cos(p) * R, pz = z + Math.sin(p) * R;
    O.deco(m, px - (Math.cos(p) ? 0.3 : 2.4), y + 3.9, pz - (Math.cos(p) ? 2.4 : 0.3), px + (Math.cos(p) ? 0.3 : 2.4), y + 4.3, pz + (Math.cos(p) ? 2.4 : 0.3), ACIER);
    O.lumiere(m, px - 0.2, y + 3.4, pz - 0.2, px + 0.2, y + 3.8, pz + 0.2, '#9fe3ff');
  }
  // coupole (collision en 4 disques) et ses arceaux (dessin)
  for (const [y0, y1, r] of [[4, 7, 11.6], [7, 10, 10.2], [10, 13, 7.8], [13, 15.2, 4.6]]) m.ajouterBoite(Monde.cylindre(x, z, r * R / 12, y + y0, y + y1, { type: 'maison' }));
  for (let k = 0; k < 8; k++) {
    const b = k * Math.PI / 4;
    for (let i = 0; i < 6; i++) {
      const f0 = i / 6 * Math.PI / 2, f1 = (i + 1) / 6 * Math.PI / 2;
      barre(m, x + R * Math.cos(f0) * Math.cos(b), y + 4 + R * Math.sin(f0), z + R * Math.cos(f0) * Math.sin(b),
        x + R * Math.cos(f1) * Math.cos(b), y + 4 + R * Math.sin(f1), z + R * Math.cos(f1) * Math.sin(b), 0.22, BLANC_C);
    }
  }
  for (let i = 0; i < 24; i++) {
    const a0 = i / 24 * Math.PI * 2, a1 = (i + 1) / 24 * Math.PI * 2;
    barre(m, x + Math.cos(a0) * R, y + 4.1, z + Math.sin(a0) * R, x + Math.cos(a1) * R, y + 4.1, z + Math.sin(a1) * R, 0.35, GRIS);
  }
}
// Tour de lancement à étages (comme une tour de guet, répétée) : à chaque étage, une rampe côté -z, un palier, une rampe
// côté +z, une plateforme percée au-dessus de la 2e rampe. sens = +1 : on monte vers +x d'abord ; -1 : vers -x.
// Renvoie les points du graphe des bots, du pied jusqu'en haut.
function portique(m, x, z, y, niveaux, sens) {
  const LX = 3.5, LZ = 3.2, X = d => x + sens * d, haut = y + 6 * niveaux;
  const P = (xa, y0, z0, xb, y1, z1, c) => O.solide(m, Math.min(xa, xb), y0, z0, Math.max(xa, xb), y1, z1, c);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P(x + sx * LX - 0.22, y - 1, z + sz * LZ - 0.22, x + sx * LX + 0.22, haut + 3.2, z + sz * LZ + 0.22, ORANGE);
  const chemin = [[X(-4.2), z - 2.2, y]];
  for (let k = 0; k < niveaux; k++) {
    const y0 = y + 6 * k, Y1 = y0 + 3, Y2 = y0 + 6;
    O.rampe(m, X(-2.4), z - 2.2, y0, X(2.0), z - 2.2, Y1, 2, GRIS);
    P(X(2.0), Y1 - 0.25, z - LZ, X(LX), Y1, z + LZ, ACIER);
    O.rampe(m, X(2.0), z + 2.2, Y1, X(-2.4), z + 2.2, Y2, 2, GRIS);
    P(X(-LX), Y2 - 0.3, z - LZ, X(LX), Y2, z + 1.2, ACIER);
    P(X(-LX), Y2 - 0.3, z + 1.2, X(-2.4), Y2, z + LZ, ACIER);
    P(X(2.0), Y2 - 0.3, z + 1.2, X(LX), Y2, z + LZ, ACIER);
    for (const s of [-1, 1]) barre(m, x + s * LX, y0, z - LZ, x - s * LX, Y2 - 0.3, z - LZ, 0.14, ORANGE);   // croisillons
    for (const s of [-1, 1]) barre(m, x + s * LX, y0, z + LZ, x - s * LX, Y2 - 0.3, z + LZ, 0.14, ORANGE);
    chemin.push([X(2.75), z - 2.2, Y1], [X(2.75), z + 2.2, Y1], [X(-2.95), z + 2.2, Y2], [X(-2.9), z - 2.2, Y2]);
  }
  // garde-corps en haut (le côté +sens, celui du palier, reste ouvert : c'est là qu'arrive la passerelle de la fusée)
  P(X(-LX), haut, z - LZ, X(LX), haut + 1, z - LZ + 0.12, JAUNE);
  P(X(-LX), haut, z + LZ - 0.12, X(LX), haut + 1, z + LZ, JAUNE);
  P(X(-LX) - 0.06 * sens, haut, z - LZ, X(-LX) + 0.06 * sens, haut + 1, z + LZ, JAUNE);
  P(X(-2.4), haut, z + 1.2, X(2.0), haut + 1, z + 1.32, JAUNE);
  O.deco(m, x - LX - 0.3, haut + 3.05, z - LZ - 0.3, x + LX + 0.3, haut + 3.3, z + LZ + 0.3, ORANGE);
  O.lumiere(m, x - 0.2, haut + 3.3, z - 0.2, x + 0.2, haut + 3.7, z + 0.2, '#ff3b30');
  return { x, z, haut, chemin };
}
// Fusée de décor sur son pas de tir : corps blanc à bandes rouges, hublots, ailerons, pointe rouge, tuyère
function fusee(m, x, z, y) {
  const r = 2.4, H = 18;
  m.C.cylindre(x, y + 1.6, z, r, r, H, BLANC_C, 20);
  for (const yb of [4.5, 11, 16.5]) m.C.cylindre(x, y + 1.6 + yb, z, r + 0.05, r + 0.05, 0.9, ROUGE, 20);
  m.C.cone(x, y + 1.6 + H, z, r, 5, ROUGE, 20);
  m.C.cylindre(x, y + 0.2, z, r * 0.55, r * 0.85, 1.4, ACIER_F, 14);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4, px = x + Math.cos(a) * (r + 0.9), pz = z + Math.sin(a) * (r + 0.9);
    m.C.tournee(0.25, 4.2, 2.2, px, y + 3.3, pz, 0, -a, 0, ROUGE);
  }
  for (const yh of [13.5, 15]) O.lumiere(m, x + r - 0.1, y + 1.6 + yh - 0.35, z - 0.35, x + r + 0.08, y + 1.6 + yh + 0.35, z + 0.35, '#9fe3ff');
  m.ajouterBoite(Monde.cylindre(x, z, r, y - 0.5, y + 1.6 + H + 2, { type: 'maison' }));
  m.ajouterBoite(Monde.cylindre(x, z, r * 0.5, y + 1.6 + H + 2, y + 1.6 + H + 4.2, { type: 'maison' }));
  return y + 1.6 + H + 5;
}
// Bloc de roche lunaire (dessin à facettes + collision ronde). Pas un rocher « de l'île » : ceux-là ont de la mousse
// verte ou de la neige selon le biome. Celui-ci est gris foncé, et on ne peut pas le casser.
const ROCS = ['#6f6d6a', '#7d7a76', '#605e5b', '#888580', '#56544f'];
function caillou(m, x, z, s) {
  const h = m.hauteurTerrain(x, z), k = O.hache(x, z, 5);
  const g = new THREE.DodecahedronGeometry(s, 0);
  g.scale(1.15 + O.hache(x, z, 6) * 0.3, 0.6 + O.hache(x, z, 7) * 0.3, 1);
  g.rotateY(k * 6.28); g.rotateX((O.hache(x, z, 8) - 0.5) * 0.4);
  g.translate(x, h + s * 0.12, z);
  g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));   // (comme les boîtes : avec un index)
  m.C.geos.push(m.C.colorer(g, ROCS[Math.floor(k * ROCS.length)]));
  m.ajouterBoite(Monde.cylindre(x, z, s * 1.05, h - 1, h + s * 0.7, { type: 'maison' }));
  (m.blocs || (m.blocs = [])).push({ x, z, s });
}
// Antenne : mât d'acier, treillis, parabole, lumière rouge au sommet
function antenne(m, x, z, H, cap) {
  const h = m.hauteurTerrain(x, z);
  O.solide(m, x - 1.2, h - 0.5, z - 1.2, x + 1.2, h + 0.8, z + 1.2, BETON);
  O.colonne(m, x, h + 0.8, z, 0.3, H, GRIS, { seg: 8 });
  for (let k = 0; k < Math.floor(H / 2); k++) {
    const y0 = h + 0.8 + k * 2;
    barre(m, x - 0.55, y0, z, x + 0.55, y0 + 2, z, 0.07, ACIER); barre(m, x, y0, z - 0.55, x, y0 + 2, z + 0.55, 0.07, ACIER);
  }
  const yd = h + 0.8 + H * 0.72, dx = Math.cos(cap), dz = Math.sin(cap);
  m.C.cone(x + dx * 1.1, yd, z + dz * 1.1, 2.4, 1.1, BLANC, 18, 0, -cap, -Math.PI / 2 - 0.5);
  barre(m, x + dx * 1.1, yd, z + dz * 1.1, x + dx * 2.6, yd + 0.6, z + dz * 2.6, 0.08, ACIER);
  O.lumiere(m, x - 0.2, h + 0.8 + H, z - 0.2, x + 0.2, h + 1.2 + H, z + 0.2, '#ff3b30');
}

// ================================================================================================
class CarteLune extends Monde {
  constructor(g) {
    super(g, FORME);
    O.finirCarte(this, {
      rayonJeu: RAYON_JEU, apparition: 'dirigeable', apparitions: { libre: this.apparitionsSol },
      zoneCarte: null, centreEsprits: { x: 0, z: 0 }, mer: false, ilesLointaines: false,
      vueAccueil: { r: 265, h: 150 }, ambiance: { nuit: 0.85 }, yVide: -30,
      objectifs: { pointsBots: this.perches, station: { x: S[0], z: S[1] }, fusee: { x: TIR[0] - 3, z: TIR[1] } },
    });
  }

  // ----- Relief -----
  base(x, z) {
    const b = this.bruits;
    return 14 + (b.b1(x / 120 + 3, z / 120 + 3) - 0.5) * 8 + (b.b2(x / 35, z / 35) - 0.5) * 2.4 + (b.b3(x / 9, z / 9) - 0.5) * 0.5;
  }
  hauteurPoint(x, z) {
    let h = this.base(x, z);
    for (const c of this.crateres) {
      const dx = x - c.x, dz = z - c.z;
      if (Math.abs(dx) > c.R * 3 || Math.abs(dz) > c.R * 3) continue;
      const u = Math.hypot(dx, dz) / c.R;
      if (u < 1) h += -c.D + (c.D + c.Hr) * u * u + (c.pic ? c.pic * Math.exp(-((u / 0.2) ** 2)) : 0);
      else if (u < 3) h += c.Hr * Math.exp(-(((u - 1) / 0.45) ** 2));
    }
    // dalles de la station et du pas de tir
    h += (this.hStation - h) * (1 - O.lisse(46, 60, Math.hypot(x - S[0], z - S[1])));
    h += (this.hTir - h) * (1 - O.lisse(16, 26, Math.hypot(x - TIR[0], z - TIR[1])));
    // collines de poussière tout autour
    const r = Math.hypot(x, z);
    h += 12 * O.lisse(190, 260, r) + 8 * O.lisse(240, 330, r) * this.bruits.b1(x / 40, z / 40);
    return smax(h, 3.5, 2);
  }
  placerCrateres() {
    const L = GEANTS.map((c, i) => ({ ...c, id: i, geant: true, rayons: 11 + i * 2 }));
    const r = O.hasard(this.graine + 7), loin = (x, z, p, d) => Math.hypot(x - p[0], z - p[1]) > d;
    let n = 0;
    for (let e = 0; e < 500 && n < 6; e++) {                           // champ de météorites : 6 petits cratères serrés
      const a = r() * 6.283, d = r() * 27, R = 3.5 + r() * 5;
      const x = r2(CHAMP[0] + Math.cos(a) * d), z = r2(CHAMP[1] + Math.sin(a) * d);
      if (L.some(c => Math.hypot(c.x - x, c.z - z) < (c.R + R) * (c.geant ? 1.15 : 0.8))) continue;
      L.push({ x, z, R: r2(R), D: r2(R * 0.32), Hr: r2(R * 0.22), pic: 0, id: L.length, rayons: 0 });
      n++;
    }
    n = 0;
    for (let e = 0; e < 3000 && n < 11; e++) {                         // 11 cratères moyens, ailleurs
      const x = r2((r() * 2 - 1) * 168), z = r2((r() * 2 - 1) * 168), R = 6 + r() * 12;
      if (Math.hypot(x, z) > 168 - R * 0.3) continue;
      if (!loin(x, z, S, 70 + R) || !loin(x, z, DOME, 40 + R) || !loin(x, z, TIR, 34 + R) || !loin(x, z, LAPIN, 16 + R) || !loin(x, z, ANTENNES, 18 + R)) continue;
      if (L.some(c => Math.hypot(c.x - x, c.z - z) < c.R + R + (c.geant ? 10 : 6))) continue;
      L.push({ x, z, R: r2(R), D: r2(R * 0.33), Hr: r2(R * 0.2), pic: 0, id: L.length, rayons: R > 13 ? 8 : 0 });
      n++;
    }
    return L;
  }
  genererTerrain() {
    const g = this.graine, B = k => O.creerBruit(O.hasard(g + k));
    this.bruits = { b1: B(1), b2: B(2), b3: B(3), b4: B(4) };
    this.crateres = this.placerCrateres();
    this.hStation = this.base(S[0], S[1]);
    this.hTir = this.base(TIR[0], TIR[1]);
    O.terrainDepuis(this, (x, z) => this.hauteurPoint(x, z), { montagnes: [], zoneNeige: O.NULLE_PART, zoneDesert: O.NULLE_PART });
  }
  creuserRiviere() {}
  creuserLac() {}
  genererRoutes() {}
  genererSecrets() {}
  reserver(x0, z0, x1, z1) { this.reserves.push({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) }); }

  // ----- Lieux : la station, le pas de tir, les antennes, le rocher du lapin (+ le graphe des bots à la fin) -----
  genererLieux() {
    this.perches = []; this.chaines = [];
    this.construireStation();
    this.construirePasDeTir();
    this.construireAntennes();
    this.construireLapin();
    for (const c of this.crateres) if (c.geant) O.lieu(this, c.nom, c.x, c.z, c.R);
    O.lieu(this, 'Champ de Météorites', CHAMP[0], CHAMP[1], 30);
    const pic = GEANTS[0];
    this.perches.push({ x: pic.x, y: r2(this.hauteurTerrain(pic.x, pic.z)), z: pic.z });
    this.construireGraphe();
  }

  construireStation() {
    const [x, z] = S, y = this.hStation;
    // modules : central, Dortoir (ouest), Labo (est), Observatoire (sud, toit plat + escalier)
    module(this, x, z, y, 7, 6, VIOLET, { sauf: ['+x', '-x', '+z', '-z'] });
    module(this, x - 24, z, y, 5.5, 5, '#3d7ac8', { sauf: ['+x'] });
    module(this, x + 24, z, y, 5.5, 5, '#2fa37a', { sauf: ['-x'] });
    const ox = x, oz = z + 24;
    module(this, ox, oz, y, 5.5, 5, ORANGE, { plat: true, sauf: ['-z'] });
    // tubes (sur pilotis)
    tube(this, true, x - 24 + 5.2, x - 6.7, z, y);
    tube(this, true, x + 6.7, x + 24 - 5.2, z, y);
    tube(this, false, z + 6.7, oz - 5.2, x, y);
    tube(this, false, z - 6.7, DOME[1] + R_DOME - 0.4, x, y);
    // l'observatoire : escalier le long de x, côté est, garde-corps (poteaux) et télescope sur le toit
    const ey = y + 5, ez = oz + 3.5;
    O.escalier(this, ox + 4.3 + 11, ez, this.hauteurTerrain(ox + 4.3 + 11, ez), ox + 4.3, ez, ey, 1.8, GRIS);
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2;
      if (Math.cos(a) > 0.55 && Math.sin(a) > 0.35) continue;                 // ouverture en haut de l'escalier
      O.deco(this, ox + Math.cos(a) * 5.4 - 0.06, ey, oz + Math.sin(a) * 5.4 - 0.06, ox + Math.cos(a) * 5.4 + 0.06, ey + 1.0, oz + Math.sin(a) * 5.4 + 0.06, ACIER);
    }
    for (let k = 0; k < 16; k++) {
      const a0 = k / 16 * Math.PI * 2, a1 = (k + 1) / 16 * Math.PI * 2;
      if ((Math.cos(a0) > 0.55 && Math.sin(a0) > 0.35) || (Math.cos(a1) > 0.55 && Math.sin(a1) > 0.35)) continue;
      barre(this, ox + Math.cos(a0) * 5.4, ey + 1, oz + Math.sin(a0) * 5.4, ox + Math.cos(a1) * 5.4, ey + 1, oz + Math.sin(a1) * 5.4, 0.1, ACIER);
    }
    this.C.cylindre(ox + 1.5, ey, oz - 1.5, 0.15, 0.25, 1.4, ACIER_F, 8);
    this.C.cylindre(ox + 1.5, ey + 2.0, oz - 1.5, 0.55, 0.45, 3.4, BLANC_C, 14, 0.75, 0.6, 0);
    this.perches.push({ x: r2(ox - 2), y: r2(ey), z: r2(oz + 1) });
    this.chaines.push([[ox + 4.3 + 12.6, ez, this.hauteurTerrain(ox + 4.3 + 12.6, ez)], [ox + 4.6, ez, ey], [ox - 2, oz + 1, ey]]);
    O.coffre(this, ox - 2.2, oz - 2, { y: ey, rot: 0.5 });
    O.pointButin(this, ox, oz + 2.5, { y: ey });
    // la serre sous verre : plantes en bacs, coffre doré, lampes
    const [dx, dz] = DOME, dy = this.hauteurTerrain(dx, dz);
    domeVerre(this, dx, dz, dy, R_DOME);
    for (const s of [-1, 1]) for (const ix of [-5, 0, 5]) {
      const bx = dx + ix, bz = dz + s * 5.5;
      O.solide(this, bx - 1.8, dy - 0.2, bz - 0.8, bx + 1.8, dy + 0.75, bz + 0.8, '#d6d9dd');
      O.deco(this, bx - 1.7, dy + 0.75, bz - 0.7, bx + 1.7, dy + 0.82, bz + 0.7, '#5a4632');
      for (const p of [-1.1, 0, 1.1]) this.C.sphere(bx + p, dy + 1.15, bz, 0.45 + O.hache(bx + p, bz, 3) * 0.2, ['#4fa84a', '#6cc24a', '#3d8f3f'][(ix + p * 10 + 30) % 3 | 0], 1, 1.1, 1, 8);
    }
    for (const s of [-1, 1]) O.lumiere(this, dx - 0.3 + s * 8, dy + 3.2, dz - 0.3, dx + 0.3 + s * 8, dy + 3.5, dz + 0.3, '#fff3c4');
    O.coffre(this, dx, dz - 2.4, { y: dy, rot: Math.PI, dore: true });
    O.pointButin(this, dx - 6, dz, {}); O.pointButin(this, dx + 6, dz, {}); O.pointButin(this, dx, dz + 2.5, {});
    this.dome = { x: dx, z: dz, y: dy };
    // panneaux solaires (on passe dessous), drapeau, caisses, lampes
    for (let row = 0; row < 2; row++) for (let k = 0; k < 4; k++) {
      const px = x - 30 + k * 4.2, pz = z + 16 + row * 6, ph = this.hauteurTerrain(px, pz);
      O.deco(this, px - 0.1, ph - 0.2, pz - 0.1, px + 0.1, ph + 2.6, pz + 0.1, ACIER);
      this.C.tournee(3.8, 0.12, 2.6, px, ph + 2.75, pz, -0.45, 0, 0, '#22406e');
      this.C.tournee(3.9, 0.06, 0.08, px, ph + 2.82, pz, -0.45, 0, 0, '#a9b6c6');
    }
    const fx = x + 12, fz = z + 11, fh = this.hauteurTerrain(fx, fz);
    O.solide(this, fx - 0.08, fh - 0.3, fz - 0.08, fx + 0.08, fh + 6.5, fz + 0.08, BLANC_C);
    O.deco(this, fx + 0.08, fh + 5.0, fz - 0.03, fx + 2.6, fh + 6.4, fz + 0.03, VIOLET);
    O.deco(this, fx + 1.1, fh + 5.45, fz - 0.05, fx + 1.6, fh + 5.95, fz + 0.05, JAUNE);
    for (const [cx, cz, s] of [[x + 10, z - 9, 1.2], [x + 11.4, z - 8, 0.9], [x - 12, z + 9, 1.1], [x - 30, z - 10, 1.2], [x + 31, z + 8, 1.0], [x + 30, z + 9.5, 0.8]]) O.caisse(this, cx, cz, { s, couleur: '#8d99a6', bande: '#55606c' });
    for (const [lx, lz] of [[x - 12, z - 9], [x + 12, z + 18], [x - 14, z + 14], [x + 16, z - 12]]) O.lampadaire(this, lx, lz, { couleur: '#cfe9ff', poteau: ACIER, h: 4.2 });
    for (const [px, pz] of [[x - 12, z + 4], [x + 13, z - 4], [x - 30, z + 4], [x + 31, z - 6], [x + 6, z + 14], [x - 6, z - 14]]) O.pointButin(this, px, pz, {});
    O.coffre(this, x - 9, z - 6, { rot: 0.8 });
    O.lieu(this, 'Station Pleine-Lune', x, z - 10, 40);
    this.reserver(x - 31, z - 8, x + 31, z + 8);
    this.reserver(x - 8, z - 48, x + 8, oz + 6.5);
    this.reserver(dx - R_DOME - 2, dz - R_DOME - 2, dx + R_DOME + 2, dz + R_DOME + 2);
    this.reserver(ox + 4, ez - 1.5, ox + 17, ez + 1.5);
    this.reserver(x - 32, z + 14, x - 15, z + 24);
  }

  construirePasDeTir() {
    const [x, z] = TIR, y = this.hTir + 0.4;
    O.plateforme(this, x, z, 22, 22, y, BETON, { epaisseur: 1.2 });
    for (let k = 0; k < 11; k++) for (const s of [-1, 1]) {                 // bandes jaunes et noires au bord
      O.deco(this, x - 11 + k * 2, y, z + s * 10.6 - 0.25, x - 10 + k * 2, y + 0.03, z + s * 10.6 + 0.25, k % 2 ? JAUNE : '#2b2d33');
      O.deco(this, x + s * 10.6 - 0.25, y, z - 11 + k * 2, x + s * 10.6 + 0.25, y + 0.03, z - 10 + k * 2, k % 2 ? JAUNE : '#2b2d33');
    }
    const fx = x - 3;
    this.C.cylindre(fx, y, z, 3.6, 3.9, 0.6, ACIER_F, 18);
    const sommet = fusee(this, fx, z, y);
    const tour = portique(this, x + 5, z, y, 3, -1);
    // passerelle de la tour jusqu'à la fusée (en haut), et bras (décor) aux étages
    O.solide(this, fx + 2.2, tour.haut - 0.3, z - 0.8, x + 5 - 3.5, tour.haut, z + 0.8, ACIER);
    for (const yb of [y + 6, y + 12]) O.deco(this, fx + 2.3, yb - 0.25, z - 0.3, x + 5 - 3.5, yb, z + 0.3, ORANGE);
    this.perches.push({ x: r2(tour.chemin.at(-1)[0]), y: r2(tour.haut), z: r2(tour.chemin.at(-1)[1]) });
    this.chaines.push(tour.chemin);
    O.coffre(this, x + 5 + 1.5, z - 1.8, { y: tour.haut, rot: -Math.PI / 2, dore: true });
    O.pointButin(this, x + 5, z - 2.2, { y: y + 6 }); O.pointButin(this, x + 5, z - 2.2, { y: y + 12 }); O.pointButin(this, x + 3.5, z + 0.2, { y: tour.haut });
    // réservoirs (on se cache derrière), lampes
    for (const s of [-1, 1]) {
      const tx = x - 8, tz = z + s * 7;
      O.colonne(this, tx, y - 0.2, tz, 1.9, 6.5, BLANC, { seg: 16 });
      this.C.sphere(tx, y + 6.3, tz, 1.9, BLANC, 1, 0.45, 1, 16);
      this.C.cylindre(tx, y + 3.4, tz, 1.95, 1.95, 0.5, ORANGE, 16);
    }
    for (const [lx, lz] of [[x - 10, z - 10], [x + 10, z - 10], [x - 10, z + 10], [x + 10, z + 10]]) O.lampadaire(this, lx, lz, { y, couleur: '#ffe9b0', poteau: ACIER, h: 4.6 });
    O.caisse(this, x + 9, z + 4, { y, s: 1.2, couleur: '#8d99a6', bande: '#55606c' });
    O.caisse(this, x + 9, z + 5.6, { y, s: 0.9, couleur: '#8d99a6', bande: '#55606c' });
    O.coffre(this, x - 6, z + 3, { y, rot: 1.2 });
    O.pointButin(this, x - 4, z - 8, { y }); O.pointButin(this, x + 2, z + 8, { y });
    O.lieu(this, 'Pas de Tir', x, z, 22);
    this.fusee = { x: fx, z, sommet };
    this.reserver(x - 13, z - 13, x + 13, z + 13);
  }

  construireAntennes() {
    const [x, z] = ANTENNES;
    antenne(this, x, z, 17, 0.4);
    antenne(this, x - 11, z + 7, 12, 2.2);
    antenne(this, x + 8, z + 10, 14, -1.6);
    O.coffre(this, x + 2.5, z + 3, { rot: 0.3 });
    O.pointButin(this, x - 3, z - 3, {}); O.pointButin(this, x - 6, z + 9, {}); O.pointButin(this, x + 5, z + 5, {});
    O.lieu(this, 'Antennes Bavardes', x, z + 4, 16);
    for (const [ax, az] of [[x, z], [x - 11, z + 7], [x + 8, z + 10]]) this.reserver(ax - 2.5, az - 2.5, ax + 2.5, az + 2.5);
  }

  construireLapin() {
    const [x, z] = LAPIN, h = this.hauteurTerrain(x, z), R = 6, H = 7;
    O.colonne(this, x, h - 2, z, R, H + 2, '#8e8c88', { seg: 9 });
    this.C.cylindre(x, h + H - 0.1, z, R - 0.4, R + 0.2, 0.4, '#a3a19c', 9);
    for (let k = 0; k < 7; k++) {
      const a = O.hache(x, z, 30 + k) * 6.28, d = R + 0.8, s = 0.5 + O.hache(x, z, 40 + k) * 0.6, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (Math.cos(a) > 0.8) continue;                                          // pas sur l'escalier
      O.deco(this, px - s, this.hauteurTerrain(px, pz) - 0.3, pz - s, px + s, this.hauteurTerrain(px, pz) + s, pz + s, k % 2 ? '#7d7b77' : '#9a9893');
    }
    // les deux « oreilles » (décor)
    for (const s of [-1, 1]) {
      this.C.cylindre(x - 3.2, h + H + 2.1, z + s * 1.6, 0.5, 0.9, 4.4, '#9a9893', 7, s * 0.22, 0, 0.12);
      this.C.sphere(x - 3.2, h + H + 4.2, z + s * 2.05, 0.55, '#9a9893', 1, 1.2, 1, 7);
    }
    O.escalier(this, x + R + 13, z, this.hauteurTerrain(x + R + 13, z), x + R - 0.4, z, h + H, 2, '#8a8884');
    O.coffre(this, x - 1, z + 2.2, { y: h + H, rot: Math.PI / 2, dore: true });
    O.pointButin(this, x + 1.5, z - 2, { y: h + H });
    O.pointButin(this, x - R - 2.5, z + 3, {});
    this.perches.push({ x: r2(x + 1), y: r2(h + H), z: r2(z) });
    this.chaines.push([[x + R + 14.5, z, this.hauteurTerrain(x + R + 14.5, z)], [x + R + 0.6, z, h + H], [x + 1, z, h + H]]);
    O.lieu(this, 'Rocher du Lapin', x, z, 14);
    this.reserver(x - R - 1.5, z - R - 1.5, x + R + 1.5, z + R + 1.5);
    this.reserver(x + R, z - 1.5, x + R + 14, z + 1.5);
  }

  // ----- Graphe des bots : une grille sur toute la Lune + les escaliers, la tour, la serre -----
  construireGraphe() {
    const nv = this.nav = { noeuds: [], liens: [], sauts: [] };
    const sol = (x, z) => this.hauteurTerrain(x, z);
    const pt = (x, z, y = sol(x, z)) => O.noeud(this, r2(x), r2(z), r2(y));
    const lier = (a, b) => O.lien(this, a, b);
    const P = i => nv.noeuds[i];
    const sur = (i, j) => praticable(this, P(i)[0], P(i)[1], P(j)[0], P(j)[1]);
    const raccrocher = (i, liste, n = 2, dMax = 45) => {
      const tries = liste.filter(j => j !== i).map(j => [j, Math.hypot(P(j)[0] - P(i)[0], P(j)[1] - P(i)[1])]).filter(e => e[1] < dMax).sort((a, b) => a[1] - b[1]);
      let k = 0;
      for (const [j] of tries) { if (k >= n) break; if (sur(i, j)) { lier(i, j); k++; } }
      return k;
    };
    // 1) une grille en quinconce de 29 m
    const E = 29, grille = [];
    for (let j = -7; j <= 7; j++) for (let i = -7; i <= 7; i++) {
      const x = i * E + (j & 1 ? E / 2 : 0), z = j * E * 0.866;
      if (Math.hypot(x, z) > 170) continue;
      if (!this.libreDeMaison(x, z, 2) || !this.zoneLibre(x, z, 1.5)) continue;
      if (Math.abs(sol(x + 2, z) - sol(x - 2, z)) > 2.4 || Math.abs(sol(x, z + 2) - sol(x, z - 2)) > 2.4) continue;
      grille.push(pt(x, z));
    }
    for (const a of grille) for (const b of grille) if (b > a && Math.hypot(P(b)[0] - P(a)[0], P(b)[1] - P(a)[1]) < E * 1.1 && sur(a, b)) lier(a, b);
    // le piton au milieu du Grand Cratère (un perchoir naturel)
    { const pic = pt(GEANTS[0].x, GEANTS[0].z); raccrocher(pic, grille, 3, 40); }
    // 2) autour de la station : un anneau de points (on passe sous les tubes)
    const anneau = [];
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * Math.PI * 2 + 0.2, x = S[0] + Math.cos(a) * 17, z = S[1] + Math.sin(a) * 17;
      if (!this.zoneLibre(x, z, 1.2) || Math.hypot(x - DOME[0], z - DOME[1]) < R_DOME + 3) continue;
      anneau.push(pt(x, z));
    }
    for (let k = 0; k < anneau.length; k++) { const a = anneau[k], b = anneau[(k + 1) % anneau.length]; if (a !== b && sur(a, b)) lier(a, b); }
    for (const a of anneau) raccrocher(a, grille, 2, 40);
    // 3) la serre : dehors, porte, milieu (est et ouest)
    {
      const [dx, dz] = DOME, mil = pt(dx, dz + 1.5);
      for (const s of [-1, 1]) {
        const dehors = pt(dx + s * (R_DOME + 4), dz), porte = pt(dx + s * (R_DOME - 3), dz);
        O.chaine(this, dehors, porte, mil);
        raccrocher(dehors, [...grille, ...anneau], 2, 40);
      }
    }
    // 4) les escaliers et la tour (le pied est raccroché à la grille et à l'anneau)
    for (const ch of this.chaines) {
      const ids = ch.map(([x, z, y]) => pt(x, z, y));
      O.chaine(this, ...ids);
      raccrocher(ids[0], [...grille, ...anneau], 2, 45);
    }
    this.elaguerGraphe();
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
  horsCouloir(x, z, marge) {
    for (const [ax, az, bx, bz] of this.couloirs || []) {
      if (Math.min(ax, bx) - marge > x || Math.max(ax, bx) + marge < x || Math.min(az, bz) - marge > z || Math.max(az, bz) + marge < z) continue;
      if (distSeg(x, z, ax, az, bx, bz) < marge) return false;
    }
    return true;
  }
  coinLibre(x, z, r, pente = 1.4) {
    if (Math.hypot(x, z) > 200) return false;
    if (Math.abs(this.hauteurTerrain(x + 1.5, z) - this.hauteurTerrain(x - 1.5, z)) > pente * 3 || Math.abs(this.hauteurTerrain(x, z + 1.5) - this.hauteurTerrain(x, z - 1.5)) > pente * 3) return false;
    if (!this.libreDeMaison(x, z, r + 1.5)) return false;
    return this.horsCouloir(x, z, r + 1.2) && this.zoneLibre(x, z, r + 0.6);
  }

  // ----- Blocs de roche : des éjectas autour des cratères + de gros blocs pour se cacher (pas d'arbres sur la Lune) -----
  genererArbresRochers() {
    const r = O.hasard(this.graine + 31);
    const poser = (x, z, s) => caillou(this, r2(x), r2(z), r2(s));
    for (const c of this.crateres) {
      if (c.R < 7) continue;
      const n = Math.round(c.R / 2.2);
      let k = 0;
      for (let e = 0; e < n * 8 && k < n; e++) {
        const a = r() * 6.283, u = 1.12 + r() * 0.9, s = 0.6 + r() * (c.geant ? 1.6 : 1.0);
        const x = c.x + Math.cos(a) * c.R * u, z = c.z + Math.sin(a) * c.R * u;
        if (Math.hypot(x, z) > 176 || !this.coinLibre(x, z, s)) continue;
        poser(x, z, s); k++;
      }
    }
    let m = 0;
    for (let e = 0; e < 2000 && m < 30; e++) {                               // gros blocs
      const x = (r() * 2 - 1) * 172, z = (r() * 2 - 1) * 172, s = 1.8 + r() * 1.8;
      if (Math.hypot(x, z) > 172 || !this.coinLibre(x, z, s)) continue;
      if ((this.blocs || []).some(q => Math.hypot(q.x - x, q.z - z) < 12)) continue;
      poser(x, z, s); m++;
    }
  }

  // ----- Butin : fonds de cratères, rebords, plaines (environ 60 points en tout) -----
  genererPointsButin() {
    const r = O.hasard(this.graine + 33);
    for (const c of this.crateres) if (c.R >= 6 && !c.geant) { const x = c.x + 1.5, z = c.z - 1; if (this.coinLibre(x, z, 0.4, 3)) O.pointButin(this, r2(x), r2(z)); }
    for (const c of this.crateres) if (c.geant) for (const [a, u] of [[0.5, 0.45], [2.6, 0.55], [4.4, 0.4], [1.6, 1.12], [3.9, 1.1]]) {
      const x = c.x + Math.cos(a) * c.R * u, z = c.z + Math.sin(a) * c.R * u;
      if (this.coinLibre(x, z, 0.4, 3)) O.pointButin(this, r2(x), r2(z));
    }
    for (let e = 0; e < 3000 && this.pointsButin.length < 62; e++) {
      const x = (r() * 2 - 1) * 170, z = (r() * 2 - 1) * 170;
      if (Math.hypot(x, z) > 170 || !this.coinLibre(x, z, 0.4)) continue;
      if (this.pointsButin.some(p => Math.hypot(p.x - x, p.z - z) < 20)) continue;
      O.pointButin(this, r2(x), r2(z));
    }
  }

  // ----- Coffres en plus, champignons (pour s'envoler très haut), apparitions au sol -----
  genererBonus() {
    this.trampolines = []; this.sources = [];
    const pic = GEANTS[0];
    O.coffre(this, pic.x + 1.2, pic.z, { rot: 0.4, dore: true });
    for (const c of this.crateres.filter(c => c.id === 1 || c.id === 2 || (c.R > 12 && !c.geant))) O.coffre(this, r2(c.x - 1.5), r2(c.z + 1.5), { rot: c.id });
    // champignons : au fond des 3 cratères géants (pour en ressortir d'un bond), près de la station, dans les plaines
    const essais = [[-70 + 14, 55 + 10], [85 - 8, 80 + 6], [-60 + 10, -95 - 8], [S[0] - 18, S[1] - 14], [S[0] + 18, S[1] + 16], [CHAMP[0] - 30, CHAMP[1] - 20], [-140, 60], [130, 10], [0, 160], [-20, -150], [150, -40]];
    for (const [x0, z0] of essais) {
      for (const [ox, oz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [7, 7], [-7, -7]]) {
        const x = x0 + ox, z = z0 + oz;
        if (Math.hypot(x, z) < 172 && this.coinLibre(x, z, 1.4)) { O.champignon(this, x, z); break; }
      }
    }
    const N = this.nav.noeuds, libre = [];
    const pas = Math.max(1, Math.floor(N.length / 28));   // (répartis sur toute la carte)
    for (let i = 0; i < N.length && libre.length < 24; i += pas) {
      const [x, z, y] = N[i];
      if (Math.abs(y - this.hauteurTerrain(x, z)) > 0.3 || Math.hypot(x, z) > RAYON_JEU - 8 || !this.zoneLibre(x, z, 1)) continue;
      if (!O.cielOuvert(this, x, z)) continue;   // pas sous un tube ou un module (même règle que les Gorges)
      libre.push({ x, z, ry: O.regarder(x, z, 0, 0) });
    }
    this.apparitionsSol = libre;
  }

  // ----- Sol : poussière grise, cratères plus sombres, rebords et traînées plus clairs -----
  biome() { return 'neige'; }   // pentes en roche grise, pas de buissons ni d'herbe, pas « craquant » dans la poussière
  clarte(x, z, n) {
    let v = 1 + (n - 0.5) * 0.1;
    for (const c of this.crateres) {
      const dx = x - c.x, dz = z - c.z;
      if (Math.abs(dx) > c.R * 3.2 || Math.abs(dz) > c.R * 3.2) continue;
      const u = Math.hypot(dx, dz) / c.R;
      if (u < 0.92) v -= 0.16 * (1 - u * 0.4);
      else if (u < 1.3) v += 0.12 * (1 - Math.abs(u - 1.08) / 0.22);
      if (c.rayons && u > 1 && u < 3.2) {
        const a = (Math.atan2(dz, dx) + Math.PI) / (Math.PI * 2) * c.rayons, s = Math.floor(a), f = a - s;
        if (O.hache(s, c.id, 77) > 0.35 && Math.abs(f - 0.5) < 0.2 * (1 - (u - 1) / 2.2)) v += 0.13 * (1 - (u - 1) / 2.2);
      }
    }
    return v;
  }
  couleurSol(x, z, h, n, c) {
    const dS = Math.hypot(x - S[0], z - S[1]), dT = Math.hypot(x - TIR[0], z - TIR[1]);
    c.copy(POUSSIERE).multiplyScalar(this.clarte(x, z, n));
    if (dS < 34) c.lerp(TMP.set('#8e9096'), (1 - O.lisse(26, 34, dS)) * 0.6);
    if (dT < 20) c.lerp(TMP.set('#85878c'), (1 - O.lisse(13, 20, dT)) * 0.5);
    return c;
  }
  poidsSol(x, z, h, w) {
    O.poidsUnique(w, O.UNI);
    for (const c of this.crateres) {
      const u = Math.hypot(x - c.x, z - c.z) / c.R;
      if (u < 1.05) { O.melangerPoids(w, O.ROCHE, 0.35); break; }
    }
    return w;
  }

  // ----- Dessin en plus : le ciel noir étoilé, la planète bleue, la coupole de verre -----
  creerDecor(opts = {}) {
    super.creerDecor(opts);
    this.creerCielLunaire();
    const [dx, dz] = DOME, dy = this.dome.y;
    const verre = new THREE.Mesh(
      new THREE.SphereGeometry(R_DOME, 36, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshPhongMaterial({ color: '#cfeeff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, shininess: 120, specular: '#ffffff' }));
    verre.position.set(dx, dy + 4, dz);
    verre.renderOrder = 2;
    this.groupe.add(verre);
  }
  creerCielLunaire() {
    const ciel = new THREE.Group();
    // voûte noire : toujours autour de la caméra, juste avant la limite de vue (elle cache le ciel bleu du jeu)
    const voute = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: '#03040a', side: THREE.BackSide, fog: false, depthWrite: true }));
    voute.renderOrder = -5;
    voute.onBeforeRender = (rendu, scene, camera) => {
      ciel.position.copy(camera.position);
      ciel.scale.setScalar(camera.far * 0.9);
      ciel.updateMatrixWorld(true);
    };
    // étoiles (positions tirées par O.hache : les mêmes partout)
    const etoiles = (n, k0, taille, haut) => {
      const pos = [], col = [];
      for (let i = 0; i < n; i++) {
        const y = O.hache(i, k0, 81) * 1.1 - 0.1, a = O.hache(i, k0, 82) * Math.PI * 2, r = Math.sqrt(Math.max(0, 1 - y * y));
        pos.push(Math.cos(a) * r * 0.97, y * 0.97, Math.sin(a) * r * 0.97);
        const t = O.hache(i, k0, 83);
        col.push(0.85 + t * 0.15, 0.88 + t * 0.1, 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const p = new THREE.Points(g, new THREE.PointsMaterial({ size: taille, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }));
      p.renderOrder = haut; p.frustumCulled = false;
      return p;
    };
    // la grosse planète bleue (texture dessinée ici : océans, terres et nuages inventés)
    const tex = this.texturePlanete();
    const dir = new THREE.Vector3(0.55, 0.36, -0.75).normalize();
    const planete = new THREE.Mesh(new THREE.SphereGeometry(0.085, 32, 20), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
    planete.position.copy(dir).multiplyScalar(0.8);
    planete.rotation.set(0.35, 2.2, 0.1);
    planete.renderOrder = -3;
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.097, 32, 20), new THREE.MeshBasicMaterial({ color: '#6fb7ff', transparent: true, opacity: 0.22, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(planete.position);
    halo.renderOrder = -2;
    for (const o of [voute, planete, halo]) o.frustumCulled = false;
    ciel.add(voute, etoiles(900, 1, 1.6, -4), etoiles(140, 2, 2.6, -4), planete, halo);
    ciel.scale.setScalar(1000);
    this.groupe.add(ciel);
    this.cielLunaire = ciel;
  }
  texturePlanete() {
    const W = 256, H = 128, cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const fond = g.createLinearGradient(0, 0, 0, H);
    fond.addColorStop(0, '#2f6fc0'); fond.addColorStop(0.5, '#1f5fb0'); fond.addColorStop(1, '#2a68b8');
    g.fillStyle = fond; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 9; k++) {                                              // terres inventées
      const cx = O.hache(k, 1, 91) * W, cy = 20 + O.hache(k, 2, 91) * (H - 40), r = 8 + O.hache(k, 3, 91) * 16;
      g.fillStyle = k % 3 ? '#4f9a4a' : '#8a9a52';
      g.beginPath();
      for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 2, rr = r * (0.65 + O.hache(k, i, 92) * 0.6); g.lineTo(cx + Math.cos(a) * rr * 1.4, cy + Math.sin(a) * rr); }
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.75)';                                    // nuages et pôles
    for (let k = 0; k < 16; k++) { const cx = O.hache(k, 4, 93) * W, cy = O.hache(k, 5, 93) * H, w = 18 + O.hache(k, 6, 93) * 40; g.beginPath(); g.ellipse(cx, cy, w, 2.5 + O.hache(k, 7, 93) * 3, 0.15, 0, Math.PI * 2); g.fill(); }
    g.fillRect(0, 0, W, 7); g.fillRect(0, H - 7, W, 7);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
}

// pret: true depuis le lot L1 (26 déc. 2026) : vraie partie du mode Lune jouée jusqu'au bout (20 bots, staff seulement,
// gravité du mode, aucune erreur). Qualité basse : plus légère que l'île (règle d'avant le lot L6) ; le budget d'après
// L6 demande encore de fusionner (143 objets).
export default { id: 'lune', nom: 'Cratère Lunaire', version: 1, graine: 380917, pret: true, Classe: CarteLune };
