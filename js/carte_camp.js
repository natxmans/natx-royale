// Camp d'Entraînement : la carte de l'Entraînement (plan docs/PLAN-MODES-ET-CARTES.md § 2 « Entraînement » et § 5 « L8 »).
//
// Un terrain plat de 180 × 180 m (sol à 4 m, juste sur la grille des constructions), fermé par une palissade :
// - l'entrée au sud, où l'on apparaît ;
// - l'armurerie juste devant : toutes les armes et tous les soins sur des râteliers (points de butin fixes qui reviennent) ;
// - le stand de tir à l'ouest : 3 rangées de 5 mannequins à 20, 50 et 100 m de la ligne de tir (objectifs.mannequins) ;
// - l'atelier de construction au nord-est : une dalle quadrillée (cases de 4 m), 3 modèles déjà construits et leur
//   gabarit peint en jaune à côté, à refaire ;
// - le parcours de champignons à l'est : 2 plates-formes, le dernier champignon envoie assez haut pour le deltaplane ;
// - la tour du planeur (30 m) au sud-est : des escaliers, et un champignon en haut pour ouvrir le deltaplane ;
// - le jardin des esprits au nord : 4 socles d'autels (objectifs.autels). Contrat (cartes.js) : quand objectifs.autels
//   existe, le lot L1 pose UN autel exactement sur chaque point, pas plus, et ne tire rien autour de centreEsprits
//   (tirés autour, ils tombaient en moyenne à 26 m des socles, jusqu'à 59 m). centreEsprits ne sert plus qu'en secours.
// - 20 points d'apparition devant l'entrée (l'Entraînement va jusqu'à 17 joueurs + bots).
// pret: true depuis le lot L1 (26 déc. 2026) : vraie partie d'Entraînement jouée, staff seulement (8 mannequins posés sur
// objectifs.mannequins, les 3 défis réussis, aucune erreur). Qualité basse : plus légère que l'île (règle d'avant le lot
// L6) ; le budget d'après L6 (moins de 120 objets) demande encore de fusionner (128 objets).
// Carte d'outils, sans hasard : seuls les arbres du décor (derrière la palissade) sont tirés avec la graine.
import { Monde } from './monde.js';
import * as O from './carte_outils.js';

const FORME = { demi: 130 };            // ignoré avant le lot L6 (monde paramétrable)

const SOL = 4, BORD = 90;               // sol du camp ; palissade à ±90 m
const BOIS = '#9a6b3f', BOIS_SOMBRE = '#6b4423', BOIS_CLAIR = '#c8955a', CONSTR = '#c8955a', METAL = '#5b6470';
const JAUNE = '#f2c230', BLANC = '#f4f4ef', ROUGE = '#d63031', VERT = '#27ae60', ORANGE = '#e67e22', BLEU = '#2e86de';
const PIERRE = '#cfc6b8', TUILES = '#8b3a2e', LUMIERE = '#ffe2a0';

// Stand de tir : ligne de tir (comptoir) à z = 50, rangées à 20, 50 et 100 m, 5 couloirs de 6 m
const LIGNE_TIR = 50;
const RANGEES = [{ z: 30, d: 20, couleur: VERT }, { z: 0, d: 50, couleur: JAUNE }, { z: -50, d: 100, couleur: ROUGE }];
const COULOIRS = [-83, -77, -71, -65, -59];
// Armurerie : armes (rareté rare) sur la table de devant, soins et matériaux sur celle de derrière
const ARMES = ['pistolet', 'smg', 'fusil', 'pompe', 'sniper', 'roquettes', 'grenade'];
const SOINS = [['soin', 1], ['pansements', 0], ['bouclier', 1], ['minigourde', 0], ['munitions', 0], ['materiaux', 0]];
const RETOUR = 20;                      // secondes avant qu'un râtelier remette son objet
// Jardin des esprits
const JARDIN = { x: -4, z: -59 }, CENTRE_ESPRITS = { x: -4, z: -40 };
const AUTELS = [[-12, -52], [4, -52], [-12, -66], [4, -66]];
// Parcours de champignons et tour du planeur
const P1 = { x: 68, z: 17, y: 12 }, P2 = { x: 68, z: 7, y: 20 };
const TOUR = { xo: 61.5, xa: 64, xb: 71.5, xe: 74, z0: 58.5, z1: 64.5, zA: 60, zB: 63, montee: 3.75, volees: 8 };
const HAUT_TOUR = SOL + TOUR.montee * TOUR.volees;   // 34 m (30 m au-dessus du sol)

