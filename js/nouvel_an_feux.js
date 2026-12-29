// Nouvel An 2027 · La Nuit des Étincelles : le MOTEUR DE FEUX D'ARTIFICE (lot 3, docs/PLAN-EVENT-NOUVEL-AN.md parties 2.3 et 5).
// Ce module n'importe que three : nouvel_an_accueil.js (le chef d'orchestre) le crée et lui donne l'heure du SERVEUR.
//
// Comment ça marche :
// - UNE seule géométrie THREE.Points (un seul dessin), avec un tampon TOURNANT de taille fixe (le maximum de la qualité) :
//   une nouvelle fusée écrase les plus vieilles particules. Le JavaScript écrit les particules d'une fusée UNE seule fois,
//   à son départ (montée, éclat, crépitements : chacune avec son heure de naissance) ; ensuite c'est la carte graphique
//   qui calcule la position à partir de l'heure : position = origine + vitesse × (1 − e^(−k·âge)) / k − ½ g âge² (en y).
//   Chaque image, le JavaScript ne change que 3 nombres (l'heure, la taille des points, l'éclat) : aucune création d'objet.
// - Les programmes (grand feu de minuit, petits bouquets du soir) sont calculés avec un hachage entier (jamais Math.random) :
//   deux joueurs qui regardent au même moment (même heure du serveur) voient les mêmes fusées.
// - Rien n'est dessiné quand aucune particule ne vit, ni quand l'onglet est caché (et aucun son) ; au retour, le Spectacle
//   reprend au bon endroit, sans rafale de sons ni pluie de fusées.
// - Pas de flash plein écran ; la lumière qui éclaire la scène ne fait jamais plus de 3 éclairs par seconde.
// - Purement visuel : aucune collision, aucun effet sur la partie, rien qui donne un avantage.
// - Les particules sont tournées vers la caméra : « 2027 », les anneaux et les étoiles se lisent depuis chaque joueur.
import * as THREE from 'three';

export const DUREE_SPECTACLE = 100;
export const GRAINE_MINUIT = 2027;
export const COULEURS_FEUX = Object.freeze({ or: '#ffd23f', blanc: '#fff6d8', argent: '#dfe6ff', rose: '#ff4f9a',
  cyan: '#3fe0ff', violet: '#9b5cff', vert: '#5dff8a', orange: '#ff9a1f', corail: '#ff5a5a' });

// Budgets par qualité (partie 5.5). eclat = particules par éclat (de … à …) ; chiffre = points par chiffre « 2027 » ;
// pasTraine = une étincelle de traîne toutes les … secondes pendant la montée ; unSur = fusées gardées (1 sur …, sauf
// les importantes) ; taillePx = taille max d'un point ; lueur = cœurs plus brillants pour la lueur (bloom) du jeu ;
// lumiere = la fusée éclaire un peu la scène (lumière ponctuelle) ; grossir = points un peu plus gros quand il y en a moins
// (sinon « 2027 » et les éclats paraissent maigres sur un petit écran).
export const QUALITES_FEUX = Object.freeze({
  basse: Object.freeze({ max: 1500, eclat: Object.freeze([40, 70]), chiffre: 56, fantomes: 0, crepitements: false, unSur: 2,
    taillePx: 24, sonsParSeconde: 4, lueur: false, pasTraine: 0.075, lumiere: false, grossir: 1.35 }),
  moyenne: Object.freeze({ max: 5000, eclat: Object.freeze([90, 150]), chiffre: 96, fantomes: 0, crepitements: true, unSur: 1,
    taillePx: 40, sonsParSeconde: 6, lueur: false, pasTraine: 0.05, lumiere: true, grossir: 1.1 }),
  haute: Object.freeze({ max: 12000, eclat: Object.freeze([140, 240]), chiffre: 140, fantomes: 2, crepitements: true, unSur: 1,
    taillePx: 56, sonsParSeconde: 8, lueur: true, pasTraine: 0.035, lumiere: true, grossir: 1 }),
});
const ORDRE_QUALITES = ['basse', 'moyenne', 'haute'];
// En partie, le feu est un cran plus bas que la qualité du joueur (partie 5.4)
export const qualiteUnCranPlusBas = nom => ({ haute: 'moyenne', moyenne: 'basse', basse: 'basse' })[nom] || 'basse';

// Les sons du feu (partie 5.6) et leurs remplaçants DÉJÀ dans le jeu, tant que sons.js ne connaît pas les nouveaux noms
// (branchement 11.6). v = volume relatif, déjà corrigé du réglage « v » du son de remplacement dans sons.js.
export const REPLIS_SONS_FEUX = Object.freeze({
  feu_depart: Object.freeze({ nom: 'roquette', v: 0.375 }), //    0,3 / 0,8 (roquette : v 0,8)
  feu_boum: Object.freeze({ nom: 'explosion', v: 0.45 }), //       0,45 / 1
  feu_boum_loin: Object.freeze({ nom: 'explosion', v: 0.18 }), // 0,18 / 1
  feu_crepitement: Object.freeze({ nom: 'esprit_rare', v: 0.7 }), // fichier « scintille » : 0,35 / 0,5
});

// ---------- Hachage entier (le même résultat sur tous les navigateurs) ----------
function hacher(a, b = 0, c = 0) {
  let h = Math.imul((a | 0) ^ 0x2545f491, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15) ^ (b | 0), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13) ^ Math.imul(c | 0, 0x27d4eb2f), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
