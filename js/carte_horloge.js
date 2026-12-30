// Carte « Place de la Grande Horloge » (id horloge) du mode 🕛 2026 contre 2027 (Nouvel An).
// C'est le Hameau des Sapins-Givrés (js/carte_givre.js) le soir du réveillon : même cuvette, mêmes forts, mêmes couverts,
// même graphe des bots ; le relief des collines et les fenêtres des chalets sont tirés avec la graine 270101. Le Grand Sapin est devenu la
// Grande Horloge (même colonne qui bloque), le Marché de Noël le Marché du Réveillon, le Fort Rouge le Fort des Vingt-Six
// (ouest, violet) et le Fort Bleu le Fort des Vingt-Sept (est, or).
// Zone jouable : 180 × 180 m (rayon de jeu 90 m, cercle de murs invisibles à 82 m). 3 couloirs entre les forts :
// nord (marché), centre (horloge), sud (patinoire).
//
// Règles suivies (contrat en tête de js/cartes.js) :
// - tout est fabriqué en CODE, à l'identique chez l'hôte et chez chaque invité : aucun Math.random, aucune date, rien qui
//   dépende de la qualité graphique ou des modèles chargés (les petites variations viennent de O.hache, qui ne lit que la
//   position, et du this.rng des maisons) ;
// - le côté est est le REFLET EXACT du côté ouest (x → -x), relief compris : aucune équipe n'est avantagée. Même les
//   chalets (fenêtres tirées avec this.rng) : le chalet de l'est recopie les fenêtres de son jumeau de l'ouest, et les
//   sapins des collines et de la plaine sont posés par paires ;
// - pas de butin au hasard, pas de coffre (ceux que les maisons posent toutes seules sont retirés), pas de champignon, pas
//   de fontaine, pas d'eau ; seulement 2 râteliers fixes dans chaque fort (munitions et mini-gourde, qui reviennent seuls) ;
// - AUCUN modèle 3D : l'Horloge, les caisses de fusées, les bonshommes et les enseignes « 2026 » / « 2027 » sont dessinés
//   en code (blocs de 64 m et décor lumineux). Les enseignes sont du DESSIN seulement (elles n'entrent pas dans
//   l'empreinte ni dans le test de symétrie) ;
// - creerDecor ajoute 2 objets dessinés à la carte : l'anneau du cercle de l'Horloge (couleur de l'équipe qui la tient) et
//   les 12 aiguilles des 4 cadrans. Le mode les règle avec les méthodes reglerHorloge(reste) et couleurAnneau(hex, opacite),
//   qui ne font rien tant que le décor n'est pas dessiné (chez l'hôte sans écran, par exemple).
//
// Briques en plus de js/carte_outils.js (gardées ICI, comme le demande le plan) : grandeHorloge, stand, kiosque, passage
// (passage couvert), guirlande, fanion, tasNeige, traineau, luges, caisseFusees, bonhomme, enseigne.
import * as THREE from 'three';
import { Monde } from './monde.js';
import * as O from './carte_outils.js';

const FORME = { demi: 110 };   // ignoré avant le lot L6 (monde paramétrable)

// ---------- Repères (en mètres ; x vers l'est, z vers le sud) ----------
const SOL = 3;                                     // hauteur du sol de la cuvette
const PLACE = { x: 0, z: 0, r: 12 };               // Place de la Grande Horloge
const MARCHE = { x: 0, z: -40, r: 20 };            // Marché du Réveillon (centre de l'arc des chalets)
const PATINOIRE = { x: 0, z: 45, r: 15 };          // disque de glace de 30 m
const KIOSQUE = { x: 0, z: 67 };
const FORT = { x: -62, z: 0, larg: 26, prof: 12 }; // Fort des Vingt-Six (le Fort des Vingt-Sept est son reflet)
const HORLOGE = { x: 0, z: 0, y: SOL, r: 8 };      // cercle à tenir au pied de l'Horloge
// 8 postes à 5 m du centre, dans l'ordre du tour (pour les bots qui gardent l'Horloge)
const POSTES = [[5, 0], [3.5, 3.5], [0, 5], [-3.5, 3.5], [-5, 0], [-3.5, -3.5], [0, -5], [3.5, -3.5]];
const MUR = 82;                                    // cercle de murs invisibles
const C = {
  neige: '#eef4fa', dessus: '#ffffff', bois: '#7a4a28', boisClair: '#9b6a3f', poteau: '#5a3a1e',
  vingtSix: '#9b7bff', vingtSept: '#ffc23a', or: '#ffd84a', lampe: '#ffd9a0',
  pierre: '#8d8a96', pierreClaire: '#b3afba', toit: '#1f2a4d', cadran: '#18203a',
};
const AMPOULES = ['#ffd84a', '#f4f4ff', '#ff6fb5', '#5fe3ff', '#b27bff'];

// Allées du sol (côté ouest, x <= 0 ; le côté est est lu en miroir) : [x0, z0, x1, z1]
const ALLEES = [
  [-56, 0, -12, 0],                                                                   // couloir du centre
  [-52, -8, -46, -18], [-46, -18, -38, -27], [-38, -27, -26, -33], [-26, -33, -14, -36], [-14, -36, 0, -38], // nord
  [-52, 8, -46, 18], [-46, 18, -36, 28], [-36, 28, -24, 36], [-24, 36, -16, 44],     // sud
  [0, -12, 0, -31], [0, 12, 0, 30],                                                   // passage couvert, vers la patinoire
];

// Couverts du côté ouest (recopiés en miroir à l'est)
const COUVERTS = [
  { t: 'muret', x: -46, z0: -3, z1: 3 },     // centre, en quinconce
  { t: 'muret', x: -36, z0: 1, z1: 7 },
  { t: 'muret', x: -27, z0: -7, z1: -1 },
  { t: 'muret', x: -30, z0: -24, z1: -19 },  // nord
  { t: 'muret', x: -33, z0: 36, z1: 41 },    // sud
  { t: 'muret', x: -16, z0: 12, z1: 17 },    // entre l'horloge et la patinoire
  { t: 'tas', x: -40, z: -11 }, { t: 'tas', x: -31, z: 12 }, { t: 'tas', x: -29, z: 21 }, { t: 'tas', x: -20, z: -10 },
  { t: 'paquets', x: -36, z: -17 }, { t: 'paquets', x: -20, z: 26 },
  { t: 'traineau', x: -41, z: 27 },
];
// demi-largeur (le long de x) de chaque couvert, pour poser les abris juste derrière
const DEMI_X = { muret: 0.4, tas: 1.6, paquets: 1.1, traineau: 1.7 };