// Butte de terre derrière la rangée des 100 m (elle « arrête » les balles du stand)
// (seulement dans le camp : elle s'arrête à la palissade ouest)
const butte = (x, z) => 5 * (O.lisse(-52, -58, x) - O.lisse(-89, -95, x)) * (O.lisse(-55, -61, z) - O.lisse(-70, -76, z));
// Sol dessiné : béton (atelier), pavés (entrée, armurerie, jardin), terre (stand, allées), herbe
function solDu(x, z) {
  if (x >= 47 && x <= 89 && z >= -89 && z <= -39) return 'beton';
  if ((Math.abs(x) <= 27 && z >= 51 && z <= 89) || Math.hypot(x - JARDIN.x, z - JARDIN.z) <= 15) return 'pave';
  if (x >= -89 && x <= -53 && z >= -56 && z <= 60) return 'terre';
  if ((Math.abs(x) <= 2.2 && z >= -44 && z <= 51) || (Math.abs(z - 40) <= 2.2 && x >= -53 && x <= 60)) return 'chemin';
  return 'herbe';
}

// ---------- Palissade, entrée ----------
function palissade(m) {
  // on ne sort pas du camp : 4 murs invisibles (on ne les voit pas, la palissade dessinée les montre)
  O.invisible(m, -BORD - 1, -5, -BORD - 1, -BORD, 80, BORD + 1);
  O.invisible(m, BORD, -5, -BORD - 1, BORD + 1, 80, BORD + 1);
  O.invisible(m, -BORD, -5, -BORD - 1, BORD, 80, -BORD);
  O.invisible(m, -BORD, -5, BORD, BORD, 80, BORD + 1);
  const e = BORD - 0.4, poteaux = Math.round((2 * e) / 6);
  for (const s of [-1, 1]) {
    for (const y of [SOL + 0.6, SOL + 1.3]) {
      O.deco(m, s * e - 0.06, y, -e, s * e + 0.06, y + 0.14, e, BOIS);           // côtés est et ouest
      O.deco(m, -e, y, -e - 0.06, e, y + 0.14, -e + 0.06, BOIS);                  // nord
      O.deco(m, s * e, y, e - 0.06, s * 7.5, y + 0.14, e + 0.06, BOIS);           // sud, de part et d'autre de l'entrée
    }
    for (let i = 0; i <= poteaux; i++) {
      const t = -e + (2 * e * i) / poteaux;
      O.deco(m, s * e - 0.15, SOL - 0.2, t - 0.15, s * e + 0.15, SOL + 1.8, t + 0.15, BOIS_SOMBRE);
      if (s < 0) O.deco(m, t - 0.15, SOL - 0.2, -e - 0.15, t + 0.15, SOL + 1.8, -e + 0.15, BOIS_SOMBRE);
      else if (Math.abs(t) > 7) O.deco(m, t - 0.15, SOL - 0.2, e - 0.15, t + 0.15, SOL + 1.8, e + 0.15, BOIS_SOMBRE);
    }
  }
}
function entree(m) {
  // portail (2 piliers, poutre, panneau) au sud, au-dessus de l'endroit où l'on apparaît
  for (const s of [-1, 1]) {
    O.colonne(m, s * 7.5, SOL - 0.3, 88.5, 0.6, 8.6, PIERRE, { seg: 12 });
    O.lumiere(m, s * 7.5 - 0.25, SOL + 8.3, 88.25, s * 7.5 + 0.25, SOL + 8.8, 88.75, LUMIERE);
  }
  O.deco(m, -8.3, SOL + 6.9, 88, 8.3, SOL + 7.7, 89, BOIS_SOMBRE);
  O.deco(m, -5.5, SOL + 5.2, 88.35, 5.5, SOL + 6.8, 88.6, BLEU);
  O.deco(m, -5.2, SOL + 5.9, 88.3, 5.2, SOL + 6.1, 88.36, JAUNE);
  O.banc(m, -21, 86, { axe: 'x', long: 3 });
  O.banc(m, 21, 86, { axe: 'x', long: 3 });
}

