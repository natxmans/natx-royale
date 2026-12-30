// Carte « Canyon Coupé » (id canyon) du mode 🆚 Rouges contre Bleus (lot L3, docs/PLAN-MODES-ET-CARTES.md § 2 et § 5).
// Un désert de roche rouge et ocre. Zone jouable : 260 × 260 m (rayon de jeu 130 m), fermée par des falaises et des murs
// invisibles ; au-delà, un haut plateau jusqu'au bord. Au milieu, un canyon nord-sud de 40 m de large (fond à 3 m) avec
// une rivière peu profonde. Base Rouge sur le plateau ouest (14 m), Base Bleue sur le plateau est.
// 3 chemins entre les bases :
//   - CENTRE : le Pont du Milieu, pont de bois de 45 m à 14 m de haut, coffre doré au milieu ;
//   - NORD : le Tunnel : une rampe taillée dans la falaise descend dans le canyon, passe sous une arche de rocher,
//     puis remonte de l'autre côté par la rampe d'en face ;
//   - SUD : le Sentier du Vent : une corniche de 4 à 5 m de large à 22 m de haut, avec un pont de roche au-dessus du
//     canyon (longue ligne de vue pour le fusil de précision).
// Repères : x vers l'est (x < 0 = côté Rouge), z vers le sud (le nord est en -z).
//
// Règles suivies (contrat en tête de js/cartes.js) :
// - tout est fabriqué en CODE, à l'identique chez l'hôte et chez chaque invité : aucun Math.random, aucune date, rien
//   qui dépende de la qualité graphique ou des modèles chargés (hasard seulement par hasard(this.graine + k), O.hache
//   et le this.rng des maisons) ;
// - PARFAITEMENT SYMÉTRIQUE : le relief ne lit que |x| ; boîtes, butin, coffres, apparitions et graphe des bots sont
//   écrits pour la moitié OUEST puis copiés en miroir (x → -x) avec O.miroirX : aucune équipe n'est avantagée ;
// - butin : seulement les 2 râteliers (points « fixe » : fusil à pompe, mitraillette, fusil de précision, retour 40 s),
//   2 coffres par base et 1 coffre doré au milieu du pont (les coffres que les maisons posent toutes seules sont retirés) ;
// - on ne remonte PAS les falaises du canyon en sautant (Monde colle au sol un joueur en l'air, même sur une pente très
//   raide : sans rien, on grimpait presque partout, et un peu plus côté Rouge, car la grille du relief coupe chaque case
//   selon la même diagonale des deux côtés). Des murs invisibles fins, à mi-pente, arrêtent le joueur qui monte, mais
//   pas celui qui descend du plateau en sautant (il passe au-dessus) ni celui qu'un champignon envoie (il passe bien
//   plus haut). Pour monter : les rampes du Tunnel, les champignons, le pont. (Murs calculés pour l'ouest puis copiés
//   en miroir : les mêmes des deux côtés.)
//
// Briques en plus de js/carte_outils.js (gardées ICI, comme le demande le plan) : banniere (mât + drapeau),
// raterlier (support d'armes + 3 points fixes), arche (arche de rocher en blocs), pontDeRoche (pont naturel du Sentier),
// gardeFou (muret qui suit une rampe en pente, en petits blocs), fanionVent (petit drapeau du Sentier du Vent).
import { Monde } from './monde.js';
import * as O from './carte_outils.js';

const FORME = { demi: 150 };   // ignoré avant le lot L6 (monde paramétrable)

