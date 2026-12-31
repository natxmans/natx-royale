// L'île : terrain avec zones (prairie, neige, désert), rivière, lac, lieux variés,
// maisons détaillées, végétation + toute la physique (collisions, rayons pour les tirs).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hasard, creerBruit, borner } from './outils.js';
import { construireLieu, construireSecrets, rampe } from './lieux.js';
import { modeleBlender } from './armes.js';
import { modeleGlb, geometrieGlb, objetLivre, partiesGlb, aModele, INTEGRATION } from './modeles.js';
import { COLLAB_ACTIVE, indicesDuMoment } from './saison.js';
import { materiauSol, materiauRocher, materiauTronc, patcherFeuillage, patcherHerbe, patcherMaisons, creerHerbeProche, HERBE, FORET, CHEMIN, SABLE, NEIGE, ROCHE, UNI } from './realisme.js';

// Poids des textures du sol (realisme.js) : on glisse vers la couche i avec la force k (comme Color.lerp pour les couleurs)
const versPoids = (w, i, k) => { if (k <= 0) return; for (let j = 0; j < 7; j++) w[j] *= 1 - k; w[i] += k; };

// Version abîmée (plus sombre) d'un matériau de construction Blender
const matsAbimes = new Map();
function materiauAbime(m) {
  if (!matsAbimes.has(m)) { const a = m.clone(); a.color.multiplyScalar(0.62); matsAbimes.set(m, a); }
  return matsAbimes.get(m);
}

// Saison 2 : l'île est 2× plus large et 2× plus longue (4× la surface). ECHELLE multiplie les distances,
// SURFACE les nombres d'objets (arbres, coffres, butins…), pour garder la même densité qu'avant.
export const ECHELLE = 2;
export const SURFACE = ECHELLE * ECHELLE;
export const DEMI = 260 * ECHELLE;  // l'île va de -520 à +520
const N = 208 * ECHELLE + 1;         // points de la grille du terrain
const PAS = (DEMI * 2) / (N - 1);    // 2,5 m entre deux points (comme avant)
// Le décor est rangé par blocs : un bloc hors de la vue (ou trop loin pour l'herbe) n'est pas dessiné du tout
const BLOC = 208;
const NB_BLOCS = Math.ceil((DEMI * 2) / BLOC);
const blocDe = (x, z) => Math.min(NB_BLOCS - 1, Math.max(0, Math.floor((x + DEMI) / BLOC))) + Math.min(NB_BLOCS - 1, Math.max(0, Math.floor((z + DEMI) / BLOC))) * NB_BLOCS;
// Des instances (arbres, rochers, herbe…) rangées par bloc : un InstancedMesh par bloc, avec sa propre sphère englobante
class Lots {
  // loin = { geo, mat, d } : au-delà de d mètres, le bloc est dessiné avec une forme plus simple (mêmes instances)
  constructor(geo, mat, { ombres = false, recoit = true, distance = Infinity, loin = null } = {}) {
    this.geo = geo; this.mat = mat; this.ombres = ombres; this.recoit = recoit; this.distance = distance; this.loin = loin;
    this.blocs = new Map(); this.meshes = new Map();
  }
  ajouter(x, z, m4, couleur = null) {
    const b = blocDe(x, z);
    let l = this.blocs.get(b);
    if (!l) this.blocs.set(b, l = []);
    // (couleur > 1 possible pour la déco de la saison 2, qui éclaircit les couleurs du modèle : gardée telle quelle)
    l.push([m4.toArray(), !couleur ? null : couleur.r > 1 || couleur.g > 1 || couleur.b > 1 ? [couleur.r, couleur.g, couleur.b] : couleur.getHex()]);
    return { bloc: b, i: l.length - 1 };
  }
  construire(groupe, distants) {
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    for (const [b, l] of this.blocs) {
      const im = new THREE.InstancedMesh(this.geo, this.mat, l.length);
      l.forEach(([m, col], i) => { im.setMatrixAt(i, m4.fromArray(m)); if (col !== null) im.setColorAt(i, typeof col === 'number' ? c.setHex(col) : c.setRGB(col[0], col[1], col[2])); });
      im.castShadow = this.ombres; im.receiveShadow = this.recoit;
      im.computeBoundingSphere();
      groupe.add(im);
      this.meshes.set(b, im);
      const cx = -DEMI + ((b % NB_BLOCS) + 0.5) * BLOC, cz = -DEMI + (Math.floor(b / NB_BLOCS) + 0.5) * BLOC;
      if (this.distance < Infinity && distants && !this.loin) distants.push({ mesh: im, x: cx, z: cz, d: this.distance + BLOC * 0.71 });
      if (this.loin && distants) {
        // copie qui partage les matrices et les couleurs : un arbre coupé disparaît des deux
        const il = new THREE.InstancedMesh(this.loin.geo, this.loin.mat, l.length);
        il.instanceMatrix = im.instanceMatrix; il.instanceColor = im.instanceColor;
        il.castShadow = false; il.receiveShadow = this.recoit;
        il.computeBoundingSphere();
        groupe.add(il);
        distants.push({ mesh: im, x: cx, z: cz, d: this.loin.d + BLOC * 0.5 });
        // (avec une distance d'affichage, la forme simple n'est pas dessinée au-delà non plus)
        distants.push({ mesh: il, x: cx, z: cz, d: this.loin.d + BLOC * 0.5, loin: true, ombres: this.ombres, max: this.distance < Infinity ? this.distance + BLOC * 0.71 : Infinity });
      }
    }
    this.blocs.clear();
    return this;
  }
  mesh(ref) { return ref ? this.meshes.get(ref.bloc) : null; }
}

// ---------- Déco de la saison 2 (modeles/deco_saison2_v001.glb) : seulement le DESSIN ----------
// Les arbres, rochers, buissons, l'herbe et les fleurs gardent leurs places, tailles, tirages et collisions : seule la
// forme dessinée change. La variante (a ou b) est choisie par un hachage des coordonnées, jamais par this.rng.
// Si le fichier n'est pas (encore) chargé, formesS2() renvoie null et l'ancienne déco est dessinée.
const hacher = (x, z, k = 0) => {
  let h = Math.imul(Math.round(x * 8) | 0, 73856093) ^ Math.imul(Math.round(z * 8) | 0, 19349663) ^ Math.imul(k + 7, 83492791);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
  return (h >>> 0) / 4294967296; // entre 0 et 1, le même chez tout le monde
};
// Copie indexée des triangles gardés (garder(nomMatériau, r, v, b, y) avec la couleur et la hauteur moyennes du triangle)
function extraireS2(parties, garder = () => true) {
  const pos = [], nor = [], col = [], idx = [];
  let double = false, sansNormales = false;
  for (const p of parties) {
    const g = p.geometrie, P = g.attributes.position, No = g.attributes.normal, C = g.attributes.color, I = g.index;
    if (!No) sansNormales = true;
    const nt = (I ? I.count : P.count) / 3, renum = new Map();
    const sommet = i => {
      let j = renum.get(i);
      if (j === undefined) {
        j = pos.length / 3; renum.set(i, j);
        pos.push(P.getX(i), P.getY(i), P.getZ(i));
        nor.push(No ? No.getX(i) : 0, No ? No.getY(i) : 1, No ? No.getZ(i) : 0);
        col.push(C ? C.getX(i) : 1, C ? C.getY(i) : 1, C ? C.getZ(i) : 1);
      }
      return j;
    };
    for (let t = 0; t < nt; t++) {
      const a = I ? I.getX(t * 3) : t * 3, b = I ? I.getX(t * 3 + 1) : t * 3 + 1, c = I ? I.getX(t * 3 + 2) : t * 3 + 2;
      const moy = k => (C ? ([C.getX, C.getY, C.getZ][k].call(C, a) + [C.getX, C.getY, C.getZ][k].call(C, b) + [C.getX, C.getY, C.getZ][k].call(C, c)) / 3 : 1);
      if (!garder(p.nom, moy(0), moy(1), moy(2), (P.getY(a) + P.getY(b) + P.getY(c)) / 3)) continue;
      if (p.materiau && p.materiau.side === THREE.DoubleSide) double = true;
      idx.push(sommet(a), sommet(b), sommet(c));
    }
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  if (sansNormales) g.computeVertexNormals();
  g.computeBoundingBox(); g.computeBoundingSphere();
  g.userData.double = double;
  return g;
}
// couleur moyenne des sommets [r, v, b] (couleurs linéaires)
function couleurMoyenneS2(g) {
  const C = g.attributes.color, m = [0, 0, 0];
  for (let i = 0; i < C.count; i++) { m[0] += C.getX(i); m[1] += C.getY(i); m[2] += C.getZ(i); }
  return m.map(x => x / Math.max(1, C.count));
}
// forme simple du code (icosaèdre, dodécaèdre…) avec une couleur unie, pour les objets lointains
// Une seule forme (position, normale, couleur) faite de plusieurs : pour dessiner un arbre lointain en un seul appel
function fusionS2(...gs) {
  const L = gs.map(g => (g.index ? g.toNonIndexed() : g)), out = new THREE.BufferGeometry();
  for (const nom of ['position', 'normal', 'color']) {
    const a = new Float32Array(L.reduce((s, g) => s + g.attributes[nom].count * 3, 0));
    let o = 0;
    for (const g of L) { const src = g.attributes[nom]; for (let i = 0; i < src.count; i++) { a[o++] = src.getX(i); a[o++] = src.getY(i); a[o++] = src.getZ(i); } }
    out.setAttribute(nom, new THREE.BufferAttribute(a, 3));
  }
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}
function uniS2(g, couleur, matrice = null) {
  const s = (g.index ? g.toNonIndexed() : g.clone());
  s.deleteAttribute('uv');
  if (matrice) s.applyMatrix4(matrice);
  const n = s.attributes.position.count, cc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cc.set(couleur, i * 3);
  s.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  return s;
}
// Teinte d'une instance de la saison 2 : les couleurs par sommet du modèle (moyenne « moy ») sont rapprochées de la
// couleur que l'objet avait avant (« voulu », mêmes choix au hasard qu'avant) ; garde = part des couleurs du modèle gardée
const teinteS2 = (c, voulu, moy, garde) => c.setRGB(
  borner(Math.pow(borner(voulu[0] / Math.max(moy[0], 1e-3), 0.05, 20), 1 - garde), 0.25, 8),
  borner(Math.pow(borner(voulu[1] / Math.max(moy[1], 1e-3), 0.05, 20), 1 - garde), 0.25, 8),
  borner(Math.pow(borner(voulu[2] / Math.max(moy[2], 1e-3), 0.05, 20), 1 - garde), 0.25, 8));
// Neige des sapins enneigés : le modèle la colore en gris-vert, on la remet blanche et on ravive le vert des aiguilles
// (copie en mémoire seulement, le .glb ne change pas)
function blanchirNeigeS2(g) {
  const C = g.attributes.color;
  for (let i = 0; i < C.count; i++) {
    const r = C.getX(i), v = C.getY(i), b = C.getZ(i), mx = Math.max(r, v, b), mn = Math.min(r, v, b);
    if (mx > 0.09 && (mx - mn) / mx < 0.3) C.setXYZ(i, r + (0.8 - r) * 0.85, v + (0.84 - v) * 0.85, b + (0.9 - b) * 0.85);
    else if (v >= r && v >= b) C.setXYZ(i, r * 1.08, v * 1.65, b * 0.85); // (aiguilles : du vert des sapins, pas gris-bleu)
  }
}
// Les arbres entiers de la saison 2, par espèce du jeu (variantes a / b)
const ARBRES_S2 = { feuillu: ['arbre_feuillu_a', 'arbre_feuillu_b'], sapin: ['arbre_sapin_a', 'arbre_sapin_b'], sapinNeige: ['arbre_sapin_neige_a', 'arbre_sapin_neige_b'], palmier: ['arbre_palmier_a', 'arbre_palmier_b'], cactus: ['arbre_cactus_a'] };
// Objets du « Grand Réveil » (l'île vient de remonter de la mer) : aucun ne bloque, aucun ne compte dans le jeu
const REVEIL_S2 = ['deco_coquillage_a', 'deco_coquillage_b', 'deco_etoile_mer', 'deco_algues', 'deco_laisse_mer', 'deco_corail_a', 'deco_corail_b', 'deco_ancre', 'deco_epave_barque', 'deco_bouee_a', 'deco_bouee_b', 'deco_lanterne_a', 'deco_lanterne_b', 'deco_bois_flotte'];
const GRANDS_S2 = new Set(['deco_ancre', 'deco_epave_barque', 'deco_lanterne_b', 'deco_bois_flotte', 'deco_laisse_mer']); // (vus de plus loin)
const OMBRES_S2 = new Set(['deco_ancre', 'deco_epave_barque', 'deco_lanterne_b', 'deco_bois_flotte']); // (font une ombre)
let FORMES_S2 = null;
// Prépare (une seule fois) les formes de la saison 2 pour les InstancedMesh ; null si le fichier n'est pas chargé
function formesS2() {
  if (!INTEGRATION.decoS2) return null;
  if (FORMES_S2) return FORMES_S2;
  const F = { arbres: {}, especes: {}, rochers: [], buissons: {}, herbe: {}, fleurs: [], reveil: {} };
  // feuillage = matériau « deux faces » (aiguilles, palmes) ou triangle vert assez haut ; le reste = bois (tronc,
  // branches, racines). Les racines et la mousse du pied sont vertes elles aussi : un triangle vert « une face » à moins
  // de 2 m du sol reste du bois (sinon de grandes lames vertes au pied du tronc, qui bougent avec le vent du feuillage).
  // (couronnes des feuillus : à partir de 2,5 m environ ; aiguilles des sapins : toutes « deux faces »)
  const vert = (n, r, v, b, y = 9) => n === 'deco_s2_double' || (y >= 2 && v > r * 1.12 && v > b * 1.05);
  const bois = (n, r, v, b, y) => !vert(n, r, v, b, y);
  for (const [esp, noms] of Object.entries(ARBRES_S2)) {
    for (const nom of noms) {
      const pc = partiesGlb('s2:' + nom), pl = partiesGlb('s2:' + nom + '_loin');
      if (!pc) continue;
      const couper = p => (!p ? null : esp === 'cactus' ? { bois: null, feuilles: extraireS2(p) } : { bois: extraireS2(p, bois), feuilles: extraireS2(p, vert) });
      const complet = couper(pc), leger = couper(pl) || complet;
      if (!complet.feuilles || !leger.feuilles) continue;
      if (esp === 'sapinNeige') { blanchirNeigeS2(complet.feuilles); if (leger !== complet) blanchirNeigeS2(leger.feuilles); }
      const bb = complet.feuilles.boundingBox;
      F.arbres[nom] = {
        nom, espece: esp, complet, leger, double: complet.feuilles.userData.double,
        centreY: Math.round((bb.min.y + (bb.max.y - bb.min.y) * (esp === 'sapin' || esp === 'sapinNeige' ? 0.42 : 0.5)) * 100) / 100,
        moyBois: complet.bois ? couleurMoyenneS2(complet.bois) : null, moyFeuilles: couleurMoyenneS2(complet.feuilles),
      };
      (F.especes[esp] = F.especes[esp] || []).push(nom);
    }
  }
  // rochers (même repère que inst_rocher_N) : au loin, un dodécaèdre de la couleur moyenne
  for (const nom of ['rocher_a', 'rocher_b', 'rocher_c']) {
    const p = partiesGlb('s2:' + nom), g = p && extraireS2(p);
    if (!g) continue;
    const moy = couleurMoyenneS2(g);
    F.rochers.push({ geo: g, moy, loin: uniS2(new THREE.DodecahedronGeometry(1, 0), moy, new THREE.Matrix4().makeScale(1, 0.76, 0.86).setPosition(0, 0.14, 0)) });
  }
  // buissons : a dans la prairie, b (sec) dans le désert ; au loin, un icosaèdre de la couleur moyenne
  for (const [cle, nom] of [['prairie', 'buisson_a'], ['desert', 'buisson_b']]) {
    const p = partiesGlb('s2:' + nom), g = p && extraireS2(p);
    if (!g) continue;
    const moy = couleurMoyenneS2(g), bb = g.boundingBox;
    F.buissons[cle] = { geo: g, moy, loin: uniS2(new THREE.IcosahedronGeometry(1, 0), moy, new THREE.Matrix4().makeScale((bb.max.x - bb.min.x) / 2, (bb.max.y - bb.min.y) / 2, (bb.max.z - bb.min.z) / 2).setPosition(0, (bb.max.y + bb.min.y) / 2, 0)) };
  }
  // touffes d'herbe (a : prairie, b : herbe sèche des dunes) ; normales vers le ciel (éclairées comme le sol)
  for (const [cle, nom] of [['a', 'herbe_touffe_a'], ['b', 'herbe_touffe_b']]) {
    const p = partiesGlb('s2:' + nom), g = p && extraireS2(p);
    if (!g) continue;
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    F.herbe[cle] = { geo: g, moy: couleurMoyenneS2(g) };
  }
  // fleurs : la tige garde sa couleur ; les pétales passent en gris clair (la couleur vient de l'instance, comme avant)
  for (const nom of ['fleur_a', 'fleur_b']) {
    const p = partiesGlb('s2:' + nom);
    if (!p) continue;
    const tige = extraireS2(p, n => n !== 'deco_s2_double'), petales = extraireS2(p, n => n === 'deco_s2_double');
    if (!petales) continue;
    const C = petales.attributes.color, lum = i => 0.2126 * C.getX(i) + 0.7152 * C.getY(i) + 0.0722 * C.getZ(i);
    let m = 0; for (let i = 0; i < C.count; i++) m += lum(i);
    const k = 0.8 / Math.max(1e-3, m / C.count);
    for (let i = 0; i < C.count; i++) { const l = Math.min(1.2, lum(i) * k); C.setXYZ(i, l, l, l); }
    F.fleurs.push({ tige, petales });
  }
  // objets du réveil : un groupe par matériau (une face, deux faces, lumière)
  for (const nom of REVEIL_S2) {
    const p = partiesGlb('s2:' + nom);
    if (!p) continue;
    const geos = [], sortes = [];
    for (const q of p) {
      const g = extraireS2([q]);
      if (!g) continue;
      geos.push(g); sortes.push(/^lumiere/.test(q.nom) ? 'lumiere' : q.materiau && q.materiau.side === THREE.DoubleSide ? 'double' : 'simple');
    }
    const geo = geos.length > 1 ? mergeGeometries(geos, true) : geos[0];
    if (geo) { geo.computeBoundingBox(); geo.computeBoundingSphere(); F.reveil[nom] = { geo, sortes: geos.length > 1 ? sortes : [sortes[0]] }; }
  }
  FORMES_S2 = F;
  return F;
}
// Vent sur un arbre entier de la saison 2 : bois et feuillage bougent ensemble, le pied reste fixe, le haut bouge le plus
function ventS2(m, uVent) {
  const avant = m.onBeforeCompile, cle = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    avant.call(m, sh, r);
    sh.uniforms.uVent = uVent;
    sh.vertexShader = 'uniform float uVent;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      float phS2 = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.11;
      float kS2 = max(position.y - 0.8, 0.0) / 5.5; kS2 *= kS2;
      transformed.x += sin(uVent * 1.3 + phS2) * 0.16 * kS2;
      transformed.z += cos(uVent * 1.05 + phS2) * 0.12 * kS2;
      #endif`);
  };
  m.customProgramCacheKey = () => cle.call(m) + '-ventS2';
  return m;
}
// Écorce sur les troncs de la saison 2 (en mètres, pas en hauteur 0 à 1) : motif moins tassé en hauteur
function ecorceS2(m) {
  const avant = m.onBeforeCompile, cle = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => { avant.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace('vLocE.y * 3.0', 'vLocE.y * 0.85'); };
  m.customProgramCacheKey = () => cle.call(m) + '-s2';
  return m;
}
export const CASE = 4;               // taille d'une case de construction
const CH = 8;                        // taille d'une cellule de la grille de collision

// Les lieux (tous inventés)
// (saison 2 : 17 lieux ; l'arène est le lieu de la collab de la saison)
const TYPES_LIEUX = [
  { type: 'arene', nom: COLLAB_ACTIVE.lieu, biomes: ['prairie'], rayon: 30, sol: 'arene', distMax: 0.35 },
  { type: 'ville', nom: 'Cité Turbo', biomes: ['prairie'], rayon: 38, sol: 'ville' },
  { type: 'chalets', nom: 'Chalets Givrés', biomes: ['neige'], rayon: 28, sol: 'neige' },
  { type: 'desert', nom: 'Oasis Cactus', biomes: ['desert'], rayon: 30, sol: 'sable' },
  { type: 'chateau', nom: 'Fort Bancal', biomes: ['prairie', 'neige'], rayon: 24, sol: 'pave' },
  { type: 'usine', nom: 'Usine Grinçante', biomes: ['prairie', 'desert'], rayon: 34, sol: 'beton' },
  { type: 'ferme', nom: 'Ferme Grognon', biomes: ['prairie'], rayon: 30, sol: 'terre' },
  { type: 'quartier', nom: 'Village Biscotte', biomes: ['prairie'], rayon: 30, sol: 'pave' },
  { type: 'port', nom: 'Port Moussaillon', biomes: ['prairie', 'desert'], rayon: 26, sol: null, cote: true },
  { type: 'ville', nom: 'Néo-Cité', biomes: ['prairie', 'desert'], rayon: 36, sol: 'ville' },
  { type: 'chalets', nom: 'Refuge des Cimes', biomes: ['neige'], rayon: 26, sol: 'neige' },
  { type: 'desert', nom: 'Mirage-sur-Sable', biomes: ['desert'], rayon: 28, sol: 'sable' },
  { type: 'chateau', nom: 'Donjon Grinçant', biomes: ['prairie', 'neige'], rayon: 24, sol: 'pave' },
  { type: 'usine', nom: 'Forges Rouillées', biomes: ['prairie', 'desert'], rayon: 32, sol: 'beton' },
  { type: 'ferme', nom: 'Vergers Dodus', biomes: ['prairie'], rayon: 30, sol: 'terre' },
  { type: 'quartier', nom: 'Hameau Brioche', biomes: ['prairie'], rayon: 30, sol: 'pave' },
  { type: 'port', nom: 'Baie des Mouettes', biomes: ['prairie', 'desert'], rayon: 26, sol: null, cote: true },
];
export const NOMS_LIEUX = TYPES_LIEUX.map(t => t.nom);

const PALETTES = {
  normal: { murs: ['#f3e6c8', '#cfe3f0', '#f5d0d6', '#fdfaf2', '#f7e7a8', '#d6efcd', '#e8d3f2', '#ffd9b3'], toits: ['#c0392b', '#2c4a8a', '#2e8b57', '#8b4a2b', '#d35400', '#6a2c86', '#b03a48', '#3d6f8f'], bords: ['#fdfaf2', '#6b4423'], volets: true, fleurs: true, barriere: true },
  chalet: { murs: ['#8b5a33', '#7a4a28', '#9b6a3f'], toits: ['#3d3a4a', '#4a3a32', '#2f3d4a'], bords: ['#5a3a1e', '#f3ecdc'], volets: true, fleurs: true, pentu: 0.95, neige: true, plat: false },
  adobe: { murs: ['#d9a066', '#e3b07a', '#c98b5a', '#e8c49a'], toits: ['#b5835a'], bords: ['#8b5a2b'], plat: true, vigas: true },
  grange: { murs: ['#b03a2e'], toits: ['#4a4f57'], bords: ['#fdfaf2'], grandePorte: true, plat: false },
  pierre: { murs: ['#9a9590'], toits: ['#7d7873'], bords: ['#6e6a66'], plat: true, creneaux: true },
  entrepot: { murs: ['#8fa3b8', '#a3b1a0', '#b0a08f'], toits: ['#5f6b77'], bords: ['#4a545e'], plat: true, grandePorte: true },
};

// ---------- Rayons ----------
export function rayonBoite(b, ox, oy, oz, ix, iy, iz) {
  let t1 = (b.minX - ox) * ix, t2 = (b.maxX - ox) * ix;
  let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
  t1 = (b.minY - oy) * iy; t2 = (b.maxY - oy) * iy;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  t1 = (b.minZ - oz) * iz; t2 = (b.maxZ - oz) * iz;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  if (tmax < tmin || tmin < 0) return null;
  return tmin;
}

// Cylindre debout (troncs, rochers, colonnes) : collision ronde, plus fidèle qu'une boîte
export function rayonCylindre(c, ox, oy, oz, dx, dy, dz) {
  const fx = ox - c.cx, fz = oz - c.cz;
  const a = dx * dx + dz * dz;
  let tmin = -Infinity, tmax = Infinity;
  if (a > 1e-12) {
    const b = 2 * (fx * dx + fz * dz), cc = fx * fx + fz * fz - c.r * c.r;
    const disc = b * b - 4 * a * cc;
    if (disc < 0) return null;
    const s = Math.sqrt(disc);
    tmin = (-b - s) / (2 * a); tmax = (-b + s) / (2 * a);
  } else if (fx * fx + fz * fz > c.r * c.r) return null;
  if (Math.abs(dy) > 1e-12) {
    let t1 = (c.minY - oy) / dy, t2 = (c.maxY - oy) / dy;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  } else if (oy < c.minY || oy > c.maxY) return null;
  if (tmax < tmin || tmin < 0) return null;
  return tmin;
}

// Une rampe = un plan incliné y = A + gx·x + gz·z limité à un rectangle.
function planRampe(r) {
  if (r.A !== undefined) return r;
  if (!r._p) {
    const b = r.k * CASE;
    let A, gx = 0, gz = 0;
    if (r.d === 0) { A = b - r.i * CASE; gx = 1; }
    else if (r.d === 1) { A = b + r.i * CASE + CASE; gx = -1; }
    else if (r.d === 2) { A = b - r.j * CASE; gz = 1; }
    else { A = b + r.j * CASE + CASE; gz = -1; }
    r._p = { A, gx, gz, minX: r.i * CASE, maxX: r.i * CASE + CASE, minZ: r.j * CASE, maxZ: r.j * CASE + CASE };
  }
  return r._p;
}
export function hauteurRampe(r, x, z) {
  const p = planRampe(r);
  if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) return null;
  return p.A + p.gx * x + p.gz * z;
}
function rayonRampe(r, ox, oy, oz, dx, dy, dz) {
  const p = planRampe(r);
  const den = dy - p.gx * dx - p.gz * dz;
  if (Math.abs(den) < 1e-6) return null;
  const t = (p.A + p.gx * ox + p.gz * oz - oy) / den;
  if (t < 0) return null;
  const x = ox + dx * t, z = oz + dz * t;
  if (x < p.minX - 0.01 || x > p.maxX + 0.01 || z < p.minZ - 0.01 || z > p.maxZ + 0.01) return null;
  return t;
}

