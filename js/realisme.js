// Rendu réaliste de l'île (saison 2) : vraies textures (Poly Haven, CC0 : voir textures/CREDITS.md) mélangées sur le sol,
// roches et écorces texturées, feuillages plus doux (la lumière passe à travers), herbe plus naturelle, petite
// occlusion ambiante (coins plus sombres) en qualité haute.
// Tout ici est VISUEL : rien ne touche aux tirages au sort de l'île ni aux collisions (même île pour tous les joueurs).
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Couches du sol, dans l'ordre des images du « tableau » de textures (+ 6 = sol fait par l'homme : arène, ville, pavés)
export const COUCHES = ['herbe', 'foret', 'chemin', 'sable', 'neige', 'roche'];
export const HERBE = 0, FORET = 1, CHEMIN = 2, SABLE = 3, NEIGE = 4, ROCHE = 5, UNI = 6;
// couleur moyenne (linéaire) de chaque image (calculée quand on a préparé les images)
const MOYENNES = {
  herbe: [0.3113, 0.2295, 0.1011], foret: [0.284, 0.2432, 0.1122], roche: [0.2296, 0.1433, 0.0823], sable: [0.2826, 0.2371, 0.196],
  neige: [0.3786, 0.3782, 0.3883], chemin: [0.2923, 0.2182, 0.1468], ecorce: [0.136, 0.0873, 0.0525],
};
// couleur visée de chaque couche (naturelle, moins « dessin animé » que les couleurs du terrain)
// (neige un peu moins blanche que du papier : ses ombres, ses creux et ses traces se voient, même de loin)
const CIBLES = { herbe: '#5f8236', foret: '#5f5237', chemin: '#8f7a5c', sable: '#cdb48a', neige: '#d3dbe5', roche: '#86827b' };
// couleur typique du terrain (couleurs par sommet de monde.js) pour chaque couche : l'écart à cette couleur
// (taches, creux plus sombres, désert plus orange…) est gardé comme une teinte douce
const REFS = { herbe: new THREE.Color().setHSL(0.285, 0.52, 0.41), foret: '#7c6a50', chemin: '#c4a066', sable: '#eedca3', neige: '#eef3f9', roche: '#8f9399' };
// Les couches vues du dessus partagent les mêmes échelles (la carte graphique calcule alors seule le bon niveau de
// détail : bien plus rapide). Le sable, photographié de plus haut, est répété 2 × 2 dans son image (tuile de 5 m).
const PRES_COMMUN = 2.5, LOIN_COMMUN = 19;   // taille d'une tuile vue de près / de loin (m) : le mélange cache la répétition
const REPETITION = { sable: 2 };
const PRES = [PRES_COMMUN, PRES_COMMUN, PRES_COMMUN, PRES_COMMUN, PRES_COMMUN, 4.0]; // (roche : projetée à part, tuile de 4 m)
const RUGOSITE = [0.95, 0.95, 0.9, 0.92, 0.6, 0.82, 0.78];
const RELIEF = [0.8, 1.0, 1.2, 0.9, 0.8, 1.3]; // (sable et neige : petites rides et traces de vent qui se voient)

const lin = c => new THREE.Color(c);
const v3 = c => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
const tableau = (type, l) => `${type}[${l.length}](${l.join(', ')})`;
const f = x => (Number.isInteger(x) ? x.toFixed(1) : String(x));
const GLSL_CONSTANTES = `
  const vec3 R_CIBLE[6] = ${tableau('vec3', COUCHES.map(n => v3(lin(CIBLES[n]))))};
  const vec3 R_MOY[6] = ${tableau('vec3', COUCHES.map(n => `vec3(${MOYENNES[n].join(', ')})`))};
  const vec3 R_REF[6] = ${tableau('vec3', COUCHES.map(n => v3(lin(REFS[n]))))};
  const float R_PRES[6] = ${tableau('float', PRES.map(f))};
  const vec3 R_K[6] = ${tableau('vec3', COUCHES.map(n => { const c = lin(CIBLES[n]), mo = MOYENNES[n]; return `vec3(${(c.r / mo[0]).toFixed(4)}, ${(c.g / mo[1]).toFixed(4)}, ${(c.b / mo[2]).toFixed(4)})`; }))};
  const vec3 R_IREF[6] = ${tableau('vec3', COUCHES.map(n => { const c = lin(REFS[n]); return `vec3(${(1 / c.r).toFixed(4)}, ${(1 / c.g).toFixed(4)}, ${(1 / c.b).toFixed(4)})`; }))};
  const float R_ILUM[6] = ${tableau('float', COUCHES.map(n => (1 / (0.2126 * MOYENNES[n][0] + 0.7152 * MOYENNES[n][1] + 0.0722 * MOYENNES[n][2])).toFixed(4)))};
  const float R_RUG[7] = ${tableau('float', RUGOSITE.map(f))};
  const float R_REL[6] = ${tableau('float', RELIEF.map(f))};
`;
const GLSL_OUTILS = `
  float rLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  float rHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float rBruit(vec2 p) {
    vec2 i = floor(p), g = fract(p); vec2 u = g * g * (3.0 - 2.0 * g);
    return mix(mix(rHash(i), rHash(i + vec2(1.0, 0.0)), u.x), mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
`;

// ---------- Lumière du soleil partagée (mise à jour par majJourNuit dans jeu.js) ----------
export const SOLEIL_U = {
  uSoleilDir: { value: new THREE.Vector3(0.45, 0.62, 0.32).normalize() }, // vers le soleil (repère du monde)
  uSoleilCouleur: { value: new THREE.Color(2.6, 2.4, 2.1) },              // couleur × intensité
};
export function majSoleilRealisme(dir, couleur, intensite) {
  SOLEIL_U.uSoleilDir.value.copy(dir);
  SOLEIL_U.uSoleilCouleur.value.copy(couleur).multiplyScalar(intensite);
}