// ---------- Repères (en mètres ; moitié OUEST, le côté est est son reflet) ----------
const PLATEAU = 14;            // hauteur des plateaux des bases
const FOND = 3;                // fond du canyon
const LIT = -0.6;              // lit de la rivière (la mer n'apparaît que là)
const HAUT_PLATEAU = 30;       // haut plateau hors de la zone jouable
const CORNICHE = 22;           // hauteur du Sentier du Vent
const BORD = 130;              // demi-côté de la zone jouable (rayon de jeu)
const PIED = 17.5, CRETE = 22.5; // pied et haut des falaises du canyon (|x|) : 40 m de large à mi-hauteur
const RIVIERE = 4, BERGE = 8;  // |x| du lit de la rivière, puis de la berge
// Rampe du Tunnel taillée dans la falaise : |x| de 14 à 23,5 ; palier à 14 m de z = -36 à -27, en bas (3 m) à z = -76
const RAMPE = { a0: 14, a1: 23.5, zHaut: -36, zBord: -27, zBas: -76 };
const ARCHE = { z0: -92, z1: -84, z: -88 };              // l'arche du Tunnel, au-dessus du fond
const MASSIF = { a: 28, z: -88, r: 9, h: 22 };           // massifs de rocher où l'arche prend appui
const SENTIER = { z: 80, demiLarg: 2.6, aPlat: 58, aBas: 84 }; // corniche plate jusqu'à |x| = 58, rampe jusqu'à 84
const BASE = { x: -95, z: 0 };                           // Base Rouge (la Base Bleue est en +95)
const TOUR_H = 5;                                        // hauteur des tours de guet
// Petites buttes de roche sur les plateaux (abris), en |x|
const BUTTES = [
  { a: 60, z: -62, r: 9, h: 6 }, { a: 55, z: 26, r: 6, h: 4 }, { a: 72, z: 108, r: 10, h: 7 },
  { a: 40, z: -110, r: 8, h: 5 }, { a: 112, z: -62, r: 7, h: 5 }, { a: 112, z: 62, r: 7, h: 5 },
];
const CHAMPIGNONS = [[-15, 18], [-15, 48]];              // au pied de la falaise ouest (+ leurs reflets)
// 2 autels d'esprits au fond du canyon (à z = -21 et pas -26 : à -26, le bout du palier du Tunnel, que la grille du
// relief ne coupe pas pareil des deux côtés, faisait une pente à 2 m de l'autel bleu et pas du rouge)
const AUTELS = [{ x: -11.5, z: -21 }, { x: 11.5, z: -21 }];
// Murs invisibles des falaises : posés là où le sol atteint « seuil » (en partant du pied), hauts jusqu'à « haut ».
// Celui qui monte est arrêté vers 9,8 m (saut : 1,7 m → 11,5 m < 12,4 m) ; celui qui descend du plateau s'y appuie
// vers 11,6 m (saut → 13,3 m > 12,4 m) ou saute par-dessus en courant depuis le bord.
const MUR_FALAISE = { seuil: 10.7, haut: 12.4, ep: 0.2, pasZ: 2.5 };
const C = {
  rouge: '#e8413c', bleu: '#3c7be8', toitRouge: '#c0392b', toitBleu: '#2c5fb8',
  bois: '#a8794a', boisFonce: '#5a3a1e', boisTour: '#8a5a33', planche: '#9a6b3f', pilier: '#6e4a2c',
  roche: '#a4573b', rocheClaire: '#b8694a', mat: '#4a3a2a', blanc: '#f3ead8', jaune: '#f2c94c',
};