// Petit générateur (mulberry32) : des nombres de 0 à 1, toujours les mêmes pour une même graine
function alea(graine) {
  let s = graine >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r3 = x => Math.round(x * 1000) / 1000; // (le programme est arrondi au millième : même texte partout)
const borner = (x, a, b) => (x < a ? a : x > b ? b : x);
const choisir = (R, liste) => liste[Math.floor(R() * liste.length) % liste.length];
function choisirPoids(R, poids) { // poids = [[valeur, poids], …]
  let total = 0;
  for (const p of poids) total += p[1];
  let x = R() * total;
  for (const p of poids) { x -= p[1]; if (x < 0) return p[0]; }
  return poids[poids.length - 1][0];
}

// ---------- Les programmes ----------
const C = COULEURS_FEUX;
const TOUTES = [C.or, C.blanc, C.argent, C.rose, C.cyan, C.violet, C.vert, C.orange, C.corail];
// 12 positions en cercle (cos et sin de 0°, 30°, 60°… écrits en entier : aucun calcul de sinus dans le programme)
const CERCLE = [[1, 0], [0.866, 0.5], [0.5, 0.866], [0, 1], [-0.5, 0.866], [-0.866, 0.5],
  [-1, 0], [-0.866, -0.5], [-0.5, -0.866], [0, -1], [0.5, -0.866], [0.866, -0.5]];
function deuxCouleurs(R, liste, chance = 0.45) {
  const a = choisir(R, liste);
  if (R() >= chance) return [a];
  let b = choisir(R, liste);
  if (b === a) b = liste[(liste.indexOf(a) + 1) % liste.length];
  return [a, b];
}
// Une fusée du programme. dt = départ (secondes après le début) ; u = droite (−1 à 1), v = haut (0 à 1), w = profondeur
// (−1 à 1) dans le cadre ; taille ≈ 1 ; montee = durée de la montée (s) ; importance 1 = toujours gardée (même en basse) ;
// crepite = crépitements après l'éclat ; chiffre = '2', '0' ou '7' ; traine = longueur de la traîne (1 normale) ;
// tenue = combien de secondes un chiffre reste en place ; depart = sifflement au départ.
function fusee(dt, type, couleurs, u, v, w, taille, montee, o = {}) {
  return { dt: r3(dt), type, couleurs, u: r3(u), v: r3(v), w: r3(w), taille: r3(taille), montee: r3(montee),
    importance: o.importance ? 1 : 0, crepite: !!o.crepite || type === 'crepitant', chiffre: o.chiffre || null,
    traine: r3(o.traine || 1), tenue: o.tenue !== undefined ? r3(o.tenue) : null, depart: false };
}
function numeroter(liste, sansSifflement) {
  liste.sort((a, b) => a.dt - b.dt); // (tri stable : même ordre partout)
  liste.forEach((f, i) => {
    f.n = i;
    f.depart = i % 4 === 0 && !(sansSifflement && sansSifflement(f)); // un sifflement pour 1 fusée sur 4
  });
  return liste;
}

// Le programme du grand feu de minuit (partie 5.3) : [{ n, dt, type, couleurs, u, v, w, taille, montee, importance,
// crepite, chiffre, traine, tenue, depart, graine }] trié par dt (secondes après minuit). Toujours le même (graine 2027).
export function programmeMinuit() {
  const R = alea(hacher(GRAINE_MINUIT, 1, 1));
  const L = [];
  const OUVERTURE = [C.or, C.blanc, C.argent];
  // T0 : couronne d'ouverture, 12 comètes en cercle qui éclatent ENSEMBLE à T0 + 1,6 s en pivoines or et blanc
  CERCLE.forEach(([x, z], i) => L.push(fusee(0, 'pivoine', i % 2 ? [C.blanc, C.or] : [C.or, C.blanc], x * 0.55, 0.55, z, 1, 1.6,
    { importance: 1, traine: 2.2 })));
  // T0 + 2 → 20 : ouverture, une fusée toutes les 0,5 s, à gauche puis à droite (pivoines, anneaux ; or, blanc, argent)
  for (let i = 0; i < 36; i++) {
    const cote = i % 2 ? 1 : -1;
    L.push(fusee(2 + i * 0.5, R() < 0.6 ? 'pivoine' : 'anneau', deuxCouleurs(R, OUVERTURE, 0.35), cote * (0.3 + R() * 0.55),
      0.35 + R() * 0.55, R() * 2 - 1, 0.85 + R() * 0.3, 1.4 + R() * 0.5));
  }
  // T0 + 20 → 45 : les couleurs, 3 fusées par seconde, tous les types
  const TYPES_COULEURS = [['pivoine', 3], ['chrysantheme', 2], ['anneau', 2], ['etoile', 1.5], ['palmier', 1.5], ['saule', 1],
    ['crepitant', 1.5], ['comete', 1]];
  for (let i = 0; i < 75; i++) {
    const type = choisirPoids(R, TYPES_COULEURS);
    const couleurs = type === 'saule' || type === 'palmier' ? [R() < 0.7 ? C.or : C.orange] : deuxCouleurs(R, TOUTES);
    L.push(fusee(20 + i / 3 + R() * 0.1, type, couleurs, R() * 1.8 - 0.9, 0.25 + R() * 0.7, R() * 2 - 1,
      0.8 + R() * 0.4, 1.3 + R() * 0.6, { crepite: type !== 'crepitant' && R() < 0.15, traine: type === 'comete' ? 2.4 : 1 }));
  }
  // T0 + 47 / 48,5 / 50 / 51,5 : « 2 », « 0 », « 2 », « 7 » écrits dans le ciel, de gauche à droite, avec 2 crépitants
  // autour de chacun. Les 4 chiffres restent en place ensemble jusqu'à T0 + 55 (le dernier : 2,6 s) puis tombent doucement.
  ['2', '0', '2', '7'].forEach((ch, i) => {
    const dt = 47 + i * 1.5, u = -0.36 + i * 0.24, montee = 0.9;
    L.push(fusee(dt, 'chiffre', [C.or, C.blanc], u, 0.78, 0, 1, montee, { importance: 1, chiffre: ch, tenue: 55 - (dt + montee) }));
    L.push(fusee(dt + 0.35, 'crepitant', [C.blanc, C.or], u - 0.09, 0.55 + R() * 0.08, R() - 0.5, 0.6, 1.1));
    L.push(fusee(dt + 0.7, 'crepitant', [C.blanc, C.argent], u + 0.09, 0.9 + R() * 0.08, R() - 0.5, 0.6, 1.1));
  });
  // T0 + 53 → 60 : 6 saules dorés sous les chiffres
  for (let i = 0; i < 6; i++) L.push(fusee(53 + i * 1.2, 'saule', [C.or], -0.4 + i * 0.16, 0.28 + R() * 0.12, R() - 0.5, 1.05 + R() * 0.1, 1.5));
  // T0 + 60 → 80 : la cascade, 2,5 fusées par seconde (saules, palmiers, chrysanthèmes or / argent / violet)
  for (let i = 0; i < 50; i++) {
    const type = choisirPoids(R, [['saule', 4], ['palmier', 3], ['chrysantheme', 3]]);
    L.push(fusee(60 + i * 0.4 + R() * 0.1, type, type === 'chrysantheme' ? deuxCouleurs(R, [C.or, C.argent, C.violet], 0.5) : [R() < 0.5 ? C.or : C.argent],
      R() * 1.8 - 0.9, 0.3 + R() * 0.65, R() * 2 - 1, 0.9 + R() * 0.3, 1.4 + R() * 0.5));
  }
  // T0 + 80 → 92 : le bouquet final, 8 fusées par seconde, tous les types, dont 20 crépitants (une fusée sur 5)
  const TYPES_FINAL = [['pivoine', 3], ['chrysantheme', 2], ['anneau', 1.5], ['etoile', 1], ['palmier', 1.5], ['saule', 1.5], ['comete', 1]];
  for (let i = 0; i < 96; i++) {
    const type = i % 5 === 0 ? 'crepitant' : choisirPoids(R, TYPES_FINAL);
    L.push(fusee(80 + i / 8 + R() * 0.04, type, type === 'saule' || type === 'palmier' ? [C.or] : deuxCouleurs(R, TOUTES),
      R() * 1.9 - 0.95, 0.2 + R() * 0.8, R() * 2 - 1, type === 'crepitant' ? 0.75 : 0.85 + R() * 0.35, 1.1 + R() * 0.5,
      { traine: type === 'comete' ? 2.4 : 1 }));
  }
  // T0 + 92 : grande couronne, 3 énormes pivoines dorées (2 × plus de particules) + 6 crépitants
  [-0.45, 0, 0.45].forEach(u => L.push(fusee(92, 'pivoine', [C.or, C.blanc], u, 0.7, 0, 2, 1.5, { importance: 1 })));
  for (let i = 0; i < 6; i++) L.push(fusee(92.3 + i * 0.25, 'crepitant', [C.blanc, C.or], -0.6 + i * 0.24, 0.45 + R() * 0.4, R() - 0.5, 0.8, 1.3));
  // pas de sifflement pendant le bouquet final (on n'entendrait que ça)
  return numeroter(L, f => f.dt >= 80 && f.dt < 93).map(f => ((f.graine = GRAINE_MINUIT), f));
}

// Un petit bouquet du soir (graine et nombre de fusées donnés par petitsFeuxEntre de nouvel_an.js) → les fusées, au même
// format. La première est « importante » (gardée même en basse). Durée : 0 à environ 6 s.
export function programmeBouquet(graine, fusees) {
  const R = alea(hacher(graine | 0, 31, 7));
  const n = borner(Math.round(Number(fusees) || 3), 1, 8);
  const L = [];
  let dt = 0;
  for (let i = 0; i < n; i++) {
    if (i) dt += 0.6 + R() * 1.1;
    const type = choisirPoids(R, [['pivoine', 3], ['anneau', 1.5], ['chrysantheme', 2], ['palmier', 1.5], ['saule', 1.5], ['etoile', 1], ['crepitant', 1.2], ['comete', 0.8]]);
    L.push(fusee(dt, type, type === 'saule' || type === 'palmier' ? [R() < 0.6 ? C.or : C.argent] : deuxCouleurs(R, TOUTES), (R() * 2 - 1) * 0.7,
      0.3 + R() * 0.6, R() * 2 - 1, 0.8 + R() * 0.35, 1.3 + R() * 0.5, { importance: i === 0, traine: type === 'comete' ? 2.4 : 1 }));
  }
  return numeroter(L, null).map(f => ((f.depart = f.n % 2 === 0), (f.graine = graine | 0), f));
}

// ---------- Le cadre : où se passe le feu ----------
// { origine (au sol, sous le feu), droite, haut, profondeur (vecteurs unité), ecart (m, pour u), altitude: { bas, haut } (y du
//   monde, pour v), echelle (taille des éclats et des chiffres), sol (y de départ des fusées), mode }.
// 'accueil' : derrière le centre de l'île vu depuis la caméra (90 m plus loin), 55-140 m, écart ±160 m réduit si l'écran est étroit ;
// 'partie' : au-dessus du centre de l'île, 150-240 m ; 'cote' : au-dessus de la côte (cercle de 420 m, angle tiré par la graine),
//   90-160 m (petits feux en partie).
// droite et profondeur suivent la caméra (horizontalement) : « 2027 » se lit de gauche à droite pour chaque joueur.
// dans = un cadre déjà créé à réutiliser (aucune création d'objet).
const _dir = new THREE.Vector3();
export function creerCadre(mode, camera, { centre = { x: 0, z: 0 }, sol = 0, graine = 0, dans = null } = {}) {
  const c = dans || { origine: new THREE.Vector3(), droite: new THREE.Vector3(), haut: new THREE.Vector3(0, 1, 0), profondeur: new THREE.Vector3(),
    ecart: 160, altitude: { bas: 55, haut: 140 }, echelle: 1, sol: 0, mode: '' };
  const cx = Number(centre && centre.x) || 0, cz = Number(centre && centre.z) || 0;
  let fx = 0, fz = -1;
  if (camera) {
    if (mode === 'accueil') { fx = cx - camera.position.x; fz = cz - camera.position.z; } // (de la caméra vers le centre de l'île)
    if (mode !== 'accueil' || Math.hypot(fx, fz) < 1) { camera.getWorldDirection(_dir); fx = _dir.x; fz = _dir.z; }
  }
  let l = Math.hypot(fx, fz);
  if (l < 1e-4) { fx = 0; fz = -1; l = 1; }
  fx /= l; fz /= l;
  c.profondeur.set(fx, 0, fz);
  c.droite.set(-fz, 0, fx); // (avant × haut)
  c.haut.set(0, 1, 0);
  c.sol = Number(sol) || 0;
  c.mode = mode;
  if (mode === 'accueil') {
    c.origine.set(cx + fx * 90, c.sol, cz + fz * 90);
    const d = camera ? Math.hypot(c.origine.x - camera.position.x, c.origine.z - camera.position.z) : 420;
    const tanV = camera && camera.fov ? Math.tan(camera.fov * Math.PI / 360) : 0.577, aspect = camera && camera.aspect ? camera.aspect : 16 / 9;
    c.ecart = borner(d * tanV * aspect * 0.78 - 40, 30, 160);
    c.altitude.bas = 55; c.altitude.haut = 140;
    c.echelle = borner(c.ecart / 160, 0.45, 1);
  } else if (mode === 'cote') {
    const a = ((graine >>> 0) % 3600) / 3600 * Math.PI * 2;
    c.origine.set(cx + Math.cos(a) * 420, c.sol, cz + Math.sin(a) * 420);
    c.ecart = 80; c.altitude.bas = 90; c.altitude.haut = 160; c.echelle = 0.6;
  } else { // 'partie'
    c.origine.set(cx, c.sol, cz);
    c.ecart = 150; c.altitude.bas = 150; c.altitude.haut = 240; c.echelle = 1;
  }
  return c;
}

// ---------- Les chiffres « 2 », « 0 », « 7 » (tracés maison arrondis, dans un carré 0..1, y vers le haut) ----------
function traceChiffre(ch) {
  const p = [];
  const arc = (cx, cy, rx, ry, a0, a1, n) => {
    for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; p.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
  };
  const courbe = (x0, y0, xc, yc, x1, y1, n) => { // (courbe de Bézier : un coude tout doux)
    for (let i = 1; i <= n; i++) { const t = i / n, s = 1 - t; p.push([s * s * x0 + 2 * s * t * xc + t * t * x1, s * s * y0 + 2 * s * t * yc + t * t * y1]); }
  };
  if (ch === '0') arc(0.5, 0.5, 0.4, 0.5, 90, 450, 48);
  else if (ch === '2') {
    arc(0.5, 0.71, 0.38, 0.29, 165, -38, 26);
    const [x0, y0] = p[p.length - 1];
    courbe(x0, y0, 0.42, 0.26, 0.1, 0.02, 12);
    courbe(0.1, 0.02, 0.12, 0, 0.3, 0, 3);
    p.push([0.92, 0]);
  } else if (ch === '7') {
    p.push([0.08, 0.98]); p.push([0.5, 1.0]); p.push([0.9, 1.0]);
    courbe(0.9, 1.0, 0.6, 0.55, 0.42, 0, 14);
  } else arc(0.5, 0.5, 0.45, 0.45, 0, 360, 32); // (autre chiffre : un rond)
  return p;
}
const TRACES = new Map();
function traceDe(ch) { if (!TRACES.has(ch)) TRACES.set(ch, traceChiffre(ch)); return TRACES.get(ch); }

// ---------- Le moteur ----------
// Genres de particules (partie 5.1) : 0 montée, 1 éclat, 2 saule (freinage fort), 3 crépitement (petit éclair bref),
// 4 chiffre (reste en place puis tombe doucement). K = freinage, G = pesanteur (m/s²) ; les mêmes dans le shader.
const K = [1.5, 1.7, 3.0, 4.0, 7.0];
const G = [9.0, 6.0, 4.2, 1.5, 3.0];
const CHUTE_CHIFFRE = 2.2; // (un chiffre tombe pendant ses 2,2 dernières secondes)
const PAR = 13; // nombres par particule : origine 3, vitesse 3, naissance, vie, couleur 3, taille, genre (+ graine)

const glslF = x => x.toFixed(4);
const VERTEX = `
  attribute vec3 aOrigine; attribute vec3 aVitesse; attribute float aNaissance; attribute float aVie;
  attribute vec3 aCouleur; attribute float aTaille; attribute float aGenre;
  uniform float uTemps, uEchelle, uTailleMax, uGrossir;
  varying vec3 vCouleur; varying float vAlpha;
  void main() {
    float age = uTemps - aNaissance;
    if (age < 0.0 || age >= aVie) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCouleur = vec3(0.0); vAlpha = 0.0; return; }
    float genre = floor(aGenre + 0.001), graine = aGenre - genre, x = age / aVie;
    float k = ${glslF(K[1])}, g = ${glslF(G[1])}, tenue = 0.0;
    if (genre < 0.5) { k = ${glslF(K[0])}; g = ${glslF(G[0])}; }
    else if (genre > 1.5 && genre < 2.5) { k = ${glslF(K[2])}; g = ${glslF(G[2])}; }
    else if (genre > 2.5 && genre < 3.5) { k = ${glslF(K[3])}; g = ${glslF(G[3])}; }
    else if (genre > 3.5) { k = ${glslF(K[4])}; g = ${glslF(G[4])}; tenue = max(0.0, aVie - ${glslF(CHUTE_CHIFFRE)}); }
    float ag = max(0.0, age - tenue);
    vec3 p = aOrigine + aVitesse * ((1.0 - exp(-k * age)) / k);
    p.y -= 0.5 * g * ag * ag;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // jamais coupé par le « loin » de la caméra : le feu se voit de toute l'île (le reste garde sa vraie profondeur)
    if (gl_Position.w > 0.0) gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
    // arrivée : un éclat monte en 0,16 s (au tout début, toutes ses particules sont au même endroit : sans ça, elles
    // s'additionnent en une grosse tache trop brillante) ; montée et chiffres en 0,06 s ; crépitement d'un coup
    float entree = genre > 2.5 && genre < 3.5 ? 1.0 : genre > 0.5 && genre < 2.5 ? smoothstep(0.0, 0.16, age) : clamp(age / 0.06, 0.0, 1.0);
    float sortie = genre > 3.5 ? 1.0 - smoothstep(tenue, aVie, age) : genre > 2.5 && genre < 3.5 ? 1.0 - x : 1.0 - smoothstep(0.5, 1.0, x);
    // éclat : les particules naissent blanches et un peu plus grosses (0,2 s) ; puis les braises se réchauffent et baissent
    float flash = genre > 0.5 && genre < 2.5 ? exp(-age * 10.0) : 0.0;
    float sc = 1.0;
    if (genre > 0.5 && genre < 2.5 && x > 0.45) sc = 0.72 + 0.28 * sin(uTemps * 23.0 + graine * 61.0); // scintillement doux
    else if (genre > 3.5) sc = 0.86 + 0.14 * sin(uTemps * 17.0 + graine * 47.0);
    vec3 c = mix(aCouleur, vec3(1.0, 0.96, 0.88), flash * 0.75);
    if (genre < 3.5) c *= mix(vec3(1.0), vec3(1.0, 0.62, 0.32), smoothstep(0.55, 1.0, x) * 0.6);
    vCouleur = c * sc;
    vAlpha = entree * sortie;
    float taille = aTaille * uGrossir * (1.0 + flash * 0.4) * (genre > 3.5 ? 1.0 : mix(1.0, 0.6, x));
    #ifdef JOUR
      taille *= 1.3; // (en plein jour, un peu plus gros : sinon on ne le voit presque pas sur le ciel bleu)
    #endif
    float px = taille * uEchelle / max(1.0, -mv.z);
    vAlpha *= clamp(px * px / 2.56, 0.0, 1.0); // (très petits points : au moins 1,6 px, l'éclat baisse à la place)
    gl_PointSize = clamp(px, 1.6, uTailleMax);
  }`;
const FRAGMENT = `
  uniform float uEclat;
  varying vec3 vCouleur; varying float vAlpha;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r2 = dot(d, d) * 4.0;
    if (r2 > 1.0 || vAlpha < 0.004) discard;
    float halo = (1.0 - r2) * (1.0 - r2), coeur = exp(-r2 * 9.0);
    #ifdef JOUR
      // en plein jour (mélange normal) : couleurs plus saturées, sinon elles disparaissent sur le ciel bleu
      vec3 c = vCouleur / max(0.001, max(max(vCouleur.r, vCouleur.g), vCouleur.b));
      c = pow(c, vec3(1.6));
      gl_FragColor = vec4(c * (0.75 + 0.35 * coeur), clamp(vAlpha * (halo * 0.8 + coeur * 0.6), 0.0, 1.0));
    #else
      vec3 c = vCouleur * (halo * 0.55 + coeur * 1.1 * uEclat) + vec3(coeur * coeur * 0.3 * uEclat);
      gl_FragColor = vec4(c * vAlpha, 1.0);
    #endif
    #include <colorspace_fragment>
  }`;

const _p = new THREE.Vector3(), _l = new THREE.Vector3(), _v0 = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const COULEUR_TRAINE = '#ffb35c', COULEUR_TETE = '#fff1c4';
const VIE_TYPE = { pivoine: 2.5, chrysantheme: 2.7, anneau: 2.4, etoile: 2.4, palmier: 3.0, saule: 4.5, crepitant: 2.6, comete: 2.2, chiffre: 3 };

export class MoteurFeux {
  // son(nom, volume) : null = muet. sonsConnus : la liste des noms connus de sons.js (NOMS_SONS) ou une fonction nom => bool ;
  //   un nom inconnu joue son remplaçant (REPLIS_SONS_FEUX). Sans sonsConnus : les noms du plan (feu_boum…) tels quels.
  // lumiere : undefined = automatique (une lumière ponctuelle à lui, en moyenne et haute) ; false = aucune ; ou une
  //   THREE.PointLight déjà dans la scène (le moteur règle seulement sa couleur, sa force et sa place).
  //   ATTENTION : sa propre lumière n'entre dans la scène qu'après prechauffer() (ajouter une lumière oblige la carte
  //   graphique à refaire tous les matériaux éclairés de l'île : mesuré 1,7 s d'image figée pour 24 matériaux).
  //   Sans prechauffer() : pas de lumière du tout (le feu reste beau), jamais d'à-coup.
  // estCache : () => bool (par défaut document.hidden) : onglet caché = rien de dessiné, aucun son.
  constructor(scene, { qualite = 'moyenne', son = null, sonsConnus = null, lumiere = undefined, estCache = null } = {}) {
    this.scene = scene;
    this.son = typeof son === 'function' ? son : null;
    this.sonsConnus = typeof sonsConnus === 'function' ? sonsConnus
      : sonsConnus && typeof sonsConnus.has === 'function' ? n => sonsConnus.has(n)
        : Array.isArray(sonsConnus) ? n => sonsConnus.includes(n) : null;
    this.estCache = typeof estCache === 'function' ? estCache : () => typeof document !== 'undefined' && !!document.hidden;
    this.uniforms = { uTemps: { value: 0 }, uEchelle: { value: 600 }, uTailleMax: { value: 40 }, uEclat: { value: 1 }, uGrossir: { value: 1 } };
    const commun = { uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false };
    this.matNuit = new THREE.ShaderMaterial({ ...commun, blending: THREE.AdditiveBlending });
    this.matJour = new THREE.ShaderMaterial({ ...commun, blending: THREE.NormalBlending, defines: { JOUR: 1 } });
    this.couleurs = new Map(); // '#ffd23f' → [r, g, b] (linéaire)
    this.base = NaN; // le temps du shader est compté depuis cette heure (proche) : jamais des secondes Unix en 32 bits
    this.tNow = NaN; this.derniereMort = -Infinity; this.seuil = -Infinity;
    this.camPos = new THREE.Vector3(0, 120, 330); this.camConnue = false;
    // sons : une file de taille fixe (aucune création d'objet), et les heures des derniers sons joués
    this.fileSons = Array.from({ length: 48 }, () => ({ t: 0, nom: '', vol: 0, actif: false }));
    this.joues = new Float64Array(8).fill(-Infinity); this.iJoue = 0;
    this.finsDepart = new Float64Array(3).fill(-Infinity); this.finCrepite = -Infinity;
    // lumière : 6 « pouls » (éclats récents) qui s'éteignent doucement
    this.pouls = Array.from({ length: 6 }, () => ({ t: -Infinity, r: 1, g: 1, b: 1, force: 0, x: 0, y: 0, z: 0 }));
    this.iPouls = 0;
    this.nomQualite = '';
    this.capacite = 0;
    this.points = null;
    this.reglerQualite(qualite);
    if (lumiere && lumiere.isLight) { this.lumiere = lumiere; this.lumiereAMoi = false; this.lumiereActive = true; }
    else if (lumiere !== false && (lumiere === true || this.q.lumiere)) {
      this.lumiere = new THREE.PointLight(0xffffff, 0, 900, 0); // (décroissance douce jusqu'à 900 m)
      this.lumiere.castShadow = false;
      this.lumiere.name = 'lumiere_feux_nouvel_an';
      this.lumiereAMoi = true;
      this.lumiereActive = false; // (entre dans la scène à la fin de prechauffer)
    } else { this.lumiere = null; this.lumiereAMoi = false; this.lumiereActive = false; }
    this.detruit = false;
  }

  // Change la qualité (basse / moyenne / haute). Un tampon plus grand est refait (les particules en vol disparaissent) ;
  // plus petit : on garde le tampon, seules les places du début servent.
  reglerQualite(nom) {
    if (!QUALITES_FEUX[nom]) nom = 'moyenne';
    this.nomQualite = nom;
    this.q = QUALITES_FEUX[nom];
    this.unSur = this.q.unSur;
    this.uniforms.uTailleMax.value = this.q.taillePx;
    this.uniforms.uEclat.value = this.q.lueur ? 1.45 : 1;
    this.uniforms.uGrossir.value = this.q.grossir;
    if (this.q.max > this.capacite) this._allouer(this.q.max);
    this.max = this.q.max;
    if (this.tete >= this.max) this.tete = 0;
  }
  // Garde-fou (partie 5.5) : un cran plus bas ; en basse, une fusée sur 3. Renvoie true si quelque chose a changé.
  descendre() {
    const i = ORDRE_QUALITES.indexOf(this.nomQualite);
    if (i > 0) { this.reglerQualite(ORDRE_QUALITES[i - 1]); return true; }
    if (this.unSur < 3) { this.unSur = 3; return true; }
    return false;
  }

  _allouer(n) {
    const ancien = this.points;
    if (ancien) { this.scene.remove(ancien); ancien.geometry.dispose(); }
    this.capacite = n;
    this.donnees = new Float32Array(n * PAR);
    this.tampon = new THREE.InterleavedBuffer(this.donnees, PAR).setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.BufferGeometry();
    const attr = (nom, taille, decalage) => geo.setAttribute(nom, new THREE.InterleavedBufferAttribute(this.tampon, taille, decalage));
    attr('aOrigine', 3, 0); attr('aVitesse', 3, 3); attr('aNaissance', 1, 6); attr('aVie', 1, 7);
    attr('aCouleur', 3, 8); attr('aTaille', 1, 11); attr('aGenre', 1, 12);
    geo.setDrawRange(0, n);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); // (jamais recalculée : pas d'attribut « position »)
    this.nee = new Float64Array(n);
    this.mort = new Float64Array(n).fill(-Infinity);
    this.tete = 0;
    this.derniereMort = -Infinity;
    this.points = new THREE.Points(geo, this.matNuit);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    this.points.visible = false;
    this.points.name = 'feux_nouvel_an';
    this.scene.add(this.points);
  }

  _rgb(hex) {
    let c = this.couleurs.get(hex);
    if (!c) { const k = new THREE.Color(hex); c = [k.r, k.g, k.b]; this.couleurs.set(hex, c); }
    return c;
  }

  // Écrit une particule à la place suivante du tampon tournant (rien si elle est déjà éteinte : rattrapage)
  _ecrire(ox, oy, oz, vx, vy, vz, nee, vie, c, f, taille, genre) {
    if (nee + vie <= this.seuil) return;
    const i = this.tete, a = this.donnees, o = i * PAR;
    a[o] = ox; a[o + 1] = oy; a[o + 2] = oz; a[o + 3] = vx; a[o + 4] = vy; a[o + 5] = vz;
    a[o + 6] = nee - this.base; a[o + 7] = vie;
    a[o + 8] = c[0] * f; a[o + 9] = c[1] * f; a[o + 10] = c[2] * f; a[o + 11] = taille; a[o + 12] = genre;
    this.nee[i] = nee; this.mort[i] = nee + vie;
    if (nee + vie > this.derniereMort) this.derniereMort = nee + vie;
    this.tete = i + 1 >= this.max ? 0 : i + 1;
    this.ecrites++;
  }
  _marquer(debut, n) { // envoie seulement ce qui a changé à la carte graphique
    if (n <= 0) return;
    if (n >= this.max) { this.tampon.clearUpdateRanges(); this.tampon.addUpdateRange(0, this.max * PAR); }
    else if (debut + n <= this.max) this.tampon.addUpdateRange(debut * PAR, n * PAR);
    else { this.tampon.addUpdateRange(debut * PAR, (this.max - debut) * PAR); this.tampon.addUpdateRange(0, (debut + n - this.max) * PAR); }
    this.tampon.needsUpdate = true;
  }

  _garder(f) {
    if (f.importance || this.unSur <= 1) return true;
    return (f.n | 0) % this.unSur === 0;
  }
  _nEclat(f) {
    const [a, b] = this.q.eclat;
    const t = Number(f.taille) || 1;
    const n = Math.round(a + (b - a) * borner((t - 0.7) / 0.6, 0, 1));
    return t >= 1.6 ? n * 2 : n; // (grande couronne : 2 × plus de particules)
  }
  // Combien de particules une fusée écrira (pour le rattrapage : on ne relance que ce qui tient dans le tampon)
  estimer(f) {
    if (!f || !this._garder(f)) return 0;
    const n = this._nEclat(f), q = this.q, pas = q.pasTraine / (f.traine > 1 ? 1.6 : 1);
    let e = Math.floor((Number(f.montee) || 1.5) / pas) + 2;
    switch (f.type) {
      case 'chrysantheme': e += n * (1 + q.fantomes); break;
      case 'saule': e += Math.round(n * 0.9); break;
      case 'crepitant': e += Math.round(n * 0.55) + (q.crepitements ? Math.round(n * 0.9) : 0); break;
      case 'comete': e += Math.round(n * 0.4); break;
      case 'chiffre': e += q.chiffre + Math.round(q.chiffre * 0.25); break;
      default: e += n;
    }
    if (f.crepite && f.type !== 'crepitant' && q.crepitements) e += Math.round(n * 0.4);
    return e;
  }

  // Écrit d'un coup toutes les particules d'une fusée (montée + éclat + crépitements), à leur heure.
  // t = heure du serveur au départ de la fusée ; cadre = creerCadre(...) ; muet = sans son ni lumière (rattrapage) ;
  // maintenant = heure actuelle (rattrapage : les particules déjà éteintes ne sont pas écrites). Renvoie le nombre écrit.
  lancer(fusee, t, cadre, { muet = false, maintenant = -Infinity } = {}) {
    if (this.detruit || !fusee || !cadre || !Number.isFinite(t) || !this._garder(fusee)) return 0;
    if (!Number.isFinite(this.base)) this.base = Math.floor(t);
    const f = fusee, q = this.q, R = alea(hacher(f.n | 0, Math.round((Number(f.dt) || 0) * 1000), (f.graine | 0) ^ 2027));
    const debut = this.tete;
    this.ecrites = 0;
    this.seuil = Number.isFinite(maintenant) ? maintenant : -Infinity;
    const ech = cadre.echelle || 1, montee = borner(Number(f.montee) || 1.5, 0.4, 3);
    // point d'éclat P et point de départ L (au sol, un peu penché)
    const u = borner(Number(f.u) || 0, -1.2, 1.2), w = borner(Number(f.w) || 0, -1.2, 1.2), v = borner(Number(f.v) || 0, 0, 1.2);
    const alt = cadre.altitude.bas + v * (cadre.altitude.haut - cadre.altitude.bas);
    _p.copy(cadre.origine).addScaledVector(cadre.droite, u * cadre.ecart).addScaledVector(cadre.profondeur, w * cadre.ecart * 0.35);
    _p.y = alt;
    const sol = Number.isFinite(cadre.sol) ? cadre.sol : cadre.origine.y;
    _l.copy(_p).addScaledVector(cadre.droite, (R() - 0.5) * 0.14 * (alt - sol));
    _l.y = sol;
    const px = _p.x, py = _p.y, pz = _p.z;
    // ---- la montée : une tête brillante + une traîne d'étincelles (chacune née à son heure le long du chemin) ----
    const k0 = K[0], g0 = G[0], e0 = (1 - Math.exp(-k0 * montee)) / k0;
    _v0.set((px - _l.x) / e0, (py - _l.y + 0.5 * g0 * montee * montee) / e0, (pz - _l.z) / e0);
    const longue = f.traine > 1, pas = q.pasTraine / (longue ? 1.6 : 1);
    const cTraine = this._rgb(longue ? (f.couleurs && f.couleurs[0]) || COULEUR_TRAINE : COULEUR_TRAINE), cTete = this._rgb(COULEUR_TETE);
    this._ecrire(_l.x, _l.y, _l.z, _v0.x, _v0.y, _v0.z, t, montee, cTete, longue ? 1.4 : 1.1, longue ? 3.0 : 2.4, 0.5);
    for (let a = pas * 0.5; a < montee - 0.02; a += pas) {
      const e = (1 - Math.exp(-k0 * a)) / k0;
      const hx = _l.x + _v0.x * e, hy = _l.y + _v0.y * e - 0.5 * g0 * a * a, hz = _l.z + _v0.z * e;
      const vie = (longue ? 0.8 : 0.35) + R() * (longue ? 0.6 : 0.3);
      this._ecrire(hx, hy, hz, (R() - 0.5) * 3, -2 - R() * 3, (R() - 0.5) * 3, t + a, vie, cTraine, longue ? 1.1 : 0.85, longue ? 1.6 : 1.1, R() * 0.98);
    }
    // ---- l'éclat ----
    const tb = t + montee, n = this._nEclat(f), rayon = 40 * (Number(f.taille) || 1) * ech;
    const cols = (f.couleurs && f.couleurs.length ? f.couleurs : [C.or]).map(h => this._rgb(h));
    const blanc = this._rgb(C.blanc);
    switch (f.type) {
      case 'chrysantheme': this._boule(R, tb, n, rayon, 2.2, 2.9, 1, 2.0, cols, q.fantomes); break;
      case 'anneau': this._anneau(R, tb, n, rayon, cols, cadre); break;
      case 'etoile': this._etoile(R, tb, n, rayon, cols, cadre); break;
      case 'palmier': this._palmier(R, tb, n, rayon, cols, blanc); break;
      case 'saule': this._boule(R, tb, Math.round(n * 0.9), rayon * 0.85, 3.7, 4.5, 2, 1.7, cols, 0); break;
      case 'crepitant':
        this._boule(R, tb, Math.round(n * 0.55), rayon * 0.6, q.crepitements ? 0.9 : 1.4, q.crepitements ? 1.25 : 1.8, 1, 1.5, [blanc, cols[0]], 0);
        if (q.crepitements) this._crepitements(R, tb, Math.round(n * 0.9), rayon * 0.6, blanc, cols[0]);
        break;
      case 'comete': this._boule(R, tb, Math.round(n * 0.4), rayon * 0.7, 1.4, 2.0, 1, 1.8, cols, 0); break;
      case 'chiffre': this._chiffre(R, tb, f, cols, blanc, cadre); break;
      default: // 'pivoine' : une boule pleine (2 couleurs : une coquille autour d'un cœur)
        this._boule(R, tb, n, rayon, 2.0, 2.6, 1, 2.0, cols, 0);
    }
    if (f.crepite && f.type !== 'crepitant' && q.crepitements) this._crepitements(R, tb, Math.round(n * 0.4), rayon, blanc, cols[0]);
    const n0 = this.ecrites;
    this._marquer(debut, Math.min(n0, this.max));
    this.seuil = -Infinity;
    if (n0) this.points.visible = true;
    // ---- sons et lumière (jamais en rattrapage) ----
    if (!muet) {
      const d = this.camConnue ? Math.hypot(px - this.camPos.x, py - this.camPos.y, pz - this.camPos.z) : 420;
      const vol = 0.8 * borner(1.1 - d / 700, 0.15, 1), retard = Math.min(1.2, d / 343);
      if (f.depart) this._planifierSon(t + 0.05, 'feu_depart', vol * 0.7);
      this._planifierSon(tb + retard, d < 300 ? 'feu_boum' : 'feu_boum_loin', vol);
      if (f.crepite && q.crepitements) this._planifierSon(tb + 0.8 + retard, 'feu_crepitement', vol * 0.8);
      this._poulser(tb, cols[0], f.type === 'chiffre' ? 0.7 : borner(Number(f.taille) || 1, 0.5, 2), px, py, pz);
    }
    return n0;
  }

  // Boule (pivoine, chrysanthème, saule…) : directions régulières sur une sphère (spirale de Fibonacci) + un peu de hasard.
  // 2 couleurs : 70 % en coquille (couleur 1), 30 % en cœur plus lent (couleur 2). fantomes = copies en retard (traînées).
  _boule(R, tb, n, rayon, vieMin, vieMax, genre, taille, cols, fantomes) {
    const k = K[genre], rot = R() * 6.2832, deux = cols.length > 1;
    for (let i = 0; i < n; i++) {
      const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(Math.max(0, 1 - y * y)), phi = i * 2.399963 + rot;
      const coeur = deux && i % 10 >= 7;
      const s = rayon * k * (coeur ? 0.55 : 1) * (0.9 + R() * 0.14);
      const dx = Math.cos(phi) * r + (R() - 0.5) * 0.08, dy = y + (R() - 0.5) * 0.08, dz = Math.sin(phi) * r + (R() - 0.5) * 0.08;
      const vie = vieMin + R() * (vieMax - vieMin), gr = genre + R() * 0.98, c = cols[coeur ? 1 : 0];
      this._ecrire(_p.x, _p.y, _p.z, dx * s, dy * s, dz * s, tb, vie, c, 1, taille, gr);
      for (let j = 1; j <= fantomes; j++) this._ecrire(_p.x, _p.y, _p.z, dx * s, dy * s, dz * s, tb + 0.075 * j, vie - 0.075 * j, c, j === 1 ? 0.55 : 0.3, taille * (1 - 0.22 * j), gr);
    }
  }
  // Anneau : un cercle tourné vers la caméra, un peu penché, avec un petit cœur
  _anneau(R, tb, n, rayon, cols, cadre) {
    const k = K[1], roll = R() * Math.PI, tilt = (R() - 0.5) * 0.9, cr = Math.cos(roll), sr = Math.sin(roll), ct = Math.cos(tilt), st = Math.sin(tilt);
    const D = cadre.droite, H = cadre.haut, F = cadre.profondeur;
    _a.set(D.x * cr + H.x * sr, D.y * cr + H.y * sr, D.z * cr + H.z * sr);
    _b.set((-D.x * sr + H.x * cr) * ct + F.x * st, (-D.y * sr + H.y * cr) * ct + F.y * st, (-D.z * sr + H.z * cr) * ct + F.z * st);
    const nA = Math.round(n * 0.85), c2 = cols[1] || this._rgb(C.blanc);
    for (let i = 0; i < nA; i++) {
      const th = i / nA * 6.2832, c = Math.cos(th), s = Math.sin(th), sp = rayon * k * (0.97 + R() * 0.06);
      this._ecrire(_p.x, _p.y, _p.z, (_a.x * c + _b.x * s) * sp, (_a.y * c + _b.y * s) * sp, (_a.z * c + _b.z * s) * sp, tb, 2.0 + R() * 0.5, cols[0], 1, 2.0, 1 + R() * 0.98);
    }
    this._boule(R, tb, n - nA, rayon * 0.25, 1.2, 1.6, 1, 1.6, [c2], 0);
  }
  // Étoile à 5 branches tournée vers la caméra (le contour, + quelques points au centre)
  _etoile(R, tb, n, rayon, cols, cadre) {
    const k = K[1], roll = (R() - 0.5) * 0.6, D = cadre.droite, H = cadre.haut, F = cadre.profondeur;
    const nE = Math.round(n * 0.9), c2 = cols[1] || cols[0];
    for (let i = 0; i < nE; i++) {
      const pos = i / nE * 10, s = Math.floor(pos), f = pos - s;
      const a0 = Math.PI / 2 + roll + s * Math.PI / 5, a1 = a0 + Math.PI / 5;
      const r0 = s % 2 ? 0.42 : 1, r1 = s % 2 ? 1 : 0.42;
      const x = (Math.cos(a0) * r0) * (1 - f) + (Math.cos(a1) * r1) * f, y = (Math.sin(a0) * r0) * (1 - f) + (Math.sin(a1) * r1) * f;
      const sp = rayon * k * (0.98 + R() * 0.04), z = (R() - 0.5) * 0.06;
      this._ecrire(_p.x, _p.y, _p.z, (D.x * x + H.x * y + F.x * z) * sp, (D.y * x + H.y * y + F.y * z) * sp, (D.z * x + H.z * y + F.z * z) * sp,
        tb, 2.0 + R() * 0.4, i % 4 === 0 ? c2 : cols[0], 1, 1.9, 1 + R() * 0.98);
    }
    this._boule(R, tb, n - nE, rayon * 0.2, 1.0, 1.4, 1, 1.5, [this._rgb(C.blanc)], 0);
  }
  // Palmier : 6 à 8 grosses branches dorées qui retombent (chaque branche = une ligne de particules plus ou moins rapides)
  _palmier(R, tb, n, rayon, cols, blanc) {
    const k = K[1], b = 6 + Math.floor(R() * 3), par = Math.max(4, Math.floor(n / b)), rot = R() * 6.2832;
    for (let j = 0; j < b; j++) {
      const az = rot + j * 6.2832 / b + (R() - 0.5) * 0.3, el = 0.25 + R() * 0.6;
      const dx = Math.cos(el) * Math.cos(az), dy = Math.sin(el), dz = Math.cos(el) * Math.sin(az);
      for (let m = 0; m < par; m++) {
        const fr = 0.3 + 0.7 * m / (par - 1), sp = rayon * k * 1.05 * fr;
        this._ecrire(_p.x, _p.y, _p.z, (dx + (R() - 0.5) * 0.04) * sp, (dy + (R() - 0.5) * 0.04) * sp, (dz + (R() - 0.5) * 0.04) * sp,
          tb, 2.3 + R() * 0.6, fr > 0.85 ? blanc : cols[0], 1, 1.4 + fr * 1.1, 1 + R() * 0.98);
      }
    }
  }
  // Crépitements : petits éclairs blancs brefs, 0,8 à 1,4 s après l'éclat, là où sont les particules à ce moment-là
  _crepitements(R, tb, m, rayon, blanc, c2) {
    const k = K[1], g = G[1];
    for (let i = 0; i < m; i++) {
      const y = R() * 2 - 1, r = Math.sqrt(Math.max(0, 1 - y * y)), ph = R() * 6.2832;
      const s = rayon * k * (0.4 + R() * 0.65), a = 0.8 + R() * 0.6, e = (1 - Math.exp(-k * a)) / k;
      const x0 = _p.x + Math.cos(ph) * r * s * e, y0 = _p.y + y * s * e - 0.5 * g * a * a, z0 = _p.z + Math.sin(ph) * r * s * e;
      this._ecrire(x0, y0, z0, (R() - 0.5) * 2, (R() - 0.5) * 2, (R() - 0.5) * 2, tb + a, 0.06 + R() * 0.08, i % 5 === 0 ? c2 : blanc, 1.25, 2.4, 3 + R() * 0.98);
    }
  }
  // Un chiffre « 2 », « 0 » ou « 7 » en points dorés, tourné vers la caméra : il se dessine en 0,5 s, reste en place
  // (f.tenue secondes) puis tombe doucement
  _chiffre(R, tb, f, cols, blanc, cadre) {
    const nC = this.q.chiffre, ech = cadre.echelle || 1, H = 52 * ech, W = H * 0.62, k = K[4];
    const D = cadre.droite, Hv = cadre.haut, F = cadre.profondeur, trace = traceDe(String(f.chiffre || '0'));
    const tenue = borner(f.tenue === null || f.tenue === undefined ? 2.5 : Number(f.tenue), 0.5, 12);
    // longueur du tracé (en mètres), pour poser les points à intervalles réguliers
    let total = 0;
    for (let i = 1; i < trace.length; i++) total += Math.hypot((trace[i][0] - trace[i - 1][0]) * W, (trace[i][1] - trace[i - 1][1]) * H);
    let j = 1, cumul = 0, segment = trace.length > 1 ? Math.hypot((trace[1][0] - trace[0][0]) * W, (trace[1][1] - trace[0][1]) * H) : 0;
    for (let i = 0; i < nC; i++) {
      const d = (i + 0.5) / nC * total;
      while (j < trace.length - 1 && cumul + segment < d) {
        cumul += segment; j++;
        segment = Math.hypot((trace[j][0] - trace[j - 1][0]) * W, (trace[j][1] - trace[j - 1][1]) * H);
      }
      const fr = segment > 1e-6 ? borner((d - cumul) / segment, 0, 1) : 0;
      const x = ((trace[j - 1][0] + (trace[j][0] - trace[j - 1][0]) * fr) - 0.5) * W + (R() - 0.5) * 0.6;
      const y = ((trace[j - 1][1] + (trace[j][1] - trace[j - 1][1]) * fr) - 0.5) * H + (R() - 0.5) * 0.6;
      const z = (R() - 0.5) * 1.5;
      this._ecrire(_p.x, _p.y, _p.z, (D.x * x + Hv.x * y + F.x * z) * k, (D.y * x + Hv.y * y + F.y * z) * k, (D.z * x + Hv.z * y + F.z * z) * k,
        tb, tenue + CHUTE_CHIFFRE + R() * 0.3, i % 6 === 0 ? blanc : cols[0], i % 6 === 0 ? 1.2 : 1.15, 2.3 * Math.sqrt(ech), 4 + R() * 0.98);
    }
    this._boule(R, tb, Math.round(nC * 0.25), 9 * ech, 0.5, 0.8, 1, 1.6, [blanc], 0); // (petit éclat blanc quand il se dessine)
  }

  // ---- sons ----
  _planifierSon(t, nom, vol) {
    if (!this.son) return;
    for (const s of this.fileSons) if (!s.actif) { s.t = t; s.nom = nom; s.vol = vol; s.actif = true; return; }
    // (file pleine : ce son est oublié)
  }
  _majSons(t, cache) {
    for (const s of this.fileSons) {
      if (!s.actif || s.t > t) continue;
      s.actif = false;
      if (cache || t - s.t > 0.35) continue; // onglet caché, ou son en retard (après un saut) : jamais de rafale
      if (s.nom === 'feu_crepitement') { if (t < this.finCrepite) continue; this.finCrepite = t + 2; }
      if (s.nom === 'feu_depart') {
        let libre = -1;
        for (let i = 0; i < 3; i++) if (this.finsDepart[i] <= t) { libre = i; break; }
        if (libre < 0) continue; // (au plus 3 sifflements en même temps)
        this.finsDepart[libre] = t + 1.4;
      }
      // au plus N sons par seconde (4 / 6 / 8 selon la qualité)
      let recents = 0;
      for (let i = 0; i < this.joues.length; i++) if (t - this.joues[i] < 1) recents++;
      if (recents >= this.q.sonsParSeconde) continue;
      this.joues[this.iJoue] = t; this.iJoue = (this.iJoue + 1) % this.joues.length;
      this._jouer(s.nom, s.vol);
    }
  }
  _jouer(nom, vol) {
    let n = nom, v = vol;
    if (this.sonsConnus && !this.sonsConnus(nom)) { const r = REPLIS_SONS_FEUX[nom]; if (r) { n = r.nom; v = vol * r.v; } }
    try { this.son(n, v); } catch (e) { /* un son qui rate ne casse jamais le feu */ }
  }

  // ---- lumière : chaque éclat éclaire un peu la scène, puis s'éteint doucement ----
  _poulser(t, c, force, x, y, z) {
    // au plus 3 éclairs par seconde : un éclat à moins d'1/3 s d'un autre se fond dans le précédent (pas de nouveau pic)
    for (const p of this.pouls) {
      if (Math.abs(p.t - t) < 0.34) { p.force = Math.min(1.6, p.force + force * 0.3); return; }
    }
    const p = this.pouls[this.iPouls];
    this.iPouls = (this.iPouls + 1) % this.pouls.length;
    p.t = t; p.r = c[0]; p.g = c[1]; p.b = c[2]; p.force = force; p.x = x; p.y = y; p.z = z;
  }
  _majLumiere(t, soir, cache) {
    const L = this.lumiere;
    if (!L || !this.lumiereActive) return;
    let somme = 0, r = 0, g = 0, b = 0, x = 0, y = 0, z = 0;
    if (!cache && this.nomQualite !== 'basse') {
      for (const p of this.pouls) {
        const d = t - p.t;
        if (!(d >= 0) || d > 3) continue;
        const e = p.force * (d < 0.05 ? d / 0.05 : Math.exp(-(d - 0.05) / 0.45));
        somme += e; r += p.r * e; g += p.g * e; b += p.b * e; x += p.x * e; y += p.y * e; z += p.z * e;
      }
    }
    if (somme > 0.002) {
      L.color.setRGB(r / somme, g / somme, b / somme);
      L.position.set(x / somme, y / somme, z / somme);
      L.intensity = Math.min(1.6, somme) * (soir >= 0.35 ? 1.25 : 0.3);
    } else L.intensity = 0;
  }

  // Chaque image : t = heure du serveur ; hauteurPx = hauteur de l'image en pixels (renderer.domElement.height) ;
  // soir = 0 (plein jour) à 1 (nuit) : en plein jour (< 0,35) les couleurs passent en mélange normal, plus saturées.
  maj(t, camera, hauteurPx = 900, soir = 1) {
    if (this.detruit || !Number.isFinite(t)) return;
    const cache = this.estCache();
    if (camera) {
      this.camPos.copy(camera.position); this.camConnue = true;
      const tanV = Math.tan((camera.fov || 60) * Math.PI / 360);
      this.uniforms.uEchelle.value = (hauteurPx > 0 ? hauteurPx : 900) / (2 * tanV);
    }
    if (!Number.isFinite(this.base)) this.base = Math.floor(t);
    // la base du temps se rapproche quand plus rien ne vit (le temps du shader reste petit et précis)
    if (t - this.base > 3000 && this.derniereMort < t) this._effacer(Math.floor(t));
    this.tNow = t;
    this.uniforms.uTemps.value = t - this.base;
    this.points.visible = !cache && this.derniereMort > t;
    this.points.material = soir < 0.35 ? this.matJour : this.matNuit;
    this._majSons(t, cache);
    this._majLumiere(t, soir, cache);
  }

  // À appeler une fois, bien AVANT le spectacle (par exemple à l'accueil dès que l'event est allumé) : prépare en tâche de
  // fond les 2 matériaux du feu ET les matériaux de la scène avec la lumière du feu (ajouter une lumière oblige la carte
  // graphique à refaire tous les matériaux éclairés : mesuré 1,7 à 2,2 s d'image figée pour 24 matériaux sans ça).
  // Sa propre lumière n'entre dans la scène qu'une fois tout prêt (avant : les matériaux sont préparés « comme si »).
  // cibles : où le jeu dessine la scène, car la carte graphique prépare une version différente pour chacun :
  //   'ecran' (renderer.render, qualités basse et moyenne) et/ou 'texture' (EffectComposer, qualité haute avec la lueur).
  // Renvoie une promesse (true si c'est prêt), jamais rejetée. Un 2e appel renvoie la même promesse.
  prechauffer(renderer, camera, { cibles = ['ecran'] } = {}) {
    if (this.detruit || !renderer || !camera) return Promise.resolve(false);
    if (this.prechauffage) return this.prechauffage;
    const compiler = (s, cible) => (renderer.compileAsync ? renderer.compileAsync(s, camera, cible) : Promise.resolve(renderer.compile(s, camera, cible)));
    // 1) les matériaux de la scène, avec ses lumières + celle du feu (posée dans une scène à côté, même brume, même environnement)
    const aCote = new THREE.Scene();
    aCote.fog = this.scene.fog; aCote.environment = this.scene.environment;
    const L = this.lumiere, ajouter = this.lumiereAMoi && !this.lumiereActive;
    if (ajouter) aCote.add(L);
    // 2) le matériau « plein jour » du feu (le matériau « nuit » est dans la scène, même caché)
    const jour = new THREE.Scene(), p = new THREE.Points(this.points.geometry, this.matJour);
    p.frustumCulled = false;
    jour.add(p);
    const promesses = [], avant = renderer.getRenderTarget();
    let rt = null;
    try {
      for (const c of Array.isArray(cibles) && cibles.length ? cibles : ['ecran']) {
        if (c === 'texture') { rt = rt || new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }); renderer.setRenderTarget(rt); }
        else renderer.setRenderTarget(null);
        promesses.push(compiler(this.scene, aCote), compiler(jour, this.scene)); // (la préparation part tout de suite, la fin est attendue)
      }
    } catch (e) { promesses.push(Promise.reject(e)); }
    renderer.setRenderTarget(avant);
    this.prechauffage = Promise.all(promesses)
      .then(() => true, () => false)
      .then(pret => {
        jour.remove(p);
        if (rt) rt.dispose();
        if (ajouter) {
          aCote.remove(L);
          if (pret && !this.detruit) { this.scene.add(L); this.lumiereActive = true; } // (rien à refaire : c'est prêt)
        }
        return pret;
      });
    return this.prechauffage;
  }

  // Efface toutes les particules (et les sons, la lumière) ; base = nouvelle base du temps
  _effacer(base = NaN) {
    this.donnees.fill(0); // (vie 0 = éteinte)
    this.mort.fill(-Infinity);
    this.tampon.clearUpdateRanges(); // (sans plage : tout le tampon est renvoyé)
    this.tampon.needsUpdate = true;
    this.tete = 0;
    this.derniereMort = -Infinity;
    this.base = base;
    if (this.points) this.points.visible = false;
  }
  vider() {
    if (this.detruit) return;
    this._effacer(NaN);
    for (const s of this.fileSons) s.actif = false;
    for (const p of this.pouls) { p.t = -Infinity; p.force = 0; }
    if (this.lumiere) this.lumiere.intensity = 0;
  }
  dispose() {
    if (this.detruit) return;
    this.detruit = true;
    if (this.points) { this.scene.remove(this.points); this.points.geometry.dispose(); }
    this.matNuit.dispose(); this.matJour.dispose();
    if (this.lumiere) {
      this.lumiere.intensity = 0;
      if (this.lumiereAMoi) { if (this.lumiere.parent) this.lumiere.parent.remove(this.lumiere); if (this.lumiere.dispose) this.lumiere.dispose(); }
    }
    this.lumiereActive = false;
    for (const s of this.fileSons) s.actif = false;
    this.points = null; this.lumiere = null; this.donnees = null; this.nee = null; this.mort = null; this.couleurs.clear();
  }
  // Particules encore visibles à l'heure de la dernière image (pour les tests)
  get vivantes() {
    if (this.detruit || !Number.isFinite(this.tNow)) return 0;
    const t = this.tNow;
    let n = 0;
    for (let i = 0; i < this.capacite; i++) if (this.mort[i] > t && this.nee[i] <= t) n++;
    return n;
  }
  // Pour déboguer (page de test)
  infos() {
    return { qualite: this.nomQualite, unSur: this.unSur, capacite: this.capacite, max: this.max, tete: this.tete, vivantes: this.vivantes,
      sonsEnAttente: this.fileSons.filter(s => s.actif).length, base: this.base, lumiere: this.lumiere && this.lumiereActive ? +this.lumiere.intensity.toFixed(3) : null,
      dessine: !!(this.points && this.points.visible), materiau: this.points && this.points.material === this.matJour ? 'jour' : 'nuit' };
  }
}

