// Cinématique de la saison : « Le Grand Réveil » (saison 2). Jouée UNE seule fois par joueur, à la 1re ouverture du jeu
// de la saison (puis plus jamais, sauf à la saison suivante). Elle filme la VRAIE île de la saison (graine fixe,
// js/saison.js) avec le moteur du jeu : rien à télécharger. Bouton « Passer » à tout moment.
// Chaque fois qu'un perso parle (Grondin, Pousse, Zyeuto, Bip), la caméra le montre de près, face à nous,
// et il « parle » : il rebondit, son halo s'allume et une bulle apparaît au-dessus de lui.
import * as THREE from 'three';
import { SAISON, NOM_SAISON, TITRE_SAISON, COLLAB_ACTIVE } from './saison.js';
import { ESPRITS, creerEsprit, jouerEsprit, animerEsprit } from './esprits.js';
import { modeleGlb, clipAnimation, chargerCosmetiques, modelesDecorPrets, aModele } from './modeles.js';

const $ = s => document.querySelector(s);
const lisse = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const entre = (t, a, b) => lisse((t - a) / (b - a));
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Le découpage : chaque plan commence à ce moment-là (en secondes)
const PLAN = { mer: 0, grondin: 8.5, pousse: 12.6, ile: 17.4, survol: 24.6, zyeuto: 30.4, labo: 35, question: 41, cargo: 45.2, bip: 50.4, scene: 56.2, dirigeable: 60.6, carton: 68.4 };
const DUREE = 74;
const TRIO = ['orage', 'soin', 'vision']; // les trois esprits qui parlent (Grondin, Pousse, Zyeuto)
const AUTRES = ['dragon', 'ombre', 'protection']; // ceux qui ne parlent pas (autour du Labo, puis sur la scène)
const COULEUR_BIP = '#5ef3ff';
// Les modèles 3D sans lesquels l'histoire est moins belle : à la 1re visite (réseau lent), ils arrivent parfois après
// l'ouverture de la page ; le bouton « Regarder » les attend (25 s au plus), et ceux qui arrivent plus tard sont mis en route
const MODELES_HISTOIRE = ['esprit_orage', 'esprit_soin', 'esprit_vision', 'transporteur', 'cargaison'];
const ATTENTE_MAX = 25000;
let decorCharge = false; // vrai quand le jeu a fini de charger tous ses modèles (rien de plus n'arrivera)
modelesDecorPrets.then(() => { decorCharge = true; }, () => { decorCharge = true; });

// À jouer ? (jamais quand on arrive par un lien de partie ou depuis l'espace admin ; ?histoire=1 / ?histoire=0 pour les tests)
export function histoireAJouer({ profil, reglages, params }) {
  if (params.get('histoire') === '0') return false;
  if (params.get('histoire') === '1') return true;
  if (params.get('code') || params.get('essayer')) return false;
  return Math.max(profil.histoireVue | 0, reglages.histoireVue | 0) < SAISON;
}

const nomEsprit = (type, defaut) => (ESPRITS[type] && ESPRITS[type].nom) || defaut;

