// Nouvel An 2027 · La Nuit des Étincelles : le décor de fête posé PAR-DESSUS l'île (plan docs/PLAN-EVENT-NOUVEL-AN.md § 4).
//   chargerDecorNouvelAn()                              → charge modeles/nouvel_an_decor_v001.glb une fois (promesse, jamais rejetée)
//   appliquerDecorNouvelAn({ scene, monde, qualite, partie }) → pose le décor sur CETTE île (enlève l'ancien) ; promesse.
//                                                         partie: true = le décor d'une PARTIE (voir DECOR_PARTIE plus bas)
//   retirerDecorNouvelAn()                              → enlève tout et libère tout
//   majDecorNouvelAn(camera, t, soir)                   → chaque image : ampoules qui scintillent, plus fort le soir
//   etatDecorNouvelAn()                                 → pour les tests
//
// Règles (l'île doit rester LA MÊME pour tout le monde) :
// - aucune boîte de collision, aucun appel à monde.rng ni à Math.random : chaque place vient de hacherNouvelAn (js/nouvel_an.js,
//   hachage entier) appliqué aux coordonnées au décimètre près → mêmes places dans tous les navigateurs ;
// - les fonctions de l'île ne sont utilisées qu'en LECTURE (hauteurTerrain, dansLieu, libreDeMaison, distanceRoute,
//   prochePorte, zoneLibre, biome, et les listes lieux, routes, coffres, pointsButin, sources, trampolines) ;
// - le décor est dans SON groupe, ajouté à `scene` (pas dans monde.groupe), caché au-delà de 260 m de la caméra ;
// - jamais sur une carte de mode (monde.carte ≠ 'ile') : signatureCarte (js/cartes.js) ne change donc jamais ;
// - EN PARTIE (partie: true), tout ce qui pourrait cacher un joueur (panneaux, lanceurs, stands) est EXACTEMENT le même
//   pour toutes les qualités (DECOR_PARTIE : mêmes nombres, mêmes places, jamais enlevé par le plafond de triangles) et
//   il n'y a pas de stand de jus (2,4 × 2,6 m : on pourrait s'accroupir derrière, et les balles le traversent). Seul ce qui
//   ne cache personne change avec la qualité : guirlandes (poteaux fins, ampoules et lanternes en hauteur), confettis.
// Le décor 3D vient de modeles/nouvel_an_decor_v001.glb (lot 5) ; s'il manque, des formes simples faites en code le remplacent.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hacherNouvelAn } from './nouvel_an.js';

const FICHIER = 'nouvel_an_decor_v001.glb'; // (même nom que FICHIER_DECOR_NOUVEL_AN de nouvel_an_catalogue.js)
const VERSION = 1;                          // à augmenter si le fichier change (vieux cache du navigateur)
const DISTANCE = 260;                       // m : rien n'est dessiné plus loin
// Combien d'objets, selon la qualité (par lieu, sauf les panneaux et les stands : pour toute l'île) ; plafond de triangles
// (instances comprises) : au-delà, on enlève d'abord des confettis, puis des lanternes, des lanceurs, des portées.
export const PLAFONDS_DECOR = Object.freeze({
  haute: Object.freeze({ panneaux: 17, portees: 6, lanceurs: 2, confettis: 40, stands: 6, triangles: 120000 }),
  moyenne: Object.freeze({ panneaux: 17, portees: 3, lanceurs: 1, confettis: 20, stands: 3, triangles: 50000 }),
  basse: Object.freeze({ panneaux: 8, portees: 2, lanceurs: 0, confettis: 8, stands: 2, triangles: 15000 }),
});
// En partie : ces nombres remplacent ceux de la qualité, pour TOUTES les qualités (personne n'a un objet qui cache un
// adversaire chez lui et pas chez l'autre). 8 panneaux + 8 lanceurs ≈ 9 100 triangles : sous le plafond de la qualité basse.
export const DECOR_PARTIE = Object.freeze({ panneaux: 8, lanceurs: 1, stands: 0 });
export const OBJETS_FIXES_PARTIE = Object.freeze(['panneaux', 'lanceurs', 'stands']); // (ce qui doit être pareil partout)
const AMPOULES_PAR_PORTEE = 12;
const LANTERNES = [2, 6, 10];          // ampoules sous lesquelles pend une lanterne (« toutes les 4 ampoules »)
const HAUT_FIL = 4.4;                  // m : le fil des guirlandes part du crochet du poteau
const COULEURS_AMPOULES = ['#ffd23f', '#fff6d8', '#ff4f9a'];
const COULEURS_LANTERNES = ['#ff5a5a', '#ffd23f', '#3f7bff'];

// ---------- Hachage → nombre entre 0 et 1 (position au décimètre près) ----------
const dm = v => Math.round(v * 10);
const H01 = (x, z, k) => hacherNouvelAn(dm(x), dm(z), k) / 4294967296;

// ---------- Le fichier du décor (lot 5) ----------
const BIBLIO = new Map(); // nom du nœud → Object3D d'origine (jamais affiché, jamais modifié)
let promesse = null, charge = false, echec = false, forcerSecours = false;
export function chargerDecorNouvelAn() {
  if (promesse) return promesse;
  promesse = new Promise(resolve => {
    try {
      new GLTFLoader().load(`modeles/${FICHIER}?v=${VERSION}`, gltf => {
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(o => { const n = (o.userData && o.userData.name) || o.name; if (n && !BIBLIO.has(n)) BIBLIO.set(n, o); });
        charge = true;
        resolve(true);
      }, undefined, err => {
        echec = true;
        console.info(`Nouvel An 2027 : ${FICHIER} pas (encore) là, décor en formes simples`, (err && err.message) || '');
        resolve(false);
      });
    } catch (e) { echec = true; resolve(false); }
  });
  return promesse;
}
// Pour la page de test seulement : faire comme si le fichier manquait
export function reglerSecoursNouvelAn(oui) { forcerSecours = !!oui; }
const noeud = nom => (forcerSecours ? null : BIBLIO.get(nom) || null);