// ---------- Armurerie ----------
function armurerie(m) {
  // abri ouvert : toit sur 6 poteaux, mur du fond avec les râteliers, table des armes, table des soins
  for (const x of [-20, 0, 20]) for (const z of [54, 66]) O.colonne(m, x, SOL - 0.3, z, 0.25, 4.9, BOIS_SOMBRE, { seg: 8 });
  O.deco(m, -21, SOL + 4.6, 53, 21, SOL + 4.95, 67, TUILES);
  O.deco(m, -21.3, SOL + 4.4, 52.7, 21.3, SOL + 4.6, 67.3, BOIS_SOMBRE);
  O.solide(m, -18, SOL - 0.2, 56.4, 18, SOL + 3.2, 56.8, BOIS);
  O.solide(m, -18, SOL - 0.2, 57.6, 18, SOL + 0.9, 59, BOIS_CLAIR);
  O.solide(m, -15, SOL - 0.2, 62.6, 15, SOL + 0.9, 64, BOIS_CLAIR);
  // crochets et étiquettes de couleur au-dessus de chaque arme ; lanternes sous le toit
  for (let i = 0; i < ARMES.length; i++) {
    const x = -15 + i * 5;
    O.deco(m, x - 1.1, SOL + 1.7, 56.8, x + 1.1, SOL + 1.82, 57.05, METAL);
    O.deco(m, x - 0.5, SOL + 2.4, 56.8, x + 0.5, SOL + 2.8, 56.86, BLEU);
  }
  for (const x of [-10, 10]) O.lumiere(m, x - 0.25, SOL + 3.9, 59.75, x + 0.25, SOL + 4.4, 60.25, LUMIERE);
}

// ---------- Stand de tir ----------
function standDeTir(m) {
  const x0 = -86, x1 = -56;
  // abri des tireurs : toit sur poteaux, comptoir (on tire par-dessus)
  for (const x of [-88, -71, -54]) for (const z of [48, 58]) O.colonne(m, x, SOL - 0.3, z, 0.22, 4.7, BOIS_SOMBRE, { seg: 8 });
  O.deco(m, -89, SOL + 4.4, 47, -53, SOL + 4.7, 59, '#3d6f8f');
  O.solide(m, x0, SOL - 0.2, LIGNE_TIR - 0.4, x1, SOL + 1.1, LIGNE_TIR + 0.2, BOIS);
  O.deco(m, x0 - 0.1, SOL + 1.1, LIGNE_TIR - 0.5, x1 + 0.1, SOL + 1.2, LIGNE_TIR + 0.3, BOIS_CLAIR);
  // couloirs : lignes blanches au sol, de la ligne de tir jusqu'à la butte
  for (let i = 0; i <= COULOIRS.length; i++) { const x = x0 + i * 6; O.deco(m, x - 0.1, SOL - 0.05, -54, x + 0.1, SOL + 0.03, LIGNE_TIR - 0.5, BLANC); }
  // chaque rangée : une ligne de couleur en travers, un plot sous chaque mannequin, un panneau (1, 2 ou 3 bandes)
  RANGEES.forEach((r, i) => {
    O.deco(m, x0, SOL - 0.05, r.z - 0.15, x1, SOL + 0.035, r.z + 0.15, r.couleur);
    for (const x of COULOIRS) m.C.cylindre(x, SOL - 0.05, r.z, 0.8, 0.85, 0.12, r.couleur, 14);
    O.deco(m, -88.1, SOL - 0.2, r.z - 0.1, -87.9, SOL + 2.4, r.z + 0.1, BOIS_SOMBRE);
    O.deco(m, -89.2, SOL + 1.6, r.z - 0.05, -86.8, SOL + 3, r.z + 0.05, r.couleur);
    for (let b = 0; b <= i; b++) O.deco(m, -88.9 + b * 0.8, SOL + 1.9, r.z + 0.05, -88.5 + b * 0.8, SOL + 2.7, r.z + 0.08, BLANC);
  });
  // palissade de planches en haut de la butte, bottes de paille devant
  O.deco(m, -89, SOL + 4.5, -66.2, -55, SOL + 7.5, -65.8, BOIS_SOMBRE);
  for (const x of [-84, -73, -62]) m.C.cylindre(x, SOL + 0.55, -54.5, 0.55, 0.55, 1.6, '#d9b85c', 10, 0, 0, Math.PI / 2);
}