// ---------- Graphe des bots (moitié OUEST ; [x, z] ou [x, z, y fixe]) ----------
// Le premier point (B0) est le point 0 : tous les autres doivent être joignables depuis lui.
// (Les bots vont au point du graphe le plus proche : aucun point ne doit être plus proche d'un chemin que les deux bouts
//  de ce chemin, aucun point ne doit être juste derrière un mur ou une tour, et il faut un point au bout de chaque pont,
//  sinon un bot coupe au-dessus du vide ou fonce dans un mur. Essayé en marchant pour de vrai (Monde.deplacer) dans
//  outils/test_cartes.html : 84 points, les 3 couloirs dans les 2 sens, chaque point vers chaque autre, et des départs
//  sur toute la zone jouable vers les 2 bases et le pont.)
const NOEUDS = {
  // base : apparitions derrière le fortin (sa porte donne sur le canyon, en B5), on en fait le tour par le nord ou le sud.
  // I1, I2 : dans le fortin ; M0 à M4 : dehors, le long de ses murs (un bot dehors doit toujours être plus près d'un
  // point du dehors que d'un point du dedans, sinon il foncerait dans le mur)
  B0: [-112, 0], B1: [-104, -10], B2: [-104, 10], B3: [-88, -10], B4: [-88, 10], B5: [-86, 0],
  I1: [-98, 0], I2: [-92, 0], M0: [-104, 0], M1: [-98, -10], M2: [-92, -10], M3: [-98, 10], M4: [-92, 10],
  // CENTRE : vers le Pont du Milieu (C2 : au bout du pont)
  C0: [-60, 0], C1: [-27, 0], C2: [-23, 0, PLATEAU],
  // NORD : le Tunnel (palier, rampe dans la falaise, sous l'arche)
  N0: [-62, -24], N1: [-29, -31], N2: [-18.5, -33], N3: [-19, -55], N4: [-18, -74], N5: [-9, -87],
  // SUD : le Sentier du Vent (rampe puis corniche à 22 m, puis le pont de roche)
  S0: [-90, 40], S1: [-89, 66], S2: [-87, 80], S3: [-58, 80], S4: [-40, 80], S5: [-21, 80, CORNICHE],
  // plateau et bord du canyon (là où arrivent les sauts des champignons)
  P1: [-46, 18], P2: [-50, 50], R1: [-28, 18], R2: [-28, 48],
  // fond du canyon (J1, J2 : les champignons ; F5 est au sud du bas de la rampe N4, pour qu'un bot du fond ne coupe pas
  // vers la rampe à travers le garde-fou)
  F5: [-9, -80], F6: [-9, -67], F0: [-9, -55], F1: [-10, -22], F2: [-10, 18], F3: [-10, 48], F4: [-10, 70], J1: [-15, 18], J2: [-15, 48],
};
const MILIEU = { PM: [0, 0, PLATEAU], SM: [0, 80, CORNICHE] }; // milieu du Pont du Milieu, milieu du pont de roche
const LIENS = [
  ['B0', 'B1'], ['B0', 'B2'], ['B0', 'M0'], ['M0', 'B1'], ['M0', 'B2'], ['B3', 'B5'], ['B4', 'B5'],
  ['B1', 'M1'], ['M1', 'M2'], ['M2', 'B3'], ['B2', 'M3'], ['M3', 'M4'], ['M4', 'B4'], ['B5', 'I2'], ['I2', 'I1'],
  ['B5', 'C0'], ['C0', 'C1'], ['C1', 'C2'],
  ['B3', 'N0'], ['N0', 'C0'], ['N0', 'N1'], ['N1', 'N2'], ['N2', 'N3'], ['N3', 'N4'], ['N4', 'F5'], ['N5', 'F5'], ['F5', 'F6'], ['F6', 'F0'],
  ['B4', 'S0'], ['S0', 'S1'], ['S1', 'S2'], ['S2', 'S3'], ['S3', 'S4'], ['S4', 'S5'],
  ['C0', 'P1'], ['C1', 'P1'], ['C1', 'R1'], ['P1', 'R1'], ['R1', 'R2'], ['R2', 'P2'], ['P2', 'S0'], ['P2', 'P1'],
  ['F0', 'F1'], ['F1', 'F2'], ['F2', 'F3'], ['F3', 'F4'], ['F2', 'J1'], ['F3', 'J2'],
];
const LIENS_MILIEU = [['C2', 'PM'], ['S5', 'SM']];
const TRAVERSEES = ['N5', 'F1', 'F3', 'F4'];               // on traverse la rivière à gué entre ces points et leurs reflets
const SAUTS = [['J1', 'R1'], ['J2', 'R2']];                // champignon → bord du plateau
// Sentiers dessinés au sol (texture de chemin) : les 3 couloirs et le bord du canyon
const SENTIERS = [
  ['B3', 'B5'], ['B4', 'B5'], ['B5', 'C0'], ['C0', 'C1'], ['B3', 'N0'], ['N0', 'N1'], ['N1', 'N2'], ['N2', 'N3'], ['N3', 'N4'],
  ['B4', 'S0'], ['S0', 'S1'], ['S1', 'S2'], ['S2', 'S3'], ['S3', 'S4'], ['S4', 'S5'], ['C1', 'P1'], ['P1', 'R1'], ['R1', 'R2'], ['R2', 'P2'],
];
// Les 3 couloirs, de la Base Rouge à la Base Bleue (moitié ouest ; le milieu ; puis le reflet à l'envers)
const COULOIRS = {
  nord: { ouest: ['B0', 'B3', 'N0', 'N1', 'N2', 'N3', 'N4', 'F5', 'N5'], milieu: [] },
  centre: { ouest: ['B0', 'B5', 'C0', 'C1', 'C2'], milieu: ['PM'] },
  sud: { ouest: ['B0', 'B4', 'S0', 'S1', 'S2', 'S3', 'S4', 'S5'], milieu: ['SM'] },
};
// Postes des gardiens de la base (au sol, devant le fortin et à ses coins ; les tours sont pour les joueurs)
const GARDES = [[-80, 0], [-86, -10], [-86, 10], [-76, -14], [-76, 14]];
// Caisses (abris) de la moitié ouest : [x, z, taille, taille de la caisse posée dessus (0 = aucune)]
const CAISSES = [
  [-79, -6.5, 1.3, 0.9], [-79, 6.5, 1.3, 0], [-77.7, -6.5, 0.9, 0], [-79, -22, 1.2, 0], [-79, 22, 1.2, 0.8], [-109, -12, 1.0, 0], [-109, 12, 1.0, 0],
  [-31, -6, 1.2, 0.8], [-33, -11, 1.2, 0], [-52, -19.5, 1.2, 0], [-93.5, 52, 1.2, 0.8], [-36, 26, 1.1, 0],
];
// Bannières : de chaque côté de la porte du fortin, aux têtes de pont, à l'entrée du Tunnel et du Sentier du Vent
const BANNIERES = [[-88.3, -5.8], [-88.3, 4.2], [-25.5, -4.4], [-25.5, 3.4], [-24, -28], [-86, 74.5]];

// Petit calcul : distance d'un point à un segment
function distSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
  const t = L > 0 ? O.borner(((px - ax) * dx + (pz - az) * dz) / L, 0, 1) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