// ---------- Géométries (une par élément et par partie : « deco » ou « lumiere ») ----------
// Prises dans le fichier (tous les morceaux du nœud fondus, dans le repère du nœud ; les enfants « …_lumiere » et les
// matériaux « lumiere… » vont dans la partie qui brille), sinon les formes de secours. Faites à chaque pose, libérées au retrait.
function couleurs(g, mat) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3), c = g.attributes.color, m = mat && mat.color ? mat.color : null;
  for (let i = 0; i < n; i++) {
    const r = c ? c.getX(i) : 1, v = c ? c.getY(i) : 1, b = c ? c.getZ(i) : 1;
    a[i * 3] = r * (m ? m.r : 1); a[i * 3 + 1] = v * (m ? m.g : 1); a[i * 3 + 2] = b * (m ? m.b : 1);
  }
  return new THREE.BufferAttribute(a, 3);
}
function propre(g) {
  // seulement position, normale, couleur (sans index) : toutes les géométries d'un même lot se fondent ensemble
  const s = g.index ? g.toNonIndexed() : g.clone();
  if (!s.attributes.normal) s.computeVertexNormals();
  for (const k of Object.keys(s.attributes)) if (!['position', 'normal', 'color'].includes(k)) s.deleteAttribute(k);
  s.morphAttributes = {};
  return s;
}
function depuisFichier(nom) {
  const o = noeud(nom);
  if (!o) return null;
  const inv = new THREE.Matrix4().copy(o.matrixWorld).invert(), rel = new THREE.Matrix4();
  const parts = { deco: [], lumiere: [] };
  o.traverse(m => {
    if (!m.isMesh || !m.geometry || !m.geometry.attributes.position) return;
    let lum = false;
    for (let p = m; p && p !== o.parent; p = p.parent) if (/_lumiere$/.test((p.userData && p.userData.name) || p.name || '')) lum = true;
    const mats = [].concat(m.material || []);
    if (mats.some(x => x && /^lumiere/.test(x.name || ''))) lum = true;
    rel.multiplyMatrices(inv, m.matrixWorld);
    const g = propre(m.geometry);
    g.setAttribute('color', couleurs(m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, mats[0]));
    g.applyMatrix4(rel);
    parts[lum ? 'lumiere' : 'deco'].push(g);
  });
  const unir = l => { if (!l.length) return null; const g = l.length > 1 ? mergeGeometries(l) : l[0]; if (l.length > 1) for (const x of l) x.dispose(); return g; };
  return { deco: unir(parts.deco), lumiere: unir(parts.lumiere), vrai: true };
}

