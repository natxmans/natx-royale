// Arène Tourbillon : la carte de la Mêlée (plan docs/PLAN-MODES-ET-CARTES.md § 2 « Mêlée » et § 5 « L8 »).
//
// Une arène ronde de 150 m de large, en pierre claire et en bois, fermée par des remparts :
// - 3 niveaux en anneaux : le sol de sable (4 m), les gradins (8 m), les remparts (12 m), reliés par des escaliers ;
// - une tour centrale de 14 m (sommet à 18 m) sur un socle, avec une rampe en spirale et 2 coffres dorés en haut ;
// - 4 passerelles en croix, des gradins jusqu'au socle de la tour ;
// - des piliers et des caisses pour se cacher, 4 champignons qui envoient sur les gradins ;
// - 24 apparitions au sol (la Mêlée va jusqu'à 20 joueurs), 20 points de butin, un graphe de chemins sur les 3 niveaux
//   (+ la tour) ;
// - 2 autels d'esprits sur le sable, face à face (objectifs.autels : le lot L1 en pose un sur chaque point, pas plus).
// pret: true depuis le lot L1 (26 déc. 2026) : vraie partie jouée dans le jeu, staff seulement (Mêlée, 9 bots : bots qui
// bougent et rebondissent, apparitions au sol, autels sur objectifs.autels, aucune erreur). Qualité basse : plus légère que
// l'île (règle d'avant le lot L6) ; le budget d'après L6 (moins de 120 objets) demande encore de fusionner (124 objets).
// Les hauteurs tombent sur la grille des constructions (4 m) : un mur posé sur le sol, les gradins ou les remparts
// part juste du sol. La carte est la même dans ses 4 quarts (quart de tour), sauf la spirale de la tour.
//
// Briques écrites ICI et pas dans carte_outils.js (à y ranger plus tard si d'autres cartes en ont besoin) :
// bandeRonde (couronnes et murs ronds dessinés, face vers le centre possible), anneauSolide (anneau de collision fait
// de cylindres qui se chevauchent), marches (escalier de marches pleines, on ne passe pas dessous).
import * as THREE from 'three';
import { Monde } from './monde.js';
import * as O from './carte_outils.js';

const FORME = { demi: 110 };            // ignoré avant le lot L6 (monde paramétrable)

// Hauteurs (m)
const SOL = 4, GRADINS = 8, REMPARTS = 12, SOCLE = 8, SOMMET = 18;
// Rayons (m) : bords dessinés des anneaux ; centre et taille des cylindres de collision ; mur invisible du bord
const R_GRADINS = 50.4, R_REMPARTS = 59.7, R_DEHORS = 68;
const ANNEAU_G = { rc: 55.25, r: 5 }, ANNEAU_R = { rc: 63.8, r: 4.25 };
const R_MUR = 67.2;
// Couleurs
const PIERRE = '#d6ccba', PIERRE_DESSUS = '#e4dccd', PIERRE_SOMBRE = '#b5a993', PIERRE_TOUR = '#ddd2bf', PIERRE_DEHORS = '#c4b8a2';
const BOIS = '#9a6b3f', BOIS_SOMBRE = '#6b4423', BOIS_CLAIR = '#b48a5a', NICHE = '#8d806c', FEU = '#ffb347';
const FANIONS = ['#c0392b', '#2471a3', '#d4a017', '#1e8449'];

// ---------- Petits calculs ----------
const mm = v => Math.round(v * 1000) / 1000;
const polaire = (r, deg) => [mm(r * Math.cos((deg * Math.PI) / 180)), mm(r * Math.sin((deg * Math.PI) / 180))];
// Quart de tour : k = 0 (est, +x), 1 (sud, +z), 2 (ouest), 3 (nord). Une boîte droite reste droite.
const Q = (k, x, z) => [[x, z], [-z, x], [-x, -z], [z, -x]][k & 3];
// Angle « ry » d'une boîte dessinée (C.tournee) posée à l'angle a du cercle : sa largeur suit le cercle
const tangente = a => -a - Math.PI / 2;

