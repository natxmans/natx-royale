// Effets visuels : ciel dégradé avec soleil, mer animée avec écume,
// mur de la zone, particules (poussière, étincelles, cœurs, étoiles…).
import * as THREE from 'three';

export const SOLEIL = new THREE.Vector3(0.45, 0.62, 0.32).normalize();
// (saison 2, rendu réaliste : bleu plus profond en haut, horizon voilé presque blanc, comme un vrai ciel d'été)
export const COULEURS_CIEL = {
  haut: new THREE.Color('#2f73d0'), horizon: new THREE.Color('#c4dcef'), bas: new THREE.Color('#9cc0dc'),
  zone: new THREE.Color('#5b2a9e'),
};

// ---------- Ciel ----------
// Dégradé « physique » simple : l'air épais près de l'horizon le rend plus clair ; halo et disque du soleil ;
// avec nuages = true, de vrais nuages peints dans le ciel, éclairés par le soleil, qui avancent ; leger = true (qualité
// basse) : les nuages sont lus dans une petite image de bruit faite une seule fois (2 lectures par pixel au lieu de
// 8 couches de bruit calculées : presque rien à faire pour la carte graphique d'un téléphone).
// Image de bruit des nuages (version légère) : même genre de bruit que fbm() du shader (5 couches), mais qui se répète
// sans raccord (l'image couvre 8 unités de « p », p * 0.125 dans le shader). Faite une fois, 64 Ko.
let texBruitNuages = null;
function bruitNuages() {
  if (texBruitNuages) return texBruitNuages;
  const T = 256, B = 8, d = new Uint8Array(T * T);
  const h = (x, y, o) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(o + 1, 2246822519); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
    let s = 0, a = 0.5;
    for (let o = 0; o < 5; o++) {
      const c = B << o, x = (i + 0.5) / T * c + o * 0.37, y = (j + 0.5) / T * c + o * 0.61, x0 = Math.floor(x), y0 = Math.floor(y);
      let fx = x - x0, fy = y - y0; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const v = (xx, yy) => h(((xx % c) + c) % c, ((yy % c) + c) % c, o); // (cases prises « modulo » : l'image se répète)
      s += a * ((v(x0, y0) * (1 - fx) + v(x0 + 1, y0) * fx) * (1 - fy) + (v(x0, y0 + 1) * (1 - fx) + v(x0 + 1, y0 + 1) * fx) * fy);
      a *= 0.5;
    }
    d[j * T + i] = Math.round(s * 255);
  }
  const t = new THREE.DataTexture(d, T, T, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return (texBruitNuages = t);
}
export function creerCiel({ nuages = false, leger = false } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uHaut: { value: COULEURS_CIEL.haut.clone() }, uHorizon: { value: COULEURS_CIEL.horizon.clone() },
      uBas: { value: COULEURS_CIEL.bas.clone() }, uSoleil: { value: SOLEIL.clone() },
      uTeinte: { value: COULEURS_CIEL.zone.clone() }, uMelange: { value: 0 },
      uTemps: { value: 0 }, uCouleurSoleil: { value: new THREE.Color(1.0, 0.9, 0.72) },
      uBruitNuages: { value: nuages ? bruitNuages() : null }, // (lue seulement par la version légère)
    },
    defines: nuages ? (leger ? { NUAGES: 1, NUAGES_LEGERS: 1 } : { NUAGES: 1 }) : {},
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform vec3 uHaut, uHorizon, uBas, uSoleil, uTeinte, uCouleurSoleil; uniform float uMelange, uTemps;
      #ifdef NUAGES_LEGERS
      uniform sampler2D uBruitNuages;
      #endif
      varying vec3 vDir;
      float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float bruit(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p, int n) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { if (i >= n) break; s += a * bruit(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(3.1, 1.7); a *= 0.5; }
        return s;
      }
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        float hz = pow(1.0 - max(y, 0.0), 5.0);           // épaisseur d'air traversée
        vec3 c = mix(uHaut, uHorizon, hz);
        c = mix(c, uBas, smoothstep(0.0, -0.25, y));
        float s = max(dot(d, uSoleil), 0.0);
        // halo du soleil (plus large près de l'horizon) et horizon plus chaud du côté du soleil
        c += uCouleurSoleil * (pow(s, 10.0) * 0.28 + pow(s, 80.0) * 0.5) * (0.55 + 0.45 * hz);
        c = mix(c, c * uCouleurSoleil * 1.25, pow(s, 3.0) * hz * 0.4);
        c += uCouleurSoleil * pow(s, 2200.0) * 22.0;       // disque du soleil
        #ifdef NUAGES
        if (y > 0.0) {
          vec2 p = d.xz / (y + 0.07) * 0.85 + vec2(uTemps * 0.0035, uTemps * 0.0012);
          #ifdef NUAGES_LEGERS
          // (version légère : le bruit est lu dans l'image faite une fois, bruitNuages())
          float n = texture2D(uBruitNuages, p * 0.125).r;
          #else
          float n = fbm(p, 5);
          #endif
          float couv = smoothstep(0.47, 0.76, n) * smoothstep(0.0, 0.14, y);
          // éclairage du nuage : plus clair du côté du soleil (on regarde un peu plus loin vers le soleil)
          #ifdef NUAGES_LEGERS
          float n2 = texture2D(uBruitNuages, (p + normalize(uSoleil.xz + 1e-4) * 0.09) * 0.125).r * 0.903; // (même écart moyen qu'avec fbm(…, 3))
          #else
          float n2 = fbm(p + normalize(uSoleil.xz + 1e-4) * 0.09, 3);
          #endif
          float eclaire = clamp(0.66 + (n - n2) * 2.6, 0.3, 1.12);
          vec3 ombre = mix(uHorizon, uHaut, 0.35) * 0.82;
          vec3 cn = mix(ombre, uCouleurSoleil * 1.05, eclaire);
          cn += uCouleurSoleil * pow(s, 8.0) * (1.0 - smoothstep(0.55, 0.9, n)) * 0.8; // bords dorés près du soleil
          cn = mix(cn, uHorizon, hz * 0.55);                // nuages lointains voilés
          c = mix(c, cn, couv * 0.95);
        }
        #endif
        c = mix(c, uTeinte * (0.7 + 0.5 * smoothstep(-0.2, 0.6, y)), uMelange);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
  });
  const ciel = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), m);
  ciel.renderOrder = -10;
  ciel.frustumCulled = false;
  return ciel;
}

