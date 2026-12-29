// Sons du jeu. Bruitages : de vrais sons (dossier sons/) ; tant qu'un fichier n'est pas chargé, ou s'il manque, le même
// bruitage fabriqué avec Web Audio sert de secours. Musiques : de vraies musiques (dossier sons/musique/), avec une petite
// musique fabriquée de secours si le fichier ne vient pas. Le vent de la chute reste fabriqué.
// Tous les sons passent par un « limiteur » à la fin : même quand beaucoup de sons se superposent, ça ne sature jamais.
let ctx = null, bruit = null, maitre = null, busMusique = null, limiteur = null;
export let volumeGeneral = 0.6;
let volumeMusique = 0.5;

// Courbe de l'écrêteur doux : ne touche à rien sous 0,7 ; au-dessus, arrondit la pointe ; ne dépasse jamais 0,93 (-0,6 dB).
// La courbe couvre de -4 à +4 (le son y entre divisé par 4) : même une pointe 4 fois trop forte reste propre.
const ECRETEUR_LARGEUR = 4, ECRETEUR_COUDE = 0.7, ECRETEUR_PLAFOND = 0.93;
function courbeEcreteur() {
  const n = 16385, c = new Float32Array(n), haut = ECRETEUR_PLAFOND - ECRETEUR_COUDE;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1) * 2 - 1) * ECRETEUR_LARGEUR, a = Math.abs(x);
    c[i] = a <= ECRETEUR_COUDE ? x : Math.sign(x) * (ECRETEUR_COUDE + haut * Math.tanh((a - ECRETEUR_COUDE) / haut));
  }
  return c;
}

export function initSons() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  // Sortie en 3 étages, pour que ça ne sature jamais (même 4 explosions + une mitraillette + la musique à fond) :
  // 1) le compresseur baisse le son quand trop de bruitages se superposent ;
  // 2) le navigateur remonte tout seul le son après le compresseur (environ +3 dB) : « marge » en redescend une partie ;
  // 3) l'écrêteur doux arrondit les petites pointes que le compresseur laisse passer (il met 1 ms à réagir).
  limiteur = ctx.createDynamicsCompressor();
  limiteur.threshold.value = -6; limiteur.knee.value = 3; limiteur.ratio.value = 20;
  limiteur.attack.value = 0.001; limiteur.release.value = 0.15;
  const marge = ctx.createGain(); marge.gain.value = 0.85 / ECRETEUR_LARGEUR;
  const ecreteur = ctx.createWaveShaper(); ecreteur.curve = courbeEcreteur(); ecreteur.oversample = 'none';
  limiteur.connect(marge); marge.connect(ecreteur); ecreteur.connect(ctx.destination);
  maitre = ctx.createGain(); maitre.gain.value = volumeGeneral; maitre.connect(limiteur);
  busMusique = ctx.createGain(); busMusique.gain.value = volumeMusique * 0.7; busMusique.connect(maitre);
  bruit = ctx.createBuffer(1, ctx.sampleRate * 1.2, ctx.sampleRate);
  const d = bruit.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  if (musiqueVoulue) jouerMusique(musiqueVoulue);
  chargerBruitages();
  if (noelVoulu) chargerSonsNoel(); // demandés avant le premier clic (event de Noël allumé) : chargés après les autres
  if (nouvelAnVoulu) chargerSonsNouvelAn(); // Nouvel An 2027
}

export function reglerVolume(v) { volumeGeneral = v; if (maitre) maitre.gain.value = v; }
export function reglerMusique(v) {
  volumeMusique = v;
  if (busMusique) busMusique.gain.value = v * 0.7;
  if (!ctx) return;
  // musique coupée : on l'arrête et on libère la mémoire ; remise : elle repart (la cinématique, au bon endroit)
  if (v <= 0) { if (musique) arreterMusique(false); oublierPistes(); }
  else if (musiqueVoulue && !musique) jouerMusique(musiqueVoulue, demandeVoulue);
}

function rafale(duree, freq, q, vol, type = 'lowpass', sortie = maitre, t = ctx.currentTime) {
  if (!ctx) return;
  const s = ctx.createBufferSource(); s.buffer = bruit;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + duree);
  s.connect(f); f.connect(g); g.connect(sortie);
  s.start(t, Math.random() * 0.5); s.stop(t + duree + 0.05);
}
function bip(freq, duree, vol, type = 'square', freqFin, sortie = maitre, t = ctx.currentTime, attaque = 0) {
  if (!ctx) return;
  const o = ctx.createOscillator(); o.type = type;
  const g = ctx.createGain();
  o.frequency.setValueAtTime(freq, t);
  if (freqFin) o.frequency.exponentialRampToValueAtTime(freqFin, t + duree);
  if (attaque) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attaque); }
  else g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + duree);
  o.connect(g); g.connect(sortie); o.start(t); o.stop(t + duree + 0.02);
}
const plus = (ms, f) => setTimeout(f, ms);
// décode un fichier son (marche aussi avec les vieux Safari, qui veulent des fonctions de rappel)
const decoder = donnees => new Promise((ok, rate) => { const p = ctx.decodeAudioData(donnees, ok, rate); if (p && p.catch) p.catch(rate); });