// ---------- Briques de cette carte ----------
// Bande ronde DESSINÉE (sans collision) entre le cercle (r0, y0) et le cercle (r1, y1), des angles a0 à a1.
// La face visible est à gauche du profil (r0, y0) → (r1, y1) : couronne de l'intérieur vers l'extérieur = face vers
// le haut ; mur de bas en haut = face vers le centre ; mur de haut en bas = face vers l'extérieur.
function bandeRonde(m, r0, y0, r1, y1, a0, a1, couleur, seg) {
  const dr = r1 - r0, dy = y1 - y0, L = Math.hypot(dr, dy) || 1;
  const pos = [], nor = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = a0 + ((a1 - a0) * i) / seg, c = Math.cos(a), s = Math.sin(a);
    const nx = (-dy / L) * c, ny = dr / L, nz = (-dy / L) * s;
    pos.push(r0 * c, y0, r0 * s, r1 * c, y1, r1 * s);
    nor.push(nx, ny, nz, nx, ny, nz);
    if (i < seg) { const A = 2 * i; idx.push(A, A + 2, A + 1, A + 2, A + 3, A + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  m.C.placer(g, 0, 0, 0, 0, 0, 0, couleur);
}
// Anneau plein pour les COLLISIONS : des cylindres de rayon r qui se chevauchent, centrés sur le cercle de rayon rc,
// espacés d'environ « ecart » m, du bas y0 jusqu'au dessus y1 (on marche dessus, on glisse le long des bords).
function anneauSolide(m, rc, r, ecart, y0, y1) {
  const n = Math.ceil((2 * Math.PI * rc) / ecart);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    m.ajouterBoite(Monde.cylindre(mm(Math.cos(a) * rc), mm(Math.sin(a) * rc), r, y0, y1, { type: 'maison' }));
  }
  return n;
}
// Escalier de marches PLEINES le long de x ou de z, du pied (xa, za) à la hauteur ya jusqu'en haut (xb, zb) à yb.
// Chaque marche monte de 0,5 m au plus (le jeu fait monter tout seul jusqu'à 0,6 m) et va jusqu'au sol :
// on ne se glisse pas dessous, on ne la traverse pas par le côté.
function marches(m, xa, za, ya, xb, zb, yb, larg, couleur) {
  const surX = Math.abs(xb - xa) >= Math.abs(zb - za), l = larg / 2;
  const n = Math.max(1, Math.ceil((yb - ya) / 0.5 - 1e-9));
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, y = ya + ((yb - ya) * (i + 1)) / n;
    if (surX) O.solide(m, xa + (xb - xa) * t0, ya - 0.6, za - l, xa + (xb - xa) * t1, y, za + l, couleur);
    else O.solide(m, xa - l, ya - 0.6, za + (zb - za) * t0, xa + l, y, za + (zb - za) * t1, couleur);
  }
}
const marchesQ = (m, k, xa, za, ya, xb, zb, yb, larg, couleur) => marches(m, ...Q(k, xa, za), ya, ...Q(k, xb, zb), yb, larg, couleur);