// ---------- Textures ----------
function tableauVide(r, g, b) {
  const d = new Uint8Array(4 * 6);
  for (let i = 0; i < 6; i++) d.set([r, g, b, 255], i * 4);
  const t = new THREE.DataArrayTexture(d, 1, 1, 6); t.needsUpdate = true;
  return t;
}
function texteVide(r, g, b) { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; return t; }
export const TEX_U = {
  uTexSol: { value: tableauVide(128, 128, 128) }, uNorSol: { value: tableauVide(128, 128, 255) },
  uTexEcorce: { value: texteVide(90, 70, 50) }, uNorEcorce: { value: texteVide(128, 128, 255) },
  uPret: { value: 0 }, uPretRelief: { value: 0 },
};
const charges = new Set();
let anisotropie = 4;
async function lireImage(url, taille, fois = 1) {
  const rep = await fetch(url);
  if (!rep.ok) throw new Error(url + ' : ' + rep.status);
  const bmp = await createImageBitmap(await rep.blob());
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(taille, taille) : Object.assign(document.createElement('canvas'), { width: taille, height: taille });
  const g = cv.getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < fois; i++) for (let j = 0; j < fois; j++) g.drawImage(bmp, i * taille / fois, j * taille / fois, taille / fois, taille / fois);
  if (bmp.close) bmp.close();
  return g.getImageData(0, 0, taille, taille).data;
}
async function tableauTextures(noms, suffixe, taille, srgb) {
  const images = await Promise.all(noms.map(n => lireImage(`textures/${n}_${suffixe}.jpg`, taille, REPETITION[n] || 1)));
  const d = new Uint8Array(taille * taille * 4 * noms.length);
  images.forEach((im, i) => d.set(im, i * taille * taille * 4));
  const t = new THREE.DataArrayTexture(d, taille, taille, noms.length);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = anisotropie;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.onUpdate = () => { t.image.data = null; }; // envoyée à la carte graphique : on libère la copie en mémoire
  t.needsUpdate = true;
  return t;
}
function texture2D(url, srgb) {
  return new Promise((ok, ko) => new THREE.TextureLoader().load(url, t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropie;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    ok(t);
  }, undefined, ko));
}
// basse : images 512 px sans relief ; moyenne et haute : 1024 px + relief (cartes de normales)
export function chargerTextures(renderer, qualite) {
  const fin = qualite !== 'basse';
  const cle = fin ? 'fin' : 'leger';
  if (charges.has(cle) || charges.has('fin')) return Promise.resolve();
  charges.add(cle);
  // (filtrage « anisotrope » : sol net quand on le regarde de biais ; plus il est fort, plus la carte graphique travaille)
  anisotropie = Math.min(renderer.capabilities.getMaxAnisotropy(), new URLSearchParams(location.search).get('aniso') | 0 || (qualite === 'haute' ? 4 : 2));
  const taille = fin ? 1024 : 512, suf = fin ? 'couleur_1k' : 'couleur_512';
  // (une texture remplacée, par exemple les 512 px quand on passe en qualité haute, est libérée de la carte graphique)
  const poser = (u, t) => { const avant = u.value; u.value = t; if (avant && avant !== t) avant.dispose(); };
  const travaux = [
    tableauTextures(COUCHES, suf, taille, true).then(t => { poser(TEX_U.uTexSol, t); TEX_U.uPret.value = 1; }),
    texture2D(`textures/ecorce_${suf}.jpg`, true).then(t => { poser(TEX_U.uTexEcorce, t); }),
  ];
  if (fin) {
    travaux.push(tableauTextures(COUCHES, 'normale_1k', 1024, false).then(t => { poser(TEX_U.uNorSol, t); TEX_U.uPretRelief.value = 1; }));
    travaux.push(texture2D('textures/ecorce_normale_1k.jpg', false).then(t => { poser(TEX_U.uNorEcorce, t); }));
  }
  return Promise.all(travaux).catch(e => { console.warn('Textures du sol :', e); charges.delete(cle); });
}