// ---------- Vrais bruitages (dossier sons/) ----------
// Les fichiers viennent de pixabay.com (licence Pixabay ; la liste, les auteurs et les numéros sont dans sons/CREDITS.md).
// Chaque nom de son du jeu → un fichier de sons/ et ses réglages :
//   f = fichier (ou plusieurs : un au hasard à chaque fois), v = volume, var = toute petite variation du ton au hasard
//   (pour que ça ne sonne jamais deux fois exactement pareil, sans déformer le son), duree = on coupe en douceur après tant de
//   secondes, tranches = morceaux [début, durée] d'un fichier qui contient plusieurs sons, avec = un autre son joué en même temps,
//   max = combien de fois ce son peut se superposer à lui-même (au-delà, le plus ancien s'éteint vite : sinon, une arme qui
//   tire vite devient de la bouillie).
// Plus de « ton » qui accélère ou ralentit les fichiers : c'est ce qui donnait des voix de canard et des sons déformés.
const VERSION_SONS = 6; // à augmenter quand un fichier de sons/ change (évite le vieux cache du navigateur)
const FICHIERS = {
  // armes : coups secs, sans longue queue
  pistolet: { f: 'pistolet', v: 0.8, var: 0.03, duree: 0.7, max: 3 },
  smg: { f: 'smg', v: 0.6, var: 0.04, duree: 0.32, max: 4 },
  fusil: { f: 'fusil', v: 0.7, var: 0.03, duree: 0.45, max: 4 },
  pompe: { f: 'pompe', v: 0.9, var: 0.02, duree: 1.2, max: 2 },
  sniper: { f: 'sniper', v: 0.9, var: 0.02, duree: 1.6, max: 2 },
  roquette: { f: 'roquette', v: 0.8, duree: 1.4, max: 2 },
  lancer: { f: 'lancer', v: 0.55, var: 0.04, duree: 0.4 },
  explosion: { f: 'explosion', v: 1, var: 0.03, max: 3 },
  recharge: { f: 'recharge', v: 0.6, max: 1 },
  vide: { f: 'vide', v: 0.55, max: 2 },
  // pioche, récolte, constructions
  pioche: { f: 'pioche', v: 0.4, var: 0.05, max: 2 },
  bois: { f: 'bois', v: 0.65, var: 0.04, duree: 0.5, max: 3 },
  pierre: { f: 'pierre', v: 0.7, var: 0.04, max: 3 },
  arbreTombe: { f: 'arbre', v: 0.85, max: 2 },
  construire: { f: 'construire', v: 0.6, var: 0.04, max: 3 },
  casse: { f: 'casse', v: 0.7, var: 0.04, max: 3 },
  // coups reçus et donnés
  touche: { f: 'touche', v: 0.45, var: 0.03, duree: 0.35, max: 3 },
  tete: { f: 'tete', v: 0.6, duree: 0.7, max: 2 },
  aie: { f: 'aie', v: 0.7, var: 0.04, max: 2 },
  bouclierCasse: { f: 'verre', v: 0.6, duree: 1.2, max: 2 },
  mort: { f: 'mort', v: 0.7, max: 1 },
  elimination: { f: 'elimination', v: 0.7, max: 2 }, // choisi par le propriétaire du jeu le 22 nov. : on le garde
  serie: { f: 'serie', v: 0.7, max: 1 },
  coeur: { f: 'coeur', v: 0.45, duree: 0.8, max: 1 }, // rejoué toutes les 0,95 s quand il reste peu de vie
  // objets, coffres, déplacements
  ramasser: { f: 'ramasser', v: 0.55, var: 0.03, max: 2 },
  scintille_eclat: { f: 'eclat', v: 0.55, var: 0.03, duree: 1, max: 2 }, // ramasser un éclat d'esprit
  coffre: { f: 'coffre', v: 0.75, duree: 1.5, max: 2 },
  coffreDore: { f: 'scintille', v: 0.6, avec: 'coffre', max: 2 },
  ravito: { f: 'ravito', v: 0.65, duree: 1.2, max: 1 },
  soin: { f: 'soin', v: 0.6, max: 2 },
  rebond: { f: 'rebond', v: 0.65, var: 0.03, duree: 0.6, max: 2 },
  passage: { f: 'teleport', v: 0.6, max: 2 },
  chute: { f: 'chute', v: 0.7, max: 1 },
  saut: { f: 'saut', v: 0.5, max: 2 },
  // menus et annonces : doux
  clic: { f: 'clic', v: 0.5, max: 2 },
  niveau: { f: 'niveau', v: 0.65, max: 1 },
  ameliorer: { f: 'ameliorer', v: 0.65, max: 2 }, // un esprit monte de niveau
  victoire: { f: 'victoire', v: 0.75, max: 1 },
  zone: { f: 'zone', v: 0.55, max: 1 },
  cadeau: { f: 'cadeau', v: 0.55, max: 1 },
  message: { f: 'message', v: 0.45, max: 2 },
  arrivee: { f: 'arrivee', v: 0.45, max: 2 },
  // bruits de pas selon le sol (on les entend sans arrêt : plus doux que le reste)
  pasHerbe: { f: ['pasHerbe1', 'pasHerbe2', 'pasHerbe3'], v: 0.55, var: 0.04, max: 2 },
  pasSable: { f: ['pasSable1', 'pasSable2', 'pasSable3'], v: 0.32, var: 0.04, max: 2 },
  pasNeige: { f: ['pasNeige1', 'pasNeige2'], v: 0.55, var: 0.04, duree: 0.45, max: 2 },
  pasBois: { f: 'pasBois', v: 0.32, var: 0.04, tranches: [[0.585, 0.24], [1.12, 0.24], [2.235, 0.24], [2.735, 0.24]], max: 2 },
  pasEau: { f: 'pasEau', v: 0.7, var: 0.05, max: 2 },
  // esprits (capture et pouvoir) : les 50 esprits du 22 nov. prennent le son de leur sorte de pouvoir (esprits.js, sonEsprit)
  esprit_soin: { f: 'magie', v: 0.6, max: 2 },
  esprit_mobilite: { f: 'elan', v: 0.55, duree: 1.3, max: 2 },
  esprit_protection: { f: 'bouclier', v: 0.75, max: 2 },
  esprit_vision: { f: 'vision', v: 0.55, max: 2 },
  esprit_batisseur: { f: 'batisseur', v: 0.55, avec: 'construire', max: 2 },
  esprit_feu: { f: 'feu', v: 0.7, max: 2 },
  esprit_glace: { f: 'glace', v: 0.85, max: 2 },
  esprit_foudre: { f: 'foudre', v: 0.65, max: 2 },
  esprit_vent: { f: 'vent', v: 0.55, max: 2 },
  esprit_nature: { f: 'nature', v: 0.75, max: 2 },
  esprit_ombre: { f: 'ombre', v: 0.6, max: 2 },
  esprit_temps: { f: 'temps', v: 0.6, max: 2 },
  esprit_eau: { f: 'eau', v: 0.8, max: 2 },
  esprit_chance: { f: 'chance', v: 0.6, max: 2 },
  esprit_etoile: { f: 'etoile', v: 0.6, max: 2 },
  esprit_rare: { f: 'scintille', v: 0.5, max: 2 },
  // event « Noël Givré » (20 déc. → 3 janv.) : traîneau, boules de neige, calendrier de l'Avent, coffres-cadeaux, guirlandes.
  // Ils ne sont PAS téléchargés avec les autres (environ 600 Ko de moins le reste de l'année) : seulement quand le jeu appelle
  // chargerSonsNoel() (ou reglerMusiqueAccueil('noel')), voir SONS_NOEL plus bas. Avant ça, leur secours fabriqué joue.
  // grelots = un enregistrement de grelots secoués en rythme (un coup toutes les 0,5 s) : on en joue un morceau de 1,62 s qui
  // commence sur un coup ; à rejouer toutes les 1,5 à 1,6 s pendant que le traîneau vole (avec sonLoin), ça fait un son continu
  grelots: { f: 'grelots', v: 0.55, tranches: [[0.023, 1.62], [1.023, 1.62], [2.023, 1.62], [3.023, 1.62], [4.023, 1.62]], max: 2 },
  neige_lancer: { f: 'neige_lancer', v: 0.5, var: 0.05, max: 3 },                       // lancer une boule de neige
  neige_impact: { f: ['neige_impact', 'neige_impact2'], v: 0.7, var: 0.05, max: 3 },     // boule qui s'écrase (« pof »)
  neige_touche: { f: 'neige_touche', v: 0.75, var: 0.04, avec: 'neige_frisson', max: 2 }, // je suis touché par une boule
  neige_frisson: { f: 'glace', v: 0.22, duree: 0.6, max: 1 },  // petit frisson glacé (le son de l'esprit de glace, tout bas)
  calendrier: { f: 'calendrier', v: 0.6, duree: 1.4, avec: 'papier_dechire', max: 1 }, // case du calendrier : papier + scintillement
  gros_lot: { f: 'gros_lot', v: 0.7, duree: 2.8, avec: 'papier_dechire', max: 1 },     // case du 25 décembre : petite fanfare
  papier_dechire: { f: 'papier_dechire', v: 0.45, max: 2 },
  papier_cadeau: { f: 'papier_cadeau', v: 0.5, duree: 1.2, max: 2 },  // coffre-cadeau qui s'ouvre (à jouer avec « coffre »)
  guirlande: { f: 'guirlande', v: 0.4, max: 1 },                       // guirlandes qui s'allument, petit scintillement
  // event « Nouvel An 2027 » (30 déc. → 3 janv.) : chargés seulement par chargerSonsNouvelAn() (voir SONS_NOUVEL_AN).
  // Sons de Pixabay (sons/CREDITS.md). Sans fichier, le secours fabriqué (sonFabrique) joue.
  feu_depart: { f: 'feu_depart', v: 0.3, var: 0.12, max: 3 },
  feu_boum: { f: 'feu_boum', v: 0.45, var: 0.1, tranches: [[3.438, 2.55]], max: 6 },
  feu_boum_loin: { f: 'feu_boum_loin', v: 0.3, var: 0.15, max: 6 },
  feu_crepitement: { f: 'feu_crepitement', v: 0.45, var: 0.1, duree: 2, max: 2 },
  compte_tic: { f: 'compte_tic', v: 0.65, tranches: [[0.02, 0.2]], max: 2 },
  bonne_annee: { f: 'bonne_annee', v: 0.7, max: 1 },
  cotillon: { f: 'cotillon', v: 0.38, max: 2 },
  confettis: { f: 'confettis', v: 0.38, max: 2 },
  resolution: { f: 'resolution', v: 0.63, max: 1 },
};
export const NOMS_SONS = Object.keys(FICHIERS);
// Les bruitages de l'event « Noël Givré » : chargés seulement par chargerSonsNoel() (pas toute l'année)
export const SONS_NOEL = ['grelots', 'neige_lancer', 'neige_impact', 'neige_touche', 'neige_frisson', 'calendrier', 'gros_lot', 'papier_dechire', 'papier_cadeau', 'guirlande'];
// Les bruitages de l'event « Nouvel An 2027 » : chargés seulement par chargerSonsNouvelAn()
export const SONS_NOUVEL_AN = ['feu_depart', 'feu_boum', 'feu_boum_loin', 'feu_crepitement', 'compte_tic', 'bonne_annee', 'cotillon', 'confettis', 'resolution'];
// fichiers (sans « .mp3 ») utilisés par une liste de sons
const fichiersDe = noms => [...new Set(noms.flatMap(n => [].concat(FICHIERS[n].f)))];
const FICHIERS_COURANTS = fichiersDe(NOMS_SONS.filter(n => !SONS_NOEL.includes(n) && !SONS_NOUVEL_AN.includes(n)));
const FICHIERS_NOEL = fichiersDe(SONS_NOEL).filter(f => !FICHIERS_COURANTS.includes(f)); // (« glace » est déjà chargé : esprit de glace)
const tampons = new Map(); // fichier → { b, debut, gain } une fois chargé ; false s'il manque
let chargementSons = null, vraisSons = true, finBruitages = null;
let chargementNoel = null, noelVoulu = false, noelFini = false;
const FICHIERS_NOUVEL_AN = fichiersDe(SONS_NOUVEL_AN).filter(f => !FICHIERS_COURANTS.includes(f)); // Nouvel An 2027
let chargementNouvelAn = null, nouvelAnVoulu = false;
const bruitagesFinis = new Promise(ok => { finBruitages = ok; });
// Pour comparer (page d'écoute) : false = seulement les anciens bruitages fabriqués
export function reglerVraisSons(oui) { vraisSons = !!oui; }
// total = les fichiers à charger : ceux de toute l'année, plus ceux de Noël s'ils ont été demandés
export function etatSons() {
  const v = [...tampons.values()];
  return { prets: v.filter(Boolean).length, manquants: v.filter(x => x === false).length,
    total: FICHIERS_COURANTS.length + (noelVoulu ? FICHIERS_NOEL.length : 0),
    noel: !noelVoulu ? 'pas demandés' : !chargementNoel ? 'demandés (chargés après le premier clic)' : noelFini ? 'prêts' : 'chargement' };
}
// Mesure un son chargé : où il commence vraiment (les fichiers ont un petit silence au début) et de combien le monter ou le baisser
// pour que tous les sons aient à peu près la même force avant leur réglage « v » (sans jamais monter plus de 4 fois : sinon on
// entend le souffle de l'enregistrement).
function mesurer(b) {
  const n = b.length, sr = b.sampleRate;
  let pic = 0;
  const voies = [];
  for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); voies.push(d); for (let i = 0; i < n; i++) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > pic) pic = a; } }
  if (!(pic > 0)) return { b, debut: 0, gain: 1 };
  const seuil = pic * 0.04;
  let debut = 0;
  while (debut < n && voies.every(d => d[debut] < seuil && d[debut] > -seuil)) debut++;
  // force du passage le plus fort (fenêtre d'un dixième de seconde)
  const d0 = voies[0], w = Math.max(1, Math.round(sr * 0.1));
  let som = 0, fort = 0;
  for (let i = 0; i < n; i++) { som += d0[i] * d0[i]; if (i >= w) som -= d0[i - w] * d0[i - w]; if (i >= w - 1 && som > fort) fort = som; }
  const rms = Math.sqrt(fort / w) || pic;
  return { b, debut: Math.max(0, debut / sr - 0.004), gain: Math.min(4, 0.95 / pic, 0.25 / rms) };
}
// Charge tous les fichiers en douce (4 à la fois), après le premier clic du joueur : d'abord les petits sons des menus, puis
// la musique demandée passe devant (au plus 2,5 s d'attente), puis tout le reste
const D_ABORD = ['clic', 'message', 'arrivee', 'cadeau', 'niveau', 'ramasser', 'saut', 'pioche'];
const charger = async nom => {
  if (tampons.has(nom)) return;
  try {
    const r = await fetch(new URL(`../sons/${nom}.mp3?v=${VERSION_SONS}`, import.meta.url)); // à côté du dossier js/, quelle que soit la page
    if (!r.ok) throw new Error('absent');
    tampons.set(nom, mesurer(await decoder(await r.arrayBuffer())));
  } catch (e) { tampons.set(nom, false); } // fichier absent ou illisible : le bruitage fabriqué reste
};
// 4 téléchargements à la fois
const groupe = noms => { let i = 0; const suivant = async () => { while (i < noms.length) await charger(noms[i++]); }; return Promise.all([suivant(), suivant(), suivant(), suivant()]); };
function chargerBruitages() {
  if (chargementSons || !ctx) return chargementSons;
  const tous = FICHIERS_COURANTS; // (les sons de Noël : chargerSonsNoel)
  const dabord = D_ABORD.filter(n => tous.includes(n)), reste = tous.filter(n => !D_ABORD.includes(n));
  // la musique voulue est lue APRÈS les petits sons des menus : le clic qui lance la cinématique demande sa musique juste
  // après le premier clic (qui, lui, démarre ce chargement)
  const musiqueDabord = () => {
    const p = musiqueVoulue && pistes.get(musiqueVoulue);
    return p && p.attente ? Promise.race([p.attente, new Promise(ok => setTimeout(ok, 2500))]) : null;
  };
  chargementSons = groupe(dabord).then(musiqueDabord).then(() => groupe(reste)).then(() => { finBruitages(); reprendreMusiques(); });
  return chargementSons;
}
export const bruitagesPrets = () => (ctx ? bruitagesFinis : Promise.resolve());
// Sons de l'event « Noël Givré » (SONS_NOEL) : à appeler quand l'event est allumé (reglerMusiqueAccueil('noel') le fait aussi).
// Ils se téléchargent APRÈS les bruitages de toute l'année ; appelé avant le premier clic, le chargement attend initSons().
// Sans cet appel, son('grelots')… joue le secours fabriqué. Renvoie une promesse (finie quand tout est essayé) ou null.
export function chargerSonsNoel() {
  noelVoulu = true;
  if (!ctx) return null;
  if (!chargementNoel) chargementNoel = (chargementSons || Promise.resolve()).then(() => groupe(FICHIERS_NOEL)).then(() => { noelFini = true; });
  return chargementNoel;
}
export const sonsNoelPrets = () => chargementNoel || Promise.resolve();
// Sons de l'event « Nouvel An 2027 » : comme chargerSonsNoel (après les bruitages de toute l'année)
export function chargerSonsNouvelAn() {
  nouvelAnVoulu = true;
  if (!ctx) return null;
  if (!chargementNouvelAn) chargementNouvelAn = (chargementSons || Promise.resolve()).then(() => groupe(FICHIERS_NOUVEL_AN));
  return chargementNouvelAn;
}
// Joue le vrai son s'il est chargé ; renvoie false sinon
const voix = new Map(); // nom du son → les copies qui jouent encore { s, g, fin }
function jouerFichier(nom, vol) {
  const d = FICHIERS[nom];
  if (!d) return false;
  const liste = [].concat(d.f);
  const t = tampons.get(liste[Math.floor(Math.random() * liste.length)]);
  if (!t) return false;
  const m = ctx.currentTime;
  const s = ctx.createBufferSource(); s.buffer = t.b;
  const ton = 1 + (Math.random() * 2 - 1) * (d.var || 0);
  s.playbackRate.value = ton;
  const g = ctx.createGain(), niveau = vol * (d.v === undefined ? 1 : d.v) * t.gain;
  // très courte montée (4 ms) : jamais de « clic » au début
  g.gain.setValueAtTime(0, m); g.gain.linearRampToValueAtTime(niveau, m + 0.004);
  s.connect(g); g.connect(maitre);
  const tr = d.tranches ? d.tranches[Math.floor(Math.random() * d.tranches.length)] : null;
  const debut = tr ? tr[0] : t.debut, duree = tr ? tr[1] : d.duree || 0;
  let fin;
  if (duree) { // on coupe en douceur
    fin = m + duree / ton;
    g.gain.setValueAtTime(niveau, Math.max(m + 0.005, fin - 0.06)); g.gain.linearRampToValueAtTime(0, fin);
    s.start(m, debut, duree + 0.01);
  } else { fin = m + (t.b.duration - debut) / ton; s.start(m, debut); }
  // pas plus de « max » copies du même son en même temps : la plus ancienne s'éteint en 30 ms
  const encore = (voix.get(nom) || []).filter(x => x.fin > m);
  while (encore.length >= (d.max || 4)) {
    const x = encore.shift();
    try {
      if (x.g.gain.cancelAndHoldAtTime) x.g.gain.cancelAndHoldAtTime(m); else x.g.gain.cancelScheduledValues(m);
      x.g.gain.setTargetAtTime(0, m, 0.01); x.s.stop(m + 0.06);
    } catch (e) { /* déjà fini */ }
  }
  encore.push({ s, g, fin });
  voix.set(nom, encore);
  if (d.avec) jouerFichier(d.avec, vol);
  return true;
}