// ---------- Les anneaux : gradins, remparts, mur du bord ----------
function anneaux(m) {
  // collisions
  anneauSolide(m, ANNEAU_G.rc, ANNEAU_G.r, 3, SOL - 1, GRADINS);
  anneauSolide(m, ANNEAU_R.rc, ANNEAU_R.r, 3, SOL - 1, REMPARTS);
  O.murCercle(m, 0, 0, R_MUR, { bas: -5, haut: 80 });
  // dessin : 8 arcs de 45° (chaque arc va dans sa zone de la carte : on ne dessine que ceux qu'on voit)
  for (let i = 0; i < 8; i++) {
    const a0 = (i * Math.PI) / 4, a1 = ((i + 1) * Math.PI) / 4, S = 18;
    bandeRonde(m, R_GRADINS, GRADINS, R_REMPARTS + 0.4, GRADINS, a0, a1, PIERRE_DESSUS, S);        // dessus des gradins
    bandeRonde(m, R_GRADINS, SOL - 0.4, R_GRADINS, GRADINS, a0, a1, PIERRE, S);                   // face vers l'arène
    bandeRonde(m, R_GRADINS - 0.05, GRADINS - 0.45, R_GRADINS - 0.05, GRADINS, a0, a1, BOIS, S);  // liseré de bois
    for (const r of [53.2, 56.4]) bandeRonde(m, r, GRADINS + 0.03, r + 0.55, GRADINS + 0.03, a0, a1, BOIS_CLAIR, S); // bancs
    bandeRonde(m, R_REMPARTS, GRADINS - 0.4, R_REMPARTS, REMPARTS, a0, a1, PIERRE, S);            // face des remparts
    bandeRonde(m, R_REMPARTS - 0.05, REMPARTS - 0.4, R_REMPARTS - 0.05, REMPARTS, a0, a1, BOIS, S);
    bandeRonde(m, R_REMPARTS, REMPARTS, R_DEHORS, REMPARTS, a0, a1, PIERRE_DESSUS, S);           // chemin de ronde
    bandeRonde(m, R_DEHORS, REMPARTS, R_DEHORS, SOL - 2, a0, a1, PIERRE_DEHORS, S);              // face extérieure
  }
  // créneaux sur le bord des remparts (dessin seulement : le mur invisible arrête déjà tout le monde)
  for (let i = 0, n = 140; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    m.C.tournee(1.5, 1.2, 0.9, Math.cos(a) * 67.5, REMPARTS + 0.6, Math.sin(a) * 67.5, 0, tangente(a), 0, PIERRE_DESSUS);
  }
  // niches sombres dans la face des gradins (comme des portes d'arène), une tous les 15°
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    m.C.tournee(2.2, 2.4, 0.06, Math.cos(a) * (R_GRADINS - 0.06), SOL + 1.2, Math.sin(a) * (R_GRADINS - 0.06), 0, tangente(a), 0, NICHE);
  }
}