// ---------- Sol ----------
// Le terrain garde ses couleurs par sommet (biomes, taches, creux plus sombres) : elles teintent doucement les textures.
// Poids des couches par sommet : attributs aSolA (herbe, forêt, chemin, sable) et aSolB (neige, roche, uni).
export function materiauSol(qualite) {
  const relief = qualite !== 'basse';
  const m = relief
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.55 })
    : new THREE.MeshLambertMaterial({ vertexColors: true });
  // basse : version légère (une seule échelle, roche sur 2 axes, pas de relief) ; moyenne/haute : tout
  m.defines = { ...(m.defines || {}), ...(relief ? { RELIEF_SOL: 1 } : { SOL_LEGER: 1 }) };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, TEX_U);
    // Ce qui change lentement (distance, grandes taches) est calculé aux sommets (tous les 2,5 m) : moins de travail par pixel
    sh.vertexShader = `attribute vec4 aSolA; attribute vec4 aSolB;
      varying vec4 vSolA; varying vec4 vSolB; varying vec3 vPosO; varying vec3 vNorW; varying vec3 vSolL; varying float vSec;
      ${GLSL_OUTILS}
      ` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vSolA = aSolA; vSolB = aSolB; vPosO = position; vNorW = normal;
      {
        float dist = length((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
        // x : part de la grande échelle (au loin) ; y : force du relief fin (de près) ; z : grandes taches claires / sombres
        vSolL = vec3(smoothstep(20.0, 150.0, dist), 1.0 - smoothstep(45.0, 150.0, dist),
                     rBruit(position.xz / 53.0) * 0.6 + rBruit(position.xz / 17.0) * 0.4);
        // très grandes zones : herbe plus sèche ou plus grasse (on le voit surtout de haut, à l'accueil)
        vSec = rBruit(position.xz / 41.0 + 11.0) * 0.6 + rBruit(position.xz / 137.0 + 7.0) * 0.4;
      }`);
    sh.fragmentShader = `uniform highp sampler2DArray uTexSol; uniform highp sampler2DArray uNorSol; uniform float uPret, uPretRelief;
      varying vec4 vSolA; varying vec4 vSolB; varying vec3 vPosO; varying vec3 vNorW; varying vec3 vSolL; varying float vSec;
      ${GLSL_CONSTANTES}
      ${GLSL_OUTILS}
      // Une couche vue du dessus (herbe, forêt, chemin, sable ou neige) : 2 échelles mélangées (pas de répétition
      // visible), teinte du terrain gardée en douceur ; sort aussi sa « hauteur » (bosses claires) et son relief
      // (lectures avec les dérivées données : elles peuvent être sautées dans un « if » sans tromper la carte graphique
      //  sur le niveau de détail)
      vec3 rCouche(int i, vec2 p1, vec2 p2, vec2 d1x, vec2 d1y, vec2 d2x, vec2 d2y, vec3 vcol, out vec3 nL, out float hL) {
        float fi = float(i);
        vec3 a1 = textureGrad(uTexSol, vec3(p1, fi), d1x, d1y).rgb;
        float l1 = rLum(a1) * R_ILUM[i];
        hL = clamp(l1 * 0.5, 0.0, 1.0);
        nL = vec3(0.0, 0.0, 1.0);
        #ifdef SOL_LEGER
        vec3 c = a1;
        #else
        vec3 a2 = textureGrad(uTexSol, vec3(p2, fi), d2x, d2y).rgb;
        vec3 c = mix(a1, a2, vSolL.x * 0.75) * (0.7 + 0.3 * rLum(a2) * R_ILUM[i]);
        #endif
        #ifdef RELIEF_SOL
        // (tant que les images de relief ne sont pas arrivées, la texture d'attente est « plate » : aucun relief)
        vec3 t = textureGrad(uNorSol, vec3(p1, fi), d1x, d1y).xyz * 2.0 - 1.0;
        t.y = -t.y; // (images non retournées)
        nL = vec3(t.xy * R_REL[i] * vSolL.y, t.z);
        #endif
        return c * R_K[i] * clamp(mix(vec3(1.0), vcol * R_IREF[i], 0.65), vec3(0.35), vec3(2.2));
      }
      ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 nSolW = normalize(vNorW);
      float rSol = 0.92;
      if (uPret > 0.5) {
        vec3 vcol = diffuseColor.rgb;
        float w5 = vSolB.y, w6 = vSolB.z;
        vec2 pXZ = vPosO.xz;
        // dérivées calculées hors des « if » (sinon les mipmaps se trompent)
        vec3 dPx = dFdx(vPosO), dPy = dFdy(vPosO);
        const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
        vec2 p1 = pXZ / ${f(PRES_COMMUN)}, p2 = ROT * pXZ / ${f(LOIN_COMMUN)};
        vec2 d1x = dPx.xz / ${f(PRES_COMMUN)}, d1y = dPy.xz / ${f(PRES_COMMUN)}, d2x = ROT * dPx.xz / ${f(LOIN_COMMUN)}, d2y = ROT * dPy.xz / ${f(LOIN_COMMUN)};
        // on ne lit que les 2 couches « vues du dessus » qui comptent le plus ici (bien plus rapide que les 5)
        float bA = -1.0, bB = -1.0; int iA = 0, iB = 0;
        #define R_PRENDRE(wk, k) if (wk > bA) { bB = bA; iB = iA; bA = wk; iA = k; } else if (wk > bB) { bB = wk; iB = k; }
        R_PRENDRE(vSolA.x, 0) R_PRENDRE(vSolA.y, 1) R_PRENDRE(vSolA.z, 2) R_PRENDRE(vSolA.w, 3) R_PRENDRE(vSolB.x, 4)
        float wHaut = vSolA.x + vSolA.y + vSolA.z + vSolA.w + vSolB.x;
        float wA = wHaut * bA / max(bA + bB, 1e-4), wB = wHaut - wA; // (la part des autres couches va à ces deux-là)
        // Une couche dont la part finale sera forcément nulle (mélange « selon la hauteur » plus bas : une couche ne
        // compte que si elle est à moins de 0,2 de la plus haute, et la hauteur ajoute au plus 0,3) n'est pas lue :
        // exactement la même image, mais bien moins de lectures de textures (surtout la roche, 3 projections).
        float mA = wA >= 0.004 ? wA : 0.0, mR = w5 >= 0.004 ? w5 : 0.0, mU = w6 >= 0.004 ? w6 + 0.15 : 0.0;
        vec3 nA = vec3(0.0, 0.0, 1.0), nB = nA, cA = vec3(0.0), cB = vec3(0.0); float hA = 0.0, hB = 0.0;
        if (mA + 0.5 >= max(mR, mU)) cA = rCouche(iA, p1, p2, d1x, d1y, d2x, d2y, vcol, nA, hA);
        if (wB >= 0.004 && wB + 0.5 >= max(mA, max(mR, mU))) cB = rCouche(iB, p1, p2, d1x, d1y, d2x, d2y, vcol, nB, hB);
        // roche : projetée sur les axes (pas d'étirement sur les falaises)
        vec3 bw = abs(nSolW); bw *= bw; bw *= bw; bw /= (bw.x + bw.y + bw.z);
        vec3 nRocheW = nSolW, cR = vec3(0.0); float hR = 0.0;
        if (w5 >= 0.004 && w5 + 0.5 >= max(mA, mU)) {
          const float s = 1.0 / ${f(PRES[5])};
          #ifdef SOL_LEGER
          // (basse : dessus + le côté qui compte le plus, 2 lectures)
          bool cx = bw.x > bw.z;
          vec2 uvC = cx ? vPosO.zy : vPosO.xy, dxC = cx ? dPx.zy : dPx.xy, dyC = cx ? dPy.zy : dPy.xy;
          vec3 c = textureGrad(uTexSol, vec3(uvC * s, 5.0), dxC * s, dyC * s).rgb * (bw.x + bw.z)
                 + textureGrad(uTexSol, vec3(vPosO.xz * s, 5.0), dPx.xz * s, dPy.xz * s).rgb * bw.y;
          #else
          // (une projection qui ne compte presque pas n'est pas lue)
          vec3 cx = bw.x > 0.02 ? textureGrad(uTexSol, vec3(vPosO.zy * s, 5.0), dPx.zy * s, dPy.zy * s).rgb : vec3(0.0);
          vec3 cy = bw.y > 0.02 ? textureGrad(uTexSol, vec3(vPosO.xz * s, 5.0), dPx.xz * s, dPy.xz * s).rgb : vec3(0.0);
          vec3 cz = bw.z > 0.02 ? textureGrad(uTexSol, vec3(vPosO.xy * s, 5.0), dPx.xy * s, dPy.xy * s).rgb : vec3(0.0);
          vec3 c = cx * bw.x + cy * bw.y + cz * bw.z;
          #endif
          hR = clamp(rLum(c) * R_ILUM[5] * 0.5, 0.0, 1.0);
          cR = c * R_K[5] * clamp(mix(vec3(1.0), vcol * R_IREF[5], 0.65), vec3(0.35), vec3(2.2));
          #ifdef RELIEF_SOL
          if (uPretRelief > 0.5) {
            // (la roche garde son relief plus loin : les falaises se voient de loin)
            vec3 tx = bw.x > 0.02 ? textureGrad(uNorSol, vec3(vPosO.zy * s, 5.0), dPx.zy * s, dPy.zy * s).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
            vec3 ty = bw.y > 0.02 ? textureGrad(uNorSol, vec3(vPosO.xz * s, 5.0), dPx.xz * s, dPy.xz * s).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
            vec3 tz = bw.z > 0.02 ? textureGrad(uNorSol, vec3(vPosO.xy * s, 5.0), dPx.xy * s, dPy.xy * s).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
            tx.y = -tx.y; ty.y = -ty.y; tz.y = -tz.y;
            tx.xy *= R_REL[5]; ty.xy *= R_REL[5]; tz.xy *= R_REL[5];
            // mélange « whiteout » des 3 projections
            tx = vec3(tx.xy + nSolW.zy, abs(tx.z) * nSolW.x);
            ty = vec3(ty.xy + nSolW.xz, abs(ty.z) * nSolW.y);
            tz = vec3(tz.xy + nSolW.xy, abs(tz.z) * nSolW.z);
            nRocheW = normalize(tx.zyx * bw.x + ty.xzy * bw.y + tz.xyz * bw.z);
          }
          #endif
        }
        // sol fait par l'homme (arène, ville, pavés) : sa couleur + un léger grain
        vec3 cU = vec3(0.0);
        if (w6 >= 0.004 && w6 + 0.35 >= max(mA, mR)) {
          float g = rLum(textureGrad(uTexSol, vec3(pXZ / 1.7, 5.0), dPx.xz / 1.7, dPy.xz / 1.7).rgb) * R_ILUM[5];
          cU = vcol * mix(1.0, g, 0.22);
        }
        // mélange selon la « hauteur » des textures : des bords naturels (cailloux qui dépassent du sable…)
        vec4 wq = vec4(wA, wB, w5, w6), hq = vec4(hA, hB, hR, 0.5);
        vec4 actif = step(vec4(0.004), wq);
        vec4 e = (wq + hq * 0.3) * actif;
        float hm = max(max(e.x, e.y), max(e.z, e.w));
        vec4 wb = max(e - hm + 0.2, 0.0) * actif;
        wb /= max(wb.x + wb.y + wb.z + wb.w, 1e-4);
        vec3 alb = cA * wb.x + cB * wb.y + cR * wb.z + cU * wb.w;
        rSol = R_RUG[iA] * wb.x + R_RUG[iB] * wb.y + R_RUG[5] * wb.z + R_RUG[6] * wb.w;
        alb *= 0.88 + 0.24 * vSolL.z;
        // la prairie n'est pas d'une seule couleur : zones plus sèches (jaunies) et plus grasses (vert profond)
        float wHerbe = (iA == 0 ? wb.x : 0.0) + (iB == 0 ? wb.y : 0.0);
        alb = mix(alb, alb * vec3(1.2, 1.08, 0.66), smoothstep(0.52, 0.8, vSec) * wHerbe * 0.75);
        alb = mix(alb, alb * vec3(0.74, 0.88, 0.78), smoothstep(0.42, 0.18, vSec) * wHerbe * 0.7);
        #ifdef SOL_LEGER
        // (basse : sans le reflet du ciel ni la lueur des autres qualités, qui adoucissent les couleurs, l'herbe paraissait
        //  d'un vert très saturé : un peu moins saturée et un peu plus claire, comme en moyenne et haute)
        alb = mix(vec3(rLum(alb)), alb, 0.78) * 1.1;
        #endif
        diffuseColor.rgb = alb;
        #ifdef RELIEF_SOL
        if (uPretRelief > 0.5) {
          float wTop = wb.x + wb.y;
          vec3 nh = wTop > 0.0 ? (nA * wb.x + nB * wb.y) / wTop : vec3(0.0, 0.0, 1.0);
          vec3 tY = vec3(nh.xy + nSolW.xz, abs(nh.z) * nSolW.y);
          vec3 nTopW = normalize(tY.xzy);
          nSolW = normalize(nTopW * wTop + nRocheW * wb.z + nSolW * wb.w);
        }
        #endif
      }
      // sol plus sombre sous les arbres et au pied des maisons (calculé une fois en préparant l'île : on le voit même de très loin)
      diffuseColor.rgb *= 1.0 - vSolB.w * 0.62;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = rSol;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef RELIEF_SOL
      if (uPretRelief > 0.5 && uPret > 0.5) normal = normalize((viewMatrix * vec4(nSolW, 0.0)).xyz);
      #endif`);
  };
  m.customProgramCacheKey = () => 'sol-realiste-' + (relief ? 1 : 0);
  return m;
}