export function son(nom, vol = 1) {
  if (!ctx || vol < 0.02) return;
  if (vraisSons && jouerFichier(nom, vol)) return;
  sonFabrique(nom, vol);
}
// Les anciens bruitages, fabriqués avec Web Audio : ils servent de secours tant qu'un fichier n'est pas chargé
export function sonFabrique(nom, vol = 1) {
  if (!ctx || vol < 0.02) return;
  switch (nom) {
    case 'pistolet': rafale(0.12, 2600, 1, 0.5 * vol); bip(180, 0.08, 0.2 * vol, 'sine', 60); break;
    case 'smg': rafale(0.07, 3200, 1, 0.35 * vol); break;
    case 'fusil': rafale(0.14, 2000, 1, 0.55 * vol); bip(140, 0.1, 0.25 * vol, 'sine', 50); break;
    case 'pompe': rafale(0.32, 1200, 0.7, 0.8 * vol); bip(90, 0.25, 0.4 * vol, 'sine', 35); break;
    case 'sniper': rafale(0.45, 1500, 0.8, 0.9 * vol); bip(70, 0.4, 0.5 * vol, 'sine', 30); break;
    case 'roquette': rafale(0.6, 900, 0.6, 0.55 * vol); bip(220, 0.45, 0.15 * vol, 'sawtooth', 70); break;
    case 'lancer': rafale(0.18, 1400, 1.5, 0.25 * vol, 'bandpass'); break;
    case 'explosion': rafale(1.1, 380, 0.7, 1.0 * vol); bip(55, 0.9, 0.6 * vol, 'sine', 22); rafale(0.35, 2600, 0.5, 0.35 * vol); break;
    case 'pioche': rafale(0.08, 1800, 4, 0.4 * vol, 'bandpass'); break;
    case 'bois': rafale(0.1, 600, 3, 0.5 * vol, 'bandpass'); bip(220, 0.06, 0.15 * vol, 'triangle', 120); break;
    case 'pierre': rafale(0.12, 2500, 6, 0.5 * vol, 'bandpass'); break;
    case 'arbreTombe': rafale(0.9, 300, 0.8, 0.5 * vol); bip(90, 0.5, 0.2 * vol, 'triangle', 40); break;
    case 'construire': bip(320, 0.07, 0.18 * vol, 'square', 160); rafale(0.06, 800, 2, 0.25 * vol, 'bandpass'); break;
    case 'casse': rafale(0.3, 700, 1, 0.5 * vol); break;
    case 'touche': bip(1300, 0.05, 0.15 * vol, 'square'); break;
    case 'tete': bip(1900, 0.08, 0.2 * vol, 'square', 2400); break;
    case 'aie': bip(260, 0.15, 0.25 * vol, 'sawtooth', 120); break;
    case 'bouclierCasse': bip(900, 0.25, 0.2 * vol, 'triangle', 200); break;
    case 'recharge': bip(500, 0.05, 0.12 * vol, 'square'); plus(120, () => bip(700, 0.05, 0.12 * vol, 'square')); break;
    case 'vide': bip(900, 0.03, 0.1 * vol, 'square'); break;
    case 'ramasser': bip(600, 0.08, 0.15 * vol, 'triangle', 1200); break;
    case 'coffre': [523, 659, 784, 1047].forEach((f, i) => plus(i * 70, () => bip(f, 0.15, 0.13 * vol, 'triangle'))); break;
    case 'coffreDore': [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => plus(i * 60, () => { bip(f, 0.22, 0.13 * vol, 'triangle'); bip(f * 2, 0.1, 0.04 * vol, 'sine'); })); break;
    case 'ravito': bip(784, 0.3, 0.15 * vol, 'triangle'); plus(260, () => bip(587, 0.45, 0.15 * vol, 'triangle')); rafale(1.2, 500, 0.5, 0.15 * vol); break;
    case 'soin': bip(400, 0.4, 0.12 * vol, 'sine', 800); break;
    case 'rebond': bip(160, 0.35, 0.3 * vol, 'sine', 720); bip(320, 0.2, 0.08 * vol, 'triangle', 900); break;
    case 'passage': bip(220, 0.45, 0.22 * vol, 'sine', 55); plus(120, () => bip(90, 0.5, 0.2 * vol, 'triangle', 40)); plus(380, () => bip(500, 0.18, 0.08 * vol, 'triangle', 900)); break;
    case 'chute': rafale(0.2, 500, 1, 0.5 * vol); bip(120, 0.2, 0.25 * vol, 'sine', 50); break;
    case 'elimination': bip(880, 0.12, 0.2 * vol, 'square'); plus(110, () => bip(1320, 0.2, 0.2 * vol, 'square')); break;
    case 'serie': [660, 880, 1100, 1320].forEach((f, i) => plus(i * 80, () => bip(f, 0.14, 0.16 * vol, 'square'))); break;
    case 'victoire': [523, 659, 784, 1047, 1319].forEach((f, i) => plus(i * 140, () => bip(f, 0.3, 0.2 * vol, 'triangle'))); break;
    case 'niveau': [392, 523, 659, 784, 1047].forEach((f, i) => plus(i * 90, () => bip(f, 0.25, 0.16 * vol, 'triangle'))); plus(500, () => bip(1047, 0.6, 0.12 * vol, 'sine')); break;
    case 'mort': bip(300, 0.6, 0.25 * vol, 'sawtooth', 60); break;
    case 'saut': rafale(0.4, 500, 0.5, 0.3 * vol); break;
    case 'zone': bip(110, 0.6, 0.2 * vol, 'sawtooth', 80); break;
    case 'clic': bip(800, 0.04, 0.1 * vol, 'square'); break;
    case 'scintille_eclat': [1568, 2093].forEach((f, i) => plus(i * 70, () => bip(f, 0.18, 0.06 * vol, 'sine'))); break;
    case 'ameliorer': sonFabrique('niveau', vol); break;
    case 'esprit_soin': [523, 659, 784].forEach((f, i) => plus(i * 90, () => bip(f, 0.3, 0.09 * vol, 'sine', f * 1.02))); break;
    case 'esprit_mobilite': rafale(0.35, 2400, 1.6, 0.18 * vol, 'bandpass'); bip(600, 0.25, 0.08 * vol, 'sine', 1500); break;
    case 'esprit_protection': bip(330, 0.6, 0.12 * vol, 'triangle'); plus(60, () => bip(495, 0.5, 0.08 * vol, 'triangle')); break;
    case 'esprit_vision': bip(880, 0.45, 0.08 * vol, 'sine', 620); plus(200, () => bip(1320, 0.3, 0.05 * vol, 'sine', 990)); break;
    case 'esprit_batisseur': bip(220, 0.06, 0.15 * vol, 'square', 140); plus(130, () => bip(220, 0.06, 0.15 * vol, 'square', 140)); plus(280, () => bip(1046, 0.25, 0.08 * vol, 'triangle')); break;
    // les 10 esprits ajoutés
    case 'esprit_feu': rafale(0.45, 700, 0.9, 0.2 * vol, 'lowpass'); bip(180, 0.3, 0.1 * vol, 'sawtooth', 90); break;
    case 'esprit_glace': [1760, 2093, 2637, 3136].forEach((f, i) => plus(i * 55, () => bip(f, 0.2, 0.04 * vol, 'sine'))); break;
    case 'esprit_foudre': rafale(0.12, 3000, 2, 0.25 * vol, 'highpass'); plus(70, () => bip(1400, 0.18, 0.1 * vol, 'sawtooth', 300)); break;
    case 'esprit_vent': rafale(0.6, 1200, 0.8, 0.2 * vol, 'bandpass'); break;
    case 'esprit_nature': bip(196, 0.12, 0.12 * vol, 'triangle', 147); plus(120, () => bip(262, 0.2, 0.1 * vol, 'triangle', 196)); break;
    case 'esprit_ombre': bip(440, 0.5, 0.09 * vol, 'sine', 180); plus(120, () => bip(330, 0.4, 0.06 * vol, 'sine', 140)); break;
    case 'esprit_temps': [988, 784, 988, 784].forEach((f, i) => plus(i * 80, () => bip(f, 0.07, 0.09 * vol, 'square'))); break;
    case 'esprit_eau': bip(300, 0.25, 0.12 * vol, 'sine', 900); plus(160, () => bip(500, 0.2, 0.08 * vol, 'sine', 1200)); break;
    case 'esprit_chance': [1319, 1568, 2093].forEach((f, i) => plus(i * 70, () => bip(f, 0.14, 0.08 * vol, 'triangle'))); break;
    case 'esprit_etoile': bip(600, 0.35, 0.1 * vol, 'sine', 2400); plus(200, () => bip(2637, 0.25, 0.05 * vol, 'sine')); break;
    case 'esprit_rare': [1568, 2093, 2637].forEach((f, i) => plus(i * 60, () => bip(f, 0.18, 0.035 * vol, 'sine'))); break;
    case 'cadeau': bip(1046, 0.12, 0.05 * vol, 'sine'); plus(110, () => bip(1397, 0.12, 0.045 * vol, 'sine')); plus(220, () => bip(2093, 0.22, 0.03 * vol, 'sine')); break;
    case 'message': bip(1180, 0.07, 0.08 * vol, 'sine'); plus(80, () => bip(1560, 0.09, 0.08 * vol, 'sine')); break;
    case 'arrivee': bip(660, 0.1, 0.12 * vol, 'triangle'); plus(110, () => bip(880, 0.16, 0.12 * vol, 'triangle')); break;
    case 'coeur': bip(62, 0.13, 0.4 * vol, 'sine', 40); plus(170, () => bip(55, 0.16, 0.32 * vol, 'sine', 38)); break;
    // Bruits de pas selon le sol
    case 'pasHerbe': rafale(0.06, 900, 1.2, 0.12 * vol, 'bandpass'); break;
    case 'pasSable': rafale(0.08, 1600, 0.8, 0.12 * vol, 'bandpass'); break;
    case 'pasNeige': rafale(0.09, 2600, 0.6, 0.1 * vol, 'highpass'); break;
    case 'pasBois': rafale(0.05, 420, 3, 0.18 * vol, 'bandpass'); bip(160, 0.04, 0.06 * vol, 'triangle', 110); break;
    case 'pasEau': rafale(0.16, 1300, 0.8, 0.14 * vol, 'bandpass'); break;
    // event « Noël Givré »
    case 'grelots': for (let i = 0; i < 6; i++) plus(i * 250 + Math.random() * 30, () => { rafale(0.09, 6500, 2.5, 0.07 * vol, 'bandpass'); bip(2300 + Math.random() * 900, 0.14, 0.02 * vol, 'sine'); }); break;
    case 'neige_lancer': rafale(0.2, 1100, 1.2, 0.2 * vol, 'bandpass'); break;
    case 'neige_impact': rafale(0.2, 900, 0.7, 0.35 * vol); rafale(0.12, 3500, 0.8, 0.1 * vol, 'highpass'); break;
    case 'neige_touche': sonFabrique('neige_impact', vol); plus(60, () => sonFabrique('neige_frisson', vol)); break;
    case 'neige_frisson': [2637, 3136, 3520].forEach((f, i) => plus(i * 50, () => bip(f, 0.15, 0.03 * vol, 'sine'))); break;
    case 'papier_dechire': rafale(0.25, 2800, 0.8, 0.22 * vol, 'highpass'); break;
    case 'papier_cadeau': rafale(0.35, 1800, 0.6, 0.2 * vol, 'bandpass'); plus(150, () => rafale(0.2, 3000, 0.8, 0.15 * vol, 'highpass')); break;
    case 'calendrier': sonFabrique('papier_dechire', vol); [1568, 2093, 2637, 3136].forEach((f, i) => plus(200 + i * 70, () => bip(f, 0.25, 0.05 * vol, 'sine'))); break;
    case 'gros_lot':
      sonFabrique('papier_dechire', vol);
      [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => plus(150 + i * 90, () => bip(f, 0.35, 0.12 * vol, 'triangle')));
      plus(750, () => [1047, 1319, 1568].forEach(f => bip(f, 1, 0.07 * vol, 'triangle')));
      [2093, 2637, 3136, 4186].forEach((f, i) => plus(800 + i * 80, () => bip(f, 0.3, 0.03 * vol, 'sine')));
      break;
    case 'guirlande': [2093, 2637, 3136, 2637].forEach((f, i) => plus(i * 70, () => bip(f, 0.2, 0.03 * vol, 'sine'))); break;
    // Nouvel An 2027 (secours si le fichier manque)
    case 'feu_depart': bip(400, 1.1, 0.05 * vol, 'sine', 2200); rafale(1.1, 3000, 0.8, 0.08 * vol, 'highpass'); break;
    case 'feu_boum': rafale(0.6, 600, 0.7, 0.8 * vol); bip(70, 0.4, 0.35 * vol, 'sine', 35); break;
    case 'feu_boum_loin': rafale(0.8, 300, 0.7, 0.35 * vol); break;
    case 'feu_crepitement': for (let i = 0; i < 14; i++) plus(i * 90 + Math.random() * 60, () => rafale(0.03, 5000, 1, 0.12 * vol, 'highpass')); break;
    case 'compte_tic': bip(1320, 0.06, 0.12 * vol, 'square'); break;
    case 'bonne_annee': [523, 659, 784, 1047].forEach((f, i) => plus(i * 120, () => bip(f, 0.3, 0.08 * vol, 'triangle'))); break;
    case 'cotillon': bip(330, 0.5, 0.1 * vol, 'sawtooth', 300); break;
    case 'confettis': rafale(0.15, 2500, 1, 0.3 * vol); break;
    case 'resolution': [784, 988, 1175, 1568].forEach((f, i) => plus(i * 80, () => bip(f, 0.22, 0.06 * vol, 'sine'))); break;
  }
}