// ---------- Géométrie : plein de boîtes colorées en un seul objet ----------
const FACES = [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]];
const COINS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
export function geometrieBoites(liste) {
  const pos = [], nor = [], col = [], idx = [];
  const c = new THREE.Color();
  for (const b of liste) {
    if (b.dessin === false) continue;
    c.set(b.couleur);
    if (b.nuance) c.offsetHSL(0, 0, b.nuance);
    const ctr = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2];
    const h = [(b.maxX - b.minX) / 2, (b.maxY - b.minY) / 2, (b.maxZ - b.minZ) / 2];
    for (const [na, s, ua, va] of FACES) {
      const base = pos.length / 3;
      const k = na === 1 && s < 0 ? 0.8 : 1;
      for (const [su, sv] of COINS) {
        const p = [ctr[0], ctr[1], ctr[2]];
        p[na] += s * h[na]; p[ua] += su * h[ua]; p[va] += sv * h[va];
        pos.push(p[0], p[1], p[2]);
        const n = [0, 0, 0]; n[na] = s; nor.push(n[0], n[1], n[2]);
        col.push(c.r * k, c.g * k, c.b * k);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// Rassemble boîtes, boîtes penchées, cylindres, cônes, sphères et triangles en un seul objet 3D
class Constructeur {
  constructor() { this.boites = []; this.geos = []; this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); }
  colorer(g, couleur) {
    if (g.attributes.uv) g.deleteAttribute('uv');
    const c = new THREE.Color(couleur);
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  }
  boite(minX, minY, minZ, maxX, maxY, maxZ, couleur, nuance = 0) {
    if (maxX - minX < 0.005 || maxY - minY < 0.005 || maxZ - minZ < 0.005) return null;
    const b = { minX, minY, minZ, maxX, maxY, maxZ, couleur, nuance };
    this.boites.push(b);
    return b;
  }
  placer(g, x, y, z, rx = 0, ry = 0, rz = 0, couleur) {
    this.e.set(rx, ry, rz); this.q.setFromEuler(this.e);
    this.m4.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(this.m4);
    this.geos.push(this.colorer(g, couleur));
  }
  tournee(w, h, d, x, y, z, rx, ry, rz, couleur) { this.placer(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz, couleur); }
  // Cylindre : debout, du bas y0 jusqu'à y0+h ; penché (rx ou rz) : centré sur y0
  cylindre(x, y0, z, rHaut, rBas, h, couleur, seg = 12, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.CylinderGeometry(rHaut, rBas, Math.max(h, 0.001), seg);
    const penche = rx || rz;
    this.placer(g, x, penche ? y0 : y0 + h / 2, z, rx, ry, rz, couleur);
  }
  cone(x, y0, z, r, h, couleur, seg = 12, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.ConeGeometry(r, h, seg);
    const penche = rx || rz;
    this.placer(g, x, penche ? y0 : y0 + h / 2, z, rx, ry, rz, couleur);
  }
  sphere(x, y, z, r, couleur, sx = 1, sy = 1, sz = 1, seg = 12) {
    const g = new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)));
    g.scale(sx, sy, sz);
    this.placer(g, x, y, z, 0, 0, 0, couleur);
  }
  // Roue (pneu + jante), axe le long de z si axeZ, sinon le long de x
  roue(x, y, z, r, larg, axeZ) {
    this.cylindre(x, y, z, r, r, larg, '#1d1f24', 14, axeZ ? Math.PI / 2 : 0, 0, axeZ ? 0 : Math.PI / 2);
    this.cylindre(x, y, z, r * 0.55, r * 0.55, larg + 0.02, '#c8ced6', 10, axeZ ? Math.PI / 2 : 0, 0, axeZ ? 0 : Math.PI / 2);
  }
  triangle(a, b, c, couleur) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...b], 3));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    g.computeVertexNormals();
    this.geos.push(this.colorer(g, couleur));
  }
  geometrie() {
    const base = geometrieBoites(this.boites);
    return this.geos.length ? mergeGeometries([base, ...this.geos]) : base;
  }
  // Un objet 3D par zone de la carte : seuls ceux qu'on voit sont dessinés
  geometriesParZone(taille = 64) {
    const zones = new Map();
    const zone = (x, z) => { const k = Math.floor(x / taille) + ',' + Math.floor(z / taille); if (!zones.has(k)) zones.set(k, { b: [], g: [] }); return zones.get(k); };
    for (const b of this.boites) if (b.dessin !== false) zone((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2).b.push(b);
    for (const g of this.geos) { g.computeBoundingSphere(); const c = g.boundingSphere.center; zone(c.x, c.z).g.push(g); }
    const res = [];
    for (const z of zones.values()) {
      const parts = [];
      if (z.b.length) parts.push(geometrieBoites(z.b));
      parts.push(...z.g);
      if (parts.length) res.push(parts.length > 1 ? mergeGeometries(parts) : parts[0]);
    }
    return res;
  }
}