// ---------- Formes de secours (faites en code, regardent vers −Z comme les modèles du fichier) ----------
function colorer(g, hex) {
  const c = new THREE.Color(hex), s = g.index ? g.toNonIndexed() : g;
  if (s !== g) g.dispose();
  if (s.attributes.uv) s.deleteAttribute('uv');
  const n = s.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  s.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return s;
}
const fondre = l => { const g = mergeGeometries(l); for (const x of l) x.dispose(); return g; };
const boite = (w, h, d, x, y, z, c, rx = 0, ry = 0, rz = 0) => colorer(new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z), c);
const cyl = (r, h, x, y, z, c, seg = 6, r2 = r) => colorer(new THREE.CylinderGeometry(r2, r, h, seg).translate(x, y + h / 2, z), c);
const boule = (r, x, y, z, c, det = 0) => colorer(new THREE.IcosahedronGeometry(r, det).translate(x, y, z), c);
// Chiffres « 2 », « 0 », « 7 » dessinés en barres (tracés maison), dans une case de largeur l et hauteur h, posés en z
function chiffre(ch, x0, y0, l, h, e, z, c) {
  const B = (x, y, w, hh, rz = 0) => boite(w, hh, e, x0 + x, y0 + y, z, c, 0, 0, rz);
  const t = e * 1.1;
  if (ch === '0') return [B(l / 2, h - t / 2, l - t, t), B(l / 2, t / 2, l - t, t), B(t / 2, h / 2, t, h), B(l - t / 2, h / 2, t, h)];
  if (ch === '2') return [B(l / 2, h - t / 2, l, t), B(l - t / 2, h * 0.75, t, h / 2), B(l / 2, h / 2, l, t), B(t / 2, h * 0.25, t, h / 2), B(l / 2, t / 2, l, t)];
  if (ch === '7') return [B(l / 2, h - t / 2, l, t), B(l * 0.62, h * 0.46, t, h * 0.98, -Math.atan2(l * 0.62, h))];
  return [];
}
const SECOURS = {
  // panneau « 2027 » sur 2 poteaux (4,2 × 3,4 m) ; ampoules du bord dans la partie « lumiere »
  na_panneau_2027: () => {
    const l = [cyl(0.09, 3.4, -1.9, 0, 0, '#7a5230'), cyl(0.09, 3.4, 1.9, 0, 0, '#7a5230'), boite(4.0, 1.5, 0.12, 0, 2.45, 0, '#141c3f'),
      boite(4.12, 0.08, 0.16, 0, 3.22, 0, '#f2c14e'), boite(4.12, 0.08, 0.16, 0, 1.68, 0, '#f2c14e')];
    const lc = 0.62, hc = 1.0, gap = 0.3, x0 = -(4 * lc + 3 * gap) / 2;
    // (le devant du panneau regarde vers -z : les chiffres sont tracés côté +z puis tournés d'un demi-tour, sinon on lirait « 7202 » à l'envers)
    [...'2027'].forEach((ch, i) => l.push(...chiffre(ch, x0 + i * (lc + gap), 1.95, lc, hc, 0.06, 0.09, '#f2c14e').map(g => g.rotateY(Math.PI))));
    const lum = [];
    for (let i = 0; i < 14; i++) { const x = -1.9 + i * (3.8 / 13); lum.push(boule(0.055, x, 3.32, -0.08, '#fff1a8'), boule(0.055, x, 1.58, -0.08, '#fff1a8')); }
    return { deco: fondre(l), lumiere: fondre(lum) };
  },
  // poteau de bois de 4,6 m avec son crochet doré (le fil part de y = 4,4)
  na_poteau_guirlande: () => ({ deco: fondre([cyl(0.075, 4.6, 0, 0, 0, '#7a5230'), boite(0.05, 0.05, 0.34, 0, 4.42, 0, '#d9a62b'), boule(0.06, 0, 4.62, 0, '#d9a62b')]), lumiere: null }),
  // ampoule ronde (blanche : la couleur vient du lot)
  na_ampoule: () => ({ deco: null, lumiere: boule(0.08, 0, 0, 0, '#ffffff') }),
  // lanterne ronde en papier : les 2 cadres en bois (deco) et le papier qui brille (lumiere, blanc : couleur du lot)
  na_lanterne_papier: () => ({
    deco: fondre([cyl(0.1, 0.05, 0, 0.2, 0, '#3a2a1a', 6), cyl(0.1, 0.05, 0, -0.25, 0, '#3a2a1a', 6), boite(0.015, 0.3, 0.015, 0, 0.38, 0, '#3a2a1a')]),
    lumiere: colorer(new THREE.SphereGeometry(0.225, 8, 5).scale(1, 0.88, 1), '#ffffff'),
  }),
  // caisse de 9 tubes de feux d'artifice (seulement décorative)
  na_lanceur: () => {
    const l = [boite(0.8, 0.45, 0.8, 0, 0.225, 0, '#c8935a'), boite(0.3, 0.3, 0.02, 0, 0.24, -0.41, '#ffd23f', 0, 0, Math.PI / 4)];
    const C = ['#ff4f9a', '#3fe0ff', '#9b5cff', '#5dff8a', '#ff5a5a', '#ffd23f', '#3f7bff', '#ff9a1f', '#ff4f9a'];
    for (let i = 0; i < 9; i++) l.push(cyl(0.1, 0.26, -0.24 + (i % 3) * 0.24, 0.45, -0.24 + Math.floor(i / 3) * 0.24, C[i], 6));
    return { deco: fondre(l), lumiere: null };
  },
  // plaque de 36 confettis posés au sol (Ø 1,6 m) : places tirées par un petit générateur LOCAL toujours le même
  na_confettis: () => {
    let g = 0x2027;
    const alea = () => { g = (Math.imul(g, 1664525) + 1013904223) >>> 0; return g / 4294967296; };
    const C = ['#ff4f9a', '#3fe0ff', '#ffd23f', '#7dff6a', '#9b5cff'], l = [];
    for (let i = 0; i < 36; i++) {
      const a = alea() * Math.PI * 2, r = Math.sqrt(alea()) * 0.78;
      l.push(colorer(new THREE.PlaneGeometry(i % 4 ? 0.07 : 0.03, i % 4 ? 0.11 : 0.3).rotateX(-Math.PI / 2).rotateY(alea() * Math.PI).translate(Math.cos(a) * r, 0.012 + i * 0.0004, Math.sin(a) * r), C[i % 5]));
    }
    return { deco: fondre(l), lumiere: null };
  },
  // stand de JUS PÉTILLANT (2,4 × 1,2 × 2,6 m) : table, auvent rayé, 3 carafes, gobelets, pancarte « JUS »
  na_stand_jus: () => {
    const l = [boite(2.4, 0.08, 1.0, 0, 0.95, 0, '#f3ecdc'), boite(2.4, 0.86, 0.05, 0, 0.5, -0.48, '#141c3f')];
    for (const [x, z] of [[-1.1, -0.42], [1.1, -0.42], [-1.1, 0.42], [1.1, 0.42]]) l.push(boite(0.07, 0.92, 0.07, x, 0.46, z, '#7a5230'));
    l.push(cyl(0.04, 2.6, -1.15, 0, 0.5, '#d9a62b'), cyl(0.04, 2.6, 1.15, 0, 0.5, '#d9a62b'));
    for (let i = 0; i < 8; i++) l.push(boite(0.31, 0.05, 1.3, -1.085 + i * 0.31, 2.35, -0.05, i % 2 ? '#141c3f' : '#ffd23f', 0.25));
    [['#ff9a1f', -0.6], ['#ff6fa8', 0], ['#7ddc5a', 0.6]].forEach(([c, x]) => { l.push(cyl(0.1, 0.28, x, 0.99, 0.1, c, 8), cyl(0.05, 0.06, x, 1.27, 0.1, '#e8f4ff', 8), boule(0.05, x + 0.07, 1.24, 0.04, '#fff6d8')); });
    for (let i = 0; i < 6; i++) l.push(cyl(0.04, 0.1, -0.95 + i * 0.38, 0.99, -0.28, i % 2 ? '#ff4f9a' : '#3fe0ff', 6, 0.03), boite(0.01, 0.16, 0.01, -0.95 + i * 0.38, 1.12, -0.28, '#ffffff', 0, 0, 0.2));
    l.push(boite(1.0, 0.42, 0.05, 0, 2.78, -0.62, '#141c3f'));
    // « JUS » en barres dorées (tracé côté +z puis tourné d'un demi-tour : il se lit depuis le devant du stand, côté -z)
    const e = 0.05, z = 0.66, y0 = 2.63, h = 0.3, jus = [];
    jus.push(boite(e, h, e, -0.22, y0 + h / 2, z, '#ffd23f'), boite(0.14, e, e, -0.27, y0 + e / 2, z, '#ffd23f'), boite(e, 0.1, e, -0.33, y0 + 0.07, z, '#ffd23f'));
    jus.push(boite(e, h, e, -0.08, y0 + h / 2, z, '#ffd23f'), boite(e, h, e, 0.08, y0 + h / 2, z, '#ffd23f'), boite(0.2, e, e, 0, y0 + e / 2, z, '#ffd23f'));
    jus.push(boite(0.18, e, e, 0.3, y0 + h - e / 2, z, '#ffd23f'), boite(0.18, e, e, 0.3, y0 + h / 2, z, '#ffd23f'), boite(0.18, e, e, 0.3, y0 + e / 2, z, '#ffd23f'),
      boite(e, h / 2, e, 0.21 + e / 2, y0 + h * 0.75, z, '#ffd23f'), boite(e, h / 2, e, 0.39 - e / 2, y0 + h * 0.25, z, '#ffd23f'));
    l.push(...jus.map(g => g.rotateY(Math.PI)));
    return { deco: fondre(l), lumiere: null };
  },
  // ruban frisé enroulé sur un poteau (même place que le poteau)
  na_serpentin: () => {
    const l = [];
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 6, y = 1.2 + i / 18 * 1.2;
      l.push(colorer(new THREE.PlaneGeometry(0.12, 0.1).translate(0, 0, 0.09).rotateY(-a).translate(0, y, 0), i % 2 ? '#ff4f9a' : '#3fe0ff'));
    }
    return { deco: fondre(l), lumiere: null };
  },
};
export const NOMS_DECOR_NOUVEL_AN = Object.freeze(Object.keys(SECOURS));