// ---------- Briques de cette carte ----------
// Mât et drapeau (décor seulement : on passe au travers). Le drapeau flotte vers +z (pareil des deux côtés du miroir).
function banniere(m, x, z, y0, couleur, h = 5.5) {
  O.deco(m, x - 0.07, y0, z - 0.07, x + 0.07, y0 + h, z + 0.07, C.mat);
  O.deco(m, x - 0.03, y0 + h - 1.7, z + 0.07, x + 0.03, y0 + h - 0.3, z + 1.6, couleur);
  O.deco(m, x - 0.04, y0 + h - 1.0, z + 0.07, x + 0.04, y0 + h - 0.85, z + 1.6, C.blanc);
}
// Petit fanion blanc et jaune du Sentier du Vent
function fanionVent(m, x, z, y0) {
  O.deco(m, x - 0.05, y0, z - 0.05, x + 0.05, y0 + 2.6, z + 0.05, C.mat);
  O.deco(m, x - 0.02, y0 + 1.9, z + 0.05, x + 0.02, y0 + 2.5, z + 0.95, C.jaune);
  O.deco(m, x - 0.025, y0 + 2.12, z + 0.05, x + 0.025, y0 + 2.28, z + 0.95, C.blanc);
}
// Râtelier d'armes le long de z en (x, z) : cadre de bois, auvent de la couleur de l'équipe, 3 points d'arme FIXES
// (une arme prise revient « retour » secondes plus tard). Renvoie les 3 points.
function raterlier(m, x, z, y0, couleur, armes, retour = 40) {
  for (const dz of [-3.6, 3.6]) O.deco(m, x - 0.08, y0, z + dz - 0.08, x + 0.08, y0 + 2.4, z + dz + 0.08, C.boisFonce);
  O.deco(m, x - 0.06, y0 + 1.35, z - 3.6, x + 0.06, y0 + 1.5, z + 3.6, C.boisFonce);
  O.deco(m, x - 0.06, y0 + 0.45, z - 3.6, x + 0.06, y0 + 0.58, z + 3.6, C.boisFonce);
  O.deco(m, x - 1.1, y0 + 2.4, z - 4.0, x + 1.1, y0 + 2.55, z + 4.0, couleur);
  return armes.map((objet, k) => O.pointButin(m, x + Math.sign(-x || 1) * 0.9, z + (k - 1) * 2.4, { y: y0, fixe: { objet, rarete: 2 }, retour }));
}
// Arche de rocher au-dessus du canyon, entre z0 et z1 : des blocs solides de |x| = 24 à 0, plus bas près des falaises
function arche(m, z0, z1) {
  for (let k = 0; k < 12; k++) {
    const xc = -22 + k * 4, u = Math.abs(xc);
    const bas = 10.6 + 3.2 * (1 - (u / 23) ** 2), haut = 18.2 - 1.6 * (u / 24) ** 2 + (O.hache(u, z0, 5) - 0.5) * 0.6;
    const e = 0.6 * O.hache(u, z0, 6);
    O.solide(m, xc - 2.02, bas, z0 + e, xc + 2.02, haut, z1 - e, C.roche);
    if (u < 16) O.solide(m, xc - 1.9, bas - 0.8, z0 + 1.2 + e, xc + 1.9, bas, z1 - 1.2 - e, C.rocheClaire);
  }
}
// Pont naturel de roche du Sentier du Vent (dessus à y, de -demi à +demi en x, centré sur z)
function pontDeRoche(m, demi, z, y) {
  O.solide(m, -demi, y - 1.8, z - 2.2, demi, y, z + 2.2, C.roche);
  O.solide(m, -16, y - 3.4, z - 1.6, 16, y - 1.8, z + 1.6, C.rocheClaire);
  O.solide(m, -8, y - 4.6, z - 1.0, 8, y - 3.4, z + 1.0, C.roche);
}
// Muret qui suit une rampe en pente le long de z, en blocs de « pasZ » mètres (hauteur yDe(z) du sol de la rampe)
function gardeFou(m, x0, x1, za, zb, yDe, { pasZ = 2.5, h = 0.85, couleur = C.roche } = {}) {
  for (let z = za; z < zb - 1e-6; z += pasZ) {
    const z1 = Math.min(zb, z + pasZ), y0 = Math.min(yDe(z), yDe(z1)), y1 = Math.max(yDe(z), yDe(z1));
    O.solide(m, x0, y0 - 0.6, z, x1, y1 + h, z1, couleur);
  }
}
// Hauteur du sol de la rampe du Tunnel en z
const yRampe = z => (z >= RAMPE.zHaut ? PLATEAU : FOND + ((PLATEAU - FOND) * (z - RAMPE.zBas)) / (RAMPE.zHaut - RAMPE.zBas));

class CarteCanyon extends Monde {
  constructor(g) {
    super(g, FORME);
    const rouges = O.apparitionsLigne(-112, -18, -112, 18, 10, 0, 0);
    const bleus = O.refleterX(rouges);
    O.finirCarte(this, {
      rayonJeu: BORD,
      apparition: 'sol',
      apparitions: { libre: [...rouges, ...bleus], equipes: [rouges, bleus] },
      zoneCarte: { type: 'aucune' },
      objectifs: this.preparerObjectifs(),
      centreEsprits: { x: 0, z: 0 },
      ilesLointaines: false,
      vueAccueil: { r: 180, h: 80 },
    });
  }