// ---------- Rochers (instanciés) : texture de roche projetée sur les 3 axes, neige sur le dessus en montagne ----------
export function materiauRocher(qualite, aCouleurs) {
  const relief = qualite !== 'basse';
  const m = relief
    ? new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, vertexColors: aCouleurs, roughness: 0.85, metalness: 0, envMapIntensity: 0.6 })
    : new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, vertexColors: aCouleurs });
  m.defines = { ...(relief ? { RELIEF_SOL: 1 } : {}) };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, TEX_U);
    sh.vertexShader = 'varying vec3 vPosR;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 pR = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
      pR = instanceMatrix * pR;
      #endif
      vPosR = (modelMatrix * pR).xyz;`);
    sh.fragmentShader = `uniform highp sampler2DArray uTexSol; uniform highp sampler2DArray uNorSol; uniform float uPret, uPretRelief;
      varying vec3 vPosR;
      ${GLSL_CONSTANTES}
      ${GLSL_OUTILS}
      ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 nRW = normalize(cross(dFdx(vPosR), dFdy(vPosR)));
      vec3 bwR = pow(abs(nRW), vec3(4.0)); bwR /= (bwR.x + bwR.y + bwR.z);
      vec3 pRo = vPosR / 2.6;
      if (uPret > 0.5) {
        vec3 cx = texture(uTexSol, vec3(pRo.zy, 5.0)).rgb, cy = texture(uTexSol, vec3(pRo.xz, 5.0)).rgb, cz = texture(uTexSol, vec3(pRo.xy, 5.0)).rgb;
        vec3 c = cx * bwR.x + cy * bwR.y + cz * bwR.z;
        vec3 teinte = clamp(mix(vec3(1.0), diffuseColor.rgb / R_REF[5], 0.75), vec3(0.3), vec3(2.5));
        vec3 roche = c * (R_CIBLE[5] / R_MOY[5]) * teinte;
        // neige posée sur le dessus des rochers clairs (montagne)
        float neige = smoothstep(0.45, 0.8, nRW.y) * smoothstep(0.55, 0.75, rLum(diffuseColor.rgb));
        vec3 cn = texture(uTexSol, vec3(vPosR.xz / 3.0, 4.0)).rgb * (R_CIBLE[4] / R_MOY[4]);
        diffuseColor.rgb = mix(roche, cn, neige);
      }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef RELIEF_SOL
      if (uPretRelief > 0.5) {
        vec3 tx = texture(uNorSol, vec3(pRo.zy, 5.0)).xyz * 2.0 - 1.0, ty = texture(uNorSol, vec3(pRo.xz, 5.0)).xyz * 2.0 - 1.0, tz = texture(uNorSol, vec3(pRo.xy, 5.0)).xyz * 2.0 - 1.0;
        tx.y = -tx.y; ty.y = -ty.y; tz.y = -tz.y;
        tx.xy *= 1.4; ty.xy *= 1.4; tz.xy *= 1.4;
        tx = vec3(tx.xy + nRW.zy, abs(tx.z) * nRW.x);
        ty = vec3(ty.xy + nRW.xz, abs(ty.z) * nRW.y);
        tz = vec3(tz.xy + nRW.xy, abs(tz.z) * nRW.z);
        vec3 nW = normalize(tx.zyx * bwR.x + ty.xzy * bwR.y + tz.xyz * bwR.z);
        normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
      }
      #endif`);
  };
  m.customProgramCacheKey = () => 'rocher-realiste-' + (relief ? 1 : 0) + (aCouleurs ? 'c' : '');
  return m;
}

