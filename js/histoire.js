// Cinématique de la saison : « Le Grand Réveil » (saison 2). Jouée UNE seule fois par joueur, à la 1re ouverture du jeu
// de la saison (puis plus jamais, sauf à la saison suivante). Elle filme la VRAIE île de la saison (graine fixe,
// js/saison.js) avec le moteur du jeu : rien à télécharger. Bouton « Passer » à tout moment.
import * as THREE from 'three';
import { SAISON, NOM_SAISON, TITRE_SAISON, COLLAB_ACTIVE } from './saison.js';
import { ESPRITS, creerEsprit, jouerEsprit, animerEsprit } from './esprits.js';
import { modeleGlb, clipAnimation } from './modeles.js';

const $ = s => document.querySelector(s);
const lisse = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const entre = (t, a, b) => lisse((t - a) / (b - a));
const DUREE = 60;

// À jouer ? (jamais quand on arrive par un lien de partie ou depuis l'espace admin ; ?histoire=1 / ?histoire=0 pour les tests)
export function histoireAJouer({ profil, reglages, params }) {
  if (params.get('histoire') === '0') return false;
  if (params.get('histoire') === '1') return true;
  if (params.get('code') || params.get('essayer')) return false;
  return Math.max(profil.histoireVue | 0, reglages.histoireVue | 0) < SAISON;
}

const nomEsprit = (type, defaut) => (ESPRITS[type] && ESPRITS[type].nom) || defaut;