  // ---------- Relief ----------
  // Hauteur du sol en (x, z) : ne lit que |x| (symétrie parfaite). Appelée une fois par point de la grille.
  hauteurCanyon(x, z) {
    const a = Math.abs(x), B = this.bruitRelief;
    const n = B(a / 23, z / 23), n2 = B(a / 61 + 17.3, z / 61 + 5.1);
    // plateaux à 14 m ; au-delà de la zone jouable, falaise puis haut plateau à ~30 m
    const loin = Math.max(a, Math.abs(z)), kHaut = O.lisse(BORD + 1.5, BORD + 6, loin);
    let h = PLATEAU + (n - 0.5) * 0.7 + kHaut * (HAUT_PLATEAU - PLATEAU + (n2 - 0.5) * 8 + (n - 0.5) * 2);
    // buttes (abris)
    for (const b of BUTTES) {
      const d = Math.hypot(a - b.a, z - b.z);
      if (d < b.r) h += b.h * O.lisse(b.r, b.r * 0.55, d) * (0.85 + n * 0.3);
    }
    // le canyon : fond à 3 m, rivière au milieu, falaises de |x| = 17,5 à 22,5
    if (a < CRETE) {
      const fond = a < BERGE ? LIT + (FOND - LIT) * O.lisse(RIVIERE, BERGE, a) : FOND + (n - 0.5) * 0.25;
      h = fond + (h - fond) * O.lisse(PIED, CRETE, a);
    }
    // massifs de rocher où l'arche du Tunnel prend appui
    const dm = Math.hypot(a - MASSIF.a, z - MASSIF.z);
    if (dm < MASSIF.r) h = Math.max(h, PLATEAU + (MASSIF.h - PLATEAU + (n - 0.5) * 2) * O.lisse(MASSIF.r, MASSIF.r * 0.62, dm));
    // Tunnel : rampe taillée dans la falaise (palier à 14 m, puis pente douce jusqu'au fond)
    if (a >= RAMPE.a0 && a <= RAMPE.a1 && z >= RAMPE.zBas && z <= RAMPE.zBord) h = yRampe(z);
    // Sentier du Vent : arête à 22 m, puis rampe jusqu'au plateau
    if (Math.abs(z - SENTIER.z) <= SENTIER.demiLarg && a >= CRETE - 0.5 && a <= SENTIER.aBas) {
      h = Math.max(h, a <= SENTIER.aPlat ? CORNICHE : CORNICHE - ((CORNICHE - PLATEAU) * (a - SENTIER.aPlat)) / (SENTIER.aBas - SENTIER.aPlat));
    }
    // bord de la grille : descente vers la mer (pas de terrain coupé net au loin)
    const kMer = O.lisse(this.DEMI - 50, this.DEMI - 6, loin);
    if (kMer > 0) h += (-2.5 - h) * kMer;
    return h;
  }
  genererTerrain() {
    this.symetrieX = true;   // (objets posés à la même hauteur des deux côtés : voir O.sol dans carte_outils.js)
    this.bruitRelief = O.creerBruit(O.hasard(this.graine + 1));
    this.bruitSol = O.creerBruit(O.hasard(this.graine + 5));
    O.terrainDepuis(this, (x, z) => this.hauteurCanyon(x, z), { zoneDesert: O.PARTOUT, zoneNeige: O.NULLE_PART, montagnes: [] });
  }
  creuserRiviere() {}
  creuserLac() {}
  genererSecrets() {}
  biome() { return 'desert'; }

  // ---------- Lieux, bases, ponts, arche ----------
  genererLieux() {
    O.lieu(this, 'Base Rouge', BASE.x, BASE.z, 26);
    O.lieu(this, 'Base Bleue', -BASE.x, BASE.z, 26);
    O.lieu(this, 'Pont du Milieu', 0, 0, 12);
    O.lieu(this, 'Tunnel', 0, ARCHE.z, 14);
    O.lieu(this, 'Sentier du Vent', 0, SENTIER.z, 12);
    O.miroirX((s, i) => {
      const coul = i ? C.bleu : C.rouge;
      // le fortin en bois, toit de la couleur de l'équipe, porte vers le canyon (Monde le construit juste après)
      const f = O.maison(this, s * BASE.x, BASE.z, { style: 'normal', porte: s > 0 ? 3 : 2, w: 12, d: 10, etage: false });
      if (f) Object.assign(f, { mur: C.bois, bord: C.boisFonce, toit: i ? C.toitBleu : C.toitRouge, fenetres: [true, true, true, true], plat: false, barriere: false, P: { ...f.P, fleurs: false } });
      // 2 tours de guet (rampe du côté de la base) avec un drapeau
      for (const tz of [-17, 17]) {
        const t = O.tour(this, s * -84, tz, { h: TOUR_H, cote: 3.6, couleur: C.boisTour, rampe: s > 0 ? '-x' : '+x', larg: 1.8, parapet: 0.9 });
        banniere(this, s * -82.6, tz - 1.4, t.haut, coul, 3.2);
      }
      // caisses (abris)
      for (const [x, z, t, dessus] of CAISSES) {
        const y0 = this.hauteurTerrain(s * x, z) - 0.05;
        O.caisse(this, s * x, z, { s: t });
        if (dessus) O.caisse(this, s * x, z, { s: dessus, y: y0 + t });
      }
      // bannières
      for (const [x, z] of BANNIERES) banniere(this, s * x, z, this.hauteurTerrain(s * x, z), coul);
      // grandes tentures sur la façade du fortin (côté porte)
      for (const z of [-3.4, 2.2]) O.deco(this, s * -88.92, PLATEAU + 1.0, z, s * -88.84, PLATEAU + 4.0, z + 1.2, coul);
      // Tunnel : garde-fou le long du bord intérieur de la rampe, et au bout du palier
      // (il commence là où la rampe est à 1,5 m au-dessus du fond : en bas, on sort de la rampe par le côté)
      gardeFou(this, s * -15.45, s * -14.95, RAMPE.zBas + 6, RAMPE.zBord - 0.5, yRampe);
      O.solide(this, s * -22.4, PLATEAU - 0.6, RAMPE.zBord - 0.9, s * -14.95, PLATEAU + 0.85, RAMPE.zBord - 0.4, C.roche);
      // fanions du Sentier du Vent
      for (const [x, z] of [[-34, 78.1], [-48, 81.9], [-70, 78.3]]) fanionVent(this, s * x, z, this.hauteurTerrain(s * x, z));
    });
    // le Pont du Milieu (bois, 45 m, à la hauteur des plateaux) : 3 piliers dans le canyon
    O.pont(this, -23.5, 0, 23.5, 0, PLATEAU, { larg: 5, couleur: C.planche, garde: 1, piliers: 11.25, couleurPilier: C.pilier });
    // l'arche du Tunnel et le pont de roche du Sentier du Vent
    arche(this, ARCHE.z0, ARCHE.z1);
    pontDeRoche(this, 23.5, SENTIER.z, CORNICHE);
    // bords : murs invisibles tout autour de la zone jouable (les falaises du haut plateau sont juste derrière)
    const E = BORD + 0.5, F = BORD + 1.5;
    O.invisible(this, -F, -5, -F, F, 90, -E);
    O.invisible(this, -F, -5, E, F, 90, F);
    O.invisible(this, -F, -5, -E, -E, 90, E);
    O.invisible(this, E, -5, -E, F, 90, E);
    this.murerFalaises();
  }