// ---------- Les places (calculées une fois par île et par qualité, sans aucun tirage) ----------
const PLACES = new WeakMap();
export function placementsNouvelAn(monde, qualite = 'haute', partie = false) {
  if (!PLAFONDS_DECOR[qualite]) qualite = 'haute';
  let parQ = PLACES.get(monde);
  if (!parQ) PLACES.set(monde, parQ = new Map());
  const cle = qualite + (partie ? ':partie' : '');
  if (!parQ.has(cle)) parQ.set(cle, calculerPlaces(monde, qualite, !!partie));
  return parQ.get(cle);
}

// Deux passages : 1) panneaux, lanceurs et stands de TOUS les lieux ; 2) guirlandes et confettis. Les places du 1er passage
// ne dépendent donc que de leurs propres nombres (en partie : DECOR_PARTIE, les mêmes pour toutes les qualités).
function calculerPlaces(monde, qualite, partie = false) {
  const cap = partie ? { ...PLAFONDS_DECOR[qualite], ...DECOR_PARTIE } : PLAFONDS_DECOR[qualite];
  const lieux = monde.lieux || [], routes = monde.routes || [], DEMI = monde.DEMI || 520;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  const mat = (x, y, z, ang, s = 1) => m4.compose(v.set(x, y, z), q.setFromAxisAngle(Y, ang), sc.set(s, s, s)).toArray(new Float32Array(16));
  const P = { panneaux: [], poteaux: [], ampoules: [[], [], []], lanternes: [], lanceurs: [], confettis: [], stands: [], serpentins: [] };

  // places à laisser libres : butin, coffres, champignons, fontaines (on les voit toujours bien)
  const CEL = 8, libres = new Map(), pris = new Map();
  const cle = (x, z) => Math.floor(x / CEL) * 4096 + Math.floor(z / CEL);
  const marquer = (M, x, z, r) => { const k = cle(x, z); if (!M.has(k)) M.set(k, []); M.get(k).push([x, z, r]); };
  for (const p of monde.pointsButin || []) marquer(libres, p.x, p.z, 1.3);
  for (const c of monde.coffres || []) marquer(libres, c.x, c.z, 2);
  for (const t of monde.trampolines || []) marquer(libres, t.x, t.z, 3);
  for (const s of monde.sources || []) marquer(libres, s.x, s.z, 3.2);
  const degage = (x, z, r) => {
    for (const M of [libres, pris]) for (let cx = Math.floor((x - 5) / CEL); cx <= Math.floor((x + 5) / CEL); cx++) for (let cz = Math.floor((z - 5) / CEL); cz <= Math.floor((z + 5) / CEL); cz++) {
      for (const [px, pz, pr] of M.get(cx * 4096 + cz) || []) if ((px - x) ** 2 + (pz - z) ** 2 < (pr + r) ** 2) return false;
    }
    return true;
  };
  const prendre = (x, z, r) => marquer(pris, x, z, r);
  const pente = (x, z) => Math.max(Math.abs(monde.hauteurTerrain(x + 1, z) - monde.hauteurTerrain(x - 1, z)), Math.abs(monde.hauteurTerrain(x, z + 1) - monde.hauteurTerrain(x, z - 1))) / 2;
  // une place au sol : renvoie la hauteur du sol, ou null (règles : pas dans l'eau ni sur la plage, pas trop en pente, pas
  // dans une maison, pas sur une route, pas devant une porte, rien de solide, loin du butin et du reste du décor)
  const sol = (x, z, { r, route, maison, porte, horsLieu = true, penteMax = 0.35 }) => {
    if (Math.abs(x) > DEMI * 0.95 || Math.abs(z) > DEMI * 0.95) return null;
    const h = monde.hauteurTerrain(x, z);
    if (!(h >= 1.4)) return null;
    if (pente(x, z) > penteMax) return null;
    if (horsLieu && monde.dansLieu(x, z, 0.5)) return null;
    if (!monde.libreDeMaison(x, z, maison) || monde.distanceRoute(x, z) <= route || monde.prochePorte(x, z, porte)) return null;
    if (monde.zoneLibre && !monde.zoneLibre(x, z, r)) return null;
    if (!degage(x, z, r)) return null;
    return h;
  };
  const versCentre = (l, x, z) => Math.atan2(-(l.x - x), -(l.z - z)); // (le modèle regarde vers −Z : il fait face au centre du lieu)

  // ordre des lieux (pour les plafonds « 8 panneaux » ou « 1 lieu sur 3 ») : par hachage de leur position, le même partout
  const ordre = lieux.map((l, i) => ({ l, i, h: hacherNouvelAn(dm(l.x), dm(l.z), 7) })).sort((a, b) => a.h - b.h || a.i - b.i);
  const avecPanneau = new Set(ordre.slice(0, cap.panneaux).map(o => o.i));
  const avecStand = new Set(ordre.slice(0, cap.stands).map(o => o.i));

  // ===== 1er passage : ce qui pourrait cacher un joueur (panneaux, lanceurs, stands) =====
  lieux.forEach((l, li) => {
    const R = l.rayon || 20;
    // ----- panneau « 2027 » au bord du lieu, tourné vers le centre -----
    let pan = null;
    if (avecPanneau.has(li)) {
      for (let k = 0; k < 32 && !pan; k++) {
        const a = H01(l.x, l.z, 100 + k) * Math.PI * 2, d = R + 3 + H01(l.x, l.z, 200 + k) * 4;
        const x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
        const h = sol(x, z, { r: 2.2, route: 4.6, maison: 2.5, porte: 5 });
        if (h == null) continue;
        pan = { x, z, h, ang: versCentre(l, x, z), lieu: li };
        P.panneaux.push({ ...pan, m: mat(x, h - 0.05, z, pan.ang) });
        prendre(x, z, 2.4);
      }
    }
    // ----- 2 lanceurs de feux près du panneau -----
    if (pan && cap.lanceurs) {
      const dx = Math.cos(pan.ang), dz = -Math.sin(pan.ang); // (droite du panneau)
      const fx = -Math.sin(pan.ang), fz = -Math.cos(pan.ang); // (devant du panneau, vers le centre du lieu)
      let n = 0;
      for (const [cote, av] of [[1, 1.2], [-1, 1.2], [1, 2.6], [-1, 2.6], [1, -1.2], [-1, -1.2]]) {
        if (n >= cap.lanceurs) break;
        const x = pan.x + dx * cote * 3.4 + fx * av, z = pan.z + dz * cote * 3.4 + fz * av;
        const h = sol(x, z, { r: 0.6, route: 3.8, maison: 1.5, porte: 3, horsLieu: false });
        if (h == null) continue;
        P.lanceurs.push({ x, z, lieu: li, m: mat(x, h - 0.03, z, pan.ang + (H01(x, z, 3) - 0.5) * 0.6) });
        prendre(x, z, 0.7);
        n++;
      }
    }
    // ----- stand de jus pétillant (1 lieu sur 3), au bord, tourné vers le centre -----
    if (avecStand.has(li)) {
      for (let k = 0; k < 32; k++) {
        const a = H01(l.x, l.z, 300 + k) * Math.PI * 2, d = R + 3.5 + H01(l.x, l.z, 400 + k) * 4;
        const x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
        const h = sol(x, z, { r: 1.7, route: 4.6, maison: 2, porte: 5, penteMax: 0.25 });
        if (h == null) continue;
        P.stands.push({ x, z, lieu: li, m: mat(x, h - 0.04, z, versCentre(l, x, z)) });
        prendre(x, z, 1.9);
        break;
      }
    }
  });
  // ===== 2e passage : ce qui ne cache personne (guirlandes, confettis), selon la qualité =====
  lieux.forEach((l, li) => {
    const R = l.rayon || 20;
    // ----- guirlandes : portées de 2 poteaux le long des routes qui partent du lieu (jamais en travers d'une route) -----
    const depart = routes.map(([ax, az, bx, bz]) => (Math.hypot(ax - l.x, az - l.z) < 1 ? [bx - ax, bz - az] : Math.hypot(bx - l.x, bz - l.z) < 1 ? [ax - bx, az - bz] : null)).filter(Boolean);
    let portees = 0;
    for (let tour = 0; tour < 6 && portees < cap.portees && depart.length; tour++) {
      for (let ri = 0; ri < depart.length && portees < cap.portees; ri++) {
        const [vx, vz] = depart[ri], long = Math.hypot(vx, vz);
        if (long < R + 30) continue;
        const ux = vx / long, uz = vz / long, nx = -uz, nz = ux;
        const s = R + 6 + tour * 11;
        if (s + 9 > Math.min(long - 24, R + 6 + 70)) continue;
        const cote = hacherNouvelAn(li, ri, tour) % 2 ? 1 : -1, w = 4.8;
        const A = [l.x + ux * s + nx * cote * w, l.z + uz * s + nz * cote * w], B = [A[0] + ux * 9, A[1] + uz * 9];
        const regle = { r: 0.45, route: 3.6, maison: 1.5, porte: 3 };
        const hA = sol(A[0], A[1], regle), hB = hA == null ? null : sol(B[0], B[1], regle);
        if (hA == null || hB == null || Math.abs(hA - hB) > 2.2) continue;
        if (monde.dansLieu(A[0], A[1], 2) || monde.dansLieu(B[0], B[1], 2)) continue;
        const angP = Math.atan2(-ux, -uz);
        const pi = portees; // (numéro de la portée dans son lieu : le plafond de triangles enlève les dernières d'abord)
        P.poteaux.push({ x: A[0], z: A[1], lieu: li, pi, m: mat(A[0], hA - 0.1, A[1], angP) }, { x: B[0], z: B[1], lieu: li, pi, m: mat(B[0], hB - 0.1, B[1], angP) });
        if (portees % 2 === 0) P.serpentins.push({ x: A[0], z: A[1], lieu: li, pi, m: mat(A[0], hA - 0.1, A[1], angP) });
        prendre(A[0], A[1], 0.6); prendre(B[0], B[1], 0.6);
        // ampoules sur une courbe pendante (chaînette approchée par une parabole), lanternes sous 3 d'entre elles
        const yA = hA - 0.1 + HAUT_FIL, yB = hB - 0.1 + HAUT_FIL, creux = 0.9;
        for (let i = 0; i < AMPOULES_PAR_PORTEE; i++) {
          const f = (i + 0.5) / AMPOULES_PAR_PORTEE;
          const x = A[0] + (B[0] - A[0]) * f, z = A[1] + (B[1] - A[1]) * f, y = yA + (yB - yA) * f - creux * 4 * f * (1 - f);
          P.ampoules[i % 3].push({ x, z, lieu: li, pi, m: mat(x, y - 0.1, z, 0) });
          if (LANTERNES.includes(i)) P.lanternes.push({ x, z, lieu: li, pi, c: LANTERNES.indexOf(i) % 3, m: mat(x, y - 0.55, z, angP + H01(x, z, 5) * 0.8) });
        }
        portees++;
      }
    }
    // ----- confettis sur le sol libre du lieu -----
    let nc = 0;
    for (let k = 0; k < cap.confettis * 4 && nc < cap.confettis; k++) {
      const a = H01(l.x, l.z, 500 + k) * Math.PI * 2, d = Math.sqrt(H01(l.x, l.z, 600 + k)) * R * 0.92;
      const x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
      const h = sol(x, z, { r: 0.85, route: 4.0, maison: 0.8, porte: 2.5, horsLieu: false, penteMax: 0.2 });
      if (h == null) continue;
      P.confettis.push({ x, z, lieu: li, n: nc, m: mat(x, h, z, H01(x, z, 9) * Math.PI * 2) });
      prendre(x, z, 0.85);
      nc++;
    }
  });
  return P;
}