// ---------- La tour centrale (14 m) et sa rampe en spirale ----------
// Socle de 16 × 16 m (dessus à 8 m, comme les gradins et les passerelles), cœur de 6 × 6 m jusqu'au sommet (18 m).
// La rampe tourne autour du cœur : côté est (8 → 10,5 m), sud (→ 13), ouest (→ 15,5), nord (→ 18). Les coins
// sud-est, sud-ouest et nord-ouest sont des paliers ; sous chaque rampe, du plein (on ne se glisse pas dessous).
// (La rampe 4 finit sur un petit palier à 18 m : on passe sur le sommet sans marche de plus de 0,6 m.)
function tourCentrale(m) {
  O.solide(m, -8, SOL - 0.5, -8, 8, SOCLE, 8, PIERRE);
  O.deco(m, -8.12, SOCLE - 0.5, -8.12, 8.12, SOCLE - 0.3, 8.12, PIERRE_SOMBRE);   // bandeau du socle
  O.solide(m, -3, SOCLE - 0.1, -3, 3, SOMMET, 3, PIERRE_TOUR);                     // cœur
  O.solide(m, -3, SOCLE - 0.1, 3, 5.5, 10.5, 5.5, PIERRE);                         // sous la rampe 2 + palier sud-est
  O.solide(m, -5.5, SOCLE - 0.1, -3, -3, 13, 5.5, PIERRE);                         // sous la rampe 3 + palier sud-ouest
  O.solide(m, -5.5, SOCLE - 0.1, -5.5, 3, 15.5, -3, PIERRE);                       // sous la rampe 4 + palier nord-ouest
  // rampe 1 : part du coin nord-est (au niveau du socle) ; dessous, deux pleins un peu plus bas qu'elle
  O.rampe(m, 4.25, -5.5, SOCLE, 4.25, 3, 10.5, 2.5, BOIS);
  O.solide(m, 3, SOCLE - 0.1, -2.5, 5.5, 8.8, -0.5, PIERRE);
  O.solide(m, 3, SOCLE - 0.1, -0.5, 5.5, 9.4, 3, PIERRE);
  O.rampe(m, 3, 4.25, 10.5, -3, 4.25, 13, 2.5, BOIS);                              // rampe 2 (côté sud)
  O.rampe(m, -4.25, 3, 13, -4.25, -3, 15.5, 2.5, BOIS);                            // rampe 3 (côté ouest)
  O.rampe(m, -3, -4.25, 15.5, 2, -4.25, SOMMET, 2.5, BOIS);                        // rampe 4 (côté nord) : au sommet
  O.solide(m, 2, 15.4, -5.5, 3, SOMMET, -3, PIERRE_TOUR);                          // petit palier au bout (on passe sur le sommet)
  // butée au bout de la rampe 4, parapets du sommet (ouverts là où la rampe 4 arrive)
  O.solide(m, 3, SOMMET - 0.2, -5.5, 3.3, SOMMET + 1, -3, PIERRE_TOUR);
  O.solide(m, 2.75, SOMMET, -3, 3, SOMMET + 1, 3, PIERRE_TOUR);
  O.solide(m, -3, SOMMET, 2.75, 2.75, SOMMET + 1, 3, PIERRE_TOUR);
  O.solide(m, -3, SOMMET, -3, -2.75, SOMMET + 1, 2.75, PIERRE_TOUR);
  O.solide(m, -2.75, SOMMET, -3, 0.5, SOMMET + 1, -2.75, PIERRE_TOUR);
  // feux aux coins du sommet, grand fanion
  for (const [x, z] of [[2.88, 2.88], [-2.88, 2.88], [2.88, -2.88]]) O.lumiere(m, x - 0.2, SOMMET + 1, z - 0.2, x + 0.2, SOMMET + 1.45, z + 0.2, FEU);
  m.C.cylindre(-2.88, SOMMET + 1, -2.88, 0.08, 0.08, 6, BOIS_SOMBRE, 6);
  O.deco(m, -2.8, SOMMET + 5.2, -2.92, -0.4, SOMMET + 6.8, -2.84, FANIONS[0]);
  // bandeaux de pierre sur le cœur (dessin)
  for (const y of [SOCLE + 2.5, SOCLE + 5, SOCLE + 7.5]) O.deco(m, -3.06, y - 0.12, -3.06, 3.06, y + 0.12, 3.06, PIERRE_SOMBRE);
}