// ---------- Troncs : écorce (coordonnées autour du tronc), relief en moyenne/haute ----------
export function materiauTronc(qualite, aCouleurs) {
  const relief = qualite !== 'basse';
  const m = relief
    ? new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: aCouleurs, roughness: 0.9, metalness: 0, envMapIntensity: 0.5 })
    : new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: aCouleurs });
  m.defines = { ...(relief ? { RELIEF_ECORCE: 1 } : {}) };
  const refBois = v3(lin('#734a27'));
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, TEX_U);
    sh.vertexShader = 'varying vec3 vLocE; varying vec3 vTgE;\n' + sh.vertexShader.replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
      vLocE = position;
      vec3 tgE = normalize(vec3(-position.z, 0.0, position.x) + vec3(1e-4, 0.0, 0.0));
      #ifdef USE_INSTANCING
      tgE = mat3(instanceMatrix) * tgE;
      #endif
      vTgE = normalize(normalMatrix * tgE);`);
    sh.fragmentShader = `uniform sampler2D uTexEcorce; uniform sampler2D uNorEcorce; uniform float uPret;
      varying vec3 vLocE; varying vec3 vTgE;
      ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      // 2 tours de texture autour du tronc ; « u » choisi sans couture (méthode de Tarini)
      float aE = atan(vLocE.z, vLocE.x) / 6.2832 * 2.0;
      float u1 = fract(aE), u2 = fract(aE + 0.5) - 0.5;
      vec2 uvE = vec2(fwidth(u1) <= fwidth(u2) + 1e-4 ? u1 : u2, vLocE.y * 3.0);
      if (uPret > 0.5) {
        vec3 e = texture(uTexEcorce, uvE).rgb;
        diffuseColor.rgb = e * (${v3(lin('#6a5038'))} / vec3(${MOYENNES.ecorce.join(', ')})) * clamp(mix(vec3(1.0), diffuseColor.rgb / ${refBois}, 0.7), vec3(0.4), vec3(2.2));
      }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef RELIEF_ECORCE
      if (uPret > 0.5) {
        vec3 tE = texture(uNorEcorce, uvE).xyz * 2.0 - 1.0;
        vec3 T = normalize(vTgE - normal * dot(vTgE, normal));
        vec3 B = cross(normal, T);
        normal = normalize(T * tE.x * 1.3 + B * tE.y * 1.3 + normal * tE.z);
      }
      #endif`);
  };
  m.customProgramCacheKey = () => 'tronc-realiste-' + (relief ? 1 : 0) + (aCouleurs ? 'c' : '');
  return m;
}