// ---------- Instances « tassées » : seules celles à moins de 260 m de la caméra sont envoyées à la carte graphique ----------
class Lot {
  constructor(nom, geo, mat) { this.nom = nom; this.geo = geo; this.mat = mat; this.items = []; this.mesh = null; }
  ajouter(x, z, m) { this.items.push({ x, z, m }); }
  construire(groupe) {
    const im = new THREE.InstancedMesh(this.geo, this.mat, Math.max(1, this.items.length));
    im.name = 'nouvel_an:' + this.nom; im.count = 0; im.visible = false;
    im.frustumCulled = false; im.castShadow = false; im.receiveShadow = !this.mat.isMeshBasicMaterial;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    groupe.add(im);
    this.mesh = im;
    return this;
  }
  tasser(cx, cz) {
    const im = this.mesh;
    if (!im) return;
    const a = im.instanceMatrix.array, d2 = DISTANCE * DISTANCE;
    let n = 0;
    for (const it of this.items) {
      const dx = it.x - cx, dz = it.z - cz;
      if (dx * dx + dz * dz > d2) continue;
      a.set(it.m, n * 16); n++;
    }
    im.count = n; im.visible = n > 0;
    im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, Math.max(16, n * 16));
    im.instanceMatrix.needsUpdate = true;
  }
  get triangles() { return (this.geo.index ? this.geo.index.count : this.geo.attributes.position.count) / 3; }
  liberer() { if (this.mesh) { this.mesh.removeFromParent(); this.mesh.dispose(); this.mesh = null; } }
}