// Son dans l'espace : plus faible quand c'est loin
export function sonLoin(nom, distance) {
  son(nom, Math.max(0, 1 - distance / 160) ** 2);
}

// ---------- Vent pendant la chute ----------
let vent = null;
export function reglerVent(k) {
  if (!ctx) return;
  if (!vent) {
    const s = ctx.createBufferSource(); s.buffer = bruit; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.value = 0;
    s.connect(f); f.connect(g); g.connect(maitre); s.start();
    vent = { g, f };
  }
  const t = ctx.currentTime;
  vent.g.gain.setTargetAtTime(Math.max(0, Math.min(1, k)) * 0.35, t, 0.15);
  vent.f.frequency.setTargetAtTime(400 + k * 900, t, 0.2);
}

// ---------- Musiques ----------
// De vraies musiques de pixabay.com (dossier sons/musique/, licence Pixabay, auteurs dans sons/CREDITS.md).
// Chaque musique n'est téléchargée que quand le jeu en a besoin (le menu d'abord) et ne bloque jamais le démarrage.
// Si le fichier ne vient pas (pas de réseau…), une petite musique fabriquée (MORCEAUX, plus bas) la remplace.
//   v = volume, debut / fin = la partie jouée (en secondes), boucle : 'calee' = le morceau est fait pour tourner en rond
//   (le suivant repart pile en mesure, avec un fondu de quelques millièmes de seconde : ni trou ni clic), 'fondu' = on relance
//   le morceau en fondu enchaîné juste avant sa fin (fondu = durée de la fin qui s'éteint, entreeBoucle = durée de la montée
//   du passage suivant), rien = joué une seule fois (la cinématique).
//   calee = si le fichier arrive en retard, on la démarre là où elle en serait (pour rester en rythme avec les images).
//   uneFois = ne sert qu'une fois par saison : jamais téléchargée « en avance ».
// Le menu : le morceau va jusqu'au bout (son dernier accord s'éteint vers 63,5 s), puis repart du début ; le fondu se fait
// sur la toute fin, déjà presque muette (avant, il recouvrait l'accord final et le mélangeait avec le début).
const MUSIQUES = {
  menu: { f: 'menu', v: 1, debut: 0.09, fin: 63.7, boucle: 'fondu', fondu: 0.6, entreeBoucle: 0.03 },  // accueil et salon
  dirigeable: { f: 'dirigeable', v: 1, debut: 0.02506, fin: 40.02506, boucle: 'calee', queue: 0.018 },  // attente avant le saut (20 mesures de 2 s pile)
  histoire: { f: 'histoire', v: 1, debut: 0.03, fin: 80, entree: 0.4, calee: true, uneFois: true },       // cinématique « Le Grand Réveil » (74 s)
  // accueil et salon pendant l'event « Noël Givré » (voir reglerMusiqueAccueil, plus bas) : un morceau fait pour tourner en rond,
  // 132 temps à 110 par minute = 72 s pile, après le petit silence de 1 105 échantillons que le format MP3 ajoute au début
  noel: { f: 'noel', v: 1, debut: 0.02506, fin: 72.02506, boucle: 'calee' },
  // accueil et salon pendant l'event « Nouvel An 2027 » (js/nouvel_an_accueil.js) : un morceau fait pour tourner en rond
  nouvel_an: { f: 'nouvel_an', v: 1, debut: 0.02506, fin: 88.64044, boucle: 'calee' },
};
// La musique de l'accueil : null = la normale (« menu ») ; l'event de Noël la change avec reglerMusiqueAccueil('noel')
let musiqueAccueil = null;
export const NOMS_MUSIQUES = Object.keys(MUSIQUES);
const FORCE_MUSIQUE = 0.14; // force moyenne visée pour toutes les musiques (elles n'ont pas été enregistrées aussi fort)
const pistes = new Map(); // nom → { octets (téléchargement en cours), recu, arret, etat: 'telechargement' | 'decodage' | 'pret' | 'rate', b, gain }
let musique = null, musiqueVoulue = null, demandeVoulue = null;
const aReprendre = new Set(); // musiques dont on a arrêté le téléchargement pour laisser passer une autre