// ---------- Feuillages (couronnes d'arbres, buissons) ----------
// normales « arrondies » (la couronne est éclairée comme une boule de feuilles, pas comme des facettes),
// taches de couleur, intérieur plus sombre, lumière qui traverse les feuilles quand on regarde vers le soleil.
// centreY : centre de la couronne dans ses coordonnées locales ; vent : uniforme de vent (ou null).
// decalageOmbre : l'ombre est lue un peu plus près du soleil (en m) : sinon le feuillage arrondi s'ombre lui-même
// en petites rayures (« acné » d'ombre) ; les ombres des autres arbres restent.
export function patcherFeuillage(m, { centreY = 0, vent = null, arrondi = 0.6, cle = 'feuillage', decalageOmbre = 0.45 } = {}) {
  m.flatShading = false;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, SOLEIL_U);
    if (vent) sh.uniforms.uVent = vent;
    let vs = 'varying vec3 vSphF; varying vec3 vLocF; varying vec3 vInstF; uniform vec3 uSoleilDir;\n' + (vent ? 'uniform float uVent;\n' : '') + sh.vertexShader;
    vs = vs.replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
      #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      #pragma unroll_loop_start
      for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
        vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * vec4( worldPosition.xyz + uSoleilDir * ${f(decalageOmbre)} + shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 1.0 );
      }
      #pragma unroll_loop_end
      #endif`);
    if (vent) vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      float phA = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.11;
      float kA = max(position.y + 0.6, 0.0);
      transformed.x += sin(uVent * 1.3 + phA) * 0.05 * kA;
      transformed.z += cos(uVent * 1.05 + phA) * 0.04 * kA;
      #endif`);
    vs = vs.replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
      vec3 sphF = position - vec3(0.0, ${f(centreY)}, 0.0);
      vLocF = sphF;
      vInstF = vec3(0.0);
      #ifdef USE_INSTANCING
      sphF = mat3(instanceMatrix) * sphF;
      vInstF = instanceMatrix[3].xyz;
      #endif
      vSphF = normalize(normalMatrix * sphF);`);
    sh.vertexShader = vs;
    sh.fragmentShader = `varying vec3 vSphF; varying vec3 vLocF; varying vec3 vInstF;
      uniform vec3 uSoleilDir; uniform vec3 uSoleilCouleur;
      ${GLSL_OUTILS}
      ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 pF = vLocF * 2.2 + vInstF * 0.37;
        float taches = rBruit(pF.xy + pF.z * 1.7) * 0.6 + rBruit(pF.zy * 2.3 + 5.1) * 0.4;
        diffuseColor.rgb *= 0.78 + 0.4 * taches;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.06, 0.7), smoothstep(0.55, 0.9, taches) * 0.5);
        // intérieur et bas de la couronne plus sombres (moins de ciel)
        float haut = normalize(vLocF + vec3(0.0, 1e-3, 0.0)).y;
        diffuseColor.rgb *= 0.58 + 0.42 * smoothstep(-0.7, 0.8, haut);
      }`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      normal = normalize(mix(normal, normalize(vSphF) * faceDirection, ${f(arrondi)}));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 Lv = normalize((viewMatrix * vec4(uSoleilDir, 0.0)).xyz);
        vec3 Vv = normalize(vViewPosition);
        float aTravers = pow(max(dot(-Vv, Lv), 0.0), 5.0) * 0.55;          // contre-jour : la lumière passe à travers
        float doux = (1.0 - max(dot(normal, Lv), 0.0)) * 0.13;              // côté à l'ombre un peu éclairé
        totalEmissiveRadiance += diffuseColor.rgb * uSoleilCouleur * (aTravers + doux) * 0.3183;
      }`);
  };
  m.customProgramCacheKey = () => cle + (vent ? '-vent' : '') + '-' + centreY + '-' + decalageOmbre;
  return m;
}

// ---------- Herbe : vent en rafales, apparition douce au loin, lumière qui traverse les brins ----------
export function patcherHerbe(m, uTemps) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uTemps = uTemps;
    Object.assign(sh.uniforms, SOLEIL_U);
    sh.vertexShader = 'uniform float uTemps;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
      float rafale = 0.65 + 0.45 * sin(uTemps * 0.8 - instanceMatrix[3].x * 0.045 - instanceMatrix[3].z * 0.03);
      transformed.x += sin(uTemps * 2.1 + ph) * 0.09 * position.y * 2.0 * rafale;
      transformed.z += cos(uTemps * 1.7 + ph) * 0.06 * position.y * 2.0 * rafale;
      // l'herbe pousse doucement quand on s'approche (pas d'apparition brutale)
      float dCam = distance((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz, cameraPosition);
      transformed *= 1.0 - smoothstep(75.0, 128.0, dCam);
      #endif`);
    sh.fragmentShader = 'uniform vec3 uSoleilDir; uniform vec3 uSoleilCouleur;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(vNormal); // (les deux faces d'un brin sont éclairées pareil : pas de brins noirs vus de dos)`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 Lv = normalize((viewMatrix * vec4(uSoleilDir, 0.0)).xyz);
        float aTravers = pow(max(dot(-normalize(vViewPosition), Lv), 0.0), 4.0) * 0.45;
        totalEmissiveRadiance += diffuseColor.rgb * uSoleilCouleur * aTravers * 0.3183;
      }`);
  };
  m.customProgramCacheKey = () => 'herbe-realiste';
  return m;
}