// ---------- Un quart de l'arène (k = 0 : le quart est, puis on tourne) ----------
function quart(m, k) {
  const q = (x, z) => Q(k, x, z), aMonde = deg => ((deg + 90 * k) * Math.PI) / 180;
  // passerelle du socle jusqu'aux gradins (dessus à 8 m), garde-corps et piliers jusqu'au sol
  O.pont(m, ...q(8, 0), ...q(51, 0), GRADINS, { larg: 4, couleur: BOIS, garde: 1, piliers: 10, couleurPilier: PIERRE_SOMBRE });
  // escaliers : sol → socle de la tour, sol → gradins, gradins → remparts (le long du rempart)
  marchesQ(m, k, 17.6, 5, SOL, 8, 5, SOCLE, 3, PIERRE);
  marchesQ(m, k, 40, 12, SOL, 49.6, 12, GRADINS, 3, PIERRE);
  marchesQ(m, k, 58, -4, GRADINS, 58, 5.6, REMPARTS, 3, PIERRE);
  // piliers (couverts sur le sable), avec une base et un chapiteau
  for (const [r, a] of [[24, 30], [36, 62]]) {
    const [x, z] = q(...polaire(r, a));
    O.colonne(m, x, SOL - 0.5, z, 1, 5.5, PIERRE, { seg: 14 });
    m.C.cylindre(x, SOL - 0.05, z, 1.3, 1.3, 0.4, PIERRE_SOMBRE, 14);
    m.C.cylindre(x, SOL + 4.6, z, 1.3, 1.05, 0.4, PIERRE_DESSUS, 14);
  }
  // caisses : sur le sable (une pile), sur les gradins, sur les remparts
  {
    const [x, z] = q(...polaire(38, 75)), [x2, z2] = q(...polaire(38, 79.5));
    O.caisse(m, x, z, { s: 1.6, y: SOL - 0.05 });
    O.caisse(m, x, z, { s: 1, y: SOL + 1.55, couleur: '#a8743f' });
    O.caisse(m, x2, z2, { s: 1.1, y: SOL - 0.05 });
    const [xg, zg] = q(...polaire(56.5, 30)), [xr, zr] = q(...polaire(65.4, 45));
    O.caisse(m, xg, zg, { s: 1.4, y: GRADINS - 0.05 });
    O.caisse(m, xr, zr, { s: 1.2, y: REMPARTS - 0.05 });
  }
  // braseros sur les remparts (dessin + lumière)
  for (const d of [22.5, 67.5]) {
    const a = aMonde(d), x = Math.cos(a) * 60.7, z = Math.sin(a) * 60.7;
    O.deco(m, x - 0.35, REMPARTS - 0.05, z - 0.35, x + 0.35, REMPARTS + 0.8, z + 0.35, PIERRE_SOMBRE);
    O.lumiere(m, x - 0.28, REMPARTS + 0.8, z - 0.28, x + 0.28, REMPARTS + 1.3, z + 0.28, FEU);
  }
  // fanion sur les remparts et grande bannière sur la face des remparts, aux couleurs du quart
  {
    const a = aMonde(45), c = Math.cos(a), s = Math.sin(a), coul = FANIONS[k];
    m.C.cylindre(c * 66.6, REMPARTS, s * 66.6, 0.08, 0.08, 6, BOIS_SOMBRE, 6);
    m.C.tournee(2, 1.3, 0.06, c * 66.6 - s * 1.05, REMPARTS + 5.3, s * 66.6 + c * 1.05, 0, tangente(a), 0, coul);
    m.C.tournee(2.4, 3.2, 0.08, c * (R_REMPARTS - 0.08), GRADINS + 2.1, s * (R_REMPARTS - 0.08), 0, tangente(a), 0, coul);
  }
}