// ---------- Atelier de construction ----------
// La dalle est alignée sur les cases de construction (4 m) et le sol est à 4 m : un mur posé part bien du sol.
// À gauche, 3 modèles déjà construits (mêmes tailles que les vraies pièces) ; à droite, leur gabarit jaune à refaire.
function atelier(m) {
  const x0 = 48, x1 = 88, z0 = -88, z1 = -40, gris = '#7c828a';
  for (let x = x0; x <= x1; x += 4) O.deco(m, x - 0.05, SOL - 0.05, z0, x + 0.05, SOL + 0.02, z1, gris);
  for (let z = z0; z <= z1; z += 4) O.deco(m, x0, SOL - 0.05, z - 0.05, x1, SOL + 0.02, z + 0.05, gris);
  const peint = (ax, az, bx, bz) => O.deco(m, Math.min(ax, bx) - 0.15, SOL - 0.04, Math.min(az, bz) - 0.15, Math.max(ax, bx) + 0.15, SOL + 0.035, Math.max(az, bz) + 0.15, JAUNE);
  const cadre = (cx0, cz0) => { peint(cx0, cz0, cx0 + 4, cz0); peint(cx0, cz0 + 4, cx0 + 4, cz0 + 4); peint(cx0, cz0, cx0, cz0 + 4); peint(cx0 + 4, cz0, cx0 + 4, cz0 + 4); };
  const panneau = (x, z, couleur) => { O.deco(m, x - 0.1, SOL - 0.2, z - 0.1, x + 0.1, SOL + 2.2, z + 0.1, BOIS_SOMBRE); O.deco(m, x - 1, SOL + 1.4, z - 0.05, x + 1, SOL + 2.4, z + 0.05, couleur); };
  // 1) un mur de 3 pièces (le long de x, sur la ligne z = -44)
  for (let i = 0; i < 3; i++) O.solide(m, 52 + 4 * i + 0.02, SOL, -44.15, 56 + 4 * i - 0.02, SOL + 4, -43.85, CONSTR);
  peint(72, -44, 84, -44);
  panneau(68, -42.5, BLEU);
  // 2) une boîte : 4 murs autour d'une case et un plancher dessus
  O.solide(m, 55.85, SOL, -60, 56.15, SOL + 4, -56, CONSTR);
  O.solide(m, 59.85, SOL, -60, 60.15, SOL + 4, -56, CONSTR);
  O.solide(m, 56.15, SOL, -60.15, 59.85, SOL + 4, -59.85, CONSTR);
  O.solide(m, 56.15, SOL, -56.15, 59.85, SOL + 4, -55.85, CONSTR);
  O.solide(m, 56, SOL + 3.85, -60, 60, SOL + 4.15, -56, CONSTR);
  cadre(76, -60);
  panneau(68, -54.5, ORANGE);
  // 3) un escalier : rampe, plancher, rampe (on monte de 8 m)
  O.rampe(m, 52, -74, SOL, 56, -74, SOL + 4, 4, CONSTR);
  O.solide(m, 56, SOL + 3.85, -76, 60, SOL + 4.15, -72, CONSTR);
  O.rampe(m, 60, -74, SOL + 4, 64, -74, SOL + 8, 4, CONSTR);
  for (const cx of [72, 76, 80]) cadre(cx, -76);
  for (const cx of [72, 80]) peint(cx + 0.8, -74, cx + 3.2, -74);   // un trait au milieu des cases de rampe (sens de la montée)
  panneau(68, -68.5, VERT);
}