  // Murs invisibles des falaises du canyon (voir l'en-tête) : le long des falaises ouest, sauf là où la rampe du Tunnel
  // est taillée (là, un mur au bord extérieur de la rampe, entre la rampe et le plateau), puis copiés en miroir.
  murerFalaises() {
    const M = MUR_FALAISE;
    // sol « symétrisé » : le plus haut des deux côtés (la grille n'est pas tout à fait symétrique entre ses points)
    const hS = (a, z) => Math.max(this.hauteurTerrain(-a, z), this.hauteurTerrain(a, z));
    const murs = [];   // [a0, a1, z0, z1, y0, y1] en |x| (côté ouest : x de -a1 à -a0)
    // 1) falaises du canyon : par tronçons de 2,5 m, mur à l'endroit où le sol atteint le seuil
    const ligne = (z0, z1) => {
      let w = CRETE + 1;
      for (const z of [z0, (z0 + z1) / 2, z1]) {
        for (let a = PIED; a <= CRETE + 1; a += 0.05) if (hS(a, z) >= M.seuil) { w = Math.min(w, a); break; }
      }
      return Math.round(w * 20) / 20;
    };
    const troncons = (zA, zB) => {
      const liste = [];
      for (let z0 = zA; z0 < zB - 1e-6; z0 += M.pasZ) {
        const z1 = Math.min(zB, z0 + M.pasZ), w = ligne(z0, z1), avant = liste[liste.length - 1];
        // (tronçons voisins presque alignés : un seul mur, posé au plus près du pied)
        if (avant && Math.abs(avant.w0 - w) < 0.15) { avant.z1 = z1; avant.w = Math.min(avant.w, w); continue; }
        liste.push({ w, w0: w, z0, z1 });
      }
      liste.forEach((t, i) => {
        murs.push([t.w, t.w + M.ep, t.z0, t.z1, FOND - 1, M.haut]);
        // entre deux murs décalés, un petit mur en travers : pas de fente où se glisser
        const u = liste[i + 1];
        if (u) murs.push([Math.min(t.w, u.w), Math.max(t.w, u.w) + M.ep, t.z1 - 0.1, t.z1 + 0.1, FOND - 1, M.haut]);
      });
    };
    troncons(-BORD - 1.5, RAMPE.zBas);
    // en bas de la rampe, un mur en travers, du mur de la falaise jusqu'au bord extérieur de la rampe (sinon on
    // remontait le coin entre la rampe et la falaise)
    murs.push([murs[murs.length - 1][0], RAMPE.a1 + M.ep, RAMPE.zBas - 0.1, RAMPE.zBas + 0.1, FOND - 1, M.haut]);
    // bout du palier (z de -27,5 à -25) : la grille y passe en pente du palier (14 m) au fond (3 m), sans garde-fou ;
    // un mur au bas de cette pente, le long du fond (il commence devant la fin du garde-fou de la rampe), puis un mur en
    // travers jusqu'au mur de la falaise. (Celui qui saute du palier dans ce coin en ressort par le plateau.)
    const zSud = RAMPE.zBord + 2;
    murs.push([12.3, 12.5, RAMPE.zBord - 3, zSud, FOND - 1, M.haut]);
    const i0 = murs.length;
    troncons(zSud, BORD + 1.5);
    murs.push([12.3, murs[i0][0] + M.ep, zSud - 0.1, zSud + 0.1, FOND - 1, M.haut]);
    // 2) Tunnel : bord extérieur de la rampe (la falaise entre la rampe et le plateau), jusqu'au palier
    for (let z0 = RAMPE.zBas; z0 < RAMPE.zHaut - 1e-6; z0 += M.pasZ) {
      const z1 = Math.min(RAMPE.zHaut, z0 + M.pasZ), y = Math.max(yRampe(z0), yRampe(z1));
      murs.push([RAMPE.a1, RAMPE.a1 + M.ep, z0, z1, FOND - 1, Math.min(PLATEAU + 0.3, y + 0.24 * (PLATEAU - y) + 2.6)]);
    }
    O.miroirX(s => {
      for (const [a0, a1, z0, z1, y0, y1] of murs) {
        const x0 = s > 0 ? a0 : -a1, x1 = s > 0 ? a1 : -a0;
        O.invisible(this, x0, y0, z0, x1, y1, z1, 'falaise');
      }
    });
    this.mursFalaises = murs.length * 2;
  }