// ---------- Matériaux ----------
const U_TEMPS = { value: 0 }, U_SOIR = { value: 0 };
function materiauDeco(physique) {
  const o = { vertexColors: true, color: '#ffffff' };
  return physique ? new THREE.MeshStandardMaterial({ ...o, roughness: 0.6, metalness: 0.05, envMapIntensity: 0.7 }) : new THREE.MeshLambertMaterial(o);
}
// Ampoules, lanternes, bord du panneau : plus fortes le soir et pendant les feux, scintillement DOUX (chacune à son rythme,
// tiré de sa position : aucun tirage), jamais de clignotement rapide
function materiauLumiere(teinte = '#ffffff') {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, color: teinte, toneMapped: false });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTempsNA = U_TEMPS; sh.uniforms.uSoirNA = U_SOIR;
    sh.vertexShader = 'varying vec3 vPosNA;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 pNA = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        pNA = instanceMatrix * pNA;
        #endif
        vPosNA = (modelMatrix * pNA).xyz;
      }`);
    sh.fragmentShader = 'uniform float uTempsNA; uniform float uSoirNA; varying vec3 vPosNA;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        float ph = fract(dot(floor(vPosNA * 2.0), vec3(0.1731, 0.2417, 0.3113)));
        float sc = 0.5 + 0.5 * sin(uTempsNA * 1.3 + ph * 6.2832);
        diffuseColor.rgb *= mix(0.9, 1.9, uSoirNA) * mix(1.0, 0.7 + 0.45 * sc, 0.2 + 0.5 * uSoirNA);
      }`);
  };
  m.customProgramCacheKey = () => 'nouvel-an-lumiere';
  return m;
}