// Téléchargement seul : possible avant le premier clic (le navigateur interdit seulement de JOUER un son avant)
function telechargerMusique(nom) {
  let p = pistes.get(nom);
  if (!p) {
    p = { etat: 'telechargement', recu: false, arret: typeof AbortController === 'function' ? new AbortController() : null };
    p.octets = fetch(new URL(`../sons/musique/${MUSIQUES[nom].f}.mp3?v=${VERSION_SONS}`, import.meta.url), p.arret ? { signal: p.arret.signal } : undefined)
      .then(r => { if (!r.ok) throw new Error('absent'); return r.arrayBuffer(); })
      .then(o => { p.recu = true; return o; });
    p.octets.catch(() => {}); // l'erreur est traitée plus tard, au moment de jouer
    pistes.set(nom, p);
  }
  return p;
}
// Une autre musique encore en téléchargement ne sert plus tout de suite : on l'arrête, pour laisser tout le réseau à celle
// qu'on veut entendre maintenant (sur un téléphone lent, la musique de la cinématique arrive ainsi bien plus vite).
function libererReseau(nom) {
  for (const [autre, q] of [...pistes]) {
    if (autre === nom || q.recu || !q.arret || q.etat !== 'telechargement') continue;
    q.arret.abort();
    pistes.delete(autre);
    if (!MUSIQUES[autre].uneFois) aReprendre.add(autre);
  }
}
// …et on la reprend en douce une fois que tous les bruitages et la musique voulue sont arrivés
function reprendreMusiques() {
  if (!aReprendre.size || !chargementSons) return;
  const p = musiqueVoulue && pistes.get(musiqueVoulue);
  Promise.all([bruitagesFinis, p && p.attente]).then(() => setTimeout(() => {
    if (volumeMusique <= 0) return;
    for (const n of aReprendre) if (n !== musiqueVoulue) telechargerMusique(n);
    aReprendre.clear();
  }, 1000));
}
// Musique coupée (volume à 0) : on arrête les téléchargements et on rend la mémoire des musiques décodées
function oublierPistes() {
  for (const q of pistes.values()) if (q.arret && !q.recu) q.arret.abort();
  pistes.clear();
  aReprendre.clear();
}
// Téléchargement + décodage (il faut le son débloqué) ; renvoie true si la vraie musique est prête
function chargerMusique(nom) {
  const p = telechargerMusique(nom);
  if (!p.attente) {
    p.attente = (async () => {
      try {
        const donnees = await p.octets;
        p.etat = 'decodage';
        const b = await decoder(donnees);
        p.octets = null;
        Object.assign(p, { etat: 'pret', b, gain: niveauMusique(b) });
        return true;
      } catch (e) {
        p.etat = 'rate';
        if (pistes.get(nom) === p) pistes.delete(nom); // on réessaiera la prochaine fois
        return false;
      }
    })();
  }
  return p.attente;
}
// De combien monter ou baisser une musique pour qu'elles aient toutes la même force
function niveauMusique(b) {
  let som = 0, pic = 0, nb = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i += 4) { const a = d[i]; som += a * a; nb++; const x = a < 0 ? -a : a; if (x > pic) pic = x; }
  }
  const rms = Math.sqrt(som / Math.max(1, nb)) || 0.1;
  return Math.min(1.5, FORCE_MUSIQUE / rms, 1 / Math.max(pic, 0.01));
}