// ---------- Herbe dense autour du joueur (moyenne et haute) ----------
// Un « tapis » de petites touffes qui suit la caméra : chaque touffe a une place fixe dans un carré de « taille » m,
// recopié tout autour du joueur (quand on avance, celles qui sortent derrière réapparaissent devant, déjà invisibles).
// Sa hauteur est lue dans la carte des hauteurs de l'île (mêmes triangles que le sol) ; « masque » dit où l'herbe pousse
// (prairie, pas sur les chemins, les places, les champs ni dans les maisons). Purement visuel : ni collision ni tirage.
export function creerHerbeProche({ H, masque, n, pas, demi, nombre, taille, uTemps }) {
  // une touffe = 5 brins fins (1 triangle chacun), plus courts que les grandes touffes
  const P = [], NO = [];
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2 + 0.7, l = 0.018 + (k % 2) * 0.008, hh = 0.18 + ((k * 3) % 5) * 0.05, pench = 0.05 + (k % 3) * 0.06;
    const rr = 0.05 + (k % 3) * 0.05, ox = Math.cos(a * 2.3) * rr, oz = Math.sin(a * 2.3) * rr;
    const cx = Math.cos(a) * l, cz = Math.sin(a) * l;
    P.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz, ox + Math.cos(a + 1.57) * pench, hh, oz + Math.sin(a + 1.57) * pench);
    NO.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(NO, 3));
  // places dans le carré : une grille secouée (répartition régulière, sans trous ni paquets) ; tirages locaux, toujours les mêmes
  let graine = 12345;
  const alea = () => { graine = (graine * 1664525 + 1013904223) >>> 0; return graine / 4294967296; };
  const cote = Math.ceil(Math.sqrt(nombre)), cell = taille / cote;
  const dec = new Float32Array(nombre * 2), al = new Float32Array(nombre * 3);
  for (let i = 0; i < nombre; i++) {
    dec[i * 2] = ((i % cote) + alea()) * cell; dec[i * 2 + 1] = (Math.floor(i / cote) + alea()) * cell;
    const t = alea();
    al[i * 3] = alea() * 6.2832; al[i * 3 + 1] = 0.55 + t * t * 0.8; al[i * 3 + 2] = alea(); // (surtout des petites touffes, quelques grandes)
  }
  g.setAttribute('aDecal', new THREE.InstancedBufferAttribute(dec, 2));
  g.setAttribute('aAlea', new THREE.InstancedBufferAttribute(al, 3));
  g.instanceCount = nombre;
  // cartes de l'île (lues point par point, sans filtrage) : hauteurs et masque de l'herbe
  const tH = new THREE.DataTexture(H, n, n, THREE.RedFormat, THREE.FloatType); tH.needsUpdate = true;
  const tM = new THREE.DataTexture(masque, n, n, THREE.RedFormat, THREE.UnsignedByteType); tM.unpackAlignment = 1; tM.needsUpdate = true;
  const U = { uHautSol: { value: tH }, uMasqueSol: { value: tM }, uCamH: { value: new THREE.Vector3(0, 1e4, 0) }, uTemps };
  const pied = lin('#2b4719'), bout = lin('#8db04e');
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, SOLEIL_U);
    sh.vertexShader = `uniform sampler2D uHautSol; uniform sampler2D uMasqueSol; uniform vec3 uCamH; uniform float uTemps;
      attribute vec2 aDecal; attribute vec3 aAlea;
      varying float vBout; varying vec3 vTeinteH;
      ${GLSL_OUTILS}
      // hauteur du sol au point p (mêmes deux triangles par case que le maillage du terrain) + masque de l'herbe
      float hauteurSolH(vec2 p, out float masque) {
        vec2 q = clamp((p + ${f(demi)}) / ${f(pas)}, vec2(0.0), vec2(${f(n - 1.001)}));
        ivec2 i = ivec2(floor(q)); vec2 t = q - vec2(i);
        float ha = texelFetch(uHautSol, i, 0).r, hb = texelFetch(uHautSol, i + ivec2(0, 1), 0).r;
        float hc = texelFetch(uHautSol, i + ivec2(1, 1), 0).r, hd = texelFetch(uHautSol, i + ivec2(1, 0), 0).r;
        float ma = texelFetch(uMasqueSol, i, 0).r, mb = texelFetch(uMasqueSol, i + ivec2(0, 1), 0).r;
        float mc = texelFetch(uMasqueSol, i + ivec2(1, 1), 0).r, md = texelFetch(uMasqueSol, i + ivec2(1, 0), 0).r;
        masque = mix(mix(ma, md, t.x), mix(mb, mc, t.x), t.y);
        return t.x + t.y <= 1.0 ? ha + (hd - ha) * t.x + (hb - ha) * t.y : hc + (hb - hc) * (1.0 - t.x) + (hd - hc) * (1.0 - t.y);
      }
      ` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        // la copie de la touffe la plus proche de la caméra
        vec2 p = uCamH.xz + mod(aDecal - uCamH.xz + ${f(taille / 2)}, ${f(taille)}) - ${f(taille / 2)};
        float masque; float h = hauteurSolH(p, masque);
        float d = length(vec3(p.x, h, p.y) - uCamH);
        // plus petite en s'éloignant (disparaît avant le bord du carré) ; clairsemée là où le masque faiblit
        float s = aAlea.y * (1.0 - smoothstep(${f(taille * 0.3)}, ${f(taille * 0.47)}, d)) * step(aAlea.z, masque * 1.2 - 0.12);
        float ca = cos(aAlea.x), sa = sin(aAlea.x);
        vec3 b = transformed * s;
        b.xz = mat2(ca, sa, -sa, ca) * b.xz;
        // vent en rafales (comme les grandes touffes)
        float ph = p.x * 0.21 + p.y * 0.17;
        float rafale = 0.65 + 0.45 * sin(uTemps * 0.8 - p.x * 0.045 - p.y * 0.03);
        b.x += sin(uTemps * 2.1 + ph) * 0.2 * b.y * rafale;
        b.z += cos(uTemps * 1.7 + ph) * 0.14 * b.y * rafale;
        transformed = vec3(p.x, h - 0.03, p.y) + b;
        vBout = position.y > 0.01 ? 1.0 : 0.0;
        // teinte : chaque touffe un peu différente + les mêmes grandes taches que le sol
        float macro = rBruit(p / 53.0) * 0.6 + rBruit(p / 17.0) * 0.4;
        float sec = smoothstep(0.52, 0.8, rBruit(p / 41.0 + 11.0) * 0.6 + rBruit(p / 137.0 + 7.0) * 0.4);
        vTeinteH = (0.86 + 0.28 * fract(aAlea.z * 7.31)) * (0.88 + 0.24 * macro) * mix(vec3(1.0), vec3(1.18, 1.06, 0.7), sec * 0.7);
      }`);
    sh.fragmentShader = `uniform vec3 uSoleilDir; uniform vec3 uSoleilCouleur; varying float vBout; varying vec3 vTeinteH;
      ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = mix(${v3(pied)}, ${v3(bout)}, vBout * vBout) * vTeinteH; // (foncé au pied, clair à la pointe)`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(vNormal); // (éclairée comme le sol, des deux côtés)`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 Lv = normalize((viewMatrix * vec4(uSoleilDir, 0.0)).xyz);
        float aTravers = pow(max(dot(-normalize(vViewPosition), Lv), 0.0), 4.0) * 0.5 * vBout;
        totalEmissiveRadiance += diffuseColor.rgb * uSoleilCouleur * aTravers * 0.3183;
      }`);
  };
  m.customProgramCacheKey = () => 'herbe-proche-' + nombre + '-' + taille;
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; // (le tapis suit la caméra : il est toujours autour d'elle)
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.onBeforeRender = (r, s, camera) => { U.uCamH.value.copy(camera.position); };
  // (quand l'île est remplacée, jeu.js libère le matériau : on libère aussi les 2 cartes de l'île)
  const liberer = m.dispose.bind(m);
  m.dispose = () => { liberer(); tH.dispose(); tM.dispose(); };
  return mesh;
}

// ---------- Bâtiments faits en code : léger grain (enduit, béton, bois) ----------
export function patcherMaisons(m) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, TEX_U);
    sh.vertexShader = 'varying vec3 vPosM;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vPosM = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = `uniform highp sampler2DArray uTexSol; uniform float uPret;
      varying vec3 vPosM;
      ${GLSL_OUTILS}
      ` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (uPret > 0.5) {
        vec3 nM = abs(normalize(cross(dFdx(vPosM), dFdy(vPosM))));
        vec2 uvM = nM.x > nM.y && nM.x > nM.z ? vPosM.zy : nM.y > nM.z ? vPosM.xz : vPosM.xy;
        float g = rLum(texture(uTexSol, vec3(uvM / 1.3, 5.0)).rgb) / ${(0.2126 * MOYENNES.roche[0] + 0.7152 * MOYENNES.roche[1] + 0.0722 * MOYENNES.roche[2]).toFixed(4)};
        float salete = rBruit(vPosM.xz * 0.35 + vPosM.y * 0.5) ;
        diffuseColor.rgb *= mix(1.0, g, 0.16) * (0.93 + 0.1 * salete);
        // couleurs un peu moins vives (peinture au soleil)
        float l = rLum(diffuseColor.rgb);
        diffuseColor.rgb = mix(vec3(l), diffuseColor.rgb, 0.86);
      }`);
  };
  m.customProgramCacheKey = () => 'maisons-realiste';
  return m;
}