// ---------- Le spectacle : joue un programme à l'heure du serveur ----------
// Lance les fusées dont l'heure tombe dans (tPrecedent, t]. Saut de plus de 2 s (onglet caché, arrivée en retard) : relance
// SANS SON les fusées parties dans les 6 dernières secondes (et les chiffres encore visibles), oublie les plus vieilles ;
// rien n'est relancé au-delà de ce que le tampon peut tenir. Le programme ne dépend que de l'heure : tout le monde voit pareil.
// cadre = fonction () => cadre (appelée à chaque fusée : à l'accueil la caméra tourne) ou un cadre fixe.
// Options : duree (s, sinon calculée) ; horloge = () => millisecondes réelles (garde-fou, performance.now par défaut).
export class Spectacle {
  constructor(moteur, programme, tDepart, cadre, { duree = null, horloge = null } = {}) {
    this.moteur = moteur;
    this.programme = Array.isArray(programme) ? programme : [];
    this.tDepart = Number(tDepart);
    this.cadre = typeof cadre === 'function' ? cadre : () => cadre;
    let fin = 0;
    for (const f of this.programme) {
      const vie = f.type === 'chiffre' ? (Number(f.tenue) || 2.5) + CHUTE_CHIFFRE + 0.4 : VIE_TYPE[f.type] || 3;
      fin = Math.max(fin, (Number(f.dt) || 0) + (Number(f.montee) || 1.5) + vie);
    }
    this.duree = Number.isFinite(duree) && duree > 0 ? duree : fin + 0.5;
    this.premier = this.programme.length ? Number(this.programme[0].dt) || 0 : 0;
    this.prochain = 0; this.tPrec = NaN; this.etat = 'avant';
    this.horloge = typeof horloge === 'function' ? horloge : () => performance.now();
    this.qualiteDepart = moteur.nomQualite; this.unSurDepart = moteur.unSur;
    this.reelPrec = NaN; this.gardeSomme = 0; this.gardeN = 0; this.descentes = 0;
    this.lancees = 0; this.rattrapees = 0; this.ignorees = 0; this.oubliees = 0; this.sauts = 0;
  }
  _heure(i) { return this.tDepart + (Number(this.programme[i].dt) || 0); }
  _lancer(i, t, muet) {
    const f = this.programme[i];
    const n = this.moteur.lancer(f, this._heure(i), this.cadre(), muet ? { muet: true, maintenant: t } : undefined);
    if (n <= 0) this.ignorees++; // (pas gardée dans cette qualité, ou déjà éteinte)
    else if (muet) this.rattrapees++; else this.lancees++;
    return n;
  }
  // Après un saut : quelles fusées relancer (sans son) pour que l'image soit juste MAINTENANT
  _rattraper(t) {
    const P = this.programme, m = this.moteur, garder = [];
    let budget = m.max * 0.85;
    // de la plus récente à la plus ancienne, tant que ça tient dans le tampon
    let dernier = this.prochain;
    while (dernier < P.length && this._heure(dernier) <= t) dernier++;
    for (let i = dernier - 1; i >= this.prochain; i--) {
      const f = P[i], age = t - this._heure(i);
      const visible = age <= 6 || (f.type === 'chiffre' && age < (Number(f.montee) || 1) + (Number(f.tenue) || 2.5) + CHUTE_CHIFFRE);
      if (!visible) continue;
      const e = m.estimer(f);
      if (e > budget) continue;
      budget -= e;
      garder.push(i);
    }
    this.oubliees += dernier - this.prochain - garder.length;
    for (let j = garder.length - 1; j >= 0; j--) this._lancer(garder[j], t, true); // (dans l'ordre du programme)
    this.prochain = dernier;
  }
  // Chaque image : renvoie 'avant' | 'en_cours' | 'fini'
  maj(t, camera) {
    if (this.etat === 'fini' || !Number.isFinite(t)) return this.etat;
    if (this.moteur.detruit) return (this.etat = 'fini');
    if (this.moteur.estCache()) return this.etat; // onglet caché : rien du tout (au retour, le saut est rattrapé)
    const P = this.programme, debut = this.tDepart + this.premier;
    if (t >= this.tDepart + this.duree) { this._finir(); return this.etat; }
    if (Number.isFinite(this.tPrec) && t < this.tPrec - 2) { // l'heure a reculé de plus de 2 s : on repart de là, proprement
      this.moteur.vider();
      this.prochain = 0;
      this.sauts++;
      this._rattraper(t);
    } else if (t - (Number.isFinite(this.tPrec) ? this.tPrec : debut) > 2 && t > debut) { // saut en avant / arrivée en retard
      this.sauts++;
      // (les fusées d'avant tPrec sont déjà lancées : on ne rattrape que celles du trou)
      this._rattraper(t);
    } else {
      while (this.prochain < P.length && this._heure(this.prochain) <= t) { this._lancer(this.prochain, t, false); this.prochain++; }
    }
    this._gardeFou();
    this.tPrec = t;
    this.etat = t < debut ? 'avant' : 'en_cours';
    return this.etat;
  }
  // Garde-fou : si une image dure en moyenne plus de 40 ms pendant 2 s de spectacle, un cran plus bas jusqu'à la fin
  _gardeFou() {
    const r = this.horloge();
    if (Number.isFinite(this.reelPrec) && this.etat === 'en_cours') {
      const d = r - this.reelPrec;
      if (d > 0 && d < 250) { // (une image de plus de 250 ms = onglet caché ou pause : pas comptée)
        this.gardeSomme += d; this.gardeN++;
        if (this.gardeSomme >= 2000) {
          if (this.gardeSomme / this.gardeN > 40 && this.moteur.descendre()) this.descentes++;
          this.gardeSomme = 0; this.gardeN = 0;
        }
      }
    }
    this.reelPrec = r;
  }
  _finir() {
    this.etat = 'fini';
    if (this.descentes && !this.moteur.detruit) { this.moteur.reglerQualite(this.qualiteDepart); this.moteur.unSur = this.unSurDepart; }
  }
  // Arrête tout de suite (les particules en vol sont effacées)
  arreter() {
    if (this.etat !== 'fini') { this._finir(); if (!this.moteur.detruit) this.moteur.vider(); }
  }
}