// Demande une musique. Renvoie false si ce nom de musique n'existe pas.
// demande = l'heure (ctx.currentTime) où on l'a demandée la première fois : sert à garder la cinématique calée sur les images
// quand le vrai fichier arrive après la musique de secours, ou quand on remet la musique après l'avoir coupée.
export function jouerMusique(nom, demande) {
  if (nom === 'menu' && musiqueAccueil) nom = musiqueAccueil; // pendant un event, l'accueil a sa propre musique
  if (!MUSIQUES[nom]) return false;
  if (musique && musique.nom === nom) return true;
  if (nom !== musiqueVoulue || demandeVoulue === null) { musiqueVoulue = nom; demandeVoulue = ctx ? (demande ?? ctx.currentTime) : null; }
  if (volumeMusique <= 0) { arreterMusique(false); return true; } // musique coupée : rien à télécharger ni à jouer
  libererReseau(nom);
  if (!ctx) { telechargerMusique(nom); return true; } // elle démarrera au premier clic (initSons)
  arreterMusique(false);
  const m = musique = { nom, sortie: ctx.createGain(), sources: [], timer: null, fabrique: false, prochain: 0, demande: demande ?? ctx.currentTime, avantRecollage: recollageEssai };
  m.sortie.gain.value = 0;
  m.sortie.connect(busMusique);
  const p = pistes.get(nom);
  if (p && p.etat === 'pret') demarrerPiste(m, p);
  else {
    // en attendant le fichier : silence ; s'il ne vient pas, ou s'il met plus de 12 s, la musique fabriquée prend le relais
    m.attente = setTimeout(() => { if (musique === m && !m.sources.length && !m.fabrique) demarrerFabrique(m); }, 12000);
    chargerMusique(nom).then(ok => {
      if (musique !== m) return;
      clearTimeout(m.attente);
      // la vraie arrive enfin : on change en fondu, en gardant l'heure de la 1re demande (la cinématique reste calée)
      if (ok && m.fabrique) { const d = m.demande; arreterMusique(false); jouerMusique(nom, d); }
      else if (ok) demarrerPiste(m, pistes.get(nom));
      else if (!m.fabrique) demarrerFabrique(m);
    });
  }
  if (aReprendre.size) reprendreMusiques();
  return true;
}