// ---------- Occlusion ambiante (qualité haute) : les coins, le pied des murs et des arbres un peu plus sombres ----------
// Calculée depuis la profondeur de l'image déjà dessinée (pas besoin de redessiner la scène).
// En 2 temps : 1) l'occlusion est calculée sur une image 2 fois plus petite (4 fois moins de travail), avec un motif
// de « bruit » ; 2) elle est lissée (moyenne des voisins à la même profondeur) puis appliquée à l'image : plus de grain.
const VS_PLEIN = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const GLSL_POS_VUE = `vec3 posVue(vec2 uv, float z) { vec4 p = uProjInv * vec4(vec3(uv, z) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }`;
export class PasseAO extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.needsSwap = true;
    // (x = occlusion, y = distance à la caméra, pour le lissage)
    this.cibleAO = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.matAO = new THREE.ShaderMaterial({
      uniforms: {
        tProf: { value: null }, uTaille: { value: new THREE.Vector2(1, 1) },
        uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() }, uRayon: { value: 1.4 }, uForce: { value: 0.9 },
      },
      vertexShader: VS_PLEIN,
      fragmentShader: `
        uniform sampler2D tProf; uniform vec2 uTaille; uniform mat4 uProj, uProjInv; uniform float uRayon, uForce;
        varying vec2 vUv;
        ${GLSL_POS_VUE}
        void main() {
          float z = texture2D(tProf, vUv).x;
          vec3 P = posVue(vUv, z);
          vec3 N = normalize(cross(dFdx(P), dFdy(P)));
          float dist = -P.z;
          float rPix = min(uRayon * uProj[1][1] * 0.5 * uTaille.y / max(dist, 0.1), 24.0);
          if (z >= 0.99999 || rPix < 0.75 || dist > 260.0) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float ao = 0.0;
          const int NB = 8; // (8 essais par pixel : assez pour des coins doux, sans trop ralentir)
          for (int i = 0; i < NB; i++) {
            float t = (float(i) + 0.5) / float(NB);
            float a = (float(i) + ign) * 2.39996;
            vec2 uv = vUv + vec2(cos(a), sin(a)) * sqrt(t) * rPix / uTaille;
            vec3 S = posVue(uv, texture2D(tProf, uv).x);
            vec3 v = S - P;
            float vv = dot(v, v);
            ao += max(0.0, dot(v, N) - 0.015 * dist) / (vv + 0.04) * (1.0 - smoothstep(uRayon * uRayon, 4.0 * uRayon * uRayon, vv));
          }
          ao = clamp(1.0 - uForce * 1.4 * ao / float(NB), 0.0, 1.0);
          ao = mix(1.0, ao, 1.0 - smoothstep(110.0, 250.0, dist));
          gl_FragColor = vec4(ao, dist, 0.0, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.matMix = new THREE.ShaderMaterial({
      uniforms: { tCouleur: { value: null }, tProf: { value: null }, tAO: { value: this.cibleAO.texture }, uTailleAO: { value: new THREE.Vector2(1, 1) }, uProjInv: { value: new THREE.Matrix4() } },
      vertexShader: VS_PLEIN,
      fragmentShader: `
        uniform sampler2D tCouleur; uniform sampler2D tProf; uniform sampler2D tAO; uniform vec2 uTailleAO; uniform mat4 uProjInv;
        varying vec2 vUv;
        ${GLSL_POS_VUE}
        void main() {
          vec4 col = texture2D(tCouleur, vUv);
          float z = texture2D(tProf, vUv).x;
          if (z >= 0.99999) { gl_FragColor = col; return; }
          float dc = -posVue(vUv, z).z;
          if (dc > 255.0) { gl_FragColor = col; return; }
          // 5 lectures filtrées (chacune = 4 pixels de la petite image) : ≈ 4 × 4 voisins, seulement à la même profondeur
          float s = 0.0, ws = 0.0;
          vec2 t = 1.0 / uTailleAO;
          for (int i = 0; i < 5; i++) {
            vec2 o = i == 0 ? vec2(0.0) : vec2(i < 3 ? -1.0 : 1.0, (i == 1 || i == 3) ? -1.0 : 1.0);
            vec2 a = texture2D(tAO, vUv + o * t).xy;
            float w = max(0.0, 1.0 - abs(a.y - dc) / (dc * 0.06 + 0.08));
            s += a.x * w; ws += w;
          }
          float ao = ws > 0.01 ? s / ws : 1.0;
          gl_FragColor = vec4(col.rgb * ao, col.a);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quadAO = new FullScreenQuad(this.matAO);
    this.quad = new FullScreenQuad(this.matMix);
  }
  setSize(w, h) {
    this.cibleAO.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    this.matAO.uniforms.uTaille.value.set(this.cibleAO.width, this.cibleAO.height);
    this.matMix.uniforms.uTailleAO.value.set(this.cibleAO.width, this.cibleAO.height);
  }
  render(renderer, writeBuffer, readBuffer) {
    const ua = this.matAO.uniforms, um = this.matMix.uniforms;
    ua.tProf.value = readBuffer.depthTexture;
    ua.uProj.value.copy(this.camera.projectionMatrix); ua.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    renderer.setRenderTarget(this.cibleAO);
    this.quadAO.render(renderer);
    um.tCouleur.value = readBuffer.texture; um.tProf.value = readBuffer.depthTexture;
    um.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() { this.matAO.dispose(); this.matMix.dispose(); this.quadAO.dispose(); this.quad.dispose(); this.cibleAO.dispose(); }
}
