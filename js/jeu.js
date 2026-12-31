// NATX ROYALE — boucle de jeu, contrôles, caméra, HUD, menus.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Monde, DEMI, rayonBoite, CASE } from './monde.js';
import { OBJETS, RARETES, modeleObjet, modelesPrets, remplacerModeleArme } from './armes.js';
import { creerPersonnage, tenirObjet, animerPersonnage, creerEtiquette, corpsPret, coiffureParDefaut, cheveuxParDefaut, CHAUVE } from './personnage.js';
import { modelesDecorPrets, decoS2Prete, modeleGlb, INTEGRATION, preparerArme, inspecterModele, clipAnimation, prechargerCosmetiques, chargerCosmetiques, cosmetiquePret, ficheEmote, ficheTrainee, QUALITE_TENUES } from './modeles.js';
import { signalerPartie, VERSION_JEU, demanderCargaison, reclamerCargaison, exporterEsprit, signalerJoueur, URL_API, soldeEclats, gagnerEclats, depenserEclats, perdreEsprit, recupererEsprit, accepterRegles, verifierStaff, chargerEtatJeu } from './retours.js';
import { initAvis, preparerAvis } from './avis.js';
import { initCadeaux, bonusActif, bonusEnCours, texteMultiplicateur, synchroniserProfil, etatBoite, verifierBoite, evenementEnCours, surBoite, etatServeurJeu } from './cadeaux.js';
import { initCompte } from './compte.js';
import { ESPRITS, creerEsprit, animerEsprit, jouerEsprit, boucleEsprit, creerSanctuaire, colorerSanctuaire, PORTEE_CAPTURE, EXPORT, VITESSE_MOBILITE, ENVOL, VISION, BOURGEON, COUT_BATISSEUR, FEU, GLACE, NATURE, VENT, TEMPS, EAU, CHANCE, ETOILE, OMBRE, replique, RARETES_ESPRIT, meilleuresRaretes, don, pouvoirDe, sonEsprit, NIVEAUX, ECLATS, PRIX_ECLATS, PRIX_RECUPERATION, prixAmelioration, niveauDe, forceEsprit, rechargeEsprit, plusFort, pouvoirAuNiveau } from './esprits.js';
const TAILLE_NIVEAU = [1, 1, 1.14, 1.28]; // un esprit amélioré est un peu plus gros
import { Reseau } from './reseau.js';
import { Hote } from './hote.js';
import { etatZone, posDirigeable, cibleConstruction, COUT_CONSTR, posRavito, simulerGrenade, MODES, modeValide, DEFIS_ENTRAINEMENT, posCargaison, debutCargaison, CARGO, modeDisponible, modeChoisi, carteProposee, cleReservee, accesOuvert } from './partage.js';
import { ficheCarte, signatureCarte, CARTES } from './cartes.js'; // Modes : cartes des modes
import { moduleDe, appeler } from './modes.js'; // Modes : crochets « client » des nouveaux modes
import { initSons, son, sonLoin, reglerVolume, reglerMusique, jouerMusique, arreterMusique, reglerVent } from './sons.js';
import { borner, codeAleatoire, arrondi, echapper, angleVers } from './outils.js';
import { creerCiel, creerMer, materiauZone, Particules, SOLEIL, COULEURS_CIEL } from './effets.js';
import { chargerTextures, majSoleilRealisme, PasseAO } from './realisme.js';
import { Apercu } from './apercu.js';
import { htmlRegles, VERSION_REGLES } from './regles.js';
import { SAISON, COLLAB_ACTIVE, dessinerBanderole, GRAINE_ILE, collabAChange, COLLABS } from './saison.js';
import { Histoire, histoireAJouer } from './histoire.js';
import { ACTIONS, chargerTouches, touchesPerso, traduire, toucheDe, choisirTouche, touchesParDefaut, nomTouche, chargerDisposition } from './touches.js';
import { Menus, toast } from './menus.js';
import { activerIcones } from './icones.js';
import { nouvelAnActif } from './nouvel_an.js'; // Nouvel An 2027
import { initNouvelAn, majNouvelAn, nuitAccueilNouvelAn } from './nouvel_an_accueil.js';
import { appliquerDecorNouvelAn, retirerDecorNouvelAn } from './nouvel_an_decor.js';
import { TRAINEE_NOUVEL_AN } from './nouvel_an_catalogue.js';
import { initAccueil, iconeMode, montrerFicheMode, majAccueilMode, majEclatsAccueil } from './accueil.js'; // Accueil A : le lobby
import { initPasse, apresPartie as apresPartiePasse } from './passe.js'; // Passe : Passe Royal et gemmes (le serveur décide de tout)
import { initTournois, salleTournoi, finDeManche, surMatch } from './tournois.js'; // Tournois : tournois automatiques (le serveur décide de tout)
import { chargerProfil, sauverProfil, bonusDuJour, recompense, nettoyerLook, xpPartie, ajouterXP, avancerDefis, texteDefi, enregistrerPartie, RECOMPENSE_DEFI, xpPourNiveau, objet } from './boutique.js';

const $ = s => document.querySelector(s);
const COULEURS = ['#e74c3c', '#ff8c1a', '#f7d038', '#2ecc71', '#1abc9c', '#3498db', '#8e44ad', '#ff5fa2', '#ecf0f1', '#34495e'];

// ---------- Réglages enregistrés ----------
let reglages = {};
try { reglages = JSON.parse(localStorage.getItem('natx-royale') || '{}'); } catch (e) { reglages = {}; }
reglages.pseudo ??= '';
reglages.couleur ??= COULEURS[Math.floor(Math.random() * COULEURS.length)];
reglages.sensi ??= 1.2; reglages.volume ??= 0.6;
// Téléphone / tablette : écran tactile sans souris
reglages.tactile ??= 'auto'; reglages.ramassageAuto ??= 'tactile'; reglages.sensiTactile ??= 1; reglages.tailleBoutons ??= 'normal'; reglages.opaciteBoutons ??= 0.85; reglages.vibrations ??= true;
const tactileAuto = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches);
let tactile = reglages.tactile === 'oui' || (reglages.tactile === 'auto' && tactileAuto);
// mode choisi la dernière fois ; la première fois : Solo sur téléphone (plus léger), Battle Royale sur ordinateur
reglages.mode = modeValide(reglages.mode || (tactile ? 'solo' : 'br'));
document.body.classList.toggle('tactile', tactile);
if (tactile) { reglages.qualite ??= 'basse'; reglages.distance ??= 'courte'; }
reglages.qualite ??= reglages.ombres === false ? 'basse' : 'haute';
reglages.numero ??= Math.floor(Math.random() * 6);
reglages.touches = chargerTouches(reglages.touches); // touches personnalisées (Paramètres → ⌨️ Touches)
// couleur de peau choisie (page Jouer) ; la première fois, celle que le menu montrait déjà
const TEINTES_PEAU = ['#ffe0c7', '#f6cfa6', '#f1c6a0', '#e2a873', '#c98b5a', '#b07445', '#8d5a36', '#7d4b2b', '#5c3620', '#3f2416'];
if (!/^#[0-9a-f]{6}$/i.test(reglages.peau || '')) reglages.peau = ['#f6cfa6', '#e2a873', '#b07445', '#7d4b2b', '#f1c6a0', '#c98b5a'][reglages.numero % 6];
// cheveux choisis (page Jouer) : coiffure 0 à 4 ou 5 = chauve, et leur couleur ; la première fois, ceux que le menu montrait déjà
const COIFFURES = ['En pics', 'Mèche', 'Queue de cheval', 'Bouclés', 'Crête', 'Chauve']; // dans l'ordre des pièces cheveux_0 … cheveux_4 de personnage.glb
const TEINTES_CHEVEUX = ['#1c1c22', '#2d1a0e', '#3b2414', '#6b4423', '#b5491f', '#e0b54f', '#f3e3a8', '#d9d3c7', '#ff5fa2', '#b552ff', '#3d8dff', '#14e0a2'];
if (!Number.isInteger(reglages.coiffure) || reglages.coiffure < 0 || reglages.coiffure > CHAUVE) reglages.coiffure = coiffureParDefaut(reglages.numero);
if (!/^#[0-9a-f]{6}$/i.test(reglages.cheveux || '')) reglages.cheveux = cheveuxParDefaut(reglages.numero);
// mon style tel que les autres le voient : les objets équipés + ma couleur de peau + mes cheveux
const monLook = () => ({ ...profil.equipe, peau: reglages.peau, coiffure: reglages.coiffure, cheveux: reglages.cheveux });
reglages.musique ??= 0.5; reglages.fov ??= 72; reglages.inverserY ??= false; reglages.sensiVisee ??= 0.7;
reglages.sensiManette ??= 1; // 🎮 vitesse du stick droit (1 = normal)
if (!reglages.boutonsManette || typeof reglages.boutonsManette !== 'object') reglages.boutonsManette = {}; // 🎮 boutons changés (action → numéro)
reglages.couleurViseur ??= '#ffffff'; reglages.distance ??= 'normale'; reglages.chiffresDegats ??= true; reglages.fps ??= false; reglages.visuSons ??= true;
const DISTANCES = { courte: 0.65, normale: 1, loin: 1.45 };
const brumeLoin = () => 640 * (DISTANCES[reglages.distance] || 1);
const sauverReglages = () => {
  try {
    // règles acceptées dans un autre onglet : on ne les efface pas en réécrivant nos réglages
    const avant = JSON.parse(localStorage.getItem('natx-royale') || '{}');
    if ((avant.reglesAcceptees | 0) > (reglages.reglesAcceptees | 0)) reglages.reglesAcceptees = avant.reglesAcceptees;
    localStorage.setItem('natx-royale', JSON.stringify(reglages));
  } catch (e) { /* rien */ }
};
const profil = chargerProfil();
const QUALITES = {
  haute: { ratio: 1.5, ombres: true, carteOmbre: 2048, bloom: true, herbe: 1 },
  moyenne: { ratio: 1.25, ombres: true, carteOmbre: 1024, bloom: false, herbe: 0.5 },
  basse: { ratio: 1, ombres: false, carteOmbre: 512, bloom: false, herbe: 0 },
};
const Q = () => QUALITES[reglages.qualite] || QUALITES.haute;
// tenues en 512 px avec relief pour ton personnage et les menus ; en qualité basse, tout le monde a les images légères
QUALITE_TENUES.hd = QUALITE_TENUES.base = reglages.qualite !== 'basse';

// ---------- Rendu 3D ----------
const canvas = $('#jeu');
const LUM_SOLEIL = 3.0, LUM_CIEL = 1.2; // force du soleil et de la lumière du ciel en plein jour (saison 1 : 2,6 et 1,5)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, Q().ratio));
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = Q().ombres;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// rendu réaliste (saison 2) : courbe « filmique » comme au cinéma (hautes lumières douces, couleurs plus riches)
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(COULEURS_CIEL.horizon.clone(), 180, 640);
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 2200);
camera.rotation.order = 'YXZ';
const ciel = creerCiel({ nuages: true, leger: reglages.qualite === 'basse' }); // (vrais nuages partout ; version plus légère à calculer en basse)
scene.add(ciel);
// Lumière et reflets du ciel (carte d'environnement) : refaite quand le soleil se couche (moyenne/haute)
const sceneCiel = new THREE.Scene(); sceneCiel.add(new THREE.Mesh(ciel.geometry, ciel.material));
const pmrem = new THREE.PMREMGenerator(renderer);
let cibleEnv = null, soirEnv = -1;
function majEnvironnement(k) {
  const ancienne = cibleEnv;
  cibleEnv = pmrem.fromScene(sceneCiel, 0.03);
  scene.environment = cibleEnv.texture;
  soirEnv = k;
  if (ancienne) ancienne.dispose();
}
majEnvironnement(0);
scene.environmentIntensity = 0.65;
// (rendu réaliste : soleil plus fort et lumière du ciel plus faible qu'en saison 1 : vraies ombres, volumes qui se voient)
const hemi = new THREE.HemisphereLight('#dff1ff', '#6b8a4a', LUM_CIEL);
scene.add(hemi);
const soleil = new THREE.DirectionalLight('#fff0d4', LUM_SOLEIL);
soleil.castShadow = true;
soleil.shadow.mapSize.set(Q().carteOmbre, Q().carteOmbre);
Object.assign(soleil.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 360 });
soleil.shadow.bias = -0.0004; soleil.shadow.normalBias = 0.06;
scene.add(soleil, soleil.target);
// textures du sol (Poly Haven, realisme.js) : chargées tout de suite, l'île les prend dès qu'elles arrivent
chargerTextures(renderer, reglages.qualite);
// Lueur (bloom) sur ce qui brille + occlusion ambiante (coins plus sombres), en qualité haute
const rtComposer = new THREE.WebGLRenderTarget(innerWidth * Math.min(devicePixelRatio, Q().ratio), innerHeight * Math.min(devicePixelRatio, Q().ratio), { type: THREE.HalfFloatType, samples: 4 });
rtComposer.depthTexture = new THREE.DepthTexture(rtComposer.width, rtComposer.height); // (profondeur gardée pour l'occlusion ambiante)
const composer = new EffectComposer(renderer, rtComposer);
composer.addPass(new RenderPass(scene, camera));
const passeAO = new PasseAO(camera);
passeAO.enabled = reglages.qualite === 'haute';
composer.addPass(passeAO);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.26, 0.45, 0.95);
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.setSize(innerWidth, innerHeight);
function appliquerQualite() {
  const q = Q();
  QUALITE_TENUES.hd = QUALITE_TENUES.base = reglages.qualite !== 'basse';
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.ratio));
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(Math.min(devicePixelRatio, q.ratio));
  composer.setSize(innerWidth, innerHeight);
  // rendu réaliste : nuages peints dans le ciel (toutes les qualités, plus légers en basse), occlusion ambiante (haute),
  // textures fines (moyenne/haute). (Les anciens nuages en cubes de monde.js ne sont plus affichés du tout.)
  const legers = reglages.qualite === 'basse';
  if (!!ciel.material.defines.NUAGES_LEGERS !== legers) {
    if (legers) ciel.material.defines.NUAGES_LEGERS = 1; else delete ciel.material.defines.NUAGES_LEGERS;
    ciel.material.needsUpdate = true;
  }
  passeAO.enabled = reglages.qualite === 'haute';
  chargerTextures(renderer, reglages.qualite);
  if (soleil.shadow.mapSize.x !== q.carteOmbre) {
    soleil.shadow.mapSize.set(q.carteOmbre, q.carteOmbre);
    if (soleil.shadow.map) { soleil.shadow.map.dispose(); soleil.shadow.map = null; }
  }
  if (renderer.shadowMap.enabled !== q.ombres) {
    renderer.shadowMap.enabled = q.ombres;
    scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  }
}
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});
const particules = new Particules(scene);

// Éclair de lumière des tirs et des explosions
const lumiereTir = new THREE.PointLight('#ffc46b', 0, 14, 1.6);
scene.add(lumiereTir);
let lumiereT = 0;
function eclairer(x, y, z, force, portee) {
  lumiereTir.position.set(x, y, z); lumiereTir.intensity = force; lumiereTir.distance = portee; lumiereT = force > 30 ? 0.25 : 0.06;
}

// ---------- Le soleil se couche pendant la partie ----------
const dirSoleil = SOLEIL.clone();
const CIEL_SOIR = { haut: new THREE.Color('#4a5bb0'), horizon: new THREE.Color('#ffb27a'), bas: new THREE.Color('#e7a27a') };
const couleurSoleil = new THREE.Color('#fff0d4'), couleurSoir = new THREE.Color('#ffa060');
const cielHorizon = COULEURS_CIEL.horizon.clone();
const hemiJour = new THREE.Color('#dff1ff'), hemiSoir = new THREE.Color('#ffd2a8'), solJour = new THREE.Color('#6b8a4a'), solSoir = new THREE.Color('#4a4a52');
let soirActuel = -1;
function majJourNuit(k) {
  if (Math.abs(k - soirActuel) < 0.002) return;
  soirActuel = k;
  dirSoleil.set(0.45, 0.62 - k * 0.5, 0.32 + k * 0.45).normalize();
  const u = ciel.material.uniforms;
  u.uHaut.value.copy(COULEURS_CIEL.haut).lerp(CIEL_SOIR.haut, k);
  cielHorizon.copy(COULEURS_CIEL.horizon).lerp(CIEL_SOIR.horizon, k);
  u.uHorizon.value.copy(cielHorizon);
  u.uBas.value.copy(COULEURS_CIEL.bas).lerp(CIEL_SOIR.bas, k);
  u.uSoleil.value.copy(dirSoleil);
  soleil.color.copy(couleurSoleil).lerp(couleurSoir, k);
  soleil.intensity = LUM_SOLEIL - k * 1.05;
  hemi.intensity = LUM_CIEL - k * 0.36;
  hemi.color.copy(hemiJour).lerp(hemiSoir, k); hemi.groundColor.copy(solJour).lerp(solSoir, k);
  // rendu réaliste : couleur du soleil dans le ciel, sur la mer et à travers les feuilles ; lumière du ciel refaite au soir
  u.uCouleurSoleil.value.setRGB(1.0, 0.9, 0.72).lerp(soleilCielSoir, k);
  majSoleilRealisme(dirSoleil, soleil.color, soleil.intensity);
  if (etat.mer) {
    const um = etat.mer.material.uniforms;
    um.uSoleil.value.copy(dirSoleil); um.uCiel.value.copy(cielHorizon);
    // Le soir : le haut du ciel reflété est rapproché de l'horizon, et l'eau elle-même devient plus sombre et plus chaude
    // (comme une vraie mer au coucher du soleil) ; sinon les vagues font de larges bandes violettes et orange, délavées.
    // Le jour (k = 0), rien ne change. (Couleurs de jour de cette mer gardées dans userData : une nouvelle mer les reprend.)
    if (um.uHaut) { um.uHaut.value.copy(u.uHaut.value).lerp(cielHorizon, k * 0.7); um.uCouleurSoleil.value.copy(soleil.color); }
    if (um.uPeu && um.uFond && um.uLarge) {
      const ej = etat.mer.userData.eauJour || (etat.mer.userData.eauJour = [um.uPeu.value.clone(), um.uFond.value.clone(), um.uLarge.value.clone()]);
      [um.uPeu, um.uFond, um.uLarge].forEach((x, i) => x.value.copy(ej[i]).lerp(eauSoir, k * 0.3).multiplyScalar(1 - k * 0.4));
    }
  }
  if (scene.fog && etat.ecran !== 'jeu') scene.fog.color.copy(cielHorizon); // (en jeu, la zone reteinte la brume)
  if (etat.monde && etat.monde.matLumieres) etat.monde.matLumieres.color.setScalar(1.7 + k * 2.4);
  if (reglages.qualite !== 'basse' && Math.abs(k - soirEnv) > 0.06) majEnvironnement(k);
}
const soleilCielSoir = new THREE.Color(1.0, 0.55, 0.3);
const eauSoir = new THREE.Color('#4a3434'); // (teinte de l'eau au coucher du soleil, voir majJourNuit)

// ---------- Mouettes au-dessus de la plage ----------
const mouettes = (() => {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: '#f4f6f8', side: THREE.DoubleSide });
  const matBout = new THREE.MeshLambertMaterial({ color: '#3b3f47', side: THREE.DoubleSide });
  const aile = new THREE.BufferGeometry();
  aile.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.22, 0, 0, 0.22, 0.75, 0.04, 0.05], 3)); aile.computeVertexNormals();
  const bout = new THREE.BufferGeometry();
  bout.setAttribute('position', new THREE.Float32BufferAttribute([0.7, 0.04, -0.02, 0.7, 0.04, 0.12, 1.05, 0.06, 0.1], 3)); bout.computeVertexNormals();
  const corps = new THREE.CapsuleGeometry(0.1, 0.42, 3, 6).rotateX(Math.PI / 2);
  const liste = [];
  for (let i = 0; i < 9; i++) {
    const o = new THREE.Group();
    const ag = new THREE.Group(), ad = new THREE.Group();
    ag.add(new THREE.Mesh(aile, mat), new THREE.Mesh(bout, matBout)); ag.scale.x = -1;
    ad.add(new THREE.Mesh(aile, mat), new THREE.Mesh(bout, matBout));
    o.add(new THREE.Mesh(corps, mat), ag, ad);
    o.scale.setScalar(1.7);
    liste.push({ o, ag, ad, a: Math.random() * 6.28, r: 10 + Math.random() * 22, h: 20 + Math.random() * 16, v: (0.22 + Math.random() * 0.2) * (i % 2 ? 1 : -1), p: Math.random() * 6 });
    g.add(o);
  }
  g.visible = false;
  scene.add(g);
  return { g, liste, angle: 0 };
})();
function majMouettes(dt, t) {
  if (!etat.monde || etat.monde.carteFinie) { mouettes.g.visible = false; return; } // Modes : pas de mouettes hors de l'île
  mouettes.g.visible = true;
  // le vol tourne au-dessus de la côte la plus proche de la caméra
  const voulu = Math.atan2(camera.position.z, camera.position.x);
  mouettes.angle += Math.atan2(Math.sin(voulu - mouettes.angle), Math.cos(voulu - mouettes.angle)) * Math.min(1, dt * 0.2);
  const cx = Math.cos(mouettes.angle) * DEMI * 0.98, cz = Math.sin(mouettes.angle) * DEMI * 0.98;
  for (const m of mouettes.liste) {
    m.a += m.v * dt;
    const x = cx + Math.cos(m.a) * m.r, z = cz + Math.sin(m.a) * m.r;
    m.o.position.set(x, m.h + Math.sin(t * 0.7 + m.p) * 2, z);
    m.o.rotation.y = Math.atan2(Math.sin(m.a) * m.v, -Math.cos(m.a) * m.v) + Math.PI;
    m.o.rotation.z = -Math.sign(m.v) * 0.25;
    const b = Math.sin(t * 7 + m.p) * 0.55;
    m.ad.rotation.z = b; m.ag.rotation.z = -b;
  }
}

// ---------- Effets : éclats, traînées de balles, flashs ----------
const geoEclat = new THREE.BoxGeometry(0.16, 0.16, 0.16);
const matsEclats = new Map();
const matEclat = c => { if (!matsEclats.has(c)) matsEclats.set(c, new THREE.MeshBasicMaterial({ color: c })); return matsEclats.get(c); };
const eclatsListe = [];
function eclats(x, y, z, couleur, n = 6, force = 4) {
  for (let i = 0; i < n; i++) {
    let p = eclatsListe.find(p => !p.actif);
    if (!p) { if (eclatsListe.length > 220) return; p = { mesh: new THREE.Mesh(geoEclat, matEclat(couleur)) }; scene.add(p.mesh); eclatsListe.push(p); }
    p.mesh.material = matEclat(couleur);
    p.actif = true; p.vie = 0.4 + Math.random() * 0.4; p.mesh.visible = true;
    p.mesh.position.set(x, y, z); p.mesh.scale.setScalar(0.5 + Math.random() * 0.9);
    p.vx = (Math.random() - 0.5) * force; p.vy = Math.random() * force; p.vz = (Math.random() - 0.5) * force;
  }
}
const tracesListe = [];
function trace(a, b, couleur = '#fff3a0') {
  let t = tracesListe.find(t => !t.actif);
  if (!t) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
    t = { ligne: new THREE.Line(g, new THREE.LineBasicMaterial({ color: couleur, transparent: true })) };
    t.ligne.frustumCulled = false; scene.add(t.ligne); tracesListe.push(t);
  }
  const p = t.ligne.geometry.attributes.position;
  p.setXYZ(0, a[0], a[1], a[2]); p.setXYZ(1, b[0], b[1], b[2]); p.needsUpdate = true;
  t.ligne.material.color.set(couleur);
  t.actif = true; t.vie = 0.09; t.ligne.visible = true;
}
const texFlash = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,220,1)'); gr.addColorStop(0.4, 'rgba(255,200,60,.8)'); gr.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
})();
const flashsListe = [];
function flash(x, y, z, taille = 0.9) {
  let f = flashsListe.find(f => !f.actif);
  if (!f) { f = { s: new THREE.Sprite(new THREE.SpriteMaterial({ map: texFlash, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })) }; scene.add(f.s); flashsListe.push(f); }
  f.actif = true; f.vie = 0.05; f.s.visible = true; f.s.position.set(x, y, z); f.s.scale.setScalar(taille);
}
// Douilles éjectées à droite de l'arme
const geoDouille = new THREE.CylinderGeometry(0.025, 0.025, 0.09, 6);
const matDouille = new THREE.MeshStandardMaterial({ color: '#d4a017', metalness: 0.8, roughness: 0.3 });
const douilles = [];
function douille(x, y, z, ry) {
  let d = douilles.find(d => !d.actif);
  if (!d) { if (douilles.length > 30) return; d = { mesh: new THREE.Mesh(geoDouille, matDouille) }; scene.add(d.mesh); douilles.push(d); }
  d.actif = true; d.vie = 0.9; d.mesh.visible = true; d.mesh.position.set(x, y, z);
  const rx = Math.cos(ry), rz = -Math.sin(ry);
  d.vx = rx * (2 + Math.random()) + (Math.random() - 0.5); d.vy = 2.5 + Math.random() * 1.5; d.vz = rz * (2 + Math.random()) + (Math.random() - 0.5);
}
// Trous de balles sur les murs des maisons
const geoImpact = new THREE.CircleGeometry(0.08, 8);
const matImpact = new THREE.MeshBasicMaterial({ color: '#1d1b19', transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const impacts = []; let impactN = 0;
function impact(x, y, z) {
  let m = impacts[impactN % 60];
  if (!m) { m = new THREE.Mesh(geoImpact, matImpact); scene.add(m); impacts.push(m); }
  impactN++;
  const c = camera.position, d = Math.hypot(c.x - x, c.y - y, c.z - z) || 1;
  m.position.set(x + (c.x - x) / d * 0.03, y + (c.y - y) / d * 0.03, z + (c.z - z) / d * 0.03);
  m.lookAt(c);
  m.visible = true;
}
function majEffets(dt) {
  for (const d of douilles) if (d.actif) {
    d.vie -= dt; if (d.vie <= 0) { d.actif = false; d.mesh.visible = false; continue; }
    d.vy -= 18 * dt; d.mesh.position.x += d.vx * dt; d.mesh.position.y += d.vy * dt; d.mesh.position.z += d.vz * dt;
    d.mesh.rotation.x += dt * 20; d.mesh.rotation.z += dt * 13;
  }
  if (lumiereT > 0) { lumiereT -= dt; if (lumiereT <= 0) lumiereTir.intensity = 0; else lumiereTir.intensity *= 0.82; }
  for (const p of eclatsListe) if (p.actif) {
    p.vie -= dt; if (p.vie <= 0) { p.actif = false; p.mesh.visible = false; continue; }
    p.vy -= 18 * dt; p.mesh.position.x += p.vx * dt; p.mesh.position.y += p.vy * dt; p.mesh.position.z += p.vz * dt;
  }
  for (const t of tracesListe) if (t.actif) { t.vie -= dt; if (t.vie <= 0) { t.actif = false; t.ligne.visible = false; } }
  for (const f of flashsListe) if (f.actif) { f.vie -= dt; if (f.vie <= 0) { f.actif = false; f.s.visible = false; } }
}

// ---------- État ----------
const reseau = new Reseau();
let hote = null;
let departTournoi = null, quitteTournoi = null; // Tournois : départ automatique de la manche, retour aux tournois // Tournois : départ automatique d'une manche (les deux joueurs attendus sont dans le salon)
const etat = {
  ecran: 'menu', monde: null, imageCarte: null, temps: 0, dirigeable: null, zone: null,
  moi: null, infos: new Map(), autres: new Map(), butins: new Map(), vivants: 0,
  envoiT: 0, spectate: null, enAttente: new Map(), grandeCarte: false, etapeZone: -1, retrecit: false,
  fini: false, mondeNeuf: false, angleMenu: 0, interaction: null, salon: null,
  options: {}, ravitos: new Map(), projectiles: [], kills: new Map(), classement: [], premierSang: false, repere: null,
  secousse: 0, stats: {}, ping: 0, pingT: 0, barres: new Map(), tableau: false, mesCoffres: new Set(), passagesVus: new Set(), regles: MODES.br, tuto: null, exclu: false,
  sanctuaires: new Map(), orbes: new Map(),
};
const monEquipe = () => (etat.infos.get(reseau.monId) || {}).equipe || 0;
const coequipier = id => { const e = monEquipe(), i = etat.infos.get(id); return !!(e && i && i.equipe === e && id !== reseau.monId); };
const sujetVue = () => { const moi = etat.moi; return moi.ph === 'mort' && etat.spectate ? etat.autres.get(etat.spectate) || moi : moi; };
const touches = new Set();
let tirAppuye = false, viseeAppuye = false;
// Manette (Xbox, PlayStation…) : actif = on s'en est servi dans cette partie ; pause = Start ; x/y/force = stick gauche ;
// prec = boutons appuyés à l'image d'avant (pour voir ce qui vient d'être appuyé ou relâché)
const pad = { actif: false, pause: false, sprint: false, x: 0, y: 0, force: 0, prec: [], index: null };

// ---------- Monde ----------
function creerDirigeableMesh() {
  const bl = modeleGlb('dirigeable');
  if (bl) {
    // dirigeable fait dans Blender (30 m) + banderole de la collab de la saison tirée derrière lui (js/saison.js)
    const g = new THREE.Group(); g.add(bl);
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
    const gb = cv.getContext('2d');
    const dessin = () => dessinerBanderole(gb);
    dessin();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    document.fonts?.load?.('900 64px Orbitron').then(() => { dessin(); tex.needsUpdate = true; }).catch(() => {});
    const banniere = new THREE.Mesh(new THREE.PlaneGeometry(16, 4), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }));
    banniere.position.set(0, -2.5, 30); banniere.rotation.y = Math.PI / 2;
    const corde = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 15, 4), new THREE.MeshBasicMaterial({ color: '#333' }));
    corde.rotation.x = Math.PI / 2; corde.position.set(0, -2.5, 15);
    const lumiere = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3d3d').multiplyScalar(2), toneMapped: false }));
    lumiere.position.set(0, -6.95, 0);
    g.add(banniere, corde, lumiere);
    g.userData.helice = new THREE.Object3D(); g.userData.helice2 = new THREE.Object3D(); g.userData.lumiere = lumiere;
    return g;
  }
  const g = new THREE.Group();
  const lam = c => new THREE.MeshLambertMaterial({ color: c });
  const ballon = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), lam('#ff7b39')); ballon.scale.set(9, 7, 24);
  const bande = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), lam('#ffffff')); bande.scale.set(9.15, 7.15, 5);
  const bande2 = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), lam('#3d8dff')); bande2.scale.set(9.2, 7.2, 1.6);
  const nacelle = new THREE.Mesh(new THREE.BoxGeometry(5, 2.6, 11), lam('#4a3426')); nacelle.position.y = -8.2;
  const vitres = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.9, 9), lam('#9fe3ff')); vitres.position.y = -7.9;
  const aileV = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8, 6), lam('#ffd23f')); aileV.position.set(0, 2, 21);
  const aileH = new THREE.Mesh(new THREE.BoxGeometry(12, 0.5, 6), lam('#ffd23f')); aileH.position.set(0, 0, 21);
  const helice = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 0.4), lam('#333')); helice.position.set(0, -8.2, 6);
  const helice2 = helice.clone(); helice2.position.set(0, -8.2, -6.2); helice2.rotation.z = 1;
  const fanions = new THREE.Group();
  ['#e74c3c', '#f1c40f', '#2ecc71', '#3d8dff', '#b552ff', '#ff8c1a'].forEach((c, i) => {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 3), lam(c)); f.rotation.x = Math.PI; f.position.set(0, -4.5 - Math.sin(i / 5 * Math.PI) * 1.2, -12 + i * 4.8); fanions.add(f);
  });
  const lumiere = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3d3d').multiplyScalar(2), toneMapped: false })); lumiere.position.set(0, -9.8, 0);
  // Banderole de la collab de la saison sur les côtés du ballon (js/saison.js)
  const cvB = document.createElement('canvas'); cvB.width = 512; cvB.height = 128;
  const dessinBanderole = () => dessinerBanderole(cvB.getContext('2d'));
  dessinBanderole();
  const texB = new THREE.CanvasTexture(cvB); texB.colorSpace = THREE.SRGBColorSpace;
  document.fonts?.load?.('900 64px Orbitron').then(() => { dessinBanderole(); texB.needsUpdate = true; }).catch(() => {});
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(22, 5.5), new THREE.MeshBasicMaterial({ map: texB, toneMapped: false, color: new THREE.Color(1.2, 1.2, 1.2) }));
    p.position.set(s * 9.35, 0.5, -1); p.rotation.y = s * Math.PI / 2;
    g.add(p);
  }
  g.add(ballon, bande, bande2, nacelle, vitres, aileV, aileH, helice, helice2, fanions, lumiere);
  g.userData.helice = helice; g.userData.helice2 = helice2; g.userData.lumiere = lumiere;
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function liberer(o) {
  if (!o) return;
  scene.remove(o);
  o.traverse(c => {
    if (c.geometry) c.geometry.dispose();
    if (c.material) for (const m of [].concat(c.material)) { if (m.map && m.map !== texFlash) m.map.dispose(); m.dispose(); }
  });
}

function viderJoueursEtButin() {
  for (const a of etat.autres.values()) { scene.remove(a.modele); if (a.lod) scene.remove(a.lod); }
  etat.autres.clear();
  for (const b of etat.butins.values()) scene.remove(b.mesh);
  etat.butins.clear();
  if (etat.moi && etat.moi.modele) scene.remove(etat.moi.modele);
  etat.moi = null;
  if (fantome) { scene.remove(fantome); fantome = null; cleFantome = null; }
  for (const r of etat.ravitos.values()) scene.remove(r.mesh);
  etat.ravitos.clear();
  retirerCargo();
  for (const p of etat.projectiles) scene.remove(p.g);
  etat.projectiles.length = 0;
  for (const b of etat.barres.values()) b.el.remove();
  etat.barres.clear();
  for (const sa of etat.sanctuaires.values()) scene.remove(sa.mesh);
  etat.sanctuaires.clear();
  for (const o of etat.orbes.values()) scene.remove(o.mesh);
  etat.orbes.clear();
  viderPouvoirs();
  for (const m of impacts) m.visible = false;
}

// Ce qui sert à fabriquer l'île : les maisons 3D (elles changent les tirages : l'île doit être la même que chez l'hôte),
// la qualité, et la déco de la saison 2 (seulement le dessin : si elle arrive en retard, l'île est refaite avec elle)
const cleMonde = () => INTEGRATION.maisons.length + '|' + reglages.qualite + '|' + (INTEGRATION.decoS2 ? 's2' : '-');
function preparerMonde(graine, carte = 'ile') {
  // Modes : carte = 'ile' (l'île de la saison) ou la carte d'un mode (js/cartes.js) ; pas prête = l'île
  const fiche = ficheCarte(carte);
  // île encore neuve (pas encore jouée) et la même : on la garde (l'hôte la prépare, puis la reçoit dans 'debut')
  const cle = cleMonde();
  if (etat.monde && etat.monde.graine === graine && (etat.monde.carte || 'ile') === fiche.id && etat.mondeNeuf && etat.monde.cleConstr === cle) return etat.monde;
  viderJoueursEtButin();
  // (la carte des hauteurs de la mer est une texture à part : on la libère aussi, sinon une de plus à chaque île)
  if (etat.mer && etat.mer.material.uniforms.uHauteurs.value) etat.mer.material.uniforms.uHauteurs.value.dispose();
  if (etat.monde) liberer(etat.monde.groupe);
  liberer(etat.meshZone); liberer(etat.meshDirigeable);
  Monde.decorsLegers = reglages.qualite === 'basse'; // trappes, salles, tours… : modèles 3D ou boîtes du code (mêmes collisions)
  const m = new fiche.Classe(graine); // (l'île : new Monde(graine), comme avant)
  m.carte = fiche.id; // Modes
  m.cleConstr = cle; // ce qui a servi à la fabriquer (les maisons 3D changent les tirages : l'île doit être la même que chez l'hôte)
  // en qualité basse (téléphones), les arbres gardent leurs formes légères faites en code : 4 fois moins de triangles
  m.creerDecor({ ombres: Q().ombres, herbe: Q().herbe, vegetationFine: reglages.qualite !== 'basse', qualite: reglages.qualite });
  etat.mer = m.mer === false ? null : creerMer(m); // Modes : une carte sans mer (Lune, Arène…)
  soirActuel = -1; // (la nouvelle mer reprend tout de suite la lumière du moment)
  if (etat.mer) m.groupe.add(etat.mer);
  scene.add(m.groupe);
  etat.monde = m;
  retirerDecorNouvelAn(); // Nouvel An 2027 : l'ancien décor était posé sur l'île d'avant (hors partie, nouvel_an_accueil.js remet le sien tout seul)
  etat.imageCarte = m.dessinerCarte(1024); // (saison 2 : 1 m par pixel sur l'île 2× plus grande)
  etat.meshZone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 500, 96, 1, true), materiauZone());
  etat.meshZone.renderOrder = 3;
  etat.meshZone.visible = false; scene.add(etat.meshZone);
  etat.meshDirigeable = creerDirigeableMesh(); etat.meshDirigeable.visible = false; scene.add(etat.meshDirigeable);
  etat.mondeNeuf = true;
  return m;
}

// ---------- Cosmétiques livrés (chargés à la demande) ----------
// Un pote (ou un bot) peut porter un objet dont le fichier n'est pas encore chargé chez toi :
// on charge le fichier, puis on refait son personnage (position, bulle, repères gardés).
const clesLook = look => Object.entries(look || {}).map(([c, id]) => c + ':' + id);
// hd = ton personnage : sa tenue est chargée en 512 px avec relief (les autres : images légères)
const clesManquantes = (look, hd = false) => clesLook(look).filter(k => !cosmetiquePret(k, hd));
function rhabiller(a, info, hd = false) {
  if (!clesManquantes(a.look, hd).length || a.mannequin) return;
  chargerCosmetiques(clesManquantes(a.look, hd), hd).then(() => {
    if (clesManquantes(a.look, hd).length) return; // fichier introuvable : on garde le personnage tel quel
    const estMoi = etat.moi === a;
    if (!estMoi && etat.autres.get(a.id) !== a) return; // parti entre-temps
    const ancien = a.modele;
    const neuf = creerPersonnage(a.couleur, estMoi ? null : info.nom, info.n || 0, a.look, { hd });
    neuf.visible = ancien.visible; neuf.position.copy(ancien.position); neuf.rotation.copy(ancien.rotation);
    for (const k of ['marqueur', 'bulle', 'repereVision']) if (a[k]) neuf.add(a[k]);
    scene.remove(ancien); scene.add(neuf); a.modele = neuf;
  }).catch(() => {});
}

// ---------- Joueurs ----------
function nouveauMoi(info) {
  const modele = creerPersonnage(info.couleur, null, info.n || 0, info.look || monLook(), { hd: true });
  scene.add(modele);
  return {
    id: info.id, nom: info.nom, couleur: info.couleur, modele,
    x: 0, y: 110, z: 0, vx: 0, vy: 0, vz: 0, auSol: false, dansEau: false,
    ry: 0, rx: -0.2, ph: 'dirigeable', pv: 100, bouclier: 0, mats: 0, munitions: 40,
    inv: [{ objet: 'pioche', rarete: 0 }, null, null, null, null, null], slot: 0,
    tirT: 0, rechargeT: 0, conso: null, visee: false, construction: null, kills: 0, degats: 0, coup: 0,
    sautT: 0, construitT: 0, place: 0, emote: null, look: nettoyerLook(info.look || monLook()), recompense: false,
    equipe: info.equipe || 0, accroupi: false, sansChute: false,
  };
}
function nouveauMoiHabille(info) {
  const m = nouveauMoi(info);
  rhabiller(m, info, true);
  return m;
}

function creerAutre(info) {
  const look = nettoyerLook(info.look);
  const modele = creerPersonnage(info.couleur, info.nom, info.n || 0, look);
  modele.visible = false;
  scene.add(modele);
  const a = { id: info.id, modele, vivant: true, cible: null, x: 0, y: 0, z: 0, ry: 0, rx: 0, vitesse: 0, f: 0, look, couleur: info.couleur, ph: '', lod: undefined, mannequin: null };
  if (info.mannequin || (etat.options.entrainement && info.bot)) {
    const corps = modeleGlb('mannequin_entrainement');
    if (corps) {
      for (const ch of modele.children) if (ch !== modele.userData.etiquette) ch.visible = false;
      modele.add(corps);
      const mixer = new THREE.AnimationMixer(corps);
      const clip = clipAnimation('mannequin_touche');
      a.mannequin = { corps, mixer, action: clip ? mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1) : null };
    }
  }
  // coéquipier : losange vert visible à travers les murs
  if (coequipier(info.id)) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texLosange, depthTest: false, transparent: true, fog: false }));
    s.position.y = 3.15; s.scale.set(0.55, 0.55, 1); s.renderOrder = 12;
    modele.add(s); a.marqueur = s;
  }
  etat.autres.set(info.id, a);
  rhabiller(a, info);
}
const texLosange = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#4fff7a'; g.strokeStyle = '#0b3d1a'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(32, 6); g.lineTo(56, 30); g.lineTo(32, 58); g.lineTo(8, 30); g.closePath(); g.fill(); g.stroke();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
})();

function nomDe(id) { const i = etat.infos.get(id); return i ? i.nom : '???'; }

// Personnage lointain (modèle léger de la session modélisation) : 2 appels de dessin au lieu d'environ 40
const DIST_LOD = (INTEGRATION.lod[0] && INTEGRATION.lod[0].distance) || 65;
function lodDe(a) {
  if (a.lod !== undefined) return a.lod;
  const g = modeleGlb('personnage_loin', { ombres: false });
  if (!g) { a.lod = null; return null; }
  g.traverse(o => {
    if (!o.isMesh) return;
    const recolorer = mm => { if (mm.name !== 'tenue') return mm; const c = mm.clone(); c.color.set(a.couleur); c.vertexColors = true; return c; };
    o.material = Array.isArray(o.material) ? o.material.map(recolorer) : recolorer(o.material);
  });
  if (a.marqueur) g.add(a.marqueur.clone());
  g.visible = false;
  scene.add(g);
  a.lod = g;
  return g;
}

// ---------- Butin au sol ----------
const matsRayon = new Map();
const geoRayon = new THREE.CylinderGeometry(0.22, 0.32, 3.2, 12, 1, true).translate(0, 1.6, 0);
const geoHalo = new THREE.PlaneGeometry(1.8, 1.8);
const texRayon = (() => {
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 64;
  const g = cv.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,.9)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(cv);
})();
const texHalo = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(0.45, 'rgba(255,255,255,.35)'); gr.addColorStop(0.6, 'rgba(255,255,255,.6)'); gr.addColorStop(0.7, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
})();
function ajouterButin(b) {
  if (etat.butins.has(b.id)) return;
  const g = new THREE.Group();
  const m = modeleObjet(b.objet, b.rarete);
  m.scale.setScalar(1.5); m.position.y = 0.55;
  g.add(m);
  const coul = RARETES[b.rarete || 0].couleur;
  if (!matsRayon.has(coul)) {
    matsRayon.set(coul, {
      rayon: new THREE.MeshBasicMaterial({ map: texRayon, color: new THREE.Color(coul).multiplyScalar(1.6), transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }),
      sol: new THREE.MeshBasicMaterial({ map: texHalo, color: new THREE.Color(coul).multiplyScalar(1.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    });
  }
  const mats = matsRayon.get(coul);
  const grand = (b.rarete || 0) >= 3 ? 1.6 : 1;
  const rayon = new THREE.Mesh(geoRayon, mats.rayon); rayon.scale.set(grand, (b.rarete || 0) >= 2 ? 1.6 : 1, grand);
  const halo = new THREE.Mesh(geoHalo, mats.sol); halo.rotation.x = -Math.PI / 2; halo.position.y = 0.06;
  g.add(rayon, halo);
  g.position.set(b.x, b.y, b.z);
  scene.add(g);
  etat.butins.set(b.id, { ...b, mesh: g, modele: m, phase: Math.random() * 6 });
}
function retirerButin(id) {
  const b = etat.butins.get(id);
  if (!b) return null;
  scene.remove(b.mesh);
  etat.butins.delete(id);
  return b;
}

// ---------- Esprits élémentaires : sanctuaires, esprits qui suivent les joueurs, pouvoirs ----------
// L'esprit laissé par un joueur éliminé : pas d'autel, juste un rond de lumière au sol sous l'esprit
function creerEspritTombe() {
  const g = new THREE.Group();
  const runes = new THREE.MeshBasicMaterial({ color: '#888888', toneMapped: false });
  const cercle = new THREE.MeshBasicMaterial({ color: '#888888', transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  const rond = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 28), cercle);
  rond.rotation.x = -Math.PI / 2; rond.position.y = 0.07;
  g.add(rond);
  g.userData = { runes, cercle, rond, hauteur: 0.9, mixer: null };
  return g;
}
function retirerSanctuaire(sa) {
  scene.remove(sa.mesh);
  etat.sanctuaires.delete(sa.id);
}
function ajouterSanctuaire(s) {
  const g = s.tombe ? creerEspritTombe() : creerSanctuaire();
  g.position.set(s.x, s.y, s.z);
  scene.add(g);
  const sa = { id: s.id, x: s.x, y: s.y, z: s.z, type: s.type, dispo: false, mesh: g, esprit: null, tombe: !!s.tombe, niv: Math.max(1, Math.min(NIVEAUX.max, s.niv | 0 || 1)) };
  etat.sanctuaires.set(s.id, sa);
  majSanctuaire(sa, s.type, s.dispo !== false);
}
function majSanctuaire(sa, type, dispo) {
  sa.type = type; sa.dispo = dispo;
  colorerSanctuaire(sa.mesh, type, dispo);
  if (sa.esprit) { sa.mesh.remove(sa.esprit); sa.esprit = null; }
  if (dispo) { sa.esprit = creerEsprit(type, 1.5); sa.esprit.position.y = sa.mesh.userData.hauteur; sa.mesh.add(sa.esprit); jouerEsprit(sa.esprit, 'apparaitre'); }
}
function donnerEsprit(id, type, rarete = null, niv = 1) {
  retirerEsprit(id);
  niv = Math.max(1, Math.min(NIVEAUX.max, niv | 0 || 1));
  const mesh = creerEsprit(type, 0.9 * TAILLE_NIVEAU[niv], rarete);
  scene.add(mesh);
  // esprits v003 : arrivée en spirale + éclat de lumière (2,5 s) ; sinon l'ancienne animation
  if (!jouerEsprit(mesh, 'obtention') && !jouerEsprit(mesh, 'content')) jouerEsprit(mesh, 'apparaitre');
  etat.orbes.set(id, { type, mesh, a: Math.random() * 6, place: false, niv });
  eteindreCoeur(id);
}
function retirerEsprit(id) {
  const o = etat.orbes.get(id);
  if (o) { scene.remove(o.mesh); etat.orbes.delete(id); }
}
function etincellesEsprit(x, y, z, type, n = 20, force = 4) {
  const d = ESPRITS[type];
  if (!d) return;
  for (let i = 0; i < n; i++) particules.ajouter({ x, y, z, vx: (Math.random() - 0.5) * force, vy: Math.random() * force * 0.8, vz: (Math.random() - 0.5) * force, couleur: i % 2 ? d.couleur : d.clair, forme: 2, taille: 0.3, tailleFin: 0.05, vie: 0.9, additif: true, gravite: 2 });
}
function majEsprits(dt) {
  for (const sa of etat.sanctuaires.values()) {
    const u = sa.mesh.userData;
    u.rond.rotation.z += dt * 0.6;
    const proche = distCam(sa.x, sa.y, sa.z) < 120;
    if (u.mixer && proche) u.mixer.update(dt);
    if (!sa.esprit) continue;
    if (proche) animerEsprit(sa.esprit, dt);
    sa.esprit.rotation.y += dt * 0.7;
    if (Math.random() < dt * 3 && distCam(sa.x, sa.y, sa.z) < 60) etincellesEsprit(sa.x, sa.y + u.hauteur, sa.z, sa.type, 1, 1.2);
  }
  const moi = etat.moi;
  for (const [id, o] of etat.orbes) {
    const p = moi && id === moi.id ? moi : etat.autres.get(id);
    const cache = !p || (p === moi ? moi.ph === 'mort' || moi.ph === 'dirigeable' || moi.visee : !p.vivant || !p.modele.visible);
    o.mesh.visible = !cache;
    if (cache) continue;
    o.a += dt * 1.6;
    const ry = p.ry || 0;
    // au-dessus de l'épaule gauche, un peu en arrière (repère du joueur : -0,55 ; 1,85 ; 0,15), suivi en douceur
    const lx = -0.62, lz = 0.2, c = Math.cos(ry), s = Math.sin(ry);
    const vx = p.x + lx * c + lz * s, vy = p.y + 2.15 + Math.sin(o.a) * 0.05, vz = p.z - lx * s + lz * c;
    const k = o.place ? Math.min(1, dt * 8) : 1;
    o.mesh.position.x += (vx - o.mesh.position.x) * k; o.mesh.position.y += (vy - o.mesh.position.y) * k; o.mesh.position.z += (vz - o.mesh.position.z) * k;
    o.place = true;
    o.mesh.rotation.y = angleVers(o.mesh.rotation.y, ry, Math.min(1, dt * 8));
    // il se penche et s'agite quand son joueur court, flotte tranquillement sinon
    const vit = p === moi ? Math.hypot(moi.vx || 0, moi.vz || 0) : (p.vitesse || 0);
    boucleEsprit(o.mesh, vit > 3.5 ? 'deplacer' : 'flotter');
    animerEsprit(o.mesh, dt);
    if (Math.random() < dt * 4 && distCam(p.x, p.y, p.z) < 40) {
      const q = o.mesh.position;
      particules.ajouter({ x: q.x, y: q.y, z: q.z, vy: 0.4, couleur: ESPRITS[o.type].couleur, forme: 2, taille: 0.18, tailleFin: 0.02, vie: 0.6, additif: true });
    }
    if (o.niv > 1 && Math.random() < dt * 3 * (o.niv - 1) && distCam(p.x, p.y, p.z) < 40) { // amélioré : des étincelles dorées
      const q = o.mesh.position, a = Math.random() * 6.28;
      particules.ajouter({ x: q.x + Math.cos(a) * 0.35, y: q.y + 0.1, z: q.z + Math.sin(a) * 0.35, vy: 0.7, couleur: Math.random() < 0.5 ? '#ffd23f' : '#fff3b0', forme: 2, taille: 0.16, tailleFin: 0.02, vie: 0.7, additif: true });
    }
  }
  majPouvoirs(dt);
  majVision();
  majHudEsprit();
}
// Zyeuto (vision) : repères roses au-dessus des ennemis, visibles à travers les murs, pendant le pouvoir
const texVision = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#ff6ef0'; g.strokeStyle = '#3a0636'; g.lineWidth = 5;
  g.beginPath(); g.ellipse(32, 32, 26, 16, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#3a0636'; g.beginPath(); g.arc(32, 32, 8, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
function majVision() {
  const moi = etat.moi;
  const pv = moi && moi.esprit ? pouvoirDe(moi.esprit.type) : null; // Houhou (hibou) a aussi un pouvoir de vision
  const actif = moi && moi.esprit && (moi.esprit.type === 'vision' || (pv && pv.t === 'vision')) && etat.temps < (etat.visionJusqua || 0) && moi.ph !== 'mort';
  const rayonVision = etat.visionRayon || VISION.pouvoir;
  for (const a of etat.autres.values()) {
    const voir = actif && a.vivant && a.cible && a.modele.visible && !coequipier(a.id) && etat.orbes.get(a.id)?.type !== 'ombre' && Math.hypot(a.x - moi.x, a.z - moi.z) < rayonVision;
    if (voir && !a.repereVision) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texVision, depthTest: false, transparent: true, fog: false }));
      s.position.y = 3.4; s.scale.set(0.9, 0.9, 1); s.renderOrder = 13;
      a.modele.add(s); a.repereVision = s;
    }
    if (a.repereVision) a.repereVision.visible = !!voir;
  }
}
let signatureEsprit = '';
function majHudEsprit() {
  const moi = etat.moi, el = $('#espritHud');
  const e = moi && moi.ph !== 'mort' ? moi.esprit : null;
  const sig = e ? e.type + niveauDe(e) : '';
  if (sig !== signatureEsprit) {
    signatureEsprit = sig;
    el.classList.toggle('cache', !e);
    if (e) {
      const d = ESPRITS[e.type];
      el.style.setProperty('--couleur-esprit', d.couleur);
      el.querySelector('.esprit-ico').textContent = d.icone;
      // sur téléphone, juste le nom et les étoiles : le cadre est petit pour ne pas cacher le perso
      el.querySelector('b').textContent = d.nom + ' ' + NIVEAUX.etoiles[niveauDe(e)] + (tactile ? '' : ' (' + d.role + ') · ' + d.pouvoir);
      el.querySelector('small').textContent = d.passif;
      $('#tPouvoir').firstChild.textContent = d.icone;
    }
    if (tactile) $('#tPouvoir').classList.toggle('cache', !e);
  }
  if (!e) return;
  const d = ESPRITS[e.type];
  const k = borner(1 - (e.pret - etat.temps) / rechargeEsprit(e), 0, 1);
  el.querySelector('.esprit-recharge i').style.width = Math.round(k * 100) + '%';
  el.classList.toggle('pret', k >= 1);
  if (tactile) { const b = $('#tPouvoir'); b.style.setProperty('--recharge', k); b.classList.toggle('pret', k >= 1); }
}
// Briquet (bâtisseur) : construire coûte moins cher
const coutConstr = () => (etat.moi && etat.moi.esprit ? (etat.moi.esprit.type === 'batisseur' ? Math.max(2, Math.round(plusFort(COUT_CONSTR, COUT_BATISSEUR, forceEsprit(etat.moi.esprit)))) : don(etat.moi.esprit, 'construit', COUT_CONSTR)) : COUT_CONSTR);
function utiliserPouvoir() {
  const moi = etat.moi;
  if (!moi || !moi.esprit || moi.ph === 'mort' || moi.ph === 'dirigeable') return;
  const d = ESPRITS[moi.esprit.type];
  const reste = moi.esprit.pret - etat.temps;
  if (reste > 0) { annonceObjet(`${d.icone} ${d.pouvoir} : encore ${Math.ceil(reste)} s`); return; }
  if (moi.esprit.type === 'mobilite') {
    if (moi.ph !== 'sol') return;
    // Envol : le bond est fait tout de suite ici (c'est mon déplacement), l'hôte compte la recharge
    const fx = -Math.sin(moi.ry), fz = -Math.cos(moi.ry);
    moi.vy = ENVOL.haut; moi.vx = fx * ENVOL.avant; moi.vz = fz * ENVOL.avant;
    moi.auSol = false; moi.sansChute = true; moi.accroupi = false; moi.emote = null;
  }
  const type = moi.esprit.type, plus = {};
  if (type === 'temps') {
    // Retour : où j'étais il y a 4 secondes (sinon le plus vieux point connu)
    if (moi.ph !== 'sol') return;
    const h = moi.historique || [];
    let p = null;
    for (const q of h) { if (etat.temps - q.t >= TEMPS.retour) p = q; }
    if (!p && h.length && etat.temps - h[0].t >= 1.5) p = h[0];
    if (!p) { annonceObjet('⏰ Attends encore un peu : Tic-Tac n\'a rien à rembobiner'); return; }
    moi.x = p.x; moi.y = p.y; moi.z = p.z; moi.vx = moi.vy = moi.vz = 0; moi.sansChute = true; moi.accroupi = false; moi.emote = null;
    moi.historique = [];
    plus.a = [arrondi(p.x), arrondi(p.y), arrondi(p.z)];
  } else if (type === 'eau') {
    // Bulle : je rebondis très haut pendant 6 s
    if (moi.ph !== 'sol') return;
    moi.bulleJusqua = etat.temps + EAU.duree;
    if (moi.auSol) { moi.vy = EAU.saut; moi.auSol = false; moi.accroupi = false; }
  } else if (type === 'etoile') {
    // Étoile filante : je fonce tout droit
    if (moi.ph !== 'sol') return;
    moi.dash = { fin: etat.temps + ETOILE.duree, fx: -Math.sin(moi.ry), fz: -Math.cos(moi.ry) };
    moi.sansChute = true; moi.accroupi = false; moi.emote = null;
  }
  // Les 50 esprits « à réglages » : mes propres déplacements se font tout de suite ici, l'hôte fait le reste
  const A = pouvoirDe(type);
  if (A && ['bond', 'dash', 'teleport', 'echange'].includes(A.t)) {
    if (moi.ph !== 'sol') return;
    const fx = -Math.sin(moi.ry), fz = -Math.cos(moi.ry);
    if (A.t === 'bond') { moi.vy = A.haut; moi.vx = fx * A.avant; moi.vz = fz * A.avant; moi.auSol = false; }
    else if (A.t === 'dash') moi.dash = { fin: etat.temps + A.duree, fx, fz, v: A.distance / A.duree };
    else if (A.t === 'teleport') {
      const p = pointVise(A.portee);
      moi.x = p.x; moi.y = p.y + 0.05; moi.z = p.z; moi.vx = moi.vy = moi.vz = 0; moi.historique = []; moi.export = null;
      plus.a = [arrondi(p.x), arrondi(p.y), arrondi(p.z)];
    }
    if (A.t !== 'echange') { moi.sansChute = true; moi.accroupi = false; moi.emote = null; }
  }
  // Fort express, Igloo : les murs se posent autour de MA case. Au bord de la case, je me recentre un peu (sinon un mur me pousserait
  // dehors), et je dis à l'hôte où je suis : il peut avoir quelques centimètres de retard sur moi.
  if (type === 'batisseur' || (A && A.t === 'murs' && A.forme === 'bunker')) {
    const dedans = v => { const c = Math.floor(v / CASE) * CASE; return Math.min(Math.max(v, c + 0.7), c + CASE - 0.7); };
    moi.x = dedans(moi.x); moi.z = dedans(moi.z);
    plus.p = [arrondi(moi.x), arrondi(moi.y), arrondi(moi.z)];
  }
  moi.esprit.pret = etat.temps + rechargeEsprit(moi.esprit);
  reseau.versHote({ t: 'pouvoir', ry: arrondi(moi.ry), rx: arrondi(moi.rx), ...plus });
  vibrer(30);
}
// Ce que tout le monde voit quand quelqu'un utilise son pouvoir
function effetPouvoir(m) {
  const d = ESPRITS[m.type];
  if (!d) return;
  const moi = etat.moi;
  if (moi && m.par === moi.id && moi.esprit) {
    moi.esprit.pret = +m.pret || moi.esprit.pret;
    if (m.type === 'vision') { etat.visionJusqua = etat.temps + VISION.duree; etat.visionRayon = VISION.pouvoir; annonceObjet(`👁️ ${d.pouvoir} : les ennemis proches sont marqués en rose`); }
  }
  const o = etat.orbes.get(m.par);
  if (o) jouerEsprit(o.mesh, 'activer');
  if (moi && m.par === moi.id) { son(sonEsprit(m.type), 0.8); ajouterFil(`${d.icone} <b style="color:${d.couleur}">${d.nom}</b> : « ${echapper(replique(m.type, 'pouvoir'))} »`); }
  const x = +m.x, y = +m.y, z = +m.z, dc = distCam(x, y, z);
  if (dc > 160) return;
  if (effetPouvoirAjoute(m, d, x, y, z, dc)) return;
  if (m.type === 'soin') {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * BOURGEON.rayon * 0.5;
      particules.ajouter({ x: x + Math.cos(a) * r, y: y + 0.2, z: z + Math.sin(a) * r, vy: 2 + Math.random() * 2, couleur: i % 2 ? d.couleur : d.clair, forme: 2, taille: 0.35, tailleFin: 0.05, vie: 1.1, additif: true });
    }
    sonLoin('soin', dc * 2);
  } else if (m.type === 'mobilite') {
    for (let i = 0; i < 36; i++) {
      const a = i / 36 * Math.PI * 2;
      particules.ajouter({ x: x + Math.cos(a) * 0.6, y: y + 0.2, z: z + Math.sin(a) * 0.6, vx: Math.cos(a) * 6, vy: 1 + Math.random(), vz: Math.sin(a) * 6, couleur: i % 2 ? d.clair : d.couleur, forme: 2, taille: 0.35, tailleFin: 0.05, vie: 0.5, additif: true });
    }
    sonLoin('rebond', dc * 2);
  } else if (m.type === 'protection') {
    for (let i = 0; i < 36; i++) {
      const a = Math.random() * Math.PI * 2, h = Math.random() * 2.1;
      particules.ajouter({ x: x + Math.cos(a) * 1.1, y: y + h, z: z + Math.sin(a) * 1.1, vx: Math.cos(a) * 0.4, vy: 0.2, vz: Math.sin(a) * 0.4, couleur: i % 3 ? d.couleur : '#ffffff', forme: 3, taille: 0.4, tailleFin: 0.15, vie: 0.8, additif: true });
    }
    sonLoin('bouclierCasse', dc * 3);
  } else if (m.type === 'vision') {
    for (let i = 0; i < 48; i++) {
      const a = i / 48 * Math.PI * 2;
      particules.ajouter({ x: x + Math.cos(a), y: y + 1.6, z: z + Math.sin(a), vx: Math.cos(a) * 14, vy: 0, vz: Math.sin(a) * 14, couleur: i % 2 ? d.couleur : d.clair, forme: 2, taille: 0.4, tailleFin: 0.05, vie: 0.6, additif: true, frein: 1.5 });
    }
  } else if (m.type === 'batisseur') {
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 2;
      particules.ajouter({ x: x + Math.cos(a) * r, y: y + 1 + Math.random() * 2, z: z + Math.sin(a) * r, vx: -Math.cos(a) * 5, vy: 0.5, vz: -Math.sin(a) * 5, couleur: ['#a0703c', '#9a9ea6', '#c9ced8'][i % 3], forme: 3, taille: 0.35, tailleFin: 0.1, vie: 0.6, gravite: 1 });
    }
  }
}

// ---------- Les 10 esprits ajoutés : ce que l'on voit (boule de feu, éclair, ronces, clone, bulle…) ----------
const effetsPouvoirs = { boules: [], clones: [], bulles: [], eclairs: [], nuages: [], pieges: new Map(), geles: new Map(), sauves: new Set(), buffs: new Map() };
function viderPouvoirs() {
  for (const l of [effetsPouvoirs.boules, effetsPouvoirs.clones, effetsPouvoirs.eclairs, effetsPouvoirs.nuages]) { for (const e of l) scene.remove(e.mesh); l.length = 0; }
  for (const b of effetsPouvoirs.bulles) b.mesh.removeFromParent();
  effetsPouvoirs.bulles.length = 0;
  for (const p of effetsPouvoirs.pieges.values()) scene.remove(p);
  effetsPouvoirs.pieges.clear(); effetsPouvoirs.geles.clear(); effetsPouvoirs.sauves.clear(); effetsPouvoirs.buffs.clear();
  etat.visionJusqua = 0; etat.visionRayon = 0; // l'œil perçant ne passe pas d'une partie à la suivante
}
const matBouleFeu = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff7a3d').multiplyScalar(2.4), toneMapped: false });
const geoBouleFeu = new THREE.SphereGeometry(0.38, 14, 10);
const matBulle = new THREE.MeshBasicMaterial({ color: '#9fdcff', transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide });
const geoBulle = new THREE.SphereGeometry(1.25, 20, 14);
const matEclair = new THREE.LineBasicMaterial({ color: new THREE.Color('#fff7a8').multiplyScalar(2.5), toneMapped: false });
const matRonce = new THREE.MeshLambertMaterial({ color: '#3d6b2f' }), matEpine = new THREE.MeshLambertMaterial({ color: '#8a5a2b' });
const geoRonce = new THREE.TorusGeometry(1.05, 0.09, 6, 18), geoEpine = new THREE.ConeGeometry(0.09, 0.42, 5);
const modeleDe = id => (etat.moi && id === etat.moi.id ? etat.moi.modele : etat.autres.get(id)?.modele || null);
const positionDe = id => (etat.moi && id === etat.moi.id ? etat.moi : etat.autres.get(id) || null);
function creerPiege(p) {
  if (!p || effetsPouvoirs.pieges.has(p.id)) return;
  const g = new THREE.Group();
  const dp = ESPRITS[p.type], Ap = dp ? pouvoirDe(p.type) : null;
  // les modèles livrés (pieges_esprits_v001.glb) : la mine de Clac et l'oursin de Récifa, avec leurs animations
  const livre = Ap ? modeleGlb(Ap.explose ? 'piege_mine' : 'piege_oursin', { ombres: false }) : null;
  if (livre) {
    g.add(livre);
    const nom = Ap.explose ? 'piege_mine' : 'piege_oursin', mixer = new THREE.AnimationMixer(livre);
    const repos = clipAnimation(nom + '_repos'), apparait = clipAnimation(nom + '_apparaitre');
    const boucle = repos ? mixer.clipAction(repos) : null;
    if (apparait) {
      const a = mixer.clipAction(apparait); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play();
      mixer.addEventListener('finished', () => { if (boucle) { a.stop(); boucle.play(); } });
    } else if (boucle) boucle.play();
    g.userData.mixer = mixer;
  } else if (Ap && Ap.explose) { // la mine de Clac : un disque de métal et une petite lampe rouge
    const base = new THREE.Mesh(geoMine, matPiege(dp.couleur)); base.position.y = 0.08; g.add(base);
    const lampe = new THREE.Mesh(geoLampe, matLumineux('#ff3d3d')); lampe.position.y = 0.22; g.add(lampe);
  } else if (Ap) { // l'oursin de Récifa : une boule hérissée de piquants
    const corps = new THREE.Mesh(geoOursin, matPiege(dp.couleur)); corps.position.y = 0.3; g.add(corps);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2, haut = i % 3 === 0, e = new THREE.Mesh(geoPique, matPiege(dp.clair));
      e.position.set(Math.cos(a) * (haut ? 0.2 : 0.45), haut ? 0.68 : 0.36, Math.sin(a) * (haut ? 0.2 : 0.45));
      e.rotation.set(Math.sin(a) * (haut ? 0.4 : 1.3), 0, -Math.cos(a) * (haut ? 0.4 : 1.3));
      g.add(e);
    }
  } else {
  for (const [r, y] of [[1, 0.1], [0.62, 0.16]]) { const t = new THREE.Mesh(geoRonce, matRonce); t.rotation.x = Math.PI / 2; t.scale.setScalar(r); t.position.y = y; g.add(t); }
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, e = new THREE.Mesh(geoEpine, matEpine); e.position.set(Math.cos(a) * (i % 2 ? 1.02 : 0.6), 0.3, Math.sin(a) * (i % 2 ? 1.02 : 0.6)); e.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); g.add(e); }
  }
  g.position.set(+p.x, +p.y, +p.z);
  scene.add(g);
  effetsPouvoirs.pieges.set(p.id, g);
}
function retirerPiege(m) {
  const g = effetsPouvoirs.pieges.get(m.id);
  if (!g) return;
  scene.remove(g); effetsPouvoirs.pieges.delete(m.id);
  const dp = pouvoirDe(m.type) ? ESPRITS[m.type] : null;
  if (m.declenche && distCam(+m.x, +m.y, +m.z) < 120) {
    for (let i = 0; i < 26; i++) particules.ajouter({ x: +m.x + (Math.random() - 0.5) * 2, y: +m.y + 0.2, z: +m.z + (Math.random() - 0.5) * 2, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 3, couleur: dp ? (i % 2 ? dp.couleur : dp.clair) : i % 2 ? '#3d6b2f' : '#8a5a2b', forme: 3, taille: 0.3, tailleFin: 0.08, vie: 0.8, gravite: 6 });
    sonLoin('bois', distCam(+m.x, +m.y, +m.z) * 2);
  }
}
// Lumi (étoile) ou Séraph (ange) vient de sauver quelqu'un d'un coup mortel
// Le petit cœur de Lumi (nœud etoile_coeur) et l'auréole de Séraph (nœud ange_aureole) s'éteignent une fois la chance utilisée.
// La chance compte pour le joueur, pas pour l'esprit (une par partie) : un joueur déjà sauvé qui prend l'autre esprit le reçoit éteint.
const SIGNE_CHANCE = { etoile: 'etoile_coeur', ange: 'ange_aureole' };
function eteindreCoeur(id) {
  const o = etat.orbes.get(id);
  const signe = o && SIGNE_CHANCE[o.type] && effetsPouvoirs.sauves.has(id) ? o.mesh.getObjectByName(SIGNE_CHANCE[o.type]) : null;
  if (signe) signe.visible = false;
}
function effetSauve(m) {
  const x = +m.x, y = +m.y + 1, z = +m.z, moi = etat.moi;
  effetsPouvoirs.sauves.add(m.id); eteindreCoeur(m.id);
  if (distCam(x, y, z) < 140) for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; particules.ajouter({ x, y, z, vx: Math.cos(a) * 5, vy: 1.5 + (i % 5), vz: Math.sin(a) * 5, couleur: i % 2 ? '#fff27a' : '#ffffff', forme: 2, taille: 0.4, tailleFin: 0.05, vie: 0.9, additif: true }); }
  const os = etat.orbes.get(m.id), ds = ESPRITS[os && os.type] || ESPRITS.etoile; // Lumi (étoile) ou Séraph (ange)
  if (moi && m.id === moi.id) { son('niveau'); banniere(`${ds.icone} ${ds.nom.toUpperCase()} T'A SAUVÉ !`, `Il te reste ${m.pv | 0} PV. Ça ne marche qu'une fois par partie.`); }
  else if (etat.infos.has(m.id)) ajouterFil(`${ds.icone} ${ds.nom} a sauvé <b>${echapper(nomDe(m.id))}</b>`);
}
// ---------- Les 50 esprits « à réglages » (22 nov. 2026) : ce que l'on voit, par sorte de pouvoir ----------
const matsLumineux = new Map(), matsTrait = new Map(), matsNuage = new Map(), matsPiege = new Map();
const matLumineux = couleur => { if (!matsLumineux.has(couleur)) matsLumineux.set(couleur, new THREE.MeshBasicMaterial({ color: new THREE.Color(couleur).multiplyScalar(2.2), toneMapped: false })); return matsLumineux.get(couleur); };
const matTrait = couleur => { if (!matsTrait.has(couleur)) matsTrait.set(couleur, new THREE.LineBasicMaterial({ color: new THREE.Color(couleur).multiplyScalar(2.4), toneMapped: false })); return matsTrait.get(couleur); };
const matNuage = couleur => { if (!matsNuage.has(couleur)) matsNuage.set(couleur, new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide })); return matsNuage.get(couleur); };
const matPiege = couleur => { if (!matsPiege.has(couleur)) matsPiege.set(couleur, new THREE.MeshLambertMaterial({ color: couleur })); return matsPiege.get(couleur); };
const geoNuage = new THREE.CircleGeometry(1, 40), geoMine = new THREE.CylinderGeometry(0.55, 0.65, 0.16, 14), geoLampe = new THREE.SphereGeometry(0.13, 10, 8);
const geoOursin = new THREE.SphereGeometry(0.34, 10, 8), geoPique = new THREE.ConeGeometry(0.07, 0.5, 5);
// coup de pouce en cours (élan, furie, invisibilité) d'un joueur
const buffActif = id => { const b = effetsPouvoirs.buffs.get(id); return b && etat.temps < b.fin ? b : null; };
const estInvisible = id => { const b = buffActif(id); return !!(b && b.invisible); };
// Le point que je vise (pour me téléporter) : droit devant mon regard, jusqu'au premier mur ou au sol, puis posé par terre
function pointVise(portee) {
  const moi = etat.moi, M = etat.monde;
  const ox = moi.x, oy = moi.y + 1.5, oz = moi.z;
  const dx = -Math.sin(moi.ry) * Math.cos(moi.rx), dy = Math.sin(moi.rx), dz = -Math.cos(moi.ry) * Math.cos(moi.rx);
  const h = M.lancerRayon(ox, oy, oz, dx, dy, dz, portee);
  const dist = h ? Math.max(0, h.t - 0.7) : portee;
  const x = ox + dx * dist, y = oy + dy * dist, z = oz + dz * dist;
  const s = M.lancerRayon(x, y + 0.5, z, 0, -1, 0, 400);
  return { x, y: Math.max(s ? s.y : M.hauteurTerrain(x, z), 0), z };
}
// L'explosion d'un pouvoir, aux couleurs de son esprit (boule de neige, vague, météore…)
function explosionEsprit(x, y, z, r, type) {
  const d = ESPRITS[type], dc = distCam(x, y, z);
  sonLoin('explosion', dc * 0.9);
  if (dc > 170) return;
  flash(x, y + 0.5, z, r * 1.6);
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * 6.28, b = Math.random() * Math.PI, v = 2 + Math.random() * r * 1.4;
    particules.ajouter({ x, y: y + 0.3, z, vx: Math.cos(a) * Math.sin(b) * v, vy: Math.abs(Math.cos(b)) * v, vz: Math.sin(a) * Math.sin(b) * v, couleur: i % 3 ? d.couleur : d.clair, forme: 2, taille: 0.7, tailleFin: 0.05, vie: 0.6, additif: true, frein: 1.5 });
  }
  for (let i = 0; i < 40; i++) {
    const a = i / 40 * Math.PI * 2;
    particules.ajouter({ x: x + Math.cos(a) * 0.5, y: y + 0.3, z: z + Math.sin(a) * 0.5, vx: Math.cos(a) * r * 2, vy: 0.3, vz: Math.sin(a) * r * 2, couleur: i % 2 ? d.couleur : d.clair, forme: 2, taille: 0.4, tailleFin: 0.05, vie: 0.5, additif: true, frein: 1.4 });
  }
  etat.secousse = Math.max(etat.secousse, Math.max(0, 1 - dc / 40) * 0.5);
}
function effetGenerique(m, d, A, x, y, z, dc, part, anneau) {
  const moi = etat.moi, aMoi = moi && m.par === moi.id;
  const trois = t => (Array.isArray(t) && t.length >= 3 && t.slice(0, 3).every(v => Number.isFinite(+v)) ? t.slice(0, 3).map(Number) : null);
  const tourbillon = (px, py, pz) => { for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; part({ x: px + Math.cos(a) * 0.9, y: py + (i % 7) * 0.3, z: pz + Math.sin(a) * 0.9, vx: -Math.sin(a) * 3, vy: 0.4, vz: Math.cos(a) * 3, couleur: i % 2 ? d.couleur : d.clair, vie: 0.7 }); } };
  const boule = (o, b, duree) => {
    const mesh = new THREE.Mesh(geoBouleFeu, matLumineux(d.couleur));
    mesh.scale.setScalar(Math.min(2.6, 0.7 + A.rayon * 0.24));
    mesh.position.set(o[0], o[1], o[2]);
    scene.add(mesh);
    effetsPouvoirs.boules.push({ mesh, o, b, t: 0, duree: Math.max(0.05, duree), c1: d.couleur, c2: d.clair });
  };
  const personne = () => { if (aMoi) annonceObjet(`${d.icone} Aucun ennemi en vue à moins de ${A.portee} m`); };
  switch (A.t) {
    case 'boule': {
      const o = trois(m.o), b = trois(m.b);
      if (o && b) boule(o, b, +m.duree || 0.1);
      return;
    }
    case 'frappe':
      (Array.isArray(m.c) ? m.c : []).slice(0, 8).forEach((p, k) => {
        const c = trois(p);
        if (!c) return;
        const attente = A.delai + k * 0.22;
        // le cercle d'alerte au sol, puis ce qui tombe du ciel
        for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2; part({ x: c[0] + Math.cos(a) * A.rayon, y: c[1] + 0.25, z: c[2] + Math.sin(a) * A.rayon, vy: 0.3, couleur: i % 2 ? d.couleur : '#ffffff', vie: attente, taille: 0.3 }); }
        boule([c[0] + 7, c[1] + 55, c[2] + 5], c, attente);
      });
      return;
    case 'nuage': {
      const c = trois(m.n);
      if (!c) return;
      const mesh = new THREE.Mesh(geoNuage, matNuage(d.couleur));
      mesh.rotation.x = -Math.PI / 2; mesh.scale.setScalar(A.rayon); mesh.position.set(c[0], c[1] + 0.12, c[2]); mesh.renderOrder = 5;
      scene.add(mesh);
      effetsPouvoirs.nuages.push({ mesh, x: c[0], y: c[1], z: c[2], r: A.rayon, fin: etat.temps + A.duree, c1: d.couleur, c2: d.clair, soin: !!A.soin });
      sonLoin(A.soin ? 'soin' : 'rebond', dc * 2);
      return;
    }
    case 'onde':
      if (A.pousse && A.pousse[0] < 0) { // une force négative attire : les étincelles reviennent vers le centre
        for (let i = 0; i < 54; i++) { const a = i / 54 * Math.PI * 2; part({ x: x + Math.cos(a) * A.rayon, y: y + 0.8, z: z + Math.sin(a) * A.rayon, vx: -Math.cos(a) * A.rayon * 1.6, vy: 0.2, vz: -Math.sin(a) * A.rayon * 1.6, couleur: i % 2 ? d.couleur : d.clair, vie: 0.55 }); }
      } else anneau(60, A.rayon * 1.9, d.couleur, d.clair, 0.7, { vie: 0.65, frein: 1.3 });
      sonLoin('rebond', dc * 2);
      return;
    case 'chaine': {
      if (m.vide) { personne(); return; }
      const pts = (Array.isArray(m.pts) ? m.pts : []).slice(0, 8).map(trois).filter(Boolean).map(p => new THREE.Vector3(p[0], p[1], p[2]));
      if (pts.length < 2) return;
      // un trait en zigzag entre chaque cible
      const zig = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        for (let k = 1; k <= 5; k++) zig.push(pts[i - 1].clone().lerp(pts[i], k / 6).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2)));
        zig.push(pts[i]);
        for (let k = 0; k < 14; k++) part({ x: pts[i].x, y: pts[i].y, z: pts[i].z, vx: (Math.random() - 0.5) * 7, vy: Math.random() * 5, vz: (Math.random() - 0.5) * 7, couleur: k % 2 ? d.couleur : d.clair, vie: 0.4 });
      }
      const mesh = new THREE.Line(new THREE.BufferGeometry().setFromPoints(zig), matTrait(d.couleur));
      scene.add(mesh);
      effetsPouvoirs.eclairs.push({ mesh, t: 0 });
      sonLoin('bouclierCasse', dc * 2);
      return;
    }
    case 'soin': {
      const r = Math.max(1.2, (A.rayon || 0) * 0.5);
      for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI * 2, q = Math.random() * r; part({ x: x + Math.cos(a) * q, y: y + 0.2, z: z + Math.sin(a) * q, vy: 2 + Math.random() * 2, couleur: i % 2 ? d.couleur : d.clair, vie: 1.1 }); }
      sonLoin('soin', dc * 2);
      return;
    }
    case 'buff':
      effetsPouvoirs.buffs.set(m.par, { fin: etat.temps + A.duree, c1: d.couleur, c2: d.clair, invisible: !!A.invisible });
      anneau(30, 4, d.couleur, d.clair, 1, { vie: 0.5 });
      if (aMoi) {
        moi.buff = { fin: etat.temps + A.duree, vitesse: A.vitesse || 0 };
        if (A.invisible) annonceObjet(`${d.icone} Tu es invisible pendant ${String(A.duree).replace('.', ',')} s`);
      }
      return;
    case 'dash': {
      const fx = -Math.sin(+m.ry || 0), fz = -Math.cos(+m.ry || 0);
      for (let i = 0; i < 46; i++) { const t = i / 46 * A.distance; part({ x: x + fx * t, y: y + 0.6 + Math.random() * 1.2, z: z + fz * t, vx: (Math.random() - 0.5) * 1.5, vy: 0.6, vz: (Math.random() - 0.5) * 1.5, couleur: i % 2 ? d.couleur : d.clair, vie: 0.5 + i / 46 * 0.5, taille: 0.4 }); }
      return;
    }
    case 'bond':
      anneau(36, 6, d.couleur, d.clair, 0.2, { vie: 0.5 });
      sonLoin('rebond', dc * 2);
      return;
    case 'teleport': {
      tourbillon(x, y, z);
      const a = trois(m.a);
      if (a) tourbillon(a[0], a[1], a[2]);
      return;
    }
    case 'echange': {
      if (m.vide) { personne(); return; }
      const pa = trois(m.pa), pb = trois(m.pb);
      if (!pa || !pb) return;
      tourbillon(pa[0], pa[1], pa[2]); tourbillon(pb[0], pb[1], pb[2]);
      // celui qui lance le pouvoir prend la place de l'autre, et l'inverse
      const vers = aMoi ? pb : moi && m.e === moi.id ? pa : null;
      if (vers && moi.ph !== 'mort') {
        moi.x = vers[0]; moi.y = vers[1] + 0.05; moi.z = vers[2]; moi.vx = moi.vy = moi.vz = 0;
        moi.sansChute = true; moi.accroupi = false; moi.emote = null; moi.historique = []; moi.export = null;
        if (!aMoi) annonceObjet(`${d.icone} ${nomDe(m.par)} a échangé sa place avec toi !`);
      }
      return;
    }
    case 'piege':
      for (let i = 0; i < 18; i++) part({ x: x + (Math.random() - 0.5) * 2, y: y + 0.1, z: z + (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2, couleur: i % 2 ? d.couleur : d.clair, forme: 3, additif: false });
      return;
    case 'objet':
      for (let i = 0; i < 36; i++) part({ x: x - Math.sin(+m.ry || 0) * 2 + (Math.random() - 0.5), y: y + 0.3, z: z - Math.cos(+m.ry || 0) * 2 + (Math.random() - 0.5), vx: (Math.random() - 0.5) * 3, vy: 3 + Math.random() * 4, vz: (Math.random() - 0.5) * 3, couleur: i % 3 ? d.couleur : '#ffffff', forme: 3, vie: 1, gravite: 7 });
      sonLoin('coffreDore', dc * 2);
      return;
    case 'murs':
      for (let i = 0; i < 24; i++) { const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 2; part({ x: x + Math.cos(a) * r, y: y + 1 + Math.random() * 2, z: z + Math.sin(a) * r, vx: -Math.cos(a) * 5, vy: 0.5, vz: -Math.sin(a) * 5, couleur: i % 2 ? d.couleur : d.clair, forme: 3, vie: 0.6, additif: false, gravite: 1 }); }
      return;
    case 'vision':
      anneau(48, 14, d.couleur, d.clair, 1.6, { vie: 0.6, frein: 1.5 });
      if (aMoi) { etat.visionJusqua = etat.temps + A.duree; etat.visionRayon = A.rayon; annonceObjet(`${d.icone} ${d.pouvoir} : les ennemis proches sont marqués en rose`); }
      return;
    case 'clone': effetPouvoirAjoute({ ...m, type: 'ombre' }, d, x, y, z, dc); return;
  }
}
// Les effets de chaque pouvoir ; renvoie true si c'est un des esprits ajoutés (les 10 du 21 nov., les 50 du 22 nov.)
function effetPouvoirAjoute(m, d, x, y, z, dc) {
  const moi = etat.moi, aMoi = moi && m.par === moi.id;
  const part = o => particules.ajouter({ forme: 2, taille: 0.35, tailleFin: 0.05, vie: 0.7, additif: true, ...o });
  const anneau = (n, vit, coul1, coul2, h = 0.4, extra = {}) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; part({ x: x + Math.cos(a) * 0.6, y: y + h, z: z + Math.sin(a) * 0.6, vx: Math.cos(a) * vit, vy: 0.5, vz: Math.sin(a) * vit, couleur: i % 2 ? coul1 : coul2, ...extra }); } };
  const A = pouvoirAuNiveau(pouvoirDe(m.type), m.niv);
  if (A) { effetGenerique(m, d, A, x, y, z, dc, part, anneau); return true; }
  switch (m.type) {
    case 'feu': {
      if (!Array.isArray(m.o) || !Array.isArray(m.b)) return true;
      const mesh = new THREE.Mesh(geoBouleFeu, matBouleFeu);
      mesh.position.set(+m.o[0], +m.o[1], +m.o[2]);
      scene.add(mesh);
      effetsPouvoirs.boules.push({ mesh, o: m.o.map(Number), b: m.b.map(Number), t: 0, duree: Math.max(0.05, +m.duree || 0.1) });
      return true;
    }
    case 'glace':
      anneau(60, GLACE.rayon * 1.6, d.couleur, d.clair, 0.6, { vie: 0.75, frein: 1.2, forme: 3 });
      for (let i = 0; i < 30; i++) part({ x: x + (Math.random() - 0.5) * GLACE.rayon * 1.6, y: y + 3 + Math.random() * 2, z: z + (Math.random() - 0.5) * GLACE.rayon * 1.6, vy: -3, couleur: '#ffffff', vie: 1.1, taille: 0.2 });
      return true;
    case 'foudre': {
      if (m.vide) { if (aMoi) annonceObjet('⚡ Aucun ennemi en vue à moins de 25 m'); return true; }
      const pts = (Array.isArray(m.pts) ? m.pts : []).map(p => new THREE.Vector3(+p[0], +p[1], +p[2]));
      if (pts.length < 2) return true;
      // un trait en zigzag entre chaque cible
      const zig = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        for (let k = 1; k <= 5; k++) zig.push(pts[i - 1].clone().lerp(pts[i], k / 6).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2)));
        zig.push(pts[i]);
        for (let k = 0; k < 14; k++) part({ x: pts[i].x, y: pts[i].y, z: pts[i].z, vx: (Math.random() - 0.5) * 7, vy: Math.random() * 5, vz: (Math.random() - 0.5) * 7, couleur: k % 2 ? d.couleur : '#ffffff', vie: 0.4 });
      }
      const mesh = new THREE.Line(new THREE.BufferGeometry().setFromPoints(zig), matEclair);
      scene.add(mesh);
      effetsPouvoirs.eclairs.push({ mesh, t: 0 });
      sonLoin('bouclierCasse', dc * 2);
      return true;
    }
    case 'vent':
      anneau(54, VENT.rayon * 2.2, d.couleur, d.clair, 0.8, { vie: 0.55, frein: 1.4 });
      sonLoin('rebond', dc * 2);
      return true;
    case 'nature':
      for (let i = 0; i < 18; i++) part({ x: x + (Math.random() - 0.5) * 2, y: y + 0.1, z: z + (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2, couleur: i % 2 ? '#7bd65a' : d.couleur, forme: 3, additif: false });
      return true;
    case 'ombre': {
      anneau(30, 4, d.couleur, '#1b1033', 1, { vie: 0.6 });
      const inf = etat.infos.get(m.par);
      if (!inf || !etat.monde) return true;
      const modele = creerPersonnage(inf.couleur, null, inf.n || 0, nettoyerLook(inf.look));
      const ry = +m.ry || 0;
      modele.position.set(x, y, z); modele.rotation.y = ry;
      scene.add(modele);
      effetsPouvoirs.clones.push({ mesh: modele, e: { x, y, z, vx: -Math.sin(ry) * OMBRE.vitesse, vy: 0, vz: -Math.cos(ry) * OMBRE.vitesse, auSol: true }, fin: etat.temps + OMBRE.duree });
      return true;
    }
    case 'temps': {
      const lieux = [[x, y, z]];
      if (Array.isArray(m.a)) lieux.push(m.a.map(Number));
      for (const [px, py, pz] of lieux) for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; part({ x: px + Math.cos(a) * 0.9, y: py + (i % 7) * 0.3, z: pz + Math.sin(a) * 0.9, vx: -Math.sin(a) * 3, vy: 0.4, vz: Math.cos(a) * 3, couleur: i % 2 ? d.couleur : d.clair, vie: 0.7 }); }
      return true;
    }
    case 'eau': {
      const cible = modeleDe(m.par);
      if (cible) { const mesh = new THREE.Mesh(geoBulle, matBulle); mesh.position.y = 1.05; mesh.renderOrder = 6; cible.add(mesh); effetsPouvoirs.bulles.push({ mesh, fin: etat.temps + EAU.duree }); }
      anneau(30, 5, d.couleur, d.clair, 0.3, { vie: 0.5 });
      return true;
    }
    case 'chance':
      for (let i = 0; i < 36; i++) part({ x: x - Math.sin(+m.ry || 0) * 2 + (Math.random() - 0.5), y: y + 0.3, z: z - Math.cos(+m.ry || 0) * 2 + (Math.random() - 0.5), vx: (Math.random() - 0.5) * 3, vy: 3 + Math.random() * 4, vz: (Math.random() - 0.5) * 3, couleur: i % 3 ? d.couleur : '#ffffff', forme: 3, vie: 1, gravite: 7 });
      sonLoin('coffreDore', dc * 2);
      return true;
    case 'etoile': {
      const fx = -Math.sin(+m.ry || 0), fz = -Math.cos(+m.ry || 0);
      for (let i = 0; i < 46; i++) { const t = i / 46 * ETOILE.distance; part({ x: x + fx * t, y: y + 0.6 + Math.random() * 1.2, z: z + fz * t, vx: (Math.random() - 0.5) * 1.5, vy: 0.6, vz: (Math.random() - 0.5) * 1.5, couleur: i % 2 ? d.couleur : '#ffffff', vie: 0.5 + i / 46 * 0.5, taille: 0.4 }); }
      return true;
    }
  }
  return false;
}
// À chaque image : la boule de feu avance, le clone court, la bulle vit, les joueurs gelés ont du givre
function majPouvoirs(dt) {
  const E = effetsPouvoirs;
  for (let i = E.boules.length - 1; i >= 0; i--) {
    const b = E.boules[i];
    b.t += dt;
    const k = Math.min(1, b.t / b.duree);
    b.mesh.position.set(b.o[0] + (b.b[0] - b.o[0]) * k, b.o[1] + (b.b[1] - b.o[1]) * k, b.o[2] + (b.b[2] - b.o[2]) * k);
    const q = b.mesh.position;
    particules.ajouter({ x: q.x, y: q.y, z: q.z, vy: 0.5, couleur: Math.random() < 0.5 ? (b.c2 || '#ffd23f') : (b.c1 || '#ff7a3d'), forme: 2, taille: 0.45, tailleFin: 0.05, vie: 0.35, additif: true });
    if (k >= 1) { scene.remove(b.mesh); E.boules.splice(i, 1); }
  }
  for (let i = E.eclairs.length - 1; i >= 0; i--) {
    const e = E.eclairs[i];
    e.t += dt; e.mesh.visible = Math.floor(e.t * 40) % 2 === 0;
    if (e.t > 0.3) { scene.remove(e.mesh); e.mesh.geometry.dispose(); E.eclairs.splice(i, 1); }
  }
  for (let i = E.clones.length - 1; i >= 0; i--) {
    const c = E.clones[i], e = c.e;
    e.vy -= 25 * dt;
    const vx = e.vx, vz = e.vz;
    if (etat.monde) etat.monde.deplacer(e, dt);
    e.vx = vx; e.vz = vz; // il court tout droit, même contre un mur
    c.mesh.position.set(e.x, e.y, e.z);
    animerPersonnage(c.mesh, dt, { vitesse: OMBRE.vitesse, auSol: true });
    if (etat.temps >= c.fin) {
      for (let k = 0; k < 24; k++) particules.ajouter({ x: e.x, y: e.y + Math.random() * 1.8, z: e.z, vx: (Math.random() - 0.5) * 4, vy: Math.random() * 2, vz: (Math.random() - 0.5) * 4, couleur: k % 2 ? '#8a6bff' : '#1b1033', forme: 2, taille: 0.4, tailleFin: 0.05, vie: 0.6, additif: true });
      scene.remove(c.mesh); E.clones.splice(i, 1);
    }
  }
  for (let i = E.bulles.length - 1; i >= 0; i--) {
    const b = E.bulles[i];
    b.mesh.scale.setScalar(1 + Math.sin(etat.temps * 9) * 0.04);
    if (etat.temps >= b.fin || !b.mesh.parent) { b.mesh.removeFromParent(); E.bulles.splice(i, 1); }
  }
  // pièges livrés : leur animation (la lampe de la mine clignote, l'oursin respire), seulement près de la caméra
  for (const g of E.pieges.values()) if (g.userData.mixer && distCam(g.position.x, g.position.y, g.position.z) < 90) g.userData.mixer.update(dt);
  for (const [id, g] of E.geles) {
    if (etat.temps >= g.fin) { E.geles.delete(id); continue; }
    if (estInvisible(id)) continue;
    const p = positionDe(id);
    if (p && Math.random() < dt * 14 && distCam(p.x, p.y, p.z) < 70) particules.ajouter({ x: p.x + (Math.random() - 0.5) * 0.9, y: p.y + Math.random() * 1.8, z: p.z + (Math.random() - 0.5) * 0.9, vy: g.ronces ? 0.8 : -0.6, couleur: g.ronces ? '#3d6b2f' : '#cfeaff', forme: 3, taille: 0.22, tailleFin: 0.04, vie: 0.6, additif: !g.ronces });
  }
  // nuages posés par un pouvoir (lave, poison, encre, pluie de soin) : ils fument jusqu'à la fin
  for (let i = E.nuages.length - 1; i >= 0; i--) {
    const n = E.nuages[i];
    if (etat.temps >= n.fin) { scene.remove(n.mesh); E.nuages.splice(i, 1); continue; }
    if (distCam(n.x, n.y, n.z) > 110) continue;
    for (let k = 0; k < 3; k++) {
      if (Math.random() > dt * 22) continue;
      const a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * n.r;
      particules.ajouter({ x: n.x + Math.cos(a) * q, y: n.y + 0.2 + Math.random() * (n.soin ? 0.4 : 1.4), z: n.z + Math.sin(a) * q, vx: (Math.random() - 0.5) * 0.6, vy: n.soin ? 1.6 : 0.5, vz: (Math.random() - 0.5) * 0.6,
        couleur: Math.random() < 0.5 ? n.c1 : n.c2, forme: 2, taille: n.soin ? 0.3 : 0.8, tailleFin: n.soin ? 0.05 : 1.5, vie: n.soin ? 0.9 : 1.1, alpha: n.soin ? 1 : 0.45, additif: n.soin });
    }
  }
  // coups de pouce en cours (élan, furie, auréole) : de petites étincelles autour du joueur ; un joueur invisible n'en a pas
  for (const [id, b] of E.buffs) {
    if (etat.temps >= b.fin) { if (b.invisible && etat.moi && id === etat.moi.id) annonceObjet('👀 Tu es de nouveau visible'); E.buffs.delete(id); continue; }
    if (b.invisible) continue;
    const p = positionDe(id);
    if (p && Math.random() < dt * 16 && distCam(p.x, p.y, p.z) < 70) particules.ajouter({ x: p.x + (Math.random() - 0.5) * 0.9, y: p.y + Math.random() * 1.8, z: p.z + (Math.random() - 0.5) * 0.9, vy: 1.2, couleur: Math.random() < 0.5 ? b.c1 : b.c2, forme: 2, taille: 0.25, tailleFin: 0.04, vie: 0.6, additif: true });
  }
}

// ---------- Messages venant de l'hôte ----------
function recevoir(m) {
  if (!m || typeof m !== 'object') return;
  // Modes : pendant que l'on vérifie le badge staff de l'hôte, les messages attendent (rejoués dans l'ordre ensuite)
  if (etat.fileHote) { if (etat.fileHote.length < 5000) etat.fileHote.push(m); return; }
  const moi = etat.moi;
  switch (m.t) {
    case 'bienvenue':
      // l'hôte n'a pas la même île (ancienne page ouverte avant la mise à jour) : on ne joue pas sur deux îles différentes
      if (m.saison !== SAISON) { etat.exclu = true; reseau.fermer(); location.href = location.pathname + '?erreur=versionHote'; break; }
      if (m.enCours) { etat.mondeNeuf = false; $('#infoSalon').textContent = 'Une partie est en cours : tu joueras à la prochaine !'; } // (elle abîme notre île d'accueil : on en refera une neuve)
      break;
    case 'versionRequise': { // l'hôte a une autre saison que moi
      etat.exclu = true;
      const code = encodeURIComponent($('#codeRejoindre').value.trim().toUpperCase().slice(0, 4));
      location.href = location.pathname + '?erreur=' + ((+m.saison || 0) > SAISON ? 'version' : 'versionHote') + (code ? '&code=' + code : '');
      break;
    }
    case 'salon': majSalon(m); break;
    case 'info': annonce(m.texte, 2.5, '#9fe0ff'); break;
    case 'debut': if (debutAutorise(m)) debutPartie(m); break; // Modes : mode ou carte réservés = badge de l'hôte vérifié
    case 'mode': recevoirEtatMode(m); break; // Modes : scores et chrono du mode
    case 'snap': recevoirSnap(m); break;
    case 'pv': {
      if (m.sauve) effetSauve(m);
      if (moi && m.id === moi.id) {
        const avant = moi.pv + moi.bouclier;
        moi.pv = m.pv; moi.bouclier = m.b;
        if (m.deg && moi.pv + moi.bouclier < avant) {
          if (moi.export) { moi.export = null; annonceObjet('✨ Export interrompu : tu as été touché'); }
          const orbe = etat.orbes.get(moi.id);
          if (orbe && etat.temps - (orbe.surprisT || -9) > 3) { orbe.surprisT = etat.temps; jouerEsprit(orbe.mesh, 'surpris'); }
          $('#flash').classList.remove('noir'); $('#flash').style.opacity = 0.9;
          vibrer(m.casse ? [40, 30, 60] : 35);
          $('#flash').classList.toggle('bleu', !!m.casse || m.b > 0);
          son(m.casse ? 'bouclierCasse' : 'aie', 0.8);
          moi.emote = null;
          if (m.de && m.de !== moi.id && etat.infos.has(m.de)) {
            moi.dernierAttaquant = m.de;
            const a = etat.autres.get(m.de);
            if (a) indiquerDirection(a.x, a.z);
          }
          if (m.casse) for (let i = 0; i < 14; i++) particules.ajouter({ x: moi.x, y: moi.y + 1.2, z: moi.z, vx: (Math.random() - 0.5) * 6, vy: Math.random() * 4, vz: (Math.random() - 0.5) * 6, couleur: '#7cc9ff', forme: 3, taille: 0.35, tailleFin: 0.05, vie: 0.6, additif: true, gravite: 6 });
        } else if (!m.deg && moi.pv + moi.bouclier > avant) {
          const coul = m.b > 0 && moi.pv >= 100 ? '#6ec8ff' : '#5bff7a';
          for (let i = 0; i < (m.fontaine ? 4 : 18); i++) particules.ajouter({ x: moi.x + (Math.random() - 0.5) * 1.2, y: moi.y + Math.random() * 1.8, z: moi.z + (Math.random() - 0.5) * 1.2, vy: 1.5 + Math.random(), couleur: coul, forme: 2, taille: 0.3, tailleFin: 0.1, vie: 1.1, additif: true });
        }
      }
      const inf = etat.infos.get(m.id); if (inf) { inf.pv = m.pv; inf.b = m.b; }
      const touche = m.deg && etat.autres.get(m.id);
      if (touche && touche.mannequin && touche.mannequin.action) touche.mannequin.action.reset().play();
      if (moi && m.de === moi.id && m.id !== moi.id && m.deg) {
        if (reglages.chiffresDegats) afficherDegats(m.x, m.y + 2.3, m.z, m.deg, m.tete, m.b > 0);
        moi.degats += m.deg;
        montrerBarre(m.id);
      }
      break;
    }
    case 'elim': recevoirElim(m); break;
    case 'frag': recevoirFrag(m); break;
    case 'constr': {
      etat.monde.ajouterConstruction(m.c);
      etat.enAttente.delete(m.c.cle);
      if (moi && m.par !== moi.id) sonLoin('construire', distCam(m.c.i * 4, m.c.k * 4, m.c.j * 4));
      else if (moi && m.par === moi.id) etat.stats.constr = (etat.stats.constr || 0) + 1;
      break;
    }
    case 'refusConstr':
      if (etat.enAttente.has(m.cle)) { const cout = etat.enAttente.get(m.cle); etat.enAttente.delete(m.cle); if (moi) moi.mats += typeof cout === 'number' ? cout : COUT_CONSTR; }
      break;
    case 'constrPV': { const c = etat.monde.abimerConstruction(m.cle, m.pv); if (c) { const p = c.mesh.position; for (let i = 0; i < 3; i++) particules.ajouter({ x: p.x + (Math.random() - 0.5) * 2, y: p.y + (Math.random() - 0.5) * 2, z: p.z + (Math.random() - 0.5) * 2, vy: 0.5, couleur: '#d9c2a0', taille: 0.6, tailleFin: 1.2, vie: 0.7, alpha: 0.6 }); } break; }
    case 'constrX': {
      const c = etat.monde.retirerConstruction(m.cle);
      if (c) {
        const p = c.mesh.position;
        eclats(p.x, p.y, p.z, '#c8955a', 12, 6);
        for (let i = 0; i < 12; i++) particules.ajouter({ x: p.x + (Math.random() - 0.5) * 3, y: p.y + (Math.random() - 0.5) * 3, z: p.z + (Math.random() - 0.5) * 3, vx: (Math.random() - 0.5) * 2, vy: Math.random() * 1.5, vz: (Math.random() - 0.5) * 2, couleur: '#d9c2a0', taille: 0.9, tailleFin: 2.2, vie: 1, alpha: 0.55, frein: 1.5 });
        sonLoin('casse', distCam(p.x, p.y, p.z));
      }
      break;
    }
    case 'arbreX': {
      const a = etat.monde.arbres[m.id];
      if (a && a.vivant) {
        etat.monde.detruireArbre(m.id); eclats(a.x, a.y + 3, a.z, '#3f8f3a', 16, 6); sonLoin('arbreTombe', distCam(a.x, a.y, a.z));
        for (let i = 0; i < 16; i++) particules.ajouter({ x: a.x + (Math.random() - 0.5) * 3, y: a.y + 3 + Math.random() * 3, z: a.z + (Math.random() - 0.5) * 3, vx: (Math.random() - 0.5) * 2, vy: -0.5, vz: (Math.random() - 0.5) * 2, couleur: '#4caf50', forme: 3, taille: 0.25, vie: 1.6, gravite: 1 });
      }
      break;
    }
    case 'rocherX': {
      const r = etat.monde.rochers[m.id];
      if (r && r.vivant) { etat.monde.detruireRocher(m.id); eclats(r.x, r.y + 1, r.z, '#9a9ea6', 12, 6); }
      break;
    }
    case 'butin+': ajouterButin(m.b); break;
    case 'butin-': {
      retirerButin(m.id);
      if (moi && m.par === moi.id && m.b) recevoirObjet(m.b);
      break;
    }
    case 'refusRamasser': {
      const b = etat.butins.get(m.id);
      if (b) b.demande = 0;
      if (m.raison === 'loin') annonceObjet('Approche-toi encore un peu');
      break;
    }
    case 'esprit': {
      const sa = etat.sanctuaires.get(m.s);
      const d = ESPRITS[m.type];
      if (!d) break;
      if (sa) { etincellesEsprit(sa.x, sa.y + 2, sa.z, m.type, 30, 6); majSanctuaire(sa, m.type, false); sonLoin('coffreDore', distCam(sa.x, sa.y, sa.z) * 2); if (sa.tombe) retirerSanctuaire(sa); }
      const rar = RARETES_ESPRIT[m.rar] ? m.rar : null;
      const niv = Math.max(1, Math.min(NIVEAUX.max, m.niv | 0 || 1));
      donnerEsprit(m.par, m.type, rar, niv);
      if (moi && m.par === moi.id && m.choisi) { // mon esprit de départ, choisi dans l'accueil
        moi.esprit = { type: m.type, pret: +m.pret || etat.temps + 3, autel: -1, niv, choisi: true };
        etat.departActif = etat.options.entrainement ? null : { type: m.type };
        setTimeout(() => {
          banniere(`🎒 TU PARS AVEC ${d.nom.toUpperCase()} ${NIVEAUX.etoiles[niv]}`, etat.options.entrainement ? 'Entraînement : tu ne peux pas le perdre ici' : 'Si tu meurs avec lui, tu le perds : il faudra payer des éclats pour le récupérer');
          ajouterFil(`🎒 <b style="color:${d.couleur}">${d.icone} ${d.nom}</b> part avec toi${etat.options.entrainement ? '' : ' : protège-le, tu le perds si tu meurs'}`, true);
        }, 600);
        break;
      }
      if (moi && m.par === moi.id) {
        etat.departActif = null; // un autre esprit capturé : celui de départ est rentré à la maison, il ne risque plus rien
        moi.esprit = { type: m.type, pret: +m.pret || etat.temps + 3, autel: m.s, niv };
        etat.visionJusqua = 0; // un pouvoir de vision s'arrête quand on change d'esprit
        son('niveau'); son(sonEsprit(m.type), 0.7);
        if (rar && rar !== 'commun') son('esprit_rare');
        setTimeout(() => ajouterFil(`${d.icone} <b style="color:${d.couleur}">${d.nom}</b>${rar ? ` <small style="color:${RARETES_ESPRIT[rar].couleur}">(${RARETES_ESPRIT[rar].nom})</small>` : ''} : « ${echapper(replique(m.type, 'capture'))} »`), 900);
        banniere(`${d.icone} ${d.nom.toUpperCase()} · ${d.role.toUpperCase()}`, `${d.passif} · Pouvoir (${tactile ? '✨' : L('KeyQ')}) : ${d.pouvoir}`);
        ajouterFil(`${d.icone} Tu as capturé <b style="color:${d.couleur}">${d.nom}</b>, l'esprit de ${d.role.toLowerCase()}`, true);
        // la première fois de la partie : comment le garder pour de bon
        if (niv > 1) setTimeout(() => ajouterFil(`⬆️ ${d.nom} est <b style="color:#ffd23f">${NIVEAUX.etoiles[niv]}</b> : pouvoir et bonus plus forts`, true), 1800);
        if (!etat.amelioDit && niv < NIVEAUX.max) { etat.amelioDit = true; setTimeout(() => ajouterFil('⬆️ Les éclats d\'esprit 💠 que tu ramasses servent à améliorer tes esprits dans l\'accueil (page ✨ Esprits)', true), 5200); }
        if (!etat.options.entrainement && !etat.exportDit) { etat.exportDit = true; setTimeout(() => ajouterFil('✨ Pour le garder dans ta <b>collection</b> : exporte-le sur un <b>autre autel</b>, ou gagne la partie', true), 2600); }
      } else if (sa && distCam(sa.x, sa.y, sa.z) < 90) ajouterFil(`${d.icone} <b>${echapper(nomDe(m.par))}</b> a capturé ${d.nom}`);
      break;
    }
    case 'sanctuaire': {
      const sa = etat.sanctuaires.get(m.s);
      if (sa && ESPRITS[m.type]) { sa.niv = 1; majSanctuaire(sa, m.type, true); etincellesEsprit(sa.x, sa.y + 2, sa.z, m.type, 24, 5); }
      break;
    }
    case 'exporte': { // un joueur a exporté son esprit sur un autel
      const sa = etat.sanctuaires.get(m.s), d = ESPRITS[m.type];
      if (sa && d) { etincellesEsprit(sa.x, sa.y + 2, sa.z, m.type, 40, 7); sonLoin('coffreDore', distCam(sa.x, sa.y, sa.z) * 2); }
      if (moi && m.id === moi.id && d) { moi.exports = (moi.exports | 0) + 1; moi.export = null; envoyerExport(m.type, false); }
      else if (sa && d && distCam(sa.x, sa.y, sa.z) < 60) ajouterFil(`${d.icone} <b>${echapper(nomDe(m.id))}</b> a exporté ${d.nom}`);
      break;
    }
    case 'sanctuaire+': { // l'esprit d'un joueur éliminé reste sur place
      const s = m.s;
      if (!s || !ESPRITS[s.type] || etat.sanctuaires.has(s.id) || ![s.x, s.y, s.z].every(Number.isFinite)) break;
      ajouterSanctuaire({ id: s.id, x: s.x, y: s.y, z: s.z, type: s.type, dispo: true, tombe: true, niv: s.niv });
      etincellesEsprit(s.x, s.y + 1, s.z, s.type, 24, 5);
      if (moi && moi.ph !== 'mort' && distCam(s.x, s.y, s.z) < 45) ajouterFil(`${ESPRITS[s.type].icone} L’esprit <b style="color:${ESPRITS[s.type].couleur}">${ESPRITS[s.type].nom}</b> est resté sur place : va le prendre !`);
      break;
    }
    case 'sanctuaire-': { // personne ne l'a pris : il s'en va
      const sa = etat.sanctuaires.get(m.s);
      if (sa && sa.tombe) { if (sa.dispo) etincellesEsprit(sa.x, sa.y + 1, sa.z, sa.type, 16, 3); retirerSanctuaire(sa); }
      break;
    }
    case 'espritNiv': { // l'hôte remet un esprit au niveau que le serveur connaît (amélioré depuis l'accueil)
      const niv = Math.max(1, Math.min(NIVEAUX.max, m.niv | 0 || 1));
      const o = etat.orbes.get(m.id), sa = etat.sanctuaires.get(m.s);
      if (m.s === undefined) { if (o) { o.niv = niv; o.mesh.scale.setScalar(0.9 * TAILLE_NIVEAU[niv]); } if (moi && m.id === moi.id && moi.esprit) moi.esprit.niv = niv; break; }
      if (o) {
        o.niv = niv; o.mesh.scale.setScalar(0.9 * TAILLE_NIVEAU[niv]);
        if (!jouerEsprit(o.mesh, 'content')) jouerEsprit(o.mesh, 'activer');
        const q = o.mesh.position;
        if (distCam(q.x, q.y, q.z) < 90) {
          etincellesEsprit(q.x, q.y, q.z, o.type, 26, 4);
          for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2; particules.ajouter({ x: q.x, y: q.y, z: q.z, vx: Math.cos(a) * 3, vy: 1.5 + Math.random() * 2, vz: Math.sin(a) * 3, couleur: i % 2 ? '#ffd23f' : '#fff3b0', forme: 2, taille: 0.3, tailleFin: 0.04, vie: 0.9, additif: true, gravite: 2 }); }
        }
      }
      if (sa && distCam(sa.x, sa.y, sa.z) < 90) { etincellesEsprit(sa.x, sa.y + 2, sa.z, o ? o.type : sa.type, 20, 5); if (!(moi && m.id === moi.id)) sonLoin('ameliorer', distCam(sa.x, sa.y, sa.z) * 2); }
      if (moi && m.id === moi.id && moi.esprit) {
        moi.esprit.niv = niv; moi.esprit.pret = +m.pret || moi.esprit.pret;
        moi.amelioDemande = 0;
        const d = ESPRITS[moi.esprit.type];
        son('ameliorer'); vibrer([30, 40, 60]);
        banniere(`${d.icone} ${d.nom.toUpperCase()} ${NIVEAUX.etoiles[niv]}`, `Niveau ${niv} : bonus et pouvoir plus forts, recharge ${Math.round(rechargeEsprit(moi.esprit))} s au lieu de ${d.recharge} s`);
        ajouterFil(`⬆️ <b style="color:${d.couleur}">${d.nom}</b> passe au niveau <b style="color:#ffd23f">${NIVEAUX.etoiles[niv]}</b> ${m.cout ? `(−${m.cout | 0} 💠)` : ''}`, true);
      } else if (o && etat.infos.has(m.id) && o.mesh.visible && distCam(o.mesh.position.x, o.mesh.position.y, o.mesh.position.z) < 60) ajouterFil(`⬆️ <b>${echapper(nomDe(m.id))}</b> a amélioré son esprit ${NIVEAUX.etoiles[niv]}`);
      break;
    }
    case 'espritLibre': {
      const o = etat.orbes.get(m.id);
      if (o && o.mesh.visible) { const q = o.mesh.position; etincellesEsprit(q.x, q.y, q.z, o.type, 24, 5); }
      retirerEsprit(m.id);
      if (moi && m.id === moi.id) {
        moi.esprit = null; etat.visionJusqua = 0;
        if (m.retire) { etat.departActif = null; toast('💀 Cet esprit est perdu : récupère-le dans l\'accueil (✨ Esprits) avant de repartir avec lui', 5000); }
        else if (etat.departActif) espritDepartPerdu(etat.departActif.type);
      }
      break;
    }
    case 'pouvoir': effetPouvoir(m); break;
    case 'gel': { // ralenti par Givrette (glace) ou pris dans les ronces de Racine
      const fin = etat.temps + (+m.duree || 0), f = borner(+m.f || 1, 0.05, 1);
      if (moi && m.id === moi.id) { moi.gelJusqua = fin; moi.gelFacteur = f; annonceObjet(f < 0.2 ? '⛔ Tu es bloqué sur place !' : '🐌 Tu es ralenti !'); }
      effetsPouvoirs.geles.set(m.id, { fin, ronces: f < 0.2 });
      break;
    }
    case 'pousse': // bourrasque de Zephyr (vent)
      if (moi && m.id === moi.id && Array.isArray(m.v) && moi.ph === 'sol') { moi.vx = +m.v[0] || 0; moi.vy = +m.v[1] || 0; moi.vz = +m.v[2] || 0; moi.auSol = false; moi.sansChute = true; moi.accroupi = false; annonceObjet('💨 Tu es projeté !'); }
      break;
    case 'piege+': creerPiege(m.p); break;
    case 'piege-': retirerPiege(m); break;
    case 'buffFin': { // un coup de pouce qui s'arrête avant la fin (un joueur invisible vient de faire des dégâts)
      const b = effetsPouvoirs.buffs.get(m.id);
      effetsPouvoirs.buffs.delete(m.id);
      if (moi && m.id === moi.id) { moi.buff = null; if (b && b.invisible) annonceObjet('👀 Tu es de nouveau visible'); }
      break;
    }
    case 'defis': {
      const avant = etat.defis ? DEFIS_ENTRAINEMENT.filter(x => etat.defis[x.id] >= x.n).length : 0;
      etat.defis = m.d && typeof m.d === 'object' ? m.d : etat.defis;
      majDefisEntrainement();
      const apres = DEFIS_ENTRAINEMENT.filter(x => etat.defis[x.id] >= x.n).length;
      if (apres > avant) { son('niveau'); annonce(`✅ Défi réussi (${apres}/${DEFIS_ENTRAINEMENT.length})`, 2.5, '#7dff9a'); }
      break;
    }
    case 'mannequin': {
      explosionElimination(+m.x, +m.y, +m.z, '#ffd23f');
      if (moi && m.par === moi.id && etat.defis) { const d = DEFIS_ENTRAINEMENT[0]; annonceObjet(`🎯 Mannequin abattu ! (${Math.min(d.n, etat.defis.mannequins)}/${d.n})`); son('elimination', 0.6); }
      break;
    }
    case 'reapparition': {
      if (!moi) break;
      moi.x = +m.x; moi.y = +m.y; moi.z = +m.z; moi.vx = moi.vy = moi.vz = 0; moi.conso = null;
      if (etat.regles.reapparition) { moi.munitions = Math.max(moi.munitions, 90); moi.sansChute = true; moi.historique = []; if (moi.ph === 'chute' || moi.ph === 'planeur') moi.ph = 'sol'; } // Mêlée : on repart avec des munitions
      // Modes : sur une carte de mode, on regarde dans le bon sens, on attend « attente » secondes, puis on est protégé
      if (Number.isFinite(+m.ry)) moi.ry = +m.ry;
      moi.attenteJusqua = etat.temps + Math.max(0, Math.min(15, +m.attente || 0)); moi.videT = 0;
      if (+m.attente > 0) annonce(`💫 Tu réapparais dans ${Math.ceil(+m.attente)} s`, 2, '#9fe0ff'); else
      annonce('💫 Tu réapparais !', 2, '#9fe0ff');
      break;
    }
    case 'coffreX': {
      const c = etat.monde.coffres[m.id];
      if (c && !c.ouvert) {
        etat.monde.ouvrirCoffre(m.id); eclats(c.x, c.y + 0.8, c.z, '#ffd23f', c.dore ? 20 : 12, 5); sonLoin(c.dore ? 'coffreDore' : 'coffre', distCam(c.x, c.y, c.z) * 3);
        if (etat.mesCoffres.has('c' + m.id)) etat.stats.coffres++;
        for (let i = 0; i < (c.dore ? 60 : 30); i++) particules.ajouter({ x: c.x, y: c.y + 0.7, z: c.z, vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 4, vz: (Math.random() - 0.5) * 4, couleur: Math.random() < 0.5 ? '#ffd23f' : '#fff3b0', forme: 2, taille: 0.3, tailleFin: 0.05, vie: 1.2, additif: true, gravite: 5 });
      }
      break;
    }
    case 'tir': {
      if (moi && m.par === moi.id) break;
      if (!Array.isArray(m.o) || !Array.isArray(m.d)) break;
      trace(m.o, m.d, '#ffe9a0');
      flash(m.o[0], m.o[1], m.o[2], 0.7);
      if (distCam(m.o[0], m.o[1], m.o[2]) < 70) visuSon(m.o[0], m.o[2], m.par);
      particules.ajouter({ x: m.o[0], y: m.o[1], z: m.o[2], vy: 0.6, couleur: '#dddddd', taille: 0.25, tailleFin: 0.7, vie: 0.5, alpha: 0.4 });
      const def = OBJETS[m.a];
      if (def && def.son) sonLoin(def.son, distCam(m.o[0], m.o[1], m.o[2]));
      break;
    }
    case 'fin': recevoirFin(m); break;
    case 'retourSalon': retourSalon(); break;
    case 'chat': recevoirChat(m); break;
    case 'eclats': { // éclats d'esprit gagnés dans cette partie (comptés par l'hôte) : le jeu les envoie au serveur, qui les garde
      if (!moi) break;
      const n = Math.max(0, Math.min(9999, m.n | 0));
      if (n > (etat.eclatsGagnes | 0)) { const el = $('#eclats'); el.classList.remove('gagne'); void el.offsetWidth; el.classList.add('gagne'); }
      etat.eclatsGagnes = n;
      if (m.victoire) ajouterFil(`💠 Victoire : +${m.plus | 0} éclats d'esprit`, true);
      envoyerGainsEclats();
      break;
    }
    case 'pong': etat.ping = Math.round(performance.now() - (+m.c || 0)); break;
    case 'exclu': if (!etat.exclu) { etat.exclu = true; location.href = location.pathname + '?erreur=exclu'; } break;
    case 'reglesRequises': {
      etat.exclu = true;
      const code = encodeURIComponent($('#codeRejoindre').value.trim().toUpperCase().slice(0, 4));
      // l'hôte a des règles plus anciennes que les miennes : c'est lui qui doit recharger sa page
      location.href = location.pathname + '?erreur=' + ((+m.version || 0) < VERSION_REGLES ? 'reglesHote' : 'regles') + (code ? '&code=' + code : '');
      break;
    }
    case 'cargo': if (m.c && etat.monde) creerCargo(m.c); break;
    case 'cargoX': ouvrirCargoVisuel(m); break;
    case 'cargoSig': reclamerRecompenseCargo(m.id, m.sig); break;
    case 'ravito+':
      if (!m.r || !etat.monde) break;
      ajouterRavito(m.r);
      if (moi && moi.ph !== 'mort') { annonce('📦 Un ravitaillement arrive !', 2.5, '#d18bff'); son('ravito', 0.8); }
      break;
    case 'ravitoX': {
      const r = etat.ravitos.get(m.id);
      if (!r) break;
      r.ouvert = true;
      eclats(r.x, r.sol + 1, r.z, '#c44dff', 18, 6);
      for (let i = 0; i < 40; i++) particules.ajouter({ x: r.x, y: r.sol + 1, z: r.z, vx: (Math.random() - 0.5) * 6, vy: 2 + Math.random() * 5, vz: (Math.random() - 0.5) * 6, couleur: i % 2 ? '#c44dff' : '#ffe27a', forme: 2, taille: 0.35, tailleFin: 0.05, vie: 1.2, additif: true, gravite: 5 });
      sonLoin('coffreDore', distCam(r.x, r.sol, r.z) * 2);
      if (etat.mesCoffres.has('r' + m.id)) etat.stats.coffres++;
      scene.remove(r.mesh);
      etat.ravitos.delete(m.id);
      break;
    }
    case 'projectile':
      if (m.par === reseau.monId || !Array.isArray(m.o) || !Array.isArray(m.v)) break;
      lancerProjectile({ type: m.type, o: m.o, v: m.v, duree: +m.duree || 0, par: m.par, mien: false });
      if (m.type === 'roquette') sonLoin('roquette', distCam(m.o[0], m.o[1], m.o[2]));
      break;
    case 'boum':
      if (pouvoirDe(m.e)) explosionEsprit(+m.x, +m.y, +m.z, +m.r || 4, m.e); else explosionVisuelle(+m.x, +m.y, +m.z, +m.r || 4);
      visuSon(+m.x, +m.z, 'boum');
      break;
  }
}

function distCam(x, y, z) { return Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z); }

// ---------- Modes : l'invité vérifie que l'hôte a le droit de lancer un mode ou une carte réservés ----------
// L'hôte du staff demande au SERVEUR un « badge de partie », lié au code de SA partie (badgeDePartie, plus bas) ; il part
// dans le salon (champ bp de l'hôte). L'invité le fait vérifier par le serveur (route /api/staff/verifier) avec le code
// qu'il a LUI-MÊME tapé pour rejoindre : un badge recopié depuis le salon d'une autre partie ne marche donc pas (le badge
// staff tout court, lui, passe en clair dans chaque salon). Un hôte qui force un mode réservé depuis la console (sans être
// du staff) est refusé proprement, avec un message clair.
const verifHote = { cle: null, ok: null, attente: null };
const debutsVerifies = new WeakSet(); // (pas un champ du message : l'hôte pourrait l'écrire lui-même)
function verifierHote(salon) {
  const h = salon && Array.isArray(salon.joueurs) ? salon.joueurs.find(j => j && j.hote) : null;
  const ref = h && typeof h.ref === 'string' ? h.ref : null, bp = h && h.bp && typeof h.bp === 'object' ? h.bp : null;
  const badge = bp && typeof bp.badge === 'string' ? bp.badge.slice(0, 64) : null, exp = bp && Number.isInteger(bp.exp) ? bp.exp : null;
  const code = typeof reseau.code === 'string' ? reseau.code : null; // le code tapé par l'invité (pas celui que dit l'hôte)
  // pas de badge de partie, mais un badge staff : le serveur n'a pas (encore) répondu à l'hôte → « impossible de vérifier »
  if (!ref || !badge || !exp || !code || !URL_API) return Promise.resolve(h && typeof h.badge === 'string' && h.badge && URL_API ? null : false);
  const cle = [ref, badge, exp, code].join(':');
  if (verifHote.cle === cle && verifHote.ok !== null) return Promise.resolve(verifHote.ok);
  if (verifHote.cle === cle && verifHote.attente) return verifHote.attente;
  verifHote.cle = cle; verifHote.ok = null; verifHote.attente = null;
  const p = verifierStaff([{ ref, badge, exp, code }]).then(d => {
    const ok = !!(d && Array.isArray(d.staff) && d.staff.includes(ref));
    if (verifHote.cle === cle) { verifHote.ok = ok; verifHote.attente = null; }
    return ok;
  }).catch(() => { if (verifHote.cle === cle) verifHote.attente = null; return null; }); // null = serveur injoignable
  verifHote.attente = p;
  return p;
}
function debutAutorise(m) {
  if (reseau.estHote || debutsVerifies.has(m)) return true;
  const cle = cleReservee(m.options && m.options.mode, typeof m.carte === 'string' ? m.carte : null);
  if (!cle || accesOuvert(cle, { staff: false, ouverts: accesModes().ouverts })) return true; // pas réservé, ou ouvert à tous
  etat.fileHote = [];
  let fini = false;
  const conclure = (ok, pourquoi) => {
    const file = etat.fileHote || []; etat.fileHote = null;
    console.info('[modes] hôte :', pourquoi, '(' + cle + ')');
    if (ok !== true) { quitterPartieRefusee(ok === null ? 'modeReserveServeur' : 'modeReserve'); return; }
    debutsVerifies.add(m);
    recevoir(m);
    for (const x of file) recevoir(x);
  };
  const finir = ok => {
    if (fini) return;
    fini = true;
    if (ok === true) { conclure(true, 'badge staff vérifié par le serveur ✅'); return; }
    // l'admin vient peut-être d'ouvrir ce mode à tous (l'état du jeu n'est relu que toutes les 3 minutes) : avant de
    // refuser, on relit UNE fois /api/jeu (5 s au plus)
    const relu = URL_API ? Promise.race([chargerEtatJeu(), new Promise(r => setTimeout(() => r(null), 5000))]).catch(() => null) : Promise.resolve(null);
    relu.then(j => {
      const ouverts = j && Array.isArray(j.modes_ouverts) ? j.modes_ouverts.filter(c => typeof c === 'string') : [];
      if (ouverts.includes(cle)) conclure(true, 'ouvert à tous par l\'espace admin ✅');
      else conclure(ok, ok === null ? 'serveur injoignable' : 'refusé ❌');
    });
  };
  verifierHote(etat.salon).then(finir);
  setTimeout(() => finir(null), 8000);
  return false;
}
// Modes : badge de partie de l'hôte du staff (voir verifierHote) : demandé au serveur pour le code de la partie en cours,
// envoyé dans le salon par js/hote.js (diffuserSalon) ; rien du tout pour un hôte qui n'est pas du staff, ou en solo
const badgePartie = { code: null, exp: 0, badge: null, demande: null };
function badgeDePartie() {
  const code = reseau.estHote && typeof reseau.code === 'string' ? reseau.code : null;
  if (!code || !URL_API || !accesModes().staff) return null;
  if (badgePartie.code === code && badgePartie.badge) return { exp: badgePartie.exp, badge: badgePartie.badge };
  if (badgePartie.demande !== code) {
    badgePartie.demande = code;
    verifierStaff([{ demande: 'partie', code }]).then(d => {
      const p = d && d.partie;
      if (!p || p.code !== code || typeof p.badge !== 'string' || !Number.isInteger(p.exp)) return; // le serveur ne le donne pas
      Object.assign(badgePartie, { code, exp: p.exp, badge: p.badge });
      if (hote && reseau.code === code) hote.diffuserSalon();
    }).catch(() => { setTimeout(() => { if (badgePartie.demande === code && badgePartie.code !== code) badgePartie.demande = null; }, 15000); }); // injoignable : on redemandera
  }
  return null;
}
function quitterPartieRefusee(code) {
  etat.exclu = true;
  try { reseau.fermer(); } catch (e) { /* rien */ }
  location.href = location.pathname + '?erreur=' + code;
}
// Ce que ce joueur a le droit de lancer : tout s'il est du staff (badge donné par le serveur à un compte lié au staff),
// sinon les modes et cartes que l'espace admin a ouverts à tous (modes_ouverts, dans l'état public du jeu)
function accesModes() {
  const b = etatBoite(), j = etatServeurJeu();
  const ouverts = j && Array.isArray(j.modes_ouverts) ? j.modes_ouverts.filter(c => typeof c === 'string' && c.length < 40).slice(0, 60) : [];
  return { staff: !!(b && b.staff && b.staff.badge), ouverts };
}
// Ce que reçoivent les crochets « client » d'un mode (js/modes.js)
const ctxMode = () => ({ THREE, scene, etat, monde: etat.monde, annonce, banniere, son, particules, ajouterFil, envoyer: m => reseau.versHote(m) });
function recevoirEtatMode(m) {
  etat.modeEtat = { scores: Array.isArray(m.scores) ? m.scores.map(v => v | 0) : null, fin: +m.fin || 0, prolongation: !!m.prolongation, p: m.p || null };
  if (etat.module) appeler(etat.module, 'client', 'message', ctxMode(), m);
}

function debutPartie(m) {
  // Tournois (correctif du 29 déc.) : l'écran de fin de la manche d'avant ne reste jamais par-dessus la nouvelle partie
  $('#fin').classList.add('cache');
  // Modes : la carte de la partie (l'île, ou la carte d'un mode) ; une carte que ce jeu ne connaît pas = partie refusée
  const idCarte = typeof m.carte === 'string' ? m.carte : 'ile';
  const fiche = ficheCarte(idCarte);
  if (fiche.id !== idCarte) { console.warn('[modes] carte inconnue ou pas prête dans ce jeu :', idCarte); quitterPartieRefusee('carteDifferente'); return; }
  preparerMonde(idCarte === 'ile' ? (Number.isInteger(m.ile) ? m.ile : m.graine) : fiche.graine, fiche.id);
  etat.signature = null;
  if (idCarte !== 'ile') {
    // la même carte que l'hôte, au centimètre près (empreinte de js/cartes.js, calculée sur la carte neuve)
    etat.signature = reseau.estHote ? m.sig : signatureCarte(etat.monde);
    if (!reseau.estHote && m.sig && etat.signature !== m.sig) { console.warn('[modes] empreinte différente de celle de l\'hôte :', etat.signature, m.sig); quitterPartieRefusee('carteDifferente'); return; }
  }
  etat.mondeNeuf = false; // la partie va abîmer l'île (arbres coupés, coffres ouverts) : la suivante en refera une neuve
  // Nouvel An 2027 : le décor « de partie » (le même pour toutes les qualités : rien qui cache un joueur chez les uns et
  // pas chez les autres ; pas de stand de jus) ; aucune collision, aucun tirage de l'île ; jamais sur une carte de mode
  retirerDecorNouvelAn();
  if (nouvelAnActif()) appliquerDecorNouvelAn({ scene, monde: etat.monde, qualite: reglages.qualite, partie: true });
  etat.options = m.options || {};
  envoyerGainsEclats(true); // les éclats de la partie d'avant qui ne sont pas encore partis (avant de changer de partie)
  etat.partieId = typeof m.partieId === 'string' ? m.partieId : null;
  if (etat.tournoi && reseau.estHote && etat.partieId) salleTournoi(etat.tournoi, 'en_jeu', etat.partieId); // Tournois : le serveur note la partie de la manche
  etat.eclatsGagnes = 0; etat.eclatsCredites = 0; etat.eclatsPlafondDit = false; etat.departActif = null; chargerSoldeEclats();
  // Cargaison : l'hôte demande au serveur s'il y a un événement en cours (le serveur choisit l'esprit et la récompense)
  if (reseau.estHote && hote && etat.partieId && !etat.options.entrainement && idCarte === 'ile' && !etat.tournoi) { // Modes : seulement sur l'île ; Tournois : pas pendant un match
    const humains = (m.joueurs || []).filter(j => !j.bot && !j.mannequin).length;
    demanderCargaison({ partie_id: etat.partieId, nb_joueurs: humains })
      .then(d => { if (d && d.cargaison && hote) hote.programmerCargaison(d.cargaison); })
      .catch(() => { /* pas de serveur : pas de cargaison */ });
  }
  etat.kills = new Map(); etat.classement = []; etat.premierSang = false; etat.repere = null; etat.secousse = 0;
  etat.stats = { tirs: 0, touches: 0, tete: 0, constr: 0, coffres: 0, distance: 0, soins: 0, emotes: 0, rebonds: 0 };
  etat.mesCoffres = new Set();
  etat.passagesVus = new Set();
  etat.tuto = profil.stats.parties < 2 ? { t: 6, vus: new Set() } : null;
  soirActuel = -1;
  etat.dirigeable = m.dirigeable; etat.zone = m.zone;
  etat.temps = 0; etat.fini = false; etat.spectate = null; etat.etapeZone = -1; etat.retrecit = false;
  etat.enAttente.clear();
  etat.infos.clear();
  // d'abord tout le monde (pour connaître mon équipe), puis les modèles des autres
  for (const j of m.joueurs) etat.infos.set(j.id, { ...j, pv: 100, b: 0, vivant: true });
  for (const j of m.joueurs) if (j.id !== reseau.monId) creerAutre(j);
  etat.vivants = m.joueurs.length;
  for (const b of m.butins) ajouterButin(b);
  for (const sa of m.esprits || []) ajouterSanctuaire(sa);
  const info = etat.infos.get(reseau.monId);
  etat.moi = nouveauMoiHabille(info || { id: reseau.monId, nom: '?', couleur: '#fff' });
  if (!info) { etat.moi.ph = 'mort'; etat.moi.spectateurSeulement = true; }
  etat.moi.mats = Math.min(999, etat.options.matsDepart | 0);
  etat.regles = MODES[modeValide(etat.options.mode)];
  // Modes : module du mode (null pour les modes d'avant), équipes et scores
  etat.module = moduleDe(etat.options.mode);
  etat.equipes = m.equipes | 0;
  etat.modeEtat = { scores: Array.isArray(m.scores) ? m.scores.map(v => v | 0) : null, fin: etat.regles.duree || 0, prolongation: false, p: null };
  // objets donnés par le mode (un fusil en Mêlée, un fusil de précision en Tireurs d’élite ; Modes : avec qte, des soins)
  if (info) for (const it of etat.regles.depart || []) {
    const o = OBJETS[it.objet], place = etat.moi.inv.indexOf(null, 1);
    if (!o || place < 0) continue;
    if (o.type !== 'arme' && it.qte) { etat.moi.inv[place] = { objet: it.objet, rarete: it.rarete | 0, qte: it.qte | 0 }; continue; } // Modes
    etat.moi.inv[place] = { objet: it.objet, rarete: it.rarete | 0, mun: o.chargeur }; etat.moi.munitions = Math.max(etat.moi.munitions, o.chargeur > 5 ? 90 : 20);
  }
  jouerMusique('dirigeable');
  const auSol = !etat.dirigeable; // Modes : carte « au sol » : chacun démarre sur sa place d'apparition
  if (auSol) {
    if (info && Number.isFinite(+info.x)) { etat.moi.x = +info.x; etat.moi.y = +info.y; etat.moi.z = +info.z; etat.moi.ry = +info.ry || 0; }
    etat.moi.ph = info ? 'sol' : 'mort'; etat.moi.sansChute = true;
  } else {
    const p = posDirigeable(etat.dirigeable, 0);
    etat.moi.ry = Math.atan2(-(etat.dirigeable.bx - etat.dirigeable.ax), -(etat.dirigeable.bz - etat.dirigeable.az));
    etat.moi.x = p.x; etat.moi.y = p.y; etat.moi.z = p.z;
  }
  etat.meshZone.visible = true;
  etat.meshDirigeable.visible = !auSol;
  $('#mortPanneau').classList.add('cache');
  $('#spectateur').classList.add('cache');
  $('#fil').innerHTML = '';
  afficherEcran('jeu');
  construireBarreObjets();
  if (auSol) annonce('⚔️ C\'est parti !', 3); else // Modes
  annonce(tactile ? 'Touche ⤴ pour sauter !' : 'Appuie sur ESPACE pour sauter !', 4);
  const regles = etat.regles;
  const equipe = regles.taille > 1 || etat.equipes > 1 ? ' · tes coéquipiers ont un losange vert ◆' : '';
  const centre = etat.options.entrainement && idCarte === 'ile' ? ' · mannequins et esprits au centre de l\'île' : '';
  // Modes : sur une carte de mode, son nom ; par équipes, la tienne
  const surCarte = idCarte !== 'ile' ? ` · 🗺️ ${fiche.nom}` : '';
  const monEquipe = etat.equipes > 1 && etat.moi.equipe && regles.nomsEquipes ? ` · tu es chez les ${regles.nomsEquipes[etat.moi.equipe - 1]}` : '';
  setTimeout(() => banniere(`${regles.icone} ${regles.nom.toUpperCase()}`, regles.regle + equipe + centre + surCarte + monEquipe), 1500);
  if (etat.module) appeler(etat.module, 'client', 'debut', ctxMode(), m); // Modes
  // programme du jour : on rappelle l'événement en cours au début de la partie
  const evt = etat.options.entrainement ? null : evenementEnCours();
  if (evt && (evt.type !== 'mode' || evt.mode === etat.options.mode)) setTimeout(() => ajouterFil(`${evt.icone} Événement du jour : <b>${echapper(evt.nom)}</b> · ${echapper(evt.texte)}`, true), 5000);
  etat.defis = etat.options.entrainement ? Object.fromEntries(DEFIS_ENTRAINEMENT.map(x => [x.id, 0])) : null;
  majDefisEntrainement();
}

function recevoirSnap(m) {
  if (!reseau.estHote) {
    const ecart = m.tm - etat.temps;
    if (Math.abs(ecart) > 1) etat.temps = m.tm; else etat.temps += ecart * 0.1;
  }
  for (const e of m.j) {
    const [id, x, y, z, ry, rx, f, a, ph, em] = e;
    if (etat.moi && id === etat.moi.id) continue;
    const o = etat.autres.get(id);
    if (!o || !o.vivant) continue;
    if (!o.cible) { o.x = x; o.y = y; o.z = z; o.ry = ry; }
    o.cible = { x, y, z, ry, rx, f, a, ph, em: em || '' };
  }
}

// Mêlée : quelqu’un est éliminé mais reste en jeu (il réapparaît). Le tireur marque un point.
// Krakou, Dunou : chaque élimination donne des matériaux
function matsElimination() {
  const moi = etat.moi, n = don(moi.esprit, 'killMats', 0);
  if (n && moi.ph !== 'mort') { moi.mats = Math.min(999, moi.mats + n); annonceObjet(`+${n} 🪵`); }
}
function recevoirFrag(m) {
  if (m.k) etat.kills.set(m.k, m.kills || 0);
  if (Array.isArray(m.scores) && etat.modeEtat) etat.modeEtat.scores = m.scores.map(v => v | 0); // Modes : points d'équipe
  const inf = etat.infos.get(m.v), moi = etat.moi;
  if (Number.isFinite(+m.x) && distCam(+m.x, +m.y, +m.z) < 120) explosionElimination(+m.x, +m.y, +m.z, inf ? inf.couleur : '#ffffff');
  const v = `<b style="color:${echapper(inf ? inf.couleur : '#fff')}">${echapper(nomDe(m.v))}</b>`;
  let texte;
  if (m.k) {
    const ki = etat.infos.get(m.k), ic = OBJETS[m.a] ? OBJETS[m.a].icone : '💥';
    const compte = etat.equipes > 1 && etat.modeEtat && etat.modeEtat.scores ? `${etat.modeEtat.scores[1] | 0} – ${etat.modeEtat.scores[2] | 0}` : `${m.kills | 0}/${etat.options.objectif | 0}`; // Modes
    texte = `<b style="color:${echapper(ki ? ki.couleur : '#fff')}">${echapper(nomDe(m.k))}</b> ${ic} ${v} <small>(${compte})</small>`;
  } else texte = m.a === 'zone' ? `${v} a été avalé par la zone 🌀` : `${v} est éliminé`;
  ajouterFil(texte, moi && (m.k === moi.id || m.v === moi.id));
  if (!moi) return;
  if (m.k === moi.id) {
    moi.kills++; matsElimination();
    son('elimination');
    const reste = (etat.options.objectif | 0) - moi.kills;
    if (etat.equipes > 1 && etat.regles.nomsEquipes && moi.equipe) banniere('💀 ÉLIMINATION', `${nomDe(m.v)} · +1 point pour les ${etat.regles.nomsEquipes[moi.equipe - 1]}`); else // Modes
    banniere('💀 ÉLIMINATION', `${nomDe(m.v)} · ${moi.kills} / ${etat.options.objectif | 0}${reste === 1 ? ' · plus qu’une !' : ''}`);
  }
  if (m.v === moi.id) { moi.conso = null; moi.export = null; moi.buff = null; son('aie', 0.8); annonce(m.k ? `💀 Éliminé par ${nomDe(m.k)}` : '💀 Éliminé', 2, '#ff7b7b'); }
}

function recevoirElim(m) {
  etat.vivants = m.vivants;
  if (m.k) etat.kills.set(m.k, m.kills || 0);
  etat.classement.push({ id: m.v, place: m.place });
  const premier = !!m.k && !etat.premierSang;
  if (premier) etat.premierSang = true;
  const inf = etat.infos.get(m.v); if (inf) inf.vivant = false;
  const o = etat.autres.get(m.v);
  if (o) { o.vivant = false; o.modele.visible = false; explosionElimination(o.x, o.y, o.z, o.couleur); }
  effetsPouvoirs.buffs.delete(m.v);
  const moi = etat.moi;
  // Fil des éliminations
  let texte;
  const v = `<b style="color:${echapper(inf ? inf.couleur : '#fff')}">${echapper(nomDe(m.v))}</b>`;
  if (m.k) {
    const ki = etat.infos.get(m.k);
    const ic = OBJETS[m.a] ? OBJETS[m.a].icone : '💥';
    texte = `<b style="color:${echapper(ki ? ki.couleur : '#fff')}">${echapper(nomDe(m.k))}</b> ${ic} ${v}${m.dist > 4 ? ` <small>(${m.dist | 0} m)</small>` : ''}`;
  } else if (m.a === 'zone') texte = `${v} a été avalé par la zone 🌀`;
  else if (m.a === 'chute') texte = `${v} est tombé de trop haut 🪂`;
  else if (m.a === 'deconnexion') texte = `${v} s'est déconnecté 🔌`;
  else texte = `${v} est éliminé`;
  ajouterFil(texte, moi && (m.k === moi.id || m.v === moi.id));
  if (!moi) return;
  if (m.k === moi.id) {
    moi.kills++; matsElimination();
    son('elimination');
    // séries d'éliminations
    moi.killsT = (moi.killsT || []).filter(t => etat.temps - t < 8);
    moi.killsT.push(etat.temps);
    const n = moi.killsT.length;
    let titre = premier ? '🩸 PREMIER SANG' : '💀 ÉLIMINATION';
    if (n === 2) titre = '⚡ DOUBLE ÉLIMINATION'; else if (n === 3) titre = '🔥 TRIPLE ÉLIMINATION'; else if (n >= 4) titre = '💥 MÉGA ÉLIMINATION';
    if (n >= 2) setTimeout(() => son('serie'), 150);
    const bonus = moi.kills === 5 ? ' · Tu es en feu ! 🔥' : moi.kills === 10 ? ' · Inarrêtable ! 👑' : '';
    banniere(titre, `${nomDe(m.v)} · ${moi.kills} au total${bonus}`);
  } else if (premier && moi.ph !== 'mort') annonce(`🩸 Premier sang : ${nomDe(m.k)}`, 2.5, '#ff7b7b');
  if (m.v === moi.id && moi.ph !== 'mort') mourir(m);
  else if (m.vivants > 1 && moi.ph !== 'mort' && m.vivants <= 5) annonce(`Plus que ${m.vivants} joueurs !`, 2, '#ffffff');
  if (etat.spectate === m.v) setTimeout(() => changerSpectateur(m.k), 1500);
}

function mourir(m) {
  const moi = etat.moi;
  envoyerGainsEclats(true);
  moi.ph = 'mort'; moi.place = m.place; moi.pv = 0; moi.tempsSurvie = etat.temps; moi.accroupi = false;
  reglerVent(0);
  moi.construction = null; moi.conso = null; moi.buff = null; moi.export = null;
  moi.modele.visible = false;
  moi.emote = null;
  son('mort');
  explosionElimination(moi.x, moi.y, moi.z, moi.couleur);
  // On lâche tout son inventaire
  const objets = moi.inv.slice(1).filter(Boolean).map(it => ({ objet: it.objet, rarete: it.rarete, qte: it.qte || 0, mun: it.mun || 0 }));
  if (moi.munitions > 0) objets.push({ objet: 'munitions', qte: moi.munitions });
  if (moi.mats > 0) objets.push({ objet: 'materiaux', qte: moi.mats });
  if (objets.length) reseau.versHote({ t: 'jeter', objets, x: moi.x, y: moi.y, z: moi.z });
  moi.inv = [{ objet: 'pioche', rarete: 0 }, null, null, null, null, null];
  moi.slot = 0; moi.munitions = 0; moi.mats = 0;
  construireBarreObjets();
  const par = m.k ? `par <b>${echapper(nomDe(m.k))}</b>` : (m.a === 'zone' ? 'par la zone' : m.a === 'chute' ? 'par une chute' : '');
  const p = $('#mortPanneau');
  const gain = donnerRecompense(m.place, false);
  p.innerHTML = `<b class="gros">ÉLIMINÉ</b>${par} · Top <b>#${m.place}</b> · ${moi.kills} élimination${moi.kills > 1 ? 's' : ''}
    <div class="gain">${gain}</div>
    <small>${tactile ? 'Touche l\'écran' : 'Clique'} pour changer de joueur à regarder</small><br><button class="petit rouge" id="btnQuitterMort">Retour au menu</button>`;
  p.classList.remove('cache');
  $('#btnQuitterMort').onclick = quitter;
  document.exitPointerLock?.();
  setTimeout(() => changerSpectateur(m.k), 1200);
}

function changerSpectateur(prefere) {
  const moi = etat.moi;
  if (!moi || moi.ph !== 'mort') return;
  const vivants = [...etat.autres.values()].filter(a => a.vivant && a.cible);
  if (!vivants.length) { etat.spectate = null; $('#spectateur').classList.add('cache'); return; }
  let cible = vivants.find(a => a.id === prefere);
  if (!cible && !etat.spectate) cible = vivants.find(a => coequipier(a.id));
  if (!cible) {
    const i = vivants.findIndex(a => a.id === etat.spectate);
    cible = vivants[(i + 1) % vivants.length];
  }
  etat.spectate = cible.id;
  const s = $('#spectateur');
  s.innerHTML = `👁️ Tu regardes <b>${echapper(nomDe(cible.id))}</b>`;
  s.classList.remove('cache');
}

function recevoirFin(m) {
  setTimeout(() => envoyerGainsEclats(true), 400); // les éclats de la partie (et ceux de la victoire) partent au serveur
  etat.fini = true;
  const moi = etat.moi;
  const gagnants = Array.isArray(m.gagnants) ? m.gagnants : (m.gagnant ? [m.gagnant] : []);
  const gagne = moi && (m.gagnant === moi.id || gagnants.includes(moi.id) || (moi.equipe && m.equipe === moi.equipe));
  for (const id of gagnants) if (!etat.classement.some(c => c.id === id)) etat.classement.push({ id, place: 1 });
  if (m.equipes) for (const [id, i] of etat.infos) if (i && !etat.classement.some(c => c.id === id)) etat.classement.push({ id, place: i.equipe === m.equipe ? 1 : 2 }); // Modes : l'équipe battue = 2e
  if (gagne) {
    son('victoire'); annonce(m.equipes ? '🏆 VICTOIRE ! 🏆' : '🏆 TOP 1 ! 🏆', 3, '#ffd23f'); // Modes : victoire d'équipe
    if (moi.ph !== 'mort') moi.emote = 'victoire';
    feuxArtifice(moi.x, moi.y, moi.z);
    for (let i = 0; i < 60; i++) particules.ajouter({ x: moi.x, y: moi.y + 2, z: moi.z, vx: (Math.random() - 0.5) * 10, vy: 4 + Math.random() * 8, vz: (Math.random() - 0.5) * 10, couleur: ['#ffd23f', '#ff5d8f', '#4fd1ff', '#7dff9a'][i % 4], forme: 2, taille: 0.45, tailleFin: 0.2, vie: 2.2, additif: true, gravite: 6 });
  }
  // Mêlée : la place = le rang au nombre d’éliminations
  const placeMelee = m.melee && moi ? 1 + [...etat.kills].filter(([id, n]) => id !== moi.id && n > moi.kills).length : 0;
  const placeEquipe = m.equipes && moi ? (gagne ? 1 : 2) : 0; // Modes : par équipes, 1re ou 2e place
  if (gagne && moi.esprit && !moi.esprit.choisi && !etat.options.entrainement && !moi.exportVictoire && (moi.exports | 0) < EXPORT.parPartie) { moi.exportVictoire = true; envoyerExport(moi.esprit.type, true); }
  // Tournois : le résultat de la manche part au serveur (les DEUX joueurs l'envoient ; le serveur compare et décide)
  if (etat.tournoi && etat.tournoi.manche && moi) {
    const advId = [...etat.infos.keys()].find(id => id !== moi.id);
    finDeManche({ match: etat.tournoi.id, manche: etat.tournoi.manche.numero, essai: etat.tournoi.manche.essai, partie_id: etat.partieId,
      issue: m.egalite ? 'egalite' : gagne ? 'gagne' : 'perdu', fin: m.melee ? 'objectif' : m.temps ? 'temps' : 'adversaire_parti',
      mes_kills: moi.kills | 0, ses_kills: advId ? etat.kills.get(advId) | 0 : 0 });
  }
  const gainHtml = moi && !moi.recompense ? donnerRecompense(gagne ? 1 : placeEquipe || placeMelee || moi.place || etat.vivants, gagne, !!m.equipes) : (moi && moi.gainHtml) || ''; // Modes : par équipes
  // Modes : la phrase de fin du mode (« Les Bleus gagnent 40 à 33 ! »)
  const texteMode = m.equipes && etat.module ? appeler(etat.module, 'client', 'texteFin', ctxMode(), m) : null;
  const idFin = etat.partieId; // Tournois : la manche suivante peut repartir (même salle) avant ce délai : pas d'écran de fin par-dessus
  setTimeout(() => {
    if (etat.tournoi && (etat.partieId !== idFin || !etat.fini)) return;
    if (etat.ecran !== 'jeu') return; // Tournois (correctif du 29 déc.) : déjà reparti (manche suivante, menu, salon) : pas d'écran de fin par-dessus
    document.exitPointerLock?.();
    $('#finTitre').innerHTML = m.equipes ? (m.nul ? 'MATCH<span>NUL</span>' : gagne ? 'VICTOIRE<span>D\'ÉQUIPE</span>' : 'DÉFAITE<span>DE TON ÉQUIPE</span>') // Modes
      : m.entrainement ? (gagne ? 'ENTRAÎNEMENT<span>RÉUSSI</span>' : 'ENTRAÎNEMENT<span>TERMINÉ</span>')
      : m.melee ? (gagne ? 'MÊLÉE<span>GAGNÉE</span>' : 'MÊLÉE<span>TERMINÉE</span>')
      : gagne ? 'TOP 1 !<span>CHAMPION</span>' : (m.nom ? 'PARTIE<span>TERMINÉE</span>' : 'MATCH<span>NUL</span>');
    $('#finImage')?.classList.toggle('cache', !gagne || !!m.entrainement); // illustration de victoire (podium)
    const duo = m.equipe && gagnants.length > 1;
    $('#finTexte').innerHTML = m.equipes ? echapper(typeof texteMode === 'string' ? texteMode : m.nul ? 'Match nul !' : 'Partie terminée.') + (gagne ? ' 🎉' : '') // Modes
      : m.entrainement ? (gagne ? 'Tu as réussi les 3 défis. Prêt pour une vraie partie ! 🎉' : `<b>${echapper(m.nom || '?')}</b> a fini les défis en premier.`)
      : m.melee ? (gagne ? `Tu es le premier à ${m.kills} éliminations. Bravo ! 🎉` : `<b>${echapper(m.nom || '?')}</b> est le premier à ${m.kills} éliminations.`)
      : gagne ? (duo ? 'Ton équipe est la dernière debout. Bravo ! 🎉' : 'Tu es le dernier debout sur l\'île. Bravo ! 🎉')
      : m.nom ? `<b>${echapper(m.nom)}</b> remporte la partie avec ${m.kills} élimination${m.kills > 1 ? 's' : ''}.` : 'Personne n\'a survécu…';
    const place = gagne ? 1 : (moi ? placeEquipe || placeMelee || moi.place || '?' : '?');
    $('#finStats').innerHTML = moi ? `<div><b>#${place}</b>place</div><div><b>${moi.kills}</b>élimination${moi.kills > 1 ? 's' : ''}</div><div><b>${Math.round(moi.degats)}</b>dégâts</div>` : '';
    afficherDetailsFin();
    // formulaire « TON AVIS COMPTE ! » remis à zéro pour cette partie
    if ($('#avis').parentElement !== $('#fin .boite')) $('#fin .boite').insertBefore($('#avis'), $('#btnRejouer'));
    preparerAvis({ partie_id: etat.partieId, origine: 'fin', plateforme: tactile ? 'tactile' : 'pc', categorie: 'idee' });
    $('#finPieces').innerHTML = gainHtml;
    $('#finPieces').classList.toggle('cache', !gainHtml);
    if (gagne) confettis();
    $('#btnRejouer').classList.toggle('cache', !reseau.estHote);
    $('#btnRejouer').textContent = reseau.code ? '🔁 Retour au salon' : '🔁 Rejouer tout de suite';
    $('#finAttente').classList.toggle('cache', reseau.estHote);
    if (etat.tournoi) { // Tournois : pas de « Rejouer » (la manche suivante repart toute seule) ; retour à la page Tournois
      $('#btnRejouer').classList.add('cache'); $('#finAttente').classList.add('cache');
      $('#btnQuitterFin').textContent = '⚔️ Retour aux tournois';
      if (m.egalite) $('#finTexte').textContent = '⏱️ Temps écoulé : égalité parfaite.';
      else if (m.temps) {
        $('#finTitre').innerHTML = gagne ? 'MANCHE<span>GAGNÉE</span>' : 'MANCHE<span>PERDUE</span>';
        $('#finTexte').innerHTML = gagne ? `⏱️ Temps écoulé : tu as le plus d'éliminations (${m.kills}). Bravo ! 🎉` : `⏱️ Temps écoulé : <b>${echapper(m.nom || '?')}</b> a plus d'éliminations (${m.kills}).`;
      } else if (!m.melee && gagne) {
        $('#finTitre').innerHTML = 'MANCHE<span>GAGNÉE</span>';
        $('#finTexte').textContent = '🏳️ Ton adversaire a quitté le match : la manche est pour toi !';
      }
    }
    $('#fin').classList.remove('cache');
  }, gagne ? 2500 : 1500);
}

// Pièces gagnées (une seule fois par partie)
function donnerRecompense(place, gagne, equipes = false) {
  const moi = etat.moi;
  if (!moi || moi.recompense || moi.spectateurSeulement) return (moi && moi.gainHtml) || '';
  moi.recompense = true;
  // Modes : par équipes (Rouges contre Bleus), la 2e place = l'équipe battue (ou un match nul) : pas de bonus de place
  // (ni « Top 3 », ni XP de place, ni défi « Finis dans le top… ») ; la place vraie part quand même au serveur
  const placeBonus = equipes && !gagne ? 0 : place;
  const r = etat.options.entrainement ? { details: [[gagne ? '🎯 Entraînement réussi' : '🎯 Entraînement', gagne ? 60 : 20]], total: gagne ? 60 : 20 }
    : recompense({ kills: Math.min(moi.kills, etat.regles.plafondKills || Infinity), place: placeBonus, nbJoueurs: etat.infos.size, gagne, degats: moi.degats }); // Modes : plafond d'éliminations payées
  if (equipes && gagne) r.details = r.details.map(d => (d[0] === 'TOP 1 !' ? ['🏆 Victoire d\'équipe', d[1]] : d)); // Modes
  // bonus de pièces lancé depuis l'espace admin (ex. week-end double pièces)
  const bonusAdmin = bonusActif();
  if (bonusAdmin) {
    const extra = Math.round(r.total * (bonusAdmin.multiplicateur - 1));
    if (extra > 0) { r.details.push([`⚡ ${bonusAdmin.texte} (${texteMultiplicateur(bonusAdmin.multiplicateur)})`, extra]); r.total += extra; }
  }
  profil.pieces += r.total;
  const survie = Math.round(etat.temps);
  const st = etat.stats;
  profil.stats.parties++;
  profil.stats.kills += moi.kills;
  profil.stats.tirs += st.tirs; profil.stats.touches += st.touches; profil.stats.temps += survie; profil.stats.degats += Math.round(moi.degats);
  if (gagne) profil.stats.victoires++;
  // défis du jour
  const finis = avancerDefis(profil, { kills: moi.kills, coffres: st.coffres, constr: st.constr, degats: moi.degats, place: placeBonus, survie, emotes: st.emotes, distance: Math.round(st.distance), soins: st.soins, rebonds: st.rebonds, tete: st.tete, parties: 1 }); // Modes : placeBonus
  const details = r.details.slice();
  for (const d of finis) details.push(['✅ Défi : ' + texteDefi(d), RECOMPENSE_DEFI.pieces]);
  // XP et niveaux
  // programme du jour : « mode vedette » = l'XP de la partie compte double dans ce mode pendant l'événement
  const vedette = etat.options.entrainement ? null : evenementEnCours('mode');
  const xpDouble = !!vedette && vedette.mode === (etat.options.mode || 'solo');
  // bonus d'XP lancé depuis l'espace admin : avec le mode vedette, le plus fort des deux compte (pas les deux)
  const bonusXp = bonusEnCours('xp'), multXp = Math.max(xpDouble ? 2 : 1, bonusXp ? bonusXp.multiplicateur : 1);
  const xp = Math.round(xpPartie({ kills: moi.kills, place: placeBonus, nbJoueurs: etat.infos.size, gagne, degats: moi.degats, survie }) * multXp) + finis.length * RECOMPENSE_DEFI.xp; // Modes : placeBonus
  const niveaux = ajouterXP(profil, xp);
  for (const n of niveaux) details.push([`⭐ Niveau ${n.niveau} atteint`, n.pieces]);
  // Modes : « carte » = où la partie s'est jouée (l'île, ou la carte du mode) : le serveur compte les parties par carte et
  // règle son anti-triche (plus d'éliminations par minute sur une petite carte) ; un ancien serveur ignore ce champ
  const idPartie = etat.partieId; // Passe : l'XP de passe de CETTE partie (calculée par le serveur) s'affiche sur l'écran de fin
  signalerPartie({ partie_id: etat.partieId, mode: etat.options.mode || 'solo', nb_joueurs: etat.infos.size, place, kills: moi.kills, duree: survie, carte: etat.monde ? etat.monde.carte || 'ile' : undefined })
    .then(() => apresPartiePasse(idPartie)).catch(() => {});
  const avantRecords = { survie: profil.records.survie, place: profil.records.place }; // Modes
  let records = enregistrerPartie(profil, { place, nb: etat.infos.size, kills: moi.kills, degats: moi.degats, survie, gagne, mode: etat.options.mode || 'solo' });
  // Modes : dans un nouveau mode où l'on réapparaît, « survivre » ne veut rien dire (pas de record de survie) ; par équipes,
  // la 2e place de l'équipe battue n'est pas un record de place
  if (etat.module && etat.regles.reapparition) { profil.records.survie = avantRecords.survie; records = records.filter(t => t !== 'temps de survie'); }
  if (equipes && !gagne) { profil.records.place = avantRecords.place; records = records.filter(t => t !== 'meilleure place'); }
  sauverProfil(profil);
  menus.majPieces();
  synchroniserProfil(true);
  if (niveaux.length) { setTimeout(() => { son('niveau'); toast(`⭐ Niveau ${profil.niveau} ! +${niveaux.reduce((a, n) => a + n.pieces, 0)} 🪙`, 4000); }, 900); }
  const total = details.reduce((a, d) => a + d[1], 0);
  const pct = Math.round(profil.xp / xpPourNiveau(profil.niveau) * 100);
  moi.gainHtml = details.map(([t, v], i) => `<div class="ligne" style="animation-delay:${i * 0.12}s"><span>${echapper(t)}</span><span>+${v} 🪙</span></div>`).join('')
    + `<div class="total"><span>Total</span><span>+${total} 🪙</span></div>`
    + `<div class="xp"><span>+${xp} XP${multXp > 1 ? ` (${texteMultiplicateur(multXp)}, ${bonusXp && bonusXp.multiplicateur >= multXp ? '⭐ ' + echapper(bonusXp.texte) : 'mode vedette 🎯'})` : ''} · Niveau <b>${profil.niveau}</b></span><div class="barre-xp"><i style="width:${pct}%"></i></div></div>`
    + (records.length ? `<div class="record">🏅 Nouveau record : ${records.map(echapper).join(', ')} !</div>` : '');
  return moi.gainHtml;
}

// Détails de fin : classement complet + statistiques de la partie
function afficherDetailsFin() {
  const moi = etat.moi;
  const st = etat.stats;
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const precision = st.tirs ? Math.round(st.touches / st.tirs * 100) : 0;
  $('#finDetails').innerHTML = moi && !moi.spectateurSeulement ? [
    ['🎯', precision + ' %', 'précision'], ['🔫', st.tirs, 'tirs'], ['🧱', st.constr, 'constructions'],
    ['✨', st.coffres, 'coffres'], ['👟', Math.round(st.distance) + ' m', 'parcourus'], ['⏱️', mmss(moi.tempsSurvie ?? etat.temps), 'de survie'],
  ].map(([i, v, t]) => `<div><span>${i}</span><b>${v}</b>${t}</div>`).join('') : '';
  const lignes = etat.classement.slice().sort((a, b) => a.place - b.place || (etat.equipes ? (etat.kills.get(b.id) || 0) - (etat.kills.get(a.id) || 0) : 0)).slice(0, 12); // Modes : par équipes, le plus d'éliminations d'abord
  $('#finClassement').innerHTML = lignes.length ? `<table>${lignes.map(c => {
    const i = etat.infos.get(c.id) || {};
    const signal = URL_API && i.ref && !i.bot && c.id !== reseau.monId ? `<button class="signaler" data-id="${echapper(c.id)}" title="Signaler ce joueur">🚩</button>` : '';
    return `<tr class="${c.id === reseau.monId ? 'moi' : ''}"><td>#${c.place}</td><td style="color:${echapper(i.couleur || '#fff')}">${echapper(i.nom || '?')}</td><td>${etat.kills.get(c.id) || 0} 💀</td><td>${signal}</td></tr>`;
  }).join('')}</table>` : '';
  for (const b of document.querySelectorAll('#finClassement .signaler')) b.onclick = () => ouvrirSignalement(etat.infos.get(b.dataset.id));
}

// Signaler un joueur (le serveur le retrouve par sa référence anonyme ; l'admin traite dans « Signalements »)
function ouvrirSignalement(i) {
  if (!i || !i.ref) return;
  const f = $('#fenetreSignalement');
  $('#signalNom').textContent = i.nom || '';
  $('#signalTexte').value = ''; $('#signalMsg').textContent = '';
  f.classList.remove('cache');
  $('#signalAnnuler').onclick = () => f.classList.add('cache');
  $('#signalEnvoyer').onclick = async () => {
    $('#signalEnvoyer').disabled = true;
    try {
      await signalerJoueur({ ref: i.ref, pseudo: i.nom || '', partie_id: etat.partieId || '', motif: $('#signalMotif').value, texte: $('#signalTexte').value });
      f.classList.add('cache');
      toast("🚩 Merci, ton signalement est envoyé à l'équipe.", 3500);
    } catch (e) { $('#signalMsg').textContent = e.message; }
    $('#signalEnvoyer').disabled = false;
  };
}

// Feux d'artifice de victoire
function feuxArtifice(x, y, z) {
  const couleurs = ['#ffd23f', '#ff5d8f', '#4fd1ff', '#7dff9a', '#b552ff', '#ff8c1a'];
  for (let k = 0; k < 9; k++) {
    setTimeout(() => {
      const px = x + (Math.random() - 0.5) * 30, py = y + 22 + Math.random() * 14, pz = z + (Math.random() - 0.5) * 30;
      const c = couleurs[k % couleurs.length];
      for (let i = 0; i < 70; i++) {
        const a = Math.random() * 6.28, b = Math.acos(Math.random() * 2 - 1), v = 7 + Math.random() * 3;
        particules.ajouter({ x: px, y: py, z: pz, vx: Math.cos(a) * Math.sin(b) * v, vy: Math.cos(b) * v, vz: Math.sin(a) * Math.sin(b) * v, couleur: i % 5 ? c : '#ffffff', forme: 2, taille: 0.6, tailleFin: 0.1, vie: 1.4, additif: true, gravite: 3, frein: 1.2 });
      }
      sonLoin('explosion', distCam(px, py, pz) * 1.5 + 40);
    }, 300 + k * 380);
  }
}

let banniereT = null;
function banniere(titre, sous) {
  const b = $('#banniere');
  b.innerHTML = `${echapper(titre)}<small>${echapper(sous || '')}</small>`;
  b.classList.add('vue');
  clearTimeout(banniereT);
  banniereT = setTimeout(() => b.classList.remove('vue'), 2200);
}

function indiquerDirection(x, z) {
  const moi = etat.moi;
  // angle de l'attaquant par rapport à l'endroit où l'on regarde (0 = devant)
  const fx = -Math.sin(moi.ry), fz = -Math.cos(moi.ry);
  const dx = x - moi.x, dz = z - moi.z;
  const rel = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
  const d = document.createElement('div');
  d.style.transform = `rotate(${rel}rad)`;
  $('#directions').appendChild(d);
  setTimeout(() => { d.style.opacity = 0; }, 500);
  setTimeout(() => d.remove(), 1200);
}

function explosionElimination(x, y, z, couleur) {
  eclats(x, y + 1, z, couleur || '#ffffff', 16, 6);
  for (let i = 0; i < 26; i++) particules.ajouter({ x, y: y + 1, z, vx: (Math.random() - 0.5) * 7, vy: 1 + Math.random() * 6, vz: (Math.random() - 0.5) * 7, couleur: i % 2 ? couleur || '#ffffff' : '#ffffff', forme: 2, taille: 0.45, tailleFin: 0.05, vie: 1.2, additif: true, gravite: 4 });
}

let confettisActifs = false;
function confettis() {
  const cv = $('#confettis'), g = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const bouts = Array.from({ length: 180 }, () => ({ x: Math.random() * innerWidth, y: -Math.random() * innerHeight, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: ['#ffd23f', '#ff5d8f', '#4fd1ff', '#7dff9a', '#b552ff', '#ff8c1a'][Math.floor(Math.random() * 6)], w: 6 + Math.random() * 6 }));
  confettisActifs = true;
  const etape = () => {
    g.clearRect(0, 0, cv.width, cv.height);
    if (!confettisActifs) return;
    for (const b of bouts) {
      b.x += b.vx; b.y += b.vy; b.r += b.vr;
      if (b.y > innerHeight + 20) { b.y = -20; b.x = Math.random() * innerWidth; }
      g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.fillStyle = b.c; g.fillRect(-b.w / 2, -3, b.w, 6); g.restore();
    }
    requestAnimationFrame(etape);
  };
  etape();
}

function retourSalon() {
  if (etat.module) appeler(etat.module, 'client', 'nettoyer', ctxMode()); // Modes
  etat.module = null; etat.equipes = 0; etat.modeEtat = null;
  viderJoueursEtButin();
  etat.zone = null; etat.dirigeable = null;
  if (etat.meshZone) etat.meshZone.visible = false;
  if (etat.meshDirigeable) etat.meshDirigeable.visible = false;
  $('#fin').classList.add('cache');
  confettisActifs = false;
  afficherEcran('salon');
}

// ---------- Inventaire ----------
function recevoirObjet(b) {
  const moi = etat.moi;
  if (!moi || moi.ph === 'mort') return;
  const def = OBJETS[b.objet];
  son('ramasser');
  if (def.type === 'munitions') { moi.munitions = Math.min(999, moi.munitions + (b.qte || 30)); annonceObjet(`+${b.qte || 30} munitions`); return; }
  if (def.type === 'materiaux') { moi.mats = Math.min(999, moi.mats + (b.qte || 30)); annonceObjet(`+${b.qte || 30} matériaux`); return; }
  if (def.type === 'eclats') { son('scintille_eclat'); annonceObjet(`+${b.qte || 1} 💠 éclat${(b.qte || 1) > 1 ? 's' : ''} d'esprit`); return; } // le compte vient de l'hôte
  if (def.type === 'conso' || def.type === 'lancer') {
    let qte = b.qte || 1;
    for (let s = 1; s < 6 && qte > 0; s++) {
      const it = moi.inv[s];
      if (it && it.objet === b.objet && it.qte < def.max) { const a = Math.min(def.max - it.qte, qte); it.qte += a; qte -= a; }
    }
    if (qte > 0) {
      const s = moi.inv.indexOf(null, 1);
      if (s > 0) { moi.inv[s] = { objet: b.objet, rarete: b.rarete, qte }; qte = 0; }
    }
    if (qte > 0) { etat.jeteT = performance.now(); reseau.versHote({ t: 'jeter', objets: [{ objet: b.objet, rarete: b.rarete, qte }], x: moi.x, y: moi.y, z: moi.z }); }
    construireBarreObjets();
    return;
  }
  // Arme
  const nouveau = { objet: b.objet, rarete: b.rarete, mun: b.mun ?? def.chargeur };
  let s = moi.inv.indexOf(null, 1);
  if (s < 0) {
    s = moi.slot > 0 ? moi.slot : 1;
    jeterSlot(s);
  }
  moi.inv[s] = nouveau;
  if (moi.slot === 0 && !moi.construction) choisirSlot(s);
  construireBarreObjets();
}

function jeterSlot(s) {
  const moi = etat.moi;
  const it = moi.inv[s];
  if (!it || s === 0) return;
  const fx = -Math.sin(moi.ry), fz = -Math.cos(moi.ry);
  reseau.versHote({ t: 'jeter', objets: [{ objet: it.objet, rarete: it.rarete, qte: it.qte || 0, mun: it.mun || 0 }], x: moi.x + fx * 1.2, y: moi.y, z: moi.z + fz * 1.2 });
  etat.jeteT = performance.now();
  moi.inv[s] = null;
  if (moi.conso && moi.conso.slot === s) moi.conso = null;
  if (s === moi.slot) moi.rechargeT = 0;
  construireBarreObjets();
}

function choisirSlot(s) {
  const moi = etat.moi;
  if (!moi || moi.ph === 'mort') return;
  if (s === moi.slot && !moi.construction) return;
  moi.slot = s; moi.construction = null; moi.conso = null; moi.rechargeT = 0;
  moi.tirT = Math.max(moi.tirT, 0.15);
  son('clic', 0.6);
  construireBarreObjets();
}

function modeConstruction(type) {
  const moi = etat.moi;
  if (!moi || moi.ph === 'mort') return;
  if (etat.regles.construction === false) { annonceObjet('🚫 Pas de construction dans ce mode'); return; } // Modes
  moi.construction = moi.construction === type ? null : type;
  moi.conso = null; moi.rechargeT = 0;
  son('clic', 0.6);
  construireBarreObjets();
}

// ---------- Contrôles ----------
// nom de la touche choisie pour une action (on donne la touche de base : L('KeyE') = touche de « ramasser »)
const L = c => nomTouche(toucheDe(c));
chargerDisposition(() => { remplirAides(); dessinerTouches(); });
function aideHTML() {
  if (tactile) return `<h3>📱 Commandes tactiles</h3><table>
  <tr><td>🕹️ Pouce gauche</td><td>Se déplacer (à fond : courir, plonger)</td></tr>
  <tr><td>👆 Glisser à droite</td><td>Regarder autour</td></tr>
  <tr><td>🔫 Gros bouton</td><td>Tirer · frapper · poser · se soigner (glisse dessus pour viser en même temps)</td></tr>
  <tr><td>⤴ 🪂 🪁</td><td>Sauter · sauter du dirigeable · ouvrir le deltaplane</td></tr>
  <tr><td>🎯 🧎 🔄</td><td>Viser · s'accroupir · recharger</td></tr>
  <tr><td>🧱 📐 ⬛</td><td>Construire un mur, une rampe, un sol (10 🪵)</td></tr>
  <tr><td>Barre d'objets</td><td>Touche une case pour prendre l'objet</td></tr>
  <tr><td>👆 « Ramasser »</td><td>Touche le texte pour ramasser, ouvrir ou capturer un esprit</td></tr>
  <tr><td>✨</td><td>Pouvoir de ton esprit élémentaire (sanctuaires ◆ sur la carte)</td></tr>
  <tr><td>⏸️ 🗺️ 🏆 💬 💃 🗑️</td><td>Pause · carte · classement · discussion · émote · jeter</td></tr>
  </table><p>📱 Joue en mode paysage. Si ça rame : Réglages → Qualité basse.</p>`;
  const k = c => `<kbd>${L(c)}</kbd>`;
  return `<h3>🎮 Commandes</h3><table>
  <tr><td>${k('KeyW')}${k('KeyA')}${k('KeyS')}${k('KeyD')}</td><td>Se déplacer</td></tr>
  <tr><td>${k('Space')}</td><td>Sauter · sauter du dirigeable · ouvrir le deltaplane</td></tr>
  <tr><td>${k('ShiftLeft')}</td><td>Courir (et plonger en chute libre)</td></tr>
  <tr><td>🖱️ Clic gauche</td><td>Tirer · frapper · poser · se soigner</td></tr>
  <tr><td>🖱️ Clic droit</td><td>Viser (lunette avec le fusil de précision)</td></tr>
  <tr><td><kbd>1</kbd>…<kbd>6</kbd> / molette</td><td>Changer d'objet (1 = pioche)</td></tr>
  <tr><td>${k('KeyF')} ${k('KeyC')} ${k('KeyV')}</td><td>Construire un <b>mur</b>, une <b>rampe</b>, un <b>sol</b> (10 🪵)</td></tr>
  <tr><td>${k('KeyE')}</td><td>Ramasser · ouvrir un coffre · capturer un esprit</td></tr>
  <tr><td>${k('KeyQ')}</td><td>Pouvoir de ton esprit élémentaire (sanctuaires ◆ sur la carte)</td></tr>
  <tr><td>${k('KeyR')} · ${k('KeyG')}</td><td>Recharger · jeter l'objet</td></tr>
  <tr><td>${k('KeyB')} · ${k('KeyX')}</td><td>Émote (danse) 💃 · s'accroupir</td></tr>
  <tr><td>${k('KeyM')}</td><td>Grande carte (clique dessus pour poser un repère)</td></tr>
  <tr><td><kbd>Tab</kbd> · <kbd>Entrée</kbd> ${k('KeyT')}</td><td>Classement · discuter</td></tr>
  <tr><td><kbd>7</kbd> <kbd>8</kbd> <kbd>9</kbd> <kbd>0</kbd></td><td>Messages rapides</td></tr>
  </table>
  <h3>🎮 Manette (Xbox, PlayStation…)</h3><table>
  <tr><td>Stick gauche · L3</td><td>Se déplacer · courir</td></tr>
  <tr><td>Stick droit</td><td>Regarder autour</td></tr>
  <tr><td>RT · LT</td><td>Tirer, poser · viser</td></tr>
  <tr><td>A · B</td><td>Sauter, deltaplane · s'accroupir</td></tr>
  <tr><td>X · Y</td><td>Ramasser, ouvrir, capturer · recharger</td></tr>
  <tr><td>LB · RB</td><td>Objet d'avant · d'après</td></tr>
  <tr><td>Croix ↑ ← ↓</td><td>Construire un mur, une rampe, un sol</td></tr>
  <tr><td>Croix → · R3</td><td>Émote · pouvoir de l'esprit</td></tr>
  <tr><td>Select · Start</td><td>Classement · pause</td></tr>
  <tr><td>Dans les menus</td><td>Croix : choisir · A : appuyer · B : retour · LB / RB : changer de page · stick droit : défiler</td></tr>
  </table><p>🎮 Branche la manette et appuie sur un bouton. La vitesse du stick droit se règle dans ⚙️ Paramètres → Contrôles, et les boutons se changent dans ⚙️ Paramètres → Touches (ci-dessus : les boutons de base).</p><p>🪵 Frappe les arbres et les rochers avec la pioche pour avoir des matériaux. ⌨️ Tu peux changer les touches dans ⚙️ Paramètres → Touches.</p>`;
}
function remplirAides() {
  $('#aideMenu').innerHTML = aideHTML();
  $('#aidePause').innerHTML = aideHTML();
  majAideConstr();
}
function majAideConstr() {
  const moi = etat.moi;
  const t = moi ? moi.construction : null;
  $('#aideConstr').innerHTML = `<span class="${t === 'mur' ? 'actif' : ''}">${L('KeyF')} Mur</span><span class="${t === 'rampe' ? 'actif' : ''}">${L('KeyC')} Rampe</span><span class="${t === 'sol' ? 'actif' : ''}">${L('KeyV')} Sol</span>`;
}

const enJeu = () => etat.ecran === 'jeu' && etat.moi;
// souris bloquée dans le jeu (ou téléphone) ; verrouille() = on joue (souris bloquée, téléphone ou manette hors pause)
const sourisVerrouillee = () => tactile || document.pointerLockElement === canvas;
const verrouille = () => sourisVerrouillee() || (pad.actif && !pad.pause);
function verrouiller() {
  pad.pause = false;
  if (pad.actif) majPause(); // « Reprendre » choisi à la manette : on enlève l'écran de pause tout de suite
  if (tactile) { etat.pauseTactile = false; majPause(); return; }
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* navigateur sans verrouillage de souris */ }
}

addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  if (!enJeu()) return;
  const c = traduire(e.code); // touche choisie par le joueur → touche de base du jeu
  if (c !== e.code || ['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (!c) return;
  if (e.repeat) { touches.add(c); return; }
  touches.add(c);
  actionTouche(c, e);
});
function actionTouche(c, e = { key: '', preventDefault() {} }) {
  const moi = etat.moi;
  if (c.startsWith('Digit') && !MESSAGES_RAPIDES[c]) { const n = +c.slice(5); if (n >= 1 && n <= 6) choisirSlot(n - 1); }
  else if (c === 'KeyF') modeConstruction('mur');
  else if (c === 'KeyC') modeConstruction('rampe');
  else if (c === 'KeyV') modeConstruction('sol');
  else if (c === 'KeyR') recharger();
  else if (c === 'KeyE') interagir();
  else if (c === 'KeyQ') utiliserPouvoir();
  else if (c === 'KeyG') { if (moi.ph === 'sol') jeterSlot(moi.slot); }
  else if (c === 'KeyM' || (!touchesPerso().carte && c === e.code && (e.key === 'm' || e.key === 'M'))) {
    etat.grandeCarte = !etat.grandeCarte;
    $('#grandeCarte').classList.toggle('cache', !etat.grandeCarte);
    // souris libre pour poser un repère
    if (etat.grandeCarte) document.exitPointerLock?.(); else verrouiller();
    majPause();
  }
  else if (c === 'KeyH') { if (sourisVerrouillee()) document.exitPointerLock(); }
  else if (c === 'KeyX') { if (moi.ph === 'sol' && moi.auSol) { moi.accroupi = !moi.accroupi; son('clic', 0.4); } }
  else if (c === 'Tab') { etat.tableau = true; majTableau(); $('#tableau').classList.remove('cache'); }
  else if (c === 'Enter' || c === 'KeyT') { e.preventDefault(); ouvrirChat(); }
  else if (MESSAGES_RAPIDES[c]) envoyerChat(MESSAGES_RAPIDES[c], true);
  else if (c === 'KeyB') {
    if (moi.emote) moi.emote = null;
    else if (moi.ph === 'sol' && moi.auSol) { moi.emote = profil.equipe.emote; moi.construction = null; moi.conso = null; moi.accroupi = false; etat.orbite = 0; etat.stats.emotes++; construireBarreObjets(); }
  }
  else if (c === 'Space') {
    if (moi.ph === 'dirigeable') sauterDuDirigeable();
    else if (moi.ph === 'chute' && moi.y - etat.monde.hauteurTerrain(moi.x, moi.z) > 6) { moi.ph = 'planeur'; son('saut', 0.5); }
  }
}
addEventListener('keyup', e => {
  const c = traduire(e.code);
  if (c) touches.delete(c);
  touches.delete(e.code);
  if (e.code === 'Tab') { etat.tableau = false; $('#tableau').classList.add('cache'); }
});
const MESSAGES_RAPIDES = { Digit7: '👍 OK !', Digit8: '🆘 À l\'aide !', Digit9: '⚠️ Ennemi par ici !', Digit0: '😄 Bien joué !' };
addEventListener('blur', () => { touches.clear(); tirAppuye = false; viseeAppuye = false; });

canvas.addEventListener('mousedown', e => {
  if (!enJeu()) return;
  initSons();
  const moi = etat.moi;
  if (moi.ph === 'mort') { if (e.button === 0) changerSpectateur(); return; }
  if (!sourisVerrouillee()) { verrouiller(); return; }
  if (e.button === 0) { tirAppuye = true; moi.emote = null; }
  if (e.button === 2) { viseeAppuye = true; moi.emote = null; }
});
addEventListener('mouseup', e => { if (e.button === 0) tirAppuye = false; if (e.button === 2) viseeAppuye = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => {
  if (!enJeu() || tactile || !sourisVerrouillee()) return;
  tourner(e.movementX, e.movementY, 0.0022 * reglages.sensi);
});
// Tourner la vue (souris ou doigt)
function tourner(dx, dy, kBase) {
  const moi = etat.moi;
  const zoom = moi.visee ? reglages.sensiVisee * (camera.fov < 30 ? 0.35 : 1) : 1;
  const k = kBase * zoom;
  if (moi.emote) { etat.orbite = (etat.orbite || 0) - dx * k; return; }
  moi.ry -= dx * k;
  moi.rx = borner(moi.rx - dy * k * (reglages.inverserY ? -1 : 1), -1.45, 1.45);
}
addEventListener('wheel', e => {
  if (!enJeu() || !sourisVerrouillee()) return;
  const moi = etat.moi;
  if (moi.construction) {
    const t = ['mur', 'rampe', 'sol'];
    moi.construction = t[(t.indexOf(moi.construction) + (e.deltaY > 0 ? 1 : 2)) % 3];
    majAideConstr();
    return;
  }
  choisirSlot((moi.slot + (e.deltaY > 0 ? 1 : 5)) % 6);
}, { passive: true });
document.addEventListener('pointerlockchange', () => {
  if (!verrouille()) { tirAppuye = false; viseeAppuye = false; touches.clear(); }
  else if (pad.actif && !sourisVerrouillee() && etat.ecran === 'jeu') { pad.pause = true; tirAppuye = false; viseeAppuye = false; touches.clear(); } // Échap avec la manette : pause
  majPause();
});
function majPause() {
  const enPause = tactile ? !!etat.pauseTactile : !verrouille();
  const montrer = etat.ecran === 'jeu' && etat.moi && etat.moi.ph !== 'mort' && !etat.fini && enPause && !etat.grandeCarte && !chatOuvert();
  $('#pause').classList.toggle('cache', !montrer);
}

// ---------- Actions ----------
function sauterDuDirigeable() {
  const moi = etat.moi;
  if (moi.ph !== 'dirigeable') return;
  const p = posDirigeable(etat.dirigeable, etat.temps);
  moi.ph = 'chute';
  moi.x = p.x; moi.y = p.y - 9; moi.z = p.z;
  moi.vx = p.vx * 0.3; moi.vz = p.vz * 0.3; moi.vy = 0;
  moi.sautT = 0;
  son('saut');
  arreterMusique();
}

function recharger() {
  const moi = etat.moi;
  const it = moi.inv[moi.slot];
  if (!it || moi.ph === 'mort' || moi.construction) return;
  const def = OBJETS[it.objet];
  if (def.type !== 'arme' || moi.rechargeT > 0 || it.mun >= def.chargeur) return;
  if (moi.munitions <= 0) { annonceObjet('Plus de munitions !'); son('vide'); return; }
  moi.rechargeT = def.recharge * (moi.esprit && moi.esprit.type === 'temps' ? plusFort(1, TEMPS.recharge, forceEsprit(moi.esprit)) : 1) * don(moi.esprit, 'recharge', 1); // Tic-Tac (temps) : 30 % plus vite
  moi.rechargeTotal = moi.rechargeT;
  son('recharge', 0.7);
}

// Indice de la prochaine collab en grand (le même écran que celui qui « bugge » au-dessus de l'arène).
// Se ferme avec E, un clic, Échap ou tout seul après 6 s. Rien ne change dans la partie.
let vueIndice = null;
function montrerIndice() {
  if (vueIndice) { vueIndice.fermer(); return; }
  const dessiner = etat.monde && etat.monde.dessinIndice;
  if (!dessiner) return;
  const fond = document.createElement('div');
  Object.assign(fond.style, { position: 'fixed', inset: '0', zIndex: 60, display: 'grid', placeItems: 'center', background: 'rgba(4, 6, 20, 0.55)', pointerEvents: 'auto' });
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 224;
  Object.assign(cv.style, { width: 'min(92vw, 820px)', borderRadius: '14px', border: '3px solid #5ef3ff', boxShadow: '0 0 40px rgba(94, 243, 255, 0.45)', background: '#0a081e' });
  const txt = document.createElement('div'); txt.textContent = '🔍 Un indice de la prochaine collab… (E pour fermer)';
  Object.assign(txt.style, { color: '#fff', font: '700 15px system-ui', marginTop: '10px', textAlign: 'center', textShadow: '0 2px 6px #000' });
  const boite = document.createElement('div'); boite.append(cv, txt); fond.append(boite);
  document.body.append(fond);
  const g = cv.getContext('2d'), debut = performance.now();
  let id = 0;
  const image = () => {
    const t = (performance.now() - debut) / 1000;
    g.clearRect(0, 0, 512, 224);
    try { dessiner(g, 512, 224, t); } catch (e) {}
    id = requestAnimationFrame(image);
  };
  const touche = e => { if (performance.now() - debut > 250 && (e.code === 'Escape' || e.code === 'KeyE')) { e.stopPropagation(); fermer(); } };
  const fermer = () => { cancelAnimationFrame(id); clearTimeout(minuteur); fond.remove(); removeEventListener('keydown', touche, true); vueIndice = null; };
  fond.addEventListener('pointerdown', e => { e.stopPropagation(); fermer(); });
  addEventListener('keydown', touche, true);
  const minuteur = setTimeout(() => fermer(), 6000);
  vueIndice = { fermer };
  son('clic');
  image();
}

function interagir() {
  const moi = etat.moi;
  if (moi.ph !== 'sol') return;
  const it = etat.interaction;
  if (!it) return;
  if (it.type === 'coffre') { etat.mesCoffres.add('c' + it.c.id); reseau.versHote({ t: 'ouvrir', id: it.c.id }); }
  else if (it.type === 'ravito') { etat.mesCoffres.add('r' + it.r.id); reseau.versHote({ t: 'ouvrirRavito', id: it.r.id }); }
  else if (it.type === 'cargo') reseau.versHote({ t: 'ouvrirCargo', id: it.c.id });
  else if (it.type === 'indice') montrerIndice();
  else if (it.type === 'esprit') reseau.versHote({ t: 'esprit', id: it.s.id, x: arrondi(moi.x), y: arrondi(moi.y), z: arrondi(moi.z) });
  else if (it.type === 'export') { if (!moi.export) { moi.export = { s: it.s.id, t: 0 }; moi.conso = null; son('clic'); } }
  else if (it.type === 'passage') prendrePassage(it.p);
  else if (it.type === 'butin') {
    const b = it.b;
    const def = OBJETS[b.objet];
    if (def.type === 'arme' && moi.inv.indexOf(null, 1) < 0 && moi.slot === 0) {
      annonceObjet('Inventaire plein : prends l\'objet à remplacer (2 à 6) puis E');
      return;
    }
    if ((def.type === 'conso' || def.type === 'lancer') && moi.inv.indexOf(null, 1) < 0 && !moi.inv.some(x => x && x.objet === b.objet && x.qte < def.max)) {
      annonceObjet('Inventaire plein');
      return;
    }
    demanderRamassage(b);
  }
}
// Passage secret : une trappe mène à une autre. Le joueur se déplace lui-même (comme pour le retour
// de Tic-Tac) : rien à demander à l’hôte, qui reçoit simplement sa nouvelle position.
function prendrePassage(p) {
  const moi = etat.moi, q = etat.monde.passages[p.vers];
  if (!q || etat.temps < (moi.passageT || 0)) return;
  moi.passageT = etat.temps + 2.5;
  poussiere(moi.x, moi.y, moi.z, 10);
  moi.x = q.x; moi.y = q.y + 0.05; moi.z = q.z; moi.vx = moi.vy = moi.vz = 0; moi.sansChute = true; moi.accroupi = false; moi.emote = null;
  moi.historique = [];
  etat.interaction = null;
  etat.passagesVus.add(p.id); etat.passagesVus.add(q.id);
  const fl = $('#flash'); fl.classList.remove('bleu'); fl.classList.add('noir'); fl.style.opacity = 1.6;
  son('passage'); vibrer(30);
  poussiere(q.x, q.y, q.z, 10);
  annonceObjet('🕳️ Passage secret → ' + p.nom);
}
// Demande à l'hôte : avec la position du joueur au moment du geste (l'hôte peut avoir un petit retard)
function demanderRamassage(b) {
  const moi = etat.moi;
  b.demande = performance.now();
  reseau.versHote({ t: 'ramasser', id: b.id, x: arrondi(moi.x), y: arrondi(moi.y), z: arrondi(moi.z) });
}
const ramassageAuto = () => reglages.ramassageAuto === 'oui' || (reglages.ramassageAuto === 'tactile' && tactile);
// Peut-on prendre cet objet sans rien jeter ? (pour le ramassage automatique)
function placeLibrePour(b) {
  const moi = etat.moi, def = OBJETS[b.objet];
  if (moi.inv.indexOf(null, 1) >= 0) return true;
  return (def.type === 'conso' || def.type === 'lancer') && moi.inv.some(x => x && x.objet === b.objet && x.qte < def.max);
}

const vTmp = new THREE.Vector3(), vTmp2 = new THREE.Vector3();
function directionVisee() {
  return new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
}
function boutDuCanon() {
  const moi = etat.moi;
  const u = moi.modele.userData;
  u.mainArme.getWorldPosition(vTmp2);
  const fx = -Math.sin(moi.ry) * Math.cos(moi.rx), fy = Math.sin(moi.rx), fz = -Math.cos(moi.ry) * Math.cos(moi.rx);
  return [vTmp2.x + fx * 0.7, vTmp2.y + fy * 0.7, vTmp2.z + fz * 0.7];
}

function dispersionActuelle(def) {
  const moi = etat.moi;
  let d = moi.visee ? def.dispVisee : def.disp;
  const v = Math.hypot(moi.vx, moi.vz);
  if (v > 1) d += 0.015;
  if (!moi.auSol) d += 0.03;
  if (moi.accroupi && moi.auSol) d *= 0.6;
  return d * don(moi.esprit, 'precision', 1); // Néon, Prisma : des tirs plus précis
}

// Lance un rayon depuis la caméra : renvoie le point touché + qui/quoi
function rayonVisee(dir, portee, departDevant = true) {
  const moi = etat.moi;
  const o = camera.position;
  let t0 = 0;
  if (departDevant) {
    t0 = Math.max(0, (moi.x - o.x) * dir.x + (moi.y + 1.5 - o.y) * dir.y + (moi.z - o.z) * dir.z);
  }
  const ox = o.x + dir.x * t0, oy = o.y + dir.y * t0, oz = o.z + dir.z * t0;
  const h = etat.monde.lancerRayon(ox, oy, oz, dir.x, dir.y, dir.z, portee);
  let best = h ? h.t : portee, cible = null, tete = false;
  const ix = 1 / (dir.x || 1e-9), iy = 1 / (dir.y || 1e-9), iz = 1 / (dir.z || 1e-9);
  for (const a of etat.autres.values()) {
    if (!a.vivant || !a.cible || a.cible.ph === 'dirigeable' || coequipier(a.id)) continue;
    const hc = (a.cible.f & 16) ? 1.15 : 1.6;
    const corps = { minX: a.x - 0.45, maxX: a.x + 0.45, minY: a.y, maxY: a.y + hc, minZ: a.z - 0.45, maxZ: a.z + 0.45 };
    const tt = { minX: a.x - 0.3, maxX: a.x + 0.3, minY: a.y + hc, maxY: a.y + hc + 0.55, minZ: a.z - 0.3, maxZ: a.z + 0.3 };
    const tc = rayonBoite(corps, ox, oy, oz, ix, iy, iz), th = rayonBoite(tt, ox, oy, oz, ix, iy, iz);
    if (th !== null && th < best) { best = th; cible = a; tete = true; }
    if (tc !== null && tc < best) { best = tc; cible = a; tete = false; }
  }
  return { x: ox + dir.x * best, y: oy + dir.y * best, z: oz + dir.z * best, dist: best + t0, distRayon: best, cible, tete, monde: cible ? null : h };
}

function essayerAction(dt) {
  const moi = etat.moi;
  if (moi.ph !== 'sol') return;
  if (etat.temps < (moi.attenteJusqua || 0)) return; // Modes : en attente de réapparition
  if (moi.construction) { if (tirAppuye) poserConstruction(); return; }
  const it = moi.inv[moi.slot];
  if (!it) return;
  const def = OBJETS[it.objet];
  if (def.type === 'conso') {
    if (tirAppuye && !moi.conso) commencerConso();
    return;
  }
  if (def.type === 'lancer') { if (tirAppuye && moi.tirT <= 0) lancerGrenade(it); return; }
  if (!tirAppuye || moi.tirT > 0) return;
  if (def.type === 'melee') { coupPioche(); return; }
  if (def.type !== 'arme') return;
  if (moi.rechargeT > 0) return;
  if (it.mun <= 0) {
    if (moi.munitions > 0) recharger(); else { son('vide'); moi.tirT = 0.35; annonceObjet('Plus de munitions !'); }
    return;
  }
  moi.tirT = 1 / def.cadence;
  it.mun--;
  etat.stats.tirs++;
  const canon = boutDuCanon();
  if (def.explosif) { tirerRoquette(it, def, canon); return; }
  const disp = dispersionActuelle(def);
  const base = directionVisee();
  let fin = null, touche = false, toucheTete = false;
  for (let p = 0; p < (def.plombs || 1); p++) {
    const d = base.clone();
    if (disp > 0) {
      d.x += (Math.random() - 0.5) * 2 * disp; d.y += (Math.random() - 0.5) * 2 * disp; d.z += (Math.random() - 0.5) * 2 * disp;
      d.normalize();
    }
    const r = rayonVisee(d, def.portee);
    if (!fin) fin = [arrondi(r.x), arrondi(r.y), arrondi(r.z)];
    trace(canon, [r.x, r.y, r.z]);
    if (r.cible) {
      let deg = def.degats * RARETES[it.rarete || 0].mult;
      if (def.plombs) deg *= borner(1 - (r.dist - 7) / 35, 0.25, 1);
      if (r.tete) deg *= def.multTete || 1.8;
      reseau.versHote({ t: 'touche', cible: r.cible.id, deg: Math.round(deg), tete: r.tete, arme: it.objet });
      eclats(r.x, r.y, r.z, '#ff4d4d', 3, 3);
      touche = true; toucheTete = toucheTete || r.tete;
    } else if (r.monde) {
      const b = r.monde.boite;
      if (b && b.type === 'constr') reseau.versHote({ t: 'degatsConstr', cle: b.cle, deg: def.degats * (def.plombs ? 0.6 : 1) });
      else if (b && r.monde.type !== 'terrain' && b.type !== 'arbre' && b.type !== 'rocher' && !b.rampe && (p === 0 || Math.random() < 0.3)) impact(r.x, r.y, r.z);
      eclats(r.x, r.y, r.z, r.monde.type === 'terrain' ? '#6d8f4a' : b && b.type === 'arbre' ? '#7a4e2a' : '#c9c2b0', 2, 2.5);
    }
  }
  flash(canon[0], canon[1], canon[2]);
  eclairer(canon[0], canon[1], canon[2], 6, 10);
  douille(canon[0] - Math.sin(moi.ry) * -0.5, canon[1], canon[2] - Math.cos(moi.ry) * -0.5, moi.ry);
  moi.modele.userData.recul = 1;
  etat.secousse = Math.max(etat.secousse, it.objet === 'sniper' ? 0.35 : it.objet === 'pompe' ? 0.3 : 0.07);
  son(def.son);
  if (touche) { marqueur(toucheTete); son(toucheTete ? 'tete' : 'touche', 0.8); etat.stats.touches++; if (toucheTete) etat.stats.tete++; }
  reseau.versHote({ t: 'tir', o: canon.map(arrondi), d: fin, a: it.objet });
  moi.rx = Math.min(1.45, moi.rx + (it.objet === 'sniper' ? 0.05 : it.objet === 'pompe' ? 0.04 : 0.008 + Math.random() * 0.008));
  if (it.mun === 0 && moi.munitions > 0) setTimeout(() => { if (etat.moi && etat.moi.inv[etat.moi.slot] === it) recharger(); }, 250);
}

function coupPioche() {
  const moi = etat.moi;
  moi.tirT = 1 / OBJETS.pioche.cadence;
  moi.modele.userData.coup = 1;
  moi.coup = 0.25;
  son('pioche', 0.6);
  const r = rayonVisee(directionVisee(), 3.6);
  if (r.distRayon >= 3.59) return;
  if (r.cible) {
    reseau.versHote({ t: 'touche', cible: r.cible.id, deg: OBJETS.pioche.degats, tete: false, arme: 'pioche' });
    marqueur(false); son('touche');
    return;
  }
  const h = r.monde;
  if (!h) return;
  const b = h.boite;
  if (b && b.type === 'arbre') {
    reseau.versHote({ t: 'recolte', type: 'arbre', id: b.id, deg: 25 });
    const gain = Math.round(6 * (moi.esprit && moi.esprit.type === 'nature' ? plusFort(1, NATURE.recolte, forceEsprit(moi.esprit)) : 1) * don(moi.esprit, 'recolte', 1)); // Racine (nature) : 2 fois plus
    moi.mats = Math.min(999, moi.mats + gain);
    eclats(r.x, r.y, r.z, '#8a5a2b', 5, 4); son('bois');
    annonceObjet(`+${gain} 🪵`);
  } else if (b && b.type === 'rocher') {
    reseau.versHote({ t: 'recolte', type: 'rocher', id: b.id, deg: 25 });
    const gain = Math.round(8 * (moi.esprit && moi.esprit.type === 'nature' ? plusFort(1, NATURE.recolte, forceEsprit(moi.esprit)) : 1) * don(moi.esprit, 'recolte', 1));
    moi.mats = Math.min(999, moi.mats + gain);
    eclats(r.x, r.y, r.z, '#9a9ea6', 5, 4); son('pierre');
    annonceObjet(`+${gain} 🪵`);
  } else if (b && b.type === 'constr') {
    reseau.versHote({ t: 'degatsConstr', cle: b.cle, deg: 50 });
    eclats(r.x, r.y, r.z, '#c8955a', 5, 4); son('bois');
  } else {
    eclats(r.x, r.y, r.z, '#bbbbbb', 3, 3); son('pierre', 0.5);
  }
}

// Roquette : elle vole jusqu'à ce qu'elle touche quelque chose, puis explose
function tirerRoquette(it, def, canon) {
  const moi = etat.moi;
  const dir = directionVisee();
  const disp = dispersionActuelle(def);
  dir.x += (Math.random() - 0.5) * 2 * disp; dir.y += (Math.random() - 0.5) * 2 * disp; dir.z += (Math.random() - 0.5) * 2 * disp; dir.normalize();
  const r = rayonVisee(dir, def.portee);
  const fin = [r.x, r.y, r.z];
  const dist = Math.hypot(fin[0] - canon[0], fin[1] - canon[1], fin[2] - canon[2]);
  const p = { type: 'roquette', o: canon.map(arrondi), v: fin.map(arrondi), duree: arrondi(Math.max(0.05, dist / def.vitesse)) };
  reseau.versHote({ t: 'projectile', ...p });
  lancerProjectile({ ...p, mien: true, par: reseau.monId });
  flash(canon[0], canon[1], canon[2], 1.4);
  eclairer(canon[0], canon[1], canon[2], 10, 12);
  son('roquette');
  moi.modele.userData.recul = 1.4;
  etat.secousse = Math.max(etat.secousse, 0.3);
  moi.rx = Math.min(1.45, moi.rx + 0.05);
  for (let i = 0; i < 8; i++) particules.ajouter({ x: canon[0], y: canon[1], z: canon[2], vx: (Math.random() - 0.5) * 2, vy: Math.random(), vz: (Math.random() - 0.5) * 2, couleur: '#d6d6d6', taille: 0.6, tailleFin: 1.8, vie: 0.8, alpha: 0.5, frein: 2 });
  if (it.mun === 0 && moi.munitions > 0) setTimeout(() => { if (etat.moi && etat.moi.inv[etat.moi.slot] === it) recharger(); }, 250);
}

// Grenade : lancée en cloche, elle rebondit puis explose
function lancerGrenade(it) {
  const moi = etat.moi;
  const dir = directionVisee();
  const o = [moi.x - Math.sin(moi.ry) * 0.5, moi.y + 1.75, moi.z - Math.cos(moi.ry) * 0.5];
  const v = [dir.x * 19 + moi.vx * 0.5, dir.y * 19 + 4.5, dir.z * 19 + moi.vz * 0.5];
  const p = { type: 'grenade', o: o.map(arrondi), v: v.map(arrondi), duree: OBJETS.grenade.delai };
  reseau.versHote({ t: 'projectile', ...p });
  lancerProjectile({ ...p, mien: true, par: reseau.monId });
  moi.tirT = 0.8; moi.coup = 0.25; moi.modele.userData.coup = 1;
  son('lancer');
  etat.stats.tirs++;
  it.qte--;
  if (it.qte <= 0) moi.inv[moi.slot] = null;
  construireBarreObjets();
}

function commencerConso() {
  const moi = etat.moi;
  const it = moi.inv[moi.slot];
  const def = OBJETS[it.objet];
  const plafond = def.plafond || 100;
  if (def.pv && moi.pv >= plafond) { annonceObjet(def.plafond ? `${def.nom} : soigne jusqu'à ${plafond} PV seulement` : 'Ta vie est déjà au maximum'); moi.tirT = 0.5; return; }
  if (def.bouclier && moi.bouclier >= plafond) { annonceObjet(def.plafond ? `${def.nom} : bouclier jusqu'à ${plafond} seulement` : 'Ton bouclier est déjà au maximum'); moi.tirT = 0.5; return; }
  moi.conso = { slot: moi.slot, t: 0, duree: def.duree * don(moi.esprit, 'conso', 1) }; // Bobo, Ondine, Voltix : on se soigne plus vite
  son('soin', 0.5);
}

function finirConso() {
  const moi = etat.moi;
  const it = moi.inv[moi.conso.slot];
  moi.conso = null;
  if (!it) return;
  const def = OBJETS[it.objet];
  reseau.versHote({ t: 'soin', pv: def.pv || 0, b: def.bouclier || 0, plafond: def.plafond || 100 });
  etat.stats.soins++;
  son('ramasser');
  it.qte--;
  if (it.qte <= 0) { moi.inv[moi.slot] = null; }
  construireBarreObjets();
}

// ---------- Constructions ----------
let fantome = null, cleFantome = null, fantomeValide = false, cibleConstr = null;
function majFantome() {
  const moi = etat.moi;
  const monde = etat.monde;
  if (!moi.construction || moi.ph !== 'sol') { if (fantome) fantome.visible = false; cibleConstr = null; return; }
  const c = cibleConstruction(monde, moi.construction, moi.x, moi.y, moi.z, moi.ry, moi.rx);
  const valide = !monde.constructions.has(c.cle) && !etat.enAttente.has(c.cle) && moi.mats >= coutConstr();
  const cle = c.cle + (valide ? '+' : '-');
  if (cle !== cleFantome) {
    if (fantome) scene.remove(fantome);
    monde.initMateriauxConstruction();
    fantome = monde.meshConstruction(c, valide ? monde.matFantome : monde.matFantomeRouge);
    fantome.renderOrder = 5;
    scene.add(fantome);
    cleFantome = cle;
  }
  fantome.visible = true;
  fantomeValide = valide;
  cibleConstr = c;
}
function poserConstruction() {
  const moi = etat.moi;
  if (!cibleConstr || moi.construitT > 0) return;
  if (!fantomeValide) {
    if (moi.mats < coutConstr() && !moi.alerteMats) { annonceObjet('Pas assez de matériaux : frappe des arbres avec la pioche !'); moi.alerteMats = 1.5; }
    return;
  }
  const cout = coutConstr();
  moi.mats -= cout;
  moi.construitT = 0.07;
  etat.enAttente.set(cibleConstr.cle, cout);
  reseau.versHote({ t: 'construire', ...cibleConstr });
  son('construire');
  cleFantome = null;
}

// ---------- Mise à jour du joueur local ----------
function majMoi(dt) {
  const moi = etat.moi;
  const monde = etat.monde;
  if (etat.options.entrainement) { if (moi.munitions < 300) moi.munitions = 999; if (moi.mats < 300) moi.mats = 999; }
  moi.tirT = Math.max(0, moi.tirT - dt);
  moi.coup = Math.max(0, moi.coup - dt);
  moi.construitT = Math.max(0, moi.construitT - dt);
  if (moi.alerteMats) moi.alerteMats = Math.max(0, moi.alerteMats - dt);
  const it = moi.inv[moi.slot];
  moi.visee = viseeAppuye && moi.ph === 'sol' && !moi.construction && it && OBJETS[it.objet].type === 'arme';

  if (moi.rechargeT > 0) {
    moi.rechargeT -= dt;
    if (moi.rechargeT <= 0) {
      moi.rechargeT = 0;
      if (it && OBJETS[it.objet].type === 'arme') {
        const def = OBJETS[it.objet];
        const pris = Math.min(def.chargeur - it.mun, moi.munitions);
        it.mun += pris; moi.munitions -= pris;
      }
    }
  }
  if (moi.export && moi.ph !== 'sol') moi.export = null;
  if (moi.conso) {
    if (moi.slot !== moi.conso.slot || !moi.inv[moi.slot]) moi.conso = null;
    else { moi.conso.t += dt; if (moi.conso.t >= moi.conso.duree) finirConso(); }
  }
  // Chênou : des matériaux qui poussent tout seuls ; Cartou : des munitions qui reviennent
  if (moi.esprit) {
    moi.donT = (moi.donT || 0) + dt;
    if (moi.donT >= 1) { moi.donT -= 1; moi.mats = Math.min(999, moi.mats + don(moi.esprit, 'mats', 0)); moi.munitions = Math.min(999, moi.munitions + don(moi.esprit, 'munitions', 0)); }
  }

  // Direction voulue avec le clavier
  let av = 0, cote = 0;
  if (touches.has('KeyW') || touches.has('ArrowUp')) av += 1;
  if (touches.has('KeyS') || touches.has('ArrowDown')) av -= 1;
  if (touches.has('KeyA') || touches.has('ArrowLeft')) cote -= 1;
  if (touches.has('KeyD') || touches.has('ArrowRight')) cote += 1;
  if (joy.actif && joy.force > 0) { av -= joy.y; cote += joy.x; }
  if (pad.actif && pad.force > 0) { av -= pad.y; cote += pad.x; } // stick gauche de la manette
  const fx = -Math.sin(moi.ry), fz = -Math.cos(moi.ry);
  const rx = Math.cos(moi.ry), rz = -Math.sin(moi.ry);
  let dx = fx * av + rx * cote, dz = fz * av + rz * cote;
  if (etat.temps < (moi.attenteJusqua || 0)) { dx = dz = 0; } // Modes : en attente de réapparition, on ne bouge pas
  // Modes : tombé dans le vide d'une carte de mode (sous yVide) : la chute élimine (ou fait réapparaître)
  if (monde.carteFinie && moi.ph !== 'mort' && moi.y < (monde.yVide ?? -1e9) && (moi.videT = (moi.videT || 0) - 1 / 60) <= 0) { moi.videT = 0.5; reseau.versHote({ t: 'chute', deg: 100 }); }
  const n = Math.hypot(dx, dz); if (n > 0) { dx /= n; dz /= n; }
  const sprint = sprintActif();
  if (moi.emote && (n > 0 || touches.has('Space') || moi.ph !== 'sol')) moi.emote = null;
  const phAvant = moi.ph;

  switch (moi.ph) {
    case 'dirigeable': {
      const p = posDirigeable(etat.dirigeable, etat.temps);
      moi.x = p.x; moi.y = p.y - 9; moi.z = p.z;
      if (etat.temps >= etat.dirigeable.duree) sauterDuDirigeable();
      break;
    }
    case 'chute': {
      moi.sautT += dt;
      moi.vx += (dx * 17 - moi.vx) * Math.min(1, dt * 2.5);
      moi.vz += (dz * 17 - moi.vz) * Math.min(1, dt * 2.5);
      moi.vy = Math.max(moi.vy - 30 * dt, sprint ? -58 : -38);
      monde.deplacer(moi, dt);
      if (moi.y - monde.hauteurTerrain(moi.x, moi.z) < 75) { moi.ph = 'planeur'; son('saut', 0.5); } // (75 m : on plane plus loin sur la grande île)
      if (moi.auSol) moi.ph = 'sol';
      break;
    }
    case 'planeur': {
      moi.vx += (dx * 13 - moi.vx) * Math.min(1, dt * 2);
      moi.vz += (dz * 13 - moi.vz) * Math.min(1, dt * 2);
      moi.vy = sprint ? -12 : -7;
      monde.deplacer(moi, dt);
      if (moi.auSol) { moi.ph = 'sol'; moi.vx *= 0.3; moi.vz *= 0.3; }
      break;
    }
    case 'sol': {
      let vit = 6.8;
      if (sprint && av > 0 && !moi.visee) { vit = 9.2; moi.accroupi = false; }
      if (moi.accroupi) vit = 3.8;
      if (moi.visee) vit = Math.min(vit, 4.4);
      if (moi.conso) vit = 3.2;
      const monEsprit = moi.esprit ? moi.esprit.type : null;
      if (moi.dansEau && monEsprit !== 'eau' && !don(moi.esprit, 'nage')) vit *= 0.55; // Goutte (eau) : on nage aussi vite qu'on court
      if (monEsprit === 'mobilite') vit *= plusFort(1, VITESSE_MOBILITE, forceEsprit(moi.esprit));
      vit *= don(moi.esprit, 'vitesse', 1); // les 50 esprits « à réglages »
      if (moi.buff && etat.temps < moi.buff.fin && moi.buff.vitesse) vit *= moi.buff.vitesse; // élan d'un pouvoir (Survolté, Traque, Furie…)
      const gele = etat.temps < (moi.gelJusqua || 0) ? moi.gelFacteur : 1; // gelé par Givrette, ou pris dans des ronces
      vit *= gele;
      const bulle = etat.temps < (moi.bulleJusqua || 0);
      // Tic-Tac (temps) : on note où l'on est, 4 fois par seconde, pour pouvoir y revenir
      moi.histT = (moi.histT || 0) + dt;
      if (moi.histT >= 0.25) { moi.histT = 0; (moi.historique = moi.historique || []).push({ t: etat.temps, x: moi.x, y: moi.y, z: moi.z }); while (moi.historique.length && etat.temps - moi.historique[0].t > 6) moi.historique.shift(); }
      const k = moi.auSol ? Math.min(1, dt * 14) : Math.min(1, dt * 3);
      if (moi.dash && etat.temps < moi.dash.fin) { const vd = moi.dash.v || ETOILE.distance / ETOILE.duree; moi.vx = moi.dash.fx * vd; moi.vz = moi.dash.fz * vd; if (moi.vy < 0) moi.vy = 0; } // Lumi : étoile filante
      else {
        if (moi.dash) { moi.dash = null; moi.vx *= 0.2; moi.vz *= 0.2; }
        moi.vx += (dx * vit - moi.vx) * k;
        moi.vz += (dz * vit - moi.vz) * k;
      }
      // saut : plus haut avec Zephyr (vent), très haut dans la bulle de Goutte ; impossible dans les ronces
      if (touches.has('Space') && moi.auSol && gele > 0.2) { moi.vy = bulle ? EAU.saut : monEsprit === 'vent' ? plusFort(9.2, VENT.saut, forceEsprit(moi.esprit)) : don(moi.esprit, 'saut', 9.2); moi.auSol = false; moi.accroupi = false; }
      // Filou (mobilité) : double saut (appuyer encore une fois en l'air)
      const espace = touches.has('Space'), appuiNeuf = espace && !moi.espacePrec;
      if (appuiNeuf && !moi.auSol && !moi.sansChute && moi.esprit && (moi.esprit.type === 'mobilite' || don(moi.esprit, 'doubleSaut')) && !moi.doubleSaut && moi.vy < 7) {
        moi.vy = 9.5; moi.doubleSaut = true; son('saut', 0.5);
        for (let i = 0; i < 12; i++) particules.ajouter({ x: moi.x, y: moi.y + 0.1, z: moi.z, vx: (Math.random() - 0.5) * 4, vy: -0.5, vz: (Math.random() - 0.5) * 4, couleur: '#eaffe0', forme: 2, taille: 0.3, tailleFin: 0.05, vie: 0.5, additif: true });
      }
      if (moi.auSol) moi.doubleSaut = false;
      moi.espacePrec = espace;
      const etaitEnLair = !moi.auSol, vyAvant = moi.vy;
      moi.vy -= 25 * (etat.regles.gravite || 1) * dt; // mode Lune : gravité faible
      monde.deplacer(moi, dt);
      if (etaitEnLair && moi.auSol && bulle && vyAvant < -6) { moi.vy = EAU.rebond; moi.auSol = false; moi.sansChute = true; son('saut', 0.5); poussiere(moi.x, moi.y, moi.z, 6); } // la bulle rebondit
      else if (etaitEnLair && moi.auSol) {
        if (vyAvant < -9) poussiere(moi.x, moi.y, moi.z, 8);
        // dégâts de chute (sauf après un champignon)
        if (vyAvant < -17 && !moi.sansChute && !moi.dansEau && !etat.options.entrainement && !etat.regles.sansChute && !(moi.esprit && (moi.esprit.type === 'mobilite' || don(moi.esprit, 'chute')))) { reseau.versHote({ t: 'chute', deg: Math.round((-vyAvant - 17) * 5) }); son('chute'); etat.secousse = Math.max(etat.secousse, 0.4); }
        moi.sansChute = false;
      }
      // champignons rebondissants
      for (const t of monde.trampolines || []) {
        if (Math.abs(moi.x - t.x) > 1.3 || Math.abs(moi.z - t.z) > 1.3) continue;
        if (Math.hypot(moi.x - t.x, moi.z - t.z) < 1.25 && moi.y < t.y + 1.25 && moi.y > t.y - 0.6 && moi.vy <= 0.5) {
          moi.vy = 24; moi.auSol = false; moi.y = t.y + 1.26; moi.sansChute = true; moi.accroupi = false; moi.emote = null; t.anim = 1;
          son('rebond'); etat.stats.rebonds++;
          for (let i = 0; i < 16; i++) particules.ajouter({ x: t.x, y: t.y + 1.2, z: t.z, vx: (Math.random() - 0.5) * 5, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 5, couleur: i % 2 ? '#e7a6ff' : '#fff2a8', forme: 2, taille: 0.35, tailleFin: 0.05, vie: 0.8, additif: true, gravite: 4 });
          if (!etat.rebondDit) { etat.rebondDit = true; annonceObjet(tactile ? '⤴ en l\'air pour ouvrir le deltaplane !' : 'Espace en l\'air pour ouvrir le deltaplane !'); }
        }
      }
      // deltaplane après un rebond
      // (Nimbo : un nouvel appui sur Espace en l'air suffit, même sans rebond)
      if (((moi.sansChute && touches.has('Space')) || (appuiNeuf && don(moi.esprit, 'planeur'))) && !moi.auSol && moi.vy < 0 && moi.y - monde.hauteurTerrain(moi.x, moi.z) > 5) { moi.ph = 'planeur'; son('saut', 0.5); }
      // bruits de pas
      const vh = Math.hypot(moi.vx, moi.vz);
      if (moi.auSol) etat.stats.distance += vh * dt;
      moi.pasSonT = (moi.pasSonT || 0) - dt;
      if (moi.auSol && vh > 2 && moi.pasSonT <= 0) { moi.pasSonT = moi.accroupi ? 0.55 : vh > 8 ? 0.27 : 0.36; son(surfacePas(moi), moi.accroupi ? 0.3 : 0.75); }
      moi.pasT = (moi.pasT || 0) - dt;
      if (moi.auSol && Math.hypot(moi.vx, moi.vz) > 8 && moi.pasT <= 0) { moi.pasT = 0.14; poussiere(moi.x, moi.y, moi.z, 1); }
      if (moi.dansEau && Math.hypot(moi.vx, moi.vz) > 1 && moi.pasT <= 0) { moi.pasT = 0.12; particules.ajouter({ x: moi.x, y: 0.1, z: moi.z, vx: (Math.random() - 0.5) * 2, vy: 2, vz: (Math.random() - 0.5) * 2, couleur: '#e8fbff', taille: 0.3, tailleFin: 0.1, vie: 0.5, gravite: 8 }); }
      if (!moi.emote) essayerAction(dt);
      majFantome();
      chercherInteraction();
      // export d'un esprit vers la collection : rester près de l'autel pendant 5 s (sinon c'est annulé)
      if (moi.export) {
        const sa = etat.sanctuaires.get(moi.export.s);
        const pres = sa && moi.esprit && Math.hypot(sa.x - moi.x, sa.z - moi.z) < PORTEE_CAPTURE + 0.6 && Math.abs(sa.y - moi.y) < 3;
        if (!pres) { moi.export = null; if (moi.esprit) annonceObjet('✨ Export annulé : reste près de l’autel'); }
        else if (!moi.export.envoye) {
          moi.export.t += dt;
          if (Math.random() < dt * 14) etincellesEsprit(sa.x, sa.y + sa.mesh.userData.hauteur, sa.z, moi.esprit.type, 1, 2.5);
          if (moi.export.t >= EXPORT.duree) {
            moi.export.envoye = true;
            reseau.versHote({ t: 'exporter', id: sa.id, x: arrondi(moi.x), y: arrondi(moi.y), z: arrondi(moi.z) });
            const demande = moi.export;
            setTimeout(() => { if (moi.export === demande) moi.export = null; }, 2000); // l'hôte n'a pas répondu : on pourra réessayer
          }
        }
      }
      break;
    }
  }
  if (moi.ph !== 'sol' && fantome) fantome.visible = false;
  if (phAvant !== 'sol' && moi.ph === 'sol') { poussiere(moi.x, moi.y, moi.z, 14); son('saut', 0.3); moi.sansChute = false; }
  if (moi.ph === 'chute' || moi.ph === 'planeur') trainee(moi, moi.look.trainee, dt);
  // vent pendant la chute (son + petites lignes qui défilent)
  const kVent = moi.ph === 'chute' ? (sprint ? 1 : 0.65) : moi.ph === 'planeur' ? 0.3 : 0;
  if (Math.abs(kVent - (etat.vent ?? -1)) > 0.01) { etat.vent = kVent; reglerVent(kVent); }
  if (moi.ph === 'chute') for (let i = 0; i < 3; i++) particules.ajouter({ x: moi.x + (Math.random() - 0.5) * 14, y: moi.y - 5 - Math.random() * 10, z: moi.z + (Math.random() - 0.5) * 14, couleur: '#ffffff', taille: 0.13, tailleFin: 0.05, vie: 0.35, alpha: 0.55 });

  // Modèle 3D
  const m = moi.modele;
  m.position.set(moi.x, moi.y, moi.z);
  m.rotation.y = moi.ry;
  m.visible = moi.ph !== 'dirigeable' && moi.ph !== 'mort' && !(moi.visee && it && it.objet === 'sniper');
  const objet = moi.construction ? null : it ? it.objet : null;
  tenirObjet(m, objet, it ? it.rarete : 0);
  animerPersonnage(m, dt, {
    vitesse: Math.hypot(moi.vx, moi.vz), auSol: moi.auSol, planeur: moi.ph === 'planeur', chute: moi.ph === 'chute',
    arme: objet, pitch: moi.rx, emote: moi.emote, accroupi: moi.accroupi,
  });
  effetsEmote(m);
  // émote des 250 qui ne boucle pas : elle s'arrête toute seule à la fin du clip
  const fe = moi.emote && ficheEmote(moi.emote);
  if (fe && !fe.boucle && m.userData.emoteT > (clipAnimation(fe.clip)?.duration || fe.duree) + 0.3) moi.emote = null;
}

// ---------- Effets des émotes des 250 (étoiles, bulles, flocons…) au moment prévu par la fiche ----------
const EFFETS_EMOTE = {
  etoiles: { forme: 2, couleurs: ['#ffe27a', '#ffffff', '#9fe0ff'], n: 10, vitesse: 2.2, vie: 1, taille: 0.35, additif: true },
  lucioles: { forme: 0, couleurs: ['#d9ff7a', '#fff3a0'], n: 12, vitesse: 0.8, vie: 1.8, taille: 0.25, additif: true, gravite: -0.4 },
  brume: { forme: 0, couleurs: ['#ffffff', '#dfe8f5'], n: 8, vitesse: 0.7, vie: 1.6, taille: 0.9, tailleFin: 1.8, alpha: 0.5 },
  flocons: { forme: 2, couleurs: ['#ffffff', '#cfeaff'], n: 12, vitesse: 1.2, vie: 1.6, taille: 0.25, gravite: 1.2 },
  soleil: { forme: 3, couleurs: ['#ffd23f', '#ffae1f', '#fff3b0'], n: 10, vitesse: 2.5, vie: 0.8, taille: 0.5, additif: true },
  eclat: { forme: 3, couleurs: ['#ffffff', '#ffe27a'], n: 14, vitesse: 3.5, vie: 0.6, taille: 0.4, additif: true },
  bulles: { forme: 0, couleurs: ['#bfe9ff', '#ffffff'], n: 10, vitesse: 0.9, vie: 1.6, taille: 0.3, gravite: -0.8, alpha: 0.7 },
  arcenciel: { forme: 0, couleurs: ['#ff4d4d', '#ff9a1f', '#ffe14d', '#4fe06f', '#4aa8ff', '#b552ff'], n: 12, vitesse: 1.8, vie: 1.2, taille: 0.45, additif: true },
};
const vEffet = new THREE.Vector3();
function effetsEmote(m) {
  const u = m.userData;
  const f = u.emote && ficheEmote(u.emote);
  if (!f || !f.effets || !f.effets.length || !m.visible) { u.effetT = -1; return; }
  const d = clipAnimation(f.clip)?.duration || f.duree || 1;
  const t = f.boucle ? u.emoteT % d : u.emoteT;
  const avant = u.effetT ?? -1;
  if (distCam(m.position.x, m.position.y, m.position.z) > 70) { u.effetT = t; return; }
  for (const e of f.effets) {
    const passe = t < avant ? (e.t > avant || e.t <= t) : (e.t > avant && e.t <= t);
    const r = EFFETS_EMOTE[e.type];
    if (!passe || !r) continue;
    const ancre = { tete: u.tete, coude_D: u.coudeD, coude_G: u.coudeG, epaule_D: u.bd, epaule_G: u.bg }[e.ancre];
    if (ancre) { vEffet.set(0, ancre === u.tete ? 0.25 : -0.3, 0); ancre.localToWorld(vEffet); }
    else { vEffet.copy(m.position); vEffet.y += 1; }
    for (let i = 0; i < r.n; i++) {
      const a = Math.random() * Math.PI * 2, h = Math.random() * 2 - 1, v = r.vitesse * (0.4 + Math.random() * 0.6);
      particules.ajouter({
        x: vEffet.x, y: vEffet.y, z: vEffet.z, vx: Math.cos(a) * Math.sqrt(1 - h * h) * v, vy: h * v + 0.6, vz: Math.sin(a) * Math.sqrt(1 - h * h) * v,
        couleur: r.couleurs[i % r.couleurs.length], forme: r.forme, taille: r.taille, tailleFin: r.tailleFin ?? r.taille * 0.3,
        vie: r.vie, additif: !!r.additif, alpha: r.alpha ?? 1, gravite: r.gravite || 0, frein: 1.2,
      });
    }
  }
  u.effetT = t;
}

// Bruit de pas selon le sol sous les pieds
function surfacePas(e) {
  if (e.dansEau || e.y < -0.3) return 'pasEau';
  const m = etat.monde, h = m.hauteurTerrain(e.x, e.z);
  if (e.y > h + 0.3) return 'pasBois';
  if (h < 2.2) return 'pasSable';
  const b = m.biome(e.x, e.z);
  return b === 'desert' ? 'pasSable' : b === 'neige' ? 'pasNeige' : 'pasHerbe';
}

// Petit nuage de poussière (atterrissage, course)
function poussiere(x, y, z, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2;
    particules.ajouter({ x: x + Math.cos(a) * 0.3, y: y + 0.1, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * v, vy: 0.4 + Math.random() * 0.6, vz: Math.sin(a) * v, couleur: y < 1.1 ? '#f3e3b8' : '#d8cdb4', taille: 0.5, tailleFin: 1.4, vie: 0.7, alpha: 0.5, frein: 3 });
  }
}

// Traînée de la boutique pendant la chute
const COULEURS_TRAINEE = {
  fumee: ['#ffffff', '#e1e8f0'], etincelles: ['#ffd23f', '#ffae1f', '#fff3b0'], coeurs: ['#ff5d8f', '#ff8fb1'],
  etoiles: ['#ffe27a', '#ffffff', '#9fe0ff'], arcenciel: ['#ff4d4d', '#ff9a1f', '#ffe14d', '#4fe06f', '#4aa8ff', '#b552ff'], neon2k27: ['#22e8ff', '#ff2e88', '#b026ff'],
  staff: ['#14e0a2', '#ffffff', '#0b8f68'], // ensemble Staff
  flammes_fusee: ['#ff7a1a', '#ffc53d', '#e8432e', '#fff3b0'], // collab Pizza Fusée
  pluie_d_etincelles: TRAINEE_NOUVEL_AN.couleurs, // Nouvel An 2027 (cadeau de minuit)
};
// Traînées des 250 : une case de l'atlas livré (trainees_250_v001.png) + les réglages de la fiche
let particules250 = null;
function trainee250(e, f, dt) {
  if (!particules250) particules250 = new Particules(scene, 900, { atlas: f.texture, grille: f.colonnes || 8, depuisHaut: true });
  e.traineeT = (e.traineeT || 0) - dt;
  if (e.traineeT > 0) return;
  e.traineeT = f.cadence || 0.035;
  const cases = f.cases && f.cases.length ? f.cases : [f.case || 0];
  const disp = f.dispersion ?? 0.6, vit = f.vitesse ?? 0.5;
  for (let i = 0; i < (f.nombre || 1); i++) {
    particules250.ajouter({
      x: e.x + (Math.random() - 0.5) * disp, y: e.y + 1 + (Math.random() - 0.5) * disp, z: e.z + (Math.random() - 0.5) * disp,
      vx: (Math.random() - 0.5) * 2 * vit, vy: (Math.random() - 0.5) * 2 * vit, vz: (Math.random() - 0.5) * 2 * vit,
      couleur: f.teinter === false ? '#ffffff' : f.couleurs[Math.floor(Math.random() * f.couleurs.length)],
      forme: cases[Math.floor(Math.random() * cases.length)], taille: f.taille ?? 0.5, tailleFin: f.tailleFin ?? 0.1,
      vie: f.vie ?? 1.1, gravite: f.gravite || 0, frein: f.frein || 0, alpha: f.alpha ?? 1, additif: !!f.additif,
    });
  }
}
function trainee(e, type, dt) {
  const f250 = ficheTrainee(type);
  if (f250) { trainee250(e, f250, dt); return; }
  const cs = COULEURS_TRAINEE[type];
  if (!cs) return;
  e.traineeT = (e.traineeT || 0) - dt;
  if (e.traineeT > 0) return;
  e.traineeT = type === 'arcenciel' ? 0.015 : 0.035;
  const forme = { fumee: 0, etincelles: 3, coeurs: 1, etoiles: 2, arcenciel: 0, neon2k27: 3, staff: 3, flammes_fusee: 3, pluie_d_etincelles: TRAINEE_NOUVEL_AN.forme }[type];
  const n = type === 'arcenciel' ? 1 : 2;
  for (let i = 0; i < n; i++) {
    e.traineeIdx = ((e.traineeIdx || 0) + 1) % cs.length;
    particules.ajouter({
      x: e.x + (Math.random() - 0.5) * 0.6, y: e.y + 1 + (Math.random() - 0.5) * 0.6, z: e.z + (Math.random() - 0.5) * 0.6,
      vx: (Math.random() - 0.5) * 0.6, vy: type === 'pluie_d_etincelles' ? -TRAINEE_NOUVEL_AN.chute : 0.5, vz: (Math.random() - 0.5) * 0.6,
      couleur: cs[type === 'arcenciel' ? e.traineeIdx : Math.floor(Math.random() * cs.length)], forme,
      taille: type === 'fumee' ? 0.8 : type === 'arcenciel' ? 0.9 : 0.5, tailleFin: type === 'fumee' ? 2 : 0.1,
      vie: type === 'arcenciel' ? 1.6 : type === 'pluie_d_etincelles' ? TRAINEE_NOUVEL_AN.vie : 1.1, additif: type !== 'fumee', alpha: type === 'fumee' ? 0.6 : 1,
    });
  }
}

// Rien entre les yeux et l'objet ? (pas de ramassage à travers un mur ou un plancher)
function aPortee(moi, x, y, z) {
  const ox = moi.x, oy = moi.y + 1.3, oz = moi.z;
  let dx = x - ox, dy = y - oy, dz = z - oz;
  const L = Math.hypot(dx, dy, dz);
  if (L < 0.5) return true;
  dx /= L; dy /= L; dz /= L;
  const h = etat.monde.lancerRayon(ox, oy, oz, dx, dy, dz, L, b => b.type !== 'arbre');
  return !h || h.t > L - 0.45;
}
function chercherInteraction() {
  const moi = etat.moi;
  let best = null, bd = 2.7;
  const aimant = don(moi.esprit, 'aimant', 0); // Magno : les munitions et les matériaux viennent de plus loin
  for (const b of etat.butins.values()) {
    const d = Math.hypot(b.x - moi.x, b.y - moi.y - 0.3, b.z - moi.z);
    const def = OBJETS[b.objet];
    if (aimant && d < aimant && d >= 1.8 && (def.type === 'munitions' || def.type === 'materiaux' || def.type === 'eclats')) { if (!b.demande || performance.now() - b.demande > 1500) demanderRamassage(b); continue; }
    if (d > 2.8) continue;
    if (!aPortee(moi, b.x, b.y + 0.5, b.z)) continue;
    if ((def.type === 'munitions' || def.type === 'materiaux' || def.type === 'eclats') && d < 1.8) {
      if (!b.demande || performance.now() - b.demande > 1500) demanderRamassage(b);
      continue;
    }
    // ramassage automatique (réglage) : seulement dans une case libre, et pas ce qu'on vient de jeter
    if (d < 1.6 && ramassageAuto() && performance.now() - (etat.jeteT || -1e9) > 4000 && placeLibrePour(b)) {
      if (!b.demande || performance.now() - b.demande > 1500) demanderRamassage(b);
    }
    if (d < bd) { bd = d; best = { type: 'butin', b }; }
  }
  for (const c of etat.monde.coffres) {
    if (c.ouvert) continue;
    const d = Math.hypot(c.x - moi.x, c.y - moi.y, c.z - moi.z);
    if (d < 2.8 && d < bd + 0.4 && aPortee(moi, c.x, c.y + 0.6, c.z)) { bd = d; best = { type: 'coffre', c }; }
  }
  for (const r of etat.ravitos.values()) {
    if (r.ouvert || !r.pose) continue;
    const d = Math.hypot(r.x - moi.x, r.sol - moi.y, r.z - moi.z);
    if (d < 3.2 && d < bd + 0.6 && aPortee(moi, r.x, r.sol + 0.8, r.z)) { bd = d; best = { type: 'ravito', r }; }
  }
  const cg = etat.cargo;
  if (cg && cg.phase === 'posee') {
    const d = Math.hypot(cg.x - moi.x, cg.sol - moi.y, cg.z - moi.z);
    if (d < CARGO.portee && d < bd + 0.6) { bd = d; best = { type: 'cargo', c: cg }; }
  }
  const peutExporter = moi.esprit && !moi.esprit.choisi && !etat.options.entrainement && (moi.exports | 0) < EXPORT.parPartie; // pas son esprit de départ (il est déjà à lui)
  for (const sa of etat.sanctuaires.values()) {
    const d = Math.hypot(sa.x - moi.x, sa.z - moi.z);
    if (!(d < PORTEE_CAPTURE && Math.abs(sa.y - moi.y) < 3 && d < bd + 0.6)) continue;
    // j'ai un esprit : sur un AUTRE autel je peux l'exporter vers ma collection ; sur le sien, on me dit d'aller ailleurs
    if (peutExporter && !sa.tombe) { bd = d; best = { type: sa.id === moi.esprit.autel ? 'exportAilleurs' : 'export', s: sa }; }
    else if (sa.dispo) { bd = d; best = { type: 'esprit', s: sa }; }
  }
  // trappes des passages secrets (pas pendant les 2,5 s qui suivent un passage)
  if (etat.temps >= (moi.passageT || 0)) for (const p of etat.monde.passages || []) {
    const d = Math.hypot(p.x - moi.x, p.y - moi.y, p.z - moi.z);
    if (p.vers >= 0 && d < 2.1 && d < bd + 0.3) { bd = d; best = { type: 'passage', p }; }
  }
  // indices de la prochaine collab (js/monde.js poserIndicesCollab) : E pour voir l'écran de l'indice en grand
  if (!best && etat.monde.dessinIndice) for (const p of etat.monde.pointsIndices || []) {
    if (Math.hypot(p.x - moi.x, p.z - moi.z) < p.r && Math.abs(p.y - moi.y) < 3) { best = { type: 'indice' }; break; }
  }
  etat.interaction = best;
}
// ---------- Éclats d'esprit : gardés sur le serveur d'une partie à l'autre ----------
// etat.eclatsSolde = solde du serveur ; etat.eclatsGagnes = gagnés dans cette partie (dit par l'hôte) ;
// etat.eclatsCredites = ceux de cette partie que le serveur a déjà ajoutés au solde.
const rareteDe = type => meilleuresRaretes(profil.collectionEsprits)[type] || 'commun'; // rareté de cet esprit dans ma collection
const eclatsAffiches = () => (etat.eclatsSolde | 0) + Math.max(0, (etat.eclatsGagnes | 0) - (etat.eclatsCredites | 0));
function chargerSoldeEclats() {
  if (!URL_API) return;
  soldeEclats().then(d => { etat.eclatsSolde = d.solde | 0; etat.niveauxEsprits = d.niveaux && typeof d.niveaux === 'object' ? d.niveaux : {}; etat.espritsPerdus = Array.isArray(d.perdus) ? d.perdus : []; majSoldeMenu(); majBoutonDepart(); menus.rafraichirEsprits(); }).catch(() => { /* pas de serveur : on garde ce qu'on sait */ });
}
function majSoldeMenu() {
  majEclatsAccueil(etat.eclatsSolde === undefined || etat.eclatsSolde === null ? NaN : etat.eclatsSolde); // Accueil A : 💠 du porte-monnaie
  const el = $('#soldeEclatsMenu');
  if (el) el.textContent = etat.eclatsSolde === undefined || etat.eclatsSolde === null ? '' : `💠 Tu as ${etat.eclatsSolde} éclats d'esprit : choisis un esprit de ta collection et améliore-le (⬆️). Tu en gagnes en partie (coffres, éliminations, victoire).`;
}
// Annonce au serveur ce que j'ai gagné dans la partie (le total : il n'ajoute que ce qui manque). Regroupé toutes les 2,5 s.
let minuteurEclats = null;
function envoyerGainsEclats(vite = false) {
  clearTimeout(minuteurEclats);
  if (!URL_API || !etat.partieId || etat.options.entrainement || (etat.eclatsGagnes | 0) <= (etat.eclatsCredites | 0)) return Promise.resolve();
  if (!vite) { minuteurEclats = setTimeout(() => envoyerGainsEclats(true), 2500); return Promise.resolve(); }
  const partie = etat.partieId, total = etat.eclatsGagnes | 0;
  return gagnerEclats({ partie_id: partie, total }).then(d => {
    etat.eclatsSolde = d.solde | 0;
    if (etat.partieId !== partie) return;
    etat.eclatsCredites = Math.max(etat.eclatsCredites | 0, d.credites | 0);
    if (d.plafond) {
      etat.eclatsCredites = Math.max(etat.eclatsCredites, total); // le reste ne sera pas compté : on ne le montre plus
      if (!etat.eclatsPlafondDit) { etat.eclatsPlafondDit = true; ajouterFil(`💠 Limite d'éclats atteinte (${(d.par_partie | 0) || 150} par partie, ${(d.par_jour | 0) || 600} par jour) : les autres ne comptent pas`, true); }
    }
    majSoldeMenu();
  }).catch(() => { if (etat.partieId === partie) minuteurEclats = setTimeout(() => envoyerGainsEclats(true), 10000); });
}
// ---------- Esprit de départ : choisi dans l'accueil, on part avec ; mort avec lui = perdu, à racheter ----------
const espritDepartValide = () => {
  const t = reglages.espritDepart;
  return t && ESPRITS[t] && meilleuresRaretes(profil.collectionEsprits)[t] && !(etat.espritsPerdus || []).includes(t) ? t : null;
};
function choisirEspritDepart(t) {
  reglages.espritDepart = t && ESPRITS[t] ? t : null;
  sauverReglages(); majBoutonDepart(); menus.surLook(); son('clic');
}
function majBoutonDepart() {
  const b = $('#btnEspritDepart');
  if (!b) return;
  const t = reglages.espritDepart, d = ESPRITS[t], possedes = meilleuresRaretes(profil.collectionEsprits);
  b.classList.toggle('perdu', !!(t && d && possedes[t] && (etat.espritsPerdus || []).includes(t)));
  // Accueil A (correctif du 29 déc.) : .txt-long sur PC, .txt-court sur petit écran (accueil.css) ; le texte entier dans le title
  if (t && d && possedes[t] && (etat.espritsPerdus || []).includes(t)) b.innerHTML = `💀 ${d.icone} <b>${echapper(d.nom)}</b><span class="txt-long"> est perdu : le récupérer</span><span class="txt-court"> perdu</span>`;
  else if (t && d && possedes[t]) b.innerHTML = `🎒 <span class="txt-long">Esprit de départ : </span>${d.icone} <b>${echapper(d.nom)}</b> ${NIVEAUX.etoiles[(etat.niveauxEsprits || {})[t] || 1]}`;
  else b.innerHTML = Object.keys(possedes).length ? '🎒 <span class="txt-long">Choisis un esprit de départ</span><span class="txt-court">Choisis un esprit</span>'
    : '🎒 <span class="txt-long">Esprit de départ : exporte d\'abord un esprit</span><span class="txt-court">Esprit : aucun</span>';
  const long = b.cloneNode(true); // Accueil A : le title = la version longue
  for (const s of long.querySelectorAll('.txt-court')) s.remove();
  b.title = long.textContent.replace(/\s+/g, ' ').trim() + ' (clic : page Esprits)';
}
// Je suis mort avec mon esprit de départ : il est perdu (le serveur le note)
function espritDepartPerdu(type) {
  const d = ESPRITS[type];
  etat.departActif = null;
  etat.espritsPerdus = [...new Set([...(etat.espritsPerdus || []), type])];
  const prix = PRIX_RECUPERATION[rareteDe(type)];
  if (d) { annonce(`💀 Tu as perdu ${d.nom} !`, 3, '#ff9a9a'); ajouterFil(`💀 <b style="color:${d.couleur}">${d.icone} ${d.nom}</b> est perdu : récupère-le dans l'accueil (✨ Esprits) pour ${prix} 💠`, true); }
  if (URL_API && etat.partieId) perdreEsprit({ partie_id: etat.partieId, type }).then(r => { if (Array.isArray(r.perdus)) etat.espritsPerdus = r.perdus; majBoutonDepart(); }).catch(() => {});
  majBoutonDepart();
}
// Racheter un esprit perdu avec des éclats (depuis la page Esprits)
let recuperationEnCours = false;
async function recupererEspritPerdu(type) {
  if (recuperationEnCours || !ESPRITS[type]) return null;
  recuperationEnCours = true;
  try {
    const demande = [...crypto.getRandomValues(new Uint8Array(12))].map(o => o.toString(16).padStart(2, '0')).join('');
    const d = await recupererEsprit({ demande, type, rarete: rareteDe(type) });
    etat.eclatsSolde = d.solde | 0;
    if (Array.isArray(d.perdus)) etat.espritsPerdus = d.perdus;
    const e = ESPRITS[type];
    if (!d.ok) { son('vide', 0.6); toast(`💠 Il te faut ${d.prix} éclats pour récupérer ${e.nom} (tu en as ${d.solde})`, 4000); }
    else { son('niveau'); toast(`${e.icone} ${e.nom} est de retour ! Tu peux repartir avec lui.`, 4000); menus.surLook(); }
    return d;
  } catch (er) { toast('💠 ' + er.message, 4000); return null; }
  finally { recuperationEnCours = false; majSoldeMenu(); majBoutonDepart(); menus.rafraichirEsprits(); }
}

// Améliorer un esprit de ma collection DEPUIS L'ACCUEIL (page ✨ Esprits) : je paie au serveur, qui calcule le prix selon la
// rareté et garde le nouveau niveau. En partie, l'esprit capturé aura ce niveau.
let ameliorationEnCours = false;
async function ameliorerDepuisAccueil(type) {
  const niv = (etat.niveauxEsprits && etat.niveauxEsprits[type]) || 1;
  if (ameliorationEnCours || niv >= NIVEAUX.max || !ESPRITS[type]) return null;
  if (!meilleuresRaretes(profil.collectionEsprits)[type]) { toast('Cet esprit n\'est pas encore dans ta collection', 3000); return null; }
  ameliorationEnCours = true;
  try {
    const demande = [...crypto.getRandomValues(new Uint8Array(12))].map(o => o.toString(16).padStart(2, '0')).join('');
    const d = await depenserEclats({ demande, type, niveau: niv + 1, rarete: rareteDe(type) });
    etat.eclatsSolde = d.solde | 0;
    if (d.niveau) etat.niveauxEsprits = { ...etat.niveauxEsprits, [type]: d.niveau };
    const e = ESPRITS[type];
    if (!d.ok) { son('vide', 0.6); toast(`💠 Il te faut ${d.prix} éclats d'esprit pour améliorer ${e.nom} (tu en as ${d.solde})`, 4000); }
    else { son('ameliorer'); toast(`⬆️ ${e.icone} ${e.nom} passe ${NIVEAUX.etoiles[d.niveau || niv + 1]} ! Il sera comme ça dans toutes tes parties.`, 4500); menus.surLook(); }
    return d;
  } catch (er) { toast('💠 ' + er.message, 4000); return null; }
  finally { ameliorationEnCours = false; majSoldeMenu(); menus.rafraichirEsprits(); }
}

// ---------- Les autres joueurs ----------
function majAutres(dt) {
  const k = Math.min(1, dt * 12);
  for (const a of etat.autres.values()) {
    if (!a.vivant || !a.cible) { a.modele.visible = false; if (a.lod) a.lod.visible = false; continue; }
    const c = a.cible;
    const ox = a.x, oz = a.z;
    if (Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z) > 12) {
      // un joueur au sol qui change d’endroit d’un coup (passage secret) : un nuage de poussière au départ et à l’arrivée
      if (c.ph === 'sol' && a.ph === 'sol') { if (distCam(a.x, a.y, a.z) < 60) poussiere(a.x, a.y, a.z, 10); if (distCam(c.x, c.y, c.z) < 60) poussiere(c.x, c.y, c.z, 10); }
      a.x = c.x; a.y = c.y; a.z = c.z;
    }
    else { a.x += (c.x - a.x) * k; a.y += (c.y - a.y) * k; a.z += (c.z - a.z) * k; }
    a.ry = angleVers(a.ry, c.ry, k);
    a.rx += (c.rx - a.rx) * k;
    const v = Math.hypot(a.x - ox, a.z - oz) / Math.max(dt, 0.001);
    a.vitesse = a.vitesse * 0.85 + v * 0.15;
    const m = a.modele;
    m.visible = c.ph !== 'dirigeable' && !(estInvisible(a.id) && !a.marqueur); // Suie, Shino : invisibles, sauf pour leurs coéquipiers
    m.position.set(a.x, a.y, a.z);
    m.rotation.y = a.ry;
    const [obj, rar] = String(c.a || '').split(':');
    tenirObjet(m, obj || null, +rar || 0);
    if ((c.f & 4) && !(a.f & 4)) m.userData.coup = 1;
    a.f = c.f;
    animerPersonnage(m, dt, { vitesse: a.vitesse, auSol: !!(c.f & 1), planeur: c.ph === 'planeur', chute: c.ph === 'chute', arme: obj, pitch: a.rx, emote: c.em || null, accroupi: !!(c.f & 16) });
    effetsEmote(m);
    if (a.bulle) { a.bulleT -= dt; if (a.bulleT <= 0) { m.remove(a.bulle); a.bulle.material.map.dispose(); a.bulle.material.dispose(); a.bulle = null; } }
    if ((c.ph === 'chute' || c.ph === 'planeur') && distCam(a.x, a.y, a.z) < 150) trainee(a, a.look.trainee, dt);
    if (c.ph === 'sol' && a.ph && a.ph !== 'sol' && distCam(a.x, a.y, a.z) < 60) poussiere(a.x, a.y, a.z, 10);
    a.ph = c.ph;
    const dc = Math.hypot(a.x - camera.position.x, a.z - camera.position.z);
    const et = m.userData.etiquette;
    const ami = !!a.marqueur;
    if (et) et.visible = (dc < 55 || ami) && etat.spectate !== a.id;
    if (a.marqueur) a.marqueur.visible = etat.spectate !== a.id;
    // bruits de pas des autres, pour les entendre arriver
    if ((c.f & 1) && a.vitesse > 2.5 && dc < 28 && !ami) {
      a.pasT = (a.pasT || 0) - dt;
      if (a.pasT <= 0) { a.pasT = a.vitesse > 8 ? 0.28 : 0.38; sonLoin(surfacePas(a), dc * 4); }
    }
    const loin = dc > 40;
    if (m.userData.loin !== loin) { m.userData.loin = loin; for (const d of m.userData.details) d.visible = !loin; }
    // très loin et au sol : le modèle léger remplace le vrai personnage
    const tresLoin = !a.mannequin && dc > DIST_LOD && c.ph === 'sol' && etat.spectate !== a.id && m.visible;
    const lod = tresLoin ? lodDe(a) : a.lod;
    if (lod) {
      lod.visible = tresLoin;
      if (tresLoin) { lod.position.copy(m.position); lod.rotation.y = a.ry; m.visible = false; }
    }
    if (a.mannequin) a.mannequin.mixer.update(dt);
  }
}

function majButins(dt) {
  for (const b of etat.butins.values()) {
    b.phase += dt;
    b.modele.rotation.y = b.phase * 1.2;
    b.modele.position.y = 0.55 + Math.sin(b.phase * 2) * 0.12;
    if ((b.rarete || 0) >= 3 && Math.random() < dt * 4 && distCam(b.x, b.y, b.z) < 50) {
      particules.ajouter({ x: b.x + (Math.random() - 0.5) * 0.8, y: b.y + 0.3, z: b.z + (Math.random() - 0.5) * 0.8, vy: 1.2 + Math.random(), couleur: RARETES[b.rarete].couleur, forme: 3, taille: 0.25, tailleFin: 0.05, vie: 1.2, additif: true });
    }
  }
}

// ---------- Caméra ----------
let fovVoulu = 72;
function majCamera(dt) {
  const moi = etat.moi;
  let sujet = moi, dist = 4.3, epaule = 0.75, haut = 0.3;
  if (moi.ph === 'mort' && etat.spectate && etat.autres.get(etat.spectate)) {
    sujet = etat.autres.get(etat.spectate);
  }
  const accroupi = sujet === moi ? moi.accroupi && moi.auSol : !!(sujet.f & 16);
  let px = sujet.x, py = sujet.y + (accroupi ? 1.2 : 1.65), pz = sujet.z;
  let yaw = sujet === moi ? moi.ry : sujet.ry, pitch = sujet === moi ? moi.rx : sujet.rx;
  if (sujet === moi && moi.ph === 'dirigeable') {
    const p = posDirigeable(etat.dirigeable, etat.temps);
    px = p.x; py = p.y; pz = p.z; dist = 42; epaule = 0; haut = 4;
  } else if (sujet === moi && (moi.ph === 'chute' || moi.ph === 'planeur')) {
    dist = 7; epaule = 0;
  } else if (sujet === moi && moi.ph === 'mort' && !etat.spectate) {
    dist = 9; epaule = 0;
  }
  const it = moi.inv[moi.slot];
  const lunette = sujet === moi && moi.visee && it && it.objet === 'sniper';
  if (sujet === moi && moi.visee && !lunette) { dist = 2.3; epaule = 0.85; }
  const fovBase = reglages.fov || 72;
  fovVoulu = lunette ? 16 : (sujet === moi && moi.visee ? fovBase - 16 : fovBase);
  if (sujet === moi && moi.ph === 'sol' && !moi.visee && Math.hypot(moi.vx, moi.vz) > 8.5) fovVoulu += 6;
  if (moi.ph === 'chute' && sprintActif()) fovVoulu = fovBase + 13;
  camera.fov += (fovVoulu - camera.fov) * Math.min(1, dt * (lunette ? 30 : 14));
  camera.updateProjectionMatrix();
  const emoteCam = sujet === moi && moi.emote;
  if (emoteCam) { yaw = moi.ry + Math.PI + (etat.orbite || 0); pitch = -0.15; dist = 4.6; epaule = 0; haut = -0.2; }
  camera.rotation.set(pitch, yaw, 0);
  if (lunette) {
    camera.position.set(px, sujet.y + 1.75, pz);
  } else {
    const f = directionVisee();
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let cx = px - f.x * dist + rx * epaule, cy = py - f.y * dist + haut, cz = pz - f.z * dist + rz * epaule;
    // On ne passe pas à travers les murs
    let ddx = cx - px, ddy = cy - py, ddz = cz - pz;
    const L = Math.hypot(ddx, ddy, ddz);
    if (L > 0.01 && etat.monde) {
      ddx /= L; ddy /= L; ddz /= L;
      const h = etat.monde.lancerRayon(px, py, pz, ddx, ddy, ddz, L + 0.3);
      if (h) { const t = Math.max(0.3, h.t - 0.3); cx = px + ddx * t; cy = py + ddy * t; cz = pz + ddz * t; }
    }
    // mouvement doux (sauf quand la caméra est tout près d'un mur)
    const k = 1 - Math.exp(-dt * 22);
    if (etat.camPrec && sujet === etat.camSujet && camera.position.distanceTo(etat.camPrec) < 6 && !lunette) {
      camera.position.set(etat.camPrec.x + (cx - etat.camPrec.x) * k, etat.camPrec.y + (cy - etat.camPrec.y) * k, etat.camPrec.z + (cz - etat.camPrec.z) * k);
      const dCam = camera.position.distanceTo(new THREE.Vector3(px, py, pz)), dVoulue = Math.hypot(cx - px, cy - py, cz - pz);
      if (dCam > dVoulue + 0.05) camera.position.set(cx, cy, cz);
    } else camera.position.set(cx, cy, cz);
    etat.camPrec = (etat.camPrec || new THREE.Vector3()).copy(camera.position);
    etat.camSujet = sujet;
  }
  // tremblement (tirs, explosions, chutes)
  if (etat.secousse > 0.002) {
    const k = etat.secousse;
    camera.position.x += (Math.random() - 0.5) * k * 0.35; camera.position.y += (Math.random() - 0.5) * k * 0.35; camera.position.z += (Math.random() - 0.5) * k * 0.35;
    camera.rotation.x += (Math.random() - 0.5) * k * 0.025; camera.rotation.y += (Math.random() - 0.5) * k * 0.025;
  }
  $('#lunette').style.display = lunette ? 'block' : 'none';
  // Le soleil suit le joueur pour les ombres
  placerSoleil(sujet.x, sujet.y, sujet.z);
}
const _lx = new THREE.Vector3(), _ly = new THREE.Vector3(), _lp = new THREE.Vector3();
function placerSoleil(x, y, z, demi = 70) {
  // zone des ombres : 140 m autour du joueur ; à l'accueil (vue d'avion), bien plus grande (rendu réaliste : toute
  // la vue a ses ombres) et les arbres lointains font aussi leur ombre
  // (grande zone : le soleil « virtuel » est placé plus loin, sinon une partie de l'île serait derrière lui)
  const cam = soleil.shadow.camera, recul = demi > 100 ? 560 : 160;
  if (cam.right !== demi) {
    cam.left = cam.bottom = -demi; cam.right = cam.top = demi; cam.far = demi > 100 ? recul + 200 + demi * 0.6 : 360; cam.updateProjectionMatrix();
    soleil.shadow.normalBias = 0.06 * demi / 70; soleil.shadow.bias = -0.0004 * 360 / cam.far;
  }
  if (etat.monde && etat.monde.ombresLointaines) etat.monde.ombresLointaines(demi > 100);
  // les ombres ne « grouillent » plus quand on bouge : la cible avance par pas d'un texel, dans le repère du soleil
  const pas = demi * 2 / soleil.shadow.mapSize.x;
  _lx.set(0, 1, 0).cross(dirSoleil).normalize(); _ly.copy(dirSoleil).cross(_lx).normalize();
  _lp.set(x, y, z);
  const a = Math.round(_lp.dot(_lx) / pas) * pas, b = Math.round(_lp.dot(_ly) / pas) * pas, c = _lp.dot(dirSoleil);
  _lp.copy(_lx).multiplyScalar(a).addScaledVector(_ly, b).addScaledVector(dirSoleil, c);
  x = _lp.x; y = _lp.y; z = _lp.z;
  soleil.target.position.set(x, y, z);
  soleil.position.set(x + dirSoleil.x * recul, y + dirSoleil.y * recul, z + dirSoleil.z * recul);
}

// ---------- Zone ----------
function majZone(dt) {
  if (!etat.zone) return;
  const z = etatZone(etat.zone, etat.temps);
  const r = Math.max(0.1, z.r);
  etat.meshZone.scale.set(r, 1, r);
  etat.meshZone.position.set(z.x, 150, z.z);
  const moi = etat.moi;
  const sujet = moi.ph === 'mort' && etat.spectate ? etat.autres.get(etat.spectate) || moi : moi;
  const dehors = Math.hypot(camera.position.x - z.x, camera.position.z - z.z) > z.r;
  $('#vignette').style.opacity = dehors && sujet.ph !== 'dirigeable' ? 1 : 0;
  const u = ciel.material.uniforms;
  u.uMelange.value += ((dehors ? 0.85 : 0) - u.uMelange.value) * Math.min(1, dt * 3);
  scene.fog.color.copy(cielHorizon).lerp(COULEURS_CIEL.zone, u.uMelange.value);
  const loin = brumeLoin();
  scene.fog.near = 180 * loin / 640;
  scene.fog.far = loin - u.uMelange.value * loin * 0.75;
  etat.meshZone.material.uniforms.uTemps.value = etat.temps;
  etat.meshZone.material.uniforms.uRayon.value = r;
  etat.meshZone.visible = z.r < DEMI * 1.2 && z.deg > 0; // Modes : (une zone qui ne fait pas mal n'a pas de mur)
  if (z.etape !== etat.etapeZone || z.retrecit !== etat.retrecit) {
    if (etat.etapeZone !== -1 && moi.ph !== 'mort') {
      if (z.retrecit) { annonce('⚠️ La zone se resserre !', 3, '#c58bff'); son('zone'); }
      else if (z.etape < etat.zone.length) annonce('Nouvelle zone sur la carte', 2.5, '#ffffff');
    }
    etat.etapeZone = z.etape; etat.retrecit = z.retrecit;
  }
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  if (etat.equipes > 1 && etat.modeEtat) { // Modes : scores des deux équipes, chrono
    const s = etat.modeEtat.scores || [0, 0, 0], noms = etat.regles.nomsEquipes || ['Rouges', 'Bleus'], c = etat.regles.couleursEquipes || ['#e8413c', '#3c7be8'];
    const reste = etat.modeEtat.fin ? Math.max(0, etat.modeEtat.fin - etat.temps) : 0;
    $('#infoZone').innerHTML = `<b style="color:${c[0]}">${noms[0]} ${s[1] | 0}</b> · <b style="color:${c[1]}">${s[2] | 0} ${noms[1]}</b> · but <b>${etat.options.objectif | 0}</b>`
      + (etat.modeEtat.prolongation ? ' · ⚖️ <b>point en or</b>' : '') + (reste ? ` · ⏱️ <b>${mmss(reste)}</b>` : '');
  } else if (etat.regles.reapparition) {
    let meilleur = 0; for (const n of etat.kills.values()) meilleur = Math.max(meilleur, n);
    $('#infoZone').innerHTML = `🔁 Toi <b>${etat.moi ? etat.moi.kills : 0}</b> · meilleur <b>${meilleur}</b> · but <b>${etat.options.objectif | 0}</b>`;
  } else $('#infoZone').innerHTML = z.retrecit ? `🌀 La zone avance · <b>${mmss(z.dans)}</b>`
    : z.dans > 1e6 ? '' : z.dans > 0 ? `🌀 Zone dans <b>${mmss(z.dans)}</b>` : '🌀 Zone finale !';
  etat.zoneEtat = z;
}

// ---------- Carte ----------
// Modes : la moitié du carré montré par la grande carte (l'île entière, ou le rayon de jeu d'une carte de mode + 10 %)
const demiCarte = () => (etat.monde && etat.monde.carteFinie ? Math.min(DEMI, etat.monde.rayonJeu * 1.1) : DEMI);
function dessinerCarte(cv, centreX, centreZ, vue, grand) {
  const g = cv.getContext('2d');
  const T = cv.width;
  const x0 = centreX - vue / 2, z0 = centreZ - vue / 2;
  const P = (x, z) => [(x - x0) / vue * T, (z - z0) / vue * T];
  g.fillStyle = '#2a9fd8'; g.fillRect(0, 0, T, T);
  if (etat.imageCarte) {
    const ech = etat.imageCarte.width / (DEMI * 2);
    g.drawImage(etat.imageCarte, (x0 + DEMI) * ech, (z0 + DEMI) * ech, vue * ech, vue * ech, 0, 0, T, T);
  }
  if (etat.module) appeler(etat.module, 'client', 'dessinerCarte', ctxMode(), g, P); // Modes : couloirs, bases…
  const z = etat.zoneEtat;
  if (z) {
    const [zx, zy] = P(z.x, z.z);
    g.save();
    g.beginPath(); g.rect(0, 0, T, T); g.arc(zx, zy, Math.max(0, z.r) / vue * T, 0, Math.PI * 2);
    g.fillStyle = 'rgba(130,50,220,.45)'; g.fill('evenodd');
    g.restore();
    const [cx, cy] = P(z.cx, z.cz);
    g.strokeStyle = '#fff'; g.lineWidth = grand ? 3 : 2;
    g.beginPath(); g.arc(cx, cy, Math.max(0.5, z.cr / vue * T), 0, Math.PI * 2); g.stroke();
  }
  const moi = etat.moi;
  if (etat.dirigeable && etat.temps < etat.dirigeable.duree + 2) {
    const d = etat.dirigeable;
    const [ax, ay] = P(d.ax, d.az), [bx, by] = P(d.bx, d.bz);
    g.setLineDash([8, 6]); g.strokeStyle = '#ffd23f'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
    const p = posDirigeable(d, etat.temps);
    const [qx, qy] = P(p.x, p.z);
    g.fillStyle = '#ff7b39'; g.beginPath(); g.arc(qx, qy, grand ? 8 : 5, 0, Math.PI * 2); g.fill();
  }
  // champignons, fontaines de soin, ravitaillements, repère, coéquipiers
  if (etat.monde && grand) {
    for (const t of etat.monde.trampolines || []) { const [x, y] = P(t.x, t.z); g.fillStyle = '#c44dff'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); g.stroke(); }
    for (const so of etat.monde.sources || []) { const [x, y] = P(so.x, so.z); g.fillStyle = '#0b3d2a'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.fillStyle = '#5bffb0'; g.fillRect(x - 5, y - 1.5, 10, 3); g.fillRect(x - 1.5, y - 5, 3, 10); }
  }
  // passages secrets déjà empruntés pendant cette partie (les autres restent secrets)
  if (etat.monde) for (const id of etat.passagesVus) {
    const p = etat.monde.passages[id];
    if (!p) continue;
    const [x, y] = P(p.x, p.z), k = grand ? 6 : 4;
    if (x < -8 || y < -8 || x > T + 8 || y > T + 8) continue;
    g.fillStyle = '#10242b'; g.strokeStyle = '#7fe9ff'; g.lineWidth = 2;
    g.fillRect(x - k, y - k, k * 2, k * 2); g.strokeRect(x - k, y - k, k * 2, k * 2);
  }
  const cgo = etat.cargo;
  if (cgo && cgo.phase !== 'attente' && cgo.phase !== 'ouverte') {
    const [x, y] = P(cgo.x, cgo.z), k = grand ? 9 : 6;
    g.fillStyle = '#ffad1f'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y - k); g.lineTo(x + k, y); g.lineTo(x, y + k); g.lineTo(x - k, y); g.closePath(); g.fill(); g.stroke();
    if (cgo.volVisible) { const [vx, vy] = P(cgo.volX, cgo.volZ); g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(vx, vy, grand ? 6 : 4, 0, 7); g.fill(); g.stroke(); }
  }
  for (const r of etat.ravitos.values()) {
    if (r.ouvert) continue;
    const [x, y] = P(r.x, r.z), k = grand ? 7 : 5;
    g.fillStyle = '#c44dff'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.fillRect(x - k, y - k, k * 2, k * 2); g.strokeRect(x - k, y - k, k * 2, k * 2);
  }
  for (const sa of etat.sanctuaires.values()) {
    const [x, y] = P(sa.x, sa.z), k = grand ? 9 : 5.5;
    if (x < -12 || y < -12 || x > T + 12 || y > T + 12) continue;
    const d = ESPRITS[sa.type];
    g.fillStyle = sa.dispo ? d.couleur : 'rgba(95,95,110,.85)'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y - k); g.lineTo(x + k, y); g.lineTo(x, y + k); g.lineTo(x - k, y); g.closePath(); g.fill(); g.stroke();
    if (grand && sa.dispo) { g.font = '15px system-ui'; g.textAlign = 'center'; g.fillText(d.icone, x, y - k - 4); }
  }
  if (etat.repere) {
    const [x, y] = P(etat.repere.x, etat.repere.z), k = grand ? 1.4 : 1;
    g.fillStyle = '#ffd23f'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - 6 * k, y - 11 * k); g.arc(x, y - 13 * k, 6.5 * k, Math.PI * 0.85, Math.PI * 2.15); g.closePath(); g.fill(); g.stroke();
  }
  // Zyeuto, Résono, Clac : les ennemis proches ; plus loin pendant un pouvoir de vision (Zyeuto, Houhou)
  const loinEnnemis = moi && moi.esprit && moi.ph !== 'mort' ? (etat.temps < (etat.visionJusqua || 0) ? etat.visionRayon || VISION.pouvoir : moi.esprit.type === 'vision' ? Math.round(VISION.passif * forceEsprit(moi.esprit)) : don(moi.esprit, 'carteEnnemis', 0)) : 0;
  if (loinEnnemis) {
    const loin = loinEnnemis;
    for (const a of etat.autres.values()) {
      if (!a.vivant || !a.cible || a.marqueur || etat.orbes.get(a.id)?.type === 'ombre' || Math.hypot(a.x - moi.x, a.z - moi.z) > loin) continue;
      const [x, y] = P(a.x, a.z);
      g.fillStyle = '#ff6ef0'; g.strokeStyle = '#3a0636'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, grand ? 5 : 3.5, 0, 7); g.fill(); g.stroke();
    }
  }
  // Pépite (chance) : les coffres encore fermés autour de moi
  const loinCoffres = moi && moi.esprit && moi.ph !== 'mort' ? (moi.esprit.type === 'chance' ? Math.round(CHANCE.passif * forceEsprit(moi.esprit)) : don(moi.esprit, 'carteCoffres', 0)) : 0; // Pépite, Houhou, Coco
  if (loinCoffres && etat.monde) {
    for (const c of etat.monde.coffres) {
      if (c.ouvert || Math.hypot(c.x - moi.x, c.z - moi.z) > loinCoffres) continue;
      const [x, y] = P(c.x, c.z), t = grand ? 4 : 3;
      g.fillStyle = '#ffc83d'; g.strokeStyle = '#5a3d00'; g.lineWidth = 1.5; g.fillRect(x - t, y - t, t * 2, t * 2); g.strokeRect(x - t, y - t, t * 2, t * 2);
    }
  }
  for (const a of etat.autres.values()) {
    if (!a.vivant || !a.marqueur || !a.cible) continue;
    const [x, y] = P(a.x, a.z);
    g.fillStyle = '#4fff7a'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, grand ? 6 : 4.5, 0, 7); g.fill(); g.stroke();
  }
  if (etat.monde) {
    g.font = `bold ${grand ? 15 : 10}px system-ui`; g.textAlign = 'center';
    for (const l of etat.monde.lieux) {
      const [lx, ly] = P(l.x, l.z);
      if (lx < -40 || ly < -10 || lx > T + 40 || ly > T + 10) continue;
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(l.nom, lx, ly);
      g.fillStyle = '#fff'; g.fillText(l.nom, lx, ly);
    }
  }
  if (moi) {
    const s = moi.ph === 'mort' && etat.spectate ? etat.autres.get(etat.spectate) : moi;
    if (s) {
      const [mx, my] = P(s.x, s.z);
      g.save(); g.translate(mx, my); g.rotate(-s.ry);
      g.fillStyle = '#ffd23f'; g.strokeStyle = '#000'; g.lineWidth = 2;
      const k = grand ? 1.5 : 1;
      g.beginPath(); g.moveTo(0, -9 * k); g.lineTo(6 * k, 7 * k); g.lineTo(0, 3 * k); g.lineTo(-6 * k, 7 * k); g.closePath();
      g.fill(); g.stroke(); g.restore();
    }
  }
}

// ---------- HUD ----------
let annonceT = 0, annonceObjetT = 0, marqueurT = 0;
function annonce(texte, duree = 2, couleur = '#ffd23f') {
  const a = $('#annonce');
  a.textContent = texte; a.style.color = couleur; a.style.opacity = 1;
  annonceT = duree;
}
function annonceObjet(texte) {
  const n = $('#nomObjet');
  n.textContent = texte;
  annonceObjetT = 1.6;
}
function marqueur(tete) {
  const m = $('#marqueur');
  m.classList.toggle('tete', tete); m.style.opacity = 1;
  marqueurT = 0.15;
}
function ajouterFil(html, important) {
  const fil = $('#fil');
  const d = document.createElement('div');
  d.innerHTML = html;
  if (important) d.className = 'moi';
  fil.appendChild(d);
  while (fil.children.length > 6) fil.firstChild.remove();
  setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 600); }, 7000);
}
const degatsListe = [];
function afficherDegats(x, y, z, deg, tete, bouclier) {
  const el = document.createElement('div');
  el.textContent = Math.round(deg);
  if (tete) el.className = 'tete'; else if (bouclier) el.className = 'bouclier';
  $('#degats').appendChild(el);
  degatsListe.push({ el, x: x + (Math.random() - 0.5) * 0.6, y, z, t: 0 });
}
function majDegats(dt) {
  majBarres(dt);
  for (let i = degatsListe.length - 1; i >= 0; i--) {
    const d = degatsListe[i];
    d.t += dt;
    if (d.t > 0.9) { d.el.remove(); degatsListe.splice(i, 1); continue; }
    vTmp.set(d.x, d.y + d.t * 1.2, d.z).project(camera);
    if (vTmp.z > 1) { d.el.style.display = 'none'; continue; }
    d.el.style.display = 'block';
    d.el.style.left = (vTmp.x * 0.5 + 0.5) * innerWidth + 'px';
    d.el.style.top = (-vTmp.y * 0.5 + 0.5) * innerHeight + 'px';
    d.el.style.opacity = 1 - Math.max(0, d.t - 0.5) / 0.4;
  }
}

let signatureBarre = '';
function construireBarreObjets() {
  const moi = etat.moi;
  if (!moi) return;
  const sig = JSON.stringify([moi.inv, moi.slot, moi.construction]);
  if (sig === signatureBarre) return;
  signatureBarre = sig;
  const bar = $('#objets');
  bar.innerHTML = '';
  moi.inv.forEach((it, i) => {
    const c = document.createElement('div');
    c.className = 'case' + (i === moi.slot && !moi.construction ? ' choisie' : '');
    if (it) {
      const def = OBJETS[it.objet];
      const coul = RARETES[it.rarete || 0].couleur;
      c.style.borderColor = coul;
      c.style.background = `linear-gradient(transparent 40%, ${coul}66)`;
      let img = def.icone;
      try { img = `<img src="${apercu.miniatureObjet(it.objet, it.rarete || 0, it.objet === 'pioche' ? moi.look.pioche : '')}" alt="">`; } catch (e) { /* emoji */ }
      c.innerHTML = `<span class="num">${i + 1}</span>${img}${it.qte ? `<span class="qte">×${it.qte}</span>` : ''}`;
    } else c.innerHTML = `<span class="num">${i + 1}</span>`;
    c.addEventListener('pointerdown', e => { e.stopPropagation(); if (enJeu()) choisirSlot(i); });
    bar.appendChild(c);
  });
  const it = moi.inv[moi.slot];
  if (!annonceObjetT) {
    $('#nomObjet').innerHTML = moi.construction ? `🔨 Construction : <b>${moi.construction}</b> (10 🪵)` : it ? `<span style="color:${RARETES[it.rarete || 0].couleur}">${OBJETS[it.objet].nom}${OBJETS[it.objet].type === 'arme' ? ' · ' + RARETES[it.rarete || 0].nom : ''}</span>` : '';
  }
  majAideConstr();
}

let hudT = 0;
function majHUD(dt) {
  const moi = etat.moi;
  annonceT -= dt; if (annonceT <= 0) $('#annonce').style.opacity = 0;
  if (annonceObjetT > 0) { annonceObjetT -= dt; if (annonceObjetT <= 0) { annonceObjetT = 0; signatureBarre = ''; construireBarreObjets(); } }
  marqueurT -= dt; if (marqueurT <= 0) $('#marqueur').style.opacity = 0;
  const fl = $('#flash'); fl.style.opacity = Math.max(0, (+fl.style.opacity || 0) - dt * 2.5);
  // Barres de vie
  $('#barrePv').style.width = Math.max(0, moi.pv) + '%';
  $('#txtPv').textContent = Math.max(0, Math.ceil(moi.pv));
  $('#barreBouclier').style.width = moi.bouclier + '%';
  $('#txtBouclier').textContent = Math.ceil(moi.bouclier);
  $('#coeur').classList.toggle('actif', moi.ph === 'sol' && moi.pv > 0 && moi.pv <= 30);
  // Munitions
  const it = moi.inv[moi.slot];
  const mun = $('#munitions');
  const defIt = it ? OBJETS[it.objet] : null;
  if (moi.construction) mun.innerHTML = '🔨';
  else if (defIt && defIt.type === 'arme') mun.innerHTML = moi.rechargeT > 0 ? '<small>Recharge…</small>' : `${it.mun}<small> / ${moi.munitions}</small>`;
  else if (defIt && defIt.type === 'lancer') mun.innerHTML = `${it.qte}<small> ${defIt.icone}</small>`;
  else mun.innerHTML = `<small>${moi.munitions} 📦</small>`;
  // chargeur presque vide : ça clignote
  mun.classList.toggle('peu', !!(defIt && defIt.type === 'arme' && defIt.chargeur > 1 && moi.rechargeT <= 0 && it.mun <= Math.ceil(defIt.chargeur * 0.25)));
  // battement de cœur quand la vie est basse
  if (moi.ph === 'sol' && moi.pv > 0 && moi.pv <= 25) { etat.coeurT = (etat.coeurT || 0) - dt; if (etat.coeurT <= 0) { etat.coeurT = 0.95; son('coeur', 0.8); } }
  $('#mats b').textContent = moi.mats;
  $('#eclats b').textContent = eclatsAffiches();
  // Viseur
  let ecart = 6;
  if (it && OBJETS[it.objet].type === 'arme' && !moi.construction) {
    const focale = (innerHeight / 2) / Math.tan(camera.fov * Math.PI / 360);
    ecart = 4 + Math.tan(dispersionActuelle(OBJETS[it.objet])) * focale;
  }
  const v = $('#viseur');
  v.style.display = moi.ph === 'sol' && !(moi.visee && it && it.objet === 'sniper') ? 'block' : 'none';
  v.querySelector('.g').style.left = -(ecart + 10) + 'px';
  v.querySelector('.d').style.left = ecart + 'px';
  v.querySelector('.h1').style.top = -(ecart + 10) + 'px';
  v.querySelector('.b').style.top = ecart + 'px';
  v.style.setProperty('--viseur', reglages.couleurViseur || '#ffffff');
  // Progression (soin, recharge) : barre + anneau autour du viseur
  const pr = $('#progression');
  let kAnneau = -1;
  if (moi.conso) {
    pr.style.display = 'block';
    kAnneau = moi.conso.t / moi.conso.duree;
    pr.firstElementChild.style.width = (kAnneau * 100) + '%';
    pr.lastElementChild.textContent = OBJETS[moi.inv[moi.conso.slot]?.objet]?.nom || '';
  } else if (moi.export) {
    pr.style.display = 'block';
    kAnneau = Math.min(1, moi.export.t / EXPORT.duree);
    pr.firstElementChild.style.width = (kAnneau * 100) + '%';
    pr.lastElementChild.textContent = 'Export de l’esprit…';
  } else if (moi.rechargeT > 0) {
    pr.style.display = 'block';
    kAnneau = 1 - moi.rechargeT / moi.rechargeTotal;
    pr.firstElementChild.style.width = (kAnneau * 100) + '%';
    pr.lastElementChild.textContent = 'Recharge';
  } else pr.style.display = 'none';
  const anneau = $('#anneau');
  anneau.style.display = kAnneau >= 0 && moi.ph === 'sol' ? 'block' : 'none';
  if (kAnneau >= 0) anneau.querySelector('circle').style.strokeDashoffset = 100.5 * (1 - kAnneau);
  // Invitation (E)
  const inv = $('#invite');
  const ia = etat.interaction;
  const kE = tactile ? '👆' : `<kbd>${L('KeyE')}</kbd>`;
  if (moi.ph === 'sol' && ia) {
    inv.style.display = 'block';
    if (ia.type === 'coffre') inv.innerHTML = `${kE} Ouvrir le coffre${ia.c.dore ? ' <b style="color:#ffd23f">doré</b> 🌟' : ' ✨'}`;
    else if (ia.type === 'ravito') inv.innerHTML = `${kE} Ouvrir le <b style="color:#d18bff">ravitaillement</b> 📦`;
    else if (ia.type === 'cargo') inv.innerHTML = `${kE} Ouvrir la <b style="color:#ffad1f">cargaison</b> 📦✨`;
    else if (ia.type === 'indice') inv.innerHTML = `${kE} Regarder l'<b style="color:#5ef3ff">indice</b> 🔍`;
    else if (ia.type === 'export' || ia.type === 'exportAilleurs') {
      const d = ESPRITS[moi.esprit && moi.esprit.type] || ESPRITS.soin, nom = `<b style="color:${d.couleur}">${d.icone} ${d.nom}</b>`;
      inv.innerHTML = ia.type === 'exportAilleurs' ? `✨ Pour exporter ${nom}, va sur un <b>autre</b> autel`
        : moi.export ? `✨ Export de ${nom}… reste près de l’autel` : `${kE} Exporter ${nom} vers ta collection <small>(reste ${EXPORT.duree} s près de l’autel)</small>`;
    }
    else if (ia.type === 'passage') inv.innerHTML = `${kE} Prendre le <b style="color:#7fe9ff">passage secret</b> 🕳️ <small>→ ${ia.p.nom}</small>`;
    else if (ia.type === 'esprit') { const d = ESPRITS[ia.s.type]; inv.innerHTML = `${kE} Capturer <b style="color:${d.couleur}">${d.icone} ${d.nom}${ia.s.niv > 1 ? ' <span style="color:#ffd23f">' + NIVEAUX.etoiles[ia.s.niv] + '</span>' : ''}</b> <small>(esprit de ${d.role.toLowerCase()})</small>`; }
    else {
      const def = OBJETS[ia.b.objet];
      const r = RARETES[ia.b.rarete || 0];
      inv.innerHTML = `${kE} Ramasser <span style="color:${r.couleur}">${def.nom}${def.type === 'arme' ? ' (' + r.nom + ')' : ''}${ia.b.qte > 1 ? ' ×' + ia.b.qte : ''}</span>`;
    }
  } else inv.style.display = 'none';
  // Dirigeable
  const id = $('#infoDirigeable');
  if (moi.ph === 'dirigeable') {
    id.classList.remove('cache');
    id.innerHTML = `🎈 ${tactile ? 'Touche <b>🪂</b>' : 'Appuie sur <kbd>Espace</kbd>'} pour sauter · ${Math.max(0, Math.ceil(etat.dirigeable.duree - etat.temps))} s`;
  } else if (moi.ph === 'chute') {
    id.classList.remove('cache');
    id.innerHTML = tactile ? '<b>🪁</b> ouvrir le deltaplane · joystick à fond : plonger' : `<kbd>Espace</kbd> ouvrir le deltaplane · <kbd>Maj</kbd> plonger`;
  } else if (etat.temps < (moi.attenteJusqua || 0)) { // Modes
    id.classList.remove('cache');
    id.innerHTML = `💫 Réapparition dans <b>${Math.ceil(moi.attenteJusqua - etat.temps)}</b> s`;
  } else if (moi.emote) {
    id.classList.remove('cache');
    id.innerHTML = tactile ? '💃 Émote · glisse le doigt pour tourner autour · 💃 pour arrêter' : `💃 Émote · bouge la souris pour tourner autour · <kbd>${L('KeyB')}</kbd> pour arrêter`;
  } else id.classList.add('cache');
  dessinerBoussole();
  majRepere();
  majTuto(dt);
  // Compteurs + cartes (moins souvent)
  hudT -= dt;
  if (hudT <= 0) {
    hudT = 0.08;
    $('#nbVivants').textContent = '👤 ' + etat.vivants;
    $('#nbKills').textContent = '💀 ' + moi.kills;
    $('#chrono').textContent = `⏱️ ${Math.floor(etat.temps / 60)}:${String(Math.floor(etat.temps % 60)).padStart(2, '0')}`;
    $('#ping').textContent = !reseau.estHote && etat.ping ? `📶 ${etat.ping} ms` : '';
    const s = sujetVue();
    dessinerCarte($('#carte'), s.x, s.z, moi.ph === 'dirigeable' ? demiCarte() * 2 : 160, false);
    if (etat.grandeCarte) dessinerCarte($('#grandeCarte canvas'), 0, 0, demiCarte() * 2, true);
    majFlecheZone();
    majTactile();
    // viseur rouge quand il y a un ennemi dessous
    const arme = it && OBJETS[it.objet].type === 'arme' && !moi.construction && moi.ph === 'sol';
    v.classList.toggle('ennemi', !!(arme && rayonVisee(directionVisee(), 220).cible));
    etat.tableauT = (etat.tableauT || 0) - 0.08;
    if (etat.tableau && etat.tableauT <= 0) { etat.tableauT = 0.3; majTableau(); }
  }
  // images par seconde
  if (reglages.fps) {
    etat.fpsN = (etat.fpsN || 0) + 1; etat.fpsT = (etat.fpsT || 0) + dt;
    if (etat.fpsT >= 0.5) { $('#fps').textContent = Math.round(etat.fpsN / etat.fpsT) + ' i/s'; etat.fpsN = 0; etat.fpsT = 0; }
  }
}

// ---------- Envoi de mon état ----------
function envoyerEtat(dt) {
  const moi = etat.moi;
  etat.envoiT += dt;
  if (etat.envoiT < 0.05 || moi.ph === 'mort') return;
  etat.envoiT = 0;
  const it = moi.inv[moi.slot];
  const f = (moi.auSol ? 1 : 0) | (moi.visee ? 2 : 0) | (moi.coup > 0 ? 4 : 0) | (moi.conso ? 8 : 0) | (moi.accroupi && moi.auSol ? 16 : 0);
  reseau.versHote({
    t: 'etat', x: arrondi(moi.x), y: arrondi(moi.y), z: arrondi(moi.z), ry: arrondi(moi.ry), rx: arrondi(moi.rx),
    f, a: moi.construction || !it ? '' : it.objet + ':' + (it.rarete || 0), ph: moi.ph, em: moi.emote || '',
  });
}

// ---------- Explosifs : roquettes et grenades ----------
const geoRoquette = new THREE.CylinderGeometry(0.075, 0.075, 0.6, 8).rotateX(Math.PI / 2);
const matRoquette = new THREE.MeshLambertMaterial({ color: '#4d5a3a' });
const geoOgive = new THREE.ConeGeometry(0.075, 0.2, 8).rotateX(Math.PI / 2).translate(0, 0, 0.4);
const matOgive = new THREE.MeshLambertMaterial({ color: '#e74c3c' });
const matFeu = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb03a').multiplyScalar(2), toneMapped: false });
function lancerProjectile(p) {
  // roquette : v = point d'arrivée ; grenade : v = vitesse de départ
  const g = new THREE.Group();
  if (p.type === 'roquette') {
    const feu = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), matFeu); feu.position.z = -0.35;
    g.add(new THREE.Mesh(geoRoquette, matRoquette), new THREE.Mesh(geoOgive, matOgive), feu);
    g.position.set(p.o[0], p.o[1], p.o[2]);
    g.lookAt(p.v[0], p.v[1], p.v[2]);
  } else {
    const m = modeleObjet('grenade', 1); m.scale.setScalar(1.4); g.add(m);
    g.position.set(p.o[0], p.o[1], p.o[2]);
  }
  scene.add(g);
  etat.projectiles.push({ ...p, g, t: 0, x: +p.o[0], y: +p.o[1], z: +p.o[2], vx: +p.v[0], vy: +p.v[1], vz: +p.v[2] });
}
function majProjectiles(dt) {
  for (let n = etat.projectiles.length - 1; n >= 0; n--) {
    const p = etat.projectiles[n];
    p.t += dt;
    if (p.type === 'roquette') {
      const k = Math.min(1, p.t / Math.max(0.01, p.duree));
      p.x = p.o[0] + (p.v[0] - p.o[0]) * k; p.y = p.o[1] + (p.v[1] - p.o[1]) * k; p.z = p.o[2] + (p.v[2] - p.o[2]) * k;
      p.g.position.set(p.x, p.y, p.z);
      particules.ajouter({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 0.4, vy: 0.3, vz: (Math.random() - 0.5) * 0.4, couleur: '#d0d0d0', taille: 0.45, tailleFin: 1.5, vie: 0.9, alpha: 0.5, frein: 2 });
      particules.ajouter({ x: p.x, y: p.y, z: p.z, couleur: '#ffb03a', forme: 3, taille: 0.35, tailleFin: 0.05, vie: 0.15, additif: true });
    } else if (etat.monde) {
      const avant = p.rebonds || 0;
      simulerGrenade(etat.monde, p, Math.min(dt, 0.05));
      if ((p.rebonds || 0) > avant && p.rebonds < 5) sonLoin('pasBois', distCam(p.x, p.y, p.z) * 2);
      p.g.position.set(p.x, p.y, p.z);
      p.g.rotation.x += dt * 9 * Math.min(1, Math.hypot(p.vx, p.vz));
      if (Math.random() < 0.4) particules.ajouter({ x: p.x, y: p.y + 0.15, z: p.z, vy: 0.4, couleur: '#ff5d5d', forme: 3, taille: 0.16, tailleFin: 0.02, vie: 0.4, additif: true });
    }
    if (p.t >= p.duree) {
      if (p.mien) reseau.versHote({ t: 'explosion', x: arrondi(p.x), y: arrondi(p.y), z: arrondi(p.z), arme: p.type === 'roquette' ? 'roquettes' : 'grenade' });
      scene.remove(p.g);
      etat.projectiles.splice(n, 1);
    }
  }
}
// Boules de feu qui grossissent puis s'éteignent
const geoBoule = new THREE.IcosahedronGeometry(1, 2);
const boules = [];
function bouleDeFeu(x, y, z, r) {
  let b = boules.find(b => !b.actif);
  if (!b) {
    b = { coeur: new THREE.Mesh(geoBoule, new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff1b0').multiplyScalar(2), transparent: true, toneMapped: false, depthWrite: false })),
      halo: new THREE.Mesh(geoBoule, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff7a1f').multiplyScalar(1.6), transparent: true, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending })) };
    scene.add(b.coeur, b.halo); boules.push(b);
  }
  b.actif = true; b.t = 0; b.r = r;
  b.coeur.position.set(x, y + 0.6, z); b.halo.position.set(x, y + 0.6, z);
  b.coeur.visible = b.halo.visible = true;
}
function majBoules(dt) {
  for (const b of boules) if (b.actif) {
    b.t += dt;
    const k = b.t / 0.45;
    if (k >= 1) { b.actif = false; b.coeur.visible = b.halo.visible = false; continue; }
    const s = b.r * (0.35 + (1 - Math.pow(1 - k, 3)) * 0.75);
    b.coeur.scale.setScalar(s * 0.6); b.halo.scale.setScalar(s);
    b.coeur.material.opacity = Math.max(0, 1 - k * 1.6); b.halo.material.opacity = 0.9 * (1 - k);
  }
}
function explosionVisuelle(x, y, z, r) {
  const d = distCam(x, y, z);
  sonLoin('explosion', d * 0.55);
  flash(x, y + 0.5, z, r * 2.4);
  bouleDeFeu(x, y, z, r);
  eclairer(x, y + 1, z, 80, 30);
  for (let i = 0; i < 44; i++) {
    const a = Math.random() * 6.28, b = Math.random() * Math.PI, v = 3 + Math.random() * 7;
    particules.ajouter({ x, y: y + 0.3, z, vx: Math.cos(a) * Math.sin(b) * v, vy: Math.abs(Math.cos(b)) * v, vz: Math.sin(a) * Math.sin(b) * v, couleur: i % 3 ? '#ffb03a' : '#ff5a1f', taille: 2, tailleFin: 0.4, vie: 0.5 + Math.random() * 0.35, additif: true, frein: 2.5 });
  }
  for (let i = 0; i < 26; i++) particules.ajouter({ x: x + (Math.random() - 0.5) * r, y: y + Math.random() * r * 0.6, z: z + (Math.random() - 0.5) * r, vx: (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2, vz: (Math.random() - 0.5) * 2, couleur: i % 2 ? '#5d5d5d' : '#8a8a8a', taille: 2.4, tailleFin: 5.5, vie: 2 + Math.random(), alpha: 0.6, frein: 1.2 });
  eclats(x, y + 0.5, z, '#3b3b3b', 10, 9);
  etat.secousse = Math.max(etat.secousse, Math.max(0, 1 - d / 50) * 0.9);
}

// ---------- Ravitaillements ----------
function ajouterRavito(r) {
  if (etat.ravitos.has(r.id)) return;
  const m = modeleObjet('ravitaillement', 0);
  let para = null;
  m.traverse(o => { if ((o.userData.name || o.name) === 'parachute') para = o; if (o.isMesh) o.castShadow = true; });
  scene.add(m);
  etat.ravitos.set(r.id, { ...r, mesh: m, para, ouvert: false, pose: false });
}
function majRavitos(dt) {
  for (const r of etat.ravitos.values()) {
    const p = posRavito(r, etat.temps);
    r.mesh.position.set(r.x, p.y, r.z);
    if (!p.pose) { r.mesh.rotation.y += dt * 0.3; r.mesh.rotation.z = Math.sin(etat.temps * 1.5 + r.id) * 0.08; }
    else r.mesh.rotation.z = 0;
    if (r.para) { r.paraK = p.pose ? Math.max(0, (r.paraK ?? 1) - dt * 1.5) : 1; r.para.scale.setScalar(Math.max(0.001, r.paraK)); r.para.visible = r.paraK > 0.01; }
    if (p.pose && !r.pose) { poussiere(r.x, r.sol, r.z, 18); sonLoin('casse', distCam(r.x, r.sol, r.z)); }
    r.pose = p.pose;
  }
}

// ---------- Cargaison (événement) : cargo volant, caisse au parachute, balise, ouverture, esprit ----------
// Modèles de la session modélisation (cargaison_v001.glb, transporteur_v001.glb) ; s'ils manquent, le
// dirigeable et la caisse de ravitaillement déjà livrés les remplacent (aucun modèle fait ici).
function retirerCargo() {
  const c = etat.cargo;
  if (!c) return;
  scene.remove(c.vol, c.caisse);
  if (c.espritMesh) scene.remove(c.espritMesh);
  etat.cargo = null;
}
function creerCargo(c) {
  retirerCargo();
  const avion = modeleGlb('transporteur'), caisse = modeleGlb('cargaison');
  const vol = new THREE.Group(), boite = new THREE.Group();
  if (avion) vol.add(avion); else { const d = creerDirigeableMesh(); d.scale.setScalar(0.35); d.visible = true; vol.add(d); }
  if (caisse) boite.add(caisse); else boite.add(modeleObjet('ravitaillement', 0));
  vol.visible = boite.visible = false;
  scene.add(vol, boite);
  const mixV = avion ? new THREE.AnimationMixer(avion) : null, mixC = caisse ? new THREE.AnimationMixer(caisse) : null;
  const action = (mix, nom, boucle) => {
    const clip = clipAnimation(nom);
    if (!mix || !clip) return null;
    const a = mix.clipAction(clip);
    a.setLoop(boucle ? THREE.LoopRepeat : THREE.LoopOnce, boucle ? Infinity : 1);
    a.clampWhenFinished = !boucle;
    return a;
  };
  const A = {
    voler: action(mixV, 'transporteur_voler', true), larguer: action(mixV, 'transporteur_larguer', false),
    descendre: action(mixC, 'cargaison_descendre', true), atterrir: action(mixC, 'cargaison_atterrir', false),
    ouvrir: action(mixC, 'cargaison_ouvrir', false), balise: action(mixC, 'cargaison_balise', true),
  };
  A.voler?.play();
  let rayon = null, para = null;
  boite.traverse(o => {
    const n = o.userData.name || o.name;
    if (n === 'cargaison_rayon') rayon = o;
    if (n === 'cargaison_parachute') para = o;
    if (/^COL_/i.test(n)) o.visible = false;
    if (o.isMesh) o.castShadow = true;
  });
  if (rayon) rayon.visible = false;
  etat.cargo = { ...c, vol, caisse: boite, mixV, mixC, A, rayon, para, phase: c.ouverte ? 'ouverte' : 'attente', annonce: false, largue: false, tPose: 0 };
}
function majCargo(dt) {
  const c = etat.cargo;
  if (!c) return;
  const t = etat.temps, p = posCargaison(c, t);
  c.volVisible = p.vol.visible && t >= debutCargaison(c) - 1;
  c.volX = p.vol.x; c.volZ = p.vol.z;
  c.vol.visible = c.volVisible;
  if (c.volVisible) {
    c.vol.position.set(p.vol.x, p.vol.y, p.vol.z);
    c.vol.rotation.y = c.cap + Math.PI; // le modèle regarde vers -Z
    c.mixV?.update(dt);
    if (!c.annonce && etat.moi && etat.moi.ph !== 'mort') {
      c.annonce = true;
      annonce('📦 Un cargo céleste arrive !', 3, '#ffad1f');
      son('ravito', 0.9);
      ajouterFil(`📦 <b>${echapper(c.nom)}</b> : une caisse avec un <b>esprit</b> va être larguée. Suis la balise dorée !`, true);
    }
    if (c.phase === 'attente') c.phase = 'vol';
  }
  if (!c.largue && t >= c.tLargage - 0.45) { c.largue = true; c.A.larguer?.reset().play(); }
  const e = p.caisse.etat;
  if (c.phase === 'ouverte') { /* posée et ouverte : on garde la caisse ouverte */ }
  else if (e === 'chute') {
    c.caisse.visible = true;
    c.caisse.position.set(p.caisse.x, p.caisse.y, p.caisse.z);
    if (c.phase !== 'chute') { c.phase = 'chute'; c.A.descendre?.reset().play(); }
  } else if (e === 'posee' && c.phase !== 'posee') {
    c.phase = 'posee';
    c.caisse.visible = true;
    c.caisse.position.set(c.x, c.sol, c.z);
    c.A.descendre?.stop(); c.A.atterrir?.reset().play(); c.A.balise?.reset().play();
    if (c.rayon) c.rayon.visible = true;
    poussiere(c.x, c.sol, c.z, 24);
    sonLoin('casse', distCam(c.x, c.sol, c.z));
  }
  if (c.caisse.visible) c.mixC?.update(dt);
  if (c.phase === 'posee' || c.phase === 'ouverte') {
    c.tPose += dt;
    if (c.para && c.tPose > 1.2) c.para.visible = false;
    if (c.phase === 'posee' && Math.random() < dt * 6 && distCam(c.x, c.sol, c.z) < 220) {
      particules.ajouter({ x: c.x + (Math.random() - 0.5) * 1.2, y: c.sol + 2 + Math.random() * 10, z: c.z + (Math.random() - 0.5) * 1.2, vy: 2.2,
        couleur: Math.random() < 0.5 ? '#ffd23f' : '#ffad1f', forme: 2, taille: 0.45, tailleFin: 0.05, vie: 1.5, additif: true });
    }
  }
  if (c.espritMesh) {
    c.espritT += dt;
    c.espritMesh.position.y = c.sol + 1.4 + Math.min(1.8, c.espritT * 1.1);
    c.espritMesh.rotation.y += dt * 1.5;
    animerEsprit(c.espritMesh, dt);
    if (c.espritT > 3.4) { const q = c.espritMesh.position; etincellesEsprit(q.x, q.y, q.z, c.esprit, 30, 5); scene.remove(c.espritMesh); c.espritMesh = null; }
  }
}
function ouvrirCargoVisuel(m) {
  const c = etat.cargo;
  if (!c || c.id !== m.id) return;
  c.phase = 'ouverte';
  c.caisse.visible = true; c.caisse.position.set(c.x, c.sol, c.z);
  c.A.balise?.stop(); c.A.ouvrir?.reset().play();
  if (c.rayon) setTimeout(() => { c.rayon.visible = false; }, 1500);
  const d = ESPRITS[m.esprit], r = RARETES_ESPRIT[m.rarete];
  // l'esprit sort de la caisse, puis rejoint celui qui l'a ouverte
  if (d) {
    c.espritMesh = creerEsprit(m.esprit, 1.4, r ? m.rarete : null);
    c.espritMesh.position.set(c.x, c.sol + 1.4, c.z);
    c.espritT = 0;
    scene.add(c.espritMesh);
    jouerEsprit(c.espritMesh, 'apparaitre');
  }
  eclats(c.x, c.sol + 1.2, c.z, '#ffad1f', 22, 7);
  for (let i = 0; i < 50; i++) particules.ajouter({ x: c.x, y: c.sol + 1.3, z: c.z, vx: (Math.random() - 0.5) * 7, vy: 2 + Math.random() * 6, vz: (Math.random() - 0.5) * 7,
    couleur: i % 3 ? '#ffd23f' : (r ? r.couleur : '#ffffff'), forme: 2, taille: 0.4, tailleFin: 0.05, vie: 1.4, additif: true, gravite: 5 });
  sonLoin('coffreDore', distCam(c.x, c.sol, c.z) * 2);
  const qui = m.par === etat.moi?.id ? 'Tu as' : `<b>${echapper(nomDe(m.par))}</b> a`;
  if (d && distCam(c.x, c.sol, c.z) < 300) ajouterFil(`📦 ${qui} ouvert la cargaison : ${d.icone} <b style="color:${d.couleur}">${d.nom}</b>${r ? ` <small style="color:${r.couleur}">(${r.nom})</small>` : ''}`, m.par === etat.moi?.id);
}
// celui qui a ouvert la caisse (signature reçue de l'hôte) réclame sa récompense : c'est le SERVEUR qui la donne, une seule fois
// Mon esprit part dans ma collection : le serveur tire sa rareté et le met dans ma boîte (victoire = export automatique)
function envoyerExport(type, victoire) {
  const d = ESPRITS[type];
  if (!d || !etat.partieId) return;
  banniere(`${d.icone} ${d.nom.toUpperCase()} EXPORTÉ`, victoire ? 'Victoire : ton esprit rejoint ta collection' : 'Il rejoint ta collection · ouvre ta boîte 🎁 pour voir sa rareté');
  son('niveau');
  exporterEsprit({ partie_id: etat.partieId, type }).then(() => {
    toast(`${d.icone} ${d.nom} t’attend dans ta boîte 🎁 (ouvre-la pour voir sa rareté)`, 5000);
    verifierBoite();
  }).catch(e => toast('✨ ' + e.message, 5000));
}
function reclamerRecompenseCargo(id, sig) {
  if (!/^[0-9a-f]{16}$/.test(String(id)) || typeof sig !== 'string') return;
  reclamerCargaison({ id, sig }).then(d => {
    const c = d.cadeau || {};
    toast(`📦 Récompense de la cargaison envoyée dans ta boîte 🎁${c.pieces ? ` (+${c.pieces} 🪙` + (c.objets && c.objets.length ? ' + un objet' : '') + ' + l\'esprit pour ta collection)' : ''}`, 5000);
    verifierBoite();
  }).catch(e => toast('📦 ' + e.message, 4000));
}

// ---------- Discussion ----------
const chatOuvert = () => !$('#chatSaisie').classList.contains('cache');
function ouvrirChat() {
  const s = $('#chatSaisie');
  touches.clear(); tirAppuye = false;
  s.classList.remove('cache'); s.value = ''; s.focus();
  if (tactile) $('#chatRapides').classList.remove('cache');
}
function fermerChat() {
  const s = $('#chatSaisie');
  if (s.classList.contains('cache')) return;
  s.value = ''; s.classList.add('cache'); s.blur();
  $('#chatRapides').classList.add('cache');
  majPause();
}
function envoyerChat(texte, rapide = false) {
  texte = String(texte || '').trim().slice(0, 80);
  if (texte) reseau.versHote({ t: 'chat', texte, rapide });
}
function recevoirChat(m) {
  son('message', 0.7);
  const html = `<b style="color:${echapper(m.couleur || '#fff')}">${echapper(m.nom)}</b> ${echapper(m.texte)}`;
  for (const id of ['#chatFil', '#chatSalonFil']) {
    const fil = $(id);
    const d = document.createElement('div'); d.innerHTML = html;
    fil.appendChild(d);
    if (id === '#chatFil') {
      while (fil.children.length > 6) fil.firstChild.remove();
      setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 600); }, 9000);
    } else { while (fil.children.length > 40) fil.firstChild.remove(); fil.scrollTop = fil.scrollHeight; }
  }
  // bulle au-dessus de la tête de celui qui parle
  const a = etat.autres.get(m.id);
  if (a && a.vivant && etat.ecran === 'jeu') {
    if (a.bulle) { a.modele.remove(a.bulle); a.bulle.material.map.dispose(); a.bulle.material.dispose(); }
    const b = creerEtiquette('💬 ' + String(m.texte).slice(0, 24));
    b.position.y = 3.05; b.scale.set(3.2, 0.8, 1);
    a.modele.add(b); a.bulle = b; a.bulleT = 4.5;
  }
}

// ---------- Classement (Tab) ----------
function majTableau() {
  const lignes = [...etat.infos.values()].map(i => ({ ...i, k: etat.kills.get(i.id) || 0 })).sort((a, b) => (b.vivant - a.vivant) || b.k - a.k);
  $('#tableau').innerHTML = `<h3>🏆 Classement · ${etat.vivants} en vie</h3><table>${lignes.map(i => `<tr class="${i.id === reseau.monId ? 'moi' : ''}${i.vivant ? '' : ' mort'}"><td>${i.vivant ? '🟢' : '💀'}</td><td style="color:${echapper(i.couleur)}">${echapper(i.nom)}${i.bot ? ' <small>bot</small>' : ''}${coequipier(i.id) ? ' <small class="ami">équipe</small>' : ''}</td><td>${i.k} 💀</td></tr>`).join('')}</table>`;
}

// ---------- Boussole, repère, flèche de zone ----------
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
function dessinerBoussole() {
  const cv = $('#boussole'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  const s = sujetVue();
  if (!s) return;
  const cap = ((-s.ry * 180 / Math.PI) % 360 + 360) % 360;
  const pxDeg = W / 180;
  g.textAlign = 'center'; g.font = '800 15px Nunito, system-ui';
  for (let d = Math.ceil((cap - 90) / 15) * 15; d <= cap + 90; d += 15) {
    const x = W / 2 + (d - cap) * pxDeg, dd = ((d % 360) + 360) % 360;
    if (dd % 45 === 0) { g.fillStyle = dd === 0 ? '#ffd23f' : '#ffffff'; g.fillText(POINTS[dd / 45], x, 19); }
    else { g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x - 1, 9, 2, 8); }
  }
  const marque = (x, z, couleur) => {
    const b = Math.atan2(x - s.x, -(z - s.z)) * 180 / Math.PI;
    let dl = ((b - cap + 540) % 360) - 180;
    dl = Math.max(-88, Math.min(88, dl));
    const px = W / 2 + dl * pxDeg;
    g.fillStyle = couleur; g.strokeStyle = '#000'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(px, H - 1); g.lineTo(px - 6, H - 10); g.lineTo(px + 6, H - 10); g.closePath(); g.fill(); g.stroke();
  };
  if (etat.repere) marque(etat.repere.x, etat.repere.z, '#ffd23f');
  for (const r of etat.ravitos.values()) if (!r.ouvert) marque(r.x, r.z, '#c44dff');
  if (etat.cargo && etat.cargo.phase !== 'ouverte' && etat.cargo.phase !== 'attente') marque(etat.cargo.x, etat.cargo.z, '#ffad1f');
  for (const a of etat.autres.values()) if (a.vivant && a.marqueur && a.cible) marque(a.x, a.z, '#4fff7a');
  const z = etat.zoneEtat;
  if (z && Math.hypot(s.x - z.x, s.z - z.z) > z.r) marque(z.x, z.z, '#ffffff');
  g.fillStyle = '#ffd23f'; g.fillRect(W / 2 - 1, 0, 2, 6);
}
function majRepere() {
  const el = $('#repere3d'), r = etat.repere;
  if (!r || !etat.monde) { el.style.display = 'none'; return; }
  vTmp.set(r.x, etat.monde.hauteurTerrain(r.x, r.z) + 3, r.z).project(camera);
  if (vTmp.z > 1) { el.style.display = 'none'; return; }
  el.style.display = 'block';
  el.style.left = borner((vTmp.x * 0.5 + 0.5) * innerWidth, 30, innerWidth - 30) + 'px';
  el.style.top = borner((-vTmp.y * 0.5 + 0.5) * innerHeight, 60, innerHeight - 60) + 'px';
  const s = sujetVue();
  el.querySelector('span').textContent = Math.round(Math.hypot(r.x - s.x, r.z - s.z)) + ' m';
}
function angleRelatif(x, z) {
  const s = sujetVue();
  const fx = -Math.sin(s.ry), fz = -Math.cos(s.ry);
  const dx = x - s.x, dz = z - s.z;
  return Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
}
function majFlecheZone() {
  const el = $('#flecheZone'), z = etat.zoneEtat, moi = etat.moi;
  const d = z ? Math.hypot(moi.x - z.x, moi.z - z.z) : 0;
  if (!z || moi.ph !== 'sol' || d <= z.r) { el.style.display = 'none'; return; }
  el.style.display = 'flex';
  el.querySelector('i').style.transform = `rotate(${angleRelatif(z.x, z.z)}rad)`;
  el.querySelector('span').textContent = `Zone à ${Math.round(d - z.r)} m`;
}

// ---------- Barres de vie des ennemis touchés ----------
function montrerBarre(id) {
  let b = etat.barres.get(id);
  if (!b) {
    const el = document.createElement('div'); el.className = 'barre-ennemi';
    el.innerHTML = '<i class="b"></i><i class="p"></i>';
    $('#barresVie').appendChild(el);
    b = { el, t: 0 }; etat.barres.set(id, b);
  }
  b.t = 3;
}
function majBarres(dt) {
  for (const [id, b] of etat.barres) {
    b.t -= dt;
    const a = etat.autres.get(id), inf = etat.infos.get(id);
    if (b.t <= 0 || !a || !a.vivant || !inf) { b.el.remove(); etat.barres.delete(id); continue; }
    vTmp.set(a.x, a.y + 2.85, a.z).project(camera);
    if (vTmp.z > 1) { b.el.style.display = 'none'; continue; }
    b.el.style.display = 'block';
    b.el.style.left = (vTmp.x * 0.5 + 0.5) * innerWidth + 'px';
    b.el.style.top = (-vTmp.y * 0.5 + 0.5) * innerHeight + 'px';
    b.el.querySelector('.p').style.width = Math.max(0, inf.pv) + '%';
    b.el.querySelector('.b').style.width = Math.max(0, inf.b || 0) + '%';
    b.el.style.opacity = Math.min(1, b.t * 2);
  }
}

// ---------- Voir les sons (tirs et explosions autour de soi) ----------
const sonsVus = new Map();
function visuSon(x, z, qui) {
  const moi = etat.moi;
  if (!reglages.visuSons || !moi || moi.ph === 'mort' || qui === reseau.monId) return;
  const t = performance.now();
  if (t - (sonsVus.get(qui) || 0) < 350) return;
  sonsVus.set(qui, t);
  const d = document.createElement('div');
  d.className = 'son' + (qui === 'boum' ? ' boum' : '');
  d.style.transform = `rotate(${angleRelatif(x, z)}rad)`;
  $('#directions').appendChild(d);
  setTimeout(() => { d.style.opacity = 0; }, 450);
  setTimeout(() => d.remove(), 1100);
}

// ---------- Astuces de la première partie ----------
const TUTO = [
  { id: 'chute', quand: m => m.ph === 'chute', texte: '🪂 Maj pour plonger plus vite · Espace pour ouvrir le deltaplane', tactile: '🪂 Joystick à fond pour plonger · 🪁 pour ouvrir le deltaplane' },
  { id: 'sol', quand: m => m.ph === 'sol', texte: '✨ Cherche les coffres qui brillent et les armes au sol : E pour ramasser', tactile: '✨ Cherche les coffres et les armes : touche le texte « Ramasser » 👆' },
  { id: 'arme', quand: m => m.inv.some((x, i) => i > 0 && x && OBJETS[x.objet].type === 'arme'), texte: '🎯 Clic gauche : tirer · clic droit : viser · R : recharger', tactile: '🔫 Gros bouton : tirer (glisse dessus pour viser) · 🎯 viser · 🔄 recharger' },
  { id: 'bois', quand: m => m.ph === 'sol' && etat.temps > 75, texte: '🪵 Frappe les arbres avec la pioche (touche 1) pour avoir du bois', tactile: '🪵 Prends la pioche (case 1) et frappe les arbres pour avoir du bois' },
  { id: 'constr', quand: m => m.ph === 'sol' && m.mats >= 30, texte: '🔨 F : mur · C : rampe · V : sol (10 🪵 chacun)', tactile: '🔨 🧱 mur · 📐 rampe · ⬛ sol, puis le gros bouton pour poser' },
  { id: 'soin', quand: m => m.ph === 'sol' && m.pv < 70, texte: '❤️ Prends un soin dans ta barre (2 à 6) et garde le clic appuyé', tactile: '❤️ Touche un soin dans ta barre et garde le gros bouton appuyé' },
  { id: 'zone', quand: () => etat.zoneEtat && etat.zoneEtat.retrecit, texte: '🌀 Reste dans le cercle blanc de la carte (M) !' },
];
function majTuto(dt) {
  const t = etat.tuto, el = $('#astuceTuto');
  if (!t) { el.classList.add('cache'); return; }
  t.t -= dt;
  if (t.t > 0) return;
  el.classList.add('cache');
  for (const a of TUTO) {
    if (t.vus.has(a.id) || !a.quand(etat.moi)) continue;
    t.vus.add(a.id); el.textContent = (tactile && a.tactile) || a.texte; el.classList.remove('cache'); t.t = 6.5;
    return;
  }
}

// ---------- Réglages (menu et pause) ----------
function construireReglages(el) {
  el.innerHTML = `
  <div class="groupe-param" data-g="image">
  <label>Qualité de l'image <select data-r="qualite"><option value="haute">✨ Haute (le plus beau)</option><option value="moyenne">Moyenne</option><option value="basse">Basse (si ça rame)</option></select></label>
  <label>Distance d'affichage <select data-r="distance"><option value="courte">Courte</option><option value="normale">Normale</option><option value="loin">Loin</option></select></label>
  <label>Champ de vision <span class="valeur" data-v="fov"></span><input data-r="fov" type="range" min="60" max="95" step="1"></label>
  <label>Images par seconde <input data-r="fps" type="checkbox"></label>
  </div>
  <div class="groupe-param" data-g="controles">
  <label class="pc-seul">Sensibilité souris <span class="valeur" data-v="sensi"></span><input data-r="sensi" type="range" min="0.5" max="3" step="0.1"></label>
  <label>Sensibilité manette 🎮 <span class="valeur" data-v="sensiManette"></span><input data-r="sensiManette" type="range" min="0.3" max="3" step="0.1"></label>
  <label class="tactile-seul">Sensibilité au doigt <span class="valeur" data-v="sensiTactile"></span><input data-r="sensiTactile" type="range" min="0.4" max="2.5" step="0.1"></label>
  <label>Sensibilité en visant <span class="valeur" data-v="sensiVisee"></span><input data-r="sensiVisee" type="range" min="0.3" max="1.2" step="0.05"></label>
  <label>Inverser haut / bas <input data-r="inverserY" type="checkbox"></label>
  <label>Commandes tactiles <select data-r="tactile"><option value="auto">Auto (téléphone)</option><option value="oui">Toujours</option><option value="non">Jamais</option></select></label>
  <label class="tactile-seul">Taille des boutons <select data-r="tailleBoutons"><option value="petit">Petits</option><option value="normal">Normaux</option><option value="grand">Grands</option></select></label>
  <label class="tactile-seul">Transparence des boutons <span class="valeur" data-v="opaciteBoutons"></span><input data-r="opaciteBoutons" type="range" min="0.3" max="1" step="0.05"></label>
  <label class="tactile-seul">Vibrations <input data-r="vibrations" type="checkbox"></label>
  <label>Ramasser tout seul (si une case est libre) <select data-r="ramassageAuto"><option value="tactile">Sur téléphone</option><option value="oui">Toujours</option><option value="non">Jamais</option></select></label>
  </div>
  <div class="groupe-param" data-g="touches">
  <p class="petit-texte">Clique sur une touche, puis appuie sur la nouvelle (Échap pour annuler). Si elle sert déjà à autre chose, les deux actions échangent leurs touches. Les clics de souris, 1 à 6 (objets) et 7 à 0 (messages) ne changent pas.</p>
  <div id="listeTouches" class="liste-touches"></div>
  <p id="touchesMsg" class="petit-texte" role="status"></p>
  <button type="button" class="petit" id="touchesDefaut">↺ Remettre les touches de base</button>
  <h4>🎮 Boutons de la manette</h4>
  <div id="listeBoutonsManette" class="liste-touches"></div>
  <p id="manetteMsg" class="petit-texte" role="status"></p>
  <button type="button" class="petit" id="manetteDefaut">↺ Remettre les boutons de base</button>
  </div>
  <div class="groupe-param" data-g="son">
  <label>Volume <span class="valeur" data-v="volume"></span><input data-r="volume" type="range" min="0" max="1" step="0.05"></label>
  <label>Musique <span class="valeur" data-v="musique"></span><input data-r="musique" type="range" min="0" max="1" step="0.05"></label>
  <label>Voir les sons (tirs proches) <input data-r="visuSons" type="checkbox"></label>
  </div>
  <div class="groupe-param" data-g="interface">
  <label>Couleur du viseur <span class="couleurs-viseur">${['#ffffff', '#ffd23f', '#4fff7a', '#4fd1ff', '#ff5d8f'].map(c => `<button type="button" data-c="${c}" style="background:${c}"></button>`).join('')}</span></label>
  <label>Chiffres de dégâts <input data-r="chiffresDegats" type="checkbox"></label>
  </div>`;
  for (const c of el.querySelectorAll('[data-r]')) {
    c.addEventListener(c.tagName === 'SELECT' || c.type === 'checkbox' ? 'change' : 'input', () => {
      const k = c.dataset.r;
      reglages[k] = c.type === 'checkbox' ? c.checked : c.type === 'range' ? +c.value : c.value;
      sauverReglages();
      if (k === 'volume') reglerVolume(reglages.volume);
      if (k === 'musique') { initSons(); reglerMusique(reglages.musique); }
      if (k === 'qualite') { appliquerQualite(); toast('Qualité : ' + c.selectedOptions[0].textContent + ' (l\'herbe change à la prochaine partie)'); }
      if (k === 'fps') $('#fps').classList.toggle('cache', !reglages.fps);
      if (k === 'tactile') {
        tactile = reglages.tactile === 'oui' || (reglages.tactile === 'auto' && tactileAuto);
        document.body.classList.toggle('tactile', tactile);
        remplirAides();
      }
      if (k === 'tailleBoutons' || k === 'opaciteBoutons') appliquerBoutons();
      synchroReglages();
    });
  }
  for (const b of el.querySelectorAll('[data-c]')) b.onclick = () => { reglages.couleurViseur = b.dataset.c; sauverReglages(); synchroReglages(); };
  el.querySelector('#manetteDefaut').onclick = () => { ecouteManette = null; reglages.boutonsManette = {}; sauverReglages(); dessinerBoutonsManette(); $('#manetteMsg').textContent = '✅ Boutons de base remis.'; };
  el.querySelector('#touchesDefaut').onclick = () => {
    arreterEcoute(); touchesParDefaut(); reglages.touches = {}; sauverReglages();
    dessinerTouches(); remplirAides(); $('#touchesMsg').textContent = '✅ Touches de base remises.';
  };
  dessinerTouches();
  synchroReglages();
}

// ---------- Touches personnalisables (Paramètres → ⌨️ Touches) ----------
function dessinerTouches() {
  dessinerBoutonsManette();
  const zone = $('#listeTouches');
  if (!zone) return;
  zone.innerHTML = '';
  const perso = touchesPerso();
  for (const a of ACTIONS) {
    const ligne = document.createElement('div');
    ligne.className = 'ligne-touche';
    const nom = document.createElement('span');
    nom.textContent = a.nom;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'touche-perso' + (perso[a.id] ? ' changee' : '');
    b.textContent = nomTouche(toucheDe(a.id));
    b.title = perso[a.id] ? 'Touche changée (de base : ' + nomTouche(a.base) + ')' : 'Touche de base';
    b.onclick = () => ecouterTouche(a, b);
    ligne.append(nom, b);
    zone.append(ligne);
  }
}
let finEcoute = null;
function arreterEcoute() { if (finEcoute) { finEcoute(); finEcoute = null; } }
function ecouterTouche(a, b) {
  const deja = b.classList.contains('ecoute');
  arreterEcoute();
  if (deja) { dessinerTouches(); return; } // re-clic = annuler
  dessinerTouches();
  const bouton = [...$('#listeTouches').querySelectorAll('.touche-perso')][ACTIONS.indexOf(a)];
  bouton.classList.add('ecoute'); bouton.textContent = 'Appuie sur une touche…';
  $('#touchesMsg').textContent = `« ${a.nom} » : appuie sur la nouvelle touche.`;
  const surTouche = e => {
    // la touche sert seulement à choisir : elle ne part ni dans le jeu ni dans la page
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') { arreterEcoute(); dessinerTouches(); $('#touchesMsg').textContent = ''; return; }
    const r = choisirTouche(a.id, e.code);
    if (!r.ok) { $('#touchesMsg').textContent = '⛔ ' + r.message + ' Choisis-en une autre.'; return; }
    reglages.touches = touchesPerso(); sauverReglages();
    arreterEcoute(); dessinerTouches(); remplirAides();
    $('#touchesMsg').textContent = `✅ ${a.nom} : ${nomTouche(e.code)}` + (r.echange ? ` (échangée avec « ${r.echange} »)` : '');
  };
  const surClic = e => { if (e.target !== bouton) { arreterEcoute(); dessinerTouches(); $('#touchesMsg').textContent = ''; } };
  addEventListener('keydown', surTouche, true);
  setTimeout(() => addEventListener('pointerdown', surClic, true), 0);
  finEcoute = () => { removeEventListener('keydown', surTouche, true); removeEventListener('pointerdown', surClic, true); };
}
function synchroReglages() {
  for (const c of document.querySelectorAll('[data-r]')) {
    const v = reglages[c.dataset.r];
    if (c.type === 'checkbox') c.checked = !!v; else if (document.activeElement !== c) c.value = v;
  }
  // valeurs affichées à côté des curseurs
  const pct = new Set(['volume', 'musique', 'opaciteBoutons']);
  for (const s of document.querySelectorAll('[data-v]')) {
    const v = +reglages[s.dataset.v];
    s.textContent = pct.has(s.dataset.v) ? Math.round(v * 100) + ' %' : s.dataset.v === 'fov' ? v + '°' : '×' + v.toFixed(1);
  }
  for (const b of document.querySelectorAll('[data-c]')) b.classList.toggle('choisi', b.dataset.c === reglages.couleurViseur);
}

// ---------- Commandes tactiles (téléphone, tablette) ----------
const joy = { actif: false, id: null, cx: 0, cy: 0, x: 0, y: 0, force: 0 };
const sprintActif = () => touches.has('ShiftLeft') || (joy.actif && joy.force > 0.92) || (pad.actif && pad.sprint);

// ---------- Manette (Xbox, PlayStation, Switch Pro… : la disposition « standard » des navigateurs) ----------
// Stick gauche : bouger (L3 : courir) · stick droit : regarder · RT : tirer, poser · LT : viser · A : sauter, deltaplane
// B : s'accroupir · X : ramasser, ouvrir, capturer · Y : recharger · LB / RB : objet d'avant / d'après (en construction :
// mur, rampe, sol) · croix : mur ↑, sol ↓, rampe ←, émote → · R3 : pouvoir de l'esprit · Select : classement · Start : pause.
// Les menus restent à la souris. On réutilise les touches de base du clavier (touches + actionTouche), comme le clavier.
// Les boutons se changent dans Paramètres → Touches (reglages.boutonsManette : action → numéro de bouton).
// Start reste toujours la pause ; dans les menus, la croix, A, B, LB et RB gardent leur rôle.
const ACTIONS_MANETTE = [
  { id: 'tirer', nom: 'Tirer · poser', def: 7 }, { id: 'viser', nom: 'Viser', def: 6 },
  { id: 'sauter', nom: 'Sauter · deltaplane', def: 0, touche: 'Space' }, { id: 'accroupir', nom: "S'accroupir", def: 1, touche: 'KeyX' },
  { id: 'ramasser', nom: 'Ramasser · ouvrir · capturer', def: 2, touche: 'KeyE' }, { id: 'recharger', nom: 'Recharger', def: 3, touche: 'KeyR' },
  { id: 'avant', nom: "Objet d'avant", def: 4 }, { id: 'apres', nom: "Objet d'après", def: 5 },
  { id: 'courir', nom: 'Courir', def: 10 }, { id: 'pouvoir', nom: "Pouvoir de l'esprit", def: 11, touche: 'KeyQ' },
  { id: 'mur', nom: 'Construire un mur', def: 12, touche: 'KeyF' }, { id: 'sol', nom: 'Construire un sol', def: 13, touche: 'KeyV' },
  { id: 'rampe', nom: 'Construire une rampe', def: 14, touche: 'KeyC' }, { id: 'emote', nom: 'Émote (danse)', def: 15, touche: 'KeyB' },
  { id: 'classement', nom: 'Classement', def: 8, touche: 'Tab' }, { id: 'jeter', nom: "Jeter l'objet", def: -1, touche: 'KeyG' },
];
const NOMS_BOUTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', 'Croix ↑', 'Croix ↓', 'Croix ←', 'Croix →', 'Home'];
const nomBouton = i => (i < 0 ? '—' : NOMS_BOUTONS[i] || 'Bouton ' + i);
function bm(id) { // numéro du bouton de cette action (-1 = aucun)
  const v = reglages.boutonsManette && reglages.boutonsManette[id];
  if (Number.isInteger(v) && v >= -1 && v <= 31 && v !== 9) return v;
  const a = ACTIONS_MANETTE.find(x => x.id === id);
  return a ? a.def : -1;
}
let ecouteManette = null; // { a, b } : on attend le prochain bouton pour cette action
function dessinerBoutonsManette() {
  const zone = $('#listeBoutonsManette');
  if (!zone) return;
  zone.innerHTML = '';
  for (const a of ACTIONS_MANETTE) {
    const ligne = document.createElement('div');
    ligne.className = 'ligne-touche';
    const nom = document.createElement('span');
    nom.textContent = a.nom;
    const b = document.createElement('button');
    b.type = 'button';
    const i = bm(a.id);
    b.className = 'touche-perso' + (i !== a.def ? ' changee' : '');
    b.textContent = nomBouton(i);
    b.title = i !== a.def ? 'Bouton changé (de base : ' + nomBouton(a.def) + ')' : 'Bouton de base';
    b.onclick = () => {
      dessinerBoutonsManette();
      const nb = [...zone.querySelectorAll('button')][ACTIONS_MANETTE.indexOf(a)];
      ecouteManette = { a, b: nb };
      nb.textContent = '…';
      try { nb.scrollIntoView({ block: 'nearest' }); } catch (e) { /* rien */ }
      if (focusManette === b) poserFocusManette(nb);
      $('#manetteMsg').textContent = `« ${a.nom} » : appuie sur un bouton de la manette (Start pour annuler).`;
    };
    ligne.append(nom, b);
    zone.append(ligne);
  }
}
function finirEcouteManette(i) {
  const { a } = ecouteManette;
  ecouteManette = null;
  if (i === 9) { dessinerBoutonsManette(); $('#manetteMsg').textContent = 'Annulé (Start reste toujours la pause).'; return; }
  const m = { ...(reglages.boutonsManette || {}) };
  const ancien = bm(a.id), autre = ACTIONS_MANETTE.find(x => x.id !== a.id && bm(x.id) === i);
  m[a.id] = i;
  if (autre) m[autre.id] = ancien;
  for (const x of ACTIONS_MANETTE) if (m[x.id] === x.def) delete m[x.id];
  reglages.boutonsManette = m;
  sauverReglages();
  dessinerBoutonsManette();
  const nb = [...$('#listeBoutonsManette').querySelectorAll('button')][ACTIONS_MANETTE.indexOf(a)];
  if (nb) poserFocusManette(nb);
  $('#manetteMsg').textContent = `✅ ${a.nom} : ${nomBouton(i)}` + (autre ? ` (échangé avec « ${autre.nom} », qui prend ${nomBouton(ancien)})` : '');
}
const PAD_ZONE_MORTE = 0.18;
// stick droit : rien près du centre, puis une courbe douce (précis en bougeant un peu, rapide à fond)
function axeManette(v) {
  const a = Math.abs(v);
  if (!(a > PAD_ZONE_MORTE)) return 0;
  const t = Math.min(1, (a - PAD_ZONE_MORTE) / (1 - PAD_ZONE_MORTE));
  return Math.sign(v) * t * t;
}
function trouverManette() {
  let L = [];
  try { L = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { return null; }
  const g = pad.index !== null ? L[pad.index] : null;
  if (g && g.connected) return g;
  for (const m of L) if (m && m.connected && m.buttons.length >= 12 && m.axes.length >= 4) { pad.index = m.index; return m; }
  pad.index = null;
  return null;
}
function relacherManette() {
  for (const a of ACTIONS_MANETTE) if (a.touche) touches.delete(a.touche);
  tirAppuye = false; viseeAppuye = false;
  pad.x = pad.y = pad.force = 0; pad.sprint = false;
  if (etat.tableau) { etat.tableau = false; $('#tableau').classList.add('cache'); }
}
function lireManette(dt) {
  const g = trouverManette();
  if (!g) { if (pad.actif) { relacherManette(); pad.actif = false; pad.pause = false; majPause(); } pad.prec = []; return; }
  const b = Array.from(g.buttons, x => !!(x && (x.pressed || x.value > 0.35)));
  const appui = i => b[i] && !pad.prec[i], lache = i => !b[i] && pad.prec[i];
  const lx = g.axes[0] || 0, ly = g.axes[1] || 0, rx = g.axes[2] || 0, ry = g.axes[3] || 0;
  const fin = () => { pad.prec = b; };
  // Paramètres → Touches : on attend le bouton à donner à une action
  if (ecouteManette) {
    if (!ecouteManette.b.isConnected || ecouteManette.b.closest('.cache, [hidden]')) { ecouteManette = null; return fin(); } // paramètres fermés
    const i = b.findIndex((x, k) => x && !pad.prec[k]);
    if (i >= 0) finirEcouteManette(i);
    return fin();
  }
  if (chatOuvert() || etat.grandeCarte) return fin();
  // menus, salon, fin de partie : la manette déplace le cadre jaune de bouton en bouton
  if (!enJeu() || etat.fini) { if (pad.actif) relacherManette(); menuManette(b, appui, lx, ly, rx, ry, dt); return fin(); }
  // la manette se réveille au premier bouton ou au premier coup de stick (ce geste-là ne fait rien d'autre)
  if (!pad.actif) {
    if (b.some(Boolean) || Math.hypot(lx, ly) > 0.5 || Math.hypot(rx, ry) > 0.5) {
      pad.actif = true; pad.pause = false; majPause(); annonceObjet('🎮 Manette prête : Start = pause');
    }
    return fin();
  }
  // Start : pause (A ou Start pour reprendre)
  if (appui(9)) {
    pad.pause = !pad.pause;
    if (pad.pause) { relacherManette(); if (document.pointerLockElement === canvas) document.exitPointerLock?.(); }
    majPause();
    return fin();
  }
  // en pause : le cadre jaune sur Reprendre / Paramètres / Quitter ; A sans cadre ou B = reprendre
  if (pad.pause) {
    if ((appui(0) && !(focusManette && cibleManette(focusManette))) || appui(1)) { pad.pause = false; majPause(); }
    else menuManette(b, appui, lx, ly, rx, ry, dt);
    return fin();
  }
  const moi = etat.moi;
  if (moi.ph === 'mort') { relacherManette(); if (appui(bm('tirer')) || appui(bm('apres')) || appui(bm('sauter'))) changerSpectateur(); return fin(); }
  // stick gauche : se déplacer (L3 : courir, jusqu'à ce qu'on lâche le stick)
  const f = Math.hypot(lx, ly);
  if (f > PAD_ZONE_MORTE) { pad.force = Math.min(1, f); pad.x = lx; pad.y = ly; } else { pad.force = 0; pad.x = pad.y = 0; }
  if (appui(bm('courir'))) pad.sprint = !pad.sprint;
  if (f < 0.25) pad.sprint = false;
  // stick droit : regarder autour (Paramètres → Sensibilité manette ; 1 = normal)
  const vx = axeManette(rx), vy = axeManette(ry);
  if (vx || vy) tourner(vx * 3.2 * dt, vy * 2.4 * dt, +reglages.sensiManette || 1);
  // gâchettes : RT tirer, LT viser
  if (appui(bm('tirer'))) { initSons(); tirAppuye = true; moi.emote = null; } else if (lache(bm('tirer'))) tirAppuye = false;
  if (appui(bm('viser'))) { viseeAppuye = true; moi.emote = null; } else if (lache(bm('viser'))) viseeAppuye = false;
  // LB / RB : objet d'avant / d'après (en construction : mur → rampe → sol)
  if (appui(bm('avant')) || appui(bm('apres'))) {
    const apres = appui(bm('apres'));
    if (moi.construction) {
      const t = ['mur', 'rampe', 'sol'];
      moi.construction = t[(t.indexOf(moi.construction) + (apres ? 1 : 2)) % 3];
      majAideConstr();
    } else choisirSlot((moi.slot + (apres ? 1 : 5)) % 6);
  }
  // les autres boutons : comme les touches du clavier
  for (const a of ACTIONS_MANETTE) {
    const i = bm(a.id), c = a.touche;
    if (!c || i < 0) continue;
    if (appui(i)) { touches.add(c); actionTouche(c); }
    else if (lache(i)) { touches.delete(c); if (c === 'Tab') { etat.tableau = false; $('#tableau').classList.add('cache'); } }
  }
  fin();
}

// ---------- Manette dans les menus ----------
// Croix ou stick gauche : déplacer le cadre jaune · A : appuyer · B : retour (fermer, comme Échap) · LB / RB : page d'avant /
// d'après · stick droit : faire défiler · sur un curseur ou une liste : ← → changent la valeur.
const CIBLES_MANETTE = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
const FERMER_MANETTE = '[id^="fermer"], [id^="btnFermer"], [class^="fermer"], [class*=" fermer"], [aria-label^="Fermer"], [title^="Fermer"]';
let focusManette = null;
const navManette = { dir: null, t: 0 };
function styleManette() {
  if (document.getElementById('styleManette')) return;
  const st = document.createElement('style');
  st.id = 'styleManette';
  st.textContent = '.focus-manette{outline:3px solid #ffd23a!important;outline-offset:3px!important;box-shadow:0 0 0 6px rgba(255,210,58,.35),0 0 18px rgba(255,210,58,.65)!important}';
  document.head.appendChild(st);
}
// le rectangle de l'élément s'il est vraiment visible et pas caché sous une autre fenêtre, sinon null
function cibleManette(el) {
  if (!el || !el.isConnected || el.disabled || el.closest('.cache, [hidden], [inert]')) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null;
  const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
  const dessus = document.elementFromPoint(x, y);
  if (!dessus || (dessus !== el && !el.contains(dessus) && !dessus.contains(el))) return null;
  return r;
}
function poserFocusManette(el) {
  styleManette();
  if (focusManette && focusManette !== el) focusManette.classList.remove('focus-manette');
  focusManette = el;
  el.classList.add('focus-manette');
  try { el.focus({ preventScroll: true }); } catch (e) { /* rien */ }
  try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* rien */ }
}
function bougerFocusManette(dir) {
  const L = [];
  for (const el of document.querySelectorAll(CIBLES_MANETTE)) { const r = cibleManette(el); if (r) L.push({ el, r }); }
  if (!L.length) return;
  const rc = cibleManette(focusManette);
  if (!rc || !dir) { // pas encore de cadre : le gros bouton, sinon le plus près du centre de l'écran
    const prefere = ['#btnLancer', '#btnSolo'].map(q => document.querySelector(q)).find(cibleManette);
    if (prefere) return poserFocusManette(prefere);
    let best = null, bs = Infinity;
    for (const c of L) { const d = Math.hypot(c.r.left + c.r.width / 2 - innerWidth / 2, c.r.top + c.r.height / 2 - innerHeight / 2); if (d < bs) { bs = d; best = c.el; } }
    return poserFocusManette(best);
  }
  const [dx, dy] = { haut: [0, -1], bas: [0, 1], gauche: [-1, 0], droite: [1, 0] }[dir];
  const cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
  let best = null, bs = Infinity;
  for (const c of L) {
    if (c.el === focusManette || c.el.contains(focusManette) || focusManette.contains(c.el)) continue;
    const ex = c.r.left + c.r.width / 2 - cx, ey = c.r.top + c.r.height / 2 - cy;
    if (ex * dx + ey * dy <= 4) continue; // pas dans cette direction
    // écart entre les bords : dans la direction, puis sur le côté (0 si les deux se recouvrent)
    const ga = Math.max(0, dy > 0 ? c.r.top - rc.bottom : dy < 0 ? rc.top - c.r.bottom : dx > 0 ? c.r.left - rc.right : rc.left - c.r.right);
    const gp = dx ? Math.max(0, c.r.top - rc.bottom, rc.top - c.r.bottom) : Math.max(0, c.r.left - rc.right, rc.left - c.r.right);
    const sc = ga + gp + 0.05 * Math.abs(dx ? ey : ex);
    if (sc < bs) { bs = sc; best = c.el; }
  }
  if (best) poserFocusManette(best);
}
// ← → sur un curseur ou une liste : changer la valeur (renvoie vrai si c'est fait)
function reglerFocusManette(sens) {
  const el = focusManette;
  if (!cibleManette(el)) return false;
  if (el.tagName === 'INPUT' && el.type === 'range') {
    if (sens > 0) el.stepUp(); else el.stepDown();
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (el.tagName === 'SELECT' && el.options.length) {
    el.selectedIndex = (el.selectedIndex + (sens > 0 ? 1 : el.options.length - 1)) % el.options.length;
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  return false;
}
function activerFocusManette() {
  const el = focusManette;
  if (!cibleManette(el)) return bougerFocusManette(null);
  if (el.tagName === 'SELECT') return reglerFocusManette(1);
  if (el.tagName === 'INPUT' && el.type === 'range') return;
  if ((el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)) || el.tagName === 'TEXTAREA') { el.focus(); return; }
  initSons();
  el.click();
}
function retourManette() {
  const croix = [...document.querySelectorAll(FERMER_MANETTE)].find(cibleManette);
  if (croix) { croix.click(); return; }
  const cible = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
  cible.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
}
function changerPageManette(sens) {
  if (etat.ecran !== 'menu') return;
  const L = [...document.querySelectorAll('nav.onglets button[data-page]')].filter(x => getComputedStyle(x).display !== 'none');
  const i = L.findIndex(x => x.dataset.page === menus.page);
  const n = L[((i < 0 ? 0 : i) + sens + L.length) % L.length];
  if (n) { initSons(); n.click(); focusManette = null; }
}
function defilerManette(vx, vy, dt) {
  let el = cibleManette(focusManette) ? focusManette : document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  const peut = (e, axe) => { const st = getComputedStyle(e); return axe === 'y' ? /(auto|scroll)/.test(st.overflowY) && e.scrollHeight > e.clientHeight + 2 : /(auto|scroll)/.test(st.overflowX) && e.scrollWidth > e.clientWidth + 2; };
  for (const [v, axe] of [[vy, 'y'], [vx, 'x']]) {
    if (!v) continue;
    let e = el;
    while (e && e !== document.body && !peut(e, axe)) e = e.parentElement;
    const cible = e && e !== document.body ? e : document.scrollingElement;
    if (axe === 'y') cible.scrollTop += v * 900 * dt; else cible.scrollLeft += v * 900 * dt;
  }
}
function menuManette(b, appui, lx, ly, rx, ry, dt) {
  // croix ou stick gauche (garder appuyé : ça répète)
  const dir = b[12] || ly < -0.6 ? 'haut' : b[13] || ly > 0.6 ? 'bas' : b[14] || lx < -0.6 ? 'gauche' : b[15] || lx > 0.6 ? 'droite' : null;
  const agir = d => { if ((d === 'gauche' || d === 'droite') && reglerFocusManette(d === 'droite' ? 1 : -1)) return; bougerFocusManette(d); };
  if (dir !== navManette.dir) { navManette.dir = dir; navManette.t = 0.38; if (dir) agir(dir); }
  else if (dir) { navManette.t -= dt; if (navManette.t <= 0) { navManette.t = 0.13; agir(dir); } }
  if (appui(0)) activerFocusManette();
  if (appui(1)) retourManette();
  if (appui(4)) changerPageManette(-1);
  if (appui(5)) changerPageManette(1);
  const vx = axeManette(rx), vy = axeManette(ry);
  if (vx || vy) defilerManette(vx, vy, dt);
}
// Nouvel An 2027 : la collab change à minuit ; si la page était déjà ouverte, on propose de la recharger (une seule fois)
let collabAnnoncee = false;
setInterval(() => {
  if (collabAnnoncee || !collabAChange()) return;
  collabAnnoncee = true;
  son('cadeau');
  toast(`🍕🚀 Nouvelle collab : ${COLLABS.pizza_fusee.nom} est arrivée ! Recharge la page (F5) pour la voir.`, 12000);
}, 20000);
addEventListener('gamepadconnected', () => { if (enJeu()) annonceObjet('🎮 Manette branchée : appuie sur un bouton'); });
addEventListener('gamepaddisconnected', () => { if (enJeu() && pad.actif) annonceObjet('🎮 Manette débranchée'); }); // Maj droite = même action tant que « courir » n'a pas été changé (touches.js)
function pleinEcranMobile() {
  if (!tactile) return;
  try {
    const p = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    if (p && p.then) p.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  } catch (e) { /* pas de plein écran (iPhone) */ }
}
function initTactile() {
  const zj = $('#zoneJoy'), zv = $('#zoneVue'), vj = $('#joy'), bj = vj.querySelector('i');
  const R = 55;
  // Joystick : il apparaît là où le pouce gauche se pose
  zj.addEventListener('pointerdown', e => {
    if (!enJeu()) return;
    e.preventDefault(); initSons();
    try { zj.setPointerCapture(e.pointerId); } catch (er) { /* rien */ }
    Object.assign(joy, { actif: true, id: e.pointerId, cx: e.clientX, cy: e.clientY, x: 0, y: 0, force: 0 });
    vj.style.left = e.clientX + 'px'; vj.style.top = e.clientY + 'px'; vj.classList.add('actif');
    bj.style.transform = 'translate(-50%, -50%)';
  });
  zj.addEventListener('pointermove', e => {
    if (!joy.actif || e.pointerId !== joy.id) return;
    let dx = e.clientX - joy.cx, dy = e.clientY - joy.cy;
    const L = Math.hypot(dx, dy);
    if (L > R) { dx *= R / L; dy *= R / L; }
    joy.force = Math.min(1, L / R);
    joy.x = joy.force < 0.15 ? 0 : dx / R; joy.y = joy.force < 0.15 ? 0 : dy / R;
    bj.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  });
  const finJoy = e => {
    if (e.pointerId !== joy.id) return;
    Object.assign(joy, { actif: false, id: null, x: 0, y: 0, force: 0 });
    vj.classList.remove('actif'); vj.style.left = ''; vj.style.top = '';
    bj.style.transform = 'translate(-50%, -50%)';
  };
  zj.addEventListener('pointerup', finJoy); zj.addEventListener('pointercancel', finJoy);

  // Regarder : glisser le doigt sur la droite de l'écran (ou sur le gros bouton de tir)
  const regards = new Map();
  const debutRegard = (el, e) => { try { el.setPointerCapture(e.pointerId); } catch (er) { /* rien */ } regards.set(e.pointerId, { x: e.clientX, y: e.clientY, bouge: 0 }); };
  const bougerRegard = e => {
    const r = regards.get(e.pointerId);
    if (!r) return;
    const dx = e.clientX - r.x, dy = e.clientY - r.y;
    r.x = e.clientX; r.y = e.clientY; r.bouge += Math.abs(dx) + Math.abs(dy);
    if (enJeu()) tourner(dx, dy, 0.0055 * (reglages.sensiTactile || 1));
  };
  zv.addEventListener('pointerdown', e => { if (!enJeu()) return; e.preventDefault(); initSons(); debutRegard(zv, e); });
  zv.addEventListener('pointermove', bougerRegard);
  const finRegard = e => {
    const r = regards.get(e.pointerId);
    regards.delete(e.pointerId);
    // petite touche quand on est éliminé : joueur suivant
    if (r && r.bouge < 12 && enJeu() && etat.moi.ph === 'mort') changerSpectateur();
  };
  zv.addEventListener('pointerup', finRegard); zv.addEventListener('pointercancel', finRegard);

  // Les boutons
  const CODES = { accroupi: 'KeyX', recharger: 'KeyR', mur: 'KeyF', rampe: 'KeyC', sol: 'KeyV', carte: 'KeyM', emote: 'KeyB', jeter: 'KeyG' };
  for (const b of document.querySelectorAll('#tactile [data-t]')) {
    const t = b.dataset.t;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      if (!enJeu()) return;
      initSons();
      const moi = etat.moi;
      b.classList.add('appui');
      if (t === 'tir') {
        if (moi.ph === 'mort') { changerSpectateur(); return; }
        tirAppuye = true; moi.emote = null; debutRegard(b, e);
      } else if (t === 'saut') { touches.add('Space'); actionTouche('Space'); }
      else if (t === 'viser') viseeAppuye = !viseeAppuye;
      else if (t === 'pouvoir') utiliserPouvoir();
      else if (t === 'classement') { etat.tableau = !etat.tableau; if (etat.tableau) majTableau(); $('#tableau').classList.toggle('cache', !etat.tableau); }
      else if (t === 'chat') ouvrirChat();
      else if (t === 'pause') { etat.pauseTactile = true; majPause(); }
      else if (t === 'parametres') ouvrirParametres();
      else if (CODES[t]) actionTouche(CODES[t]);
      majTactile();
    });
    if (t === 'tir') b.addEventListener('pointermove', bougerRegard);
    const fin = e => {
      b.classList.remove('appui');
      if (t === 'tir') { tirAppuye = false; regards.delete(e.pointerId); }
      if (t === 'saut') touches.delete('Space');
    };
    b.addEventListener('pointerup', fin); b.addEventListener('pointercancel', fin);
  }
  $('#tactile').addEventListener('contextmenu', e => e.preventDefault());
  // messages rapides (au-dessus du clavier du téléphone)
  const cr = $('#chatRapides');
  for (const m of Object.values(MESSAGES_RAPIDES)) {
    const b = document.createElement('button');
    b.textContent = m;
    b.addEventListener('pointerdown', e => { e.preventDefault(); envoyerChat(m, true); fermerChat(); });
    cr.appendChild(b);
  }
}
// Fenêtre des paramètres (menu, pause, en jeu)
function ouvrirParametres() {
  synchroReglages();
  $('#parametres').classList.remove('cache');
  if (!tactile && etat.ecran === 'jeu') document.exitPointerLock?.();
}
function fermerParametres() { $('#parametres').classList.add('cache'); majPause(); }
function montrerGroupeParam(g) {
  for (const b of document.querySelectorAll('.onglets-param button')) b.classList.toggle('actif', b.dataset.p === g);
  for (const d of document.querySelectorAll('.groupe-param')) d.classList.toggle('cache', d.dataset.g !== g);
}
// Taille et transparence des boutons tactiles
function appliquerBoutons() {
  document.body.classList.remove('tb-petit', 'tb-grand');
  if (reglages.tailleBoutons === 'petit') document.body.classList.add('tb-petit');
  if (reglages.tailleBoutons === 'grand') document.body.classList.add('tb-grand');
  document.documentElement.style.setProperty('--opacite-tb', reglages.opaciteBoutons ?? 0.85);
}
function vibrer(motif) { if (tactile && reglages.vibrations) try { navigator.vibrate?.(motif); } catch (e) { /* pas de vibreur */ } }

// Icônes des boutons selon ce qu'on a en main
function majTactile() {
  if (!tactile || !etat.moi) return;
  const moi = etat.moi, it = moi.inv[moi.slot], def = it && OBJETS[it.objet];
  const icone = moi.ph === 'mort' ? '👁️' : moi.construction ? '🔨' : !def ? '✊' : def.type === 'arme' ? (def.explosif ? '🚀' : '🔫') : def.type === 'melee' ? '⛏️' : def.type === 'lancer' ? '💣' : def.icone;
  const T = $('#tactile');
  T.dataset.ph = moi.ph;
  const tir = $('#tTir'); if (tir.textContent !== icone) tir.textContent = icone;
  const saut = moi.ph === 'dirigeable' ? '🪂' : moi.ph === 'chute' ? '🪁' : '⤴';
  if ($('#tSaut').textContent !== saut) $('#tSaut').textContent = saut;
  $('#tViser').classList.toggle('on', viseeAppuye);
  $('#tAccroupi').classList.toggle('on', !!moi.accroupi);
  for (const k of ['mur', 'rampe', 'sol']) T.querySelector(`[data-t=${k}]`).classList.toggle('on', moi.construction === k);
}

// ---------- Boucle principale ----------
let dernier = performance.now(), butinsVisT = 0, ombresFixesT = 0, ombresFixesMonde = null;
function boucle(maintenant) {
  requestAnimationFrame(boucle);
  const dt = Math.min(0.1, (maintenant - dernier) / 1000);
  dernier = maintenant;
  uneImage(dt); // Accueil A : le corps de la boucle est dans uneImage (aussi pour les tests : natx.image)
}
// Accueil A : sur l'accueil (page Jouer du menu), l'île n'est plus dessinée derrière le perso (fond du lobby à la place).
// Le monde 3D reste chargé tel quel : il revient en partie, dans la cinématique, le salon et les autres pages du menu.
const surAccueil = () => etat.ecran === 'menu' && menus.page === 'jouer';
// Accueil A : le perso de l'accueil en très grand sur son podium (zoom ≈ 1,32) ; cadrage normal partout ailleurs
function cadrerApercu() {
  const grand = apercu.canvas.parentElement?.id === 'sceneJouer' && !apercu.esprit && !['tete', 'delta'].includes(apercu.cadrage);
  const fov = grand ? 28 / 1.32 : 28;
  if (apercu.camera.fov !== fov) { apercu.camera.fov = fov; apercu.camera.updateProjectionMatrix(); }
}
function uneImage(dt) {
  lireManette(dt);
  miseAJour(dt);
  ciel.position.copy(camera.position);
  // rien au-delà de la brume (la grande île est découpée en blocs : ceux qui sont trop loin ne sont pas dessinés)
  let loin = Math.max(450, scene.fog.far * 1.05 + 40);
  if (etat.ecran === 'jeu' && etat.meshZone && etat.meshZone.visible) {
    const zm = etat.meshZone;
    loin = Math.max(loin, Math.min(1300, Math.hypot(camera.position.x - zm.position.x, camera.position.z - zm.position.z) + zm.scale.x + 20));
  }
  if (Math.abs(camera.far - loin) > 5) { camera.far = loin; camera.updateProjectionMatrix(); }
  if (etat.monde && etat.monde.majVisibilite) etat.monde.majVisibilite(camera.position.x, camera.position.z, camera.position.y);
  // objets par terre : seulement ceux qui sont assez près (les rares se voient de plus loin, avec leur rayon de lumière)
  butinsVisT -= dt;
  if (butinsVisT <= 0) {
    butinsVisT = 0.3;
    const cx = camera.position.x, cz = camera.position.z;
    for (const b of etat.butins.values()) b.mesh.visible = Math.hypot(b.x - cx, b.z - cz) < ((b.rarete || 0) >= 3 ? 230 : 130);
  }
  if ((etat.ecran === 'jeu' || etat.monde) && !surAccueil()) { // Accueil A : pas d'île derrière l'accueil
    if (Q().bloom) composer.render(); else renderer.render(scene, camera);
  }
  if (etat.ecran === 'menu' || !$('#fin').classList.contains('cache')) { cadrerApercu(); apercu.rendre(dt); } // Accueil A : cadrerApercu
  surveillerFps(dt);
}

// Si ça rame en qualité haute, on le propose de baisser
let fpsT = 0, fpsN = 0, fpsPropose = false;
function surveillerFps(dt) {
  if (etat.ecran !== 'jeu' || fpsPropose || reglages.qualite === 'basse') return;
  fpsT += dt; fpsN++;
  if (fpsT >= 6) {
    const fps = fpsN / fpsT;
    fpsT = 0; fpsN = 0;
    if (fps < 28) { fpsPropose = true; toast(`🐢 Ça rame un peu (${Math.round(fps)} images/s) : baisse la qualité dans ⚙️ Réglages du menu.`, 6000); }
  }
}

// Petits effets d'ambiance autour de la caméra : fumée des cheminées, coffres qui brillent, fontaines
let ambianceT = 0;
function ambiance(dt) {
  const m = etat.monde;
  if (!m) return;
  ambianceT -= dt;
  if (ambianceT > 0) return;
  ambianceT = 0.12;
  const cx = camera.position.x, cz = camera.position.z;
  for (const c of m.cheminees) {
    if (Math.abs(c.x - cx) > 140 || Math.abs(c.z - cz) > 140) continue;
    if (Math.random() < 0.5) particules.ajouter({ x: c.x + (Math.random() - 0.5) * 0.4, y: c.y, z: c.z + (Math.random() - 0.5) * 0.4, vx: 0.4, vy: 1.2, vz: 0.2, couleur: '#e6e9ee', taille: 0.7, tailleFin: 2.6, vie: 3.2, alpha: 0.45, frein: 0.2 });
  }
  for (const c of m.coffres) {
    if (c.ouvert || Math.abs(c.x - cx) > (c.dore ? 80 : 45) || Math.abs(c.z - cz) > (c.dore ? 80 : 45)) continue;
    for (let k = 0; k < (c.dore ? 3 : 1); k++) if (Math.random() < 0.6) particules.ajouter({ x: c.x + (Math.random() - 0.5) * 1.2, y: c.y + 0.3 + Math.random() * 0.6, z: c.z + (Math.random() - 0.5) * 1.2, vy: 0.6 + Math.random() * (c.dore ? 1.5 : 0.6), couleur: '#ffe27a', forme: c.dore ? 2 : 3, taille: c.dore ? 0.3 : 0.22, tailleFin: 0.04, vie: 1, additif: true });
  }
  // constructions abîmées qui fument
  for (const c of m.constructions.values()) {
    if (!c.mesh || c.pv >= c.pvMax * 0.5) continue;
    const q = c.mesh.position;
    if (Math.abs(q.x - cx) > 60 || Math.abs(q.z - cz) > 60 || Math.random() > 0.4) continue;
    particules.ajouter({ x: q.x + (Math.random() - 0.5) * 2.5, y: q.y + 0.5 + Math.random(), z: q.z + (Math.random() - 0.5) * 2.5, vx: 0.2, vy: 0.9, couleur: '#7d7d7d', taille: 0.6, tailleFin: 1.8, vie: 1.5, alpha: 0.35, frein: 0.5 });
  }
  // fumée violette des ravitaillements posés
  for (const r of etat.ravitos.values()) {
    if (r.ouvert || !r.pose || Math.abs(r.x - cx) > 220 || Math.abs(r.z - cz) > 220) continue;
    for (let k = 0; k < 2; k++) particules.ajouter({ x: r.x + (Math.random() - 0.5) * 0.8, y: r.sol + 1.4, z: r.z + (Math.random() - 0.5) * 0.8, vx: 0.4 + Math.random() * 0.3, vy: 2.4 + Math.random(), vz: 0.2, couleur: k ? '#b552ff' : '#d79bff', taille: 1, tailleFin: 3.2, vie: 3.5, alpha: 0.55, frein: 0.25 });
  }
  // étincelles vertes des fontaines de soin
  for (const so of m.sources || []) {
    if (Math.abs(so.x - cx) > 60 || Math.abs(so.z - cz) > 60) continue;
    particules.ajouter({ x: so.x + (Math.random() - 0.5) * 2.6, y: so.y + 0.5, z: so.z + (Math.random() - 0.5) * 2.6, vy: 0.8 + Math.random(), couleur: '#5bffb0', forme: 2, taille: 0.22, tailleFin: 0.04, vie: 1.2, additif: true });
  }
  for (const f of m.lieuxFontaines || []) {
    if (Math.abs(f.x - cx) > 70 || Math.abs(f.z - cz) > 70) continue;
    for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28; particules.ajouter({ x: f.x, y: f.y, z: f.z, vx: Math.cos(a) * 1.2, vy: 3 + Math.random(), vz: Math.sin(a) * 1.2, couleur: '#cdefff', taille: 0.18, tailleFin: 0.1, vie: 0.8, gravite: 9, alpha: 0.85 }); }
  }
}
function miseAJour(dt) {
  if (enJeu()) {
    if (hote && hote.enCours) { hote.tick(dt); etat.temps = hote.temps; } else etat.temps += dt;
    majMoi(dt);
    majAutres(dt);
    majButins(dt);
    majEsprits(dt);
    majCamera(dt);
    majZone(dt);
    majHUD(dt);
    envoyerEtat(dt);
    etat.monde.animer(dt);
    ambiance(dt);
    majProjectiles(dt);
    majRavitos(dt);
    majCargo(dt);
    majBoules(dt);
    const nuit = etat.monde.carteFinie && etat.monde.ambiance && Number.isFinite(etat.monde.ambiance.nuit) ? etat.monde.ambiance.nuit : null; // Modes : Lune
    majJourNuit(nuit !== null ? nuit : etat.options.entrainement ? 0 : borner((etat.temps - 90) / 420, 0, 1));
    if (etat.module) appeler(etat.module, 'client', 'maj', ctxMode(), dt); // Modes
    if (etat.dirigeable) {
      const md = etat.meshDirigeable;
      const p = posDirigeable(etat.dirigeable, etat.temps);
      md.visible = etat.temps < etat.dirigeable.duree + 8;
      const fin = Math.max(0, etat.temps - etat.dirigeable.duree);
      md.position.set(p.x + p.vx * fin, p.y + fin * 4, p.z + p.vz * fin);
      md.rotation.y = Math.atan2(-p.vx, -p.vz);
      md.userData.helice.rotation.z += dt * 20;
      md.userData.helice2.rotation.z += dt * 20;
      md.userData.lumiere.visible = Math.sin(etat.temps * 6) > 0;
    }
  } else if (etat.ecran === 'cinematique' && etat.monde) {
    // cinématique de la saison (js/histoire.js) : elle tient la caméra
    if (etat.histoire) etat.histoire.maj(dt);
    etat.monde.animer(dt);
  } else if (etat.monde) {
    majJourNuit(nuitAccueilNouvelAn()); // Nouvel An 2027 : ciel de fête pendant les feux (0 le reste du temps ; pages du menu où l'île se voit)
    scene.fog.far = 1450; scene.fog.near = 300; // (accueil : on voit la grande île, quel que soit le réglage de distance ; air limpide, rendu réaliste)
    etat.angleMenu += dt * 0.04;
    camera.fov = 60; camera.updateProjectionMatrix();
    camera.position.set(Math.cos(etat.angleMenu) * 330, 120, Math.sin(etat.angleMenu) * 330); // (au-dessus de la grande île)
    camera.lookAt(0, 5, 0);
    // ombres sur toute la partie visible de l'île ; elle ne bouge pas : la carte des ombres reste fixe et n'est
    // redessinée que toutes les 1,5 s (au lieu de chaque image : l'accueil reste aussi rapide qu'avant), et tout de
    // suite en arrivant à l'accueil (retour d'une partie) ou quand l'île vient d'être refaite
    if (!surAccueil()) { // Accueil A : l'île n'est pas dessinée sur l'accueil (ni ombres, ni animations, ni fumées à calculer)
      placerSoleil(0, 0, 0, 340);
      ombresFixesT -= dt;
      if (ombresFixesT <= 0 || ombresFixesMonde !== etat.monde) { ombresFixesT = 1.5; ombresFixesMonde = etat.monde; renderer.shadowMap.needsUpdate = true; }
      renderer.shadowMap.autoUpdate = false;
      etat.monde.animer(dt);
      ambiance(dt);
    } else ombresFixesMonde = null; // Accueil A : en allant sur une autre page du menu, les ombres sont refaites tout de suite
  }
  if (etat.ecran === 'jeu' || etat.ecran === 'cinematique') { renderer.shadowMap.autoUpdate = true; ombresFixesMonde = null; } // (en partie : ombres refaites à chaque image)
  if (etat.mer) etat.mer.material.uniforms.uTemps.value += dt;
  ciel.material.uniforms.uTemps.value += dt; // (les nuages avancent doucement)
  etat.secousse = Math.max(0, etat.secousse - dt * 2.2);
  majMouettes(dt, performance.now() / 1000);
  // ping vers l'hôte (pour les invités)
  if (!reseau.estHote && reseau.connHote) { etat.pingT -= dt; if (etat.pingT <= 0) { etat.pingT = 2; reseau.versHote({ t: 'ping', c: performance.now() }); } }
  majEffets(dt);
  particules.maj(dt, camera, renderer.domElement.height);
  if (particules250) particules250.maj(dt, camera, renderer.domElement.height);
  majDegats(dt);
  // Nouvel An 2027 (accueil = page Jouer du lobby, où l'île n'est pas dessinée : le feu y a son propre calque, nouvel_an_accueil.js)
  majNouvelAn(dt, { enPartie: !!enJeu(), ecran: etat.ecran, camera, soir: Math.max(0, soirActuel), qualite: reglages.qualite,
    hauteurPx: renderer.domElement.height, accueil: surAccueil() });
}

// ---------- Écrans et menus ----------
function afficherEcran(nom) {
  etat.ecran = nom;
  for (const id of ['menu', 'salon', 'chargement']) $('#' + id).classList.toggle('cache', id !== nom);
  $('#hud').classList.toggle('cache', nom !== 'jeu');
  if (nom !== 'jeu') { $('#grandeCarte').classList.add('cache'); etat.grandeCarte = false; }
  if (nom === 'menu') menus.montrerPage(menus.page || 'jouer');
  if (nom === 'menu' || nom === 'salon') { jouerMusique('menu'); reglerVent(0); }
  document.body.classList.toggle('en-jeu', nom === 'jeu');
  if (nom !== 'jeu') { joy.actif = false; joy.x = joy.y = joy.force = 0; etat.pauseTactile = false; }
  if (nom !== 'jeu') { $('#chatSaisie').classList.add('cache'); etat.tableau = false; $('#tableau').classList.add('cache'); }
  majPause();
}
const ASTUCES = ['Construis une rampe (C) pour prendre de la hauteur !', 'Les coffres brillent : ouvre-les avec E.', 'Frappe les arbres avec la pioche pour gagner du bois 🪵.',
  'Les objets dorés sont légendaires : ils font plus de dégâts.', 'Reste dans le cercle blanc de la carte quand la zone avance.', 'Appuie sur B pour faire ton émote 💃.',
  'Chaque élimination rapporte 25 🪙 à dépenser dans la boutique.', 'Les champignons violets te font rebondir très haut 🍄.', 'Les fontaines vertes des villages te soignent ✚.',
  'Les coffres dorés contiennent une arme épique ou légendaire 🌟.', 'Un ravitaillement tombe plusieurs fois par partie : suis la fumée violette 📦.',
  'Accroupi (X), tu tires plus précisément.', 'Sur la grande carte (M), clique pour poser un repère.', 'Attention : tomber de trop haut fait mal !',
  'Les défis du jour rapportent des 🪙 et de l\'XP.', 'Tab affiche le classement de la partie.'];
function chargement(texte) {
  $('#txtChargement').textContent = texte;
  $('#astuceChargement').textContent = '💡 ' + ASTUCES[Math.floor(Math.random() * ASTUCES.length)];
  afficherEcran('chargement');
}

function texteOptions(o) {
  const r = MODES[modeValide(o.mode)];
  const carte = r.reserve ? r.carte : o.carte && CARTES[o.carte] && o.carte === carteProposee(o.mode, { staff: true }) ? o.carte : null; // Modes
  return [`${r.icone} ${r.nom}`, carte && CARTES[carte] ? `🗺️ ${CARTES[carte].nom}` : null, `🤖 ${o.bots} ${o.mode === 'entrainement' ? 'mannequins' : 'bots'}${o.mode === 'entrainement' ? '' : ` (${['facile', 'normal', 'difficile'][o.difficulte] || 'normal'})`}`,
    o.mode === 'entrainement' || r.zoneFixe ? null : `🌀 Zone ${o.vitesseZone === 'eclair' ? 'éclair' : o.vitesseZone || 'normale'}`, o.matsDepart && o.mode !== 'entrainement' ? `🪵 ${o.matsDepart} au départ` : null, o.fete ? '🎉 Butin de fête' : null].filter(Boolean).join(' · ');
}
function majSalon(m) {
  // quelqu'un arrive dans le salon
  if (etat.salonIds && etat.ecran === 'salon') {
    for (const j of m.joueurs) if (j.id !== reseau.monId && !etat.salonIds.includes(j.id)) { toast(`👋 ${j.nom} a rejoint le salon`); son('arrivee'); }
  }
  etat.salonIds = m.joueurs.map(j => j.id);
  // les cosmétiques des potes se chargent pendant qu'on attend dans le salon
  chargerCosmetiques(m.joueurs.flatMap(j => clesLook(nettoyerLook(j.look)))).catch(() => {});
  etat.salon = m;
  // Modes : l'hôte a un badge de partie : on le fait vérifier par le serveur dès maintenant (prêt pour un mode réservé)
  if (!reseau.estHote && Array.isArray(m.joueurs) && m.joueurs.some(j => j && j.hote && j.bp)) verifierHote(m).catch(() => {}); // Modes : badge de partie
  const ul = $('#listeJoueurs');
  ul.innerHTML = '';
  for (const j of m.joueurs) {
    const li = document.createElement('li');
    let avatar = '';
    try {
      const look = nettoyerLook(j.look);
      avatar = `<img class="avatar" alt="" src="${apercu.miniatureCosmetique({ cat: 'tenue', id: look.tenue }, j.couleur)}">`;
    } catch (e) { avatar = `<span class="pastille" style="background:${echapper(j.couleur)}"></span>`; }
    li.innerHTML = `${avatar}${echapper(j.nom)}${j.hote ? '<span class="tag">👑 hôte</span>' : ''}${j.id === reseau.monId ? '<span class="tag">(toi)</span>' : ''}`;
    if (reseau.estHote && reseau.code && j.id !== reseau.monId && !etat.tournoi) { // Tournois : pas d'exclusion dans un match
      const b = document.createElement('button');
      b.className = 'exclure'; b.title = 'Exclure ce joueur'; b.textContent = '✖';
      b.onclick = () => { if (confirm(`Exclure ${j.nom} de la partie ?`)) reseau.versHote({ t: 'exclure', id: j.id }); };
      li.appendChild(b);
    }
    ul.appendChild(li);
  }
  $('#resumeOptions').textContent = texteOptions(m.options);
  $('#chatSalon').classList.toggle('cache', !reseau.code);
  $('#nbJoueurs').textContent = `(${m.joueurs.length} + ${m.options.bots} bots)`;
  $('#blocCode').classList.toggle('cache', !m.code);
  $('#codePartie').textContent = m.code || '';
  $('#optionsHote').classList.toggle('cache', !reseau.estHote);
  $('#attenteHote').classList.toggle('cache', reseau.estHote || m.enCours);
  if (!reseau.estHote) $('#infoSalon').textContent = m.enCours ? 'Une partie est en cours : tu joueras à la prochaine !' : '';
  if (etat.tournoi) { verrouillerSalonTournoi(etat.tournoi); departAutoTournoi(m); } // Tournois
  if (etat.ecran === 'chargement' || etat.ecran === 'menu') afficherEcran('salon');
}

function majChoixModes() {
  construireModes(); // Modes : la liste suit l'accès (staff, modes ouverts à tous)
  const mode = modeChoisi(modeValide(reglages.mode), accesModes()); // Modes : un mode réservé sans accès = Battle Royale
  const vedette = evenementEnCours('mode'); // programme du jour : le mode qui rapporte XP × 2 en ce moment
  for (const b of document.querySelectorAll('#choixModes [data-mode]')) { b.classList.toggle('choisi', b.dataset.mode === mode); b.classList.toggle('vedette', !!vedette && vedette.mode === b.dataset.mode); }
  const r = MODES[mode];
  $('#descMode').textContent = r.regle;
  $('#btnSoloTexte').textContent = `${r.icone} Jouer en ${r.nom} `;
  majBoutonCarte(mode);
  majAccueilMode(mode); // Accueil A : carte du mode choisi, fiche et tuiles de la fenêtre des modes
}
// ---------- Modes : liste des modes et choix de la carte (réservés au staff, ou ouverts depuis l'espace admin) ----------
// Les joueurs sans accès voient exactement la liste d'avant ; le staff voit en plus 🆚 Rouges contre Bleus, et un bouton
// « 🗺️ » pour jouer Mêlée, Entraînement, Tireurs d'élite et Lune sur leur nouvelle carte (choisie par défaut).
let modesConstruits = '';
function construireModes() {
  const acces = accesModes();
  const ids = Object.keys(MODES).filter(id => modeDisponible(id, acces));
  const cle = ids.join(',');
  if (cle === modesConstruits) return;
  modesConstruits = cle;
  $('#choixModes').replaceChildren(...ids.map(id => {
    const r = MODES[id], b = document.createElement('button');
    b.dataset.mode = id; b.title = r.court + (r.reserve ? ' (réservé au staff)' : '');
    b.innerHTML = `${iconeMode(id)}<span class="nom-tuile">${echapper(r.nom)}</span>`; // Accueil A : icône de la maquette B
    if (r.reserve) b.classList.add('reserve');
    b.onclick = () => { son('clic'); montrerFicheMode(id); }; // Accueil A : la fiche du mode ; seul « ✔ Sélectionner » le choisit (choisirMode)
    return b;
  }));
  $('#choixModes').classList.toggle('onze', ids.length > 10);
  const choisi = $('#modeJeu').value;
  $('#modeJeu').replaceChildren(...ids.map(id => { const r = MODES[id]; return new Option(`${r.icone} ${r.nom} (${r.court.toLowerCase()})`, id); }));
  $('#modeJeu').value = ids.includes(choisi) ? choisi : modeChoisi(modeValide(reglages.mode), acces);
}
// La carte voulue pour ce mode : la nouvelle (par défaut) ou l'île ; null si ce mode n'a pas de nouvelle carte permise
// Accueil A : « ✔ Sélectionner » dans la fiche d'un mode (js/accueil.js) : le même choix qu'avant le clic sur la tuile
function choisirMode(id) { reglages.mode = id; sauverReglages(); son('clic'); majChoixModes(); }
function carteVoulue(mode) {
  const c = carteProposee(mode, accesModes());
  if (!c) return null;
  const v = reglages.cartes && reglages.cartes[mode];
  return v === 'ile' ? 'ile' : c;
}
function majBoutonCarte(mode) {
  const b = $('#btnCarte'), c = carteProposee(mode, accesModes());
  if (!b) return;
  b.classList.toggle('cache', !c);
  if (!c) return;
  const v = carteVoulue(mode);
  b.innerHTML = v === 'ile' ? '🏝️ <b>Île</b>' : `🗺️ <b>${echapper(CARTES[c].nom)}</b>`;
  b.title = `Carte : ${v === 'ile' ? 'Île' : CARTES[c].nom} (touche pour changer ; nouvelle carte réservée au staff)`;
}
function majCarteSalon() {
  const mode = $('#modeJeu').value, c = carteProposee(mode, accesModes());
  $('#ligneCarte').classList.toggle('cache', !c);
  if (!c) return;
  $('#carteJeu').replaceChildren(new Option(`🗺️ ${CARTES[c].nom}`, c), new Option('🏝️ Île', 'ile'));
  $('#carteJeu').value = carteVoulue(mode) || 'ile';
}
function majDefisEntrainement() {
  const el = $('#defisEntrainement');
  el.classList.toggle('cache', !etat.defis);
  if (!etat.defis) return;
  el.replaceChildren(...DEFIS_ENTRAINEMENT.map(d => {
    const n = Math.min(d.n, etat.defis[d.id] || 0), fait = n >= d.n;
    const li = document.createElement('div');
    li.className = 'defi' + (fait ? ' fait' : '');
    li.textContent = `${fait ? '✅' : d.icone} ${d.texte} ${n}/${d.n}`;
    return li;
  }));
}

function quitter() {
  try { reseau.fermer(); } catch (e) { /* rien */ }
  location.href = location.pathname + (etat.tournoi ? '?tournoi=suite' : ''); // Tournois : retour à la page Tournois
}

function lireOptionsSalon() {
  if (!hote) return;
  if (hote.tournoi) return; // Tournois : les options d'un match ne bougent pas
  const o = hote.options;
  o.bots = +$('#nbBots').value; o.difficulte = +$('#difficulte').value;
  o.mode = modeChoisi(modeValide($('#modeJeu').value), accesModes()); o.vitesseZone = $('#vitesseZone').value; o.matsDepart = +$('#matsDepart').value; // Modes : un mode réservé seulement avec l'accès
  o.fete = $('#optFete').checked; o.entrainement = o.mode === 'entrainement';
  o.carte = carteProposee(o.mode, accesModes()) && $('#carteJeu').value !== 'ile' ? carteProposee(o.mode, accesModes()) : null; // Modes : nouvelle carte
}
// Choisir un mode remet ses réglages conseillés (nombre de bots, vitesse de la zone)
function appliquerMode(mode) {
  const r = MODES[modeValide(mode)];
  $('#modeJeu').value = modeValide(mode);
  const nb = $('#nbBots');
  nb.max = r.botsMax; nb.value = r.bots; $('#nbBotsTxt').textContent = r.bots;
  $('#vitesseZone').value = r.zone;
  $('#vitesseZone').disabled = mode === 'entrainement' || !!r.zoneFixe; // entraînement et Mêlée : la zone ne bouge pas
  $('#matsDepart').disabled = mode === 'entrainement';
  $('#regleMode').textContent = r.icone + ' ' + r.regle;
  majCarteSalon(); // Modes
}
function demarrerHote() {
  hote = new Hote(reseau, { preparerMonde, acces: accesModes, badgePartie: badgeDePartie, signatureCargo: (id, sig) => reclamerRecompenseCargo(id, sig), evenementDuJour: type => evenementEnCours(type) }); // Modes : acces, badgePartie
  appliquerMode(modeChoisi(modeValide(reglages.mode), accesModes()));
  lireOptionsSalon();
  reseau.surMessageClient = recevoir;
  reseau.versHote(messageBonjour());
}
// le message « bonjour » (entrée dans un salon) : le même pour Créer, Jouer, Rejoindre et les matchs de tournoi
const messageBonjour = () => ({ t: 'bonjour', saison: SAISON, nom: reglages.pseudo, couleur: reglages.couleur, look: monLook(), esp: meilleuresRaretes(profil.collectionEsprits), niv: etat.niveauxEsprits || {}, depart: espritDepartValide(), ref: etatBoite().ref, staff: etatBoite().staff?.badge || null, regles: reglesAcceptees() ? VERSION_REGLES : 0 });

// ---------- Règles OBLIGATOIRES (js/regles.js) ----------
// Avant la 1re partie (et à chaque nouvelle version des règles), il faut les lire jusqu'en bas, rester au moins
// LECTURE_MIN secondes dessus, cocher « J'ai lu… » puis accepter. Toutes les entrées dans une partie passent par
// exigerRegles() ; l'hôte refuse aussi un joueur qui ne les a pas acceptées (js/hote.js, 'bonjour').
// Le serveur note la version et la date (POST /api/regles/accepter) pour l'espace admin.
const LECTURE_MIN = 12;
const reglesAcceptees = () => reglages.reglesAcceptees === VERSION_REGLES;
const REGLES_ETAT = { apres: null, obligatoire: false, enBas: false, lu: 0, dernier: 0, minuteur: 0 };
const BONUS_TOAST = { montant: 0, attente: false }; // Accueil A : toast du bonus du jour en attente des règles (direBonusDuJour)
function ouvrirRegles(obligatoire = !reglesAcceptees(), apres = null) {
  const R = REGLES_ETAT, f = $('#fenetreRegles'), zone = $('#contenuRegles');
  // déjà ouverte en mode obligatoire (ex. touche Entrée du code pendant la lecture) : on garde la lecture en cours
  if (!f.classList.contains('cache') && R.obligatoire && obligatoire) { if (apres) R.apres = apres; return; }
  R.obligatoire = obligatoire; R.apres = apres; R.enBas = false; R.lu = 0; R.dernier = performance.now();
  f.classList.toggle('obligatoire', obligatoire);
  $('#introRegles').textContent = obligatoire
    ? 'Pour jouer, lis les règles jusqu\'en bas, puis accepte-les. Elles valent pour tous les joueurs, staff compris.'
    : 'Pour que tout le monde s\'amuse. Elles valent pour tous les joueurs, staff compris.';
  $('#accordRegles').checked = false;
  f.classList.remove('cache');
  zone.scrollTop = 0;
  try { zone.focus({ preventScroll: true }); } catch (e) { /* rien */ }
  clearInterval(R.minuteur);
  R.minuteur = obligatoire ? setInterval(majBoutonRegles, 250) : 0;
  requestAnimationFrame(verifierBasRegles);
  majBoutonRegles();
}
function fermerRegles() {
  const R = REGLES_ETAT;
  $('#fenetreRegles').classList.add('cache');
  clearInterval(R.minuteur);
  R.minuteur = 0; R.apres = null;
  if (BONUS_TOAST.attente) { BONUS_TOAST.attente = false; setTimeout(() => toast(`🎁 Bonus du jour : +${BONUS_TOAST.montant} 🪙 !`, 4000), 600); } // Accueil A
}
// Accueil A (correctif du 29 déc.) : le toast du bonus du jour ne se pose jamais sur la fenêtre des règles obligatoires
// (elle s'ouvre toute seule pour un nouveau joueur) : il attend qu'elle soit fermée. Les pièces, elles, sont déjà données.
function direBonusDuJour(montant) {
  if (!montant) return;
  BONUS_TOAST.montant = montant;
  if (!reglesAcceptees() || !$('#fenetreRegles').classList.contains('cache')) { BONUS_TOAST.attente = true; return; }
  toast(`🎁 Bonus du jour : +${montant} 🪙 !`, 4000);
}
// arrivé en bas du texte (ou texte assez court pour tenir sans défiler)
function verifierBasRegles() {
  const z = $('#contenuRegles');
  if (z.clientHeight > 0 && z.scrollTop + z.clientHeight >= z.scrollHeight - 6) REGLES_ETAT.enBas = true;
  majBoutonRegles();
}
function majBoutonRegles() {
  const R = REGLES_ETAT, b = $('#accepterRegles'), c = $('#accordRegles');
  if (!R.obligatoire) { b.disabled = false; b.textContent = '✔ Fermer'; return; }
  const t = performance.now();
  if (R.minuteur && !document.hidden) R.lu += Math.min(1, Math.max(0, (t - R.dernier) / 1000)); // le temps ne compte que si la page est affichée
  R.dernier = t;
  const reste = Math.max(0, Math.ceil(LECTURE_MIN - R.lu));
  c.disabled = !R.enBas;
  $('#ligneAccord').classList.toggle('grise', !R.enBas);
  if (!R.enBas) c.checked = false;
  b.disabled = !(R.enBas && reste === 0 && c.checked);
  b.textContent = !R.enBas ? `⬇️ Lis jusqu'en bas${reste ? ' · ' + reste + ' s' : ''}`
    : reste > 0 ? `⏳ Encore ${reste} s de lecture`
    : !c.checked ? '☑️ Coche la case pour accepter'
    : R.apres ? '✔ J\'accepte et je joue' : '✔ J\'accepte les règles';
}
// le serveur garde la version et la date. Envoyé à chaque lancement : le serveur ne note que la 1re fois (par joueur et
// par version), et l'acceptation suit ainsi l'identité du joueur (récupération de compte sur un autre appareil…)
function noterReglesServeur() {
  if (!URL_API || !reglesAcceptees()) return;
  accepterRegles(VERSION_REGLES).catch(() => {});
}
// Toutes les entrées dans une partie (Jouer, Créer, Rejoindre, touche Entrée, Lancer, Rejouer) passent par ici
function exigerRegles(action) {
  if (reglesAcceptees()) return action();
  $('#erreurMenu').textContent = '';
  ouvrirRegles(true, action);
}

// ---------- Tournois : entrer dans la salle secrète d'un match (docs/PLAN-TOURNOIS.md § 6.4) ----------
// Le SERVEUR donne le code de la salle et le rôle (hôte ou invité) ; js/tournois.js appelle entrerDansMatchTournoi.
// Le match se joue en Mêlée 1 contre 1, sans bot, sur l'île de la saison (aucune modification de reseau.js).
const dejaDansUnePartie = () => !!hote || !!reseau.code || ['salon', 'jeu', 'chargement', 'cinematique'].includes(etat.ecran);
async function entrerDansMatchTournoi(m) {
  if (!m || !m.manche || typeof m.manche.code !== 'string' || !m.adversaire) return;
  if (dejaDansUnePartie()) return; // partie ou salon déjà ouvert : tournois.js propose d'abord de quitter
  if (!reglesAcceptees()) { exigerRegles(() => entrerDansMatchTournoi(m)); return; }
  if (etatBoite().suspension) { $('#erreurMenu').textContent = '⛔ Compte suspendu : pas de match de tournoi.'; return; }
  initSons(); lirePseudo(); pleinEcranMobile();
  etat.tournoi = m;
  if (m.manche.role === 'hote') {
    chargement('Ton match de tournoi se prépare…');
    try { await reseau.heberger(m.manche.code); }
    catch (err) { try { reseau.fermer(); } catch (e) { /* rien */ } etat.tournoi = null; afficherEcran('menu'); salleTournoi(m, 'echec', String(err.type || err.message || '')); return; }
    demarrerHote();
    hote.tournoi = { attendus: [etatBoite().ref, m.adversaire.ref], dureeJeu: m.manche.duree_jeu || 420 };
    Object.assign(hote.options, { mode: 'melee', bots: 0, difficulte: 1, fete: false, entrainement: false, matsDepart: 100, vitesseZone: 'normale', carte: null });
    hote.diffuserSalon();
    verrouillerSalonTournoi(m);
    salleTournoi(m, 'ouverte');
  } else {
    chargement('Connexion à ton match de tournoi…');
    reseau.surMessageClient = recevoir;
    reseau.surPerteHote = () => { if (!etat.exclu) location.href = location.pathname + '?tournoi=suite&erreur=hote'; };
    try { await reseau.rejoindre(m.manche.code); reseau.versHote(messageBonjour()); verrouillerSalonTournoi(m); }
    catch (err) { try { reseau.fermer(); } catch (e) { /* rien */ } etat.tournoi = null; afficherEcran('menu'); salleTournoi(m, 'echec_rejoindre', String(err.type || err.message || '')); }
  }
}
// Salon d'un match : pas de code à partager, pas de réglages, pas de bouton « Lancer » (départ automatique)
function verrouillerSalonTournoi(m) {
  for (const id of ['#blocCode', '#optionsHote', '#btnLancer']) $(id)?.classList.add('cache');
  if (departTournoi) return; // « la manche commence dans 10 s » reste affiché
  const s = Array.isArray(m.score) ? m.score : [0, 0];
  $('#infoSalon').textContent = `⚔️ ${m.nom_tour || 'Tournoi'} · Manche ${m.manche ? m.manche.numero : 1} · ${s[0] | 0} – ${s[1] | 0} contre ${(m.adversaire && m.adversaire.pseudo) || '?'}`
    + (reseau.estHote ? ' · en attente de ton adversaire…' : ' · la manche commence dès que vous êtes là tous les deux');
}
// Hôte : les deux joueurs attendus sont dans le salon → la manche démarre toute seule 10 s plus tard
function departAutoTournoi(m) {
  if (!hote || !hote.tournoi || !m || m.enCours) return;
  const refs = new Set((m.joueurs || []).map(p => p.ref));
  const complet = hote.tournoi.attendus.every(r => refs.has(r)) && (m.joueurs || []).length >= 2;
  if (complet && !departTournoi) {
    salleTournoi(etat.tournoi, 'complete');
    $('#infoSalon').textContent = '⚔️ Ton adversaire est là : la manche commence dans 10 s…';
    departTournoi = setTimeout(() => { departTournoi = null; if (!hote || hote.enCours) return; initSons(); chargement('L\'île se prépare…'); verrouiller(); setTimeout(() => hote.demarrer(), 60); }, 10000);
  }
  if (!complet && departTournoi) { clearTimeout(departTournoi); departTournoi = null; verrouillerSalonTournoi(etat.tournoi); }
}
// Nouvelle manche d'une série (ou manche rejouée) dans la MÊME salle : l'hôte ramène tout le monde au salon
function majMatchTournoi(m) {
  const t = etat.tournoi;
  if (!t || !t.manche) return;
  // Tournois : le match est fini (forfait, temps du tournoi écoulé…) ou en a remplacé un autre pendant qu'on attend encore
  // au salon : on ne reste pas dans une salle morte, retour à la page Tournois (pendant une partie : rien, l'écran de fin s'en charge)
  if ((!m || m.id !== t.id || !m.manche) && etat.ecran === 'salon' && !(hote && hote.enCours)) {
    if (!quitteTournoi) { quitteTournoi = setTimeout(quitter, 2500); toast('⚔️ Ce match est terminé : retour aux tournois…', 2500); }
    return;
  }
  if (!m || m.id !== t.id || !m.manche || m.manche.code !== t.manche.code) return;
  const neuve = m.manche.numero !== t.manche.numero || m.manche.essai !== t.manche.essai;
  etat.tournoi = m;
  if (neuve && hote && hote.tournoi && hote.enCours && etat.fini) hote.retourSalon();
}

function lirePseudo() {
  let p = $('#pseudo').value.trim().slice(0, 16);
  if (!p) { p = 'Joueur' + Math.floor(Math.random() * 900 + 100); $('#pseudo').value = p; }
  reglages.pseudo = p; sauverReglages();
  return p;
}

function initMenu() {
  $('#pseudo').value = reglages.pseudo;
  const cc = $('#couleurs');
  for (const c of COULEURS) {
    const b = document.createElement('button');
    b.style.background = c; b.title = c;
    if (c === reglages.couleur) b.className = 'choisi';
    b.onclick = () => { reglages.couleur = c; sauverReglages(); for (const x of cc.children) x.className = x === b ? 'choisi' : ''; menus.montrerPerso(); };
    cc.appendChild(b);
  }
  // couleur de peau : 10 teintes + « 🎨 » pour en choisir une autre
  const pp = $('#peaux');
  const choisirPeau = (c, fini = true) => {
    reglages.peau = c.toLowerCase(); sauverReglages();
    for (const x of pp.children) x.classList.toggle('choisi', x.dataset.peau === reglages.peau || (x.classList.contains('peau-perso') && !TEINTES_PEAU.includes(reglages.peau)));
    menus.montrerPerso();
    if (fini) menus.surLook(); // dans un salon : les autres voient la nouvelle couleur
  };
  for (const c of TEINTES_PEAU) {
    const b = document.createElement('button');
    b.style.background = c; b.title = 'Peau'; b.dataset.peau = c; b.setAttribute('aria-label', 'Couleur de peau ' + c);
    b.onclick = () => choisirPeau(c);
    pp.appendChild(b);
  }
  const autre = document.createElement('label');
  autre.className = 'peau-perso'; autre.title = 'Choisir une autre couleur';
  autre.innerHTML = '<input type="color" aria-label="Autre couleur de peau">';
  const champPeau = autre.querySelector('input');
  champPeau.value = reglages.peau;
  champPeau.addEventListener('input', () => choisirPeau(champPeau.value, false)); // pendant qu'on cherche la couleur
  champPeau.addEventListener('change', () => choisirPeau(champPeau.value));
  pp.appendChild(autre);
  for (const x of pp.children) x.classList.toggle('choisi', x.dataset.peau === reglages.peau || (x === autre && !TEINTES_PEAU.includes(reglages.peau)));
  // cheveux : 5 coiffures + chauve, 12 couleurs + « 🎨 » pour en choisir une autre
  const cf = $('#coiffures'), tc = $('#teintesCheveux');
  const majCheveux = (fini = true) => {
    sauverReglages();
    for (const x of cf.children) x.classList.toggle('choisi', +x.dataset.coiffure === reglages.coiffure);
    for (const x of tc.children) x.classList.toggle('choisi', x.dataset.cheveux === reglages.cheveux || (x.classList.contains('peau-perso') && !TEINTES_CHEVEUX.includes(reglages.cheveux)));
    tc.classList.toggle('grise', reglages.coiffure === CHAUVE); // chauve : la couleur ne sert qu'aux sourcils
    // gros plan sur la tête, sans le chapeau (il cacherait la coiffure qu'on est en train de choisir)
    const avecChapeau = profil.equipe.chapeau && profil.equipe.chapeau !== 'aucun';
    menus.montrerPerso('tete', avecChapeau ? { ...profil.equipe, chapeau: 'aucun' } : profil.equipe);
    $('#noteCheveux').classList.toggle('cache', !avecChapeau);
    if (fini) menus.surLook(); // dans un salon : les autres voient les nouveaux cheveux
  };
  COIFFURES.forEach((nom, i) => {
    const b = document.createElement('button');
    b.textContent = nom; b.dataset.coiffure = i; b.setAttribute('aria-label', 'Coiffure : ' + nom);
    b.onclick = () => { reglages.coiffure = i; majCheveux(); };
    cf.appendChild(b);
  });
  for (const c of TEINTES_CHEVEUX) {
    const b = document.createElement('button');
    b.style.background = c; b.title = 'Cheveux'; b.dataset.cheveux = c; b.setAttribute('aria-label', 'Couleur des cheveux ' + c);
    b.onclick = () => { reglages.cheveux = c; majCheveux(); };
    tc.appendChild(b);
  }
  const autreCheveux = document.createElement('label');
  autreCheveux.className = 'peau-perso'; autreCheveux.title = 'Choisir une autre couleur';
  autreCheveux.innerHTML = '<input type="color" aria-label="Autre couleur de cheveux">';
  const champCheveux = autreCheveux.querySelector('input');
  champCheveux.value = reglages.cheveux;
  champCheveux.addEventListener('input', () => { reglages.cheveux = champCheveux.value.toLowerCase(); majCheveux(false); });
  champCheveux.addEventListener('change', () => { reglages.cheveux = champCheveux.value.toLowerCase(); majCheveux(); });
  tc.appendChild(autreCheveux);
  for (const x of cf.children) x.classList.toggle('choisi', +x.dataset.coiffure === reglages.coiffure);
  for (const x of tc.children) x.classList.toggle('choisi', x.dataset.cheveux === reglages.cheveux || (x === autreCheveux && !TEINTES_CHEVEUX.includes(reglages.cheveux)));
  tc.classList.toggle('grise', reglages.coiffure === CHAUVE);
  $('#pseudo').addEventListener('input', () => { reglages.pseudo = $('#pseudo').value.trim().slice(0, 16); $('#nomPodium').textContent = reglages.pseudo || 'Toi'; sauverReglages(); });
  construireReglages($('#reglagesModal'));
  // Règles du jeu : OBLIGATOIRES avant de jouer (voir exigerRegles) ; bouton 📜 du menu, pause, lien du signalement
  $('#contenuRegles').innerHTML = htmlRegles();
  $('#reglesPause').innerHTML = htmlRegles();
  $('#btnRegles').onclick = () => ouvrirRegles();
  $('#signalRegles').onclick = e => { e.preventDefault(); ouvrirRegles(); };
  $('#contenuRegles').addEventListener('scroll', verifierBasRegles, { passive: true });
  addEventListener('resize', () => { if (!$('#fenetreRegles').classList.contains('cache')) verifierBasRegles(); });
  $('#accordRegles').addEventListener('change', majBoutonRegles);
  $('#ligneAccord').addEventListener('click', () => { if (!REGLES_ETAT.enBas) toast('📜 Lis d\'abord les règles jusqu\'en bas', 2500); });
  $('#accepterRegles').onclick = () => {
    const R = REGLES_ETAT;
    if (!R.obligatoire) { fermerRegles(); return; }
    majBoutonRegles();
    if ($('#accepterRegles').disabled) return;
    reglages.reglesAcceptees = VERSION_REGLES;
    sauverReglages();
    noterReglesServeur();
    const apres = R.apres;
    fermerRegles();
    if (apres) apres(); // dans le même clic : le plein écran et le verrouillage de la souris marchent encore
    else toast('📜 Merci ! Tu peux jouer', 2500);
  };
  $('#plusTardRegles').onclick = () => {
    fermerRegles();
    $('#erreurMenu').textContent = '📜 Pour jouer, il faut d\'abord lire et accepter les règles.';
  };
  noterReglesServeur();
  setTimeout(() => { if (!reglesAcceptees() && etat.ecran === 'menu' && $('#fenetreRegles').classList.contains('cache')) ouvrirRegles(true); }, 1500);
  initAvis({ son: n => { initSons(); son(n); }, plateforme: tactile ? 'tactile' : 'pc' });
  appliquerBoutons();
  for (const b of document.querySelectorAll('.onglets-param button')) b.onclick = () => montrerGroupeParam(b.dataset.p);
  montrerGroupeParam('image');
  for (const id of ['#btnParametres', '#btnParametresMenu', '#btnParametresPause']) $(id).onclick = () => { initSons(); ouvrirParametres(); };
  $('#fermerParametres').onclick = fermerParametres;
  $('#parametres').addEventListener('pointerdown', e => { if (e.target.id === 'parametres') fermerParametres(); });
  reglerVolume(reglages.volume); reglerMusique(reglages.musique);
  $('#fps').classList.toggle('cache', !reglages.fps);
  // le son démarre au premier clic (les navigateurs l'exigent)
  document.addEventListener('pointerdown', () => initSons(), { once: true });
  $('#btnPleinEcran').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); };

  const params = new URLSearchParams(location.search);
  if (params.get('code')) { $('#codeRejoindre').value = params.get('code').toUpperCase().slice(0, 4); }
  if (params.get('erreur') === 'hote') $('#erreurMenu').textContent = 'L\'hôte a quitté la partie.';
  // un vieux jeu refusé par un hôte à jour arrive ici avec « exclu » : si les règles ne sont pas acceptées, c'est pour ça
  if (params.get('erreur') === 'exclu') $('#erreurMenu').textContent = reglesAcceptees() ? 'L\'hôte t\'a exclu de la partie.' : '📜 Le jeu a été mis à jour : lis et accepte les règles, puis rejoins la partie.';
  if (params.get('erreur') === 'regles') $('#erreurMenu').textContent = '📜 Pour rejoindre une partie, il faut d\'abord lire et accepter les règles (la page s\'est mise à jour).';
  if (params.get('erreur') === 'version') $('#erreurMenu').textContent = '🔄 Le jeu a été mis à jour (nouvelle saison) : la page s\'est rechargée, tu peux rejoindre la partie.';
  if (params.get('erreur') === 'versionHote') $('#erreurMenu').textContent = '🔄 L\'hôte a une ancienne version du jeu (ancienne île) : demande-lui de recharger sa page, puis rejoins la partie.';
  if (params.get('erreur') === 'reglesHote') $('#erreurMenu').textContent = '📜 L\'hôte a une ancienne version du jeu : demande-lui de recharger sa page, puis rejoins la partie.';
  // Modes : partie refusée (mode ou carte réservés au staff, ou carte différente de celle de l'hôte)
  if (params.get('erreur') === 'modeReserve') $('#erreurMenu').textContent = '🛡️ Partie refusée : l\'hôte a lancé un mode ou une carte réservés au staff, mais le serveur dit qu\'il n\'est pas du staff.'; // Modes
  if (params.get('erreur') === 'modeReserveServeur') $('#erreurMenu').textContent = '🛡️ Partie refusée : impossible de vérifier auprès du serveur que l\'hôte est du staff (mode ou carte réservés). Réessaie dans un moment.'; // Modes
  if (params.get('erreur') === 'carteDifferente') $('#erreurMenu').textContent = '🔄 Ton jeu n\'a pas la même carte que l\'hôte : recharge la page (et demande à l\'hôte de recharger la sienne), puis rejoins la partie.';

  $('#btnSolo').onclick = () => exigerRegles(() => {
    initSons(); lirePseudo(); pleinEcranMobile();
    reseau.solo();
    demarrerHote();
  });
  const suspenduEnLigne = () => {
    if (!etatBoite().suspension) return false;
    $('#erreurMenu').textContent = '⛔ Compte suspendu : pas de partie en ligne avec d\'autres joueurs (tu peux jouer avec des bots).';
    return true;
  };
  $('#btnCreer').onclick = () => exigerRegles(async () => {
    if (suspenduEnLigne()) return;
    initSons(); lirePseudo(); pleinEcranMobile();
    chargement('Création de la partie…');
    for (let essai = 0; essai < 3; essai++) {
      try {
        await reseau.heberger(codeAleatoire(4));
        demarrerHote();
        return;
      } catch (err) {
        reseau.fermer();
        if (essai === 2 || (err.type && err.type !== 'unavailable-id')) {
          afficherEcran('menu');
          $('#erreurMenu').textContent = 'Impossible de créer la partie : ' + (err.message || err.type) + ' — tu peux jouer en solo.';
          return;
        }
      }
    }
  });
  const rejoindre = async () => {
    if (suspenduEnLigne()) return;
    if (!reglesAcceptees()) { exigerRegles(rejoindre); return; }
    initSons(); lirePseudo(); pleinEcranMobile();
    const code = $('#codeRejoindre').value.trim().toUpperCase();
    if (code.length !== 4) { $('#erreurMenu').textContent = 'Le code fait 4 lettres/chiffres.'; return; }
    chargement('Connexion à la partie ' + code + '…');
    reseau.surMessageClient = recevoir;
    reseau.surPerteHote = () => { if (!etat.exclu) location.href = location.pathname + '?erreur=hote'; };
    try {
      await reseau.rejoindre(code);
      reseau.versHote(messageBonjour());
    } catch (err) {
      reseau.fermer();
      afficherEcran('menu');
      $('#erreurMenu').textContent = err.message || ('Erreur : ' + err.type);
    }
  };
  $('#btnRejoindre').onclick = rejoindre;
  $('#codeRejoindre').addEventListener('keydown', e => { if (e.key === 'Enter') rejoindre(); });

  // Salon
  $('#nbBots').oninput = e => {
    $('#nbBotsTxt').textContent = e.target.value;
    if (hote) { lireOptionsSalon(); hote.diffuserSalon(); }
  };
  for (const id of ['#difficulte', '#vitesseZone', '#matsDepart', '#optFete']) $(id).onchange = () => { if (hote) { lireOptionsSalon(); hote.diffuserSalon(); } };
  // les modes viennent de la liste commune (partage.js) : cartes de l’accueil et liste du salon
  // Modes : construites par construireModes(), selon l'accès (refaites quand la réponse du serveur arrive)
  construireModes();
  $('#modeJeu').onchange = e => { appliquerMode(e.target.value); reglages.mode = modeValide(e.target.value); sauverReglages(); majChoixModes(); if (hote) { lireOptionsSalon(); hote.diffuserSalon(); } };
  // Modes : choix de la carte (accueil : bouton 🗺️ ; salon : liste « Carte »)
  $('#btnCarte').onclick = () => {
    const mode = modeChoisi(modeValide(reglages.mode), accesModes());
    if (!carteProposee(mode, accesModes())) return;
    reglages.cartes = { ...(reglages.cartes || {}), [mode]: carteVoulue(mode) === 'ile' ? 'nouvelle' : 'ile' };
    sauverReglages(); son('clic'); majBoutonCarte(mode);
  };
  $('#carteJeu').onchange = e => {
    const mode = $('#modeJeu').value;
    reglages.cartes = { ...(reglages.cartes || {}), [mode]: e.target.value === 'ile' ? 'ile' : 'nouvelle' };
    sauverReglages(); majBoutonCarte(modeChoisi(modeValide(reglages.mode), accesModes()));
    if (hote) { lireOptionsSalon(); hote.diffuserSalon(); }
  };
  // la réponse du serveur (staff, modes ouverts) arrive après le démarrage : la liste et le salon suivent
  surBoite(() => { majChoixModes(); if (hote && !hote.enCours && etat.ecran === 'salon') { construireModes(); majCarteSalon(); } });
  // « Personnaliser » : la colonne de droite montre les réglages du personnage à la place du profil
  const voirPerso = oui => {
    $('#vuePerso').classList.toggle('cache', !oui); $('#vueProfil').classList.toggle('cache', oui);
    $('#colProfil').classList.toggle('perso', oui); $('#colProfil').classList.toggle('ouvert', oui);
    $('#btnPerso').classList.toggle('actif', oui);
    if (!oui) menus.montrerPerso(); // retour au personnage en pied, avec son chapeau
  };
  setInterval(() => { if (etat.ecran === 'menu') majChoixModes(); }, 30000); // le « mode vedette » commence et finit tout seul
  $('#btnPerso').onclick = () => { son('clic'); voirPerso($('#vuePerso').classList.contains('cache')); };
  $('#btnPersoFini').onclick = () => { son('clic'); voirPerso(false); };
  // petit écran : le profil (niveau, défis, stats) s’ouvre par-dessus avec « ⭐ Profil »
  $('#btnProfil').onclick = () => { voirPerso(false); $('#colProfil').classList.add('ouvert'); };
  $('#btnFermerProfil').onclick = () => $('#colProfil').classList.remove('ouvert');
  // commandes et statistiques complètes : dans des fenêtres (l’accueil tient sur un écran)
  const fenetre = (id, bouton, fermer) => {
    const f = $(id);
    if (bouton) $(bouton).onclick = () => f.classList.remove('cache');
    $(fermer).onclick = () => f.classList.add('cache');
    f.addEventListener('pointerdown', e => { if (e.target === f) f.classList.add('cache'); });
    return f;
  };
  fenetre('#fenetreCommandes', '#btnCommandes', '#fermerCommandes');
  const fStats = fenetre('#fenetreStats', null, '#fermerStats');
  $('#statsProfil').addEventListener('click', e => { if (e.target.closest('#btnStats')) fStats.classList.remove('cache'); });
  majChoixModes();
  // discussion dans le salon
  $('#chatSalonSaisie').addEventListener('keydown', e => { if (e.key === 'Enter') { envoyerChat(e.target.value); e.target.value = ''; } });
  // discussion en jeu
  $('#chatSaisie').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { envoyerChat(e.target.value); fermerChat(); }
    else if (e.key === 'Escape') fermerChat();
  });
  $('#chatSaisie').addEventListener('blur', () => setTimeout(fermerChat, 0));
  // repère sur la grande carte
  const cvGrande = $('#grandeCarte canvas');
  cvGrande.addEventListener('pointerdown', e => {
    if (!enJeu()) return;
    if (e.button === 2) { etat.repere = null; son('clic', 0.5); return; }
    const rc = cvGrande.getBoundingClientRect();
    const D = demiCarte(); // Modes
    const x = (e.clientX - rc.left) / rc.width * D * 2 - D, z = (e.clientY - rc.top) / rc.height * D * 2 - D;
    // au doigt : toucher le repère l'enlève
    if (etat.repere && e.pointerType !== 'mouse' && Math.hypot(x - etat.repere.x, z - etat.repere.z) < D * 0.06) { etat.repere = null; son('clic', 0.5); return; }
    etat.repere = { x, z };
    son('clic');
  });
  $('#fermerCarte').onclick = () => { if (enJeu() && etat.grandeCarte) actionTouche('KeyM'); };
  // le texte « Ramasser / Ouvrir » se touche du doigt
  $('#invite').addEventListener('pointerdown', e => { e.stopPropagation(); if (enJeu()) interagir(); });
  $('[data-page="esprits"]')?.addEventListener('click', chargerSoldeEclats); // le solde d'éclats sur la page Esprits
  $('#btnEspritDepart')?.addEventListener('click', () => { // vers la page Esprits, sur l'esprit de départ
    const t = reglages.espritDepart && ESPRITS[reglages.espritDepart] ? reglages.espritDepart : Object.keys(meilleuresRaretes(profil.collectionEsprits))[0];
    if (t) menus.espritChoisi = t;
    menus.son('clic'); menus.montrerPage('esprits'); chargerSoldeEclats();
    // sur téléphone, la page est petite : on fait défiler jusqu'au bouton « Partir avec lui » / « Récupérer »
    setTimeout(() => $('#ficheEsprit .depart-esprit')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 120);
  });
  majBoutonDepart();
  chargerSoldeEclats();
  initTactile();
  cvGrande.addEventListener('contextmenu', e => e.preventDefault());
  $('#btnLancer').onclick = () => exigerRegles(() => {
    if (!hote) return;
    initSons();
    chargement('L\'île se prépare…');
    verrouiller();
    setTimeout(() => hote.demarrer(), 60);
  });
  $('#btnCopier').onclick = () => {
    const lien = `${location.origin}${location.pathname}?code=${reseau.code}`;
    navigator.clipboard?.writeText(lien).then(() => { $('#btnCopier').textContent = '✅ Lien copié ! Envoie-le à tes potes'; });
  };
  $('#btnQuitterSalon').onclick = quitter;
  $('#btnReprendre').onclick = () => { initSons(); verrouiller(); };
  $('#btnQuitter').onclick = quitter;
  $('#btnQuitterFin').onclick = quitter;
  $('#btnRejouer').onclick = () => exigerRegles(() => {
    if (!hote) return;
    hote.retourSalon();
    // en solo : on relance tout de suite une nouvelle partie
    if (!reseau.code) {
      verrouiller();
      setTimeout(() => { chargement('L\'île se prépare…'); setTimeout(() => hote.demarrer(), 60); }, 0);
    }
  });
  remplirAides();
}

// ---------- C'est parti ----------
// On attend les modèles faits dans Blender (5 s maximum, sinon le jeu garde les modèles en cubes)
await Promise.race([Promise.all([modelesPrets, corpsPret, modelesDecorPrets]), new Promise(r => setTimeout(r, 8000))]);
// Nouvelles armes validées dans modeles/integration.json : elles remplacent le modèle d'une arme existante
for (const a of INTEGRATION.armes) {
  const g = preparerArme(a);
  if (g) { remplacerModeleArme(a.remplace, g); if (g.userData.triangles > 20000) console.warn(`Arme ${a.id} : ${g.userData.triangles} triangles, c'est lourd pour un jeu web`); }
}
const apercu = new Apercu();
const menus = new Menus({
  apercu, profil, reglages, son: n => { initSons(); son(n); },
  esprits: { niveaux: () => etat.niveauxEsprits || {}, solde: () => (etat.eclatsSolde === undefined ? null : etat.eclatsSolde), ameliorer: t => ameliorerDepuisAccueil(t),
    depart: () => reglages.espritDepart || null, choisirDepart: t => choisirEspritDepart(t), perdus: () => etat.espritsPerdus || [],
    prixRecup: r => PRIX_RECUPERATION[r] || PRIX_RECUPERATION.commun, recuperer: t => recupererEspritPerdu(t) },
  surLook: () => { if (etat.ecran === 'salon') reseau.versHote({ t: 'look', look: monLook(), couleur: reglages.couleur, esp: meilleuresRaretes(profil.collectionEsprits), niv: etat.niveauxEsprits || {}, depart: espritDepartValide(), ref: etatBoite().ref, staff: etatBoite().staff?.badge || null }); },
});
initMenu();
initAccueil({ // Accueil A : le lobby (js/accueil.js) ; le choix du mode reste ici (choisirMode)
  menus, son: n => { initSons(); son(n); }, acces: accesModes, vedette: () => evenementEnCours('mode'), carteVoulue,
  modeActuel: () => modeChoisi(modeValide(reglages.mode), accesModes()), choisir: id => choisirMode(id),
});
majChoixModes(); // Accueil A : la carte du mode (avec le programme du jour) une fois l'accueil prêt
afficherEcran('menu');
// « Prévisualiser dans le jeu » depuis l'espace admin : ?essayer=chapeau:couronne ouvre l'objet dans la boutique
{
  const essai = new URLSearchParams(location.search).get('essayer');
  const [catE, idE] = String(essai || '').split(':');
  const oE = essai && objet(catE, idE);
  if (oE) { menus.montrerPage('boutique'); menus.choisirBoutique(oE); }
}
document.body.classList.remove('demarrage');
activerIcones(); // icônes livrées à la place des émojis des menus (si le fichier est là)
const bonus = bonusDuJour(profil);
if (bonus) setTimeout(() => { direBonusDuJour(bonus); menus.majPieces(true); }, 900); // Accueil A : après les règles obligatoires
initCadeaux({ profil, menus, son: n => { initSons(); son(n); }, toast, reglages, version: VERSION_JEU })
  .then(() => majChoixModes()).catch(() => {}); // le programme du jour est arrivé : la carte du « mode vedette » s'allume
// Nouvel An 2027 : carte de l'event (#placeEvent), compte à rebours, feu de minuit (calque du lobby à l'accueil), cadeaux,
// résolutions, décor (js/nouvel_an_accueil.js) ; pas de petits feux pendant un match de tournoi
initNouvelAn({ scene, camera, renderer, profil, menus, son: n => { initSons(); son(n); }, toast, reglages,
  surEclats: () => chargerSoldeEclats(), monde: () => etat.monde, enJeu: () => !!enJeu(), matchTournoi: () => !!etat.tournoi });
initPasse({ profil, menus, son: n => { initSons(); son(n); }, toast, surEclats: () => chargerSoldeEclats() }); // Passe : page, gemmes de l'en-tête, carte de l'accueil
initTournois({ profil, menus, son: n => { initSons(); son(n); }, toast, reglages, // Tournois : page, alertes, carte de l'accueil
  entrerDansMatch: m => entrerDansMatchTournoi(m),
  enPartie: () => $('#menu').classList.contains('cache'),
  quitterPartie: () => { try { reseau.fermer(); } catch (e) { /* rien */ } location.href = location.pathname + '?tournoi=suite'; },
  exigerRegles: f => exigerRegles(f), lirePseudo: () => lirePseudo() });
surMatch(m => majMatchTournoi(m)); // Tournois
initCompte({ profil, reglages, toast });
// Les cosmétiques livrés (les 250 nouveaux) se chargent après l'écran d'accueil, sans ralentir le démarrage
chargerCosmetiques(clesLook(profil.equipe), true).then(() => { if (etat.ecran === 'menu' && menus.page === 'jouer') { menus.montrerPerso(); menus.apercu.presenter(3); } }).catch(() => {});
// tous les autres en douce un peu plus tard (pas en qualité basse : les téléphones chargent seulement ce qui sert)
if (reglages.qualite !== 'basse') setTimeout(() => prechargerCosmetiques().catch(() => {}), 6000);
preparerMonde(GRAINE_ILE); // l'île de la saison (la même pour tous)
// Déco de la saison 2 arrivée après le démarrage (connexion lente) : l'île de l'accueil est refaite avec elle, dès qu'on
// est sur l'accueil (pas pendant la cinématique). En partie ou dans un salon, rien : la prochaine partie la refait (cleMonde).
decoS2Prete.then(() => {
  const faire = () => {
    if (!INTEGRATION.decoS2 || !etat.monde || !etat.mondeNeuf || etat.monde.cleConstr === cleMonde()) return true; // rien à refaire
    if (etat.ecran !== 'menu' || etat.histoire) return false; // plus tard
    preparerMonde(etat.monde.graine);
    return true;
  };
  if (!faire()) { const t = setInterval(() => { if (faire()) clearInterval(t); }, 2000); }
}).catch(() => {});
// Cinématique de la saison : une seule fois par joueur (puis à la saison suivante), jamais en arrivant par un lien de partie
requestAnimationFrame(boucle);
if (new URLSearchParams(location.search).get('tournoi') !== 'suite' && histoireAJouer({ profil, reglages, params: new URLSearchParams(location.search) })) lancerHistoire(); // Tournois : pas au retour d'un match

function lancerHistoire() {
  if (!etat.monde || etat.histoire || etat.ecran !== 'menu') return;
  afficherEcran('cinematique');
  document.body.classList.add('cinematique');
  arreterMusique();
  try {
  etat.histoire = new Histoire({
    scene, camera, monde: etat.monde, mer: etat.mer, dirigeable: etat.meshDirigeable,
    son: (n, v) => son(n, v), jouerMusique, reglerVent, majJourNuit,
    placerSoleil: (x, y, z) => placerSoleil(x, y, z), explosion: (x, y, z, r) => explosionVisuelle(x, y, z, r),
    angleMenu: () => etat.angleMenu, demarrerSon: () => { initSons(); pleinEcranMobile(); },
    fin: () => finHistoire(),
  });
  } catch (e) {
    console.warn('Cinématique impossible :', e);
    etat.histoire = null;
    if (etat.monde) etat.monde.groupe.position.y = 0;
    if (etat.mer) etat.mer.position.y = 0;
    $('#cinematique').classList.add('cache');
    document.body.classList.remove('cinematique');
    afficherEcran('menu');
  }
}
function finHistoire() {
  const h = etat.histoire;
  etat.histoire = null;
  if (h) h.detruire();
  // vue : plus jamais, sauf à la saison suivante (gardé dans le profil, copié sur le serveur, et dans les réglages)
  profil.histoireVue = SAISON; sauverProfil(profil);
  reglages.histoireVue = SAISON; sauverReglages();
  document.body.classList.remove('cinematique');
  afficherEcran('menu');
  if (bonus) setTimeout(() => direBonusDuJour(bonus), 400); // Accueil A : après les règles obligatoires
  if (!reglesAcceptees()) setTimeout(() => { if (etat.ecran === 'menu') ouvrirRegles(true); }, 600);
}

// Pour tester depuis la console
window.natx = {
  histoire: () => lancerHistoire(),
  etat, reseau, get hote() { return hote; }, touches, recevoir, preparerMonde, utiliserPouvoir, interagir, camera, scene, renderer, version: 1,
  // Avance le jeu de quelques secondes d'un coup (pour les tests)
  simuler(secondes, pas = 1 / 30) {
    const n = Math.round(secondes / pas);
    for (let i = 0; i < n; i++) miseAJour(pas);
    renderer.render(scene, camera);
  },
  tirer(actif) { tirAppuye = actif; }, viser(actif) { viseeAppuye = actif; },
  explosionVisuelle, lancerProjectile, envoyerChat, majJourNuit, profil, reglages, inspecterModele, INTEGRATION,
  composer, appliquerQualite, Q, // (pour mesurer le rendu dans les tests)
  // Modes : la carte de la partie, son empreinte (la même que celle de l'hôte), l'accès aux modes réservés
  carte: () => (etat.monde ? etat.monde.carte || 'ile' : null), signature: () => etat.signature || (etat.monde ? signatureCarte(etat.monde) : null), accesModes,
  menus, apercu, image: dt => uneImage(dt), surAccueil, // Accueil A : pour les tests (une image comme la boucle, page du menu)
};