// ---------- Mer ----------
export function creerMer(monde) {
  // Carte des hauteurs du terrain dans une texture : la mer sait où est la plage
  const N = monde.N, D = new Uint16Array(N * N);
  for (let i = 0; i < N * N; i++) D[i] = THREE.DataUtils.toHalfFloat(monde.H[i]);
  const hauteurs = new THREE.DataTexture(D, N, N, THREE.RedFormat, THREE.HalfFloatType);
  hauteurs.magFilter = hauteurs.minFilter = THREE.LinearFilter;
  hauteurs.needsUpdate = true;
  const geo = new THREE.PlaneGeometry(monde.DEMI * 6, monde.DEMI * 6, 200, 200); // (assez grande pour ne jamais voir son bord)
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTemps: { value: 0 }, uHauteurs: { value: null }, uDemi: { value: monde.DEMI }, uN: { value: N },
      uSoleil: { value: SOLEIL.clone() }, uCiel: { value: COULEURS_CIEL.horizon.clone() }, uHaut: { value: COULEURS_CIEL.haut.clone() },
      uCouleurSoleil: { value: new THREE.Color(1.0, 0.93, 0.78) },
      // (rendu réaliste : eau peu profonde turquoise, puis bleu-vert profond, plus naturels)
      uPeu: { value: new THREE.Color('#45c4b8') }, uFond: { value: new THREE.Color('#13609e') }, uLarge: { value: new THREE.Color('#0b3f78') },
    }]),
    vertexShader: `
      uniform float uTemps;
      varying vec3 vMonde; varying float vVague;
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position;
        float v = sin(p.x * 0.07 + uTemps * 1.1) * 0.16 + cos(p.z * 0.06 + uTemps * 0.9) * 0.14 + sin((p.x + p.z) * 0.13 + uTemps * 1.7) * 0.05;
        p.y += v;
        vVague = v;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        vMonde = (modelMatrix * vec4(p, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D uHauteurs; uniform float uDemi, uN, uTemps;
      uniform vec3 uSoleil, uCiel, uHaut, uCouleurSoleil, uPeu, uFond, uLarge;
      varying vec3 vMonde; varying float vVague;
      #include <fog_pars_fragment>
      void main() {
        vec2 uv = (vMonde.xz + uDemi) / (2.0 * uDemi);
        float h = -8.0;
        if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) h = texture2D(uHauteurs, uv * (uN - 1.0) / uN + 0.5 / uN).r;
        float prof = max(0.0, vVague * 0.5 - h);
        vec3 col = mix(uPeu, uFond, smoothstep(0.0, 4.5, prof));
        col = mix(col, uLarge, smoothstep(5.0, 9.0, prof));
        vec2 q = vMonde.xz;
        // petites vagues : 5 trains de vagues dans des directions irrégulières (pas de grille = pas de damier),
        // chacun s'efface quand il devient plus fin qu'un pixel (sinon il scintille au loin)
        vec2 dq = fwidth(q); float px = max(dq.x, dq.y);
        vec2 w = q + vec2(sin(q.y * 0.045 + uTemps * 0.3), cos(q.x * 0.05 - uTemps * 0.25)) * 3.0;
        vec2 g = vec2(0.0);
        #define VAGUE(ang, k, a, v) { vec2 d = vec2(cos(ang), sin(ang)); g += d * (cos(dot(w, d) * (k) + uTemps * (v)) * (a) * (k) * (1.0 - smoothstep(0.3, 0.9, (k) * px))); }
        VAGUE(0.35, 0.23, 0.15, 0.9)
        VAGUE(1.95, 0.41, 0.08, 1.3)
        VAGUE(2.80, 0.67, 0.045, 1.7)
        VAGUE(4.10, 1.13, 0.022, 2.2)
        VAGUE(5.30, 1.87, 0.012, 2.9)
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 vue = normalize(cameraPosition - vMonde);
        // reflet du ciel : la couleur du ciel dans la direction du reflet (horizon clair, haut plus bleu), selon Fresnel
        vec3 rv = reflect(-vue, n);
        vec3 cielR = mix(uCiel, uHaut, smoothstep(0.0, 0.5, rv.y));
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, vue), 0.0), 5.0);
        col = mix(col, cielR, clamp(fres * 1.15, 0.0, 0.85));
        vec3 r = reflect(-uSoleil, n);
        float spec = pow(max(dot(r, vue), 0.0), 220.0);
        col += uCouleurSoleil * (spec * 3.2 + pow(max(dot(r, vue), 0.0), 30.0) * 0.12);
        float ecume = 1.0 - smoothstep(0.0, 0.55, prof);
        float motif = 0.5 + 0.5 * sin(prof * 14.0 - uTemps * 2.6 + sin(q.x * 0.4 + q.y * 0.3) * 2.0);
        float vagueEcume = smoothstep(0.55, 1.1, prof) * (1.0 - smoothstep(1.1, 1.6, prof)) * step(0.82, 0.5 + 0.5 * sin(prof * 9.0 - uTemps * 2.0));
        col = mix(col, vec3(1.0), clamp(ecume * (0.55 + 0.45 * motif) + vagueEcume * 0.5, 0.0, 1.0));
        float alpha = mix(0.5, 0.9, smoothstep(0.0, 3.5, prof));
        alpha = max(alpha, ecume * 0.95);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, fog: true, depthWrite: false,
  });
  m.uniforms.uHauteurs.value = hauteurs;
  const mer = new THREE.Mesh(geo, m);
  mer.renderOrder = 1;
  mer.userData.texture = hauteurs;
  return mer;
}

// ---------- Mur de la zone ----------
export function materiauZone() {
  return new THREE.ShaderMaterial({
    uniforms: { uTemps: { value: 0 }, uRayon: { value: 290 }, uCouleur: { value: new THREE.Color('#a55bff') } },
    vertexShader: `
      varying vec2 vUv; varying vec3 vMonde;
      void main() {
        vUv = uv;
        vMonde = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vMonde, 1.0);
      }`,
    fragmentShader: `
      uniform float uTemps, uRayon; uniform vec3 uCouleur;
      varying vec2 vUv; varying vec3 vMonde;
      void main() {
        float arc = vUv.x * 6.2832 * uRayon;
        float y = vMonde.y;
        float flux = 0.5 + 0.5 * sin(arc * 0.06 + y * 0.035 - uTemps * 0.9 + sin(y * 0.02 + uTemps * 0.5) * 2.5);
        float vagues = 0.5 + 0.5 * sin(y * 0.09 + uTemps * 1.6 + sin(arc * 0.03 + uTemps * 0.4) * 3.0);
        float d = distance(cameraPosition, vMonde);
        float a = 0.14 + 0.2 * flux * vagues;
        a += (1.0 - smoothstep(-5.0, 25.0, y)) * 0.25;
        a *= 1.0 - smoothstep(120.0, 260.0, y);
        a *= mix(1.0, 0.45, smoothstep(60.0, 350.0, d));
        vec3 c = uCouleur * (0.7 + 0.8 * flux * vagues) + vec3(0.3, 0.1, 0.45) * (1.0 - smoothstep(-5.0, 20.0, y));
        gl_FragColor = vec4(c, a);
        #include <colorspace_fragment>
      }`,
    transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false,
  });
}

// ---------- Particules ----------
// Atlas 2x2 : rond doux, cœur, étoile, étincelle
function atlasParticules() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#fff';
  g.save(); g.translate(96, 34); g.beginPath();
  g.moveTo(0, 18); g.bezierCurveTo(-30, -2, -14, -24, 0, -8); g.bezierCurveTo(14, -24, 30, -2, 0, 18); g.fill(); g.restore();
  g.save(); g.translate(32, 96); g.beginPath();
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 11 : 26; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  g.fill(); g.restore();
  const g2 = g.createRadialGradient(96, 96, 0, 96, 96, 30);
  g2.addColorStop(0, 'rgba(255,255,255,1)'); g2.addColorStop(0.15, 'rgba(255,255,255,.9)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = g2; g.fillRect(64, 64, 64, 64);
  g.fillRect(64, 95, 64, 2); g.fillRect(95, 64, 2, 64);
  const t = new THREE.CanvasTexture(cv);
  return t;
}

export class Particules {
  // atlas : texture (par défaut les 4 formes dessinées ici) ; grille : cases par côté ;
  // depuisHaut : cases numérotées depuis le haut-gauche (atlas livré par la session modélisation)
  constructor(scene, max = 1500, { atlas = null, grille = 2, depuisHaut = false } = {}) {
    this.max = max;
    this.liste = [];
    atlas = atlas || atlasParticules();
    this.systemes = [false, true].map(additif => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(max * 3), coul = new Float32Array(max * 3), taille = new Float32Array(max), alpha = new Float32Array(max), forme = new Float32Array(max);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aCouleur', new THREE.BufferAttribute(coul, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aTaille', new THREE.BufferAttribute(taille, 1).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aForme', new THREE.BufferAttribute(forme, 1).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.ShaderMaterial({
        uniforms: { uAtlas: { value: atlas }, uEchelle: { value: 400 }, uGrille: { value: grille }, uHaut: { value: depuisHaut ? 1 : 0 } },
        vertexShader: `
          attribute vec3 aCouleur; attribute float aTaille, aAlpha, aForme;
          uniform float uEchelle;
          varying vec3 vCouleur; varying float vAlpha, vForme;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aTaille * uEchelle / max(0.1, -mv.z);
            gl_Position = projectionMatrix * mv;
            vCouleur = aCouleur; vAlpha = aAlpha; vForme = aForme;
          }`,
        fragmentShader: `
          uniform sampler2D uAtlas; uniform float uGrille, uHaut;
          varying vec3 vCouleur; varying float vAlpha, vForme;
          void main() {
            float ligne = floor(vForme / uGrille + 0.001);
            if (uHaut > 0.5) ligne = uGrille - 1.0 - ligne;
            vec2 o = vec2(mod(vForme, uGrille), ligne) / uGrille;
            vec2 uv = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) / uGrille + o;
            vec4 t = texture2D(uAtlas, uv);
            float a = t.a * vAlpha;
            if (a < 0.01) discard;
            gl_FragColor = vec4(vCouleur * t.rgb, a);
            #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false,
        blending: additif ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const pts = new THREE.Points(geo, m);
      pts.frustumCulled = false;
      pts.renderOrder = 6;
      scene.add(pts);
      return { pts, geo, n: 0 };
    });
    this.c = new THREE.Color();
  }

  // forme : 0 rond, 1 cœur, 2 étoile, 3 étincelle
  ajouter(o) {
    if (this.liste.length >= this.max * 2 - 4) return;
    this.c.set(o.couleur || '#ffffff');
    this.liste.push({
      x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
      vie: o.vie || 1, age: 0, taille: o.taille || 0.4, tailleFin: o.tailleFin ?? (o.taille || 0.4),
      r: this.c.r, g: this.c.g, b: this.c.b, alpha: o.alpha ?? 1, forme: o.forme || 0,
      additif: o.additif ? 1 : 0, gravite: o.gravite || 0, frein: o.frein || 0,
    });
  }

  maj(dt, camera, hauteurEcran) {
    const echelle = hauteurEcran / (2 * Math.tan(camera.fov * Math.PI / 360));
    const n = [0, 0];
    for (let i = this.liste.length - 1; i >= 0; i--) {
      const p = this.liste[i];
      p.age += dt;
      if (p.age >= p.vie) { this.liste[i] = this.liste[this.liste.length - 1]; this.liste.pop(); continue; }
      p.vy -= p.gravite * dt;
      if (p.frein) { const f = Math.max(0, 1 - p.frein * dt); p.vx *= f; p.vy *= f; p.vz *= f; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (const p of this.liste) {
      const s = this.systemes[p.additif];
      const k = n[p.additif];
      if (k >= this.max) continue;
      const t = p.age / p.vie;
      const A = s.geo.attributes;
      A.position.array[k * 3] = p.x; A.position.array[k * 3 + 1] = p.y; A.position.array[k * 3 + 2] = p.z;
      A.aCouleur.array[k * 3] = p.r; A.aCouleur.array[k * 3 + 1] = p.g; A.aCouleur.array[k * 3 + 2] = p.b;
      A.aTaille.array[k] = p.taille + (p.tailleFin - p.taille) * t;
      A.aAlpha.array[k] = p.alpha * (t < 0.15 ? t / 0.15 : 1 - Math.max(0, t - 0.5) / 0.5);
      A.aForme.array[k] = p.forme;
      n[p.additif] = k + 1;
    }
    for (let i = 0; i < 2; i++) {
      const s = this.systemes[i];
      s.geo.setDrawRange(0, n[i]);
      for (const nom of ['position', 'aCouleur', 'aTaille', 'aAlpha', 'aForme']) s.geo.attributes[nom].needsUpdate = true;
      s.pts.material.uniforms.uEchelle.value = echelle;
    }
  }
}