// ---------- L'état (une seule île à la fois) ----------
let etat = null;
const CAM = new THREE.Vector3();

export function appliquerDecorNouvelAn({ scene, monde, qualite = 'haute', partie = false } = {}) {
  if (!scene || !monde || typeof monde.hauteurTerrain !== 'function') return Promise.resolve(null);
  // jamais sur une carte de mode : seulement l'île de la saison
  if ((monde.carte && monde.carte !== 'ile') || monde.carteFinie) { retirerDecorNouvelAn(); return Promise.resolve(null); }
  if (!PLAFONDS_DECOR[qualite]) qualite = 'haute';
  partie = !!partie;
  if (etat && etat.monde === monde && etat.qualite === qualite && etat.scene === scene && etat.partie === partie) return etat.pret;
  retirerDecorNouvelAn();
  const e = etat = { monde, scene, qualite, partie, groupe: new THREE.Group(), lots: [], geos: [], mats: [], P: null, vrai: false, tasseT: -1e9, sale: true, sentinelle: null };
  e.groupe.name = 'nouvel_an:decor';
  e.pret = chargerDecorNouvelAn().then(() => {
    if (etat !== e) return null; // (retiré pendant le chargement)
    try { construire(e); } catch (err) { console.warn('Nouvel An 2027 : décor pas posé', err); }
    if (etat !== e) return null;
    scene.add(e.groupe);
    return etatDecorNouvelAn();
  });
  return e.pret;
}

function construire(e) {
  e.P = placementsNouvelAn(e.monde, e.qualite, e.partie);
  const physique = e.qualite !== 'basse';
  const deco = materiauDeco(physique);
  e.mats.push(deco);
  const geos = new Map(); // nom → { deco, lumiere }
  const formes = nom => {
    if (!geos.has(nom)) {
      const f = depuisFichier(nom) || SECOURS[nom]();
      if (f.vrai) e.vrai = true;
      geos.set(nom, f);
      for (const g of [f.deco, f.lumiere]) if (g) { g.computeBoundingSphere(); e.geos.push(g); }
    }
    return geos.get(nom);
  };
  const lumieres = new Map();
  const lumiere = teinte => { if (!lumieres.has(teinte)) { const m = materiauLumiere(teinte); lumieres.set(teinte, m); e.mats.push(m); } return lumieres.get(teinte); };
  const lots = new Map();
  const lot = (cle, geo, m) => { if (!geo) return null; if (!lots.has(cle)) lots.set(cle, new Lot(cle, geo, m)); return lots.get(cle); };
  const poser = (nom, liste, { teinte = null, teinterFichier = false } = {}) => {
    const f = formes(nom);
    // la teinte colore la partie qui brille : toujours pour les formes de secours (blanches) ; pour le fichier, seulement les
    // ampoules et les lanternes (papier gris / ampoule pâle dans le .glb : la couleur de la guirlande vient du lot)
    const t = f.vrai && !teinterFichier ? '#ffffff' : teinte || '#ffffff';
    const ld = lot(nom, f.deco, deco), ll = lot(nom + '_lumiere' + (t === '#ffffff' ? '' : ':' + t), f.lumiere, lumiere(t));
    for (const p of liste) { if (ld) ld.ajouter(p.x, p.z, p.m); if (ll) ll.ajouter(p.x, p.z, p.m); }
  };
  // plafond de triangles (les nombres du plan le dépassent) : on enlève d'abord des confettis (jusqu'au quart), puis 2 lanternes
  // sur 3, puis les lanceurs (chaque fois, la place gagnée rend des confettis), puis le reste des confettis, les lanternes, et
  // enfin des portées de guirlandes entières (les dernières de chaque lieu d'abord : les lieux gardent leur première portée
  // le plus longtemps possible). En partie, les lanceurs (comme les panneaux) ne sont JAMAIS enlevés : mêmes pour tous.
  const P = { ...e.P, ampoules: e.P.ampoules.map(l => l.slice()), confettis: e.P.confettis.slice(), lanternes: e.P.lanternes.slice(), lanceurs: e.P.lanceurs.slice(), poteaux: e.P.poteaux.slice(), serpentins: e.P.serpentins.slice() };
  const tri = nom => { const f = formes(nom); return [f.deco, f.lumiere].reduce((s, g) => s + (g ? (g.index ? g.index.count : g.attributes.position.count) / 3 : 0), 0); };
  const total = () => P.panneaux.length * tri('na_panneau_2027') + P.poteaux.length * tri('na_poteau_guirlande') + P.ampoules.reduce((s, l) => s + l.length, 0) * tri('na_ampoule')
    + P.lanternes.length * tri('na_lanterne_papier') + P.lanceurs.length * tri('na_lanceur') + P.confettis.length * tri('na_confettis')
    + P.stands.length * tri('na_stand_jus') + P.serpentins.length * tri('na_serpentin');
  const cap = PLAFONDS_DECOR[e.qualite].triangles;
  e.coupes = [];
  const capC = PLAFONDS_DECOR[e.qualite].confettis, minC = Math.ceil(capC / 4);
  let nC = capC;
  const garderConfettis = n => { nC = n; P.confettis = e.P.confettis.filter(c => c.n < n); };
  const rendre = () => { while (nC < capC) { garderConfettis(nC + 1); if (total() > cap) { garderConfettis(nC - 1); break; } } };
  while (total() > cap && nC > minC) garderConfettis(nC - 1);
  if (total() > cap) { e.coupes.push('lanternes'); P.lanternes = e.P.lanternes.filter((x, i) => i % 3 === 1); rendre(); }
  if (total() > cap && !e.partie) { e.coupes.push('lanceurs'); P.lanceurs = []; rendre(); }
  while (total() > cap && nC > 0) garderConfettis(nC - 1);
  if (total() > cap) { e.coupes.push('lanternes'); P.lanternes = []; rendre(); }
  if (total() > cap) {
    e.coupes.push('guirlandes');
    const cle = p => p.lieu * 1000 + p.pi;
    const ids = [...new Set(e.P.poteaux.map(cle))].sort((a, b) => (a % 1000) - (b % 1000) || a - b);
    const avant = { poteaux: P.poteaux, ampoules: P.ampoules, lanternes: P.lanternes, serpentins: P.serpentins };
    for (let k = ids.length - 1; k >= 0 && total() > cap; k--) {
      const garde = new Set(ids.slice(0, k)), ok = p => garde.has(cle(p));
      P.poteaux = avant.poteaux.filter(ok); P.ampoules = avant.ampoules.map(l => l.filter(ok));
      P.lanternes = avant.lanternes.filter(ok); P.serpentins = avant.serpentins.filter(ok);
    }
    rendre();
  }
  if (P.confettis.length < e.P.confettis.length) e.coupes.unshift('confettis');
  e.trianglesTotal = Math.round(total());
  e.pose = { panneaux: P.panneaux.length, poteaux: P.poteaux.length, ampoules: P.ampoules.reduce((s, l) => s + l.length, 0), lanternes: P.lanternes.length,
    lanceurs: P.lanceurs.length, confettis: P.confettis.length, stands: P.stands.length, serpentins: P.serpentins.length };

  poser('na_panneau_2027', P.panneaux, { teinte: '#fff1a8' });
  poser('na_poteau_guirlande', P.poteaux);
  P.ampoules.forEach((l, i) => poser('na_ampoule', l, { teinte: COULEURS_AMPOULES[i], teinterFichier: true }));
  for (let c = 0; c < 3; c++) poser('na_lanterne_papier', P.lanternes.filter(x => x.c === c), { teinte: COULEURS_LANTERNES[c], teinterFichier: true });
  poser('na_lanceur', P.lanceurs);
  poser('na_confettis', P.confettis);
  poser('na_stand_jus', P.stands);
  poser('na_serpentin', P.serpentins);
  for (const l of lots.values()) if (l.items.length) e.lots.push(l.construire(e.groupe));
  // « sentinelle » : un objet vide toujours dessiné, qui donne la VRAIE caméra du rendu (pour ranger les instances proches)
  const sent = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)).setDrawRange(0, 0),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  sent.name = 'nouvel_an:sentinelle'; sent.frustumCulled = false; sent.renderOrder = -10;
  sent.onBeforeRender = (renderer, scene, camera) => { if (etat !== e) return; camera.getWorldPosition(CAM); ranger(e, CAM.x, CAM.z); };
  e.groupe.add(sent);
  e.sentinelle = sent;
}
function ranger(e, cx, cz, force = false) {
  const now = performance.now();
  if (!force && !e.sale && now - e.tasseT < 200) return;
  e.sale = false; e.tasseT = now;
  for (const l of e.lots) l.tasser(cx, cz);
}