// Graphe de chemins des bots : points du côté ouest (recopiés en miroir), points du milieu (x = 0), liens
const NAV_COTE = {
  F0: [-62, 0], F1: [-51, 0], FN: [-51, -8], FS: [-51, 8],
  M1: [-46, -7], M2: [-46, 7], M3: [-36, -3], M4: [-27, 3], M5: [-14, 0], PW: [-5, 0],
  N1: [-46, -18], N2: [-38, -27], N3: [-26, -33], N4: [-14, -36],
  S1: [-46, 18], S2: [-36, 28], S3: [-24, 36], RW: [-18, 45],
};
const NAV_MILIEU = { PN: [0, -5], PS: [0, 5], QS: [0, -16], QN: [0, -31], MK: [0, -38], MN: [0, -50], RN: [0, 27], RC: [0, 45] };
const LIENS_COTE = [
  ['F0', 'F1'], ['F0', 'FN'], ['F0', 'FS'], ['F1', 'FN'], ['F1', 'FS'], ['F1', 'M1'], ['F1', 'M2'], ['FN', 'M1'], ['FS', 'M2'],
  ['M1', 'M3'], ['M2', 'M3'], ['M3', 'M4'], ['M4', 'M5'], ['M5', 'PW'], ['PW', 'PN'], ['PW', 'PS'],
  ['FN', 'N1'], ['N1', 'M1'], ['N1', 'N2'], ['N2', 'N3'], ['N3', 'N4'], ['N4', 'MK'], ['N4', 'M5'],
  ['FS', 'S1'], ['S1', 'M2'], ['S1', 'S2'], ['S2', 'S3'], ['S3', 'RW'], ['RW', 'RC'], ['S3', 'RN'], ['M5', 'RN'],
];
const LIENS_MILIEU = [['PN', 'QS'], ['QS', 'QN'], ['QN', 'MK'], ['MK', 'MN'], ['PS', 'RN'], ['RN', 'RC']];
// Couloirs pour les bots (points [x, z] dans l'ordre du Fort des Vingt-Six vers le Fort des Vingt-Sept)
const COULOIRS = {
  nord: [[-38, -27], [-14, -36], [0, -38], [14, -36], [38, -27]],
  centre: [[-36, -3], [-14, 0], [0, -5], [14, 0], [36, -3]],
  sud: [[-36, 28], [-18, 45], [0, 45], [18, 45], [36, 28]],
};

// ---------- Relief (le même que le Hameau des Sapins-Givrés) ----------
// 3 m dans la cuvette (+ un petit bourrelet de neige autour de la glace), collines de 12 à 18 m entre 72 et 100 m,
// puis plaine de neige vers 6 m jusqu'au bord. Lu avec |x| : l'est est le reflet exact de l'ouest.
function hauteurHorloge(x, z, crete, bosses) {
  const ax = Math.abs(x);
  let h = SOL;
  const dp = Math.hypot(x - PATINOIRE.x, z - PATINOIRE.z);
  if (dp < 19) { const u = (dp - 16.3) / 1.1; h += 0.3 * Math.exp(-u * u); }
  const d = Math.hypot(x, z);
  if (d <= 72) return h;
  const c = 12 + 6 * crete((ax / d) * 2.4 + 7.3, (z / d) * 2.4 + 7.3);  // crête de 12 à 18 m
  const b = (bosses(ax / 17 + 3.1, z / 17 + 3.1) - 0.5) * 3;            // petites bosses
  const monte = O.lisse(72, 94, d), descend = O.lisse(102, 132, d);
  const colline = h + (c - h) * monte + b * monte;
  const plaine = 6 + (bosses(ax / 45 + 11, z / 45 + 11) - 0.5) * 2.4;
  return colline + (plaine - colline) * descend;
}
function distSeg(x, z, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L));
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
}
const TMP_C = new THREE.Color();

// ---------- Briques de cette carte (tout est fait avec l'API publique de Monde et carte_outils.js) ----------
// Boîte « tournée » d'un quart de tour : (lx, lz) = coordonnées locales, face = côté vers lequel l'objet regarde
const FACES = { '+z': [0, 1], '-z': [0, -1], '+x': [1, 0], '-x': [-1, 0] };
function versMonde(x, z, face, lx, lz) {
  const [fx, fz] = FACES[face];
  return [x + lx * fz + lz * fx, z - lx * fx + lz * fz];
}
function boiteTournee(m, x, z, face, lx0, y0, lz0, lx1, y1, lz1, couleur, solide) {
  const [ax, az] = versMonde(x, z, face, lx0, lz0), [bx, bz] = versMonde(x, z, face, lx1, lz1);
  return solide ? O.solide(m, ax, y0, az, bx, y1, bz, couleur) : O.deco(m, ax, y0, az, bx, y1, bz, couleur);
}

// La Grande Horloge : tour de pierre ronde, chambre carrée à 4 cadrans, toit bleu nuit à 4 pans et flèche dorée.
// Ce qui bloque est la MÊME colonne que le Grand Sapin du Hameau (rayon 2,5 m, de 2,5 à 22 m) : tout le reste est du dessin.
// Les cadrans sont à 2,45 m du centre (face avant à 2,51 m), centrés à SOL + CADRAN_Y ; les aiguilles sont posées par
// creerDecor (elles bougent : voir reglerHorloge).
const CADRAN_Y = 11.7, CADRAN_R = 1.8, CADRAN_D = 2.45;
const CADRANS = [[0, 1], [1, 0], [0, -1], [-1, 0]];   // normales (nx, nz) des 4 faces
function grandeHorloge(m, x, z) {
  const y = SOL;
  O.colonne(m, x, y - 0.5, z, 2.5, 19.5, C.poteau, { dessin: false });            // ce qui bloque (joueurs et tirs)
  m.C.cylindre(x, y - 0.1, z, 2.75, 2.85, 0.45, C.pierreClaire, 20);              // socle
  m.C.cylindre(x, y + 0.35, z, 2.3, 2.5, 9.15, C.pierre, 20);                     // tour ronde, jusqu'à SOL + 9,5
  m.C.cylindre(x, y + 2.9, z, 2.5, 2.5, 0.3, C.or, 20);                           // bandeau doré
  m.C.cylindre(x, y + 8.6, z, 2.38, 2.38, 0.25, C.or, 20);                        // (et un second sous la chambre)
  // fenêtres éclairées de la tour (une par face)
  for (const [nx, nz] of CADRANS) {
    const rx = nz, rz = -nx;   // « droite » de la face, vue de dehors
    const ax = x + nx * 2.31 - rx * 0.22, az = z + nz * 2.31 - rz * 0.22, bx = x + nx * 2.44 + rx * 0.22, bz = z + nz * 2.44 + rz * 0.22;
    O.lumiere(m, ax, y + 5.2, az, bx, y + 6.8, bz, C.lampe);
  }
  // chambre de l'horloge, carrée, avec ses corniches dorées
  O.deco(m, x - 2.4, y + 9.5, z - 2.4, x + 2.4, y + 13.9, z + 2.4, C.pierreClaire);
  O.deco(m, x - 2.55, y + 9.35, z - 2.55, x + 2.55, y + 9.6, z + 2.55, C.or);
  O.deco(m, x - 2.6, y + 13.8, z - 2.6, x + 2.6, y + 14.1, z + 2.6, C.or);
  // 4 cadrans bleu nuit cerclés d'or, 12 repères lumineux dorés chacun, axe doré au centre
  const yc = y + CADRAN_Y;
  for (const [nx, nz] of CADRANS) {
    const rx = nz, rz = -nx, penche = [nz ? Math.PI / 2 : 0, 0, nx ? Math.PI / 2 : 0];
    m.C.cylindre(x + nx * 2.43, yc, z + nz * 2.43, CADRAN_R + 0.15, CADRAN_R + 0.15, 0.1, C.or, 28, ...penche);
    m.C.cylindre(x + nx * CADRAN_D, yc, z + nz * CADRAN_D, CADRAN_R, CADRAN_R, 0.12, C.cadran, 28, ...penche);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, s = k % 3 === 0 ? 0.13 : 0.07, R = 1.5;
      const px = x + nx * 2.535 + rx * Math.sin(a) * R, py = yc + Math.cos(a) * R, pz = z + nz * 2.535 + rz * Math.sin(a) * R;
      // (épaisse de 5 cm le long de la normale, carrée dans le plan du cadran)
      const ex = nx ? 0.025 : s, ez = nz ? 0.025 : s;
      O.lumiere(m, px - ex, py - s, pz - ez, px + ex, py + s, pz + ez, C.or);
    }
    const cx = x + nx * 2.605, cz = z + nz * 2.605, ex = nx ? 0.095 : 0.1, ez = nz ? 0.095 : 0.1;
    O.lumiere(m, cx - ex, yc - 0.1, cz - ez, cx + ex, yc + 0.1, cz + ez, C.or);
  }
  // toit à 4 pans (cône à 4 côtés tourné d'un huitième de tour : ses arêtes vont aux coins de la chambre) et flèche
  m.C.cone(x, y + 14.1, z, 3.7, 3.8, C.toit, 4, 0, Math.PI / 4, 0);
  O.lumiere(m, x - 0.12, y + 17.4, z - 0.12, x + 0.12, y + 19.0, z + 0.12, C.or);
  O.lumiere(m, x - 0.3, y + 18.1, z - 0.3, x + 0.3, y + 18.7, z + 0.3, '#fff1b0');
}