// ---------- Parcours de champignons ----------
function parcours(m) {
  for (const p of [P1, P2]) {
    O.plateforme(m, p.x, p.z, 6, 6, p.y, BOIS, { epaisseur: 0.4 });
    O.deco(m, p.x - 3.05, p.y - 0.05, p.z - 3.05, p.x + 3.05, p.y + 0.05, p.z + 3.05, BOIS_CLAIR);
    for (const [dx, dz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) O.colonne(m, p.x + dx, SOL - 0.3, p.z + dz, 0.22, p.y - 0.4 - (SOL - 0.3), BOIS_SOMBRE, { seg: 8 });
  }
  // panneau de départ et flèches peintes vers le premier champignon
  O.deco(m, 59.9, SOL - 0.2, 29.9, 60.1, SOL + 2.4, 30.1, BOIS_SOMBRE);
  O.deco(m, 58.8, SOL + 1.6, 29.95, 61.2, SOL + 2.6, 30.05, ORANGE);
  for (const x of [62, 64.5]) O.deco(m, x, SOL - 0.04, 28.8, x + 1.6, SOL + 0.035, 29.2, ORANGE);
}

// ---------- Tour du planeur (30 m) ----------
// 8 volées de 3,75 m qui vont et viennent sur deux couloirs (A au nord, B au sud) séparés par une cloison ;
// paliers à chaque bout ; en haut (34 m), un champignon pour s'élancer vers l'ouest et ouvrir le deltaplane.
function tourPlaneur(m) {
  const T = TOUR, H = HAUT_TOUR;
  for (const x of [T.xo + 0.1, T.xe - 0.1]) for (const z of [T.z0 + 0.1, T.z1 - 0.1]) O.colonne(m, x, SOL - 0.3, z, 0.3, H + 1.2 - (SOL - 0.3), BOIS_SOMBRE, { seg: 8 });
  O.solide(m, T.xa, SOL - 0.2, 61.3, T.xb, H - 0.4, 61.7, BOIS);
  for (let i = 0; i < T.volees; i++) {
    const y0 = SOL + i * T.montee, y1 = y0 + T.montee;
    if (i % 2 === 0) O.rampe(m, T.xa, T.zA, y0, T.xb, T.zA, y1, 2.6, BOIS_CLAIR);
    else O.rampe(m, T.xb, T.zB, y0, T.xa, T.zB, y1, 2.6, BOIS_CLAIR);
    if (i < T.volees - 1) {
      if (i % 2 === 0) O.solide(m, T.xb, y1 - 0.4, T.z0, T.xe, y1, T.z1, BOIS);
      else O.solide(m, T.xo, y1 - 0.4, T.z0, T.xa, y1, T.z1, BOIS);
    }
  }
  // plate-forme du haut : tout sauf le trou de la dernière volée (couloir B)
  O.solide(m, T.xo, H - 0.4, T.z0, T.xa, H, T.z1, BOIS);
  O.solide(m, T.xa, H - 0.4, T.z0, T.xb, H, 61.7, BOIS);
  O.solide(m, T.xb, H - 0.4, T.z0, T.xe, H, T.z1, BOIS);
  // garde-corps (le côté ouest reste ouvert : on s'élance de là)
  O.solide(m, T.xo, H, T.z0, T.xe, H + 1, T.z0 + 0.2, BOIS_SOMBRE);
  O.solide(m, T.xe - 0.2, H, T.z0, T.xe, H + 1, T.z1, BOIS_SOMBRE);
  O.solide(m, T.xb, H, T.z1 - 0.2, T.xe, H + 1, T.z1, BOIS_SOMBRE);
  O.solide(m, T.xa, H, 61.5, T.xb, H + 1, 61.7, BOIS_SOMBRE);
  O.solide(m, T.xb, H, 61.7, T.xb + 0.2, H + 1, T.z1 - 0.2, BOIS_SOMBRE);
  // croix de bois sur les faces nord et sud (dessin), manche à air en haut
  for (const z of [T.z0 - 0.05, T.z1 + 0.05]) for (let y = SOL + 2; y < H - 2; y += 7.5) {
    m.C.tournee(14, 0.25, 0.12, (T.xo + T.xe) / 2, y + 3.4, z, 0, 0, 0.5, BOIS_SOMBRE);
    m.C.tournee(14, 0.25, 0.12, (T.xo + T.xe) / 2, y + 3.4, z, 0, 0, -0.5, BOIS_SOMBRE);
  }
  m.C.cylindre(T.xe - 0.1, H + 1.2, T.z0 + 0.1, 0.06, 0.06, 3, METAL, 6);
  m.C.cylindre(T.xe - 0.1, H + 3.6, T.z0 + 0.9, 0.3, 0.18, 1.6, ORANGE, 8, Math.PI / 2, 0, 0);
  // cibles d'atterrissage peintes sur la pelouse
  for (const [cx, cz] of [[40, 62], [22, 18]]) {
    [[7, BLANC], [5.2, ROUGE], [3.4, BLANC], [1.6, ROUGE]].forEach(([r, c], i) => m.C.cylindre(cx, SOL - 0.05, cz, r, r, 0.08 + i * 0.012, c, 24));
  }
}

// ---------- Jardin des esprits ----------
function jardin(m) {
  // pierre des esprits au milieu (avec un cristal qui brille), un plot sous chaque autel, 4 lanternes
  O.colonne(m, JARDIN.x, SOL - 0.3, JARDIN.z, 0.8, 2.6, '#9aa3ad', { seg: 8 });
  O.lumiere(m, JARDIN.x - 0.3, SOL + 2.3, JARDIN.z - 0.3, JARDIN.x + 0.3, SOL + 3.2, JARDIN.z + 0.3, '#9fe8ff');
  for (const [x, z] of AUTELS) m.C.cylindre(x, SOL - 0.05, z, 2.2, 2.3, 0.1, '#b8c4d6', 18);
  for (const [x, z] of [[-17, -46], [9, -46], [-17, -72], [9, -72]]) O.lampadaire(m, x, z, { couleur: '#bfe9ff' });
  // massifs de fleurs (dessin)
  for (const [x, z, c] of [[-4, -45.5, '#e84393'], [-4, -72.5, '#fdcb6e'], [-17.5, -59, '#a29bfe'], [9.5, -59, '#ff7675']]) m.C.cylindre(x, SOL - 0.05, z, 1.6, 1.6, 0.35, c, 10);
}

// ---------- Allées ----------
function allees(m) {
  for (const z of [46, 22, -2, -22]) for (const s of [-1, 1]) O.lampadaire(m, s * 4.5, z);
  for (const x of [-40, -20, 20, 40]) O.lampadaire(m, x, 44);
}

// ---------- Graphe des bots ----------
function graphe(m) {
  const n = (x, z, y = null) => O.noeud(m, x, z, y);
  // entrée, armurerie, pelouse
  const S = n(0, 78), A = n(0, 70), W = n(-28, 70), E = n(28, 70), W2 = n(-28, 40), E2 = n(28, 40), L = n(0, 30);
  O.chaine(m, W, S, E); O.lien(m, S, A); O.chaine(m, W, W2, L, E2, E);
  // stand de tir (derrière le comptoir) et le long des couloirs
  const B1 = n(-50, 62), B2 = n(-71, 54), R0 = n(-52, 46), R1 = n(-52, 0);
  O.chaine(m, W, B1, B2); O.chaine(m, B1, R0, R1); O.lien(m, W2, R0);
  // jardin des esprits, atelier
  const G = n(-4, -46), K1 = n(44, -48), K2 = n(66, -53);
  O.lien(m, L, G); O.chaine(m, G, K1, K2);
  // parcours de champignons : on saute du champignon au sol sur la 1re plate-forme, puis sur la 2e
  const CF = n(60, 30), C1 = n(68, 27), P1n = n(68, 18, P1.y), C2 = n(68, 15.4, P1.y), P2n = n(68, 7, P2.y);
  O.chaine(m, E2, CF, C1); O.saut(m, C1, P1n); O.lien(m, P1n, C2); O.saut(m, C2, P2n);
  // et pour redescendre : on saute du bord ouest des plates-formes sur la pelouse (un seul sens), puis on revient
  const D = n(60, 12);
  O.lien(m, D, CF); O.saut(m, P1n, D); O.saut(m, P2n, D);
  // tour du planeur : pied, puis les deux bouts de chaque palier, jusqu'au champignon du haut
  const T = TOUR, xO = (T.xo + T.xa) / 2, xE = (T.xb + T.xe) / 2;
  const T0 = n(56, 61), pied = n(xO, T.zA, SOL);
  O.chaine(m, E, T0, pied);
  let avant = pied;
  for (let i = 0; i < T.volees; i++) {
    const y1 = SOL + (i + 1) * T.montee, est = i % 2 === 0;
    const arrivee = n(est ? xE : xO, est ? T.zA : T.zB, y1);
    O.lien(m, avant, arrivee);
    if (i < T.volees - 1) { const depart = n(est ? xE : xO, est ? T.zB : T.zA, y1); O.lien(m, arrivee, depart); avant = depart; }
    else avant = arrivee;
  }
  O.lien(m, avant, n(xO, 61.5, HAUT_TOUR));
}

class CarteCamp extends Monde {
  constructor(graine) {
    super(graine, FORME);
    // 20 places : 3 rangées de 6 devant l'entrée, + 2 sur les côtés (jusqu'à 17 joueurs en Entraînement)
    const libre = [];
    for (const z of [70, 76, 82]) for (const x of [-15, -9, -3, 3, 9, 15]) libre.push({ x, z, ry: O.regarder(x, z, x, 0) });
    for (const x of [-21, 21]) libre.push({ x, z: 76, ry: O.regarder(x, 76, x, 0) });
    O.finirCarte(this, {
      rayonJeu: BORD, apparition: 'sol', apparitions: { libre }, zoneCarte: { type: 'aucune' },
      centreEsprits: { ...CENTRE_ESPRITS }, mer: false, ilesLointaines: false, vueAccueil: { r: 150, h: 80 }, ambiance: {},
    });
  }
  genererTerrain() {
    const bosses = O.creerBruit(O.hasard(this.graine + 1));
    O.terrainDepuis(this, (x, z) => {
      const d = Math.max(Math.abs(x), Math.abs(z));
      let h = SOL + butte(x, z);
      if (d > 92) h += O.lisse(92, 106, d) * 2 + O.lisse(106, 200, d) * (5 + bosses(x / 45, z / 45) * 12);
      return h;
    });
  }
  creuserRiviere() {} creuserLac() {} genererRoutes() {} genererSecrets() {}
  genererLieux() {
    const m = this;
    O.lieu(m, "Camp d'Entraînement", 0, 0, 130);   // couvre tout le camp (pas de buissons dedans)
    for (const [nom, x, z, r] of [['Armurerie', 0, 60, 12], ['Stand de tir', -71, 2, 12], ['Atelier', 68, -64, 14],
      ['Champignons', 68, 14, 9], ['Tour du planeur', 68, 61.5, 7], ['Jardin des esprits', JARDIN.x, JARDIN.z, 12]]) O.lieu(m, nom, x, z, r);
    this.objectifs = {
      mannequins: RANGEES.flatMap(r => COULOIRS.map(x => ({ x, z: r.z, ry: O.regarder(x, r.z, x, LIGNE_TIR + 5), distance: r.d }))),
      autels: AUTELS.map(([x, z]) => ({ x, z })),
      standTir: { x: -71, z: LIGNE_TIR + 3, ligne: LIGNE_TIR, rangees: RANGEES.map(r => r.z) },
      armurerie: { x: 0, z: 60 },
      atelier: { x0: 48, z0: -88, x1: 88, z1: -40 },
      parcours: { depart: { x: 68, z: 27 }, arrivee: { ...P2 } },
      tourPlaneur: { x: (TOUR.xo + TOUR.xa) / 2, z: 61.5, y: HAUT_TOUR },
    };
    palissade(m); entree(m); armurerie(m); standDeTir(m); atelier(m); parcours(m); tourPlaneur(m); jardin(m); allees(m);
    graphe(m);
  }
  genererArbresRochers() {
    // 2 coffres à côté de l'armurerie (pour s'entraîner à les ouvrir)
    O.coffre(this, -24, 60, { rot: Math.PI / 2 });
    O.coffre(this, 24, 60, { rot: -Math.PI / 2 });
    // arbres et rochers sur les collines, derrière la palissade (décor)
    const r = this.rng;
    for (let n = 0, essai = 0; n < 90 && essai < 600; essai++) {
      const x = Math.round((r() * 2 - 1) * 200 * 1000) / 1000, z = Math.round((r() * 2 - 1) * 200 * 1000) / 1000;
      const s = 0.9 + r() * 0.6, sapin = r() < 0.5;
      if (Math.max(Math.abs(x), Math.abs(z)) < 97 || this.arbres.some(t => Math.hypot(t.x - x, t.z - z) < 7)) continue;
      O.arbre(this, x, z, sapin ? 'sapin' : 'feuillu', s);
      n++;
    }
    for (let i = 0, essai = 0; i < 14 && essai < 200; essai++) {
      const x = Math.round((r() * 2 - 1) * 180), z = Math.round((r() * 2 - 1) * 180), s = 1.2 + r() * 1.4;
      if (Math.max(Math.abs(x), Math.abs(z)) < 97) continue;
      O.rocher(this, x, z, s);
      i++;
    }
  }
  genererPointsButin() {
    // armurerie : chaque arme sur la table de devant, chaque soin (et munitions, matériaux) sur celle de derrière
    ARMES.forEach((objet, i) => O.pointButin(this, -15 + i * 5, 58.3, { y: SOL + 0.9, fixe: { objet, rarete: 2 }, retour: RETOUR }));
    SOINS.forEach(([objet, rarete], i) => O.pointButin(this, -12.5 + i * 5, 63.3, { y: SOL + 0.9, fixe: { objet, rarete }, retour: RETOUR }));
    // munitions sur le comptoir du stand de tir
    for (const x of [-80, -62]) O.pointButin(this, x, LIGNE_TIR - 0.1, { y: SOL + 1.1, fixe: { objet: 'munitions', rarete: 0 }, retour: RETOUR });
  }
  genererBonus() {
    this.trampolines = []; this.sources = [];
    O.champignon(this, 68, 27, { y: SOL });                               // parcours : au sol
    O.champignon(this, 68, 15.4, { y: P1.y });                           // sur la 1re plate-forme
    O.champignon(this, 68, 5.6, { y: P2.y });                            // sur la 2e : assez haut pour le deltaplane
    O.champignon(this, (TOUR.xo + TOUR.xa) / 2, 61.5, { y: HAUT_TOUR }); // en haut de la tour du planeur
  }
  biome() { return 'prairie'; }
  couleurSol(x, z, h, n, c) {
    switch (solDu(x, z)) {
      case 'beton': return c.set(n > 0.5 ? '#a9adb3' : '#9fa3a9');
      case 'pave': return c.set((Math.floor(x / 1.4) + Math.floor(z / 1.4)) % 2 ? '#b9b0a2' : '#a9a093');
      case 'terre': return c.set(n > 0.5 ? '#9c7a52' : '#8f6f48');
      case 'chemin': return c.set(n > 0.5 ? '#c9a36b' : '#bf9860');
      default: return c.setHSL(0.25 + n * 0.07, 0.52, 0.36 + n * 0.1);
    }
  }
  poidsSol(x, z, h, w) {
    const s = solDu(x, z);
    return O.poidsUnique(w, s === 'beton' || s === 'pave' ? O.UNI : s === 'terre' || s === 'chemin' ? O.CHEMIN : O.HERBE);
  }
}

// pret: true : testée dans une vraie partie avec le lot L1 (voir l'en-tête)
export default { id: 'camp', nom: 'Camp d\'Entraînement', version: 1, graine: 180180, pret: true, Classe: CarteCamp };