// Textures du bois des constructions
function textureBois(teinte, abime) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = teinte; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = `rgba(255,255,255,${0.04 + (i % 2) * 0.05})`; g.fillRect(0, i * 16, 64, 16);
    g.fillStyle = 'rgba(70,35,10,0.18)';
    for (let k = 0; k < 6; k++) g.fillRect((i * 17 + k * 11) % 64, i * 16 + 3 + (k % 3) * 4, 8, 1);
    g.fillStyle = 'rgba(60,30,10,0.55)'; g.fillRect(0, i * 16 + 15, 64, 1);
    g.fillRect((i * 23) % 64, i * 16, 1, 16);
    g.fillStyle = '#5a5f66'; g.fillRect(((i * 23) % 64) + 3, i * 16 + 7, 2, 2); g.fillRect(((i * 23 + 32) % 64), i * 16 + 7, 2, 2);
  }
  g.strokeStyle = 'rgba(60,30,10,0.85)'; g.lineWidth = 4; g.strokeRect(0, 0, 64, 64);
  if (abime) {
    g.strokeStyle = 'rgba(30,15,5,0.9)'; g.lineWidth = 1.5;
    for (const l of [[[8, 4], [20, 20], [16, 34], [28, 50]], [[44, 6], [38, 22], [50, 36]], [[56, 48], [44, 60]]]) {
      g.beginPath(); g.moveTo(...l[0]); for (const p of l.slice(1)) g.lineTo(...p); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Matériaux des décors livrés qui n'ont pas de couleurs par sommet : lumineux (cristal, flammes, lampes) ou d'une couleur unie
const DECORS_LUMINEUX = { lueur_passage: '#7fe9ff', flamme: '#ff9a2e', lueur_lampe: '#ffe2a0' };
const DECORS_UNIS = { or_tresor: '#e8b923', toit_tour: '#7a3b2e', toile: '#c8553d' };
const lisse = (a, b, x) => { const t = borner((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const distSegment = (x, z, ax, az, bx, bz) => {
  const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
  const t = borner(((x - ax) * vx + (z - az) * vz) / L, 0, 1);
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
};

export class Monde {
  constructor(graine) {
    this.graine = graine;
    this.N = N; this.DEMI = DEMI; this.ECHELLE = ECHELLE;
    this.rng = hasard(graine);
    this.H = new Float32Array(N * N);
    this.cellules = new Map();
    this.tampon = 0;
    this.maisons = []; this.arbres = []; this.rochers = []; this.coffres = []; this.lieux = []; this.routes = [];
    this.passages = []; this.reserves = [];
    this.pointsButin = []; this.cheminees = []; this.champs = []; this.palmiersForces = []; this.riviere = []; this.rivieres = []; this.lacs = [];
    this.anim = { ecrans: [], phares: [], projecteurs: [], fumees: [], fontaines: [] };
    this.constructions = new Map();
    this.animations = []; this.secousses = []; this.chutes = [];
    this.temps = 0;
    this.groupe = new THREE.Group();
    this.C = new Constructeur(); this.V = []; this.Lum = []; this.Ecrans = []; this.LumGeos = [];
    this.genererTerrain();
    this.creuserRiviere();
    this.creuserLac();
    this.genererLieux();
    this.genererRoutes();
    this.calculerHMax();
    for (const m of this.maisons) this.construireMaison(m);
    this.genererSecrets();
    this.cheminees.push(...this.anim.fumees);
    this.lieuxFontaines = this.anim.fontaines;
    this.genererArbresRochers();
    this.genererPointsButin();
    this.genererBonus();
    // chaque objet se pose sur ce qu'il y a juste en dessous (sol, plancher, rampe)
    for (const p of this.pointsButin) {
      const h = this.lancerRayon(p.x, p.y + 0.4, p.z, 0, -1, 0, 6);
      p.y = (h ? h.y : this.hauteurTerrain(p.x, p.z)) + 0.1;
    }
    this.geosMaisons = this.C.geometriesParZone(64);
    this.geoVitres = this.V.length ? geometrieBoites(this.V.map(b => ({ ...b, couleur: '#ffffff' }))) : null;
    const lumBoites = this.Lum.length ? geometrieBoites(this.Lum) : null;
    // + les parties lumineuses des décors livrés (cristal des trappes, flammes, lanternes)
    this.geoLumieres = this.LumGeos.length ? (mergeGeometries([...(lumBoites ? [lumBoites] : []), ...this.LumGeos]) || lumBoites) : lumBoites;
    this.geoEcrans = this.Ecrans.length ? geometrieBoites(this.Ecrans) : null;
  }

  // ---------- Terrain et zones ----------
  facteur(zone, x, z, largeur = 35) { return lisse(0, 1, (zone.r - Math.hypot(x - zone.x, z - zone.z)) / largeur); }
  biome(x, z) {
    if (this.facteur(this.zoneNeige, x, z) > 0.5) return 'neige';
    if (this.facteur(this.zoneDesert, x, z) > 0.5) return 'desert';
    return 'prairie';
  }

  genererTerrain() {
    const r = this.rng;
    const b1 = creerBruit(r), b2 = creerBruit(r), b3 = creerBruit(r), b4 = creerBruit(r), b5 = creerBruit(r);
    const a0 = r() * Math.PI * 2;
    // la grande montagne (neige autour) + 2 plus petites ; toutes restent sous le cargo de la cargaison (72 m)
    this.montagne = { x: Math.cos(a0) * DEMI * 0.42, z: Math.sin(a0) * DEMI * 0.42, r: 72 * Math.sqrt(ECHELLE), h: 34 };
    this.montagnes = [this.montagne];
    for (let k = 0; k < ECHELLE; k++) {
      const a = a0 + (k ? -1 : 1) * (1.7 + r() * 0.7), d = DEMI * (0.38 + r() * 0.28);
      this.montagnes.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, r: 58 + r() * 22, h: 17 + r() * 9 });
    }
    const ad = a0 + Math.PI + (r() - 0.5) * 0.8;
    this.zoneDesert = { x: Math.cos(ad) * DEMI * 0.47, z: Math.sin(ad) * DEMI * 0.47, r: DEMI * 0.36 };
    this.zoneNeige = { x: this.montagne.x * 1.08, z: this.montagne.z * 1.08, r: DEMI * 0.34 };
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const x = -DEMI + ix * PAS, z = -DEMI + iz * PAS;
      // côte : découpée à l'échelle de l'île ; plage de la même largeur qu'avant (≈ 73 m)
      const d = Math.hypot(x, z) / DEMI + (b3(x / (70 * ECHELLE) + 40, z / (70 * ECHELLE) + 40) - 0.5) * 0.3;
      const t = borner((0.93 - d) / (0.28 / ECHELLE), 0, 1);
      const masque = t * t * (3 - 2 * t);
      let h = 2 + b1(x / 95, z / 95) * 13 + b2(x / 24, z / 24) * 2.5 + b5(x / 330, z / 330) * 6; // + grands plateaux
      for (const mt of this.montagnes) {
        const dm = Math.hypot(x - mt.x, z - mt.z);
        if (dm < mt.r) h += Math.pow(1 - dm / mt.r, 2) * mt.h;
      }
      const fd = this.facteur(this.zoneDesert, x, z, 40);
      if (fd > 0) h = h * (1 - fd) + (2.8 + b4(x / 28, z / 28) * 4.5 + b2(x / 9, z / 9) * 0.5) * fd;
      this.H[iz * N + ix] = h * masque - 1.8 * (1 - masque);
    }
  }

  hauteurTerrain(x, z) {
    let fx = (x + DEMI) / PAS, fz = (z + DEMI) / PAS;
    fx = borner(fx, 0, N - 1.0001); fz = borner(fz, 0, N - 1.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const H = this.H;
    const a = H[iz * N + ix], b = H[(iz + 1) * N + ix], c = H[(iz + 1) * N + ix + 1], d = H[iz * N + ix + 1];
    if (tx + tz <= 1) return a + (d - a) * tx + (b - a) * tz;
    return c + (b - c) * (1 - tx) + (d - c) * (1 - tz);
  }

  aplanir(x0, z0, x1, z1, h, marge) {
    const i0 = Math.max(0, Math.floor((x0 - marge + DEMI) / PAS)), i1 = Math.min(N - 1, Math.ceil((x1 + marge + DEMI) / PAS));
    const j0 = Math.max(0, Math.floor((z0 - marge + DEMI) / PAS)), j1 = Math.min(N - 1, Math.ceil((z1 + marge + DEMI) / PAS));
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const x = -DEMI + ix * PAS, z = -DEMI + iz * PAS;
      const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
      const dist = Math.hypot(dx, dz);
      const w = dist <= 1 ? 1 : borner(1 - (dist - 1) / marge, 0, 1);
      const k = iz * N + ix;
      this.H[k] = this.H[k] + (h - this.H[k]) * w;
    }
  }

  // Creuse un trou d'eau rond (oasis, lac)
  creuser(cx, cz, rayon, fond, marge) {
    const i0 = Math.max(0, Math.floor((cx - rayon - marge + DEMI) / PAS)), i1 = Math.min(N - 1, Math.ceil((cx + rayon + marge + DEMI) / PAS));
    const j0 = Math.max(0, Math.floor((cz - rayon - marge + DEMI) / PAS)), j1 = Math.min(N - 1, Math.ceil((cz + rayon + marge + DEMI) / PAS));
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const x = -DEMI + ix * PAS, z = -DEMI + iz * PAS, k = iz * N + ix;
      const w = 1 - lisse(rayon - 2, rayon + marge, Math.hypot(x - cx, z - cz));
      if (this.H[k] > fond) this.H[k] += (fond - this.H[k]) * w;
    }
  }

  // Rivières (une par grande montagne : ECHELLE rivières), qui descendent jusqu'à la mer
  creuserRiviere() {
    const r = this.rng, bw = creerBruit(r);
    for (let n = 0; n < ECHELLE; n++) {
      const src = this.montagnes[n] || this.montagne;
      const a = Math.atan2(src.z, src.x), sens = r() < 0.5 ? 1 : -1;
      const cible = { x: Math.cos(a + sens * 1.35) * DEMI * 1.2, z: Math.sin(a + sens * 1.35) * DEMI * 1.2 };
      let x = src.x * 0.72, z = src.z * 0.72;
      const pts = [[x, z]];
      for (let k = 0; k < 160 * ECHELLE; k++) {
        let dx = cible.x - x, dz = cible.z - z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        const w = (bw(k * 0.12 + n * 50, 3.3) - 0.5) * 1.8;
        const nx = dx - dz * w, nz = dz + dx * w, nn = Math.hypot(nx, nz);
        x += nx / nn * 6; z += nz / nn * 6;
        pts.push([x, z]);
        if (Math.hypot(x, z) > DEMI * 0.99) break;
      }
      this.rivieres.push(pts);
    }
    this.riviere = this.rivieres[0];
    // distance à la rivière la plus proche, calculée segment par segment (seulement autour de chaque segment)
    const D = new Float32Array(N * N).fill(1e9);
    for (const P of this.rivieres) for (let i = 0; i < P.length - 1; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1];
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - 17 + DEMI) / PAS)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + 17 + DEMI) / PAS));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - 17 + DEMI) / PAS)), j1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + 17 + DEMI) / PAS));
      for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
        const d = distSegment(-DEMI + ix * PAS, -DEMI + iz * PAS, ax, az, bx, bz), k = iz * N + ix;
        if (d < D[k]) D[k] = d;
      }
    }
    for (let k = 0; k < N * N; k++) {
      if (this.H[k] < -1.4 || D[k] >= 17) continue;
      const w = 1 - lisse(4.5, 17, D[k]);
      this.H[k] += (-1.4 - this.H[k]) * w;
    }
  }
  distanceRiviere(x, z, limite = Infinity) {
    let best = Infinity;
    for (const P of this.rivieres) for (let i = 0; i < P.length - 1; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1];
      if (Math.min(ax, bx) - limite > x || Math.max(ax, bx) + limite < x || Math.min(az, bz) - limite > z || Math.max(az, bz) + limite < z) continue;
      const d = distSegment(x, z, ax, az, bx, bz);
      if (d < best) best = d;
    }
    return best;
  }
  // près d'un lac (rayon + marge) ?
  presDunLac(x, z, marge) { return this.lacs.some(l => Math.hypot(x - l.x, z - l.z) < l.r + marge); }
  presDuneMontagne(x, z, marge = 0) { return this.montagnes.some(mt => Math.hypot(x - mt.x, z - mt.z) < mt.r * 0.7 + marge); }

  // Lacs (1 + ECHELLE), chacun avec une petite île et un coffre au milieu
  creuserLac() {
    const r = this.rng;
    for (let essai = 0; essai < 300 * (1 + ECHELLE) && this.lacs.length < 1 + ECHELLE; essai++) {
      const a = r() * Math.PI * 2, d = DEMI * (0.2 + r() * 0.5);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (this.biome(x, z) !== 'prairie' || this.hauteurTerrain(x, z) < 3) continue;
      if (this.distanceRiviere(x, z) < 50 || this.presDuneMontagne(x, z, 40) || this.presDunLac(x, z, 120)) continue;
      const R = this.lacs.length ? 16 + r() * 10 : 21;
      const lac = { x, z, r: R };
      this.lacs.push(lac);
      if (!this.lac) this.lac = lac;
      this.creuser(x, z, R, -1.8, 12);
      const i0 = Math.max(0, Math.floor((x - 8 + DEMI) / PAS)), i1 = Math.min(N - 1, Math.ceil((x + 8 + DEMI) / PAS));
      const j0 = Math.max(0, Math.floor((z - 8 + DEMI) / PAS)), j1 = Math.min(N - 1, Math.ceil((z + 8 + DEMI) / PAS));
      for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
        const px = -DEMI + ix * PAS, pz = -DEMI + iz * PAS, dd = Math.hypot(px - x, pz - z);
        if (dd < 7) { const k = iz * N + ix; this.H[k] += (1.7 - this.H[k]) * (1 - lisse(3.5, 7, dd)); }
      }
      this.coffres.push({ id: this.coffres.length, x, y: this.hauteurTerrain(x, z), z, rot: 0, ouvert: false });
      this.palmiersForces.push([x + 2.2, z + 1.2]);
    }
  }

  calculerHMax() {
    let m = -10; for (const h of this.H) if (h > m) m = h;
    this.hMax = m + 2;
  }

  // ---------- Couleur du sol ----------
  distanceRoute(x, z) {
    let best = Infinity;
    for (const [ax, az, bx, bz] of this.routes) { const d = distSegment(x, z, ax, az, bx, bz); if (d < best) best = d; }
    return best;
  }
  dansLieu(x, z, marge = 0) { return this.lieux.some(l => Math.hypot(x - l.x, z - l.z) < l.rayon + marge); }
  dansChamp(x, z) { return this.champs.some(f => x > f.x0 - 1 && x < f.x1 + 1 && z > f.z0 - 1 && z < f.z1 + 1); }
  surChemin(x, z) { return this.distanceRoute(x, z) < 3.2 || this.dansLieu(x, z, -this.lieux.length * 0); }
  couleurSol(x, z, h, n, c) {
    const T = this._tmp || (this._tmp = new THREE.Color());
    if (h < 0.35) c.set('#d8c18a');
    else if (h < 1.1) c.set('#eedca3');
    else if (h > 30) c.set('#f4f7fb');
    else if (h > 22) c.set('#8f9399').offsetHSL(0, 0, (n - 0.5) * 0.1);
    else c.setHSL(0.25 + n * 0.07, 0.52, 0.36 + n * 0.1);
    if (h >= 0.35) {
      const fd = this.facteur(this.zoneDesert, x, z, 30), fn = this.facteur(this.zoneNeige, x, z, 30);
      if (fd > 0) c.lerp(T.set(n > 0.5 ? '#efcf94' : '#e3b877'), fd);
      if (fn > 0 && h > 1.2) c.lerp(T.set(n > 0.5 ? '#f5f8fc' : '#e3ecf5'), fn * (h > 22 ? 1 : 0.95));
    }
    if (h < 1.1 || h > 28) return c;
    for (const l of this.lieux) {
      if (!l.sol) continue;
      const d = Math.hypot(x - l.x, z - l.z);
      if (d > l.rayon + 3) continue;
      const k = borner((l.rayon + 3 - d) / 3, 0, 1);
      const pave = (Math.floor(x / 1.4) + Math.floor(z / 1.4)) % 2;
      const S = {
        arene: pave ? '#262636' : '#1e1e2c', ville: d > l.rayon - 4 ? '#a7a7a7' : '#4f535c', pave: pave ? '#b9b0a2' : '#a9a093',
        beton: pave ? '#a9adb3' : '#9fa3a9', terre: n > 0.5 ? '#9c7a52' : '#8f6f48', neige: '#e8eef4', sable: n > 0.5 ? '#e6c690' : '#dfbd84',
      }[l.sol];
      c.lerp(T.set(S), k);
      return c;
    }
    for (const f of this.champs) {
      if (x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1) { c.set(Math.floor((x - f.x0) / 1.8) % 2 ? '#8a6a45' : '#7d9a46'); return c; }
    }
    const dr = this.distanceRoute(x, z);
    if (dr < 3.2) {
      const b = this.biome(x, z);
      c.lerp(T.set(b === 'neige' ? '#b9b2a6' : b === 'desert' ? '#c99a62' : n > 0.5 ? '#c9a36b' : '#bf9860'), borner((3.2 - dr) / 1.2, 0, 1));
    }
    return c;
  }

  // ---------- Lieux ----------
  genererLieux() {
    const r = this.rng;
    for (const T of TYPES_LIEUX) {
      let place = null;
      for (let essai = 0; essai < 600 && !place; essai++) {
        const a = r() * Math.PI * 2, d = T.cote ? DEMI * (0.62 + r() * 0.3) : DEMI * (0.08 + r() * (T.distMax || 0.72));
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        const h = this.hauteurTerrain(x, z);
        if (T.cote) {
          if (h < 1.3 || h > 6) continue;
          const n = Math.hypot(x, z);
          if (this.hauteurTerrain(x + x / n * 22, z + z / n * 22) > -0.8) continue;
        } else if (h < 2.5 || h > 22) continue;
        if (!T.biomes.includes(this.biome(x, z))) continue;
        if (this.distanceRiviere(x, z) < T.rayon + 10) continue;
        if (this.presDunLac(x, z, T.rayon + 12)) continue;
        if (this.presDuneMontagne(x, z, 0)) continue;
        if (this.lieux.some(l => Math.hypot(l.x - x, l.z - z) < l.rayon + T.rayon + 24)) continue;
        if (!T.cote && essai < 450) {
          let ok = true;
          for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Math.abs(this.hauteurTerrain(x + ex * T.rayon * 0.8, z + ez * T.rayon * 0.8) - h) > 8) ok = false;
          if (!ok) continue;
        }
        place = { ...T, x, z, h: Math.max(h, 2.2) };
        if (T.cote) { const n = Math.hypot(x, z); place.dx = x / n; place.dz = z / n; place.h = h; }
      }
      if (!place) continue;
      this.lieux.push(place);
      const R = place.rayon;
      if (!place.cote) this.aplanir(place.x - R, place.z - R, place.x + R, place.z + R, place.h, 12);
      this.lieuCourant = place.type;
      construireLieu(this, place);
      this.lieuCourant = null;
    }
    // Quelques maisons isolées
    for (let k = 0, essai = 0; k < 8 * SURFACE && essai < 400 * SURFACE; essai++) {
      const a = r() * Math.PI * 2, d = DEMI * (0.1 + r() * 0.75);
      const x = Math.round(Math.cos(a) * d), z = Math.round(Math.sin(a) * d);
      if (this.dansLieu(x, z, 25) || this.distanceRiviere(x, z) < 22) continue;
      const b = this.biome(x, z);
      if (this.ajouterMaison(x, z, { style: b === 'neige' ? 'chalet' : b === 'desert' ? 'adobe' : 'normal' })) k++;
    }
  }

  ajouterMaison(x, z, o = {}) {
    const r = this.rng;
    const tailles = [8, 10, 12];
    const w = o.w || tailles[Math.floor(r() * 3)], d = o.d || tailles[Math.floor(r() * 3)];
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const h = this.hauteurTerrain(x, z);
    if (!o.force) {
      if (h < 1.6 || h > 26) return null;
      for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) if (Math.abs(this.hauteurTerrain(cx, cz) - h) > 6) return null;
    }
    for (const m of this.maisons) if (x0 - 3 < m.x1 && x1 + 3 > m.x0 && z0 - 3 < m.z1 && z1 + 3 > m.z0) return null;
    const style = o.style || 'normal', P = PALETTES[style];
    const pick = l => l[Math.floor(r() * l.length)];
    // Maison faite dans Blender (modeles/integration.json) : même tirage chez tous les joueurs
    const lieu = o.lieu || this.lieuCourant || 'isolee';
    const candidats = INTEGRATION.maisons.filter(e => (e.styles || ['normal']).includes(style) && (!e.lieux || e.lieux.includes(lieu)));
    if (candidats.length && !o.etage && !o.force && r() < (candidats[0].proportion ?? 0.35)) return this.ajouterMaisonModele(x, z, pick(candidats), o, style);
    // maison placée à la main dans un lieu (la grange de la ferme) : le modèle seulement si le lieu le demande, sans tirage au sort
    if (candidats.length && o.force && o.modele && (candidats[0].proportion ?? 0.35) >= 1) { const m = this.ajouterMaisonModele(x, z, candidats[0], o, style); if (m) return m; }
    const m = {
      x, z, w, d, x0, x1, z0, z1, h0: Math.max(h, 1.5), haut: P.grandePorte ? 5.5 : 4.5,
      porte: o.porte ?? Math.floor(r() * 4), style, P,
      mur: pick(P.murs), toit: pick(P.toits), bord: pick(P.bords),
      fenetres: [r() < 0.75, r() < 0.75, r() < 0.75, r() < 0.75],
      etage: o.etage ?? (!P.grandePorte && r() < 0.22), plat: P.plat ?? r() < 0.15, barriere: P.barriere && r() < 0.35,
    };
    this.maisons.push(m);
    this.aplanir(x0, z0, x1, z1, m.h0, 6);
    return m;
  }

  // Maison venue d'un modèle : taille, collisions et porte décrites dans le manifeste
  ajouterMaisonModele(x, z, e, o, style) {
    const r = this.rng;
    const porte = o.porte ?? Math.floor(r() * 4);
    const tourne = porte >= 2; // porte sur un côté x : la maison est tournée d'un quart de tour
    const w = tourne ? e.taille.d : e.taille.w, d = tourne ? e.taille.w : e.taille.d;
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    const h = this.hauteurTerrain(x, z);
    if (!o.force) {
      if (h < 1.6 || h > 26) return null;
      for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) if (Math.abs(this.hauteurTerrain(cx, cz) - h) > 6) return null;
    }
    for (const m of this.maisons) if (x0 - 3 < m.x1 && x1 + 3 > m.x0 && z0 - 3 < m.z1 && z1 + 3 > m.z0) return null;
    // angle : l'avant du modèle (-Z) regarde du côté de la porte (0 : -z, 1 : +z, 2 : -x, 3 : +x)
    const angle = [0, Math.PI, Math.PI / 2, -Math.PI / 2][porte];
    const m = { x, z, w, d, x0, x1, z0, z1, h0: Math.max(h, 1.5), haut: e.taille.h || 4.5, porte, style, P: PALETTES[style], modele: e, angle,
      mur: '#d8c3a5', toit: '#8b4a2b', bord: '#6b4423', fenetres: [false, false, false, false], etage: false, plat: true, barriere: false };
    this.maisons.push(m);
    this.aplanir(x0, z0, x1, z1, m.h0, 6);
    return m;
  }

  construireMaisonModele(m) {
    const e = m.modele, c = Math.cos(m.angle), s = Math.sin(m.angle);
    // point du modèle (vx, vz) → monde (rotation d'un quart de tour, donc les boîtes restent alignées)
    const versMonde = (vx, vz) => [m.x + vx * c + vz * s, m.z - vx * s + vz * c];
    for (const b of e.collisions) {
      const [ax, az] = versMonde(b.min[0], b.min[2]), [bx, bz] = versMonde(b.max[0], b.max[2]);
      const boite = { minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz), minY: m.h0 + b.min[1], maxY: m.h0 + b.max[1], solide: true, type: 'maison' };
      this.ajouterBoite(boite);
      // pas de modèle chargé : on dessine les boîtes, pour que l'on voie ce qui bloque
      if (!e.scene) this.C.boite(boite.minX, boite.minY, boite.minZ, boite.maxX, boite.maxY, boite.maxZ, b.min[1] > 2 ? m.toit : m.mur);
    }
    for (const rp of e.rampes || []) {
      const [ax, az] = versMonde(rp.de[0], rp.de[2]), [bx, bz] = versMonde(rp.a[0], rp.a[2]);
      rampe(this, ax, az, m.h0 + rp.de[1], bx, bz, m.h0 + rp.a[1], rp.largeur || 1.2, '#8a5a2b');
    }
    if (e.scene) (this.maisonsModeles = this.maisonsModeles || []).push(m);
    const [cx, cz] = versMonde(...(e.coffre || [0, 0]));
    this.coffres.push({ id: this.coffres.length, x: cx, y: m.h0 + (e.coffreY || 0), z: cz, rot: m.angle, ouvert: false });
  }

  genererRoutes() {
    const L = this.lieux;
    const deja = new Set();
    for (let i = 0; i < L.length; i++) {
      const proches = L.map((l, j) => [j, Math.hypot(l.x - L[i].x, l.z - L[i].z)]).filter(p => p[0] !== i).sort((a, b) => a[1] - b[1]).slice(0, 2);
      for (const [j] of proches) {
        const cle = Math.min(i, j) + '-' + Math.max(i, j);
        if (deja.has(cle)) continue;
        deja.add(cle);
        this.routes.push([L[i].x, L[i].z, L[j].x, L[j].z]);
      }
    }
    // Ponts là où les routes croisent une rivière
    for (const P of this.rivieres) for (const [ax, az, bx, bz] of this.routes) {
      for (let i = 0; i < P.length - 1; i++) {
        const [cx, cz] = P[i], [dx, dz] = P[i + 1];
        const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
        if (Math.abs(den) < 1e-6) continue;
        const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den;
        const u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
        this.pont(px, pz, Math.abs(dx - cx) > Math.abs(dz - cz) ? 'z' : 'x');
        break;
      }
    }
  }

  pont(px, pz, axe) {
    const L = 18;
    const [xa, za, xb, zb] = axe === 'x' ? [px - L, pz, px + L, pz] : [px, pz - L, px, pz + L];
    const ha = this.hauteurTerrain(xa, za) + 0.15, hb = this.hauteurTerrain(xb, zb) + 0.15;
    if (ha < 1 || hb < 1) return;
    rampe(this, xa, za, ha, xb, zb, hb, 4.4, '#9a6b3f');
    const bois = '#6b4423';
    for (let t = 0; t <= 1.001; t += 1 / 12) {
      const y = ha + (hb - ha) * t;
      for (const s of [-2.1, 2.1]) {
        const [x, z] = axe === 'x' ? [xa + (xb - xa) * t, pz + s] : [px + s, za + (zb - za) * t];
        this.C.boite(x - 0.1, y, z - 0.1, x + 0.1, y + 1.1, z + 0.1, bois);
      }
    }
    for (const s of [-2.1, 2.1]) {
      const [cx, cz] = axe === 'x' ? [px, pz + s] : [px + s, pz];
      const long = Math.hypot(2 * L, hb - ha), ang = Math.atan((hb - ha) / (2 * L));
      if (axe === 'x') this.C.tournee(long, 0.12, 0.12, cx, (ha + hb) / 2 + 1.05, cz, 0, 0, ang, bois);
      else this.C.tournee(0.12, 0.12, long, cx, (ha + hb) / 2 + 1.05, cz, -ang, 0, 0, bois);
    }
    for (const k of [-6, 6]) {
      const [x, z] = axe === 'x' ? [px + k, pz] : [px, pz + k];
      const y = ha + (hb - ha) * ((k + L) / (2 * L));
      this.C.boite(x - 0.5, -2.5, z - 1.8, x + 0.5, y - 0.3, z + 1.8, '#8f9399');
    }
  }

  // ---------- Maisons détaillées ----------
  construireMaison(m) {
    if (m.modele) { this.construireMaisonModele(m); return; }
    const r = this.rng, C = this.C, V = this.V, Lum = this.Lum, P = m.P;
    const e = 0.4, H = m.haut * (m.etage ? 2 : 1), h0 = m.h0;
    const ajouter = (minX, minY, minZ, maxX, maxY, maxZ, couleur, solide = true) => {
      const b = C.boite(minX, minY, minZ, maxX, maxY, maxZ, couleur, (r() - 0.5) * 0.03);
      if (b && solide) { b.solide = true; b.type = 'maison'; this.ajouterBoite(b); }
      return b;
    };
    const deco = (minX, minY, minZ, maxX, maxY, maxZ, couleur) => C.boite(minX, minY, minZ, maxX, maxY, maxZ, couleur);
    const plinthe = new THREE.Color(m.mur).multiplyScalar(0.72).getStyle();
    const cotes = [
      { axe: 'x', f0: m.z0, f1: m.z0 + e, a0: m.x0, a1: m.x1, dehors: -1 },
      { axe: 'x', f0: m.z1 - e, f1: m.z1, a0: m.x0, a1: m.x1, dehors: 1 },
      { axe: 'z', f0: m.x0, f1: m.x0 + e, a0: m.z0 + e, a1: m.z1 - e, dehors: -1 },
      { axe: 'z', f0: m.x1 - e, f1: m.x1, a0: m.z0 + e, a1: m.z1 - e, dehors: 1 },
    ];
    const B = (c, a0, a1, y0, y1, f0, f1, couleur, solide = false) => c.axe === 'x'
      ? (solide ? ajouter(a0, h0 + y0, f0, a1, h0 + y1, f1, couleur) : deco(a0, h0 + y0, f0, a1, h0 + y1, f1, couleur))
      : (solide ? ajouter(f0, h0 + y0, a0, f1, h0 + y1, a1, couleur) : deco(f0, h0 + y0, a0, f1, h0 + y1, a1, couleur));
    cotes.forEach((c, i) => {
      const milieu = (c.a0 + c.a1) / 2;
      const ouv = [];
      if (i === m.porte) ouv.push(P.grandePorte ? { c: milieu, w: 4, y0: 0, y1: 4.2, porte: true } : { c: milieu, w: 2.2, y0: 0, y1: 3.1, porte: true });
      else if (m.fenetres[i]) ouv.push({ c: milieu, w: 1.8, y0: 1.3, y1: 2.9 });
      if (m.etage) ouv.push({ c: milieu, w: 1.8, y0: m.haut + 1.3, y1: m.haut + 2.9, haut: true });
      ouv.sort((a, b) => a.y0 - b.y0);
      for (const ou of ouv) ou.w = ouv[0].w;
      const o = ouv[0];
      if (!ouv.length) B(c, c.a0, c.a1, 0, H, c.f0, c.f1, m.mur, true);
      else {
        B(c, c.a0, o.c - o.w / 2, 0, H, c.f0, c.f1, m.mur, true);
        B(c, o.c + o.w / 2, c.a1, 0, H, c.f0, c.f1, m.mur, true);
        let y = 0;
        for (const ou of ouv) { B(c, ou.c - ou.w / 2, ou.c + ou.w / 2, y, ou.y0, c.f0, c.f1, m.mur, true); y = ou.y1; }
        B(c, o.c - o.w / 2, o.c + o.w / 2, y, H, c.f0, c.f1, m.mur, true);
      }
      const ext = c.dehors < 0 ? c.f0 : c.f1;
      const sort = (ep) => c.dehors < 0 ? [ext - ep, ext + 0.01] : [ext - 0.01, ext + ep];
      const [p0, p1] = sort(0.06);
      if (!o || !o.porte) B(c, c.a0, c.a1, 0, 0.5, p0, p1, plinthe);
      else { B(c, c.a0, o.c - o.w / 2 - 0.12, 0, 0.5, p0, p1, plinthe); B(c, o.c + o.w / 2 + 0.12, c.a1, 0, 0.5, p0, p1, plinthe); }
      const [q0, q1] = sort(0.08);
      B(c, c.a0 - 0.05, c.a1 + 0.05, H - 0.3, H, q0, q1, m.bord);
      if (m.etage) B(c, c.a0 - 0.05, c.a1 + 0.05, m.haut - 0.15, m.haut + 0.1, q0, q1, m.bord);
      for (const ou of ouv) {
        const g = ou.c - ou.w / 2, d = ou.c + ou.w / 2;
        const [c0, c1] = [c.f0 - 0.06, c.f1 + 0.06];
        B(c, g - 0.12, d + 0.12, ou.y1, ou.y1 + 0.14, c0, c1, m.bord);
        B(c, g - 0.12, g, ou.y0, ou.y1, c0, c1, m.bord);
        B(c, d, d + 0.12, ou.y0, ou.y1, c0, c1, m.bord);
        if (ou.porte) {
          const [t0, t1] = sort(1.0);
          B(c, g - 0.2, d + 0.2, -0.05, 0.03, t0, t1, '#8c3b2b');
          const [l0, l1] = sort(0.3);
          Lum.push(c.axe === 'x' ? { minX: d + 0.3, maxX: d + 0.55, minY: h0 + ou.y1 - 0.55, maxY: h0 + ou.y1 - 0.2, minZ: Math.min(l0, l1), maxZ: Math.max(l0, l1), couleur: '#ffd27a' }
            : { minX: Math.min(l0, l1), maxX: Math.max(l0, l1), minY: h0 + ou.y1 - 0.55, maxY: h0 + ou.y1 - 0.2, minZ: d + 0.3, maxZ: d + 0.55, couleur: '#ffd27a' });
          const fi = c.dehors < 0 ? c.f1 : c.f0, sens = -c.dehors;
          if (!P.grandePorte) B(c, g + 0.05, g + 0.13, 0, 3.0, Math.min(fi, fi + sens * 1.1), Math.max(fi, fi + sens * 1.1), '#7a4a24');
          else { // grandes portes en X (grange, entrepôt)
            const [v0, v1] = sort(0.08);
            for (const [a, b] of [[g - ou.w / 2 - 0.15, g - 0.15], [d + 0.15, d + ou.w / 2 + 0.15]]) {
              B(c, a, b, 0, ou.y1, v0, v1, new THREE.Color(m.mur).multiplyScalar(0.85).getStyle());
              B(c, a, b, ou.y1 / 2 - 0.08, ou.y1 / 2 + 0.08, v0 - 0.02, v1 + 0.02, m.bord);
            }
          }
          continue;
        }
        B(c, g - 0.15, d + 0.15, ou.y0 - 0.12, ou.y0, c0 - 0.1, c1 + 0.1, m.bord);
        if (P.fleurs) {
          const [j0, j1] = sort(0.32);
          B(c, g, d, ou.y0 - 0.42, ou.y0 - 0.12, j0, j1, '#7a4a24');
          const coulFleurs = ['#ff5d73', '#ffd23f', '#ff8c1a', '#b552ff', '#ffffff'];
          for (let k = 0; k < 4; k++) {
            const a = g + 0.2 + k * (ou.w - 0.4) / 3;
            const [f0, f1] = sort(0.22);
            B(c, a - 0.09, a + 0.09, ou.y0 - 0.12, ou.y0 + 0.08, f0 + (c.dehors < 0 ? 0.02 : 0.08), f1 - (c.dehors < 0 ? 0.08 : 0.02), coulFleurs[(k + i) % 5]);
          }
        }
        if (P.volets) {
          const [v0, v1] = sort(0.07);
          const volet = new THREE.Color(m.toit).multiplyScalar(0.9).getStyle();
          B(c, g - 0.12 - ou.w / 2, g - 0.12, ou.y0, ou.y1, v0, v1, volet);
          B(c, d + 0.12, d + 0.12 + ou.w / 2, ou.y0, ou.y1, v0, v1, volet);
        }
        const mid = (c.f0 + c.f1) / 2;
        V.push(c.axe === 'x' ? { minX: g, maxX: d, minY: h0 + ou.y0, maxY: h0 + ou.y1, minZ: mid - 0.03, maxZ: mid + 0.03 }
          : { minX: mid - 0.03, maxX: mid + 0.03, minY: h0 + ou.y0, maxY: h0 + ou.y1, minZ: g, maxZ: d });
        B(c, ou.c - 0.04, ou.c + 0.04, ou.y0, ou.y1, mid - 0.05, mid + 0.05, m.bord);
        B(c, g, d, (ou.y0 + ou.y1) / 2 - 0.04, (ou.y0 + ou.y1) / 2 + 0.04, mid - 0.05, mid + 0.05, m.bord);
      }
    });
    for (const [x, z] of [[m.x0, m.z0], [m.x1, m.z0], [m.x0, m.z1], [m.x1, m.z1]]) deco(x - 0.28, h0, z - 0.28, x + 0.28, h0 + H, z + 0.28, m.bord);
    ajouter(m.x0, h0 + H, m.z0, m.x1, h0 + H + 0.4, m.z1, m.plat ? new THREE.Color(m.mur).multiplyScalar(0.8).getStyle() : m.toit);
    deco(m.x0 + e, h0 - 0.3, m.z0 + e, m.x1 - e, h0 + 0.03, m.z1 - e, m.style === 'grange' ? '#b8954a' : '#b07a45');
    if (m.etage) {
      const yE = h0 + m.haut;
      ajouter(m.x0 + e, yE - 0.3, m.z0 + e, m.x1 - e - 4, yE, m.z1 - e, '#a0703c');
      ajouter(m.x1 - e - 4, yE - 0.3, m.z0 + e + 4.2, m.x1 - e, yE, m.z1 - e, '#a0703c');
      // escalier : du sol jusqu'au plancher de l'étage, sur toute la longueur du trou (4,2 m)
      const sx = m.x1 - e - 2;
      rampe(this, sx, m.z0 + e, h0, sx, m.z0 + e + 4.2, h0 + m.haut, 4, '#8a5a2b');
    }
    if (m.plat) this.toitPlat(m, ajouter, deco);
    else this.toitPentu(m);
    if (m.style === 'grange') {
      for (let k = 0; k < 4; k++) { const x = m.x0 + 1.5 + k * 1.4, z = m.z1 - 1.6; ajouter(x - 0.6, h0, z - 0.6, x + 0.6, h0 + 1.0, z + 0.6, '#e3c35a'); }
    } else if (m.style === 'entrepot') {
      for (let k = 0; k < 3; k++) { const x = m.x0 + 1.5 + k * 1.2, z = m.z0 + 1.5; ajouter(x - 0.5, h0, z - 0.5, x + 0.5, h0 + 1, z + 0.5, '#b5834a'); }
    } else this.meubles(m, deco);
    if (m.barriere) this.barriere(m, deco);
    if (r() < 0.8) {
      const cote = Math.floor(r() * 4);
      let cx = m.x, cz = m.z, rot = 0;
      if (cote === 0) { cz = m.z0 + 1.1; rot = 0; }
      if (cote === 1) { cz = m.z1 - 1.1; rot = Math.PI; }
      if (cote === 2) { cx = m.x0 + 1.1; rot = Math.PI / 2; }
      if (cote === 3) { cx = m.x1 - 1.1; rot = -Math.PI / 2; }
      if (cote === m.porte) { if (cote < 2) cx += m.w / 4; else cz += m.d / 4; }
      this.coffres.push({ id: this.coffres.length, x: cx, y: h0, z: cz, rot, ouvert: false });
    }
  }

  toitPlat(m, ajouter, deco) {
    const H = m.haut * (m.etage ? 2 : 1), y = m.h0 + H + 0.4;
    for (const [a, b, c, d] of [[m.x0, m.z0, m.x1, m.z0 + 0.3], [m.x0, m.z1 - 0.3, m.x1, m.z1], [m.x0, m.z0, m.x0 + 0.3, m.z1], [m.x1 - 0.3, m.z0, m.x1, m.z1]]) ajouter(a, y, b, c, y + 0.6, d, m.bord);
    if (m.P.creneaux) {
      for (let x = m.x0; x < m.x1 - 0.5; x += 1.6) { ajouter(x, y + 0.6, m.z0, x + 0.8, y + 1.3, m.z0 + 0.3, m.mur); ajouter(x, y + 0.6, m.z1 - 0.3, x + 0.8, y + 1.3, m.z1, m.mur); }
      for (let z = m.z0; z < m.z1 - 0.5; z += 1.6) { ajouter(m.x0, y + 0.6, z, m.x0 + 0.3, y + 1.3, z + 0.8, m.mur); ajouter(m.x1 - 0.3, y + 0.6, z, m.x1, y + 1.3, z + 0.8, m.mur); }
    } else if (m.P.vigas) {
      for (let x = m.x0 + 1; x < m.x1 - 0.5; x += 1.4) { deco(x, y - 0.75, m.z0 - 0.6, x + 0.22, y - 0.53, m.z0 + 0.2, '#6b4423'); deco(x, y - 0.75, m.z1 - 0.2, x + 0.22, y - 0.53, m.z1 + 0.6, '#6b4423'); }
    } else {
      deco(m.x + 0.5, y, m.z - 1, m.x + 2.3, y + 1.1, m.z + 0.6, '#c8ced6');
      deco(m.x + 0.7, y + 1.1, m.z - 0.8, m.x + 2.1, y + 1.2, m.z + 0.4, '#7b838d');
    }
  }

  toitPentu(m) {
    const C = this.C;
    const H = m.haut * (m.etage ? 2 : 1);
    const yE = m.h0 + H + 0.4;
    const o = 0.7, ep = 0.32;
    const surX = m.w >= m.d;
    const s = (surX ? m.d : m.w) / 2 + o;
    const hr = Math.min(m.P.pentu ? 5.5 : 4.2, Math.max(2, s * (m.P.pentu || 0.6)));
    const p = hr / s, ang = Math.atan(p);
    const L = (surX ? m.w : m.d) + 2 * o, W = Math.hypot(s, hr);
    const sn = Math.sin(ang) * ep / 2, cs = Math.cos(ang) * ep / 2;
    const fonce = new THREE.Color(m.toit).multiplyScalar(0.7).getStyle();
    const neige = (rx, rz, cx, cy, cz) => { if (m.P.neige) C.tournee(surX ? L - 0.2 : W - 0.4, 0.14, surX ? W - 0.4 : L - 0.2, cx, cy, cz, rx, 0, rz, '#f5f8fc'); };
    if (surX) {
      const zc = m.z;
      C.tournee(L, ep, W, m.x, yE + hr / 2 - cs, zc - s / 2 + sn, -ang, 0, 0, m.toit);
      C.tournee(L, ep, W, m.x, yE + hr / 2 - cs, zc + s / 2 - sn, ang, 0, 0, m.toit);
      neige(-ang, 0, m.x, yE + hr / 2 + 0.1, zc - s / 2 - 0.05);
      neige(ang, 0, m.x, yE + hr / 2 + 0.1, zc + s / 2 + 0.05);
      C.tournee(L + 0.1, 0.28, 0.5, m.x, yE + hr + 0.02, zc, 0, 0, 0, m.P.neige ? '#f5f8fc' : fonce);
      for (const x of [m.x0, m.x1]) C.triangle([x, yE - 0.01, m.z0], [x, yE - 0.01, m.z1], [x, yE + hr - 0.05, zc], m.mur);
      this.ajouterBoite({ minX: m.x0 - o, maxX: m.x1 + o, minZ: m.z0 - o, maxZ: zc, minY: yE, maxY: yE + hr, solide: false, type: 'maison', rampe: { A: yE - (m.z0 - o) * p, gx: 0, gz: p, minX: m.x0 - o, maxX: m.x1 + o, minZ: m.z0 - o, maxZ: zc } });
      this.ajouterBoite({ minX: m.x0 - o, maxX: m.x1 + o, minZ: zc, maxZ: m.z1 + o, minY: yE, maxY: yE + hr, solide: false, type: 'maison', rampe: { A: yE + (m.z1 + o) * p, gx: 0, gz: -p, minX: m.x0 - o, maxX: m.x1 + o, minZ: zc, maxZ: m.z1 + o } });
      const cx = m.x0 + m.w * 0.27, cz = zc - s * 0.45, yr = yE + (cz - (m.z0 - o)) * p;
      C.boite(cx - 0.4, yr - 0.6, cz - 0.4, cx + 0.4, yr + 1.4, cz + 0.4, '#9b4a3a');
      C.boite(cx - 0.5, yr + 1.4, cz - 0.5, cx + 0.5, yr + 1.6, cz + 0.5, '#5a3a32');
      this.cheminees.push({ x: cx, y: yr + 1.7, z: cz });
    } else {
      const xc = m.x;
      C.tournee(W, ep, L, xc - s / 2 + sn, yE + hr / 2 - cs, m.z, 0, 0, ang, m.toit);
      C.tournee(W, ep, L, xc + s / 2 - sn, yE + hr / 2 - cs, m.z, 0, 0, -ang, m.toit);
      neige(0, ang, xc - s / 2 - 0.05, yE + hr / 2 + 0.1, m.z);
      neige(0, -ang, xc + s / 2 + 0.05, yE + hr / 2 + 0.1, m.z);
      C.tournee(0.5, 0.28, L + 0.1, xc, yE + hr + 0.02, m.z, 0, 0, 0, m.P.neige ? '#f5f8fc' : fonce);
      for (const z of [m.z0, m.z1]) C.triangle([m.x0, yE - 0.01, z], [m.x1, yE - 0.01, z], [xc, yE + hr - 0.05, z], m.mur);
      this.ajouterBoite({ minX: m.x0 - o, maxX: xc, minZ: m.z0 - o, maxZ: m.z1 + o, minY: yE, maxY: yE + hr, solide: false, type: 'maison', rampe: { A: yE - (m.x0 - o) * p, gx: p, gz: 0, minX: m.x0 - o, maxX: xc, minZ: m.z0 - o, maxZ: m.z1 + o } });
      this.ajouterBoite({ minX: xc, maxX: m.x1 + o, minZ: m.z0 - o, maxZ: m.z1 + o, minY: yE, maxY: yE + hr, solide: false, type: 'maison', rampe: { A: yE + (m.x1 + o) * p, gx: -p, gz: 0, minX: xc, maxX: m.x1 + o, minZ: m.z0 - o, maxZ: m.z1 + o } });
      const cz = m.z0 + m.d * 0.27, cx = xc - s * 0.45, yr = yE + (cx - (m.x0 - o)) * p;
      C.boite(cx - 0.4, yr - 0.6, cz - 0.4, cx + 0.4, yr + 1.4, cz + 0.4, '#9b4a3a');
      C.boite(cx - 0.5, yr + 1.4, cz - 0.5, cx + 0.5, yr + 1.6, cz + 0.5, '#5a3a32');
      this.cheminees.push({ x: cx, y: yr + 1.7, z: cz });
    }
  }

  meubles(m, deco) {
    const r = this.rng, h = m.h0 + 0.03, e = 0.4;
    const coin = [[m.x0 + e + 0.3, m.z0 + e + 0.3, 1, 1], [m.x1 - e - 0.3, m.z0 + e + 0.3, -1, 1], [m.x0 + e + 0.3, m.z1 - e - 0.3, 1, -1], [m.x1 - e - 0.3, m.z1 - e - 0.3, -1, -1]];
    const pris = coin.sort(() => r() - 0.5).slice(0, 2);
    const couv = ['#d63031', '#3d8dff', '#2ecc71', '#f1c40f', '#b552ff'][Math.floor(r() * 5)];
    pris.forEach(([x, z, sx, sz], n) => {
      const X = (a, b) => [Math.min(x + a * sx, x + b * sx), Math.max(x + a * sx, x + b * sx)];
      const Z = (a, b) => [Math.min(z + a * sz, z + b * sz), Math.max(z + a * sz, z + b * sz)];
      if (n === 0) {
        const [a0, a1] = X(0, 1.3), [b0, b1] = Z(0, 2.1);
        deco(a0, h, b0, a1, h + 0.45, b1, '#7a4a24');
        deco(a0 + 0.05, h + 0.45, b0 + 0.05, a1 - 0.05, h + 0.6, b1 - 0.05, '#f4f4f4');
        const [c0, c1] = Z(0.6, 2.05);
        deco(a0 + 0.02, h + 0.6, c0, a1 - 0.02, h + 0.68, c1, couv);
        const [d0, d1] = Z(0.12, 0.5);
        deco(a0 + 0.2, h + 0.6, d0, a1 - 0.2, h + 0.75, d1, '#ffffff');
      } else {
        const [a0, a1] = X(0.5, 1.9), [b0, b1] = Z(0.5, 1.4);
        deco(a0, h + 0.75, b0, a1, h + 0.85, b1, '#a0703c');
        for (const [px, pz] of [[a0, b0], [a1 - 0.1, b0], [a0, b1 - 0.1], [a1 - 0.1, b1 - 0.1]]) deco(px, h, pz, px + 0.1, h + 0.75, pz + 0.1, '#7a4a24');
        deco((a0 + a1) / 2 - 0.15, h + 0.85, (b0 + b1) / 2 - 0.15, (a0 + a1) / 2 + 0.15, h + 1.1, (b0 + b1) / 2 + 0.15, '#3d8dff');
        const [e0, e1] = X(0, 0.4), [f0, f1] = Z(2.2, 3.8);
        deco(e0, h, f0, e1, h + 2.0, f1, '#6b4423');
        const livres = ['#d63031', '#2e86de', '#f1c40f', '#27ae60', '#8e44ad'];
        for (let k = 0; k < 3; k++) for (let l = 0; l < 4; l++) deco(e0 + 0.03, h + 0.15 + k * 0.6, f0 + 0.1 + l * 0.36, e1 - 0.03, h + 0.5 + k * 0.6, f0 + 0.38 + l * 0.36, livres[(k + l) % 5]);
      }
    });
  }

  barriere(m, deco) {
    const marge = 2.4;
    const x0 = m.x0 - marge, x1 = m.x1 + marge, z0 = m.z0 - marge, z1 = m.z1 + marge;
    const coul = m.bord === '#fdfaf2' ? '#fdfaf2' : '#8a5a33';
    [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]].forEach(([ax, az, bx, bz], i) => {
      const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 1.1);
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        if (i === m.porte && Math.abs(t - 0.5) * L < 1.8) continue;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const hy = this.hauteurTerrain(x, z);
        deco(x - 0.07, hy, z - 0.07, x + 0.07, hy + 1.0, z + 0.07, coul);
        if (k < n && !(i === m.porte && Math.abs((k + 0.5) / n - 0.5) * L < 2.3)) {
          const x2 = ax + (bx - ax) * (k + 1) / n, z2 = az + (bz - az) * (k + 1) / n;
          for (const y of [0.35, 0.75]) deco(Math.min(x, x2) - 0.03, hy + y, Math.min(z, z2) - 0.03, Math.max(x, x2) + 0.03, hy + y + 0.08, Math.max(z, z2) + 0.03, coul);
        }
      }
    });
  }

  // ---------- Arbres et rochers ----------
  libreDeMaison(x, z, marge) {
    // maisons + coins réservés aux secrets et aux décors de la nature (trappes, salles, tours, ruines, campements),
    // rangés dans une grille de 32 m (ils ne font que s'ajouter) : même réponse qu'en les testant tous, bien plus vite
    const G = this._grilleLibre || (this._grilleLibre = { cases: new Map(), nm: 0, nr: 0 });
    const ranger = q => {
      for (let cx = Math.floor(q.x0 / 32); cx <= Math.floor(q.x1 / 32); cx++) for (let cz = Math.floor(q.z0 / 32); cz <= Math.floor(q.z1 / 32); cz++) {
        const cle = cx * 4096 + cz;
        let l = G.cases.get(cle);
        if (!l) G.cases.set(cle, l = []);
        l.push(q);
      }
    };
    while (G.nm < this.maisons.length) ranger(this.maisons[G.nm++]);
    while (G.nr < this.reserves.length) ranger(this.reserves[G.nr++]);
    for (let cx = Math.floor((x - marge) / 32); cx <= Math.floor((x + marge) / 32); cx++) for (let cz = Math.floor((z - marge) / 32); cz <= Math.floor((z + marge) / 32); cz++) {
      const l = G.cases.get(cx * 4096 + cz);
      if (l) for (const q of l) if (x > q.x0 - marge && x < q.x1 + marge && z > q.z0 - marge && z < q.z1 + marge) return false;
    }
    return true;
  }

  // Passages secrets, salles au trésor, tours de guet, ruines, campements : tirés dans un générateur
  // à part (graine + 4242), le même chez tous les joueurs. Les outils de lieux.js prennent leurs
  // nuances de couleur dans this.rng : on le remplace le temps de la construction.
  // Pose un décor livré (modeles/decors_secrets_v001.glb) : sa forme est fondue dans le décor des bâtiments.
  // Les couleurs par sommet du fichier sont gardées ; les matériaux « à recolorer » (toit_tour, toile), l'or et
  // les parties lumineuses prennent une couleur unie. Renvoie false si le modèle n'est pas chargé :
  // le code dessine alors ses boîtes. NE CHANGE RIEN aux collisions ni aux tirages au sort.
  poserDecor(nom, x, y, z, cap = 0, couleurs = null, echelle = 1) {
    // en qualité basse (téléphones), on garde les boîtes du code : 50 000 triangles de moins sur l'île
    const src = INTEGRATION.decors && !Monde.decorsLegers ? objetLivre('decor:' + nom) : null;
    if (!src) return false;
    const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
    const pose = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), cap), new THREE.Vector3(echelle, echelle, echelle));
    const copie = (attr, n) => { const a = new Float32Array(attr.count * n); for (let i = 0; i < attr.count; i++) { a[i * n] = attr.getX(i); a[i * n + 1] = attr.getY(i); a[i * n + 2] = attr.getZ(i); } return new THREE.BufferAttribute(a, n); };
    src.traverse(o => {
      if (!o.isMesh) return;
      const og = o.geometry, mat = (o.material && o.material.name) || '';
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', copie(og.attributes.position, 3));
      if (og.attributes.normal) g.setAttribute('normal', copie(og.attributes.normal, 3));
      g.setIndex(og.index ? Array.from(og.index.array) : Array.from({ length: og.attributes.position.count }, (_, i) => i));
      if (!og.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(pose, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
      const lumineux = DECORS_LUMINEUX[mat];
      const unie = (couleurs && couleurs[mat]) || lumineux || DECORS_UNIS[mat];
      if (unie || !og.attributes.color) this.C.colorer(g, unie || '#9a958c');
      else g.setAttribute('color', copie(og.attributes.color, 3));
      (lumineux ? this.LumGeos : this.C.geos).push(g);
    });
    return true;
  }

  genererSecrets() {
    const r = hasard(this.graine + 4242), avant = this.rng;
    this.rng = r;
    try { construireSecrets(this, r); } finally { this.rng = avant; }
  }

  // Un point juste devant l'entrée d'une maison (on y laisse le passage libre)
  prochePorte(x, z, dist) {
    return this.maisons.some(h => {
      const mx = (h.x0 + h.x1) / 2, mz = (h.z0 + h.z1) / 2;
      const [px, pz] = [[mx, h.z0], [mx, h.z1], [h.x0, mz], [h.x1, mz]][h.porte];
      return Math.hypot(px - x, pz - z) < dist;
    });
  }

  genererArbresRochers() {
    const r = this.rng, bf = creerBruit(r);
    const ajouterArbre = (x, z, espece, s) => {
      const h = this.hauteurTerrain(x, z);
      const a = { id: this.arbres.length, x, z, y: h - 0.2, s, espece, sapin: espece === 'sapin' || espece === 'sapinNeige', pv: 100, vivant: true, teinte: r() };
      const larg = espece === 'cactus' ? 0.5 : espece === 'palmier' ? 0.35 : 0.45, haut = espece === 'palmier' ? 6.5 : espece === 'cactus' ? 3.0 : 3.4;
      a.boite = Monde.cylindre(x, z, larg * s, h - 1, h + haut * s, { type: 'arbre', id: a.id });
      this.ajouterBoite(a.boite);
      this.arbres.push(a);
    };
    for (const [x, z] of this.palmiersForces) if (this.libreDeMaison(x, z, 1.5)) ajouterArbre(x, z, 'palmier', 0.9 + r() * 0.3);
    for (let essai = 0; essai < 3000 * SURFACE && this.arbres.length < 560 * SURFACE; essai++) {
      const x = (r() * 2 - 1) * DEMI * 0.93, z = (r() * 2 - 1) * DEMI * 0.93;
      const h = this.hauteurTerrain(x, z);
      if (h < 1.0 || h > 32) continue;
      if (!this.libreDeMaison(x, z, 3.5) || this.distanceRoute(x, z) < 3.5 || this.dansLieu(x, z, 3) || this.dansChamp(x, z) || this.prochePorte(x, z, 6)) continue;
      const b = this.biome(x, z);
      let espece;
      if (b === 'desert') { if (r() < 0.6) continue; espece = 'cactus'; }
      else if (b === 'neige') espece = 'sapinNeige';
      else if (h < 3.4 && this.hauteurTerrain(x * 1.07, z * 1.07) < 0) espece = 'palmier';
      else {
        const dens = bf(x / 60, z / 60);
        if (r() > dens * 1.3) continue;
        espece = h > 17 ? (r() < 0.85 ? 'sapin' : 'feuillu') : (r() < 0.45 ? 'sapin' : 'feuillu');
      }
      ajouterArbre(x, z, espece, 0.8 + r() * 0.6);
    }
    for (let essai = 0; essai < 600 * SURFACE && this.rochers.length < 135 * SURFACE; essai++) {
      const x = (r() * 2 - 1) * DEMI * 0.95, z = (r() * 2 - 1) * DEMI * 0.95;
      const h = this.hauteurTerrain(x, z);
      if (h < -0.5) continue;
      if (!this.libreDeMaison(x, z, 3) || this.distanceRoute(x, z) < 3 || this.dansLieu(x, z, 2) || this.prochePorte(x, z, 7)) continue;
      const s = 0.9 + r() * 1.5;
      const ro = { id: this.rochers.length, x, z, y: h, s, rot: r() * 6.28, pv: 150, vivant: true, teinte: r(), biome: this.biome(x, z) };
      // le rocher dessiné est un dodécaèdre aplati (×1,1 ; ×0,85 ; ×1) : cylindre de même largeur
      ro.boite = Monde.cylindre(x, z, 0.98 * s, h - 1, h + 0.78 * s, { type: 'rocher', id: ro.id });
      this.ajouterBoite(ro.boite);
      this.rochers.push(ro);
    }
    // les coffres des salles secrètes ne remplacent pas des coffres de la nature
    for (let essai = 0; essai < 500 * SURFACE && this.coffres.length < 66 * SURFACE; essai++) {
      const x = (r() * 2 - 1) * DEMI * 0.85, z = (r() * 2 - 1) * DEMI * 0.85;
      const h = this.hauteurTerrain(x, z);
      if (h < 1.5 || !this.libreDeMaison(x, z, 3) || this.dansLieu(x, z, 2)) continue;
      this.coffres.push({ id: this.coffres.length, x, y: h, z, rot: r() * 6.28, ouvert: false });
    }
  }

  // Coffres dorés, champignons rebondissants et fontaines de soin (même tirage chez tout le monde)
  zoneLibre(x, z, rayon) {
    const h = this.hauteurTerrain(x, z);
    let libre = true;
    this.pourBoites(x - rayon, z - rayon, x + rayon, z + rayon, b => {
      if (b.maxY > h + 0.3 && b.minY < h + 3 && b.maxX > x - rayon && b.minX < x + rayon && b.maxZ > z - rayon && b.minZ < z + rayon) libre = false;
    });
    return libre;
  }
  genererBonus() {
    const r = hasard(this.graine + 99);
    for (const c of this.coffres) { const d = r() < 0.12; c.dore = d || !!c.secret; } // les coffres des salles secrètes sont toujours dorés
    this.trampolines = []; this.sources = [];
    const loinDe = (liste, x, z, d) => liste.every(t => Math.hypot(t.x - x, t.z - z) > d);
    // une fontaine de soin dans chaque lieu (là où il y a de la place)
    for (const l of this.lieux) {
      if (l.cote) continue;
      for (let k = 0; k < 60; k++) {
        const a = r() * Math.PI * 2, d = l.rayon * (0.25 + r() * 0.6);
        const x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
        const h = this.hauteurTerrain(x, z);
        if (h < 1.5 || !this.libreDeMaison(x, z, 3) || !this.zoneLibre(x, z, 2.6)) continue;
        this.sources.push({ id: this.sources.length, x, y: h, z });
        break;
      }
    }
    // champignons rebondissants : autour des lieux et dans la nature
    for (const l of this.lieux) {
      for (let k = 0, pose = 0; k < 40 && pose < 2; k++) {
        const a = r() * Math.PI * 2, d = l.rayon + 4 + r() * 14;
        const x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
        const h = this.hauteurTerrain(x, z);
        if (h < 1.5 || !this.libreDeMaison(x, z, 3) || !this.zoneLibre(x, z, 1.6) || !loinDe(this.trampolines, x, z, 18)) continue;
        this.trampolines.push({ id: this.trampolines.length, x, y: h, z, anim: 0 }); pose++;
      }
    }
    for (let k = 0; k < 200 * SURFACE && this.trampolines.length < 22 * SURFACE; k++) {
      const x = (r() * 2 - 1) * DEMI * 0.85, z = (r() * 2 - 1) * DEMI * 0.85;
      const h = this.hauteurTerrain(x, z);
      if (h < 1.5 || h > 30 || !this.libreDeMaison(x, z, 3) || !this.zoneLibre(x, z, 1.6) || !loinDe(this.trampolines, x, z, 35)) continue;
      this.trampolines.push({ id: this.trampolines.length, x, y: h, z, anim: 0 });
    }
  }

  genererPointsButin() {
    const r = this.rng;
    for (const m of this.maisons) {
      for (let k = 0; k < 2; k++) this.pointsButin.push({ x: m.x0 + 1.5 + r() * (m.w - 3), z: m.z0 + 1.5 + r() * (m.d - 3), y: m.h0 + 0.1 });
      if (m.etage) this.pointsButin.push({ x: m.x0 + 1.5 + r() * (m.w - 6), z: m.z0 + 1.5 + r() * (m.d - 3), y: m.h0 + m.haut + 0.1 });
    }
    for (let k = 0, essai = 0; k < 62 * SURFACE && essai < 500 * SURFACE; essai++) {
      const x = (r() * 2 - 1) * DEMI * 0.88, z = (r() * 2 - 1) * DEMI * 0.88;
      const h = this.hauteurTerrain(x, z);
      if (h < 1.5 || !this.libreDeMaison(x, z, 2)) continue;
      this.pointsButin.push({ x, z, y: h + 0.1 }); k++;
    }
  }

  // ---------- Grille de collision ----------
  ajouterBoite(b) {
    b.cles = [];
    for (let cx = Math.floor(b.minX / CH); cx <= Math.floor(b.maxX / CH); cx++)
      for (let cz = Math.floor(b.minZ / CH); cz <= Math.floor(b.maxZ / CH); cz++) {
        const k = cx * 1000 + cz;
        let arr = this.cellules.get(k);
        if (!arr) { arr = []; this.cellules.set(k, arr); }
        arr.push(b); b.cles.push(k);
      }
  }
  retirerBoite(b) {
    for (const k of b.cles || []) {
      const arr = this.cellules.get(k);
      if (!arr) continue;
      const i = arr.indexOf(b); if (i >= 0) arr.splice(i, 1);
    }
    b.cles = [];
  }
  pourBoites(minX, minZ, maxX, maxZ, fn) {
    const tp = ++this.tampon;
    for (let cx = Math.floor(minX / CH); cx <= Math.floor(maxX / CH); cx++)
      for (let cz = Math.floor(minZ / CH); cz <= Math.floor(maxZ / CH); cz++) {
        const arr = this.cellules.get(cx * 1000 + cz);
        if (!arr) continue;
        for (let n = 0; n < arr.length; n++) {
          const b = arr[n];
          if (b.tampon === tp) continue;
          b.tampon = tp; fn(b);
        }
      }
  }

  hauteurSol(x, z, pieds) {
    let h = this.hauteurTerrain(x, z);
    this.pourBoites(x, z, x, z, b => {
      if (!b.rampe) return;
      const y = hauteurRampe(b.rampe, x, z);
      if (y !== null && y <= pieds + 0.8 && y > h) h = y;
    });
    return h;
  }

  // ---------- Déplacement avec collisions ----------
  // On découpe le mouvement en petits pas (25 cm au plus) : même en tombant du dirigeable
  // ou quand le jeu rame, on ne traverse plus un mur, un toit, et on ne rate plus une rampe.
  deplacer(e, dt) {
    const dist = Math.max(Math.abs(e.vx), Math.abs(e.vz), Math.abs(e.vy)) * dt;
    const n = Math.min(48, Math.max(1, Math.ceil(dist / 0.25)));
    const h = dt / n;
    for (let k = 0; k < n; k++) this.pas(e, h);
    e.dansEau = e.y < -0.3;
  }

  pas(e, dt) {
    const R = 0.4, Ht = 1.8;
    const avant = e.auSol;
    const x0 = e.x, z0 = e.z;
    e.x += e.vx * dt; this.resoudre(e, 0, R, Ht, avant, dt);
    e.z += e.vz * dt; this.resoudre(e, 2, R, Ht, avant, dt);
    // pente trop raide (falaises) : au sol, on ne grimpe pas plus de ~63°
    if (avant) {
      const d = Math.hypot(e.x - x0, e.z - z0);
      if (d > 1e-4 && this.hauteurTerrain(e.x, e.z) - Math.max(e.y, this.hauteurTerrain(x0, z0)) > d * 2 + 0.02) { e.x = x0; e.z = z0; }
    }
    e.y += e.vy * dt; e.auSol = false; this.resoudre(e, 1, R, Ht, avant, dt);
    // le sol = terrain, rampes ET dessus des boîtes sous les pieds (sinon on « retombe »
    // dans une marche ou un plancher juste après y être monté)
    const sol = Math.max(this.hauteurSol(e.x, e.z, e.y), this.dessusSous(e, R));
    if (e.y <= sol) { e.y = sol; if (e.vy < 0) e.vy = 0; e.auSol = true; }
    else if (!e.auSol && avant && e.vy <= 0 && e.y - sol < 0.7) { e.y = sol; e.vy = 0; e.auSol = true; }
    e.x = borner(e.x, -DEMI + 1, DEMI - 1);
    e.z = borner(e.z, -DEMI + 1, DEMI - 1);
  }

  resoudre(e, axe, R, Ht, avant, dt) {
    this.pourBoites(e.x - R, e.z - R, e.x + R, e.z + R, b => {
      if (!b.solide) return;
      if (b.cyl) { this.resoudreCylindre(e, b, axe, R, Ht, avant, dt); return; }
      if (!(e.x + R > b.minX && e.x - R < b.maxX && e.y + Ht > b.minY && e.y < b.maxY && e.z + R > b.minZ && e.z - R < b.maxZ)) return;
      if (axe === 1) {
        const dessus = b.maxY - e.y, dessous = e.y + Ht - b.minY;
        if (e.vy <= 0 && dessus <= 0.6 + Math.abs(e.vy * dt)) { e.y = b.maxY; e.vy = 0; e.auSol = true; return; }
        if (e.vy > 0 && dessous <= 0.6 + e.vy * dt) { e.y = b.minY - Ht - 0.001; e.vy = 0; return; }
        const px1 = e.x + R - b.minX, px2 = b.maxX - (e.x - R), pz1 = e.z + R - b.minZ, pz2 = b.maxZ - (e.z - R);
        const m = Math.min(px1, px2, pz1, pz2);
        if (m === px1) e.x -= px1 + 0.001; else if (m === px2) e.x += px2 + 0.001;
        else if (m === pz1) e.z -= pz1 + 0.001; else e.z += pz2 + 0.001;
        return;
      }
      if (avant && b.maxY - e.y <= 0.6) { e.y = b.maxY; return; }
      // on ressort du côté par où l'on est entré ; si l'on est enfoncé plus que ce pas
      // (construction posée sur soi…), on ressort par le côté le plus proche
      if (axe === 0) {
        const g = e.x + R - b.minX, d = b.maxX - (e.x - R), pas = Math.abs(e.vx * dt) + 0.02;
        if (e.vx > 0 && g <= pas) e.x = b.minX - R - 0.001;
        else if (e.vx < 0 && d <= pas) e.x = b.maxX + R + 0.001;
        else if (g < d) e.x = b.minX - R - 0.001; else e.x = b.maxX + R + 0.001;
      } else {
        const g = e.z + R - b.minZ, d = b.maxZ - (e.z - R), pas = Math.abs(e.vz * dt) + 0.02;
        if (e.vz > 0 && g <= pas) e.z = b.minZ - R - 0.001;
        else if (e.vz < 0 && d <= pas) e.z = b.maxZ + R + 0.001;
        else if (g < d) e.z = b.minZ - R - 0.001; else e.z = b.maxZ + R + 0.001;
      }
    });
  }

  // Le plus haut dessus de boîte (ou de cylindre) sous les pieds, sans dépasser les pieds
  dessusSous(e, R) {
    let h = -Infinity;
    this.pourBoites(e.x - R, e.z - R, e.x + R, e.z + R, b => {
      if (!b.solide || b.maxY > e.y + 0.05 || b.maxY <= h || b.maxY < e.y - 0.7) return;
      const dessous = b.cyl ? Math.hypot(e.x - b.cx, e.z - b.cz) < R + b.r
        : e.x + R > b.minX && e.x - R < b.maxX && e.z + R > b.minZ && e.z - R < b.maxZ;
      if (dessous) h = b.maxY;
    });
    return h;
  }

  resoudreCylindre(e, c, axe, R, Ht, avant, dt) {
    const dx = e.x - c.cx, dz = e.z - c.cz, d = Math.hypot(dx, dz), rr = R + c.r;
    if (d >= rr || e.y + Ht <= c.minY || e.y >= c.maxY) return;
    if (axe === 1) {
      const dessus = c.maxY - e.y, dessous = e.y + Ht - c.minY;
      if (e.vy <= 0 && dessus <= 0.6 + Math.abs(e.vy * dt)) { e.y = c.maxY; e.vy = 0; e.auSol = true; return; }
      if (e.vy > 0 && dessous <= 0.6 + e.vy * dt) { e.y = c.minY - Ht - 0.001; e.vy = 0; return; }
    } else if (avant && c.maxY - e.y <= 0.6) { e.y = c.maxY; return; }
    // on glisse autour du tronc / du rocher
    if (d > 1e-4) { const k = (rr + 0.001) / d; e.x = c.cx + dx * k; e.z = c.cz + dz * k; }
    else e.x = c.cx + rr + 0.001;
  }

  // Collider rond (cylindre debout) rangé dans la même grille que les boîtes
  static cylindre(x, z, r, minY, maxY, extra = {}) {
    return { cyl: true, cx: x, cz: z, r, minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, minY, maxY, solide: true, ...extra };
  }

  // ---------- Rayons (tirs, caméra) ----------
  lancerRayon(ox, oy, oz, dx, dy, dz, maxD, filtre) {
    let best = maxD, touche = null;
    const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
    const tp = ++this.tampon;
    let cx = Math.floor(ox / CH), cz = Math.floor(oz / CH);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(CH / dx) : Infinity, tdz = dz !== 0 ? Math.abs(CH / dz) : Infinity;
    let tmx = dx !== 0 ? (dx > 0 ? (cx + 1) * CH - ox : ox - cx * CH) / Math.abs(dx) : Infinity;
    let tmz = dz !== 0 ? (dz > 0 ? (cz + 1) * CH - oz : oz - cz * CH) / Math.abs(dz) : Infinity;
    let t = 0;
    for (let n = 0; n < 500 && t <= best; n++) {
      const arr = this.cellules.get(cx * 1000 + cz);
      if (arr) for (let q = 0; q < arr.length; q++) {
        const b = arr[q];
        if (b.tampon === tp) continue;
        b.tampon = tp;
        if (filtre && !filtre(b)) continue;
        const tt = b.rampe ? rayonRampe(b.rampe, ox, oy, oz, dx, dy, dz) : b.cyl ? rayonCylindre(b, ox, oy, oz, dx, dy, dz) : (b.solide ? rayonBoite(b, ox, oy, oz, ix, iy, iz) : null);
        if (tt !== null && tt < best) { best = tt; touche = b; }
      }
      if (tmx < tmz) { t = tmx; tmx += tdx; cx += sx; } else { t = tmz; tmz += tdz; cz += sz; }
      if (t === Infinity) break;
    }
    const tTerrain = this.rayonTerrain(ox, oy, oz, dx, dy, dz, best);
    if (tTerrain !== null && tTerrain < best) return { t: tTerrain, type: 'terrain', x: ox + dx * tTerrain, y: oy + dy * tTerrain, z: oz + dz * tTerrain };
    if (!touche) return null;
    return { t: best, type: touche.type, boite: touche, x: ox + dx * best, y: oy + dy * best, z: oz + dz * best };
  }

  rayonTerrain(ox, oy, oz, dx, dy, dz, maxD) {
    let t = 0;
    for (let n = 0; n < 700 && t <= maxD; n++) {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      if (y > this.hMax && dy >= 0) return null;
      const h = this.hauteurTerrain(x, z);
      if (y < h) {
        let a = Math.max(0, t - 1.2), b = t;
        for (let k = 0; k < 10; k++) {
          const m = (a + b) / 2;
          if (oy + dy * m < this.hauteurTerrain(ox + dx * m, oz + dz * m)) b = m; else a = m;
        }
        return a <= maxD ? a : null;
      }
      t += Math.max(0.6, (y - h) * 0.55);
    }
    return null;
  }

  // ---------- Constructions des joueurs ----------
  static boiteConstruction(c) {
    const i = c.i * CASE, j = c.j * CASE, k = c.k * CASE;
    if (c.type === 'mur') {
      if (c.axe === 'x') return { minX: i - 0.15, maxX: i + 0.15, minZ: j, maxZ: j + CASE, minY: k, maxY: k + CASE };
      return { minX: i, maxX: i + CASE, minZ: j - 0.15, maxZ: j + 0.15, minY: k, maxY: k + CASE };
    }
    if (c.type === 'sol') return { minX: i, maxX: i + CASE, minZ: j, maxZ: j + CASE, minY: k - 0.15, maxY: k + 0.15 };
    return { minX: i, maxX: i + CASE, minZ: j, maxZ: j + CASE, minY: k, maxY: k + CASE };
  }

  initMateriauxConstruction() {
    if (this.matConstr) return;
    this.matConstr = new THREE.MeshLambertMaterial({ map: textureBois('#c8955a') });
    this.matAbime = new THREE.MeshLambertMaterial({ map: textureBois('#a87a48', true) });
    this.matFantome = new THREE.MeshBasicMaterial({ color: '#4fb3ff', transparent: true, opacity: 0.38, depthWrite: false });
    this.matFantomeRouge = new THREE.MeshBasicMaterial({ color: '#ff4f4f', transparent: true, opacity: 0.35, depthWrite: false });
    this.geoMurX = new THREE.BoxGeometry(0.3, CASE, CASE);
    this.geoMurZ = new THREE.BoxGeometry(CASE, CASE, 0.3);
    this.geoSol = new THREE.BoxGeometry(CASE, 0.3, CASE);
    this.geoRampeX = new THREE.BoxGeometry(CASE * Math.SQRT2, 0.3, CASE);
    this.geoRampeZ = new THREE.BoxGeometry(CASE, 0.3, CASE * Math.SQRT2);
  }

  // Pièce faite dans Blender (constructions.glb, tailles exactes : 4 × 4 × 0,3)
  modeleConstruction(c, materiel) {
    const nom = (c.type === 'mur' ? 'mur' : c.type === 'sol' ? 'sol' : 'rampe') + '_' + (c.matiere || 'bois');
    const m = modeleGlb(nom);
    if (!m) return null;
    if (materiel !== this.matConstr) m.traverse(o => { if (o.isMesh) { o.material = materiel; o.castShadow = false; o.renderOrder = 5; } });
    const i = c.i * CASE, j = c.j * CASE, k = c.k * CASE;
    const g = new THREE.Group(); g.add(m);
    if (c.type === 'mur') {
      if (c.axe === 'x') { m.rotation.y = Math.PI / 2; g.position.set(i, k + 2, j + 2); } else g.position.set(i + 2, k + 2, j);
    } else if (c.type === 'sol') g.position.set(i + 2, k, j + 2);
    else {
      if (c.d < 2) m.rotation.y = Math.PI / 2; // la longueur de la rampe le long de x
      g.position.set(i + 2, k + 2 - 0.2, j + 2);
      if (c.d === 0) g.rotation.z = Math.PI / 4;
      if (c.d === 1) g.rotation.z = -Math.PI / 4;
      if (c.d === 2) g.rotation.x = -Math.PI / 4;
      if (c.d === 3) g.rotation.x = Math.PI / 4;
    }
    g.userData.blender = true;
    return g;
  }

  meshConstruction(c, materiel) {
    this.initMateriauxConstruction();
    const bl = this.modeleConstruction(c, materiel);
    if (bl) return bl;
    let mesh;
    const i = c.i * CASE, j = c.j * CASE, k = c.k * CASE;
    if (c.type === 'mur') {
      mesh = new THREE.Mesh(c.axe === 'x' ? this.geoMurX : this.geoMurZ, materiel);
      if (c.axe === 'x') mesh.position.set(i, k + 2, j + 2); else mesh.position.set(i + 2, k + 2, j);
    } else if (c.type === 'sol') {
      mesh = new THREE.Mesh(this.geoSol, materiel);
      mesh.position.set(i + 2, k, j + 2);
    } else {
      const surX = c.d < 2;
      mesh = new THREE.Mesh(surX ? this.geoRampeX : this.geoRampeZ, materiel);
      mesh.position.set(i + 2, k + 2 - 0.2, j + 2);
      if (c.d === 0) mesh.rotation.z = Math.PI / 4;
      if (c.d === 1) mesh.rotation.z = -Math.PI / 4;
      if (c.d === 2) mesh.rotation.x = -Math.PI / 4;
      if (c.d === 3) mesh.rotation.x = Math.PI / 4;
    }
    return mesh;
  }

  ajouterConstruction(c) {
    if (this.constructions.has(c.cle)) return;
    this.initMateriauxConstruction();
    const b = Monde.boiteConstruction(c);
    b.type = 'constr'; b.cle = c.cle; b.solide = c.type !== 'rampe';
    if (c.type === 'rampe') b.rampe = { i: c.i, j: c.j, k: c.k, d: c.d };
    this.ajouterBoite(b);
    const mesh = this.meshConstruction(c, this.matConstr);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.scale.setScalar(0.3);
    this.groupe.add(mesh);
    this.animations.push({ mesh, t: 0 });
    this.constructions.set(c.cle, { ...c, boite: b, mesh, pv: c.pv ?? 150, pvMax: c.pv ?? 150 });
  }

  abimerConstruction(cle, pv) {
    const c = this.constructions.get(cle);
    if (!c) return null;
    c.pv = pv;
    const abime = pv < c.pvMax * 0.5;
    if (c.mesh.userData.blender) c.mesh.traverse(o => { if (!o.isMesh) return; o.userData.matOrig ??= o.material; o.material = abime ? materiauAbime(o.userData.matOrig) : o.userData.matOrig; });
    else c.mesh.material = abime ? this.matAbime : this.matConstr;
    return c;
  }

  retirerConstruction(cle) {
    const c = this.constructions.get(cle);
    if (!c) return null;
    this.retirerBoite(c.boite);
    this.groupe.remove(c.mesh);
    this.constructions.delete(cle);
    return c;
  }

  secouer(type, id) { this.secousses.push({ type, id, t: 0 }); }

  animer(dt) {
    this.temps += dt;
    // arbres qui tombent
    for (let n = this.chutes.length - 1; n >= 0; n--) {
      const c = this.chutes[n];
      c.t += dt;
      const k = Math.min(1, c.t / 1.0);
      c.pivot.quaternion.setFromAxisAngle(c.axe, k * k * 1.5);
      if (c.t > 1.3) c.pivot.position.y = c.y - (c.t - 1.3) * 2.5;
      if (c.t > 2.4) { this.groupe.remove(c.pivot); c.pivot.traverse(o => { if (o.material) o.material.dispose(); }); this.chutes.splice(n, 1); }
    }
    // champignons qui s'écrasent quand on rebondit dessus
    for (const t of this.trampolines || []) {
      if (!t.mesh) continue;
      if (t.anim > 0) t.anim = Math.max(0, t.anim - dt * 3);
      const s = 1 - Math.sin(t.anim * Math.PI) * 0.3 * t.anim;
      t.chapeau.scale.set(1 + (1 - s) * 0.8, s, 1 + (1 - s) * 0.8);
    }
    for (const s of this.sources || []) if (s.eau) s.eau.rotation.y += dt * 0.8;
    if (this.rayonsDores) for (const r of this.rayonsDores) r.material.opacity = 0.45 + Math.sin(this.temps * 3) * 0.15;
    for (let n = this.animations.length - 1; n >= 0; n--) {
      const a = this.animations[n];
      a.t += dt * 7;
      a.mesh.scale.setScalar(Math.min(1, 0.3 + a.t * 0.7));
      if (a.t >= 1) this.animations.splice(n, 1);
    }
    if (this.matHerbe) this.matHerbe.userData.uTemps.value = this.temps;
    if (this.uVent) this.uVent.value = this.temps;
    if (this.nuages) this.nuages.rotation.y += dt * 0.004;
    for (const c of this.coffres) {
      if (c.ouvert && c.couvercle && c.ouvreT < 1) {
        c.ouvreT = Math.min(1, c.ouvreT + dt * 3);
        c.couvercle.rotation.x = (1 - Math.pow(1 - c.ouvreT, 3)) * 1.9;
      }
    }
    // Phares qui tournent, projecteurs de l'arène, écran géant animé
    for (const p of this.meshPhares || []) p.rotation.y += dt * 0.8;
    for (const p of this.meshProjecteurs || []) {
      const t = this.temps * 0.9 + p.userData.phase;
      p.rotation.set(Math.sin(t) * 0.45, 0, Math.cos(t * 1.3) * 0.35 + 0.15);
    }
    this.ecranT = (this.ecranT || 0) - dt;
    if (this.ecranT <= 0 && this.dessinerEcrans) { this.ecranT = 0.1; this.dessinerEcrans(this.temps); }
    if (this.secousses.length && this.lotsTroncs) {
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      for (let n = this.secousses.length - 1; n >= 0; n--) {
        const s = this.secousses[n];
        s.t += dt;
        const fin = s.t >= 0.35;
        const ang = fin ? 0 : Math.sin(s.t * 45) * 0.06 * (1 - s.t / 0.35);
        if (s.type === 'arbre') {
          const a = this.arbres[s.id];
          if (!a || !a.vivant) { this.secousses.splice(n, 1); continue; }
          e.set(ang, a.id * 1.7, ang * 0.6); q.setFromEuler(e);
          const [[lt, rt], [lc, rc]] = this.morceauxArbre(a);
          const it = lt && lt.mesh(rt), im = lc && lc.mesh(rc);
          if (a.s2) {
            // arbre de la saison 2 : bois et feuillage ont la même matrice (l'arbre entier)
            if (!im) { this.secousses.splice(n, 1); continue; }
            this.matriceArbreS2(a, q, m4, v, sc);
            for (const [x, ref] of [[it, rt], [im, rc]]) if (x) { x.setMatrixAt(ref.i, m4); x.instanceMatrix.needsUpdate = true; }
            if (fin) this.secousses.splice(n, 1);
            continue;
          }
          if (!it || !im) continue;
          this.matriceTronc(a, q, m4, v, sc); it.setMatrixAt(a.lotT.i, m4);
          this.matriceCouronne(a, q, m4, v, sc);
          im.setMatrixAt(a.lotC.i, m4);
          it.instanceMatrix.needsUpdate = true;
          im.instanceMatrix.needsUpdate = true;
        }
        if (fin) this.secousses.splice(n, 1);
      }
    }
  }

  matriceTronc(a, q, m4, v, sc) {
    if (a.espece === 'cactus') m4.makeScale(0, 0, 0);
    else if (a.espece === 'palmier') m4.compose(v.set(a.x, a.y, a.z), q, sc.set(0.55 * a.s, 6.4 * a.s, 0.55 * a.s));
    else m4.compose(v.set(a.x, a.y, a.z), q, sc.set(a.s, 3.6 * a.s, a.s));
  }
  matriceCouronne(a, q, m4, v, sc) {
    const s = a.s;
    if (a.espece === 'sapin' || a.espece === 'sapinNeige') m4.compose(v.set(a.x, a.y + 1.6 * s, a.z), q, sc.set(2.3 * s, 4.6 * s, 2.3 * s));
    else if (a.espece === 'feuillu') m4.compose(v.set(a.x, a.y + 4.1 * s, a.z), q, sc.set(2.3 * s, 2.0 * s, 2.3 * s));
    else if (a.espece === 'cactus') m4.compose(v.set(a.x, a.y, a.z), q, sc.set(s, s, s));
    else m4.compose(v.set(a.x, a.y + 6.3 * s, a.z), q, sc.set(s, s, s));
  }
  // Arbre entier de la saison 2 (pied du tronc à l'origine) : 10 cm sous le sol (pentes), même échelle s
  matriceArbreS2(a, q, m4, v, sc) { m4.compose(v.set(a.x, a.y + 0.1, a.z), q, sc.set(a.s, a.s, a.s)); }
  // Maison intégrée dessinée avec le modèle de la saison 2 (maison_s2_<id>) : seulement le dessin, les collisions
  // restent celles de modeles/integration.json (copiées à l'identique dans le modèle). De près le modèle complet,
  // au loin sa version légère sans intérieur (THREE.LOD) ; en qualité basse, toujours la version légère.
  maisonS2(m, qualite, ombres) {
    const nom = 's2:maison_s2_' + m.modele.id;
    if (!aModele(nom)) return null;
    const mats = this._matsMaisonsS2 || (this._matsMaisonsS2 = new Map());
    const materiau = mt => {
      if (!mt || mt.toneMapped === false || /^lumiere/.test(mt.name)) return mt; // (parties lumineuses : telles quelles)
      if (!mats.has(mt)) {
        const o = { vertexColors: true, side: mt.side };
        mats.set(mt, qualite === 'basse' ? new THREE.MeshLambertMaterial(o)
          : patcherMaisons(new THREE.MeshStandardMaterial({ ...o, roughness: mt.roughness ?? 0.86, metalness: 0, envMapIntensity: 0.55 })));
      }
      return mats.get(mt);
    };
    const preparer = o => {
      if (o) o.traverse(x => { if (x.isMesh && !/^COL[_.-]/i.test(x.userData.name || x.name || '')) x.material = Array.isArray(x.material) ? x.material.map(materiau) : materiau(x.material); });
      return o;
    };
    const loin = aModele(nom + '_loin') ? preparer(modeleGlb(nom + '_loin', { ombres })) : null;
    const pres = qualite !== 'basse' || !loin ? preparer(modeleGlb(nom, { ombres })) : null;
    if (!pres || !loin) return pres || loin;
    const lod = new THREE.LOD();
    lod.addLevel(pres, 0); lod.addLevel(loin, qualite === 'haute' ? 85 : 55);
    return lod;
  }
  // Les deux morceaux dessinés d'un arbre : [Lots, place] du tronc (ou du bois) et de la couronne (ou du feuillage)
  morceauxArbre(a) {
    const L = a.s2 && this.lotsArbresS2 && this.lotsArbresS2[a.s2];
    if (L) return [[L.t, a.lotT], [L.c, a.lotC]];
    return [[this.lotsTroncs, a.lotT], [this.lotsCouronnes && this.lotsCouronnes[a.espece], a.lotC]];
  }

  // ---------- Création des objets 3D du décor ----------
  // Poids des textures du sol (realisme.js), dans le même ordre de décisions que couleurSol (visuel seulement, aucun tirage) :
  // herbe, forêt, chemin, sable, neige, roche, uni (sol fait par l'homme)
  poidsSol(x, z, h, w) {
    w.fill(0);
    w[h < 1.1 ? SABLE : h > 30 ? NEIGE : h > 22 ? ROCHE : HERBE] = 1;
    if (h >= 0.35) {
      const fd = this.facteur(this.zoneDesert, x, z, 30), fn = this.facteur(this.zoneNeige, x, z, 30);
      if (fd > 0) versPoids(w, SABLE, fd);
      if (fn > 0 && h > 1.2) versPoids(w, NEIGE, fn * (h > 22 ? 1 : 0.95));
    }
    if (h < 1.1 || h > 28) return w;
    for (const l of this.lieux) {
      if (!l.sol) continue;
      const d = Math.hypot(x - l.x, z - l.z);
      if (d > l.rayon + 3) continue;
      versPoids(w, l.sol === 'terre' ? CHEMIN : l.sol === 'neige' ? NEIGE : l.sol === 'sable' ? SABLE : UNI, borner((l.rayon + 3 - d) / 3, 0, 1));
      return w;
    }
    for (const f of this.champs) {
      if (x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1) { w.fill(0); w[Math.floor((x - f.x0) / 1.8) % 2 ? FORET : HERBE] = 1; return w; }
    }
    const dr = this.distanceRoute(x, z);
    if (dr < 3.2) versPoids(w, CHEMIN, borner((3.2 - dr) / 1.2, 0, 1));
    return w;
  }

  creerDecor({ ombres = true, herbe = 1, vegetationFine = true, qualite = 'haute' } = {}) {
    const r = hasard(this.graine + 11);
    this.distants = []; // blocs dessinés seulement près de la caméra (herbe, fleurs, buissons)
    this.qualiteRendu = qualite; this.ombresDecor = ombres;
    // Terrain (saison 2) : relief lisse ; les pentes deviennent de la roche ou de la terre ; les creux et le pied des
    // pentes sont un peu plus sombres (ombre « cuite » dans les couleurs, gratuite en jeu) ; grandes taches de couleur.
    // + rendu réaliste : chaque sommet sait aussi quelles vraies textures mélanger (herbe, forêt, chemin, sable, neige, roche).
    const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
    const poids = new Float32Array(N * N * 7), w7 = new Float32Array(7);
    const b = creerBruit(hasard(this.graine + 7)), bg = creerBruit(hasard(this.graine + 8));
    const c = new THREE.Color(), T2 = new THREE.Color();
    const H = this.H, hA = (ix, iz) => H[Math.min(N - 1, Math.max(0, iz)) * N + Math.min(N - 1, Math.max(0, ix))];
    // (couleurSol puis poidsSol demandent la distance aux routes au même point : on garde la dernière réponse,
    //  pour ne pas faire ce long calcul deux fois par sommet ; même résultat, île préparée plus vite)
    const dRoute = Object.getPrototypeOf(this).distanceRoute;
    let mx = NaN, mz = NaN, mv = 0;
    this.distanceRoute = (x, z) => (x === mx && z === mz ? mv : (mx = x, mz = z, mv = dRoute.call(this, x, z)));
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const k = iz * N + ix, x = -DEMI + ix * PAS, z = -DEMI + iz * PAS, h = H[k];
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      this.couleurSol(x, z, h, b(x / 12, z / 12), c);
      this.poidsSol(x, z, h, w7);
      if (h > 1.2) {
        const gx = (hA(ix + 1, iz) - hA(ix - 1, iz)) / (2 * PAS), gz = (hA(ix, iz + 1) - hA(ix, iz - 1)) / (2 * PAS);
        const pente = Math.hypot(gx, gz);
        if (pente > 0.42 && !this.dansLieu(x, z, 2)) {
          const bio = this.biome(x, z);
          c.lerp(T2.set(bio === 'desert' ? '#b07b4f' : bio === 'neige' ? '#9aa1aa' : pente > 0.95 ? '#8b8a86' : '#7c6a50'), lisse(0.42, 1.0, pente) * 0.85);
          versPoids(w7, bio === 'desert' ? CHEMIN : bio === 'neige' || pente > 0.95 ? ROCHE : FORET, lisse(0.42, 1.0, pente) * 0.85);
        }
        const moy = (hA(ix + 3, iz) + hA(ix - 3, iz) + hA(ix, iz + 3) + hA(ix, iz - 3)) * 0.25;
        c.multiplyScalar(borner(1 - (moy - h) * 0.05, 0.8, 1.04) * (0.94 + bg(x / 70, z / 70) * 0.12));
      }
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      poids.set(w7, k * 7);
    }
    delete this.distanceRoute; // (on revient au calcul normal)
    this.colSol = col; // resservi par dessinerCarte (bien plus rapide que de tout recalculer pixel par pixel)
    // sol de forêt (aiguilles, feuilles mortes) sous les arbres de la prairie
    for (const a of this.arbres) {
      if (a.espece !== 'sapin' && a.espece !== 'feuillu') continue;
      const R = 3.4 * a.s, i0 = Math.max(0, Math.floor((a.x - R + DEMI) / PAS)), i1 = Math.min(N - 1, Math.ceil((a.x + R + DEMI) / PAS));
      const j0 = Math.max(0, Math.floor((a.z - R + DEMI) / PAS)), j1 = Math.min(N - 1, Math.ceil((a.z + R + DEMI) / PAS));
      for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
        const k = iz * N + ix, d = Math.hypot(-DEMI + ix * PAS - a.x, -DEMI + iz * PAS - a.z);
        if (d >= R || poids[k * 7 + HERBE] < 0.5) continue;
        const kk = 0.6 * (1 - d / R) * (1 - d / R);
        for (let j = 0; j < 7; j++) poids[k * 7 + j] *= 1 - kk;
        poids[k * 7 + FORET] += kk;
      }
    }
    // Ombre douce « cuite » dans le sol au pied des arbres, des rochers et des maisons (rendu réaliste : les objets
    // sont posés sur le sol, même de très loin, là où les vraies ombres ne vont pas). Visuel seulement, aucun tirage.
    const occ = new Float32Array(N * N);
    const tache = (cx, cz, R, force) => {
      const i0 = Math.max(0, Math.floor((cx - R + DEMI) / PAS)), i1 = Math.min(N - 1, Math.ceil((cx + R + DEMI) / PAS));
      const j0 = Math.max(0, Math.floor((cz - R + DEMI) / PAS)), j1 = Math.min(N - 1, Math.ceil((cz + R + DEMI) / PAS));
      for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
        const d = Math.hypot(-DEMI + ix * PAS - cx, -DEMI + iz * PAS - cz);
        if (d >= R) continue;
        const u = 1 - d / R, o = force * u * u * (3 - 2 * u), k = iz * N + ix;
        occ[k] = 1 - (1 - occ[k]) * (1 - o); // (plusieurs arbres serrés : sous-bois plus sombre)
      }
    };
    // (tache un peu décalée à l'opposé du soleil de midi, comme une ombre)
    const OMBRE_X = -0.45 / 0.62 * 0.35, OMBRE_Z = -0.32 / 0.62 * 0.35;
    const TACHES = { sapin: [3.4, 3.9, 0.55], sapinNeige: [3.4, 3.9, 0.5], feuillu: [4.0, 4.1, 0.5], palmier: [3.0, 6.3, 0.3], cactus: [1.3, 1.5, 0.3] };
    for (const a of this.arbres) {
      const [R, hc, force] = TACHES[a.espece] || TACHES.feuillu;
      tache(a.x + OMBRE_X * hc * a.s, a.z + OMBRE_Z * hc * a.s, R * a.s, force);
    }
    for (const ro of this.rochers) tache(ro.x, ro.z, 1.6 * ro.s + 0.6, 0.35);
    for (const mm of this.maisons) {
      const i0 = Math.max(0, Math.floor((mm.x0 - 3 + DEMI) / PAS)), i1 = Math.min(N - 1, Math.ceil((mm.x1 + 3 + DEMI) / PAS));
      const j0 = Math.max(0, Math.floor((mm.z0 - 3 + DEMI) / PAS)), j1 = Math.min(N - 1, Math.ceil((mm.z1 + 3 + DEMI) / PAS));
      for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
        const x = -DEMI + ix * PAS, z = -DEMI + iz * PAS;
        const d = Math.hypot(Math.max(mm.x0 - x, 0, x - mm.x1), Math.max(mm.z0 - z, 0, z - mm.z1));
        if (d >= 3) continue;
        const u = 1 - d / 3, k = iz * N + ix;
        occ[k] = 1 - (1 - occ[k]) * (1 - 0.42 * u * u);
      }
    }
    const solA = new Uint8Array(N * N * 4), solB = new Uint8Array(N * N * 4);
    for (let k = 0; k < N * N; k++) {
      for (let j = 0; j < 4; j++) solA[k * 4 + j] = Math.round(poids[k * 7 + j] * 255);
      for (let j = 0; j < 3; j++) solB[k * 4 + j] = Math.round(poids[k * 7 + 4 + j] * 255);
      solB[k * 4 + 3] = Math.round(Math.min(0.8, occ[k]) * 255);
    }
    // Où pousse l'herbe dense autour du joueur (moyenne / haute) : prairie, pas sur les chemins, places, champs ni maisons
    let masqueHerbe = null;
    if (herbe > 0 && qualite !== 'basse') {
      masqueHerbe = new Uint8Array(N * N);
      for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
        const k = iz * N + ix, h = H[k], w = poids[k * 7 + HERBE];
        if (h < 1.25 || h > 20 || w < 0.25) continue;
        const x = -DEMI + ix * PAS, z = -DEMI + iz * PAS;
        if (this.biome(x, z) !== 'prairie' || this.dansChamp(x, z) || this.dansLieu(x, z, 1) || !this.libreDeMaison(x, z, 2.5)) continue;
        masqueHerbe[k] = Math.round(Math.min(1, w * (1 - occ[k] * 0.6)) * 255);
      }
    }
    const tout = new Uint32Array((N - 1) * (N - 1) * 6);
    let ti = 0;
    for (let iz = 0; iz < N - 1; iz++) for (let ix = 0; ix < N - 1; ix++) {
      const a = iz * N + ix, bb = (iz + 1) * N + ix, cc = (iz + 1) * N + ix + 1, d = iz * N + ix + 1;
      tout[ti++] = a; tout[ti++] = bb; tout[ti++] = d; tout[ti++] = bb; tout[ti++] = cc; tout[ti++] = d;
    }
    const g = new THREE.BufferGeometry();
    const aPos = new THREE.BufferAttribute(pos, 3), aCol = new THREE.BufferAttribute(col, 3);
    g.setAttribute('position', aPos); g.setAttribute('color', aCol);
    g.setIndex(new THREE.BufferAttribute(tout, 1));
    g.computeVertexNormals();
    const aNor = g.getAttribute('normal');
    const aSolA = new THREE.BufferAttribute(solA, 4, true), aSolB = new THREE.BufferAttribute(solB, 4, true);
    // 8 × 8 blocs qui partagent les mêmes sommets : three.js ne dessine que ceux qui sont dans la vue
    // (sol réaliste : textures mélangées, relief en moyenne/haute ; voir realisme.js)
    const matSol = materiauSol(qualite);
    this.matSol = matSol;
    const NBT = 8, Q = Math.ceil((N - 1) / NBT);
    for (let bz = 0; bz < NBT; bz++) for (let bx = 0; bx < NBT; bx++) {
      const x0 = bx * Q, x1 = Math.min(N - 1, x0 + Q), z0 = bz * Q, z1 = Math.min(N - 1, z0 + Q);
      if (x1 <= x0 || z1 <= z0) continue;
      const idb = new Uint32Array((x1 - x0) * (z1 - z0) * 6);
      let j = 0, hmin = Infinity, hmax = -Infinity;
      for (let iz = z0; iz < z1; iz++) for (let ix = x0; ix < x1; ix++) {
        const a = iz * N + ix, bb = (iz + 1) * N + ix, cc = (iz + 1) * N + ix + 1, d = iz * N + ix + 1;
        idb[j++] = a; idb[j++] = bb; idb[j++] = d; idb[j++] = bb; idb[j++] = cc; idb[j++] = d;
        const hh = H[a]; if (hh < hmin) hmin = hh; if (hh > hmax) hmax = hh;
      }
      const gb = new THREE.BufferGeometry();
      gb.setAttribute('position', aPos); gb.setAttribute('color', aCol); gb.setAttribute('normal', aNor);
      gb.setAttribute('aSolA', aSolA); gb.setAttribute('aSolB', aSolB);
      gb.setIndex(new THREE.BufferAttribute(idb, 1));
      const cx = -DEMI + (x0 + x1) / 2 * PAS, cz = -DEMI + (z0 + z1) / 2 * PAS, demi = (x1 - x0) * PAS / 2;
      gb.boundingBox = new THREE.Box3(new THREE.Vector3(cx - demi, hmin - 1, cz - demi), new THREE.Vector3(cx + demi, hmax + 1, cz + demi));
      gb.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (hmin + hmax) / 2, cz), Math.hypot(demi * Math.SQRT2, (hmax - hmin) / 2 + 1));
      const bloc = new THREE.Mesh(gb, matSol);
      bloc.receiveShadow = true;
      this.groupe.add(bloc);
    }

    // Bâtiments, vitres, lumières, écrans des postes de jeu
    // (rendu réaliste : léger grain d'enduit / béton, lumière du ciel en moyenne et haute)
    const physique = qualite !== 'basse';
    const matMaisons = patcherMaisons(physique ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.55 }) : new THREE.MeshLambertMaterial({ vertexColors: true }));
    for (const geo of this.geosMaisons) {
      const maisons = new THREE.Mesh(geo, matMaisons);
      maisons.castShadow = ombres; maisons.receiveShadow = true;
      this.groupe.add(maisons);
    }
    if (this.geoVitres) this.groupe.add(new THREE.Mesh(this.geoVitres, new THREE.MeshStandardMaterial({ color: '#bfe6ff', transparent: true, opacity: 0.38, roughness: 0.05, metalness: 0.2 })));
    this.matLumieres = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.7, 1.7, 1.7), toneMapped: false });
    if (this.geoLumieres) this.groupe.add(new THREE.Mesh(this.geoLumieres, this.matLumieres));
    if (this.geoEcrans) this.groupe.add(new THREE.Mesh(this.geoEcrans, new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.3, 1.3, 1.3), toneMapped: false })));
    this.creerAnimations();

    // Arbres (instanciés : un seul objet par espèce)
    const tronc = new THREE.CylinderGeometry(0.28, 0.4, 1, 7); tronc.translate(0, 0.5, 0);
    const sansUV = l => l.map(x => { x.deleteAttribute('uv'); return x; });
    const pin = mergeGeometries(sansUV([
      new THREE.ConeGeometry(1, 0.55, 8).translate(0, 0.27, 0),
      new THREE.ConeGeometry(0.78, 0.5, 8).translate(0, 0.55, 0),
      new THREE.ConeGeometry(0.52, 0.45, 8).translate(0, 0.82, 0),
    ]));
    const pinNeige = pin.clone();
    { const p = pinNeige.attributes.position, cc = new Float32Array(p.count * 3), v = new THREE.Color();
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); v.set(y > 0.62 || (y > 0.3 && y < 0.36) ? '#f4f8fc' : '#2d6b3a'); cc[i * 3] = v.r; cc[i * 3 + 1] = v.g; cc[i * 3 + 2] = v.b; }
      pinNeige.setAttribute('color', new THREE.BufferAttribute(cc, 3)); }
    const feuillu = mergeGeometries(sansUV([
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.IcosahedronGeometry(0.72, 0).translate(0.62, -0.18, 0.25),
      new THREE.IcosahedronGeometry(0.66, 0).translate(-0.55, -0.1, -0.35),
      new THREE.IcosahedronGeometry(0.6, 0).translate(0.1, 0.55, -0.1),
    ]));
    const cactus = mergeGeometries(sansUV([
      new THREE.CylinderGeometry(0.32, 0.36, 3, 8).translate(0, 1.5, 0), new THREE.SphereGeometry(0.32, 8, 6).translate(0, 3, 0),
      new THREE.CylinderGeometry(0.17, 0.17, 0.6, 8).rotateZ(Math.PI / 2).translate(0.5, 1.3, 0), new THREE.CylinderGeometry(0.2, 0.2, 1.0, 8).translate(0.78, 1.8, 0), new THREE.SphereGeometry(0.2, 8, 6).translate(0.78, 2.3, 0),
      new THREE.CylinderGeometry(0.17, 0.17, 0.6, 8).rotateZ(Math.PI / 2).translate(-0.5, 1.9, 0), new THREE.CylinderGeometry(0.2, 0.2, 0.8, 8).translate(-0.78, 2.3, 0), new THREE.SphereGeometry(0.2, 8, 6).translate(-0.78, 2.7, 0),
    ]));
    const feuilles = [];
    for (let k = 0; k < 8; k++) feuilles.push(new THREE.BoxGeometry(2.8, 0.05, 0.55).translate(1.4, 0, 0).rotateZ(-0.38 - (k % 2) * 0.15).rotateY(k / 8 * Math.PI * 2));
    for (let k = 0; k < 3; k++) feuilles.push(new THREE.SphereGeometry(0.18, 8, 6).translate(Math.cos(k * 2.1) * 0.25, -0.2, Math.sin(k * 2.1) * 0.25));
    const palme = mergeGeometries(sansUV(feuilles.map(x => x.index ? x : x)));
    { const p = palme.attributes.position, cc = new Float32Array(p.count * 3), v = new THREE.Color();
      for (let i = 0; i < p.count; i++) { v.set(p.getY(i) < -0.05 && Math.hypot(p.getX(i), p.getZ(i)) < 0.5 ? '#6b4423' : '#3f9a3a'); cc[i * 3] = v.r; cc[i * 3 + 1] = v.g; cc[i * 3 + 2] = v.b; }
      palme.setAttribute('color', new THREE.BufferAttribute(cc, 3)); }
    // Formes modélisées (modeles/vegetation_v001.glb) à la place des formes faites en code : mêmes unités, donc mêmes
    // échelles et mêmes teintes par instance. Leurs couleurs par sommet (gris clair = relief, ou vraies couleurs pour le
    // palmier et le sapin enneigé) se multiplient par la teinte de l'instance.
    // (≈ 370 000 triangles au lieu de 95 000 sur toute l'île : seulement en qualité haute ou moyenne)
    const veg = INTEGRATION.vegetation && vegetationFine ? nom => geometrieGlb('inst_' + nom) : () => null;
    const troncV = veg('tronc');
    const geos = { sapin: veg('sapin') || pin, sapinNeige: veg('sapin_neige') || pinNeige, feuillu: veg('feuillu') || feuillu, cactus: veg('cactus') || cactus, palmier: veg('palmier') || palme };
    const aCouleurs = g => !!g.attributes.color;
    const LOIN = 170; // au-delà, les blocs d'arbres prennent les formes simples du code
    const simples = { sapin: pin, sapinNeige: pinNeige, feuillu, cactus, palmier: palme };
    this.uVent = { value: 0 };
    const vent = herbe > 0; // pas en qualité basse
    const matArbre = (g, side = THREE.FrontSide, force = false, bouge = false) => {
      const m = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, vertexColors: force || aCouleurs(g), side });
      if (bouge && vent) {
        m.onBeforeCompile = sh => {
          sh.uniforms.uVent = this.uVent;
          sh.vertexShader = 'uniform float uVent;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
            #ifdef USE_INSTANCING
            float phA = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.11;
            float kA = max(position.y + 0.6, 0.0);
            transformed.x += sin(uVent * 1.3 + phA) * 0.05 * kA;
            transformed.z += cos(uVent * 1.05 + phA) * 0.04 * kA;
            #endif`);
        };
        m.customProgramCacheKey = () => 'arbre-vent';
      }
      return m;
    };
    // rendu réaliste : écorce texturée sur les troncs ; couronnes arrondies, tachetées, lumière qui passe à travers
    this.lotsTroncs = new Lots(troncV || tronc, materiauTronc(qualite, aCouleurs(troncV || tronc)), { ombres, loin: troncV ? { geo: tronc, mat: materiauTronc(qualite, false), d: LOIN } : null });
    const CENTRES = { sapin: 0.45, sapinNeige: 0.45, feuillu: 0, palmier: -0.1 };
    const matCouronne = (g, esp, side, force, bouge) => {
      if (esp === 'cactus') return matArbre(g, side, force, bouge);
      const o = { color: '#ffffff', vertexColors: force || aCouleurs(g), side };
      const m = physique ? new THREE.MeshStandardMaterial({ ...o, roughness: 0.82, metalness: 0, envMapIntensity: 0.6 }) : new THREE.MeshLambertMaterial(o);
      if (side === THREE.FrontSide) m.shadowSide = THREE.BackSide; // (pas de petites rayures d'ombre sur le feuillage arrondi)
      return patcherFeuillage(m, { centreY: CENTRES[esp], vent: bouge && vent ? this.uVent : null, arrondi: esp === 'palmier' ? 0.3 : 0.6, cle: 'couronne' + (physique ? 'P' : 'L') + (o.vertexColors ? 'c' : '') + (side === THREE.DoubleSide ? 'd' : '') });
    };
    this.lotsCouronnes = {};
    for (const esp of Object.keys(geos)) {
      const side = esp === 'palmier' ? THREE.DoubleSide : THREE.FrontSide, vc = esp === 'sapinNeige' || esp === 'palmier';
      const bouge = esp !== 'cactus';
      const loin = geos[esp] !== simples[esp] ? { geo: simples[esp], mat: matCouronne(simples[esp], esp, side, vc, bouge), d: LOIN } : null;
      this.lotsCouronnes[esp] = new Lots(geos[esp], matCouronne(geos[esp], esp, side, vc, bouge), { ombres, loin });
    }
    // (couleurs plus naturelles que les verts « dessin animé » de la saison 1 ; même choix par arbre)
    const COULEURS = {
      sapin: ['#2f5b31', '#29502d', '#36623a', '#24472d', '#305735'], feuillu: ['#53803a', '#4a7533', '#5d8a3f', '#679245', '#447036'],
      cactus: ['#587a4c', '#628455', '#4f6f45'], sapinNeige: ['#ffffff', '#f0f6ff'], palmier: ['#e8f0d8', '#d8e8c8'],
    };
    const AUTOMNE = ['#c2782c', '#cba13c', '#b3512d', '#ad6a2e'];
    const BOIS_T = ['#7a4e2a', '#6b4423', '#8a5a33'];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    // Saison 2 : arbres entiers modélisés (modeles/deco_saison2_v001.glb), variante a ou b choisie par hachage des
    // coordonnées (aucun tirage). Le bois (écorce réaliste) et le feuillage (realisme.js) sont deux morceaux dessinés avec
    // la même matrice. De près : le modèle complet (moyenne, haute) ou sa version légère (basse) ; au loin : la version
    // légère (moyenne, haute) ou les formes simples du code, à la couleur moyenne du modèle (basse).
    const S2 = formesS2();
    this.lotsArbresS2 = {};
    // (les modèles de la saison 2 ont plus de triangles : leur forme détaillée est gardée moins loin, par blocs de 208 m)
    const LOIN_S2 = vegetationFine ? 70 : 40, LOIN_R2 = vegetationFine ? 60 : 30;
    const REF_BOIS = new THREE.Color('#734a27'); // (même brun de référence que materiauTronc)
    const matBoisS2 = S2 ? (vent ? ventS2(ecorceS2(materiauTronc(qualite, true)), this.uVent) : ecorceS2(materiauTronc(qualite, true))) : null;
    const matsFeuillesS2 = {};
    const matFeuillesS2 = f => {
      if (matsFeuillesS2[f.espece]) return matsFeuillesS2[f.espece];
      const o = { color: '#ffffff', vertexColors: true, side: f.double ? THREE.DoubleSide : THREE.FrontSide };
      let m = physique ? new THREE.MeshStandardMaterial({ ...o, roughness: f.espece === 'cactus' ? 0.7 : 0.82, metalness: 0, envMapIntensity: 0.6 }) : new THREE.MeshLambertMaterial(o);
      if (!f.double) m.shadowSide = THREE.BackSide; // (pas de petites rayures d'ombre sur le feuillage arrondi)
      if (f.espece !== 'cactus') {
        m = patcherFeuillage(m, { centreY: f.centreY, vent: null, arrondi: f.espece === 'palmier' ? 0.3 : 0.5, cle: 'couronneS2' + (physique ? 'P' : 'L') + (f.double ? 'd' : '') });
        if (vent) m = ventS2(m, this.uVent);
      }
      return (matsFeuillesS2[f.espece] = m);
    };
    // formes simples du code dans le repère d'un arbre entier (pied 10 cm sous le sol), à la couleur moyenne du modèle
    const simpleS2 = (g, ty, sx, sy, sz, couleur) => uniS2(g, couleur, new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(0, ty, 0));
    // sapin enneigé lointain (basse) : la forme du code garde sa neige blanche et ses aiguilles vertes (une seule couleur
    // moyenne en ferait une tache gris-vert pâle, sans le contraste blanc / vert qu'on voyait avant à l'accueil)
    const pinNeigeS2 = () => { const s = pinNeige.index ? pinNeige.toNonIndexed() : pinNeige.clone(); s.deleteAttribute('uv'); return s.applyMatrix4(new THREE.Matrix4().makeScale(2.3, 4.6, 2.3).setPosition(0, 1.5, 0)); };
    const lotsArbreS2 = nom => {
      if (this.lotsArbresS2[nom]) return this.lotsArbresS2[nom];
      const f = S2.arbres[nom], esp = f.espece, pres = vegetationFine ? f.complet : f.leger;
      let loin = f.leger;
      if (!vegetationFine) {
        const palm = esp === 'palmier';
        loin = {
          bois: f.moyBois ? simpleS2(tronc, -0.1, palm ? 0.55 : 1, palm ? 6.4 : 3.6, palm ? 0.55 : 1, f.moyBois) : null,
          feuilles: esp === 'feuillu' ? simpleS2(feuillu, 4.0, 2.3, 2.0, 2.3, f.moyFeuilles) : esp === 'cactus' ? simpleS2(cactus, -0.1, 1, 1, 1, f.moyFeuilles)
            : palm ? simpleS2(palme, 6.2, 1, 1, 1, f.moyFeuilles) : esp === 'sapinNeige' ? pinNeigeS2() : simpleS2(pin, 1.5, 2.3, 4.6, 2.3, f.moyFeuilles),
        };
      }
      const mF = matFeuillesS2(f), aLoin = loin.feuilles !== pres.feuilles;
      // au loin, bois et feuillage ne font qu'une forme (un seul dessin par bloc) avec le matériau du feuillage ;
      // le bois détaillé (écorce) n'est gardé que de près, jusqu'à la même limite que le feuillage détaillé
      const geoLoin = aLoin ? (loin.bois ? fusionS2(loin.bois, loin.feuilles) : loin.feuilles) : null;
      return (this.lotsArbresS2[nom] = {
        t: pres.bois ? new Lots(pres.bois, matBoisS2, { ombres, distance: aLoin ? LOIN_S2 + BLOC * (0.5 - 0.71) : Infinity }) : null,
        c: new Lots(pres.feuilles, mF, { ombres, loin: aLoin ? { geo: geoLoin, mat: mF, d: LOIN_S2 } : null }),
      });
    };
    for (const a of this.arbres) {
      const nomsS2 = S2 && S2.especes[a.espece];
      if (nomsS2) {
        const nom = nomsS2[Math.floor(hacher(a.x, a.z, 1) * nomsS2.length)], f = S2.arbres[nom], L = lotsArbreS2(nom);
        e.set(0, a.id * 1.7, 0); q.setFromEuler(e);
        this.matriceArbreS2(a, q, m4, v, sc);
        a.s2 = nom;
        // teintes : mêmes choix qu'avant (bois, palette, automne), rapprochées des vraies couleurs du modèle
        // (bois : sa couleur moyenne visée = le brun de référence de l'écorce réaliste, un peu plus clair ou foncé selon
        // l'arbre comme avant ; sinon l'écorce de realisme.js vire au gris-bleu)
        const kB = a.espece === 'palmier' ? [1.12, 1.06, 1] : [[1, 1, 1], [0.86, 0.86, 0.86], [1.14, 1.12, 1.08]][a.id % 3];
        a.lotT = L.t ? L.t.ajouter(a.x, a.z, m4, teinteS2(c, [REF_BOIS.r * kB[0], REF_BOIS.g * kB[1], REF_BOIS.b * kB[2]], f.moyBois, 0)) : null;
        const l = COULEURS[a.espece], reel = a.espece === 'sapinNeige' || a.espece === 'palmier';
        c.set(a.espece === 'feuillu' && a.teinte > 0.86 ? AUTOMNE[Math.floor((a.teinte - 0.86) / 0.14 * 4)] : l[Math.floor(a.teinte * l.length) % l.length]);
        const voulu = reel ? f.moyFeuilles.map((x, i) => x * [c.r, c.g, c.b][i]) : [c.r * 0.95, c.g * 0.95, c.b * 0.95];
        a.lotC = L.c.ajouter(a.x, a.z, m4, teinteS2(c, voulu, f.moyFeuilles, reel ? 0.35 : 0.2));
        continue;
      }
      e.set(a.espece === 'palmier' ? 0.08 : 0, a.id * 1.7, 0); q.setFromEuler(e);
      this.matriceTronc(a, q, m4, v, sc);
      a.lotT = this.lotsTroncs.ajouter(a.x, a.z, m4, c.set(a.espece === 'palmier' ? '#a07a50' : BOIS_T[a.id % 3]));
      this.matriceCouronne(a, q, m4, v, sc);
      const l = COULEURS[a.espece];
      a.lotC = this.lotsCouronnes[a.espece].ajouter(a.x, a.z, m4, c.set(a.espece === 'feuillu' && a.teinte > 0.86 ? AUTOMNE[Math.floor((a.teinte - 0.86) / 0.14 * 4)] : l[Math.floor(a.teinte * l.length) % l.length]));
    }
    this.lotsTroncs.construire(this.groupe, this.distants);
    for (const lot of Object.values(this.lotsCouronnes)) lot.construire(this.groupe, this.distants);
    for (const L of Object.values(this.lotsArbresS2)) { if (L.t) L.t.construire(this.groupe, this.distants); L.c.construire(this.groupe, this.distants); }

    // Rochers
    // (3 formes modélisées qui alternent ; sinon le dodécaèdre du code. ro.forme / ro.iRocher = sa place dans this.iRochersFormes)
    // Saison 2 : les 3 rochers de deco_saison2_v001.glb (forme choisie par hachage) ; au loin, un dodécaèdre de leur couleur
    const rS2 = S2 && S2.rochers.length ? S2.rochers : null;
    if (rS2) {
      const matR = materiauRocher(qualite, true); // (roche texturée, realisme.js)
      this.lotsRochers = rS2.map(f => new Lots(f.geo, matR, { ombres, loin: { geo: f.loin, mat: matR, d: LOIN_R2 } }));
      for (const ro of this.rochers) ro.forme = Math.floor(hacher(ro.x, ro.z, 2) * rS2.length);
    } else {
      const formesR = [veg('rocher_1'), veg('rocher_2'), veg('rocher_3')].filter(Boolean);
      if (!formesR.length) formesR.push(new THREE.DodecahedronGeometry(1, 0));
      for (const ro of this.rochers) ro.forme = ro.id % formesR.length;
      this.lotsRochers = formesR.map(g => new Lots(g, materiauRocher(qualite, aCouleurs(g)), { ombres })); // (roche texturée, realisme.js)
    }
    const GRIS = { prairie: ['#9a9ea6', '#8a8f98', '#a7a29a', '#7f858e'], desert: ['#c98b5a', '#b8774a', '#d49a68'], neige: ['#cfd6de', '#b9c2cc', '#dfe5ec'] };
    for (const ro of this.rochers) {
      e.set(0.3, ro.rot, 0.2); q.setFromEuler(e);
      m4.compose(v.set(ro.x, ro.y, ro.z), q, sc.set(ro.s * 1.1, ro.s * 0.85, ro.s));
      const l = GRIS[ro.biome] || GRIS.prairie;
      c.set(l[Math.floor(ro.teinte * l.length)]);
      // (rochers de la montagne : assez clairs pour que realisme.js pose de la neige dessus, comme avant)
      if (rS2) { const k = ro.biome === 'neige' ? 1.15 : 0.75; teinteS2(c, [c.r * k, c.g * k, c.b * k], rS2[ro.forme].moy, ro.biome === 'neige' ? 0 : 0.5); }
      ro.lot = this.lotsRochers[ro.forme].ajouter(ro.x, ro.z, m4, c);
    }
    for (const lot of this.lotsRochers) lot.construire(this.groupe, rS2 ? this.distants : undefined);

    this.creerVegetation(r, herbe, ombres, vegetationFine);
    if (S2) this.poserReveil(S2, physique, ombres); // objets du « Grand Réveil » (saison 2), purement décoratifs
    if (indicesDuMoment()) { // indices de la prochaine collab (js/saison.js), purement décoratifs : jamais bloquants
      try { this.poserIndicesCollab(indicesDuMoment()); } catch (e) { console.warn('Indices de la collab pas posés', e); }
    }
    // herbe dense autour du joueur (realisme.js) : un tapis qui suit la caméra (haute : plus dense et plus loin)
    if (masqueHerbe && this.matHerbe) {
      const haute = qualite === 'haute';
      this.herbeProche = creerHerbeProche({ H, masque: masqueHerbe, n: N, pas: PAS, demi: DEMI, nombre: haute ? 26000 : 10000, taille: haute ? 56 : 40, uTemps: this.matHerbe.userData.uTemps });
      this.groupe.add(this.herbeProche);
    }

    // Coffres (le couvercle s'ouvre)
    this.matCoffre = new THREE.MeshLambertMaterial({ color: '#e0a91f', emissive: '#7a5200', emissiveIntensity: 0.9 });
    this.matCoffreOuvert = new THREE.MeshLambertMaterial({ color: '#b98a22' });
    const matBois = new THREE.MeshLambertMaterial({ color: '#7a4a24' });
    const matFer = new THREE.MeshLambertMaterial({ color: '#3d3f45' });
    const matTresor = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe27a').multiplyScalar(1.5), toneMapped: false });
    const coffreBlender = modeleBlender('coffre');
    for (const co of this.coffres) {
      const gr = new THREE.Group();
      if (coffreBlender) {
        // Coffre fait dans Blender : la base porte le couvercle (pivot = charnière à l'arrière)
        const modele = coffreBlender.clone();
        let pivot = null;
        const parties = [];
        modele.traverse(o => {
          // (dans objets.glb le couvercle s'appelle « couvercle » ; « coffre_couvercle » dans les coffres livrés ensuite)
          if (['coffre_couvercle', 'couvercle'].includes(o.userData.name || o.name) && !pivot) pivot = o;
          if (!o.isMesh) return;
          if (o.material.name === 'or_coffre') { o.material = this.matCoffre; parties.push(o); }
          else if (o.material.name === 'tresor') o.material = matTresor;
        });
        gr.add(modele);
        gr.position.set(co.x, co.y, co.z); gr.rotation.y = co.rot;
        gr.traverse(o => { o.castShadow = ombres; });
        co.mesh = gr; co.couvercle = pivot; co.parties = parties; co.ouvreT = 0;
        this.groupe.add(gr);
        continue;
      }
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.7), matBois); base.position.y = 0.28;
      const or = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 0.6), matTresor); or.position.y = 0.53;
      const bandes = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.12, 0.74), this.matCoffre); bandes.position.y = 0.12;
      const pivot = new THREE.Group(); pivot.position.set(0, 0.55, 0.35);
      const cou = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.28, 0.74), this.matCoffre); cou.position.set(0, 0.14, -0.37);
      const serrure = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.04), matFer); serrure.position.set(0, 0.04, -0.75);
      pivot.add(cou, serrure);
      gr.add(base, or, bandes, pivot);
      gr.position.set(co.x, co.y, co.z); gr.rotation.y = co.rot;
      gr.traverse(o => { o.castShadow = ombres; });
      co.mesh = gr; co.couvercle = pivot; co.parties = [bandes, cou]; co.ouvreT = 0;
      this.groupe.add(gr);
    }

    // Maisons faites dans Blender (modeles/integration.json)
    // (saison 2 : les 4 maisons de deco_saison2_v001.glb à la place, mêmes empreintes, mêmes collisions ; voir maisonS2)
    for (const m of this.maisonsModeles || []) {
      const v = (S2 && this.maisonS2(m, qualite, ombres)) || (m.modele.objet && modeleGlb('maison:' + m.modele.id + ':' + m.modele.objet, { ombres })) || m.modele.scene.clone(true);
      v.traverse(o => { if (o.isMesh) { o.castShadow = ombres; o.receiveShadow = true; if (/^COL[_.-]/i.test(o.userData.name || o.name || '')) o.visible = false; } });
      v.position.set(m.x, m.h0, m.z); v.rotation.y = m.angle;
      this.groupe.add(v);
    }

    // Coffres dorés : plus gros, plus brillants, avec un rayon de lumière
    this.matCoffreDore = new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#b37400', emissiveIntensity: 1.1, metalness: 0.75, roughness: 0.25 });
    this.rayonsDores = [];
    const geoRayonDore = new THREE.CylinderGeometry(0.35, 0.6, 14, 14, 1, true).translate(0, 7, 0);
    for (const co of this.coffres) {
      if (!co.dore || !co.mesh) continue;
      for (const p of co.parties || []) p.material = this.matCoffreDore;
      co.mesh.scale.setScalar(1.18);
      if (co.secret) continue; // pas de rayon de lumière : il dépasserait du toit et trahirait la salle secrète
      const rayon = new THREE.Mesh(geoRayonDore, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd23f').multiplyScalar(1.5), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
      rayon.position.set(co.x, co.y, co.z);
      co.rayon = rayon; this.rayonsDores.push(rayon);
      this.groupe.add(rayon);
    }

    // Champignons rebondissants
    const matPied = new THREE.MeshLambertMaterial({ color: '#f3ead8' });
    const matChapeau = new THREE.MeshLambertMaterial({ color: '#c44dff', emissive: '#4a0f6b', emissiveIntensity: 0.6 });
    const matPois = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2a8').multiplyScalar(1.4), toneMapped: false });
    const geoPied = new THREE.CylinderGeometry(0.35, 0.5, 0.8, 12).translate(0, 0.4, 0);
    const geoChap = new THREE.SphereGeometry(1.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); geoChap.scale(1, 0.55, 1);
    const geoDessous = new THREE.CircleGeometry(1.2, 20).rotateX(Math.PI / 2);
    const geoPois = new THREE.SphereGeometry(0.16, 8, 6);
    for (const t of this.trampolines) {
      const bl = modeleGlb('trampoline', { ombres });
      if (bl) {
        // champignon Blender : il s'écrase en entier quand on rebondit dessus
        const g = new THREE.Group(); g.add(bl);
        g.position.set(t.x, t.y, t.z); g.rotation.y = t.id * 1.3;
        t.mesh = g; t.chapeau = bl;
        this.groupe.add(g);
        continue;
      }
      const g = new THREE.Group();
      const pied = new THREE.Mesh(geoPied, matPied);
      const chap = new THREE.Group(); chap.position.y = 0.75;
      chap.add(new THREE.Mesh(geoChap, matChapeau), new THREE.Mesh(geoDessous, matPied));
      for (let k = 0; k < 7; k++) {
        const a = k / 7 * Math.PI * 2 + 0.3, rr = k === 6 ? 0 : 0.75, el = k === 6 ? 0.66 : 0.42;
        const p = new THREE.Mesh(geoPois, matPois); p.position.set(Math.cos(a) * rr, el, Math.sin(a) * rr); p.scale.y = 0.5; chap.add(p);
      }
      g.add(pied, chap);
      g.position.set(t.x, t.y, t.z);
      g.traverse(o => { if (o.isMesh) o.castShadow = ombres; });
      t.mesh = g; t.chapeau = chap;
      this.groupe.add(g);
    }

    // Fontaines de soin
    const matPierre = new THREE.MeshLambertMaterial({ color: '#b9b4a8', flatShading: true });
    const matEauSoin = new THREE.MeshBasicMaterial({ color: new THREE.Color('#5bffb0').multiplyScalar(1.2), transparent: true, opacity: 0.8, toneMapped: false });
    for (const so of this.sources) {
      const bl = modeleGlb('fontaine', { ombres });
      if (bl) {
        bl.position.set(so.x, so.y, so.z);
        so.mesh = bl; so.eau = null;
        this.groupe.add(bl);
        continue;
      }
      const g = new THREE.Group();
      const bord = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.75, 0.55, 16, 1, true), matPierre); bord.position.y = 0.27;
      const bordH = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.13, 6, 20), matPierre); bordH.rotation.x = Math.PI / 2; bordH.position.y = 0.55;
      const eau = new THREE.Mesh(new THREE.CircleGeometry(1.55, 20).rotateX(-Math.PI / 2), matEauSoin); eau.position.y = 0.42;
      const colonne = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.3, 10), matPierre); colonne.position.y = 0.9;
      const vasque = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.25, 0.25, 12), matPierre); vasque.position.y = 1.6;
      const croix = new THREE.Group(); croix.position.y = 2.2;
      croix.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.16), matEauSoin), new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), matEauSoin));
      g.add(bord, bordH, eau, colonne, vasque, croix);
      g.position.set(so.x, so.y, so.z);
      g.traverse(o => { if (o.isMesh && o.material === matPierre) o.castShadow = ombres; });
      so.mesh = g; so.eau = croix;
      this.groupe.add(g);
    }

    // Nuages
    const matNuage = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#c8d8ea', emissiveIntensity: 0.35 });
    const rr = hasard(this.graine + 3);
    const gn = [];
    for (let n = 0; n < 32 * SURFACE; n++) {
      const cx = (rr() - 0.5) * DEMI * 3.4, cy = 215 + rr() * 60, cz = (rr() - 0.5) * DEMI * 3.4; // au-dessus du dirigeable
      const nb = 3 + Math.floor(rr() * 4);
      for (let p = 0; p < nb; p++) {
        const bx = new THREE.BoxGeometry(12 + rr() * 16, 5 + rr() * 5, 10 + rr() * 12);
        bx.deleteAttribute('uv');
        bx.translate(cx + (rr() - 0.5) * 24, cy + rr() * 4, cz + (rr() - 0.5) * 16);
        gn.push(bx);
      }
    }
    this.nuages = new THREE.Mesh(mergeGeometries(gn), matNuage);
    // (plus affichés : de vrais nuages sont peints dans le ciel dans toutes les qualités, effets.js ; gardés pour les
    //  tirages de « rr », qui placent aussi les îles au loin)
    this.nuages.visible = false;
    this.groupe.add(this.nuages);

    // Îles au loin
    const loin = new THREE.MeshLambertMaterial({ color: '#4f6a4c' }); // (plus sombres et adoucies : on les voit à travers l'air)
    for (let n = 0; n < 8; n++) {
      const a = n / 8 * Math.PI * 2 + rr(), d = DEMI * 2.3 + rr() * 300;
      const ile = new THREE.Mesh(new THREE.ConeGeometry(60 + rr() * 100, 25 + rr() * 60, 7), loin);
      ile.position.set(Math.cos(a) * d, -2, Math.sin(a) * d);
      ile.scale.z = 0.6 + rr() * 0.6;
      this.groupe.add(ile);
    }
    // petits objets (coffres, champignons, fontaines) : dessinés seulement à moins de 170 à 420 m de la caméra
    for (const co of this.coffres) if (co.mesh) this.distants.push({ mesh: co.mesh, x: co.x, z: co.z, d: co.dore ? 420 : 170 });
    for (const t of this.trampolines || []) if (t.mesh) this.distants.push({ mesh: t.mesh, x: t.x, z: t.z, d: 220 });
    for (const s of this.sources || []) if (s.mesh) this.distants.push({ mesh: s.mesh, x: s.x, z: s.z, d: 260 });
  }

  // Écrans de la collab de la saison (le Labo de Bip, collab LinkCode ; la Pizzeria Orbitale, collab Pizza Fusée, dès le 1er janvier 2027), drapeaux, panneaux, phares et projecteurs
  creerAnimations() {
    const NEON = { cyan: '#5ef3ff', violet: '#7c4dff', lavande: '#b79bff', nuit: '#120a2a' };
    const toile = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; };
    // le visage de Bip le robot (LinkCode) : écran sombre bordé de violet, yeux en pilules et sourire cyan (clin d'œil de temps en temps)
    const bip = (g, x, y, t, temps = 0) => {
      const l = t * 1.5, hh = t, r = t * 0.22;
      g.fillStyle = '#1d1733'; g.strokeStyle = NEON.violet; g.lineWidth = Math.max(2, t / 10);
      g.beginPath(); g.roundRect(x - l / 2, y - hh / 2, l, hh, r); g.fill(); g.stroke();
      g.shadowColor = NEON.cyan; g.shadowBlur = t / 5; g.fillStyle = NEON.cyan;
      const cligne = Math.sin(temps * 1.3) > 0.97 ? 0.15 : 1;
      for (const s of [-1, 1]) { g.beginPath(); g.roundRect(x + s * l * 0.2 - t * 0.07, y - hh * 0.22 - t * 0.14 * cligne, t * 0.14, t * 0.28 * cligne, t * 0.07); g.fill(); }
      g.lineWidth = Math.max(2, t / 12); g.strokeStyle = NEON.cyan; g.beginPath(); g.arc(x, y + hh * 0.05, l * 0.18, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
      g.shadowBlur = 0;
    };
    const titre = (g, txt, x, y, t, couleur = '#ffffff') => {
      g.font = `900 ${t}px Orbitron, 'Lilita One', system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = NEON.cyan; g.shadowBlur = t / 4; g.fillStyle = couleur; g.fillText(txt, x, y); g.shadowBlur = 0;
    };
    const statiques = [];
    const dessin = {
      geant: (g, w, h, t) => {
        const d = g.createLinearGradient(0, 0, w, h);
        d.addColorStop(0, `hsl(${(258 + Math.sin(t * 0.5) * 14)}, 70%, 13%)`); d.addColorStop(1, `hsl(${(232 + Math.cos(t * 0.4) * 18)}, 65%, 10%)`);
        g.fillStyle = d; g.fillRect(0, 0, w, h);
        // pluie de 0 et de 1
        g.font = '700 12px monospace'; g.textAlign = 'center';
        for (let i = 0; i < 26; i++) for (let j = 0; j < 4; j++) {
          const y = ((t * (30 + (i * 37) % 40) + i * 53 + j * 60) % (h + 20)) - 10;
          g.fillStyle = j ? NEON.violet + '99' : NEON.cyan + 'aa'; g.fillText((i * 7 + j + Math.floor(t * 2)) % 2 ? '1' : '0', 10 + i * (w - 20) / 25, y);
        }
        bip(g, w * 0.26, h * 0.42, 70 + Math.sin(t * 4) * 3, t);
        titre(g, 'LINKCODE', w * 0.66, h * 0.33, 40, NEON.lavande);
        g.font = '900 16px Orbitron, system-ui'; g.fillStyle = NEON.cyan; g.textAlign = 'center'; g.fillText('APPRENDS À CODER AVEC BIP', w * 0.66, h * 0.55);
        const msg = '★ COLLAB NATX ROYALE × LINKCODE ★ BIENVENUE AU LABO DE BIP ★ ';
        g.font = '700 16px Orbitron, system-ui'; g.fillStyle = '#ffffff'; g.textAlign = 'left';
        const dec = (t * 60) % (msg.length * 11);
        g.fillText(msg + msg, 10 - dec, h - 14);
        g.strokeStyle = NEON.violet; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
      },
      cote: (g, w, h) => { g.fillStyle = NEON.nuit; g.fillRect(0, 0, w, h); bip(g, w / 2, h * 0.4, 52); g.font = '900 15px Orbitron, system-ui'; g.fillStyle = NEON.lavande; g.textAlign = 'center'; g.fillText('NATX × LINKCODE', w / 2, h * 0.84); g.strokeStyle = NEON.violet; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4); },
      logo: (g, w, h) => { g.fillStyle = NEON.nuit; g.fillRect(0, 0, w, h); titre(g, '</>', w * 0.18, h / 2, 34, NEON.cyan); g.font = '900 22px Orbitron, system-ui'; g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.fillText('LABO DE BIP', w * 0.62, h / 2); },
      drapeau: (g, w, h) => { const d = g.createLinearGradient(0, 0, 0, h); d.addColorStop(0, NEON.violet); d.addColorStop(1, NEON.nuit); g.fillStyle = d; g.fillRect(0, 0, w, h); bip(g, w / 2, h * 0.32, 34); g.save(); g.translate(w / 2, h * 0.72); g.rotate(-Math.PI / 2); titre(g, '</>', 0, 0, 30, NEON.cyan); g.restore(); },
      pub: (g, w, h) => { g.fillStyle = NEON.nuit; g.fillRect(0, 0, w, h); bip(g, w * 0.5, h * 0.36, 62); g.font = '900 17px Orbitron, system-ui'; g.fillStyle = NEON.lavande; g.textAlign = 'center'; g.fillText('COLLAB · VIENS AU LABO DE BIP !', w / 2, h * 0.8); g.strokeStyle = NEON.cyan; g.lineWidth = 5; g.strokeRect(3, 3, w - 6, h - 6); },
    };
    // Collab Pizza Fusée (à partir du 1er janvier 2027, js/saison.js) : mêmes écrans, aux couleurs de la pizzeria de l'espace
    if (COLLAB_ACTIVE.rarete === 'pizza_fusee') {
      const P = { nuit: '#1b1f4a', tomate: '#e8432e', fromage: '#ffc53d', croute: '#d8893b', basilic: '#3fae49', flamme: '#ff7a1a' };
      // le logo : une part de pizza en forme de fusée (pointe en haut, flamme en bas)
      const part = (g, x, y, t, temps = 0) => {
        const fl = 0.75 + Math.sin(temps * 18) * 0.12;
        g.save(); g.translate(x, y);
        g.shadowColor = P.flamme; g.shadowBlur = t / 4;
        g.fillStyle = P.flamme; g.beginPath(); g.moveTo(-t * 0.22, t * 0.5); g.quadraticCurveTo(0, t * (0.5 + 0.55 * fl), t * 0.22, t * 0.5); g.fill();
        g.fillStyle = P.fromage; g.beginPath(); g.moveTo(-t * 0.11, t * 0.5); g.quadraticCurveTo(0, t * (0.5 + 0.3 * fl), t * 0.11, t * 0.5); g.fill();
        g.shadowBlur = 0;
        g.fillStyle = P.croute; g.beginPath(); g.roundRect(-t * 0.36, t * 0.34, t * 0.72, t * 0.18, t * 0.08); g.fill();
        g.fillStyle = P.fromage; g.beginPath(); g.moveTo(0, -t * 0.62); g.lineTo(t * 0.32, t * 0.36); g.lineTo(-t * 0.32, t * 0.36); g.closePath(); g.fill();
        g.fillStyle = P.tomate;
        for (const [px, py, r] of [[0, -0.18, 0.08], [-0.12, 0.14, 0.07], [0.13, 0.2, 0.065]]) { g.beginPath(); g.arc(px * t, py * t, r * t, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = P.basilic; g.beginPath(); g.ellipse(0.04 * t, 0.02 * t, 0.05 * t, 0.025 * t, 0.6, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffffff'; for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(sx * t * 0.3, t * 0.2); g.lineTo(sx * t * 0.46, t * 0.46); g.lineTo(sx * t * 0.3, t * 0.4); g.fill(); }
        g.restore();
      };
      const titreP = (g, txt, x, y, t, couleur = P.fromage) => {
        g.font = `900 ${t}px Orbitron, 'Lilita One', system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.shadowColor = P.flamme; g.shadowBlur = t / 4; g.fillStyle = couleur; g.fillText(txt, x, y); g.shadowBlur = 0;
      };
      const etoiles = (g, w, h, t) => { for (let i = 0; i < 40; i++) { const x = ((i * 97 + t * (8 + (i % 5) * 6)) % (w + 10)) - 5, y = (i * 53) % h; g.fillStyle = i % 3 ? '#ffffffaa' : P.fromage + 'cc'; g.fillRect(x, y, 2, 2); } };
      dessin.geant = (g, w, h, t) => {
        const d = g.createLinearGradient(0, 0, w, h);
        d.addColorStop(0, P.nuit); d.addColorStop(1, `hsl(${(240 + Math.sin(t * 0.4) * 12)}, 55%, 12%)`);
        g.fillStyle = d; g.fillRect(0, 0, w, h);
        etoiles(g, w, h, t);
        part(g, w * 0.22, h * 0.42 + Math.sin(t * 2.2) * 6, 92, t);
        titreP(g, 'PIZZA FUSÉE', w * 0.64, h * 0.32, 40);
        g.font = '900 15px Orbitron, system-ui'; g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.fillText('LA PIZZERIA DE L\'ESPACE', w * 0.64, h * 0.54);
        const msg = '★ COLLAB NATX ROYALE × PIZZA FUSÉE ★ BIENVENUE À LA PIZZERIA ORBITALE ★ LIVRAISON EN FUSÉE ★ ';
        g.font = '700 16px Orbitron, system-ui'; g.fillStyle = P.fromage; g.textAlign = 'left';
        const dec = (t * 60) % (msg.length * 11);
        g.fillText(msg + msg, 10 - dec, h - 14);
        g.strokeStyle = P.tomate; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
      };
      dessin.cote = (g, w, h) => { g.fillStyle = P.nuit; g.fillRect(0, 0, w, h); etoiles(g, w, h, 0); part(g, w / 2, h * 0.38, 60); g.font = '900 15px Orbitron, system-ui'; g.fillStyle = P.fromage; g.textAlign = 'center'; g.fillText('NATX × PIZZA FUSÉE', w / 2, h * 0.86); g.strokeStyle = P.tomate; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4); };
      dessin.logo = (g, w, h) => { g.fillStyle = P.nuit; g.fillRect(0, 0, w, h); part(g, w * 0.14, h * 0.48, 40); g.font = '900 22px Orbitron, system-ui'; g.fillStyle = P.fromage; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PIZZERIA ORBITALE', w * 0.58, h / 2); };
      dessin.drapeau = (g, w, h) => { const d = g.createLinearGradient(0, 0, 0, h); d.addColorStop(0, P.tomate); d.addColorStop(1, P.nuit); g.fillStyle = d; g.fillRect(0, 0, w, h); part(g, w / 2, h * 0.3, 46); g.save(); g.translate(w / 2, h * 0.74); g.rotate(-Math.PI / 2); titreP(g, 'PIZZA', 0, 0, 22); g.restore(); };
      dessin.pub = (g, w, h) => { g.fillStyle = P.nuit; g.fillRect(0, 0, w, h); etoiles(g, w, h, 0); part(g, w * 0.5, h * 0.36, 78); g.font = '900 16px Orbitron, system-ui'; g.fillStyle = P.fromage; g.textAlign = 'center'; g.fillText('COLLAB · VIENS À LA PIZZERIA ORBITALE !', w / 2, h * 0.84); g.strokeStyle = P.flamme; g.lineWidth = 5; g.strokeRect(3, 3, w - 6, h - 6); };
    }
    // Indices de la prochaine collab : toutes les 14 s, l'écran géant « bugge » 1,6 s et laisse voir une part de pizza-fusée
    const indices = indicesDuMoment();
    if (indices) {
      const normal = dessin.geant;
      dessin.geant = (g, w, h, t) => {
        normal(g, w, h, t);
        if (t % 14 < 1.6) this.dessinIndice(g, w, h, t); // (1,6 s : demande du 31 déc. « un peu plus longtemps »)
      };
      // l'image de l'indice (aussi montrée en grand quand on appuie sur E devant un indice, js/jeu.js montrerIndice)
      this.dessinIndice = (g, w, h, t) => {
        g.fillStyle = 'rgba(10, 8, 30, 0.86)'; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? 'rgba(255, 122, 26, 0.35)' : 'rgba(94, 243, 255, 0.25)'; g.fillRect(((i * 97 + t * 900) % w), (i * 31) % h, 60 + i * 9, 3 + (i % 3) * 3); }
        const x = w / 2 + Math.sin(t * 90) * 6, y = h * 0.46, s = 70;
        if (indices.collab === 'collab_0303') { // un œuf de dinosaure tacheté et une empreinte à 3 doigts
          g.shadowColor = '#7bd36a'; g.shadowBlur = 16; g.fillStyle = '#f3ead2';
          g.beginPath(); g.ellipse(x - 40, y + 4, s * 0.34, s * 0.46, 0, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
          g.fillStyle = '#4f9a45'; for (const [px, py, r] of [[-12, -14, 7], [8, 4, 6], [-4, 20, 5], [12, -22, 4]]) { g.beginPath(); g.arc(x - 40 + px, y + 4 + py, r, 0, Math.PI * 2); g.fill(); }
          g.strokeStyle = '#3a2a1a'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 62, y - 6); g.lineTo(x - 50, y + 2); g.lineTo(x - 42, y - 8); g.lineTo(x - 30, y + 2); g.lineTo(x - 18, y - 6); g.stroke();
          g.fillStyle = '#8b5a2b'; g.beginPath(); g.ellipse(x + 50, y + 12, 14, 18, 0, 0, Math.PI * 2); g.fill();
          for (const d of [-1, 0, 1]) { g.beginPath(); g.ellipse(x + 50 + d * 16, y - 14 - (d ? 0 : 6), 6, 14, d * 0.45, 0, Math.PI * 2); g.fill(); }
          g.font = "900 22px Orbitron, system-ui"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff'; g.fillText(indices.date, x, h - 22);
          return;
        }
        g.shadowColor = '#ff7a1a'; g.shadowBlur = 18; g.fillStyle = '#ffc53d';
        g.beginPath(); g.moveTo(x, y - s * 0.62); g.lineTo(x + s * 0.32, y + s * 0.36); g.lineTo(x - s * 0.32, y + s * 0.36); g.closePath(); g.fill();
        g.fillStyle = '#ff7a1a'; g.beginPath(); g.moveTo(x - s * 0.2, y + s * 0.5); g.quadraticCurveTo(x, y + s * 1.05, x + s * 0.2, y + s * 0.5); g.fill();
        g.shadowBlur = 0; g.fillStyle = '#d8893b'; g.fillRect(x - s * 0.36, y + s * 0.34, s * 0.72, s * 0.16);
        g.font = "900 22px Orbitron, system-ui"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff'; g.fillText(indices.date, x, h - 22);
      };
    }
    const tailles = { geant: [512, 224], cote: [256, 144], logo: [512, 64], drapeau: [96, 200], pub: [400, 200] };
    this.texturesEcrans = [];
    for (const e of this.anim.ecrans) {
      const [w, h] = tailles[e.type];
      const cv = toile(w, h);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const ref = { cv, tex, type: e.type, w, h };
      if (e.type === 'geant') this.texturesEcrans.push(ref); else statiques.push(ref);
      dessin[e.type](cv.getContext('2d'), w, h, 0);
      tex.needsUpdate = true;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(e.w, e.h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(1.25, 1.25, 1.25), side: e.type === 'drapeau' ? THREE.DoubleSide : THREE.FrontSide }));
      mesh.position.set(e.x, e.y, e.z); mesh.rotation.y = e.ry || 0;
      this.groupe.add(mesh);
    }
    // Redessine une fois que la police Orbitron est chargée
    if (document.fonts && document.fonts.load) document.fonts.load('900 20px Orbitron').then(() => {
      for (const s of statiques) { dessin[s.type](s.cv.getContext('2d'), s.w, s.h, 0); s.tex.needsUpdate = true; }
    }).catch(() => {});
    this.dessinerEcrans = this.texturesEcrans.length ? (t) => { for (const s of this.texturesEcrans) { dessin.geant(s.cv.getContext('2d'), s.w, s.h, t); s.tex.needsUpdate = true; } } : null;
    // Faisceaux des phares
    const matFaisceau = new THREE.MeshBasicMaterial({ color: '#fff3c0', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.meshPhares = this.anim.phares.map(p => {
      const g = new THREE.Group(); g.position.set(p.x, p.y, p.z);
      for (const s of [0, Math.PI]) {
        const geo = new THREE.ConeGeometry(5, 45, 16, 1, true); geo.translate(0, -22.5, 0); geo.rotateZ(Math.PI / 2);
        const m = new THREE.Mesh(geo, matFaisceau); m.rotation.y = s; g.add(m);
      }
      this.groupe.add(g);
      return g;
    });
    // Projecteurs de l'arène
    this.meshProjecteurs = this.anim.projecteurs.map(p => {
      const geo = new THREE.ConeGeometry(2.2, 9, 16, 1, true); geo.translate(0, -4.5, 0);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: p.couleur, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.position.set(p.x, p.y, p.z); m.userData.phase = p.phase;
      this.groupe.add(m);
      return m;
    });
  }

  creerVegetation(r, herbe, ombres, vegetationFine = true) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    const place = (marge, hMin, hMax, biomes = ['prairie']) => {
      for (let k = 0; k < 20; k++) {
        const x = (r() * 2 - 1) * DEMI * 0.93, z = (r() * 2 - 1) * DEMI * 0.93, h = this.hauteurTerrain(x, z);
        if (h < hMin || h > hMax) continue;
        if (!biomes.includes(this.biome(x, z))) continue;
        if (!this.libreDeMaison(x, z, marge) || this.distanceRoute(x, z) < 3.2 || this.dansLieu(x, z, 1) || this.dansChamp(x, z)) continue;
        return [x, h, z];
      }
      return null;
    };
    // Buissons (verts dans la prairie, secs dans le désert)
    const nbB = 340 * SURFACE;
    const buissonV = INTEGRATION.vegetation && vegetationFine ? geometrieGlb('inst_buisson') : null; // forme modélisée, sinon l'icosaèdre du code
    // (feuillage réaliste : volume arrondi, taches, lumière qui passe à travers ; couleurs plus naturelles, mêmes tirages)
    const physique = (this.qualiteRendu || 'haute') !== 'basse';
    const oB = { color: '#ffffff', vertexColors: !!(buissonV && buissonV.attributes.color) };
    const matBuisson = patcherFeuillage(physique ? new THREE.MeshStandardMaterial({ ...oB, roughness: 0.85, metalness: 0, envMapIntensity: 0.6 }) : new THREE.MeshLambertMaterial(oB), { centreY: 0, decalageOmbre: 0.3, cle: 'buisson' + (physique ? 'P' : 'L') + (oB.vertexColors ? 'c' : '') });
    matBuisson.shadowSide = THREE.BackSide; // (pas de petites rayures d'ombre sur le feuillage arrondi)
    const buissons = new Lots(buissonV || new THREE.IcosahedronGeometry(1, 0), matBuisson, { ombres, distance: 430 });
    // Saison 2 : buisson a (prairie) et b (sec, désert) de deco_saison2_v001.glb, posés droits ; au loin (170 m) un
    // icosaèdre de leur couleur. Mêmes places, tailles et tirages qu'avant.
    const F = formesS2(), bS2 = F && F.buissons.prairie && F.buissons.desert ? F.buissons : null;
    let bP = null, bD = null;
    if (bS2) {
      const oS2 = { color: '#ffffff', vertexColors: true };
      const matBS2 = patcherFeuillage(physique ? new THREE.MeshStandardMaterial({ ...oS2, roughness: 0.85, metalness: 0, envMapIntensity: 0.6 }) : new THREE.MeshLambertMaterial(oS2), { centreY: 0.25, decalageOmbre: 0.3, cle: 'buissonS2' + (physique ? 'P' : 'L') });
      matBS2.shadowSide = THREE.BackSide;
      const dB = vegetationFine ? 60 : 30; // (forme détaillée gardée moins loin : plus de triangles qu'avant)
      bP = new Lots(bS2.prairie.geo, matBS2, { ombres, distance: 430, loin: { geo: bS2.prairie.loin, mat: matBS2, d: dB } });
      bD = new Lots(bS2.desert.geo, matBS2, { ombres, distance: 430, loin: { geo: bS2.desert.loin, mat: matBS2, d: dB } });
    }
    for (let i = 0; i < nbB; i++) {
      const p = place(2, 1.3, 20, ['prairie', 'desert']); if (!p) continue;
      const desert = this.biome(p[0], p[2]) === 'desert';
      const s = (desert ? 0.4 : 0.6) + r() * 0.7;
      const penche = r(), cap = r() * 6;
      e.set(bS2 ? 0 : penche, cap, 0); q.setFromEuler(e);
      m4.compose(v.set(p[0], p[1] + 0.25 * s, p[2]), q, sc.set(1.2 * s, 0.85 * s, 1.1 * s));
      if (desert) c.setHSL(0.09 + r() * 0.04, 0.32, 0.16); else c.setHSL(0.25 + r() * 0.06, 0.5, 0.1 + r() * 0.05);
      if (bS2) (desert ? bD : bP).ajouter(p[0], p[2], m4, teinteS2(c, [c.r, c.g, c.b], bS2[desert ? 'desert' : 'prairie'].moy, 0.3));
      else buissons.ajouter(p[0], p[2], m4, c);
    }
    buissons.construire(this.groupe, this.distants);
    if (bS2) { bP.construire(this.groupe, this.distants); bD.construire(this.groupe, this.distants); }
    if (herbe <= 0) return;
    // Herbe qui bouge avec le vent : 7 brins par touffe (plus dense), plus sombres au pied et clairs à la pointe ;
    // leurs normales regardent vers le ciel (éclairés comme le sol : pas de brins noirs ou blancs selon l'angle)
    const touffe = new THREE.BufferGeometry();
    const P = [], C = [], NO = [];
    for (let k = 0; k < 7; k++) {
      const a = k / 7 * Math.PI * 2 + 0.3, l = 0.05 + (k % 3) * 0.012, hh = 0.36 + ((k * 5) % 7) * 0.045, pench = 0.1 + (k % 2) * 0.08;
      const rr = 0.05 + (k % 3) * 0.06, ox = Math.cos(a * 1.7) * rr, oz = Math.sin(a * 1.7) * rr;
      const cx = Math.cos(a) * l, cz = Math.sin(a) * l;
      P.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz, ox + Math.cos(a + 1.57) * pench, hh, oz + Math.sin(a + 1.57) * pench);
      const j = 0.92 + (k % 4) * 0.05; // chaque brin a sa propre nuance
      C.push(0.36 * j, 0.46 * j, 0.28 * j, 0.36 * j, 0.46 * j, 0.28 * j, 1.12 * j, 1.2 * j, 0.8 * j);
      NO.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    }
    touffe.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    touffe.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    touffe.setAttribute('normal', new THREE.Float32BufferAttribute(NO, 3));
    const matHerbe = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    matHerbe.userData.uTemps = { value: 0 };
    patcherHerbe(matHerbe, matHerbe.userData.uTemps); // vent en rafales, apparition douce, contre-jour (realisme.js)
    this.matHerbe = matHerbe;
    const nbH = Math.floor(11000 * SURFACE * herbe);
    const iHerbe = new Lots(touffe, matHerbe, { distance: 130 });
    // Saison 2 : touffes modélisées (a : prairie ; b : herbe sèche, juste derrière les plages), mêmes places et tirages
    // (au-delà du bloc proche, l'ancienne touffe de 7 brins, recolorée comme le modèle : 4 fois moins de triangles)
    const hS2 = F && F.herbe.a ? F.herbe : null;
    const touffeLoin = moy => {
      const g = touffe.clone(), C = g.attributes.color, m0 = couleurMoyenneS2(touffe);
      for (let i = 0; i < C.count; i++) C.setXYZ(i, C.getX(i) * moy[0] / m0[0], C.getY(i) * moy[1] / m0[1], C.getZ(i) * moy[2] / m0[2]);
      return g;
    };
    const iHerbeA = hS2 ? new Lots(hS2.a.geo, matHerbe, { distance: 130, loin: { geo: touffeLoin(hS2.a.moy), mat: matHerbe, d: 30 } }) : null;
    const iHerbeB = hS2 && hS2.b ? new Lots(hS2.b.geo, matHerbe, { distance: 130, loin: { geo: touffeLoin(hS2.b.moy), mat: matHerbe, d: 30 } }) : null;
    for (let i = 0; i < nbH; i++) {
      const p = place(0.8, 1.2, 20); if (!p) continue;
      const s = 0.8 + r() * 0.9;
      e.set(0, r() * 6.28, 0); q.setFromEuler(e);
      m4.compose(v.set(p[0], p[1] - 0.05, p[2]), q, sc.set(s, s, s));
      c.setHSL(0.21 + r() * 0.07, 0.5, 0.15 + r() * 0.06); // (vert naturel, mêmes tirages)
      if (hS2) {
        const sec = iHerbeB && p[1] < 2.2;
        (sec ? iHerbeB : iHerbeA).ajouter(p[0], p[2], m4, teinteS2(c, [c.r * 0.6, c.g * 0.7, c.b * 0.45], (sec ? hS2.b : hS2.a).moy, 0.55));
      } else iHerbe.ajouter(p[0], p[2], m4, c);
    }
    iHerbe.construire(this.groupe, this.distants);
    if (iHerbeA) iHerbeA.construire(this.groupe, this.distants);
    if (iHerbeB) iHerbeB.construire(this.groupe, this.distants);
    const nbF = Math.floor(2600 * SURFACE * herbe);
    const tige = new THREE.BoxGeometry(0.03, 0.34, 0.03).translate(0, 0.17, 0);
    const petales = new THREE.BoxGeometry(0.16, 0.08, 0.16).translate(0, 0.36, 0);
    const iTiges = new Lots(tige, new THREE.MeshLambertMaterial({ color: '#3f8f3a' }), { distance: 110 });
    const iPetales = new Lots(petales, new THREE.MeshLambertMaterial({ color: '#ffffff' }), { distance: 110 });
    // Saison 2 : fleurs modélisées a / b (choisies par hachage de la touffe) ; les pétales gardent les 6 couleurs d'avant
    const fS2 = F && F.fleurs.length ? F.fleurs : null;
    let lotsF = null;
    if (fS2) {
      const matTigeS2 = new THREE.MeshLambertMaterial({ vertexColors: true });
      const matPetalesS2 = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      lotsF = fS2.map(f => ({ t: f.tige ? new Lots(f.tige, matTigeS2, { distance: 110 }) : null, p: new Lots(f.petales, matPetalesS2, { distance: 110 }) }));
    }
    const FLEURS = ['#ff5d73', '#ffd23f', '#ffffff', '#b552ff', '#ff8c1a', '#6ec8ff'];
    let nb = 0;
    for (let i = 0; i < nbF; i += 3) {
      const p = place(1, 1.4, 18); if (!p) continue;
      const col = FLEURS[Math.floor(r() * FLEURS.length)];
      const LF = lotsF ? lotsF[Math.floor(hacher(p[0], p[2], 21) * lotsF.length)] : null;
      for (let k = 0; k < 3 && nb < nbF; k++) {
        const x = p[0] + (r() - 0.5) * 2, z = p[2] + (r() - 0.5) * 2;
        const s = 0.8 + r() * 0.6;
        e.set(0, r() * 6.28, 0); q.setFromEuler(e);
        m4.compose(v.set(x, this.hauteurTerrain(x, z) - 0.03, z), q, sc.set(s, s, s));
        if (LF) { if (LF.t) LF.t.ajouter(x, z, m4); LF.p.ajouter(x, z, m4, c.set(col)); nb++; continue; }
        iTiges.ajouter(x, z, m4); iPetales.ajouter(x, z, m4, c.set(col)); nb++;
      }
    }
    iTiges.construire(this.groupe, this.distants); iPetales.construire(this.groupe, this.distants);
    for (const L of lotsF || []) { if (L.t) L.t.construire(this.groupe, this.distants); L.p.construire(this.groupe, this.distants); }
  }

  // INDICES de la prochaine collab (js/saison.js, INDICES_COLLAB) : sur CHAQUE carte, des boîtes à pizza mystérieuses
  // près des lieux et une petite fusée de livraison écrasée près de l'arène (ou du 1er lieu). Places choisies par HACHAGE,
  // sans collision ni butin : rien ne change dans le jeu (même carte chez l'hôte et les invités). Partent à minuit.
  poserIndicesCollab(indices) {
    const lieux = (this.lieux || []).filter(l => l && Number.isFinite(l.x) && Number.isFinite(l.z));
    this.pointsIndices = []; // (là où le joueur peut appuyer sur E pour voir l'indice en grand)
    if (!lieux.length) return;
    if (indices && indices.collab === 'collab_0303') return this.poserIndices0303(lieux);
    const toile = document.createElement('canvas'); toile.width = toile.height = 128;
    const g = toile.getContext('2d');
    g.fillStyle = '#c9a26b'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#a57f4c'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 122);
    g.fillStyle = '#1b1f4a'; g.beginPath(); g.arc(64, 62, 40, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffc53d'; g.beginPath(); g.moveTo(64, 32); g.lineTo(80, 78); g.lineTo(48, 78); g.closePath(); g.fill();
    g.fillStyle = '#ff7a1a'; g.beginPath(); g.moveTo(56, 82); g.quadraticCurveTo(64, 100, 72, 82); g.fill();
    g.font = '900 20px Orbitron, system-ui'; g.textAlign = 'center'; g.fillStyle = '#e8432e'; g.fillText('?', 64, 118);
    const tex = new THREE.CanvasTexture(toile); tex.colorSpace = THREE.SRGBColorSpace;
    const carton = new THREE.MeshLambertMaterial({ color: '#c9a26b' });
    const dessus = new THREE.MeshLambertMaterial({ map: tex });
    const geoBoite = new THREE.BoxGeometry(0.62, 0.09, 0.62);
    const matsBoite = [carton, carton, dessus, carton, carton, carton];
    const groupe = new THREE.Group(); groupe.name = 'indices_collab';
    const sol = (x, z) => this.hauteurTerrain(x, z);
    const ok = (x, z) => { const h = sol(x, z); return h > 0.3 && !this.dansLieu(x, z, 0.5) && this.libreDeMaison(x, z, 1.2) && this.distanceRoute(x, z) > 1.5; };
    const pile = (x, z, n, cap) => {
      const h = sol(x, z);
      this.pointsIndices.push({ x, y: h, z, r: 2 });
      for (let k = 0; k < n; k++) {
        const b = new THREE.Mesh(geoBoite, matsBoite);
        b.position.set(x + (k % 2) * 0.05, h + 0.045 + k * 0.09, z - (k % 2) * 0.04); b.rotation.y = cap + k * 0.35;
        b.castShadow = k === n - 1; groupe.add(b);
      }
    };
    // 1) des piles de boîtes à pizza au bord de 8 lieux
    for (const [i, l] of lieux.slice(0, 8).entries()) {
      for (let essai = 0; essai < 6; essai++) {
        const a = hacher(l.x, l.z, 900 + i * 7 + essai) * Math.PI * 2, d = (l.rayon || 10) + 2 + hacher(l.x, l.z, 950 + essai) * 6;
        const x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
        if (!ok(x, z)) continue;
        pile(x, z, 1 + Math.floor(hacher(l.x, l.z, 990 + i) * 3), a);
        break;
      }
    }
    // 2) une fusée de livraison écrasée (rouge et blanche, à moitié plantée dans le sol) + des boîtes tombées autour
    const ref = lieux.find(l => l.type === 'arene') || lieux[0];
    for (let essai = 0; essai < 12; essai++) {
      const a = hacher(ref.x, ref.z, 1100 + essai) * Math.PI * 2, d = (ref.rayon || 10) + 6 + hacher(ref.x, ref.z, 1150 + essai) * 8;
      const x = ref.x + Math.cos(a) * d, z = ref.z + Math.sin(a) * d;
      if (!ok(x, z) || !this.libreDeMaison(x, z, 3)) continue;
      const h = sol(x, z);
      const fusee = new THREE.Group();
      const rouge = new THREE.MeshLambertMaterial({ color: '#e8432e' }), blanc = new THREE.MeshLambertMaterial({ color: '#f4f1ea' });
      const corps = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 2.2, 14), blanc); corps.position.y = 1.1;
      const nez = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 14), rouge); nez.position.y = 2.65;
      const bande = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.3, 14), rouge); bande.position.y = 1.6;
      const hublot = new THREE.Mesh(new THREE.CircleGeometry(0.18, 14), new THREE.MeshBasicMaterial({ color: '#ffc53d' })); hublot.position.set(0, 1.15, 0.47);
      fusee.add(corps, nez, bande, hublot);
      for (let k = 0; k < 3; k++) {
        const aile = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.55), rouge);
        aile.position.set(Math.cos(k * 2.09) * 0.5, 0.3, Math.sin(k * 2.09) * 0.5); aile.rotation.y = -k * 2.09; fusee.add(aile);
      }
      fusee.position.set(x, h + 1.9, z); fusee.rotation.set(0.15, a, 2.6); // (penchée tête en bas : nez planté ~0,7 m dans le sol, tuyère en l'air)
      fusee.traverse(o => { if (o.isMesh) o.castShadow = true; });
      groupe.add(fusee);
      const brulure = new THREE.Mesh(new THREE.CircleGeometry(2.2, 20), new THREE.MeshBasicMaterial({ color: '#1a1410', transparent: true, opacity: 0.55, depthWrite: false }));
      brulure.rotation.x = -Math.PI / 2; brulure.position.set(x, h + 0.03, z); groupe.add(brulure);
      for (let k = 0; k < 4; k++) {
        const bx = x + Math.cos(a + k * 1.6) * (2 + k * 0.4), bz = z + Math.sin(a + k * 1.6) * (2 + k * 0.4);
        if (sol(bx, bz) > 0.3) pile(bx, bz, 1, k);
      }
      this.fuseeIndice = { x, z }; // (pour les tests)
      this.pointsIndices.push({ x, y: h, z, r: 3.8 });
      break;
    }
    this.groupe.add(groupe);
    this.indicesCollab = groupe; // (pour les tests : natx.etat.monde.indicesCollab)
  }

  // Indices de la collab du 3 mars 2027 (nom secret) : des traces de pas géantes à 3 doigts qui traversent les cartes
  // et un gros œuf tacheté fêlé, à moitié enterré dans un nid près de l'arène. Purement décoratif, posé par HACHAGE.
  poserIndices0303(lieux) {
    const groupe = new THREE.Group(); groupe.name = 'indices_collab';
    const sol = (x, z) => this.hauteurTerrain(x, z);
    const ok = (x, z) => { const h = sol(x, z); return h > 0.3 && !this.dansLieu(x, z, 0.3) && this.libreDeMaison(x, z, 1); };
    // empreinte : 3 doigts pointus + talon, brun foncé, sur fond transparent
    const tp = document.createElement('canvas'); tp.width = tp.height = 128;
    const g = tp.getContext('2d'); g.fillStyle = 'rgba(58, 38, 20, 0.85)';
    g.beginPath(); g.ellipse(64, 86, 22, 26, 0, 0, Math.PI * 2); g.fill();
    for (const d of [-1, 0, 1]) { g.save(); g.translate(64 + d * 26, 52 - (d ? 0 : 8)); g.rotate(d * 0.45); g.beginPath(); g.moveTo(-10, 14); g.quadraticCurveTo(-8, -22, 0, -34); g.quadraticCurveTo(8, -22, 10, 14); g.closePath(); g.fill(); g.restore(); }
    const texP = new THREE.CanvasTexture(tp); texP.colorSpace = THREE.SRGBColorSpace;
    const matP = new THREE.MeshLambertMaterial({ map: texP, transparent: true, alphaTest: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const geoP = new THREE.PlaneGeometry(1.7, 1.7);
    // 1) une piste de 8 pas près de 6 lieux (le dino passe, on suit ses traces)
    for (const [i, l] of lieux.slice(0, 6).entries()) {
      const a = hacher(l.x, l.z, 1300 + i) * Math.PI * 2, d = (l.rayon || 10) + 4;
      let x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
      const dir = a + Math.PI / 2 + (hacher(l.x, l.z, 1350 + i) - 0.5);
      let premier = true;
      for (let k = 0; k < 8; k++) {
        const cote = k % 2 ? 0.7 : -0.7;
        const px = x + Math.cos(dir + Math.PI / 2) * cote, pz = z + Math.sin(dir + Math.PI / 2) * cote;
        if (ok(px, pz)) {
          const p = new THREE.Mesh(geoP, matP);
          p.rotation.set(-Math.PI / 2, 0, -dir - Math.PI / 2); p.position.set(px, sol(px, pz) + 0.04, pz);
          groupe.add(p);
          if (premier) { premier = false; this.pointsIndices.push({ x: px, y: sol(px, pz), z: pz, r: 2.2 }); }
        }
        x += Math.cos(dir) * 2.6; z += Math.sin(dir) * 2.6;
      }
    }
    // 2) l'œuf géant dans son nid, près de l'arène (ou du 1er lieu)
    const ref = lieux.find(l => l.type === 'arene') || lieux[0];
    for (let essai = 0; essai < 12; essai++) {
      const a = hacher(ref.x, ref.z, 1400 + essai) * Math.PI * 2, d = (ref.rayon || 10) + 7 + hacher(ref.x, ref.z, 1450 + essai) * 8;
      const x = ref.x + Math.cos(a) * d, z = ref.z + Math.sin(a) * d;
      if (!ok(x, z) || !this.libreDeMaison(x, z, 3)) continue;
      const h = sol(x, z);
      const te = document.createElement('canvas'); te.width = 256; te.height = 128;
      const ge = te.getContext('2d'); ge.fillStyle = '#f3ead2'; ge.fillRect(0, 0, 256, 128);
      ge.fillStyle = '#4f9a45'; for (let k = 0; k < 26; k++) { ge.beginPath(); ge.arc(hacher(k, 3, 1500) * 256, 12 + hacher(k, 5, 1501) * 104, 4 + hacher(k, 7, 1502) * 9, 0, Math.PI * 2); ge.fill(); }
      ge.strokeStyle = '#3a2a1a'; ge.lineWidth = 3; ge.beginPath(); ge.moveTo(20, 50); for (let k = 1; k <= 10; k++) ge.lineTo(20 + k * 22, 50 + (k % 2 ? -9 : 7)); ge.stroke();
      const texE = new THREE.CanvasTexture(te); texE.colorSpace = THREE.SRGBColorSpace;
      const oeuf = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshLambertMaterial({ map: texE }));
      oeuf.scale.set(1.05, 1.45, 1.05); oeuf.position.set(x, h + 0.75, z); oeuf.rotation.set(0.12, a, 0.08); oeuf.castShadow = true;
      const nid = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.38, 6, 16), new THREE.MeshLambertMaterial({ color: '#7a5a34' }));
      nid.rotation.x = -Math.PI / 2; nid.position.set(x, h + 0.18, z);
      groupe.add(oeuf, nid);
      this.fuseeIndice = { x, z }; // (pour les tests : même nom que pour Pizza Fusée)
      this.pointsIndices.push({ x, y: h, z, r: 3.2 });
      break;
    }
    this.groupe.add(groupe);
    this.indicesCollab = groupe;
  }

  // Objets du « Grand Réveil » (l'île vient de remonter de la mer) : coquillages, étoiles de mer, algues, laisse de mer,
  // bois flotté, coraux, épaves, ancres, bouées, lanternes. Posés sur les plages, au bord des lacs et des rivières et autour
  // du Labo de Bip, à des places choisies par HACHAGE (aucun tirage, aucune collision, rien ne compte dans le jeu).
  // Les petits ne sont dessinés qu'à moins de ~80 m, les grands à moins de ~150 m (par blocs).
  poserReveil(F, physique, ombres) {
    const R = F.reveil;
    if (!Object.keys(R).length) return;
    const o = { vertexColors: true };
    const M = {
      simple: physique ? new THREE.MeshStandardMaterial({ ...o, roughness: 0.86, metalness: 0, envMapIntensity: 0.6 }) : new THREE.MeshLambertMaterial(o),
      double: physique ? new THREE.MeshStandardMaterial({ ...o, roughness: 0.8, metalness: 0, envMapIntensity: 0.6, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ ...o, side: THREE.DoubleSide }),
      lumiere: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.644, 0.195).multiplyScalar(1.6), toneMapped: false }),
    };
    const lots = {};
    const lot = nom => lots[nom] || (lots[nom] = new Lots(R[nom].geo, R[nom].sortes.length > 1 ? R[nom].sortes.map(s => M[s]) : M[R[nom].sortes[0]],
      { ombres: ombres && OMBRES_S2.has(nom), distance: GRANDS_S2.has(nom) ? 150 : 80 }));
    // place libre : aucune boîte (mur, arbre, rocher, construction) à moins de r mètres (lecture seule de la grille)
    const libre = (x, z, r, h) => {
      for (let cx = Math.floor((x - r) / CH); cx <= Math.floor((x + r) / CH); cx++) for (let cz = Math.floor((z - r) / CH); cz <= Math.floor((z + r) / CH); cz++) {
        for (const b of this.cellules.get(cx * 1000 + cz) || []) if (b.maxY > h + 0.15 && b.minY < h + 3 && b.maxX > x - r && b.minX < x + r && b.maxZ > z - r && b.minZ < z + r) return false;
      }
      return true;
    };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qn = new THREE.Quaternion(), v = new THREE.Vector3(), un = new THREE.Vector3(1, 1, 1);
    const haut = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();
    // pente du sol au point (x, z) : [dh/dx, dh/dz]
    const pente = (x, z) => [(this.hauteurTerrain(x + 0.8, z) - this.hauteurTerrain(x - 0.8, z)) / 1.6, (this.hauteurTerrain(x, z + 0.8) - this.hauteurTerrain(x, z - 0.8)) / 1.6];
    const poser = (nom, x, z, cap, droit = false, enfonce = 0) => {
      if (!R[nom]) return;
      const h = this.hauteurTerrain(x, z), [gx, gz] = pente(x, z);
      q.setFromAxisAngle(haut, cap);
      if (!droit) q.premultiply(qn.setFromUnitVectors(haut, nrm.set(-gx, 1, -gz).normalize())); // (posé à plat sur la pente)
      m4.compose(v.set(x, h - 0.02 - enfonce, z), q, un);
      lot(nom).ajouter(x, z, m4);
    };
    const choisir = (table, u) => { let t = 0; for (const [nom, p] of table) { t += p; if (u < t) return nom; } return null; };
    const raide = (x, z, max = 0.45) => Math.hypot(...pente(x, z)) > max; // (pas sur les falaises ni les talus)
    // barque (et ancre) : grandes, mais sans collision (balles et joueurs passent au travers) : la barque seulement au ras
    // de l'eau, un peu enfoncée dans le sable ; les deux loin du butin et des coffres, là où personne ne cherche à
    // s'abriter (lecture seule des points de butin et des coffres : rien ne change dans le jeu)
    const loinDuButin = (x, z, d) => !this.pointsButin.some(p => Math.hypot(p.x - x, p.z - z) < d) && !this.coffres.some(c => Math.hypot(c.x - x, c.z - z) < d);
    const PLAGE = [['deco_coquillage_a', 0.15], ['deco_coquillage_b', 0.1], ['deco_etoile_mer', 0.11], ['deco_algues', 0.14], ['deco_laisse_mer', 0.14], ['deco_bois_flotte', 0.1],
      ['deco_corail_a', 0.07], ['deco_corail_b', 0.06], ['deco_bouee_a', 0.03], ['deco_bouee_b', 0.03], ['deco_epave_barque', 0.02], ['deco_ancre', 0.02], ['deco_lanterne_a', 0.03]];
    const BERGE = [['deco_algues', 0.3], ['deco_bois_flotte', 0.25], ['deco_laisse_mer', 0.15], ['deco_coquillage_b', 0.12], ['deco_lanterne_a', 0.08], ['deco_lanterne_b', 0.1]];
    const PRES_DU_LABO = [['deco_corail_a', 0.2], ['deco_corail_b', 0.18], ['deco_coquillage_a', 0.17], ['deco_etoile_mer', 0.15], ['deco_algues', 0.15], ['deco_bois_flotte', 0.15]];
    // 1) plages de la mer, bords des lacs et des rivières : une grille de 4,5 m, un point secoué par case
    const P = 4.5;
    for (let gz = -DEMI + P / 2; gz < DEMI; gz += P) for (let gx = -DEMI + P / 2; gx < DEMI; gx += P) {
      const x = gx + (hacher(gx, gz, 12) - 0.5) * P * 0.9, z = gz + (hacher(gx, gz, 13) - 0.5) * P * 0.9;
      const h = this.hauteurTerrain(x, z);
      if (h < 0.35 || h > 1.6) continue;
      let zone;
      if (this.presDunLac(x, z, 10)) zone = 'berge';
      else if (this.distanceRiviere(x, z, 20) < 19) zone = 'berge';
      else if (h < 1.05 && Math.hypot(x, z) > DEMI * 0.5) zone = 'plage';
      else continue;
      if (hacher(gx, gz, 11) > (zone === 'plage' ? 0.45 : 0.22)) continue;
      const dr = this.distanceRoute(x, z);
      if (dr < 2.6 || raide(x, z) || this.dansLieu(x, z, 1) || !this.libreDeMaison(x, z, 1.5) || !libre(x, z, 1.6, h)) continue;
      let nom = choisir(zone === 'plage' ? PLAGE : BERGE, hacher(gx, gz, 14));
      if (dr < 5 && zone === 'plage') nom = 'deco_lanterne_b'; // (une lanterne au bord des chemins qui arrivent à la plage)
      if (nom === 'deco_epave_barque' && (h > 0.7 || !loinDuButin(x, z, 18))) nom = 'deco_laisse_mer';
      if (nom === 'deco_ancre' && !loinDuButin(x, z, 12)) nom = 'deco_laisse_mer';
      if (!nom) continue;
      let cap = hacher(gx, gz, 15) * Math.PI * 2;
      if (nom === 'deco_laisse_mer' || nom === 'deco_bois_flotte' || nom === 'deco_epave_barque') {
        // le long du rivage : l'axe x du modèle suit la ligne de l'eau
        const [px, pz] = pente(x, z);
        if (Math.hypot(px, pz) > 1e-4) cap = Math.atan2(-px, -pz) + (hacher(gx, gz, 16) < 0.5 ? 0 : Math.PI);
      }
      poser(nom, x, z, cap, nom === 'deco_lanterne_b', nom === 'deco_epave_barque' ? 0.22 : 0);
    }
    // 2) autour du Labo de Bip (lieu de la collab) : un cercle de lanternes et des objets venus de la mer
    const labo = this.lieux.find(l => l.type === 'arene');
    if (labo) {
      const RL = labo.rayon + 2.5, NBL = 18;
      for (let k = 0; k < NBL; k++) {
        const a = k / NBL * Math.PI * 2 + 0.17, x = labo.x + Math.cos(a) * RL, z = labo.z + Math.sin(a) * RL, h = this.hauteurTerrain(x, z);
        if (h < 0.3 || raide(x, z, 0.8) || this.distanceRoute(x, z) < 2.2 || !this.libreDeMaison(x, z, 1) || !libre(x, z, 0.8, h)) continue;
        poser('deco_lanterne_b', x, z, Math.atan2(Math.sin(a), -Math.cos(a)), true); // (la lanterne pend du côté du Labo)
      }
      for (let k = 0; k < 40; k++) {
        const a = hacher(labo.x, labo.z, 100 + k) * Math.PI * 2, d = labo.rayon + 4 + hacher(labo.x, labo.z, 200 + k) * 12;
        const x = labo.x + Math.cos(a) * d, z = labo.z + Math.sin(a) * d, h = this.hauteurTerrain(x, z);
        if (h < 0.3 || raide(x, z) || this.distanceRoute(x, z) < 2.6 || this.dansLieu(x, z, 1) || !this.libreDeMaison(x, z, 1.5) || !libre(x, z, 1.2, h)) continue;
        poser(choisir(PRES_DU_LABO, hacher(labo.x, labo.z, 300 + k)), x, z, hacher(labo.x, labo.z, 400 + k) * Math.PI * 2);
      }
    }
    // 3) bouées échouées autour des ports
    for (const l of this.lieux) {
      if (l.type !== 'port') continue;
      for (let k = 0; k < 14; k++) {
        const a = hacher(l.x, l.z, 500 + k) * Math.PI * 2, d = l.rayon + 3 + hacher(l.x, l.z, 600 + k) * 14;
        const x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d, h = this.hauteurTerrain(x, z);
        if (h < 0.45 || h > 1.4 || raide(x, z) || this.dansLieu(x, z, 1) || this.distanceRoute(x, z) < 2.6 || !this.libreDeMaison(x, z, 1.5) || !libre(x, z, 1, h)) continue;
        poser(hacher(l.x, l.z, 700 + k) < 0.5 ? 'deco_bouee_a' : 'deco_bouee_b', x, z, hacher(l.x, l.z, 800 + k) * Math.PI * 2);
      }
    }
    for (const L of Object.values(lots)) L.construire(this.groupe, this.distants);
    this.reveilS2 = lots; // (pour les tests : natx.etat.monde.reveilS2)
  }

  // Herbe, fleurs, buissons : seulement les blocs assez proches de la caméra (le reste n'est pas dessiné du tout)
  majVisibilite(x, z, y) {
    for (const d of this.distants || []) { const dist = Math.hypot(d.x - x, d.z - z), pres = dist < d.d; d.mesh.visible = d.loin ? !pres && !(dist >= d.max) : pres; }
    // l'herbe dense n'est dessinée que si la caméra est près du sol (pas à l'accueil, vue d'avion)
    if (this.herbeProche) this.herbeProche.visible = y === undefined || y - this.hauteurTerrain(x, z) < 30;
  }

  // Accueil (vue d'avion) : les arbres lointains (formes simples) font aussi leur ombre ; en partie, non (plus rapide)
  ombresLointaines(oui) {
    if (this._ombresLoin === oui) return;
    this._ombresLoin = oui;
    for (const d of this.distants || []) if (d.loin) d.mesh.castShadow = oui && !!this.ombresDecor && d.ombres !== false; // (pas l'herbe)
  }

  cacherInstance(im, i) {
    const m4 = new THREE.Matrix4().makeScale(0, 0, 0);
    im.setMatrixAt(i, m4);
    im.instanceMatrix.needsUpdate = true;
  }

  detruireArbre(id) {
    const a = this.arbres[id];
    if (!a || !a.vivant) return;
    a.vivant = false;
    this.retirerBoite(a.boite);
    // (arbre de la saison 2 : le bois et le feuillage ; un cactus n'a que son feuillage)
    const [[lt, rt], [lc, rc]] = this.morceauxArbre(a);
    const it = lt && lt.mesh(rt), ic = lc && lc.mesh(rc);
    if (a.s2 && ic) {
      const m4 = new THREE.Matrix4(), c = new THREE.Color();
      const pivot = new THREE.Group(); pivot.position.set(a.x, a.y, a.z);
      const inv = new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z);
      for (const [im, ref] of [[it, rt], [ic, rc]]) {
        if (!im) continue;
        im.getMatrixAt(ref.i, m4);
        const mat = im.material.clone();
        mat.onBeforeCompile = im.material.onBeforeCompile; mat.customProgramCacheKey = im.material.customProgramCacheKey;
        if (im.instanceColor) { im.getColorAt(ref.i, c); mat.color.copy(c); }
        const mesh = new THREE.Mesh(im.geometry, mat);
        mesh.matrixAutoUpdate = false; mesh.matrix.multiplyMatrices(inv, m4);
        mesh.castShadow = true;
        pivot.add(mesh);
        this.cacherInstance(im, ref.i);
      }
      const ang = Math.random() * Math.PI * 2;
      this.groupe.add(pivot);
      this.chutes.push({ pivot, axe: new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)), t: 0, y: a.y });
    } else if (it && ic) {
      // copie de l'arbre qui tombe avant de disparaître
      const m4 = new THREE.Matrix4(), c = new THREE.Color();
      const pivot = new THREE.Group(); pivot.position.set(a.x, a.y, a.z);
      const inv = new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z);
      const copie = (im, i) => {
        im.getMatrixAt(i, m4);
        const mat = im.material.clone();
        mat.onBeforeCompile = im.material.onBeforeCompile; mat.customProgramCacheKey = im.material.customProgramCacheKey; // (garde l'écorce et le feuillage réalistes)
        if (im.instanceColor) { im.getColorAt(i, c); mat.color.copy(c); }
        const mesh = new THREE.Mesh(im.geometry, mat);
        mesh.matrixAutoUpdate = false; mesh.matrix.multiplyMatrices(inv, m4);
        mesh.castShadow = true;
        pivot.add(mesh);
      };
      copie(it, a.lotT.i);
      copie(ic, a.lotC.i);
      const ang = Math.random() * Math.PI * 2;
      this.groupe.add(pivot);
      this.chutes.push({ pivot, axe: new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)), t: 0, y: a.y });
      this.cacherInstance(it, a.lotT.i);
      this.cacherInstance(ic, a.lotC.i);
    }
  }
  detruireRocher(id) {
    const r = this.rochers[id];
    if (!r || !r.vivant) return;
    r.vivant = false;
    this.retirerBoite(r.boite);
    const im = this.lotsRochers && this.lotsRochers[r.forme || 0].mesh(r.lot);
    if (im) this.cacherInstance(im, r.lot.i);
  }
  ouvrirCoffre(id) {
    const c = this.coffres[id];
    if (!c || c.ouvert) return;
    c.ouvert = true;
    c.ouvreT = 0;
    if (c.parties) for (const p of c.parties) p.material = this.matCoffreOuvert;
    if (c.rayon) c.rayon.visible = false;
  }

  // Image du terrain vu du dessus, pour la carte
  dessinerCarte(taille) {
    const cv = document.createElement('canvas'); cv.width = cv.height = taille;
    const g = cv.getContext('2d');
    const img = g.createImageData(taille, taille);
    const c = new THREE.Color();
    const b = creerBruit(hasard(this.graine + 7));
    const S = this.colSol; // couleurs du sol déjà calculées pour le terrain (creerDecor) : on les lit au plus proche
    for (let py = 0; py < taille; py++) for (let px = 0; px < taille; px++) {
      const x = -DEMI + (px + 0.5) / taille * DEMI * 2, z = -DEMI + (py + 0.5) / taille * DEMI * 2;
      const h = this.hauteurTerrain(x, z);
      const k = (py * taille + px) * 4;
      if (h < 0) {
        const p = Math.min(1, -h / 1.8);
        img.data[k] = 98 - p * 60; img.data[k + 1] = 214 - p * 70; img.data[k + 2] = 214 - p * 10;
      } else {
        if (S) { const j = (Math.round((z + DEMI) / PAS) * N + Math.round((x + DEMI) / PAS)) * 3; c.setRGB(S[j], S[j + 1], S[j + 2]); }
        else this.couleurSol(x, z, h, b(x / 12, z / 12), c);
        const l = 0.85 + h / 70;
        img.data[k] = Math.min(255, c.r * 255 * l); img.data[k + 1] = Math.min(255, c.g * 255 * l); img.data[k + 2] = Math.min(255, c.b * 255 * l);
      }
      img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const ech = taille / (DEMI * 2);
    const P = (x, z) => [(x + DEMI) * ech, (z + DEMI) * ech];
    // bâtiments (vus du dessus)
    g.fillStyle = 'rgba(40,40,55,.55)';
    for (const bx of this.C.boites) {
      if (!bx.solide || bx.secret || bx.maxY - bx.minY < 2.5) continue; // les salles secrètes ne sont pas sur la carte
      const [x0, z0] = P(bx.minX, bx.minZ), [x1, z1] = P(bx.maxX, bx.maxZ);
      g.fillRect(x0, z0, Math.max(1, x1 - x0), Math.max(1, z1 - z0));
    }
    for (const m of this.maisons) {
      g.fillStyle = m.toit;
      g.fillRect((m.x0 + DEMI) * ech, (m.z0 + DEMI) * ech, m.w * ech, m.d * ech);
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1;
      g.strokeRect((m.x0 + DEMI) * ech, (m.z0 + DEMI) * ech, m.w * ech, m.d * ech);
    }
    for (const a of this.arbres) { g.fillStyle = a.espece === 'sapinNeige' ? 'rgba(60,100,70,.6)' : a.espece === 'cactus' ? 'rgba(60,120,60,.6)' : 'rgba(20,70,30,.55)'; g.beginPath(); g.arc((a.x + DEMI) * ech, (a.z + DEMI) * ech, 1.4 * a.s, 0, 7); g.fill(); }
    return cv;
  }
}