// Les 12 aiguilles (4 cadrans × heures, minutes, trotteuse) : longueur, largeur, épaisseur, distance au centre de la tour
// (devant la face du cadran, à 2,51 m), bout qui dépasse derrière l'axe, couleur
const AIGUILLES = [
  { long: 1.05, larg: 0.16, ep: 0.04, sortie: 2.55, arriere: 0.18, couleur: '#fff1c9' },  // heures
  { long: 1.55, larg: 0.11, ep: 0.04, sortie: 2.6, arriere: 0.22, couleur: '#fff1c9' },   // minutes
  { long: 1.65, larg: 0.045, ep: 0.03, sortie: 2.65, arriere: 0.35, couleur: '#ff4a6b' }, // trotteuse
];
const DEPART = 7 * 60;   // l'Horloge affiche 23 h 53 tant que le mode ne l'a pas réglée
const ANNEAU_LIBRE = '#d9dde2';

// Stand du marché (3,2 × 2,2 m) : comptoir solide, poteaux, auvent rayé, lampe, marchandises
function stand(m, x, z, face, couleur) {
  const y = SOL, B = (a, b, c, d, e, f, col, s = false) => boiteTournee(m, x, z, face, a, y + b, c, d, y + e, f, col, s);
  B(-1.6, -0.1, 0.55, 1.6, 1.0, 1.1, C.boisClair, true);           // comptoir (on se cache derrière)
  B(-1.65, 1.0, 0.5, 1.65, 1.08, 1.15, '#f3ecdc');                  // nappe
  B(-1.6, -0.1, -1.1, 1.6, 2.4, -0.95, C.bois, true);               // fond
  for (const [a, c] of [[-1.55, -1.0], [1.55, -1.0], [-1.55, 1.05], [1.55, 1.05]]) B(a - 0.08, -0.1, c - 0.08, a + 0.08, 2.6, c + 0.08, C.poteau, true);
  for (let k = 0; k < 5; k++) B(-1.9 + k * 0.76, 2.6, -1.35, -1.9 + (k + 1) * 0.76, 2.75, 1.5, k % 2 ? '#f6f1e6' : couleur); // auvent
  B(-1.95, 2.75, -1.4, 1.95, 2.88, 1.55, C.dessus);                 // neige sur l'auvent
  const [lx0, lz0] = versMonde(x, z, face, -1.4, 1.36), [lx1, lz1] = versMonde(x, z, face, 1.4, 1.46);
  O.lumiere(m, lx0, y + 2.42, lz0, lx1, y + 2.54, lz1, C.lampe);
  const BIENS = ['#9b7bff', '#ffc23a', '#ff6fb5', '#5fe3ff', '#f4f4ff'];   // cotillons, chapeaux, serpentins
  for (let k = 0; k < 4; k++) { const a = -1.2 + k * 0.75; B(a, 1.08, 0.65, a + 0.42, 1.08 + 0.2 + (k % 2) * 0.12, 1.0, BIENS[(k + Math.round(x)) & 3]); }
}

// Kiosque à musique : dalle de 7 × 7 m, marches vers la patinoire, 8 poteaux, rambarde, toit rouge enneigé, lumières
function kiosque(m, x, z) {
  const y = SOL, haut = y + 0.7, R = 3.2;
  O.plateforme(m, x, z, 7, 7, haut, '#e3ddd1', { epaisseur: 1.2 });
  O.escalier(m, x, z - 6.5, y, x, z - 3.5, haut, 2.4, '#d3cabc');
  const coins = [];
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2, px = x + Math.cos(a) * R, pz = z + Math.sin(a) * R;
    coins.push([px, pz]);
    O.solide(m, px - 0.11, haut, pz - 0.11, px + 0.11, haut + 2.8, pz + 0.11, '#f4efe6');
  }
  for (let k = 0; k < 8; k++) {
    const [ax, az] = coins[k], [bx, bz] = coins[(k + 1) % 8];
    if (Math.min(az, bz) < z - 2 && Math.abs(ax + bx - 2 * x) < 0.5) continue; // (l'entrée, côté patinoire)
    const n = 5;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, px = ax + (bx - ax) * (t0 + t1) / 2, pz = az + (bz - az) * (t0 + t1) / 2;
      O.deco(m, px - 0.28, haut + 0.85, pz - 0.28, px + 0.28, haut + 0.95, pz + 0.28, '#f4efe6');
    }
  }
  O.solide(m, x - 3.6, haut + 2.8, z - 3.6, x + 3.6, haut + 3.0, z + 3.6, '#5a3fb0', { dessin: false });
  m.C.cone(x, haut + 2.8, z, 4.5, 2.1, '#5a3fb0', 8);
  m.C.cone(x, haut + 3.75, z, 2.6, 1.25, '#f2f6fa', 8);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, px = x + Math.cos(a) * 4.25, pz = z + Math.sin(a) * 4.25, s = 0.12;
    O.lumiere(m, px - s, haut + 2.72 - s, pz - s, px + s, haut + 2.72 + s, pz + s, AMPOULES[k % AMPOULES.length]);
  }
  O.lumiere(m, x - 0.25, haut + 5.0, z - 0.25, x + 0.25, haut + 5.5, z + 0.25, C.or);
}