// ---------- Graphe des bots : sol, socle, passerelles, gradins, remparts, spirale de la tour ----------
function graphe(m) {
  const nQ = (k, x, z, y) => { const [a, b] = Q(k, x, z); return O.noeud(m, mm(a), mm(b), y); };
  const quarts = [];
  for (let k = 0; k < 4; k++) {
    quarts.push({
      fRampe: nQ(k, 18.8, 5, SOL), f22: nQ(k, 27.7, 11.5, SOL), fEsc: nQ(k, 38.6, 12, SOL), fChamp: nQ(k, 31.11, 31.11, SOL),
      f67: nQ(k, 11.5, 27.7, SOL),
      pRampe: nQ(k, 7, 5, SOCLE), pMilieu: nQ(k, 7, 0, SOCLE), pCoin: nQ(k, 7, 7, SOCLE), pont: nQ(k, 29.5, 0, GRADINS),
      gPont: nQ(k, 53, 0, GRADINS), gEsc: nQ(k, 52.6, 12, GRADINS), g45: nQ(k, 38.89, 38.89, GRADINS),
      g67: nQ(k, ...polaire(55, 67.5), GRADINS), gBas: nQ(k, 58, -5.2, GRADINS),
      rMarche: nQ(k, 58, 5, REMPARTS), rEsc: nQ(k, 62, 5, REMPARTS), r11: nQ(k, ...polaire(63.8, 11.25), REMPARTS),
      r33: nQ(k, ...polaire(63.8, 33.75), REMPARTS), r56: nQ(k, ...polaire(63.8, 56.25), REMPARTS), r78: nQ(k, ...polaire(63.8, 78.75), REMPARTS),
    });
  }
  for (let k = 0; k < 4; k++) {
    const N = quarts[k], S = quarts[(k + 1) % 4];
    O.chaine(m, N.fRampe, N.f22, N.fEsc);                       // sable
    O.lien(m, N.f22, N.fChamp); O.lien(m, N.fEsc, N.fChamp); O.lien(m, N.fChamp, N.f67); O.lien(m, N.f22, N.f67);
    O.lien(m, N.f67, S.fRampe); O.lien(m, N.f67, S.f22);
    O.lien(m, N.fRampe, N.pRampe);                             // escalier sable → socle
    O.lien(m, N.fEsc, N.gEsc);                                 // escalier sable → gradins
    O.saut(m, N.fChamp, N.g45);                                // champignon → gradins
    O.chaine(m, N.pMilieu, N.pRampe, N.pCoin, S.pMilieu);     // tour du socle
    O.chaine(m, N.pMilieu, N.pont, N.gPont);                   // passerelle
    O.chaine(m, N.gPont, N.gEsc, N.g45, N.g67, S.gPont);       // gradins
    O.chaine(m, N.gPont, N.gBas, N.rMarche, N.rEsc);           // escalier gradins → remparts
    O.chaine(m, N.rEsc, N.r11, N.r33, N.r56, N.r78, S.rEsc);   // remparts
  }
  // spirale de la tour : du coin nord-est du socle jusqu'au sommet
  const n = (x, z, y) => O.noeud(m, x, z, y);
  O.chaine(m, quarts[3].pCoin, n(4.25, -5.2, SOCLE), n(4.25, 4.25, 10.5), n(-4.25, 4.25, 13), n(-4.25, -4.25, 15.5), n(2.5, -4.25, SOMMET), n(0, 0, SOMMET));
  // perchoirs (objectifs.pointsBots) : le sommet de la tour, les remparts, les gradins
  const P = m.objectifs.pointsBots;
  P.push({ x: 0, z: 0, y: SOMMET });
  for (let k = 0; k < 4; k++) {
    const [xr, zr] = Q(k, ...polaire(63.8, 33.75)), [xg, zg] = Q(k, ...polaire(55, 67.5));
    P.push({ x: xr, z: zr, y: REMPARTS }, { x: xg, z: zg, y: GRADINS });
  }
}

// 24 apparitions au sol (6 par quart, loin des escaliers, piliers et champignons), tournées vers la tour :
// 4 sur le pourtour (46 m) et 2 un peu plus près (38 m), de part et d'autre du champignon
function apparitions() {
  const liste = [];
  for (let k = 0; k < 4; k++) for (const [r, a] of [[46, 5], [46, 28], [38, 36], [38, 54], [46, 62], [46, 80]]) {
    const [x, z] = Q(k, ...polaire(r, a));
    liste.push({ x, z, ry: O.regarder(x, z, 0, 0) });
  }
  return liste;
}
// 2 autels, face à face sur le sable, entre le socle de la tour et les piliers (quarts est et ouest)
const AUTELS = [0, 2].map(k => { const [x, z] = Q(k, ...polaire(16, 45)); return { x: mm(x), z: mm(z) }; });