  // Sentiers (texture de chemin au sol) : segments [ax, az, bx, bz] des 3 couloirs, des deux côtés
  genererRoutes() {
    this.routes = [];
    O.miroirX(s => { for (const [a, b] of SENTIERS) this.routes.push([s * NOEUDS[a][0], NOEUDS[a][1], s * NOEUDS[b][0], NOEUDS[b][1]]); });
  }
  // (seulement dans la zone jouable : dehors, il n'y a pas de sentier, inutile de chercher)
  distanceRoute(x, z) {
    if (Math.abs(x) > BORD + 5 || Math.abs(z) > BORD + 5) return Infinity;
    return super.distanceRoute(x, z);
  }

  // Un point du plateau (côté ouest) loin des chemins des bots, des bases et des passages, pour y poser du décor
  placeLibre(x, z, marge, deja) {
    const a = Math.abs(x), h = this.hauteurTerrain(x, z);
    if (h < 12.8 || h > 15.5) return false;
    if (Math.hypot(a + BASE.x, z - BASE.z) < 30 || Math.hypot(a - MASSIF.a, z - MASSIF.z) < 13) return false;
    if (Math.abs(z - SENTIER.z) < 8 && a < SENTIER.aBas + 6) return false;
    for (const [p, q] of LIENS) if (distSeg(-a, z, NOEUDS[p][0], NOEUDS[p][1], NOEUDS[q][0], NOEUDS[q][1]) < marge) return false;
    return deja.every(([u, v]) => Math.hypot(u + a, v - z) > 7);
  }

  // ---------- Coffres, rochers, cactus ----------
  genererArbresRochers() {
    this.coffres = []; // (on retire ceux que les fortins ont posés tout seuls)
    O.miroirX(s => {
      O.coffre(this, s * -99.9, -3.2, { y: this.maisons[s > 0 ? 0 : 1].h0, rot: s * Math.PI / 2 });
      O.coffre(this, s * -90.5, 23.5, { rot: 0 });
    });
    O.coffre(this, 0, 0, { y: PLATEAU, dore: true, rot: 0 });
    // rochers au fond du canyon, au pied des falaises (posés sur des points de la grille du relief : là, le sol est à la
    // même hauteur des deux côtés ; entre deux points, la grille ne coupe pas les cases pareil à l'ouest et à l'est)
    for (const [x, z, t] of [[-15, -12.5, 1.5], [-15, 32.5, 1.3], [-15, 65, 1.7], [-15, 100, 1.9], [-12.5, -112.5, 1.6], [-12.5, 117.5, 1.2]]) {
      const rot = O.hache(-x, z, 9) * 6.28;
      O.miroirX(s => O.rocher(this, s * x, z, t, s > 0 ? rot : 6.28 - rot));
    }
    // cactus et rochers sur les plateaux (tirés une fois pour l'ouest, puis copiés en miroir)
    const r = O.hasard(this.graine + 31), poses = [...CAISSES, ...BANNIERES].map(([x, z]) => [x, z]);
    for (let essai = 0, cactus = 0, rochers = 0; essai < 600 && (cactus < 16 || rochers < 9); essai++) {
      let x = -(26 + r() * 102), z = (r() * 2 - 1) * 124;
      const t = r(), rot = r() * 6.28;
      const rocherIci = rochers < 9 && (cactus >= 16 || t < 0.4);
      if (rocherIci) { x = Math.round(x / 2.5) * 2.5; z = Math.round(z / 2.5) * 2.5; }   // (sur la grille : voir plus haut)
      if (!this.placeLibre(x, z, rocherIci ? 5.5 : 4.5, poses)) continue;
      poses.push([x, z]);
      if (rocherIci) { rochers++; O.miroirX(s => O.rocher(this, s * x, z, 1.1 + t * 1.2, s > 0 ? rot : 6.28 - rot)); }
      else { cactus++; const teinte = O.hache(-x, z, 7); O.miroirX(s => O.arbre(this, s * x, z, 'cactus', 0.8 + t * 0.5, teinte)); }
    }
  }

  // ---------- Butin : les 2 râteliers (et rien d'autre) ----------
  genererPointsButin() {
    this.raterliers = [];
    O.miroirX((s, i) => this.raterliers.push(raterlier(this, s * -106.6, 0, this.hauteurTerrain(s * -106.6, 0), i ? C.bleu : C.rouge, ['pompe', 'smg', 'sniper'], 40)));
  }