// Passage couvert le long de z (de za à zb) : poteaux, toit enneigé, guirlandes sous le bord du toit, lanternes
function passage(m, x, za, zb) {
  const y = SOL, h = 3.4, l = 2.0;
  for (let k = 0; k <= 4; k++) {
    const zz = za + ((zb - za) * k) / 4;
    for (const s of [-1, 1]) O.solide(m, x + s * l - 0.11, y - 0.1, zz - 0.11, x + s * l + 0.11, y + h, zz + 0.11, C.poteau);
  }
  O.solide(m, x - l - 0.35, y + h, za - 0.4, x + l + 0.35, y + h + 0.22, zb + 0.4, C.bois);
  O.deco(m, x - l - 0.4, y + h + 0.22, za - 0.45, x + l + 0.4, y + h + 0.42, zb + 0.45, C.dessus);
  let k = 0;
  for (let zz = za; zz <= zb + 0.01; zz += 0.9, k++) for (const s of [-1, 1]) {
    const px = x + s * (l + 0.3), q = 0.09;
    O.lumiere(m, px - q, y + h - 0.12 - q, zz - q, px + q, y + h - 0.12 + q, zz + q, AMPOULES[k % AMPOULES.length]);
  }
  for (let i = 1; i <= 3; i++) {
    const zz = za + ((zb - za) * i) / 4;
    O.deco(m, x - 0.03, y + h - 0.45, zz - 0.03, x + 0.03, y + h, zz + 0.03, '#2b2d33');
    O.lumiere(m, x - 0.18, y + h - 0.85, zz - 0.18, x + 0.18, y + h - 0.45, zz + 0.18, C.lampe);
  }
}

// Guirlande tendue de (ax, az) à (bx, bz), à la hauteur y, qui pend de « creux » mètres au milieu
function guirlande(m, ax, az, bx, bz, y, creux = 0.8) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(3, Math.round(L / 0.7));
  for (let i = 0; i <= n; i++) {
    const t = i / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = y - 4 * creux * t * (1 - t), s = 0.09;
    O.lumiere(m, px - s, py - s, pz - s, px + s, py + s, pz + s, AMPOULES[i % AMPOULES.length]);
  }
}

// Fanion d'un fort : mât solide fin + drapeau de la couleur de l'équipe + petite lanterne
function fanion(m, x, z, couleur, sens) {
  const y = SOL;
  O.solide(m, x - 0.09, y - 0.2, z - 0.09, x + 0.09, y + 6.2, z + 0.09, '#d9dde2');
  O.deco(m, x - 0.16, y + 6.2, z - 0.16, x + 0.16, y + 6.45, z + 0.16, C.or);
  // le drapeau flotte du côté du centre de la carte
  const x0 = x + sens * 0.09, x1 = x + sens * 1.9;
  O.deco(m, Math.min(x0, x1), y + 5.0, z - 0.04, Math.max(x0, x1), y + 6.1, z + 0.04, couleur);
  O.deco(m, Math.min(x0, x1), y + 5.45, z - 0.05, Math.max(x0, x1), y + 5.65, z + 0.05, '#ffffff');
  O.lumiere(m, x - 0.15, y + 2.4, z - 0.15, x + 0.15, y + 2.8, z + 0.15, C.lampe);
}

// Sol sous un objet posé en miroir : le plus haut des deux côtés (même hauteur pour l'objet et son reflet)
const solMiroir = (m, x, z) => Math.max(m.hauteurTerrain(x, z), m.hauteurTerrain(-x, z));

// Tas de neige d'environ 1,2 m (on se cache derrière) : deux boules aplaties + deux boîtes de collision
function tasNeige(m, x, z) {
  const y = solMiroir(m, x, z) - 0.05;
  m.C.sphere(x, y, z, 1.75, '#f2f6fa', 1, 0.68, 0.74, 10);
  m.C.sphere(x + 0.7, y, z + 0.35, 1.0, '#e9f0f7', 1, 0.8, 1, 8);
  O.solide(m, x - 1.5, y - 0.3, z - 1.1, x + 1.5, y + 0.8, z + 1.1, C.neige, { dessin: false });
  O.solide(m, x - 0.9, y + 0.8, z - 0.7, x + 0.9, y + 1.15, z + 0.7, C.neige, { dessin: false });
}

// Traîneau renversé sur le côté (3,4 m de long), avec ses patins dorés et quelques paquets tombés
function traineau(m, x, z) {
  const y = solMiroir(m, x, z);
  m.C.tournee(3.2, 1.1, 1.5, x, y + 0.78, z, 1.75, 0, 0, '#b8323a');
  m.C.tournee(3.0, 0.12, 1.3, x, y + 0.8, z + 0.05, 1.75, 0, 0, '#7d1f26');
  for (const yy of [0.3, 1.25]) m.C.tournee(3.7, 0.12, 0.12, x, y + yy, z - 0.95, 0, 0, 0, '#d9b44a');
  m.C.tournee(0.12, 1.1, 0.12, x - 1.85, y + 0.78, z - 0.95, 0, 0, 0.3, '#d9b44a');
  O.solide(m, x - 1.7, y - 0.2, z - 1.0, x + 1.7, y + 1.5, z + 0.95, '#b8323a', { dessin: false });
  O.deco(m, x + 1.9, y - 0.05, z + 0.5, x + 2.4, y + 0.4, z + 1.0, '#9b7bff');
  O.deco(m, x + 2.0, y - 0.05, z - 0.4, x + 2.35, y + 0.3, z + 0.0, '#e0b23a');
}

// Deux luges posées dans la neige et une debout (décor seulement)
function luges(m, x, z, s) {
  const y = solMiroir(m, x, z);
  for (const [dx, dz] of [[0, 0], [s * 1.6, 1.2]]) {
    O.deco(m, x + dx - 0.65, y + 0.22, z + dz - 0.25, x + dx + 0.65, y + 0.3, z + dz + 0.25, '#a0703c');
    for (const c of [-0.2, 0.2]) O.deco(m, x + dx - 0.72, y, z + dz + c - 0.03, x + dx + 0.72, y + 0.22, z + dz + c + 0.03, '#c8283a');
  }
  m.C.tournee(0.5, 1.3, 0.1, x - s * 1.2, y + 0.6, z - 1.4, 0.25, 0, 0, '#a0703c');
}