export class Histoire {
  // c = { scene, camera, monde, mer, dirigeable, son, jouerMusique, reglerVent, majJourNuit, placerSoleil, explosion, angleMenu, demarrerSon, fin }
  constructor(c) {
    this.c = c; this.t = 0; this.joue = false; this.fini = false;
    const m = c.monde, D = m.DEMI;
    this.D = D;
    this.arene = m.lieux.find(l => l.type === 'arene') || { x: 0, z: 0, h: 5 };
    this.mont = m.montagne || { x: D * 0.4, z: 0 };
    this.ecran = (m.anim && m.anim.ecrans || []).find(e => e.type === 'geant') || null;
    this.sol = (x, z) => Math.max(0, m.hauteurTerrain(x, z));
    this.acteurs = new THREE.Group();
    c.scene.add(this.acteurs);
    this.cible = new THREE.Vector3();
    this.esprits = [];
    // sous-titres : [début (s), qui, texte, durée]
    const orage = nomEsprit('orage', 'Grondin'), soin = nomEsprit('soin', 'Pousse'), vision = nomEsprit('vision', 'Zyeuto');
    this.dialogues = [
      [0.8, '', 'Après la grande fête de la saison 1, l’île de Natx Royale s’est endormie… tout au fond de la mer.', 6],
      [7.4, orage, 'Vous sentez ça ? Ça gronde là-dessous !', 3.2],
      [10.8, soin, 'Les esprits se réveillent… et l’île se réveille avec nous !', 4.5],
      [17.4, '', 'Une île deux fois plus grande surgit des vagues : 17 lieux, des montagnes, des rivières, des lacs…', 4.8],
      [22.4, vision, 'J’en vois, des coins secrets… et des coffres partout !', 3.6],
      [27, '', 'Au milieu de l’île, un drôle de laboratoire est apparu.', 3.6],
      [31, soin, 'Mais… qui a construit ça ?', 3.5],
      [37, 'Bip', `Bip bip ! C’est moi, Bip le robot de ${COLLAB_ACTIVE.nom} ! J’ai apporté des objets exclusifs.`, 4.6],
      [42, 'Bip', 'Et après la partie… viens apprendre à coder avec moi !', 3.6],
      [47, '', `La ${NOM_SAISON} commence. Le dirigeable est prêt…`, 3.6],
      [51, '', 'Saute, explore la nouvelle île… et sois le dernier debout !', 3.2],
    ];
    this.prochainDialogue = 0;
    this.sons = [[7.6, 'explosion', 0.9], [9.4, 'zone', 0.8], [12, 'esprit_foudre', 0.7], [27.4, 'esprit_rare', 0.8], [29.6, 'esprit_soin', 0.7],
      [36.4, 'ravito', 0.7], [42.6, 'cadeau', 0.9], [46.6, 'arrivee', 0.8], [54.2, 'victoire', 0.8]];
    this.prochainSon = 0;
    this.preparerCargo();
    this.preparerEsprits();
    this.afficherTitre();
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
  lancer() {
    if (this.joue) return;
    this.joue = true;
    try { this.c.demarrerSon(); } catch (e) { /* rien */ }
    $('#cineTitre').classList.add('cache');
    $('#cineSousTitre').classList.remove('cache');
    this.c.jouerMusique('dirigeable');
  }
  passer() {
    if (this.fini) return;
    this.terminer();
  }

  // ---------- acteurs ----------
  preparerEsprits() {
    const types = ['orage', 'soin', 'vision', 'dragon', 'ombre', 'protection'].filter(t => ESPRITS[t]);
    const a = this.arene;
    types.forEach((type, i) => {
      const g = creerEsprit(type, 1.6, i % 3 === 0 ? 'legendaire' : i % 2 ? 'epique' : 'rare');
      const ang = i / types.length * Math.PI * 2;
      const x = a.x + Math.cos(ang) * (a.rayon || 30) * 1.2, z = a.z + Math.sin(ang) * (a.rayon || 30) * 1.2; // autour du Labo, dehors
      g.position.set(x, this.sol(x, z) + 2.2, z);
      g.visible = false;
      this.acteurs.add(g);
      this.esprits.push({ g, ang, apparu: false, joie: false });
    });
  }
  preparerCargo() {
    const avion = modeleGlb('transporteur'), caisse = modeleGlb('cargaison');
    this.avion = avion; this.caisse = caisse;
    if (avion) { avion.visible = false; this.acteurs.add(avion); }
    if (caisse) { caisse.visible = false; this.acteurs.add(caisse); }
    this.mixAvion = avion ? new THREE.AnimationMixer(avion) : null;
    this.mixCaisse = caisse ? new THREE.AnimationMixer(caisse) : null;
    const jouer = (mix, nom, boucle) => {
      const clip = clipAnimation(nom);
      if (!mix || !clip) return null;
      const act = mix.clipAction(clip);
      act.setLoop(boucle ? THREE.LoopRepeat : THREE.LoopOnce, boucle ? Infinity : 1);
      act.clampWhenFinished = !boucle;
      return act;
    };
    this.A = { voler: jouer(this.mixAvion, 'transporteur_voler', true), descendre: jouer(this.mixCaisse, 'cargaison_descendre', true), ouvrir: jouer(this.mixCaisse, 'cargaison_ouvrir', false) };
    this.A.voler?.play();
    if (caisse) caisse.traverse(o => { if (/^COL_/i.test(o.userData.name || o.name)) o.visible = false; });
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

  // ---------- chaque image ----------
  maj(dt) {
    const c = this.c, cam = c.camera, D = this.D, a = this.arene;
    for (const e of this.esprits) if (e.g.visible) animerEsprit(e.g, dt);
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
    if (this.dialogueFin && t > this.dialogueFin) { $('#cineSousTitre').classList.remove('visible'); this.dialogueFin = 0; }
    while (this.prochainSon < this.sons.length && t >= this.sons[this.prochainSon][0]) { const [, n, v] = this.sons[this.prochainSon++]; try { c.son(n, v); } catch (e) { /* rien */ } }

    let p, regard, fov = 60, secousse = 0;
    if (t < 7) {
      // 1. la mer, le soir : l'île dort tout au fond
      const u = t / 7;
      p = new THREE.Vector3(D * 1.55 - u * 60, 16 + u * 6, D * 0.5);
      regard = new THREE.Vector3(0, 4, 0);
      this.poserIle(-85); c.majJourNuit(0.85);
    } else if (t < 17) {
      // 2. le réveil : ça gronde, puis l'île surgit des vagues ; le jour se lève
      const u = (t - 7) / 10, k = entre(t, 8, 15.5);
      this.poserIle(-85 + 85 * k);
      p = new THREE.Vector3(D * 1.45 + u * D * 0.5, 18 + u * 95, D * 0.45 + u * D * 0.25);
      regard = new THREE.Vector3(0, -10 + 12 * k, 0);
      secousse = t < 16 ? 0.9 * (1 - k * 0.7) : 0;
      c.majJourNuit(0.85 - 0.6 * entre(t, 8, 17));
      if (t > 8 && t < 15 && Math.random() < dt * 3) c.explosion((Math.random() - 0.5) * D * 1.4, 0.5, (Math.random() - 0.5) * D * 1.4, 6 + Math.random() * 8);
    } else if (t < 26) {
      // 3. survol : de la côte vers la grande montagne, puis vers le centre
      this.poserIle(0);
      const u = (t - 17) / 9;
      if (!this.vol) {
        const m = this.mont;
        this.vol = new THREE.CatmullRomCurve3([
          new THREE.Vector3(D * 0.95, 70, -D * 0.15), new THREE.Vector3(m.x * 1.25, 95, m.z * 1.25 + 40),
          new THREE.Vector3(m.x * 0.7, 120, m.z * 0.7), new THREE.Vector3(a.x + 120, 80, a.z + 90),
        ]);
      }
      p = this.vol.getPoint(lisse(u) * 0.98);
      regard = this.vol.getPoint(Math.min(1, lisse(u) * 0.98 + 0.08)).clone(); regard.y -= 45;
      fov = 62;
      c.majJourNuit(0.25 * (1 - u));
    } else if (t < 36) {
      // 4. les esprits apparaissent autour du Labo de Bip
      c.majJourNuit(0);
      const u = (t - 26) / 10, ang = 0.6 + u * 1.4;
      const R = (a.rayon || 30) * 2.1;
      p = new THREE.Vector3(a.x + Math.cos(ang) * R, this.sol(a.x, a.z) + 11 - u * 4, a.z + Math.sin(ang) * R);
      regard = new THREE.Vector3(a.x + Math.cos(ang) * (a.rayon || 30) * 0.9, this.sol(a.x, a.z) + 4, a.z + Math.sin(ang) * (a.rayon || 30) * 0.9);
      for (const [i, e] of this.esprits.entries()) {
        if (!e.apparu && t > 27.2 + i * 0.35) { e.apparu = true; e.g.visible = true; jouerEsprit(e.g, 'apparaitre'); c.explosion(e.g.position.x, e.g.position.y, e.g.position.z, 2); }
        if (!e.joie && t > 30 + i * 0.25) { e.joie = true; jouerEsprit(e.g, 'obtention'); }
      }
    } else if (t < 46) {
      // 5. Bip arrive : le cargo passe au-dessus du Labo et largue une caisse
      const sol = this.sol(a.x, a.z + (a.rayon || 30) + 10), u = (t - 36) / 10;
      if (this.avion) {
        // le cargo passe au-dessus du Labo à t = 39 s et largue la caisse, qui descend en parachute jusqu'au sol
        this.avion.visible = t < 44;
        this.avion.position.set(a.x + (t - 39) * 27, 62, a.z + (a.rayon || 30) + 10); this.avion.rotation.y = Math.PI / 2;
        if (this.caisse) {
          const yc = t < 39 ? 60 : Math.max(sol + 0.1, 60 - (t - 39) * 13);
          this.caisse.visible = t > 38.6;
          this.caisse.position.set(t < 39 ? this.avion.position.x : a.x, yc, a.z + (a.rayon || 30) + 10);
          if (t > 39 && !this.descend) { this.descend = true; this.A.descendre?.play(); }
          if (yc <= sol + 0.11 && !this.posee) { this.posee = true; this.A.descendre?.stop(); this.A.ouvrir?.play(); c.explosion(this.caisse.position.x, sol + 1, this.caisse.position.z, 5); }
        }
      }
      const cx = this.caisse ? this.caisse.position.x : a.x, cz = a.z + (a.rayon || 30) + 10;
      if (t < 43.5 || !this.ecran) {
        p = new THREE.Vector3(a.x - 40 + u * 20, sol + 10 + u * 6, cz + 44);
        regard = new THREE.Vector3(cx, Math.max(sol + 2, (this.caisse ? this.caisse.position.y : sol + 10) * 0.8), cz);
      } else {
        // on finit sur le grand écran du Labo, qui montre Bip
        const e = this.ecran, ux = Math.sin(e.ry || 0), uz = Math.cos(e.ry || 0);
        p = new THREE.Vector3(e.x + ux * 24, e.y + 1, e.z + uz * 24);
        regard = new THREE.Vector3(e.x, e.y, e.z);
        fov = 50;
      }
    } else if (t < 54) {
      // 6. le dirigeable de la saison traverse l'île (banderole de la collab)
      const u = (t - 46) / 8, d = c.dirigeable;
      const x = -D * 0.9 + u * D * 1.5, z = -D * 0.15;
      if (d) { d.visible = true; d.position.set(x, 160, z); d.rotation.y = -Math.PI / 2; if (d.userData.helice) { d.userData.helice.rotation.z += dt * 20; d.userData.helice2.rotation.z += dt * 20; } }
      p = new THREE.Vector3(x - 70 + u * 30, 150 + u * 6, z + 85);
      regard = new THREE.Vector3(x + 10, 154, z);
      fov = 58;
    } else {
      // 7. carton final, puis la caméra rejoint celle de l'accueil (sans coupure)
      if (c.dirigeable) c.dirigeable.visible = false;
      const u = entre(t, 54, 59), ang = c.angleMenu();
      const fin = new THREE.Vector3(Math.cos(ang) * 330, 120, Math.sin(ang) * 330);
      p = new THREE.Vector3(-D * 0.4, 200, D * 0.3).lerp(fin, u);
      regard = new THREE.Vector3(0, 30, 0).lerp(new THREE.Vector3(0, 5, 0), u);
      if (t > 54.2 && !this.carton) {
        this.carton = true;
        const k = $('#cineCarton');
        k.innerHTML = `<small>NATX ROYALE</small><b>${NOM_SAISON.toUpperCase()}</b><span>${TITRE_SAISON}</span><i>NATX × ${COLLAB_ACTIVE.nom.toUpperCase()}</i>`;
        k.classList.remove('cache');
      }
      if (t > 58.4) $('#cineFondu').classList.add('noir');
      if (t >= DUREE) { this.terminer(); return; }
    }
    // tremblement de la caméra
    if (secousse > 0) p.add(new THREE.Vector3((Math.random() - 0.5) * secousse, (Math.random() - 0.5) * secousse, (Math.random() - 0.5) * secousse));
    cam.position.copy(p);
    this.cible.lerp(regard, t < 0.05 ? 1 : Math.min(1, dt * 3));
    cam.lookAt(this.cible);
    // téléphone en portrait : un peu plus large (sans déformer)
    const portrait = innerWidth < innerHeight;
    this.regler(portrait ? Math.min(85, fov * 1.35) : fov, 300, 1500);
    c.placerSoleil(this.cible.x, this.sol(this.cible.x, this.cible.z), this.cible.z);
  }
  regler(fov, brumePres, brumeLoin) {
    const { camera, scene } = this.c;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (scene.fog) { scene.fog.near = brumePres; scene.fog.far = brumeLoin; }
  }
  dire([, qui, texte, duree]) {
    const s = $('#cineSousTitre');
    s.innerHTML = '';
    if (qui) { const b = document.createElement('b'); b.textContent = qui + ' : '; s.appendChild(b); } else s.classList.add('narrateur');
    if (qui) s.classList.remove('narrateur');
    s.appendChild(document.createTextNode(texte));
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
    this.poserIle(0);
    if (c.dirigeable) c.dirigeable.visible = false;
    c.scene.remove(this.acteurs);
    this.mixAvion?.stopAllAction(); this.mixCaisse?.stopAllAction();
    c.majJourNuit(0);
    const o = $('#cinematique');
    o.classList.add('cache');
    $('#cineCarton').classList.add('cache');
    $('#cineFondu').classList.remove('noir');
    $('#cineSousTitre').classList.remove('visible');
  }
}