export function retirerDecorNouvelAn() {
  const e = etat;
  if (!e) return;
  etat = null;
  for (const l of e.lots) l.liberer();
  e.groupe.removeFromParent();
  if (e.sentinelle) { e.sentinelle.geometry.dispose(); e.sentinelle.material.dispose(); }
  for (const g of e.geos) g.dispose();
  for (const m of e.mats) m.dispose();
  e.lots = []; e.geos = []; e.mats = [];
}

// Chaque image (nouvel_an_accueil.js) : t = heure du serveur (le scintillement est le même pour tout le monde),
// soir = 0 (jour) à 1 (nuit) : plus brillant le soir et pendant les feux
let dernierT = null;
export function majDecorNouvelAn(camera, t, soir = 0) {
  const e = etat;
  U_SOIR.value = Math.max(0, Math.min(1, Number(soir) || 0));
  if (Number.isFinite(t)) U_TEMPS.value = t % 3600;
  else { const n = performance.now() / 1000; U_TEMPS.value = (U_TEMPS.value + (dernierT === null ? 0 : Math.min(0.25, n - dernierT))) % 3600; dernierT = n; }
  if (e && camera && camera.isObject3D && e.lots.length) { camera.getWorldPosition(CAM); ranger(e, CAM.x, CAM.z); }
}

export function etatDecorNouvelAn() {
  const e = etat;
  const fichier = { charge, echec, secours: forcerSecours || !charge, fichier: FICHIER, noeuds: BIBLIO.size };
  if (!e) return { pose: false, partie: false, ...fichier };
  const dessines = e.lots.reduce((s, l) => s + (l.mesh ? l.mesh.count * l.triangles : 0), 0);
  return {
    pose: !!e.P, qualite: e.qualite, partie: e.partie, ...fichier, vraisModeles: e.vrai, objets: e.pose || null, coupes: e.coupes || [],
    triangles: e.trianglesTotal || 0, trianglesDessines: Math.round(dessines), plafond: PLAFONDS_DECOR[e.qualite].triangles,
    lots: e.lots.map(l => ({ nom: l.nom, total: l.items.length, dessines: l.mesh ? l.mesh.count : 0 })),
    geometries: e.geos.length, materiaux: e.mats.length, soir: U_SOIR.value,
  };
}