class CarteTourbillon extends Monde {
  constructor(graine) {
    super(graine, FORME);
    O.finirCarte(this, {
      rayonJeu: 75, apparition: 'sol', apparitions: { libre: apparitions() }, zoneCarte: { type: 'aucune' },
      centreEsprits: { x: 0, z: 0 }, mer: false, ilesLointaines: false, vueAccueil: { r: 120, h: 58 }, ambiance: {},
    });
  }
  genererTerrain() {
    const bosses = O.creerBruit(O.hasard(this.graine + 1));
    O.terrainDepuis(this, (x, z) => {
      const d = Math.hypot(x, z);
      if (d <= 69) return SOL;
      return SOL + O.lisse(69, 82, d) * 1.5 + O.lisse(82, 175, d) * (5 + bosses(x / 38, z / 38) * 12);
    });
  }
  creuserRiviere() {} creuserLac() {} genererRoutes() {} genererSecrets() {}
  genererLieux() {
    O.lieu(this, 'Arène Tourbillon', 0, 0, 72);
    this.objectifs = { pointsBots: [], sommetTour: { x: 0, z: 0, y: SOMMET }, coffresTour: [], autels: AUTELS.map(a => ({ ...a })) };
    anneaux(this);
    tourCentrale(this);
    for (let k = 0; k < 4; k++) quart(this, k);
    graphe(this);
  }
  genererArbresRochers() {
    // 2 coffres dorés au sommet de la tour
    const c1 = O.coffre(this, -1.4, 1.3, { y: SOMMET, dore: true }), c2 = O.coffre(this, 1.4, 1.3, { y: SOMMET, dore: true });
    this.objectifs.coffresTour = [c1.id, c2.id];
    // collines tout autour : arbres et rochers (décor, derrière les remparts)
    const r = this.rng;
    for (let n = 0, essai = 0; n < 80 && essai < 500; essai++) {
      const a = r() * Math.PI * 2, d = 78 + r() * 95, s = 0.9 + r() * 0.6, sapin = r() < 0.45;
      const x = mm(Math.cos(a) * d), z = mm(Math.sin(a) * d);
      if (this.arbres.some(t => Math.hypot(t.x - x, t.z - z) < 7)) continue;
      O.arbre(this, x, z, sapin ? 'sapin' : 'feuillu', s);
      n++;
    }
    for (let i = 0; i < 16; i++) {
      const a = r() * Math.PI * 2, d = 76 + r() * 80, s = 1.2 + r() * 1.6;
      O.rocher(this, mm(Math.cos(a) * d), mm(Math.sin(a) * d), s);
    }
  }
  genererPointsButin() {
    // 5 par quart : sable (entre les piliers, sous la passerelle), gradins, remparts, coin du socle de la tour
    for (let k = 0; k < 4; k++) {
      const P = (x, z, y) => { const [px, pz] = Q(k, x, z); O.pointButin(this, px, pz, { y }); };
      P(19.8, 19.8, SOL);
      P(34.6, 0, SOL);
      P(...polaire(55, 60), GRADINS);
      P(...polaire(64, 22.5), REMPARTS);
      P(7, 7, SOCLE);
    }
  }
  genererBonus() {
    this.trampolines = []; this.sources = [];
    // 4 champignons sur le sable, en diagonale : ils envoient sur les gradins
    for (let k = 0; k < 4; k++) { const [x, z] = Q(k, 31.11, 31.11); O.champignon(this, x, z, { y: SOL }); }
  }
  biome(x, z) { return Math.hypot(x, z) < 69 ? 'desert' : 'prairie'; }   // sable dans l'arène (bruits de pas)
  couleurSol(x, z, h, n, c) {
    const d = Math.hypot(x, z);
    if (d < 69) {
      // sable de l'arène, avec un tourbillon de sable plus foncé (4 bras) autour de la tour
      const bras = d > 12 && d < 49 && Math.cos((Math.atan2(z, x) + d / 14) * 4) > 0.55;
      return c.set(bras ? (n > 0.5 ? '#cfae78' : '#c7a56f') : n > 0.5 ? '#e8d1a0' : '#e0c692');
    }
    return c.setHSL(0.25 + n * 0.07, 0.5, 0.33 + n * 0.1);
  }
  poidsSol(x, z, h, w) { return O.poidsUnique(w, Math.hypot(x, z) < 69 ? O.SABLE : O.HERBE); }
}

// pret: true : testée dans une vraie partie avec le lot L1 (voir l'en-tête)
export default { id: 'tourbillon', nom: 'Arène Tourbillon', version: 1, graine: 150315, pret: true, Classe: CarteTourbillon };