// Caisse de fusées (à la place de la pile de paquets du Hameau : MÊMES boîtes de collision) : grande caisse en bois,
// petite caisse rouge posée dessus, 3 fusées qui dépassent, mèches qui brillent
function caisseFusees(m, x, z, s) {
  const y = solMiroir(m, x, z) - 0.03;
  O.solide(m, x - 1.05, y - 0.2, z - 1.0, x + 1.05, y + 1.0, z + 1.15, '#c8283a', { dessin: false });
  const [a0, a1] = s > 0 ? [-0.8, -0.1] : [0.1, 0.8];
  O.solide(m, x + a0, y + 1.0, z - 0.7, x + a1, y + 1.55, z + 0.0, '#c8283a', { dessin: false });
  // dessin
  O.deco(m, x - 1.0, y - 0.05, z - 0.95, x + 1.0, y + 0.97, z + 1.1, '#9b6a3f');
  for (const yy of [0.12, 0.78]) O.deco(m, x - 1.03, y + yy, z - 0.98, x + 1.03, y + yy + 0.1, z + 1.13, '#5a3a1e');
  O.deco(m, x - 0.6, y + 0.32, z - 0.99, x + 0.6, y + 0.62, z - 0.96, '#e8413c');   // étiquette « FEUX » (bande rouge)
  O.deco(m, x - 0.6, y + 0.32, z + 1.11, x + 0.6, y + 0.62, z + 1.14, '#e8413c');
  O.deco(m, x + a0 + 0.02, y + 0.97, z - 0.68, x + a1 - 0.02, y + 1.53, z - 0.02, '#b8323a');
  O.deco(m, x + a0, y + 1.2, z - 0.7, x + a1, y + 1.3, z, C.or);
  const COUL = ['#9b7bff', '#ffc23a', '#ff6fb5'];
  for (let k = 0; k < 3; k++) {
    const px = x + s * (0.25 + k * 0.27), pz = z + 0.25 + (k % 2) * 0.35, h = 0.75 + k * 0.12;   // (de l'autre côté de la petite caisse)
    m.C.cylindre(px, y + 0.9, pz, 0.09, 0.09, h, COUL[k], 8);
    m.C.cone(px, y + 0.9 + h, pz, 0.13, 0.26, COUL[(k + 1) % 3], 8);
    O.lumiere(m, px - 0.04, y + 0.97, pz - 0.18, px + 0.04, y + 1.05, pz - 0.1, '#ffb347');   // mèche
  }
}

// Bonhomme de neige (collision du Hameau inchangée) qui regarde vers (vx, vz), avec un chapeau de fête et une écharpe
// à la couleur de son côté
function bonhomme(m, x, z, vx, vz, couleur) {
  const y = solMiroir(m, x, z) - 0.06;
  O.solide(m, x - 0.55, y, z - 0.55, x + 0.55, y + 2.15, z + 0.55, C.neige, { dessin: false });
  const L = Math.hypot(vx - x, vz - z) || 1, dx = (vx - x) / L, dz = (vz - z) / L;
  const blanc = '#f6f9fc', yt = y + 2.2;
  m.C.sphere(x, y + 0.6, z, 0.66, blanc, 1, 1, 1, 10);
  m.C.sphere(x, y + 1.5, z, 0.5, blanc, 1, 1, 1, 10);
  m.C.sphere(x, yt, z, 0.35, blanc, 1, 1, 1, 10);
  // nez carotte (le cône, couché vers +x puis tourné vers (dx, dz)) et yeux
  m.C.cone(x + dx * 0.45, yt, z + dz * 0.45, 0.06, 0.3, '#ff7b1a', 8, 0, Math.atan2(-dz, dx), -Math.PI / 2);
  for (const c of [-1, 1]) m.C.sphere(x + dx * 0.32 - dz * c * 0.12, yt + 0.08, z + dz * 0.32 + dx * c * 0.12, 0.045, '#111111', 1, 1, 1, 6);
  O.deco(m, x - 0.42, y + 1.86, z - 0.42, x + 0.42, y + 1.98, z + 0.42, couleur);   // écharpe
  m.C.cone(x, yt + 0.27, z, 0.24, 0.55, couleur, 10);                                  // chapeau de fête
  O.lumiere(m, x - 0.07, yt + 0.8, z - 0.07, x + 0.07, yt + 0.94, z + 0.07, '#ffffff'); // pompon
}

// Enseigne lumineuse « 2026 » ou « 2027 » au-dessus d'un fort : chiffres de 3 × 5 points de 32 cm, au pas de 45 cm, sur
// un panneau sombre tenu par 2 poteaux. sens = côté vers lequel le texte avance (lu depuis le centre de la carte :
// à l'ouest de +z vers -z, à l'est de -z vers +z). Dessin seulement (aucune boîte de collision).
const CHIFFRES = {
  0: ['111', '101', '101', '101', '111'],
  2: ['111', '001', '111', '100', '111'],
  6: ['111', '100', '111', '101', '111'],
  7: ['111', '001', '010', '010', '010'],
};
function enseigne(m, texte, x, sens, couleur) {
  const P = 0.45, D = 0.16, Y0 = 9.5, n = texte.length * 4 - 1, z0 = -sens * ((n - 1) * P) / 2, demi = ((n - 1) * P) / 2 + D;
  const dos = x + Math.sign(x) * 0.235;   // le panneau est derrière les lumières (vu du centre)
  O.deco(m, dos - 0.115, Y0 - D - 0.35, -demi - 0.4, dos + 0.115, Y0 + 4 * P + D + 0.35, demi + 0.4, '#1a1530');
  for (const zz of [-demi - 0.1, demi + 0.1]) O.deco(m, dos - 0.07, SOL - 0.1, zz - 0.07, dos + 0.07, Y0 - D - 0.35, zz + 0.07, '#2b2d33');
  // cadre lumineux
  const y0 = Y0 - D - 0.25, y1 = Y0 + 4 * P + D + 0.25, z1 = demi + 0.3, e = 0.04, xa = x - 0.05, xb = x + 0.05;
  O.lumiere(m, xa, y0 - e, -z1, xb, y0 + e, z1, couleur);
  O.lumiere(m, xa, y1 - e, -z1, xb, y1 + e, z1, couleur);
  for (const zz of [-z1, z1]) O.lumiere(m, xa, y0, zz - e, xb, y1, zz + e, couleur);
  for (let i = 0; i < texte.length; i++) {
    const motif = CHIFFRES[texte[i]];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) {
      if (motif[r][c] !== '1') continue;
      const zz = z0 + sens * (i * 4 + c) * P, yy = Y0 + (4 - r) * P;
      O.lumiere(m, x - 0.06, yy - D, zz - D, x + 0.06, yy + D, zz + D, couleur);
    }
  }
}