// Choisit la musique de l'accueil et du salon : reglerMusiqueAccueil('noel') pendant l'event de Noël, reglerMusiqueAccueil(null)
// pour revenir à la normale. Ensuite, jouerMusique('menu') joue la musique choisie. Si l'accueil joue déjà, la musique change
// tout de suite (en fondu) ; ailleurs (dirigeable, cinématique), rien ne change avant le retour à l'accueil.
// Sans appel, rien ne change. Renvoie le nom de la musique de l'accueil.
// reglerMusiqueAccueil('noel') demande aussi les bruitages de Noël (chargerSonsNoel) : l'event est allumé.
export function reglerMusiqueAccueil(nom) {
  const avant = musiqueAccueil || 'menu';
  musiqueAccueil = nom && nom !== 'menu' && MUSIQUES[nom] && MUSIQUES[nom].boucle ? nom : null;
  if (musiqueAccueil === 'noel') chargerSonsNoel();
  if (musiqueAccueil === 'nouvel_an') chargerSonsNouvelAn(); // Nouvel An 2027
  const apres = musiqueAccueil || 'menu';
  if (apres !== avant && musiqueVoulue === avant) jouerMusique('menu');
  return apres;
}

// Pour la page d'écoute : joue une musique en boucle en commençant « avance » secondes avant l'endroit où elle se recolle
let recollageEssai = 0;
export function ecouterRecollage(nom, avance = 6) {
  if (!MUSIQUES[nom] || !MUSIQUES[nom].boucle || !ctx) return false;
  arreterMusique();
  recollageEssai = avance;
  jouerMusique(nom);
  recollageEssai = 0;
  return true;
}

// Arrête la musique en fondu (0,8 s : jamais de coupure sèche)
export function arreterMusique(oublier = true) {
  if (oublier) { musiqueVoulue = null; demandeVoulue = null; }
  const m = musique;
  if (!m) return;
  musique = null;
  clearTimeout(m.attente); clearInterval(m.timer);
  if (!ctx) return;
  const t = ctx.currentTime, g = m.sortie.gain;
  if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t); else { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); }
  g.linearRampToValueAtTime(0, t + 0.8);
  for (const s of m.sources) { try { s.stop(t + 0.85); } catch (e) { /* déjà arrêtée */ } }
  setTimeout(() => { try { m.sortie.disconnect(); } catch (e) { /* rien */ } }, 1000);
  // la musique de la cinématique ne sert qu'une fois par saison : on libère la mémoire
  // (si elle était encore en téléchargement, on l'arrête aussi)
  if (m.nom === 'histoire') setTimeout(() => {
    const q = pistes.get('histoire');
    if (!q || (musique && musique.nom === 'histoire')) return;
    if (q.arret && !q.recu) q.arret.abort();
    pistes.delete('histoire');
  }, 1200);
}

// Joue le vrai fichier
function demarrerPiste(m, p) {
  const def = MUSIQUES[m.nom], t = ctx.currentTime + 0.05;
  const fin = Math.min(def.fin || p.b.duration, p.b.duration), debut = Math.min(def.debut || 0, fin - 1);
  m.sortie.gain.setValueAtTime(0, t);
  m.sortie.gain.linearRampToValueAtTime(p.gain * (def.v || 1), t + (def.entree || 1.2)); // fondu d'entrée
  if (!def.boucle) { // jouée une seule fois
    const retard = def.calee ? Math.max(0, Math.min(t - m.demande, fin - debut - 2)) : 0;
    if (retard > 0.3) { // arrivée en retard : on rattrape, avec un fondu d'entrée plus long
      m.sortie.gain.cancelScheduledValues(t); m.sortie.gain.setValueAtTime(0, t);
      m.sortie.gain.linearRampToValueAtTime(p.gain * (def.v || 1), t + 1.5);
    }
    const s = ctx.createBufferSource(); s.buffer = p.b;
    s.connect(m.sortie); s.start(t, debut + (retard > 0.3 ? retard : 0), fin - debut - (retard > 0.3 ? retard : 0));
    m.sources.push(s);
    return;
  }
  // recouvre = combien de temps le passage qui finit et le suivant jouent ensemble ; periode = écart entre deux départs
  const calee = def.boucle === 'calee';
  const recouvre = calee ? Math.max(0.004, Math.min(def.queue || 0.015, p.b.duration - fin)) : def.fondu || 2;
  const periode = calee ? fin - debut : fin - debut - recouvre;
  const entreeSuivante = calee ? 0.004 : def.entreeBoucle || recouvre;
  // saut = on commence le 1er passage plus loin (seulement pour la page d'écoute : entendre le recollage sans attendre)
  const lancer = (quand, entree, saut = 0) => {
    const s = ctx.createBufferSource(); s.buffer = p.b;
    const g = ctx.createGain();
    s.connect(g); g.connect(m.sortie);
    if (entree) { g.gain.setValueAtTime(0, quand); g.gain.linearRampToValueAtTime(1, quand + entree); }
    // la fin de ce passage s'éteint pendant que le suivant monte
    const finPassage = quand + periode - saut;
    g.gain.setValueAtTime(1, finPassage); g.gain.linearRampToValueAtTime(0, finPassage + recouvre);
    s.start(quand, debut + saut, periode - saut + recouvre);
    s.fin = finPassage + recouvre;
    m.sources = m.sources.filter(x => x.fin > ctx.currentTime);
    m.sources.push(s);
    return finPassage;
  };
  const saut = Math.max(0, Math.min(periode - 1, m.avantRecollage ? periode - m.avantRecollage : 0));
  m.prochain = lancer(t, saut ? 0.05 : 0, saut);
  // un petit minuteur prépare le passage suivant 3 s à l'avance (assez pour un onglet en arrière-plan, que le navigateur ralentit)
  m.timer = setInterval(() => {
    if (musique !== m) { clearInterval(m.timer); return; }
    const maintenant = ctx.currentTime;
    if (maintenant < m.prochain - 3) return;
    const enRetard = maintenant + 0.05 > m.prochain; // onglet caché trop longtemps : on repart en fondu
    const quand = enRetard ? maintenant + 0.05 : m.prochain;
    lancer(quand, enRetard ? 1 : entreeSuivante);
    m.prochain = quand + periode;
  }, 500);
}