// Portrait rond de Bip pour les sous-titres (dessiné une fois : il n'a pas de vignette)
let imageBip = null;
function portraitBip() {
  if (imageBip) return imageBip;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const fond = g.createRadialGradient(64, 58, 6, 64, 64, 70); fond.addColorStop(0, '#3b2a78'); fond.addColorStop(1, '#120a2a');
  g.fillStyle = fond; g.fillRect(0, 0, 128, 128);
  // antenne
  g.strokeStyle = '#8b5cf6'; g.lineWidth = 6; g.beginPath(); g.moveTo(64, 30); g.lineTo(64, 15); g.stroke();
  g.shadowColor = COULEUR_BIP; g.shadowBlur = 10; g.fillStyle = COULEUR_BIP; g.beginPath(); g.arc(64, 13, 7, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
  // corps et tête violets
  g.fillStyle = '#7c4dff'; g.beginPath(); g.roundRect(32, 100, 64, 40, 18); g.fill();
  g.fillStyle = '#8b5cf6'; g.beginPath(); g.roundRect(16, 28, 96, 78, 28); g.fill();
  // écran sombre, yeux en pilules et sourire cyan
  g.fillStyle = '#1d1733'; g.beginPath(); g.roundRect(27, 40, 74, 54, 18); g.fill();
  g.shadowColor = COULEUR_BIP; g.shadowBlur = 8; g.fillStyle = COULEUR_BIP;
  for (const x of [49, 79]) { g.beginPath(); g.roundRect(x - 5, 50, 10, 19, 5); g.fill(); }
  g.strokeStyle = COULEUR_BIP; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.arc(64, 70, 12, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  imageBip = cv.toDataURL('image/png');
  return imageBip;
}

export class Histoire {
  // c = { scene, camera, monde, mer, dirigeable, son, jouerMusique, reglerVent, majJourNuit, placerSoleil, explosion, angleMenu, demarrerSon, fin }
  constructor(c) {
    this.c = c; this.t = 0; this.joue = false; this.fini = false;
    this.vitesse = 1; // pour les tests : 0 = pause
    const m = c.monde, D = m.DEMI;
    this.D = D;
    this.arene = m.lieux.find(l => l.type === 'arene') || { x: 0, z: 0, h: 5, rayon: 30 };
    this.mont = m.montagne || { x: D * 0.4, z: 0 };
    this.ecran = (m.anim && m.anim.ecrans || []).find(e => e.type === 'geant') || null;
    this.sol = (x, z) => Math.max(0, m.hauteurTerrain(x, z));
    this.acteurs = new THREE.Group();
    c.scene.add(this.acteurs);
    this.aJeter = []; // géométries, matériaux et images faits ici (rendus à la fin)
    this.persos = [];
    this.parle = null; // qui parle en ce moment ('orage', 'soin', 'vision', 'bip' ou rien)
    this.plan = '';
    this.cible = new THREE.Vector3();
    // sous-titres : [début (s), qui, texte, durée] (qui = '' : le narrateur)
    this.dialogues = [
      [0.8, '', 'Après la grande fête de la saison 1, l’île de Natx Royale s’est endormie… tout au fond de la mer.', 5.8],
      [8.8, 'orage', 'Vous sentez ça ? Ça gronde là-dessous !', 3.4],
      [12.9, 'soin', 'Les esprits se réveillent… et l’île se réveille avec nous !', 4.3],
      [18.6, '', 'Une île deux fois plus grande surgit des vagues : 17 lieux, des montagnes, des rivières, des lacs…', 5.4],
      [30.8, 'vision', 'J’en vois, des coins secrets… et des coffres partout !', 3.8],
      [35.5, '', 'Au milieu de l’île, un drôle de laboratoire est apparu.', 3.8],
      [41.4, 'soin', 'Mais… qui a construit ça ?', 3.4],
      [50.8, 'bip', `Bip bip ! C’est moi, Bip le robot de ${COLLAB_ACTIVE.nom} ! J’ai apporté des objets exclusifs.`, 5],
      [56.5, 'bip', 'Et après la partie… viens apprendre à coder avec moi !', 3.8],
      [61, '', `La ${NOM_SAISON} commence. Le dirigeable est prêt…`, 3.6],
      [64.9, '', 'Saute, explore la nouvelle île… et sois le dernier debout !', 3.3],
    ];
    this.prochainDialogue = 0;
    this.sons = [[4, 'esprit_rare', 0.5], [7, 'esprit_soin', 0.6], [9.1, 'esprit_foudre', 0.7], [9.6, 'explosion', 0.9], [11, 'zone', 0.8],
      [13.1, 'esprit_soin', 0.6], [16, 'explosion', 0.9], [19.5, 'zone', 0.7], [30.9, 'esprit_rare', 0.6], [36.2, 'esprit_rare', 0.8],
      [45.6, 'ravito', 0.7], [49.8, 'cadeau', 0.9], [60.9, 'arrivee', 0.8], [68.6, 'victoire', 0.8]];
    this.prochainSon = 0;
    // les portraits des esprits (vignettes du jeu) sont chargés tout de suite pour être prêts à leur 1re réplique
    this.images = TRIO.map(k => { const im = new Image(); im.src = this.infoPerso(k).image; return im; });
    this.preparerTextures();
    this.preparerReperes();
    this.A = {}; // animations du cargo et de la caisse
    this.preparerCargo();
    this.preparerEsprits();
    this.preparerBip();
    this.preparerLueursMer();
    this.toutLa = false; this.prochaineVerif = 0;
    this.afficherTitre();
    this.attendreModeles();
  }

  // ---------- écran titre (le clic débloque le son et, sur Android, le plein écran) ----------
  afficherTitre() {
    const o = $('#cinematique');
    $('#cineSaison').textContent = NOM_SAISON.toUpperCase();
    $('#cineNom').textContent = TITRE_SAISON;
    $('#cineSousTitre').classList.add('cache');
    $('#cineCarton').classList.add('cache');
    $('#cineTitre').classList.remove('cache');
    o.classList.remove('cache');
    $('#cineRegarder').onclick = () => this.lancer();
    $('#cinePasser').onclick = () => this.passer();
    this.clavier = e => { if (e.key === 'Escape') this.passer(); };
    addEventListener('keydown', this.clavier);
    // l'île est cachée sous la mer pendant l'écran titre : on la voit surgir au lancement
    this.poserIle(-85);
    this.c.majJourNuit(0.85);
  }
  // Le bouton « Regarder » attend les modèles de l'histoire (esprits qui parlent, cargo, caisse, Bip), 25 s au plus :
  // sinon, à la 1re visite sur un réseau lent, on verrait des esprits « de secours » et pas d'avion ni de caisse
  attendreModeles() {
    const bouton = $('#cineRegarder');
    if (!bouton.dataset.texte) bouton.dataset.texte = bouton.textContent;
    const debut = performance.now();
    const verifier = () => {
      this.attente = 0;
      if (this.fini || this.joue) return;
      this.rafraichirModeles();
      const manque = MODELES_HISTOIRE.filter(n => !aModele(n)).length + (this.bip.glb ? 0 : 1);
      const rienDePlus = decorCharge && this.bipCharge; // tout ce qui pouvait arriver est arrivé
      if (manque === 0 || rienDePlus || performance.now() - debut > ATTENTE_MAX) {
        bouton.disabled = false;
        bouton.textContent = bouton.dataset.texte;
        return;
      }
      bouton.disabled = true;
      const total = MODELES_HISTOIRE.length + 1;
      bouton.textContent = `⏳ Chargement… ${total - manque}/${total}`;
      this.attente = setTimeout(verifier, 250);
    };
    verifier();
  }
  // Met les vrais modèles à la place de ceux « de secours » dès qu'ils arrivent (jamais sous nos yeux : seulement
  // pour un perso qui n'est pas à l'écran) ; le cargo et sa caisse, seulement avant leur plan
  rafraichirModeles() {
    if (this.fini) return;
    if ((!this.avion || !this.caisse) && this.t < PLAN.cargo - 0.5) this.preparerCargo();
    for (const a of this.persos) {
      if (!a.esprit || a.objet.userData.mixer || a.porteur.visible || !aModele('esprit_' + a.cle)) continue;
      const g = this.fabriquerEsprit(a.cle);
      a.corps.remove(a.objet);
      a.corps.add(g);
      a.objet = g;
    }
    if (this.bip && !this.bip.glb && !this.bip.porteur.visible) this.mettreBipGlb();
    // (tant qu'il en manque, on revérifie chaque seconde : c'est très peu de calcul)
    this.toutLa = !!(this.avion && this.caisse && this.bip.glb && this.persos.every(a => !a.esprit || a.objet.userData.mixer));
  }
  lancer() {
    if (this.joue) return;
    this.joue = true;
    clearTimeout(this.attente);
    this.rafraichirModeles();
    try { this.c.demarrerSon(); } catch (e) { /* rien */ }
    $('#cineTitre').classList.add('cache');
    $('#cineSousTitre').classList.remove('cache');
    this.lancerMusique();
  }
  // la musique de l'histoire ; si le jeu ne la connaît pas (encore), celle du dirigeable
  lancerMusique() {
    let lancee;
    try { lancee = this.c.jouerMusique('histoire'); } catch (e) { lancee = false; }
    if (lancee === false) this.c.jouerMusique('dirigeable');
  }
  passer() {
    if (this.fini) return;
    this.terminer();
  }

  // ---------- préparatifs ----------
  preparerTextures() {
    // lueur ronde (halo des persos, lumière sous l'eau)
    const l = document.createElement('canvas'); l.width = l.height = 64;
    const g = l.getContext('2d'), d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(0.35, 'rgba(255,255,255,.55)'); d.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = d; g.fillRect(0, 0, 64, 64);
    this.texLueur = new THREE.CanvasTexture(l); this.texLueur.colorSpace = THREE.SRGBColorSpace;
    // bulle de parole (blanche, avec trois points)
    const b = document.createElement('canvas'); b.width = 128; b.height = 112;
    const k = b.getContext('2d');
    k.fillStyle = '#ffffff'; k.strokeStyle = '#1d1733'; k.lineWidth = 6;
    k.beginPath(); k.roundRect(6, 6, 116, 74, 30); k.moveTo(48, 78); k.lineTo(58, 104); k.lineTo(74, 78); k.fill(); k.stroke();
    k.fillStyle = '#ffffff'; k.fillRect(50, 70, 22, 8); // (cache le trait entre la bulle et sa pointe)
    k.fillStyle = '#7c4dff';
    for (const x of [36, 64, 92]) { k.beginPath(); k.arc(x, 43, 10, 0, Math.PI * 2); k.fill(); }
    this.texBulle = new THREE.CanvasTexture(b); this.texBulle.colorSpace = THREE.SRGBColorSpace;
    this.aJeter.push(this.texLueur, this.texBulle);
  }
  // les endroits où l'histoire se passe : la mer à l'est (hors de l'île), le sommet, le Labo de Bip
  preparerReperes() {
    const D = this.D, a = this.arene, m = this.c.monde;
    // en mer, au large de l'île : là où les esprits se réveillent
    this.S = V(D * 1.25, 0, D * 0.35);
    this.dir = V(this.S.x, 0, this.S.z).normalize();     // de l'île vers le large
    this.cote = V(-this.dir.z, 0, this.dir.x);           // sur le côté
    const S = this.S, dir = this.dir, cote = this.cote;
    this.posMer = {
      orage: S.clone().add(V(0, 1.9, 0)),
      soin: S.clone().addScaledVector(cote, -3.4).addScaledVector(dir, -0.8).add(V(0, 1.7, 0)),
      vision: S.clone().addScaledVector(cote, 3.4).addScaledVector(dir, -0.8).add(V(0, 2.1, 0)),
    };
    // le sommet de la grande montagne (Zyeuto plane au-dessus)
    const M = this.mont;
    let haut = { x: M.x, z: M.z, h: m.hauteurTerrain(M.x, M.z) };
    for (let dx = -60; dx <= 60; dx += 4) for (let dz = -60; dz <= 60; dz += 4) {
      const h = m.hauteurTerrain(M.x + dx, M.z + dz);
      if (h > haut.h) haut = { x: M.x + dx, z: M.z + dz, h };
    }
    this.sommet = haut;
    this.posZyeuto = V(haut.x, haut.h + 8, haut.z);
    // Labo de Bip : sol de la salle, devant l'arche, caisse de Bip, scène
    const cx = a.x, cz = a.z, h = a.h !== undefined ? a.h : this.sol(cx, cz);
    this.L = { cx, cz, h };
    this.posArche = { soin: V(cx + 0.8, h + 2.1, cz + 24), orage: V(cx - 2.4, h + 2.8, cz + 22.4), vision: V(cx + 3.8, h + 2.6, cz + 22.2) };
    this.caisseXZ = { x: cx - 3, z: cz + 29 };
    this.posBip = V(cx - 3, h + 1.7, cz + 32.2); // devant sa caisse ouverte (ses côtés tombent à 2 m autour), à 90 cm du sol
    // le trio écoute Bip, à côté de lui (pas devant, et hors de la caisse ouverte)
    this.posAutourBip = { orage: V(cx - 6.1, h + 1.6, cz + 31.2), soin: V(cx - 0.66, h + 1.75, cz + 31.2), vision: V(cx - 5.6, h + 2.9, cz + 30.2) };
    // Bip au pied de la scène : les faisceaux des projecteurs (qui balaient jusqu'à cz - 3,8) restent derrière lui
    this.posBipScene = V(cx, h + 1.9, cz - 2.4);
    this.posScene = { orage: V(cx - 2.8, h + 3.5, cz - 10.4), soin: V(cx + 2.9, h + 3.1, cz - 10.2), vision: V(cx + 4.6, h + 4.1, cz - 11.4),
      dragon: V(cx - 4.9, h + 3.9, cz - 11.6), ombre: V(cx - 6.6, h + 3.0, cz - 10.6), protection: V(cx + 6.6, h + 3.2, cz - 10.8) };
  }

  // Un acteur : « porteur » (place + regarde la caméra), « corps » (rebondit quand il parle), halo et bulle à part
  creerActeur(cle, objet, { taille, couleur, flotte = false, esprit = false }) {
    const porteur = new THREE.Group(), corps = new THREE.Group();
    corps.add(objet); porteur.add(corps);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texLueur, color: couleur, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const tailleHalo = taille * (esprit ? 2.3 : 2.1);
    halo.scale.setScalar(tailleHalo);
    halo.position.set(0, 0, -taille * 0.35); // un peu derrière lui (le porteur regarde la caméra vers +Z)
    halo.renderOrder = 4; // après la mer (renderOrder 1), sinon elle le recouvre
    const bulle = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texBulle, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
    const lb = esprit ? 0.42 : 0.5;
    bulle.scale.set(lb, lb * 112 / 128, 1);
    bulle.renderOrder = 20;
    bulle.visible = false;
    const yBulle = taille * 0.5 + lb * 0.55;
    porteur.add(halo, bulle);
    porteur.visible = false;
    this.acteurs.add(porteur);
    this.aJeter.push(halo.material, bulle.material);
    const a = { cle, porteur, corps, objet, halo, bulle, taille, tailleHalo, yBulle, flotte, esprit, k: 0, phase: Math.random() * 6, yeux: null, apparu: false };
    this.persos.push(a);
    return a;
  }
  perso(cle) { return this.persos.find(a => a.cle === cle) || null; }
  infoPerso(cle) {
    if (cle === 'bip') return { nom: 'Bip', couleur: COULEUR_BIP, image: portraitBip(), icone: '🤖' };
    const d = ESPRITS[cle] || {};
    return { nom: d.nom || cle, couleur: d.couleur || '#ffd23f', image: `modeles/admin/vignettes/esprit/${cle}.webp?v=1`, icone: d.icone || '✨' };
  }

  // un esprit de l'histoire : le trio qui parle est un peu plus grand, pour bien le voir en gros plan, et sans anneaux
  // de rareté (ils passeraient devant son visage)
  fabriquerEsprit(type) {
    const parleur = TRIO.includes(type), i = [...TRIO, ...AUTRES].indexOf(type);
    const g = creerEsprit(type, parleur ? 2.2 : 1.6, parleur ? null : i % 2 ? 'epique' : 'legendaire');
    if (!g.userData.mixer) {
      // esprit « de secours » (son modèle n'est pas encore arrivé) : à la même échelle, il serait deux fois plus gros que
      // le vrai et déborderait de l'écran en gros plan. On le ramène à la taille du vrai (environ 1 m), sans ses anneaux,
      // qui passeraient devant son visage. Le vrai modèle prend sa place dès qu'il arrive (voir rafraichirModeles).
      if (parleur && g.userData.accents) g.userData.accents.traverse(o => { if (o.isMesh && o.geometry.type === 'TorusGeometry') o.visible = false; });
      g.scale.setScalar(parleur ? 1 : 0.75);
    }
    g.rotation.y = Math.PI; // un esprit regarde vers -Z : on le tourne vers +Z (le porteur, lui, regarde la caméra)
    return g;
  }
  preparerEsprits() {
    for (const type of [...TRIO, ...AUTRES].filter(t => ESPRITS[t])) {
      const parleur = TRIO.includes(type);
      this.creerActeur(type, this.fabriquerEsprit(type), { taille: parleur ? 0.95 : 0.7, couleur: ESPRITS[type].couleur, esprit: true });
    }
    // autour du Labo (dehors) pour ceux qui ne parlent pas
    const a = this.L, R = 33;
    this.posLabo = {};
    [['dragon', Math.PI / 2 + 1.15], ['ombre', Math.PI / 2 - 1.15], ['protection', -Math.PI / 2]].forEach(([k, ang]) => {
      const x = a.cx + Math.cos(ang) * R, z = a.cz + Math.sin(ang) * R;
      this.posLabo[k] = V(x, this.sol(x, z) + 2.4, z);
    });
    Object.assign(this.posLabo, this.posArche);
  }

  // ---------- Bip en 3D : le Mini-Bip de la collab agrandi à 1,6 m ; un Bip en formes simples s'il n'est pas (encore) chargé ----------
  preparerBip() {
    const boite = new THREE.Group();
    this.bip = this.creerActeur('bip', boite, { taille: 1.6, couleur: COULEUR_BIP, flotte: true });
    this.bipCharge = this.mettreBipGlb();
    if (!this.bipCharge) {
      this.bipDeSecours();
      // le vrai Bip prend sa place dès que son fichier est là (s'il n'est pas à l'écran à ce moment-là)
      chargerCosmetiques(['dos:mini_bip']).catch(() => {}).then(() => { this.bipCharge = true; this.rafraichirModeles(); });
    }
  }
  // Bip fait 1,6 m de haut (jet compris), centré sur son porteur : le modèle livré comme le Bip de secours
  ajusterBip(o) {
    o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o);
    const k = 1.6 / Math.max(0.05, b.max.y - b.min.y);
    o.scale.setScalar(k);
    o.position.set(-(b.min.x + b.max.x) / 2 * k, -(b.min.y + b.max.y) / 2 * k, -(b.min.z + b.max.z) / 2 * k);
  }
  mettreBipGlb() {
    if (this.bip.glb) return true;
    const o = modeleGlb('dos_mini_bip', { ombres: false });
    if (!o) return false;
    this.ajusterBip(o);
    // ses lumières (yeux, sourire, antenne) : des matériaux à lui, pour les faire clignoter quand il parle
    const lumieres = [];
    o.traverse(m => {
      if (!m.isMesh) return;
      const changer = x => {
        if (!x || !/lumiere|neon/i.test(x.name || '') || !x.emissive) return x;
        const copie = x.clone();
        this.aJeter.push(copie);
        lumieres.push({ m: copie, base: copie.emissiveIntensity || 1.6 });
        return copie;
      };
      m.material = Array.isArray(m.material) ? m.material.map(changer) : changer(m.material);
    });
    const boite = this.bip.objet;
    while (boite.children.length) boite.remove(boite.children[0]);
    boite.add(o);
    this.bip.glb = true;
    this.bip.yeux = (s, k, t) => {
      // quand il parle : ses yeux et son sourire s'allument et s'éteignent au rythme des mots ; sinon un clin d'œil de temps en temps
      const flash = k > 0.05 ? 1 + ((Math.sin(t * 17) > -0.1 ? 1.7 : 0.3) - 1) * k : (Math.sin(t * 1.3) > 0.985 ? 0.3 : 1);
      for (const l of lumieres) l.m.emissiveIntensity = l.base * flash;
    };
    return true;
  }
  bipDeSecours() {
    const jeter = x => { this.aJeter.push(x); return x; };
    const violet = jeter(new THREE.MeshStandardMaterial({ color: '#8b5cf6', roughness: 0.45, emissive: '#2a1260', emissiveIntensity: 0.6 }));
    const violetFonce = jeter(new THREE.MeshStandardMaterial({ color: '#7c4dff', roughness: 0.5, emissive: '#220e52', emissiveIntensity: 0.5 }));
    const ecran = jeter(new THREE.MeshStandardMaterial({ color: '#1d1733', roughness: 0.25, metalness: 0.1 }));
    const cyan = jeter(new THREE.MeshBasicMaterial({ color: new THREE.Color(COULEUR_BIP).multiplyScalar(1.6), toneMapped: false }));
    const jet = jeter(new THREE.MeshBasicMaterial({ color: COULEUR_BIP, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const g = new THREE.Group();
    const piece = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(jeter(geo), mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); g.add(m); return m; };
    piece(new THREE.SphereGeometry(0.5, 28, 18), violet, 0, 0.12, 0, 1.15, 0.85, 0.95);           // tête
    piece(new THREE.SphereGeometry(0.3, 20, 14), violetFonce, 0, -0.48, 0, 1, 0.8, 0.9);           // petit corps
    piece(new THREE.SphereGeometry(0.4, 28, 18), ecran, 0, 0.14, 0.33, 1.05, 0.68, 0.3);            // écran du visage
    const yeux = [-1, 1].map(s => piece(new THREE.CapsuleGeometry(0.045, 0.09, 4, 10), cyan, s * 0.14, 0.2, 0.465));
    const sourire = piece(new THREE.TorusGeometry(0.1, 0.018, 6, 18, Math.PI), cyan, 0, 0.07, 0.465);
    sourire.rotation.z = Math.PI;
    piece(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 8), violetFonce, 0, 0.62, 0);             // antenne
    piece(new THREE.SphereGeometry(0.065, 14, 10), cyan, 0, 0.76, 0);                               // boule de l'antenne
    for (const s of [-1, 1]) piece(new THREE.SphereGeometry(0.11, 14, 10), violet, s * 0.66, -0.12, 0.06); // mains
    const flamme = piece(new THREE.ConeGeometry(0.16, 0.32, 14, 1, true), jet, 0, -0.86, 0);       // jet qui le fait flotter
    flamme.rotation.x = Math.PI;
    this.ajusterBip(g); // même taille que le vrai (sinon, avec son jet, il dépasse en bas sur le sous-titre)
    this.bip.objet.add(g);
    this.bip.glb = false;
    this.bip.yeux = (s, k, t) => {
      const cligne = k > 0.05 ? Math.sin(t * 17) > -0.1 : Math.sin(t * 1.3) > 0.985;
      for (const o of yeux) o.scale.y = cligne && k <= 0.05 ? 0.15 : 1;
      cyan.color.setStyle(COULEUR_BIP).multiplyScalar(k > 0.05 ? (cligne ? 2 : 0.8) : 1.6);
      sourire.scale.set(1 + s * 0.25, 1 + s * 1.8, 1); // sa bouche s'ouvre et se ferme
      flamme.scale.y = 0.85 + Math.sin(t * 20) * 0.15;
    };
  }

  // lumières sous l'eau, puis vagues en rond quand les esprits sortent de la mer
  preparerLueursMer() {
    const geoDisque = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const geoAnneau = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
    this.aJeter.push(geoDisque, geoAnneau);
    this.lueursMer = TRIO.map((k, i) => {
      const p = this.posMer[k];
      const disque = new THREE.Mesh(geoDisque, new THREE.MeshBasicMaterial({ map: this.texLueur, color: ESPRITS[k].couleur, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      disque.position.set(p.x, 0.42, p.z); disque.scale.setScalar(7);
      const anneau = new THREE.Mesh(geoAnneau, new THREE.MeshBasicMaterial({ color: '#e8fbff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      anneau.position.set(p.x, 0.45, p.z);
      // (une boule de lumière en plus : le disque à plat se voit mal quand la caméra est basse)
      const boule = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texLueur, color: ESPRITS[k].couleur, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      boule.position.set(p.x, 0.5, p.z);
      disque.visible = anneau.visible = boule.visible = false;
      disque.renderOrder = anneau.renderOrder = boule.renderOrder = 4; // dessinés après la mer (renderOrder 1)
      this.acteurs.add(disque, anneau, boule);
      this.aJeter.push(disque.material, anneau.material, boule.material);
      return { disque, anneau, boule, i };
    });
  }

  // L'avion cargo et la caisse de Bip (chacun seulement s'il n'est pas déjà là : rappelé quand les modèles arrivent en retard)
  preparerCargo() {
    const jouer = (mix, nom, boucle) => {
      const clip = clipAnimation(nom);
      if (!mix || !clip) return null;
      const act = mix.clipAction(clip);
      act.setLoop(boucle ? THREE.LoopRepeat : THREE.LoopOnce, boucle ? Infinity : 1);
      act.clampWhenFinished = !boucle;
      return act;
    };
    const avion = this.avion ? null : modeleGlb('transporteur');
    if (avion) {
      this.avion = avion; avion.visible = false; this.acteurs.add(avion);
      this.mixAvion = new THREE.AnimationMixer(avion);
      this.A.voler = jouer(this.mixAvion, 'transporteur_voler', true);
      this.A.voler?.play();
    }
    const caisse = this.caisse ? null : modeleGlb('cargaison');
    if (caisse) {
      this.caisse = caisse; caisse.visible = false; this.acteurs.add(caisse);
      this.mixCaisse = new THREE.AnimationMixer(caisse);
      this.A.descendre = jouer(this.mixCaisse, 'cargaison_descendre', true);
      this.A.ouvrir = jouer(this.mixCaisse, 'cargaison_ouvrir', false);
      // (comme dans le jeu : on cache les formes de collision ; ici, le rayon doré de la balise reste toujours caché,
      // il se planterait juste derrière la tête de Bip ; le parachute disparaît un peu après l'atterrissage)
      caisse.traverse(o => {
        const n = o.userData.name || o.name;
        if (/^COL_/i.test(n)) o.visible = false;
        if (n === 'cargaison_rayon') { o.visible = false; this.rayonCaisse = o; }
        if (n === 'cargaison_parachute') this.paraCaisse = o;
      });
    }
  }
  // Réseau très lent : si l'avion ou la caisse ne sont toujours pas arrivés au début de leur plan, on les fait en formes
  // simples (sinon on verrait un ciel vide, et Bip parlerait « devant sa caisse » sans caisse). Appelé seulement à partir
  // de ce plan : le vrai modèle ne peut plus arriver ensuite, donc rien ne change sous nos yeux.
  cargoDeSecours() {
    const jeter = x => { this.aJeter.push(x); return x; };
    const mat = (couleur, lueur = 0) => jeter(new THREE.MeshStandardMaterial({ color: couleur, roughness: 0.6, emissive: lueur ? couleur : '#000000', emissiveIntensity: lueur }));
    const boite = (g, sx, sy, sz, m, x, y, z) => { const o = new THREE.Mesh(jeter(new THREE.BoxGeometry(sx, sy, sz)), m); o.position.set(x, y, z); g.add(o); return o; };
    if (!this.avion) {
      // un gros avion cargo gris, le nez vers -Z comme le vrai modèle (il est tourné de la même façon)
      const a = new THREE.Group(), gris = mat('#8a94a8'), fonce = mat('#4b5468'), violet = mat('#7c4dff', 0.3);
      const fuselage = new THREE.Mesh(jeter(new THREE.CapsuleGeometry(1.6, 12, 6, 14)), gris);
      fuselage.rotation.x = Math.PI / 2;
      a.add(fuselage);
      boite(a, 22, 0.35, 3.2, gris, 0, 0.3, -0.5);   // ailes
      boite(a, 7, 0.3, 1.8, fonce, 0, 0.9, 6.6);     // petites ailes de la queue
      boite(a, 0.35, 3.2, 2.2, violet, 0, 2.2, 6.6); // dérive, aux couleurs de la saison
      const geoMoteur = jeter(new THREE.CylinderGeometry(0.6, 0.6, 2.6, 12));
      for (const s of [-1, 1]) { const m = new THREE.Mesh(geoMoteur, fonce); m.rotation.x = Math.PI / 2; m.position.set(s * 5.5, -0.4, -1); a.add(m); }
      a.visible = false;
      this.acteurs.add(a);
      this.avion = a;
    }
    if (!this.caisse) {
      // une caisse violette aux arêtes cyan sous un parachute jaune ; à l'atterrissage, ses 4 côtés tombent et le couvercle saute
      const c = new THREE.Group(), violet = mat('#7c4dff', 0.15), cyan = mat(COULEUR_BIP, 0.8), T = 1.4;
      boite(c, T, 0.1, T, violet, 0, 0.05, 0); // fond
      this.cotesCaisse = [0, 1, 2, 3].map(i => {
        const tour = new THREE.Group(), charniere = new THREE.Group();
        tour.rotation.y = i * Math.PI / 2;
        charniere.position.set(0, 0.05, T / 2); // la charnière est en bas du côté : il tombe vers l'extérieur
        tour.add(charniere); c.add(tour);
        boite(charniere, T, T, 0.08, violet, 0, T / 2, -0.04);
        boite(charniere, T, 0.1, 0.1, cyan, 0, T - 0.05, 0);
        boite(charniere, 0.1, T, 0.1, cyan, T / 2 - 0.05, T / 2, 0);
        return charniere;
      });
      this.couvercle = boite(c, T + 0.08, 0.1, T + 0.08, cyan, 0, T + 0.05, 0);
      const para = new THREE.Group();
      const dome = new THREE.Mesh(jeter(new THREE.SphereGeometry(2.4, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2)), jeter(new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.7, side: THREE.DoubleSide })));
      dome.position.y = T + 3.2; dome.scale.y = 0.6;
      para.add(dome);
      const geoCorde = jeter(new THREE.CylinderGeometry(0.025, 0.025, 1, 4)), corde = jeter(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const bas = V(x * T / 2, T, z * T / 2), haut = V(x * 1.65, T + 3.2, z * 1.65);
        const l = new THREE.Mesh(geoCorde, corde);
        l.position.copy(bas).lerp(haut, 0.5);
        l.scale.y = bas.distanceTo(haut);
        l.quaternion.setFromUnitVectors(V(0, 1, 0), haut.clone().sub(bas).normalize());
        para.add(l);
      }
      c.add(para);
      this.paraCaisse = para;
      c.visible = false;
      this.acteurs.add(c);
      this.caisse = c;
    }
  }

  // l'île (sans la mer) monte ou descend : effet visuel seulement, tout revient à sa place à la fin
  poserIle(y) {
    const { monde, mer } = this.c;
    monde.groupe.position.y = y;
    if (mer) {
      mer.position.y = -y;
      // tant que l'île est sous l'eau, la mer est profonde partout (sa carte des hauteurs suppose l'île à sa place)
      const u = mer.material.uniforms;
      if (u && u.uDemi) { if (this.demiMer === undefined) this.demiMer = u.uDemi.value; u.uDemi.value = y < -2 ? 0.001 : this.demiMer; }
    }
  }

  // ---------- placer les acteurs ----------
  montrer(cle, pos) {
    const a = this.perso(cle);
    if (!a || !pos) return null;
    a.porteur.position.copy(pos);
    a.porteur.visible = true;
    return a;
  }
  // un esprit qui arrive : petit éclair de lumière de sa couleur et animation « apparaître » (une seule fois)
  apparaitre(a, bouffee = true) {
    if (!a || a.apparu) return;
    a.apparu = true;
    jouerEsprit(a.objet, 'apparaitre');
    if (bouffee) this.pouf(a.porteur.position.x, a.porteur.position.y, a.porteur.position.z, 3.2, ESPRITS[a.cle]?.couleur || '#ffffff');
  }
  // Petits éclairs de lumière (apparitions, gerbes d'eau, poussière de la caisse) : gérés ici, car les explosions du jeu
  // (boules de feu) ne bougent que pendant une partie et resteraient figées dans la cinématique
  pouf(x, y, z, taille, couleur = '#ffffff', duree = 0.6) {
    if (!this.poufs) this.poufs = [];
    let p = this.poufs.find(q => !q.actif);
    if (!p) {
      if (this.poufs.length >= 24) return;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texLueur, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      s.renderOrder = 4;
      this.acteurs.add(s);
      this.aJeter.push(s.material);
      p = { s };
      this.poufs.push(p);
    }
    Object.assign(p, { actif: true, t: 0, duree, taille });
    p.s.material.color.set(couleur);
    p.s.position.set(x, y, z);
    p.s.scale.setScalar(taille * 0.3);
    p.s.visible = true;
  }
  majPoufs(dt) {
    for (const p of this.poufs || []) {
      if (!p.actif) continue;
      p.t += dt;
      const k = p.t / p.duree;
      if (k >= 1) { p.actif = false; p.s.visible = false; continue; }
      p.s.scale.setScalar(p.taille * (0.3 + 0.7 * (1 - Math.pow(1 - k, 3))));
      p.s.material.opacity = 1 - k;
    }
  }

  // ---------- chaque image ----------
  maj(dt) {
    dt *= this.vitesse;
    const c = this.c, cam = c.camera, D = this.D;
    // un modèle arrivé en retard ? (vérifié une fois par seconde, avant que les persos soient replacés pour cette image)
    if (!this.toutLa && this.t >= this.prochaineVerif && this.joue) { this.prochaineVerif = this.t + 1; this.rafraichirModeles(); }
    this.mixAvion?.update(dt); this.mixCaisse?.update(dt);
    if (!this.joue) {
      // écran titre : la caméra tourne doucement au-dessus de la mer, au coucher du soleil
      const ang = performance.now() / 1000 * 0.03;
      cam.position.set(Math.cos(ang) * D * 1.5, 22, Math.sin(ang) * D * 1.5);
      cam.lookAt(0, 6, 0);
      this.regler(62, 300, 1500);
      return;
    }
    this.t += dt;
    const t = this.t;
    // dialogues et sons au bon moment
    while (this.prochainDialogue < this.dialogues.length && t >= this.dialogues[this.prochainDialogue][0]) this.dire(this.dialogues[this.prochainDialogue++]);
    if (this.dialogueFin && t > this.dialogueFin) { $('#cineSousTitre').classList.remove('visible'); this.dialogueFin = 0; this.parle = null; }
    while (this.prochainSon < this.sons.length && t >= this.sons[this.prochainSon][0]) { const [, n, v] = this.sons[this.prochainSon++]; try { c.son(n, v); } catch (e) { /* rien */ } }

    for (const a of this.persos) a.porteur.visible = false;
    for (const l of this.lueursMer) l.disque.visible = l.anneau.visible = l.boule.visible = false;
    const vue = this.cadrer(t, dt);
    let { p } = vue;
    const { regard, fov = 50, secousse = 0 } = vue;
    // tremblement de la caméra (calculé avec le temps : une image en pause ne tremble pas)
    if (secousse > 0) p = p.clone().add(V(Math.sin(t * 47.3) * secousse, Math.sin(t * 53.1 + 1) * secousse * 0.6, Math.sin(t * 41.7 + 2) * secousse));
    if (vue.plan !== this.plan) this.plan = vue.plan;
    cam.position.copy(p);
    this.cible.copy(regard);
    cam.lookAt(this.cible);
    // téléphone en portrait : un peu plus large (sans déformer)
    const portrait = innerWidth < innerHeight;
    this.regler(portrait ? Math.min(85, fov * 1.35) : fov, 300, 1500);
    c.placerSoleil(this.cible.x, this.sol(this.cible.x, this.cible.z), this.cible.z);
    this.animerActeurs(dt, cam);
    this.majPoufs(dt);
  }

  // Le découpage, plan par plan : où est la caméra, ce qu'elle regarde, qui est à l'écran
  cadrer(t, dt) {
    const c = this.c, D = this.D, S = this.S, dir = this.dir, cote = this.cote, L = this.L;
    const pres = (pos, recul, monte, decale = 0) => pos.clone().addScaledVector(dir, recul).addScaledVector(cote, decale).add(V(0, monte, 0));

    // ----- 1 à 4 : en mer, l'île dort ; trois lumières brillent sous l'eau, les esprits sortent, l'île surgit -----
    if (t < PLAN.survol) {
      const k = entre(t, 15.6, 23.6); // l'île remonte
      this.poserIle(-85 + 85 * k);
      c.majJourNuit(0.8 - 0.55 * entre(t, 15.6, 24));
      // lumières sous l'eau, puis les trois esprits sortent de la mer (vagues en rond)
      for (const l of this.lueursMer) {
        const fort = entre(t, 3.6, 6.2) * (1 - entre(t, 9, 12)) * (0.7 + 0.3 * Math.sin(t * 5 + l.i * 2));
        l.disque.visible = l.boule.visible = fort > 0.01;
        l.disque.material.opacity = fort;
        l.disque.scale.setScalar(9 + 2 * Math.sin(t * 3 + l.i));
        l.boule.material.opacity = fort * 0.8;
        l.boule.scale.setScalar(3.2 + 0.6 * Math.sin(t * 4 + l.i));
        const ta = t - (6.8 + l.i * 0.35);
        if (ta > 0 && ta < 1.6) { l.anneau.visible = true; l.anneau.scale.setScalar(0.6 + ta * 3.2); l.anneau.material.opacity = 0.9 * (1 - ta / 1.6); }
      }
      TRIO.forEach((cle, i) => {
        const t0 = 6.2 + i * 0.35;
        if (t < t0) return;
        const a = this.montrer(cle, this.posMer[cle]);
        a.porteur.position.y -= 3.2 * (1 - entre(t, t0, t0 + 1.4));
        this.apparaitre(a, false);
      });
      if (t < PLAN.grondin) {
        // 1. la mer, le soir : la caméra s'approche doucement (plan large, le narrateur parle)
        const u = lisse(t / PLAN.grondin);
        return { plan: 'mer', p: pres(S, 62 - 36 * u, 7.5 - 4 * u, 6 - 4 * u), regard: S.clone().addScaledVector(dir, -8).add(V(0, 1.2, 0)), fov: 50 };
      }
      if (t < PLAN.pousse) {
        // 2. gros plan sur Grondin (« Ça gronde là-dessous ! »)
        const u = (t - PLAN.grondin) / (PLAN.pousse - PLAN.grondin), G = this.posMer.orage;
        return { plan: 'grondin', p: pres(G, 3.3 - 0.35 * u, 0.42, 0.55), regard: G.clone().add(V(0, -0.14, 0)), fov: 50, secousse: 0.025 };
      }
      if (t < PLAN.ile) {
        // 3. gros plan sur Pousse ; derrière elle, l'île commence à remonter
        const u = (t - PLAN.pousse) / (PLAN.ile - PLAN.pousse), P = this.posMer.soin;
        return { plan: 'pousse', p: pres(P, 3.1 - 0.3 * u, 0.4, -0.5), regard: P.clone().add(V(0, -0.14, 0)), fov: 50, secousse: t > 15.6 ? 0.03 : 0 };
      }
      // 4. l'île surgit des vagues : la caméra recule et monte derrière les esprits (plan large, le narrateur parle)
      const u = lisse((t - PLAN.ile) / (PLAN.survol - PLAN.ile));
      // de grandes gerbes d'eau là où l'île perce la surface
      if (t > 16 && t < 23.5 && Math.random() < dt * 4) this.pouf((Math.random() - 0.5) * D * 1.6, 1 + Math.random() * 3, (Math.random() - 0.5) * D * 1.6, 18 + Math.random() * 22, '#d8f3ff', 1.1);
      const debut = S.clone().addScaledVector(dir, -25).add(V(0, 1.5, 0)), centre = V(0, -6 + 14 * k, 0);
      return { plan: 'ile', p: pres(S, 4 + 70 * u, 2.4 + 46 * u, 2 + 22 * u), regard: debut.lerp(centre, entre(t, PLAN.ile, 21.5)), fov: 55, secousse: t < 23.6 ? 0.6 * (1 - k * 0.7) : 0 };
    }
    this.poserIle(0);

    // ----- 5 et 6 : survol de l'île jusqu'au sommet, où Zyeuto regarde partout -----
    if (t < PLAN.labo) {
      const Z = this.posZyeuto, H = this.sommet;
      if (!this.vol) {
        this.vol = new THREE.CatmullRomCurve3([
          V(D * 0.92, H.h + 55, H.z - 70), V(H.x + 240, H.h + 45, H.z - 45), V(H.x + 90, H.h + 26, H.z - 14), V(H.x + 22, H.h + 13, H.z - 2),
        ]);
      }
      this.montrer('vision', Z);
      if (t < PLAN.zyeuto) {
        // 5. survol (plan large, sans paroles) : on file vers la montagne, Zyeuto nous attend là-haut
        const u = (t - PLAN.survol) / (PLAN.zyeuto - PLAN.survol);
        c.majJourNuit(0.25 * (1 - u));
        const p = this.vol.getPoint(lisse(u));
        const devant = this.vol.getPoint(Math.min(1, lisse(u) + 0.1)).add(V(0, -35, 0));
        return { plan: 'survol', p, regard: devant.lerp(Z, entre(u, 0.45, 1)), fov: 60 };
      }
      // 6. gros plan sur Zyeuto, au-dessus du sommet (« J'en vois, des coins secrets… »)
      c.majJourNuit(0);
      const u = (t - PLAN.zyeuto) / (PLAN.labo - PLAN.zyeuto);
      const fin = this.vol.getPoint(1), versCam = V(fin.x - Z.x, 0, fin.z - Z.z).normalize(), cote2 = V(-versCam.z, 0, versCam.x);
      const p = Z.clone().addScaledVector(versCam, 3.1 - 0.3 * u).addScaledVector(cote2, 0.4).add(V(0, 0.72, 0));
      return { plan: 'zyeuto', p, regard: Z.clone().add(V(0, -0.16, 0)), fov: 50 };
    }
    c.majJourNuit(0);

    // ----- 7 à 11 : au Labo de Bip -----
    const { cx, cz, h } = L;
    const autres = ['dragon', 'ombre', 'protection'];
    if (t < PLAN.bip) {
      // les esprits apparaissent autour du Labo (le trio devant l'arche)
      [...TRIO, ...autres].forEach((cle, i) => {
        if (t < 36 + i * 0.35) return;
        const a = this.montrer(cle, this.posLabo[cle]);
        if (a && !a.labo) { a.labo = true; a.apparu = false; this.apparaitre(a); }
        if (a && !a.ravi && t > 38.5 + i * 0.25) { a.ravi = true; jouerEsprit(a.objet, 'obtention'); }
      });
    }
    if (t < PLAN.question) {
      // 7. le Labo, vu de loin : la caméra tourne autour (plan large, le narrateur parle)
      // (assez haut pour passer au-dessus des arbres autour du Labo)
      const u = (t - PLAN.labo) / (PLAN.question - PLAN.labo), ang = 0.25 + u * 1.55, R = 60 - 10 * u;
      const x = cx + Math.cos(ang) * R, z = cz + Math.sin(ang) * R;
      return { plan: 'labo', p: V(x, Math.max(h + 22 - 6 * u, this.sol(x, z) + 14), z), regard: V(cx + Math.cos(ang) * 8, h + 2, cz + Math.sin(ang) * 8), fov: 55 };
    }
    if (t < PLAN.cargo) {
      // 8. gros plan sur Pousse devant l'arche (« Mais… qui a construit ça ? »), le Labo derrière elle
      const u = (t - PLAN.question) / (PLAN.cargo - PLAN.question), P = this.posArche.soin;
      return { plan: 'question', p: P.clone().add(V(0.9 - 0.2 * u, 0.4, 3.0 - 0.3 * u)), regard: P.clone().add(V(0, -0.14, 0)), fov: 50 };
    }
    // le cargo passe au-dessus du Labo et largue la caisse de Bip, qui descend jusqu'au sol devant l'arche
    const X = this.caisseXZ.x, Zc = this.caisseXZ.z, solC = this.sol(X, Zc), largue = 46;
    if (!this.avion || !this.caisse) this.cargoDeSecours();
    let yCaisse = solC + 0.1;
    if (this.avion) {
      // il vole vers +X ; le modèle regarde vers -Z, donc on le tourne de -90° (comme dans le jeu : cap + 180°)
      this.avion.visible = t < 50.2;
      this.avion.position.set(X + (t - largue) * 27, h + 52, Zc); this.avion.rotation.y = -Math.PI / 2;
    }
    if (this.caisse) {
      yCaisse = t < largue ? h + 50 : Math.max(solC + 0.1, h + 50 - (t - largue) * 14);
      this.caisse.visible = t > 45.4 && t < PLAN.scene;
      this.caisse.position.set(t < largue && this.avion ? this.avion.position.x : X, yCaisse, Zc);
      if (t > largue && !this.descend) { this.descend = true; this.A.descendre?.play(); }
      if (yCaisse <= solC + 0.11 && !this.posee) { this.posee = true; this.tPosee = t; this.A.descendre?.stop(); this.A.ouvrir?.play(); this.pouf(X, solC + 0.8, Zc, 6, '#fff1c9', 0.8); }
      if (this.paraCaisse) this.paraCaisse.visible = !(this.posee && t > this.tPosee + 1.2); // le parachute part 1,2 s après l'atterrissage
      if (this.cotesCaisse && this.posee) {
        // la caisse de secours s'ouvre : ses côtés tombent, le couvercle saute
        const k = entre(t, this.tPosee + 0.05, this.tPosee + 0.6);
        for (const s of this.cotesCaisse) s.rotation.x = k * Math.PI / 2 * 0.97;
        this.couvercle.position.y = 1.45 + k * 2.5;
        this.couvercle.rotation.z = k * 1.2;
        this.couvercle.visible = k < 0.95;
        // son parachute s'affaisse sur la caisse avant de disparaître
        const kp = entre(t, this.tPosee, this.tPosee + 1.1);
        this.paraCaisse.scale.set(1 + 0.3 * kp, 1 - 0.92 * kp, 1 + 0.3 * kp);
      }
    } else if (t > 49.6 && !this.posee) { this.posee = true; this.pouf(X, solC + 0.8, Zc, 6, '#fff1c9', 0.8); }
    if (t > 49.7 && !this.bipSorti) { this.bipSorti = true; this.pouf(X, solC + 1.2, Zc + 0.6, 4, COULEUR_BIP, 0.7); }
    // Bip sort de sa caisse (vers 49,7 s) en grandissant, puis flotte devant elle ; ensuite il est au pied de la scène du Labo
    const sortie = entre(t, 49.7, 50.4);
    if (t > 49.7 && t < PLAN.dirigeable) {
      const b = this.montrer('bip', t < PLAN.scene ? V(X, solC + 0.5, Zc).lerp(this.posBip, sortie) : this.posBipScene);
      b.sortie = sortie;
    }
    if (t < PLAN.bip) {
      // 9. le cargo et la caisse (plan large) ; le trio regarde depuis l'arche
      const u = (t - PLAN.cargo) / (PLAN.bip - PLAN.cargo);
      const x = X - 30 + 8 * u, z = Zc + 22 - 5 * u;
      return { plan: 'cargo', p: V(x, Math.max(h + 5 + 2 * u, this.sol(x, z) + 3), z), regard: V(X, Math.max(h + 1.5, yCaisse - 2), Zc), fov: 55 };
    }
    if (t < PLAN.scene) {
      // 10. Bip devant sa caisse, les esprits autour (« Bip bip ! C'est moi… »)
      for (const cle of TRIO) this.montrer(cle, this.posAutourBip[cle]);
      const u = (t - PLAN.bip) / (PLAN.scene - PLAN.bip), B = this.posBip;
      return { plan: 'bip', p: B.clone().add(V(1.2 - 0.3 * u, 0.55, 5 - 0.7 * u)), regard: B.clone().add(V(0, -0.2, 0)), fov: 50 };
    }
    if (t < PLAN.dirigeable) {
      // 11. Bip au pied de la scène du Labo, tous les esprits sur la scène derrière lui (« viens apprendre à coder avec moi ! »).
      // La caméra est dans l'allée entre les tables : aucun faisceau de projecteur entre elle et Bip.
      for (const cle of [...TRIO, ...autres]) this.montrer(cle, this.posScene[cle]);
      const u = (t - PLAN.scene) / (PLAN.dirigeable - PLAN.scene), B = this.posBipScene;
      return { plan: 'scene', p: V(cx + 1.0 - 0.3 * u, h + 2.4, cz + 2.8 - 0.6 * u), regard: B.clone().add(V(0, -0.15, 0)), fov: 50 };
    }
    if (t < PLAN.carton) {
      // 12. le dirigeable de la saison traverse l'île (banderole de la collab ; plan large, le narrateur parle)
      const u = (t - PLAN.dirigeable) / (PLAN.carton - PLAN.dirigeable), d = c.dirigeable;
      const x = -D * 0.9 + u * D * 1.5, z = -D * 0.15;
      if (d) { d.visible = true; d.position.set(x, 160, z); d.rotation.y = -Math.PI / 2; if (d.userData.helice) { d.userData.helice.rotation.z += dt * 20; d.userData.helice2.rotation.z += dt * 20; } }
      return { plan: 'dirigeable', p: V(x - 70 + u * 30, 150 + u * 6, z + 85), regard: V(x + 10, 154, z), fov: 58 };
    }
    // 13. carton final, puis la caméra rejoint celle de l'accueil (sans coupure)
    if (c.dirigeable) c.dirigeable.visible = false;
    const u = entre(t, PLAN.carton, PLAN.carton + 5), ang = c.angleMenu();
    const fin = V(Math.cos(ang) * 330, 120, Math.sin(ang) * 330);
    if (t > PLAN.carton + 0.2 && !this.carton) {
      this.carton = true;
      const k = $('#cineCarton');
      k.innerHTML = `<small>NATX ROYALE</small><b>${NOM_SAISON.toUpperCase()}</b><span>${TITRE_SAISON}</span><i>NATX × ${COLLAB_ACTIVE.nom.toUpperCase()}</i>`;
      k.classList.remove('cache');
    }
    if (t > DUREE - 1.4) $('#cineFondu').classList.add('noir');
    if (t >= DUREE) this.terminer();
    return { plan: 'carton', p: V(-D * 0.4, 200, D * 0.3).lerp(fin, u), regard: V(0, 30, 0).lerp(V(0, 5, 0), u), fov: 60 };
  }

  // Les acteurs regardent la caméra ; celui qui parle rebondit, son halo pulse et sa bulle s'affiche ; les autres restent calmes
  animerActeurs(dt, cam) {
    for (const a of this.persos) {
      if (!a.porteur.visible) continue;
      const p = a.porteur.position;
      a.porteur.rotation.y = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
      const parle = this.parle === a.cle;
      a.k += ((parle ? 1 : 0) - a.k) * Math.min(1, dt * 8);
      const t = this.t + a.phase;
      // les syllabes : petits rebonds rapides, avec des respirations
      const s = Math.max(0, Math.sin(t * 13)) * (0.55 + 0.45 * Math.sin(t * 2.3)) * a.k;
      const taille = a.cle === 'bip' && a.sortie !== undefined ? Math.max(0.2, a.sortie) : 1;
      a.corps.scale.set(taille * (1 - 0.06 * s), taille * (1 + 0.13 * s), taille * (1 - 0.06 * s));
      a.corps.position.y = (a.flotte ? Math.sin(t * 2.1) * 0.08 : 0) + 0.08 * s * a.taille;
      a.corps.rotation.z = a.flotte ? Math.sin(t * 1.3) * 0.05 : 0;
      a.halo.material.opacity = 0.14 + a.k * (0.5 + 0.3 * Math.sin(t * 9));
      a.halo.scale.setScalar(a.tailleHalo * (1 + a.k * 0.15 * Math.sin(t * 9)));
      a.bulle.visible = a.k > 0.03;
      a.bulle.material.opacity = Math.min(1, a.k * 1.2);
      a.bulle.position.y = a.yBulle + Math.sin(t * 4) * 0.04 * a.taille;
      if (a.yeux) a.yeux(s, a.k, t);
      if (a.esprit) {
        a.objet.userData.attenteT = 10; // pas de « je regarde autour de moi » : il reste tourné vers nous
        animerEsprit(a.objet, dt);
      }
    }
  }

  regler(fov, brumePres, brumeLoin) {
    const { camera, scene } = this.c;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (scene.fog) { scene.fog.near = brumePres; scene.fog.far = brumeLoin; }
  }
  // Sous-titre : le narrateur en italique ; un perso avec son portrait rond et son nom dans sa couleur
  dire([, qui, texte, duree]) {
    const s = $('#cineSousTitre');
    s.textContent = '';
    this.parle = qui || null;
    s.classList.toggle('narrateur', !qui);
    s.classList.toggle('perso', !!qui);
    if (qui) {
      const info = this.infoPerso(qui);
      s.style.setProperty('--coul', info.couleur);
      const rond = document.createElement('span'); rond.className = 'cine-portrait';
      const img = document.createElement('img'); img.alt = ''; img.src = info.image;
      img.onerror = () => { rond.textContent = info.icone; };
      rond.appendChild(img);
      const bloc = document.createElement('span'); bloc.className = 'cine-replique';
      const nom = document.createElement('b'); nom.textContent = info.nom; nom.style.color = info.couleur;
      bloc.append(nom, document.createTextNode(texte));
      s.append(rond, bloc);
    } else s.appendChild(document.createTextNode(texte));
    s.classList.add('visible');
    this.dialogueFin = this.t + duree;
  }

  // ---------- fin (ou « Passer ») ----------
  terminer() {
    if (this.fini) return;
    this.fini = true;
    removeEventListener('keydown', this.clavier);
    this.c.fin();
  }
  // tout remettre comme avant (appelé par le jeu)
  detruire() {
    const c = this.c;
    this.fini = true;
    // (si on passe pendant que « Regarder » attend les modèles : on arrête d'attendre et le bouton redevient normal)
    clearTimeout(this.attente);
    const bouton = $('#cineRegarder');
    bouton.disabled = false;
    if (bouton.dataset.texte) bouton.textContent = bouton.dataset.texte;
    this.poserIle(0);
    if (c.dirigeable) c.dirigeable.visible = false;
    c.scene.remove(this.acteurs);
    this.mixAvion?.stopAllAction(); this.mixCaisse?.stopAllAction();
    for (const a of this.persos) a.objet.userData?.mixer?.stopAllAction();
    for (const x of this.aJeter) x.dispose?.();
    this.aJeter = []; this.persos = []; this.lueursMer = [];
    c.majJourNuit(0);
    const o = $('#cinematique');
    o.classList.add('cache');
    $('#cineCarton').classList.add('cache');
    $('#cineFondu').classList.remove('noir');
    const s = $('#cineSousTitre');
    s.classList.remove('visible', 'perso');
    s.textContent = '';
  }
}