// ---------- La carte ----------
class CarteHorloge extends Monde {
  constructor(g) {
    super(g, FORME);
    const ouest = O.apparitionsLigne(-64, -9, -64, 9, 8, 0, 0), est = O.refleterX(ouest);
    // abris derrière chaque couvert (côté ouest pour les Vingt-Six, côté est pour les Vingt-Sept), des deux moitiés
    const tous = [...COUVERTS, ...COUVERTS.map(c => ({ ...c, x: -c.x }))];
    const centre = c => (c.t === 'muret' ? { x: c.x, z: (c.z0 + c.z1) / 2 } : { x: c.x, z: c.z });
    const abri = (c, s) => { const p = centre(c); return { x: Math.round((p.x - s * (DEMI_X[c.t] + 1.2)) * 100) / 100, z: p.z }; };
    O.finirCarte(this, {
      rayonJeu: 90, apparition: 'sol', apparitions: { libre: [...ouest, ...est], equipes: [ouest, est] },
      zoneCarte: { type: 'aucune' }, centreEsprits: null, mer: false, ilesLointaines: false,
      vueAccueil: { r: 110, h: 55 }, ambiance: { nuit: 0.85 }, yVide: -30,
      objectifs: {
        // le cercle à tenir : présent = à HORLOGE.r m au plus de (x, z), à moins de 3 m de y ; postes {x, z} des gardiens
        horloge: { x: HORLOGE.x, z: HORLOGE.z, y: HORLOGE.y, r: HORLOGE.r, postes: POSTES.map(([x, z]) => ({ x, z })) },
        forts: [{ x: FORT.x, z: FORT.z }, { x: -FORT.x, z: FORT.z }],
        entrees: [{ x: -51, z: 0 }, { x: 51, z: 0 }],
        couloirs: COULOIRS,
        abris: [tous.map(c => abri(c, 1)), tous.map(c => abri(c, -1))],
      },
    });
  }

  // ----- Terrain -----
  genererTerrain() {
    this.symetrieX = true;   // (objets posés à la même hauteur des deux côtés : voir O.sol dans carte_outils.js)
    const crete = O.creerBruit(O.hasard(this.graine + 1)), bosses = O.creerBruit(O.hasard(this.graine + 2));
    O.terrainDepuis(this, (x, z) => hauteurHorloge(x, z, crete, bosses), { zoneNeige: O.PARTOUT, zoneDesert: O.NULLE_PART, montagnes: [] });
  }
  creuserRiviere() {}
  creuserLac() {}
  genererRoutes() {}