// ---------- Musiques fabriquées (secours, jouées note par note) ----------
const hz = n => 440 * Math.pow(2, (n - 69) / 12);
const MORCEAUX = {
  // menu : entraînant
  menu: {
    bpm: 112, batterie: true,
    accords: [[48, 55, 64], [43, 55, 62], [45, 57, 64], [41, 57, 65]],
    melodie: [72, 0, 76, 0, 79, 77, 76, 74, 74, 0, 71, 0, 74, 76, 74, 71, 72, 0, 69, 0, 72, 76, 74, 72, 69, 0, 72, 0, 77, 76, 74, 72,
      76, 0, 79, 0, 84, 83, 81, 79, 79, 0, 74, 0, 79, 81, 79, 77, 76, 0, 72, 0, 76, 79, 77, 76, 77, 76, 74, 72, 74, 0, 72, 0],
  },
  // dirigeable : léger, en attendant de sauter
  dirigeable: {
    bpm: 86, batterie: false, arpege: true,
    accords: [[45, 57, 64], [41, 57, 65], [48, 55, 64], [43, 55, 62]],
    melodie: [],
  },
  // cinématique : mystérieux (mineur) puis lumineux (majeur)
  histoire: {
    bpm: 80, batterie: false, arpege: true,
    accords: [[45, 57, 64], [41, 57, 65], [43, 55, 62], [40, 56, 64], [48, 55, 64], [43, 55, 62], [45, 57, 64], [41, 57, 65]],
    melodie: [],
  },
  // Noël : joyeux, avec des grelots (petit air inventé pour le jeu, pas un chant de Noël connu)
  noel: {
    bpm: 118, batterie: true, grelots: true,
    accords: [[48, 55, 64], [45, 57, 64], [41, 57, 65], [43, 55, 62]],
    melodie: [76, 0, 79, 0, 84, 0, 79, 76, 72, 0, 76, 0, 81, 79, 76, 0, 77, 0, 81, 0, 84, 81, 77, 76, 74, 76, 77, 79, 83, 0, 79, 0,
      76, 79, 84, 79, 76, 79, 84, 0, 81, 0, 79, 76, 72, 0, 76, 0, 77, 81, 84, 86, 84, 81, 77, 0, 79, 0, 77, 74, 72, 0, 0, 0],
  },
  // Nouvel An 2027 : fête (petit air inventé pour le jeu, secours si sons/musique/nouvel_an.mp3 ne vient pas)
  nouvel_an: {
    bpm: 124, batterie: true, arpege: true,
    accords: [[48, 55, 64], [45, 57, 64], [41, 57, 65], [43, 55, 62]],
    melodie: [72, 0, 76, 79, 84, 0, 79, 0, 81, 0, 77, 81, 84, 0, 81, 0, 77, 0, 81, 84, 89, 0, 84, 0, 79, 0, 83, 86, 91, 0, 86, 0,
      84, 0, 79, 76, 72, 0, 76, 79, 81, 0, 84, 81, 77, 0, 81, 0, 79, 0, 76, 79, 84, 86, 88, 0, 86, 84, 83, 0, 79, 0, 0, 0],
  },
};
function demarrerFabrique(m) {
  const morceau = MORCEAUX[m.nom];
  if (!morceau) return;
  m.fabrique = true;
  const t = ctx.currentTime;
  m.sortie.gain.setValueAtTime(0, t); m.sortie.gain.linearRampToValueAtTime(1, t + 1);
  m.etape = 0; m.prochainPas = t + 0.15;
  m.timer = setInterval(() => planifier(morceau, m), 60);
}
function planifier(morceau, m) {
  if (musique !== m) { clearInterval(m.timer); return; }
  const pas = 60 / morceau.bpm / 4; // une double croche
  const B = m.sortie;
  while (m.prochainPas < ctx.currentTime + 0.25) {
    const e = m.etape, t = m.prochainPas;
    const mesure = Math.floor(e / 16) % morceau.accords.length, dans = e % 16;
    const acc = morceau.accords[mesure];
    // basse
    if (dans % 8 === 0) bip(hz(acc[0] - 12), pas * 6, 0.16, 'triangle', null, B, t, 0.01);
    if (morceau.batterie && dans % 8 === 6) bip(hz(acc[0]), pas * 1.5, 0.08, 'triangle', null, B, t, 0.01);
    // nappe d'accords
    if (dans === 0) for (const n of acc) bip(hz(n + 12), pas * 15, 0.025, 'sine', null, B, t, 0.25);
    // arpège
    if (morceau.arpege && dans % 2 === 0) bip(hz(acc[(dans / 2) % 3] + 24), pas * 3, 0.03, 'sine', null, B, t, 0.02);
    // mélodie (une note par croche), sons doux seulement
    if (morceau.melodie.length && dans % 2 === 0) {
      const n = morceau.melodie[((Math.floor(e / 2)) % morceau.melodie.length)];
      if (n) { bip(hz(n), pas * 1.8, 0.05, 'triangle', null, B, t, 0.01); bip(hz(n + 12), pas * 0.8, 0.012, 'sine', null, B, t, 0.005); }
    }
    // batterie
    if (morceau.batterie) {
      if (dans % 8 === 0) bip(150, 0.12, 0.35, 'sine', 40, B, t);
      if (dans % 8 === 4) rafale(0.12, 1800, 0.8, 0.12, 'bandpass', B, t);
      if (dans % 2 === 1) rafale(0.03, 8000, 0.7, 0.035, 'highpass', B, t);
    }
    // grelots (musique de Noël) : un petit coup à chaque croche, plus fort sur les temps
    if (morceau.grelots && dans % 2 === 0) rafale(0.07, 7000, 2.5, dans % 4 === 0 ? 0.05 : 0.03, 'bandpass', B, t);
    m.etape++; m.prochainPas += pas;
  }
}

// Pour les tests et la page d'écoute : où en est la musique ?
export function etatMusique() {
  const pret = {};
  for (const n of NOMS_MUSIQUES) { const p = pistes.get(n); pret[n] = p ? p.etat : 'pas demandée'; }
  return { joue: musique ? musique.nom : null, source: !musique ? null : musique.fabrique ? 'fabriquee' : musique.sources.length ? 'fichier' : 'attente', pistes: pret, accueil: musiqueAccueil || 'menu' };
}