  // ---------- Champignons et graphe des bots ----------
  genererBonus() {
    this.trampolines = []; this.sources = [];
    O.miroirX(s => { for (const [x, z] of CHAMPIGNONS) O.champignon(this, s * x, z); });
    // graphe : les points de l'ouest (n° 0 = B0), ceux de l'est (reflets), puis les 2 points du milieu
    const id = (this.idNav = {}), y = (x, z, p) => Math.round((p[2] ?? this.hauteurTerrain(x, z)) * 100) / 100;
    O.miroirX((s, i) => { for (const [k, p] of Object.entries(NOEUDS)) id[k + i] = O.noeud(this, s * p[0], p[1], y(s * p[0], p[1], p)); });
    for (const [k, p] of Object.entries(MILIEU)) id[k] = O.noeud(this, p[0], p[1], p[2]);
    O.miroirX((s, i) => {
      for (const [a, b] of LIENS) O.lien(this, id[a + i], id[b + i]);
      for (const [a, b] of LIENS_MILIEU) O.lien(this, id[a + i], id[b]);
      for (const [a, b] of SAUTS) O.saut(this, id[a + i], id[b + i]);
    });
    for (const k of TRAVERSEES) O.lien(this, id[k + 0], id[k + 1]);
  }

  // ---------- Points du mode (lus par js/mode_rouges_bleus.js) ----------
  preparerObjectifs() {
    const N = this.nav.noeuds, P = k => { const p = N[this.idNav[k]]; return { x: p[0], z: p[1], y: p[2] }; };
    const couloirs = {};
    for (const [nom, c] of Object.entries(COULOIRS)) {
      couloirs[nom] = [...c.ouest.map(k => P(k + 0)), ...c.milieu.map(P), ...c.ouest.slice().reverse().map(k => P(k + 1))];
    }
    const bases = [0, 1].map(i => ({ equipe: i + 1, x: (i ? -1 : 1) * BASE.x, z: BASE.z, y: this.maisons[i].h0, r: 26, coeur: P('B0' + i) }));
    return {
      bases,                                                     // [Rouges, Bleus] (équipe 1 = ouest, équipe 2 = est)
      couloirs,                                                  // nord, centre, sud : points de la Base Rouge à la Base Bleue
      gardes: [0, 1].map(i => GARDES.map(([x, z]) => { const gx = (i ? -1 : 1) * x; return { x: gx, z, y: Math.round(this.hauteurTerrain(gx, z) * 100) / 100 }; })),
      raterliers: this.raterliers.map(l => l.map(p => ({ x: p.x, y: p.y, z: p.z, objet: p.fixe.objet }))),
      autels: AUTELS.map(p => ({ x: p.x, z: p.z, y: Math.round(this.hauteurTerrain(p.x, p.z) * 100) / 100 })),
      coffreDore: { x: 0, y: PLATEAU, z: 0 },
    };
  }

  // ---------- Couleurs et textures du sol (dessin seulement) ----------
  couleurSol(x, z, h, n, c) {
    const a = Math.abs(x), T = this.tmpCouleur || (this.tmpCouleur = c.clone());
    if (h < 0.3) c.setHex(n > 0.5 ? 0x8d7c5c : 0x84735a);                       // lit de la rivière
    else if (a < 20 && h < 6) {                                                 // fond du canyon : sable
      c.setHex(n > 0.5 ? 0xe0b886 : 0xd6ab78);
      if (h < 2.7) c.lerp(T.setHex(0xa8906a), O.lisse(2.7, 1.2, h));            // berges mouillées
    } else if (h > 24) c.setHex(n > 0.5 ? 0xb0603f : 0xa35638);                 // haut plateau : roche rouge
    else {                                                                      // plateaux : ocre
      c.setHex(n > 0.5 ? 0xcf9459 : 0xc4824d);
      if (h > 17) c.lerp(T.setHex(0xb8694a), O.lisse(17, 21, h));               // buttes, corniche
    }
    if (a < BORD + 5 && Math.abs(z) < BORD + 5) {
      const dr = this.distanceRoute(x, z);
      if (dr < 3.2) c.lerp(T.setHex(n > 0.5 ? 0xd8b07c : 0xcfa36e), O.borner((3.2 - dr) / 1.4, 0, 1) * 0.85);
      const db = Math.hypot(a + BASE.x, z - BASE.z);                            // bases : sol teinté de leur couleur
      if (db < 26) c.lerp(T.setHex(x < 0 ? 0xc0675a : 0x6f86c4), 0.28 * O.lisse(26, 16, db));
    }
    return c;
  }
  poidsSol(x, z, h, w) {
    const a = Math.abs(x);
    if (h < 0.3 || (a < 20 && h < 6)) O.poidsUnique(w, O.SABLE);
    else if (h > 24) O.poidsUnique(w, O.ROCHE);
    else { O.poidsUnique(w, O.ROCHE); O.melangerPoids(w, O.SABLE, 0.3 + 0.35 * this.bruitSol(a / 9, z / 9)); }
    if (a < BORD + 5 && Math.abs(z) < BORD + 5) {
      const dr = this.distanceRoute(x, z);
      if (dr < 3.2) O.melangerPoids(w, O.CHEMIN, O.borner((3.2 - dr) / 1.4, 0, 1));
    }
    return w;
  }
}

// pret:true : les tests de outils/test_cartes.html sont passés (empreinte, pièges, contenu, temps, décor bas, symétrie,
// murs des falaises). Son mode (Rouges contre Bleus) est pret: true depuis le lot L1 (staff seulement).
export default { id: 'canyon', nom: 'Canyon Coupé', version: 1, graine: 260130, pret: true, Classe: CarteCanyon };