  // ----- Lieux, maisons, forts, couverts, graphe des bots -----
  genererLieux() {
    O.lieu(this, 'Grande Horloge', PLACE.x, PLACE.z, PLACE.r);
    O.lieu(this, 'Marché du Réveillon', 0, -45, 18);
    O.lieu(this, 'Patinoire', PATINOIRE.x, PATINOIRE.z, 16);
    O.lieu(this, 'Fort 2026', FORT.x, FORT.z, 14);
    O.lieu(this, 'Fort 2027', -FORT.x, FORT.z, 14);

    // Maisons d'abord (elles aplanissent le sol sous elles) : 6 chalets du marché en arc, porte vers la place du marché.
    // Par paires : le chalet de l'ouest, puis son reflet à l'est, qui recopie ses fenêtres (murs ouest et est échangés)
    // et ses couleurs : les deux côtés ont les mêmes murs, donc les mêmes abris.
    const parPaire = (x, z, o) => {
      const A = O.maison(this, x, z, o(x)), B = O.maison(this, -x, z, o(-x));
      if (A && B) {
        B.fenetres = [A.fenetres[0], A.fenetres[1], A.fenetres[3], A.fenetres[2]];
        B.mur = A.mur; B.toit = A.toit; B.bord = A.bord;
        // même plancher pour les deux (sur une pente, le sol n'est pas tout à fait le même des deux côtés)
        if (A.h0 !== B.h0) { const h = Math.max(A.h0, B.h0); for (const H of [A, B]) { H.h0 = h; this.aplanir(H.x0, H.z0, H.x1, H.z1, h, 6); } }
      }
      return [A, B];
    };
    const chalets = new Map();
    for (const deg of [195, 225, 255]) {
      const a = (deg * Math.PI) / 180, x = Math.round((MARCHE.x + Math.cos(a) * 26) * 10) / 10, z = Math.round((MARCHE.z + Math.sin(a) * 26) * 10) / 10;
      const porte = xx => { const dx = MARCHE.x - xx, dz = MARCHE.z - z; return Math.abs(dx) > Math.abs(dz) * 1.5 ? (dx > 0 ? 3 : 2) : 1; };
      const [A, B] = parPaire(x, z, xx => ({ style: 'chalet', porte: porte(xx), w: 8, d: 8, etage: false }));
      chalets.set(deg, A); chalets.set(540 - deg, B);
    }
    // (dans l'ordre de l'arc, d'ouest en est : les guirlandes vont d'un toit au suivant)
    this.chalets = [195, 225, 255, 285, 315, 345].map(deg => chalets.get(deg)).filter(Boolean);
    // 4 chalets de décor sur les collines (hors de la zone de jeu), eux aussi par paires
    for (const deg of [145, 215]) {
      const a = (deg * Math.PI) / 180, x = Math.round(Math.cos(a) * 97), z = Math.round(Math.sin(a) * 97);
      parPaire(x, z, xx => ({ style: 'chalet', porte: Math.abs(xx) > Math.abs(z) ? (xx > 0 ? 2 : 3) : (z > 0 ? 0 : 1), w: 8, d: 10, etage: false }));
    }

    // Bord de la zone de jeu
    O.murCercle(this, 0, 0, MUR);

    // Centre : la Grande Horloge, 4 bancs, 4 lampadaires
    grandeHorloge(this, PLACE.x, PLACE.z);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) O.banc(this, sx * 6, sz * 6, { axe: 'x', long: 2 });
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) O.lampadaire(this, sx * 3.5, sz * 11.5, { couleur: C.lampe });

    // Nord : stands, guirlandes entre les toits des chalets, passage couvert vers la place
    for (const [deg, couleur] of [[200, '#7b4fd6'], [240, '#e0a020'], [300, '#e0a020'], [340, '#7b4fd6']]) {
      const a = (deg * Math.PI) / 180, x = Math.round((MARCHE.x + Math.cos(a) * 13) * 10) / 10, z = Math.round((MARCHE.z + Math.sin(a) * 13) * 10) / 10;
      const dx = MARCHE.x - x, dz = MARCHE.z - z;
      stand(this, x, z, Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? '+x' : '-x') : (dz > 0 ? '+z' : '-z'), couleur);
    }
    for (let i = 0; i + 1 < this.chalets.length; i++) {
      const A = this.chalets[i], B = this.chalets[i + 1];
      const coin = (H, vers) => [vers.x > H.x ? H.x1 : H.x0, vers.z > H.z ? H.z1 : H.z0];
      const [ax, az] = coin(A, B), [bx, bz] = coin(B, A);
      guirlande(this, ax, az, bx, bz, A.h0 + A.haut + 0.1, 0.7);
    }
    passage(this, 0, -30.5, -17);

    // Sud : kiosque, 4 bonshommes autour de la patinoire (chapeau à la couleur de leur côté)
    kiosque(this, KIOSQUE.x, KIOSQUE.z);
    for (const [x, z] of [[-10, 61.5], [10, 61.5], [-16.5, 53], [16.5, 53]]) bonhomme(this, x, z, PATINOIRE.x, PATINOIRE.z, x < 0 ? C.vingtSix : C.vingtSept);

    // Les deux forts (celui de l'est est le reflet exact de celui de l'ouest), leurs fanions et leurs enseignes
    O.miroirX(s => {
      const fx = s * FORT.x;
      O.fortNeige(this, fx, FORT.z, { larg: FORT.larg, prof: FORT.prof, h: 1.4, ep: 0.9, sens: s });
      for (const tz of [-19, 19]) O.tour(this, s * -57, tz, { h: 3, cote: 3, rampe: s > 0 ? '-x' : '+x' });
      fanion(this, s * -67, 0, s > 0 ? C.vingtSix : C.vingtSept, s);
      enseigne(this, s > 0 ? '2026' : '2027', s * -69.5, s > 0 ? -1 : 1, s > 0 ? C.vingtSix : C.vingtSept);
    });

    // Couverts en miroir
    O.miroirX(s => {
      for (const c of COUVERTS) {
        const x = s * c.x;
        if (c.t === 'muret') O.muret(this, x, c.z0, x, c.z1, 0.9, { ep: 0.8, couleur: C.neige, dessus: C.dessus });
        else if (c.t === 'tas') tasNeige(this, x, c.z);
        else if (c.t === 'paquets') caisseFusees(this, x, c.z, s);
        else if (c.t === 'traineau') traineau(this, x, c.z);
      }
      luges(this, s * -24, -24, s);
    });

    // 12 lampadaires au bord de la cuvette
    for (let k = 0; k < 12; k++) {
      const a = ((k + 0.5) / 12) * Math.PI * 2, x = Math.round(Math.cos(a) * 760) / 10, z = Math.round(Math.sin(a) * 760) / 10;
      O.lampadaire(this, x, z, { couleur: C.lampe, h: 3.8 });
    }

    // Graphe des bots : côté ouest, côté est (reflet), milieu
    const id = {};
    for (const [k, [x, z]] of Object.entries(NAV_COTE)) id['R' + k] = O.noeud(this, x, z);
    for (const [k, [x, z]] of Object.entries(NAV_COTE)) id['B' + k] = O.noeud(this, -x, z);
    for (const [k, [x, z]] of Object.entries(NAV_MILIEU)) id[k] = O.noeud(this, x, z);
    const qui = (cote, k) => (k in NAV_MILIEU ? id[k] : id[cote + k]);
    for (const cote of ['R', 'B']) for (const [a, b] of LIENS_COTE) O.lien(this, qui(cote, a), qui(cote, b));
    for (const [a, b] of LIENS_MILIEU) O.lien(this, id[a], id[b]);
  }

  // Les maisons posent toutes seules un coffre (8 fois sur 10) : pas de coffre dans cette carte
  genererSecrets() { this.coffres.length = 0; }

  // ----- Sapins enneigés (bords, collines, plaine) et quelques rochers sur les collines -----
  genererArbresRochers() {
    const lampes = [];
    for (let k = 0; k < 12; k++) { const a = ((k + 0.5) / 12) * Math.PI * 2; lampes.push([Math.cos(a) * 76, Math.sin(a) * 76]); }
    const libre = (x, z, r) => this.libreDeMaison(x, z, 3) && this.zoneLibre(x, z, r) && lampes.every(([lx, lz]) => Math.hypot(lx - x, lz - z) > 3.5)
      && this.arbres.every(a => Math.hypot(a.x - x, a.z - z) > 3.2);
    // anneau intérieur (73 à 79 m, encore dans la cuvette) : côté ouest, puis reflet exact à l'est
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + ((i + 0.5) / 10) * Math.PI + (O.hache(i, 1, 21) - 0.5) * 0.1, d = 73 + O.hache(i, 2, 22) * 6;
      const x = Math.round(Math.cos(a) * d * 10) / 10, z = Math.round(Math.sin(a) * d * 10) / 10, s = 0.9 + O.hache(i, 3, 23) * 0.45;
      if (x > -1 || !libre(x, z, 1.2) || !libre(-x, z, 1.2)) continue;
      O.arbre(this, x, z, 'sapinNeige', s);
      O.arbre(this, -x, z, 'sapinNeige', s);
    }
    // (le reste aussi par paires : côté ouest, puis le reflet exact à l'est)
    const paire = (x, z, r, poser) => {
      if (x > -1 || !libre(x, z, r) || !libre(-x, z, r)) return null;
      return [poser(x), poser(-x)];
    };
    // collines (86 à 108 m)
    for (let i = 0; i < 17; i++) {
      const a = Math.PI / 2 + ((i + 0.5) / 17) * Math.PI + (O.hache(i, 4, 24) - 0.5) * 0.12, d = 86 + O.hache(i, 5, 25) * 22;
      const x = Math.round(Math.cos(a) * d * 10) / 10, z = Math.round(Math.sin(a) * d * 10) / 10, s = 1.0 + O.hache(i, 6, 26) * 0.55;
      paire(x, z, 1.2, xx => O.arbre(this, xx, z, 'sapinNeige', s));
    }
    // plaine (112 à 200 m)
    for (let i = 0; i < 44; i++) {
      const a = i * 2.39996, d = 112 + O.hache(i, 7, 27) * 88;
      const x = -Math.abs(Math.round(Math.cos(a) * d * 10) / 10), z = Math.round(Math.sin(a) * d * 10) / 10, s = 0.9 + O.hache(i, 8, 28) * 0.7;
      if (i % 2) continue;   // (une place sur deux, puisque chacune donne deux sapins)
      paire(x, z, 1.2, xx => O.arbre(this, xx, z, 'sapinNeige', s));
    }
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 2 + ((i + 0.5) / 4) * Math.PI + 0.2, d = 104 + O.hache(i, 9, 29) * 30;
      const x = Math.round(Math.cos(a) * d * 10) / 10, z = Math.round(Math.sin(a) * d * 10) / 10, s = 1.2 + O.hache(i, 10, 30) * 0.9;
      paire(x, z, 2, xx => O.rocher(this, xx, z, s));
    }
  }
  // Râteliers fixes dans chaque fort, entre les apparitions (x = ∓64) et l'entrée : munitions et mini-gourde, qui reviennent
  // tout seuls (sans butin au hasard, les munitions s'épuiseraient)
  genererPointsButin() {
    O.miroirX(s => {
      O.pointButin(this, s * -59, -5, { fixe: { objet: 'munitions' }, retour: 20 });
      O.pointButin(this, s * -59, 5, { fixe: { objet: 'minigourde', rarete: 1 }, retour: 30 });
    });
  }
  genererBonus() { this.trampolines = []; this.sources = []; }

  // ----- Sol -----
  biome(x, z) { return Math.hypot(x - PATINOIRE.x, z - PATINOIRE.z) < PATINOIRE.r ? 'glace' : 'neige'; }
  // force de l'allée la plus proche (0 = pas d'allée, 1 = au milieu) ; le dernier point est gardé (couleurSol puis poidsSol)
  surAllee(x, z) {
    const g = this._allee || (this._allee = { x: NaN, z: NaN, k: 0 });
    if (g.x === x && g.z === z) return g.k;
    let d = Infinity;
    const ax = -Math.abs(x);
    for (const [x0, z0, x1, z1] of ALLEES) { const e = distSeg(ax, z, x0, z0, x1, z1); if (e < d) d = e; }
    g.x = x; g.z = z; g.k = O.lisse(2.6, 1.2, d);
    return g.k;
  }
  couleurSol(x, z, h, n, c) {
    const d = Math.hypot(x, z);
    if (d < 80) {
      const dp = Math.hypot(x - PATINOIRE.x, z - PATINOIRE.z);
      if (dp < PATINOIRE.r) return c.set(n > 0.5 ? '#b9dcec' : '#a9d0e3');                       // glace
      if (d < PLACE.r) return c.set(d > PLACE.r - 1.2 ? '#9d968c' : n > 0.5 ? '#cfc8bd' : '#c2baae'); // pavés de la place
      c.set(n > 0.5 ? '#f3f7fb' : '#e7eef5');
      if (Math.hypot(x - MARCHE.x, z - MARCHE.z) < MARCHE.r) c.lerp(TMP_C.set('#d9e0e8'), 0.6);   // neige tassée du marché
      const k = this.surAllee(x, z);
      if (k > 0) c.lerp(TMP_C.set('#c9cdd1'), k * 0.75);
      return c;
    }
    return c.set(n > 0.5 ? '#f4f8fc' : '#e6edf5');
  }
  poidsSol(x, z, h, w) {
    const d = Math.hypot(x, z);
    if (d < 80) {
      if (Math.hypot(x - PATINOIRE.x, z - PATINOIRE.z) < PATINOIRE.r || d < PLACE.r) return O.poidsUnique(w, O.UNI);
      O.poidsUnique(w, O.NEIGE);
      const k = this.surAllee(x, z);
      if (k > 0) O.melangerPoids(w, O.CHEMIN, k * 0.5);
      return w;
    }
    return O.poidsUnique(w, O.NEIGE);
  }

  // ----- Dessin : l'anneau du cercle de l'Horloge et les aiguilles (rien ne change dans les collisions) -----
  // Les deux objets sont dans this.groupe : ils sont libérés avec la carte.
  creerDecor(opts = {}) {
    super.creerDecor(opts);
    const geoAnneau = new THREE.RingGeometry(HORLOGE.r - 0.3, HORLOGE.r, 64);
    geoAnneau.rotateX(-Math.PI / 2);   // couché, face vers le ciel
    const anneau = new THREE.Mesh(geoAnneau, new THREE.MeshBasicMaterial({ color: ANNEAU_LIBRE, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false }));
    anneau.position.set(HORLOGE.x, HORLOGE.y + 0.06, HORLOGE.z);
    anneau.renderOrder = 2;
    anneau.name = 'horloge:anneau';
    this.groupe.add(anneau);
    const aiguilles = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), CADRANS.length * AIGUILLES.length);
    const c = new THREE.Color();
    for (let i = 0; i < aiguilles.count; i++) aiguilles.setColorAt(i, c.set(AIGUILLES[i % AIGUILLES.length].couleur));
    aiguilles.instanceColor.needsUpdate = true;
    // (elles tournent : une sphère qui contient les 4 cadrans, posée une fois pour toutes)
    aiguilles.boundingSphere = new THREE.Sphere(new THREE.Vector3(HORLOGE.x, SOL + CADRAN_Y, HORLOGE.z), CADRAN_D + CADRAN_R + 1);
    aiguilles.name = 'horloge:aiguilles';
    this.groupe.add(aiguilles);
    this.dessinHorloge = { anneau, aiguilles, seconde: NaN, couleur: ANNEAU_LIBRE, m4: new THREE.Matrix4(), X: new THREE.Vector3(), Y: new THREE.Vector3(), Z: new THREE.Vector3() };
    this.reglerHorloge(DEPART);
  }

  // Les aiguilles affichent 24 h moins « reste » secondes (reste = 420 → 23 h 53, 0 → minuit). Les 12 matrices ne sont
  // recalculées que quand la seconde affichée change.
  reglerHorloge(reste) {
    const d = this.dessinHorloge;
    if (!d) return;
    const r = Math.max(0, Number(reste) || 0), s = Math.floor(86400 - r);
    if (s === d.seconde) return;
    d.seconde = s;
    const tours = [(s / 3600) % 12 / 12, (s / 60) % 60 / 60, (s % 60) / 60];   // heures, minutes, trotteuse (en tours)
    const { m4, X, Y, Z, aiguilles } = d;
    let i = 0;
    for (const [nx, nz] of CADRANS) {
      const rx = nz, rz = -nx;   // « droite » du cadran, vue de dehors (haut × normale)
      for (let k = 0; k < AIGUILLES.length; k++) {
        const A = AIGUILLES[k], a = tours[k] * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a);
        const dx = sa * rx, dy = ca, dz = sa * rz;   // direction de l'aiguille (dans le sens des aiguilles d'une montre)
        X.set(ca * rx, -sa, ca * rz).multiplyScalar(A.larg);
        Y.set(dx, dy, dz).multiplyScalar(A.long);
        Z.set(nx, 0, nz).multiplyScalar(A.ep);
        m4.makeBasis(X, Y, Z);
        const milieu = A.long / 2 - A.arriere;
        m4.setPosition(HORLOGE.x + nx * A.sortie + dx * milieu, SOL + CADRAN_Y + dy * milieu, HORLOGE.z + nz * A.sortie + dz * milieu);
        aiguilles.setMatrixAt(i++, m4);
      }
    }
    aiguilles.instanceMatrix.needsUpdate = true;
  }

  // Couleur et opacité de l'anneau du cercle (libre, tenu par une équipe, disputé) ; opacite 0 = caché
  couleurAnneau(hex, opacite = 0.8) {
    const d = this.dessinHorloge;
    if (!d) return;
    const mat = d.anneau.material;
    if (hex && hex !== d.couleur) { mat.color.set(hex); d.couleur = hex; }
    const o = Math.max(0, Math.min(1, Number(opacite) || 0));
    mat.opacity = o;
    d.anneau.visible = o > 0.001;
  }
}

export default { id: 'horloge', nom: 'Place de la Grande Horloge', version: 1, graine: 270101, pret: true, Classe: CarteHorloge };
