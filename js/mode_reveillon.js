// Mode 🕛 2026 contre 2027 (id reveillon), sur la carte « Place de la Grande Horloge » (js/carte_horloge.js).
// Mode du Nouvel An 2027 (décidé le 30 déc. 2026). Réservé au staff, et seulement pendant l'event : c'est js/partage.js
// (modeDisponible + nouvelAnActif) qui le vérifie, pas ce fichier.
//
// C'est le soir du réveillon, dans le village enneigé. Deux équipes : les Vingt-Six (violet, l'année qui part, fort
// ouest = équipe 1) et les Vingt-Sept (or, l'année qui arrive, fort est = équipe 2). Chaque élimination donne 1 point
// (c'est le SOCLE, hote.js marquer : rien à coder ici) ; rester SEULS au pied de la Grande Horloge en donne aussi :
// 1 point toutes les 2 s, 2 pendant la dernière minute (23 h 59). 100 points, ou le plus de points à minuit (7 min) ;
// égalité : 1 minute de point en or (prochaine élimination OU prochain point de l'Horloge), puis match nul.
// Les aiguilles de l'Horloge vont de 23 h 53 à minuit pendant la partie. Aucune touche nouvelle (bien au téléphone).
//
// Seuls les crochets VRAIMENT appelés par le jeu sont écrits (vérifié le 30 déc.) :
//   - hôte   : preparer (hote.js demarrer), botObjectif (destCarte, appelé une 1re fois AVANT preparer), tick (tickCarte,
//              à chaque image), public (tickCarte, 4 fois par seconde au plus, envoyé seulement s'il change) ;
//   - joueur : debut, message (lit m.p), maj (après majZone : on complète le bandeau #infoZone), dessinerCarte,
//              texteFin, nettoyer.
// État de l'hôte : H.reveillon (créé à la demande). État du joueur : ctx.etat.reveillon (ctx est refait à chaque appel).
// Mémoire de chaque bot : b.rv* (rôle, couloir, étape).
//
// Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js : ici, rien du tout.
// Les points de la carte viennent de monde.objectifs (posés par js/carte_horloge.js, mêmes formes que js/carte_givre.js) :
//   horloge = { x, z, y, r, postes } (postes : 8 points à 5 m de l'Horloge, [x, z] ou { x, z }),
//   forts[e] = { x, z }, entrees[e] = { x, z }, couloirs.{centre,nord,sud} = points [x, z] du fort ouest au fort est.
// La carte offre aussi deux méthodes de DESSIN : reglerHorloge(reste) et couleurAnneau(hex, opacite) (protégées ici :
// si elles manquent ou plantent, le mode continue).

const REGLES = {
  nom: '2026 contre 2027', icone: '🕛', categorie: 'evenement', evenement: 'nouvel_an', court: 'Nouvel An · tiens la Grande Horloge',
  regle: 'Deux équipes : chaque élimination = 1 point, et rester seuls au pied de la Grande Horloge rapporte des points. 100 points, ou le plus de points à minuit (7 min). Dernière minute : l\'Horloge compte double !',
  carte: 'horloge', taille: 1, zone: 'normale',
  // (pas « 2026 » et « 2027 » comme noms : le bandeau des scores « 2026 12 · 15 2027 » serait illisible)
  equipes: 2, nomsEquipes: ['Vingt-Six', 'Vingt-Sept'], couleursEquipes: ['#9b7bff', '#ffc23a'],
  bots: 11, botsMax: 15,              // 16 joueurs au plus : la carte a 8 places par équipe
  reapparition: true, delaiReapparition: 4, protection: 2,
  objectifEquipe: 100, duree: 420, prolongation: 60,
  // esprits : un NOMBRE (false serait ignoré par l'hôte, qui poserait des autels quand même)
  construction: false, butin: 'carte', esprits: 0, ravitos: false, cargaison: false,
  depart: [{ objet: 'fusil', rarete: 2 }, { objet: 'pompe', rarete: 1 }, { objet: 'pansements', qte: 2 }],
  regain: 20, plafondKills: 20,
};

// ---------- Réglages ----------
const PAS = 0.25;              // s : l'hôte compte les joueurs au pied de l'Horloge 4 fois par seconde
const TENIR = 2;               // s : 2 s seuls au pied de l'Horloge = 1 point (réglé le 30/12 : à 4 s et 60 points, on gagnait aux éliminations avant minuit)
const DERNIERE = 60;           // s : la dernière minute (23 h 59) compte double
const HAUTEUR_MAX = 3;         // m : il faut être à moins de 3 m de la hauteur du sol de la place (pas sur un toit)
const RAYON_DEFAUT = 8;        // m : rayon du cercle de l'Horloge si la carte ne le donne pas
const COULOIRS = ['centre', 'nord', 'sud']; // donnés à tour de rôle aux coureurs de chaque équipe
const PV_RECUL = 30;           // sous 30 PV, le bot recule vers l'entrée de son fort…
const RECUL_MAX = 15;          // … 15 s au plus (un bot sans soin ne reste pas planté là toute la partie)
const ATTEINT = 7;             // m : un point du couloir est « atteint » à moins de 7 m
const ROTATION_POSTES = 10;    // s : un gardien change de poste autour de l'Horloge toutes les 10 s
const LIBRE = '#d9dde2', DISPUTEE = '#ff4a3d', OR = '#ffd84a', BLANC = '#ffffff';
const MONTEE = 0.9;            // s : une fusée monte 0,9 s puis éclate
const FUSEES_MAX = 24;         // fusées en attente au plus (le reste est oublié)
const ANNONCE_PRISE = 6;       // s : « Les … prennent l'Horloge ! » au plus une fois toutes les 6 s

// ---------- Petits outils ----------
const idx = j => (j && j.equipe === 2 ? 1 : 0);            // 0 = Vingt-Six (équipe 1), 1 = Vingt-Sept (équipe 2)
const dist = (a, p) => Math.hypot(a.x - p.x, a.z - p.z);
const dureeDe = r => (r && Number.isFinite(r.duree) && r.duree > 0 ? r.duree : REGLES.duree);
const couleursDe = r => (r && Array.isArray(r.couleursEquipes) && r.couleursEquipes.length >= 2 ? r.couleursEquipes : REGLES.couleursEquipes);
const nomsDe = r => (r && Array.isArray(r.nomsEquipes) && r.nomsEquipes.length >= 2 ? r.nomsEquipes : REGLES.nomsEquipes);
// Un point de la carte, quelle que soit sa forme ([x, z], [x, y, z] ou { x, z, y }) ; null s'il n'est pas lisible
function xz(p) {
  if (Array.isArray(p)) {
    if (p.length >= 3) return Number.isFinite(p[0]) && Number.isFinite(p[2]) ? (Number.isFinite(p[1]) ? { x: p[0], z: p[2], y: p[1] } : { x: p[0], z: p[2] }) : null;
    return Number.isFinite(p[0]) && Number.isFinite(p[1]) ? { x: p[0], z: p[1] } : null;
  }
  if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) return Number.isFinite(p.y) ? { x: p.x, z: p.z, y: p.y } : { x: p.x, z: p.z };
  return null;
}
// L'Horloge de la carte (objectifs.horloge), ou null
function horlogeDe(M) {
  const ho = M && M.objectifs && M.objectifs.horloge;
  return ho && Number.isFinite(ho.x) && Number.isFinite(ho.z) ? ho : null;
}
const rayonDe = ho => (Number.isFinite(ho.r) && ho.r > 0 ? ho.r : RAYON_DEFAUT);
// Scores [Vingt-Six, Vingt-Sept] quelle que soit leur forme ([a, b], [_, a, b] ou { 1: a, 2: b }) ; null si inconnus
function scoresDe(v) {
  if (!v || typeof v !== 'object') return null;
  const s = Array.isArray(v) ? (v.length >= 3 ? [v[1], v[2]] : [v[0], v[1]]) : [v[1], v[2]];
  return s.every(Number.isFinite) ? s : null;
}
// '#9b7bff' → 'rgba(155,123,255,0.5)'
function rgba(hex, a) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return Number.isFinite(n) ? `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})` : `rgba(255,255,255,${a})`;
}

// =====================================================================================================
// ---------- Côté hôte ----------
// =====================================================================================================
// État de l'hôte, créé à la demande (botObjectif est appelé AVANT preparer) :
// h = qui tient l'Horloge (0 libre, 1 ou 2 une équipe, 3 disputée) ; k = secondes tenues depuis le dernier point ;
// acc = temps accumulé depuis le dernier comptage ; arrivee/coureurs = compteurs pour donner les rôles des bots.
function etatHote(H) {
  // une nouvelle partie dans le même salon (rejouer) repart d'un état neuf (H.partieId est posé au début de demarrer)
  if (H.reveillon && H.reveillon.partie !== H.partieId) H.reveillon = null;
  return H.reveillon || (H.reveillon = { partie: H.partieId, h: 0, k: 0, acc: 0, arrivee: [0, 0], coureurs: [0, 0], postes: null, postesDe: null, couloirs: null, couloirsDe: null });
}

// Les 8 postes autour de l'Horloge (ceux de la carte, sinon 8 points à 5 m), avec la hauteur de la place
function postesDe(R, ho) {
  if (R.postes && R.postesDe === ho) return R.postes;
  let L = Array.isArray(ho.postes) ? ho.postes.map(xz).filter(Boolean) : [];
  if (!L.length) L = Array.from({ length: 8 }, (_, i) => ({ x: ho.x + Math.cos(i * Math.PI / 4) * 5, z: ho.z + Math.sin(i * Math.PI / 4) * 5 }));
  R.postes = L.map(p => (p.y === undefined && Number.isFinite(ho.y) ? { ...p, y: ho.y } : p));
  R.postesDe = ho;
  return R.postes;
}

// Les couloirs dans les deux sens : C[nom][e] = { liste (depuis le fort de l'équipe e), milieu (indice du point x≈0) }
function couloirsDe(R, obj) {
  if (R.couloirs && R.couloirsDe === obj.couloirs) return R.couloirs;
  const C = {};
  for (const [nom, brut] of Object.entries(obj.couloirs || {})) {
    const L = (Array.isArray(brut) ? brut : []).map(xz).filter(Boolean);
    if (!L.length) continue;
    C[nom] = [L, L.slice().reverse()].map(liste => {
      let milieu = 0;
      liste.forEach((p, i) => { if (Math.abs(p.x) < Math.abs(liste[milieu].x)) milieu = i; });
      return { liste, milieu };
    });
  }
  R.couloirs = C; R.couloirsDe = obj.couloirs;
  return C;
}

// Donne un rôle à un bot : 1 sur 3 garde l'Horloge, les autres (coureurs) reçoivent un couloir à tour de rôle (par équipe)
function affecter(H, b) {
  const R = etatHote(H), e = idx(b), k = R.arrivee[e]++;
  b.rvGardien = k % 3 === 0;
  b.rvCouloir = b.rvGardien ? null : COULOIRS[R.coureurs[e]++ % COULOIRS.length];
  b.rvEtape = 0; b.rvMilieu = false; b.rvAttente = b.attenteJusqua; b.rvReculT = 0;
}

const hote = {
  // Avant le message « debut » : état neuf et rôles des bots (dans l'ordre de leur numéro)
  preparer(H) {
    H.reveillon = null;
    etatHote(H);
    const bots = [...H.joueurs.values()].filter(j => j.bot).sort((a, b) => (a.n || 0) - (b.n || 0));
    for (const b of bots) affecter(H, b);
  },

  // Chaque image : qui est au pied de l'Horloge ? (compté toutes les 0,25 s, le temps s'accumule)
  tick(H, dt) {
    if (H.fini || !Array.isArray(H.scores) || !H.joueurs) return;
    const ho = horlogeDe(H.monde);
    if (!ho) return;
    const R = etatHote(H);
    R.acc += Math.max(0, +dt || 0);
    if (R.acc < PAS) return;
    const pas = Math.min(R.acc, 1); R.acc = 0;
    const t = +H.temps || 0, r = rayonDe(ho), n = [0, 0, 0];
    for (const j of H.joueurs.values()) {
      if (!j || !j.vivant || j.mannequin || (j.equipe !== 1 && j.equipe !== 2)) continue;
      if (t < (j.attenteJusqua || 0)) continue;                                   // attend encore sa réapparition
      if (!(Math.hypot(j.x - ho.x, j.z - ho.z) <= r)) continue;                   // (une position NaN ne compte pas)
      if (Number.isFinite(ho.y) && !(Math.abs(j.y - ho.y) < HAUTEUR_MAX)) continue;
      n[j.equipe]++;
    }
    const h = n[1] && n[2] ? 3 : n[1] ? 1 : n[2] ? 2 : 0;
    if (h !== R.h) { R.h = h; R.k = 0; return; }                                 // l'Horloge change de mains : on recommence
    if (h !== 1 && h !== 2) return;
    R.k += pas;
    if (R.k < TENIR) return;
    R.k -= TENIR;
    H.scores[h] = (H.scores[h] | 0) + (t >= dureeDe(H.regles) - DERNIERE ? 2 : 1); // 23 h 59 : compte double
    const but = H.objectif > 0 ? H.objectif : REGLES.objectifEquipe;
    // 100 points, ou n'importe quel point pendant le point en or : l'équipe gagne (le message « mode » part tout seul)
    if ((H.scores[h] >= but || H.prolongation) && typeof H.finirEquipes === 'function') H.finirEquipes(h);
  },

  // Où va le bot (toutes les 2 à 3 s) : { x, z, y } ; null = le comportement normal du socle
  botObjectif(H, b) {
    const M = H.monde, obj = (M && M.objectifs) || {}, ho = horlogeDe(M);
    if (!ho || !b) return null;
    const R = etatHote(H);
    if (b.rvGardien === undefined) affecter(H, b); // (un bot arrivé en cours de partie, ou appel d'avant preparer)
    if (b.attenteJusqua !== b.rvAttente) { b.rvAttente = b.attenteJusqua; b.rvEtape = 0; b.rvMilieu = false; b.rvReculT = 0; } // réapparu : on recommence
    const e = idx(b), moi = e + 1, eux = 2 - e;
    const t = +H.temps || 0, n = b.n | 0;
    // 1. blessé : il recule vers l'entrée de son fort (15 s au plus)
    if ((b.pv ?? 100) < PV_RECUL) {
      if (!b.rvReculT) b.rvReculT = t || 0.001;
      const abri = xz(obj.entrees && obj.entrees[e]) || xz(obj.forts && obj.forts[e]);
      if (abri && t - b.rvReculT < RECUL_MAX) return abri;
    } else b.rvReculT = 0;
    const postes = postesDe(R, ho);
    const poste = () => postes[(Math.floor(t / ROTATION_POSTES) + n) % postes.length];
    // 2. gardien, Horloge aux ennemis ou disputée, dernière minute, point en or : un poste au pied de l'Horloge
    const derniere = t >= dureeDe(H.regles) - DERNIERE || !!H.prolongation;
    if (b.rvGardien || R.h === eux || R.h === 3 || derniere) return poste();
    // 3 et 4. coureur : les points de son couloir depuis son fort, jusqu'au milieu (x = 0) ; ensuite, si son équipe
    // tient l'Horloge, il garde le milieu de son couloir, sinon il va à un poste de l'Horloge
    const C = couloirsDe(R, obj);
    const cl = C[b.rvCouloir] || C.centre || Object.values(C)[0];
    if (!cl) return poste();
    const { liste, milieu } = cl[e];
    if (!b.rvMilieu) {
      while (b.rvEtape < milieu) {
        const p = liste[b.rvEtape], s = liste[b.rvEtape + 1];
        if (dist(b, p) < ATTEINT || dist(b, s) < dist(p, s) - 2) b.rvEtape++; // (point atteint, ou déjà dépassé)
        else break;
      }
      if (b.rvEtape >= milieu && dist(b, liste[milieu]) < ATTEINT) b.rvMilieu = true;
    }
    if (b.rvMilieu) return R.h === moi ? liste[milieu] : poste();
    return liste[Math.min(b.rvEtape, milieu)];
  },

  // Petit état public (moins de 40 octets, sans position) : qui tient l'Horloge, secondes tenues (0 à 3), compte double
  public(H) {
    const R = etatHote(H), t = +H.temps || 0, tenue = R.h === 1 || R.h === 2;
    return { h: R.h, k: tenue ? Math.min(3, Math.floor(R.k)) : 0, x2: t >= dureeDe(H.regles) - DERNIERE ? 1 : 0 };
  },
};

// =====================================================================================================
// ---------- Côté joueur ----------
// =====================================================================================================
// État du joueur (dans ctx.etat.reveillon) : dernier état reçu (h, k, x2), dernière minute annoncée, dernier chiffre
// du décompte, paliers de points déjà fêtés, file de fusées, fin (gagnant, à minuit ?), annonces déjà faites.
function etatNeuf(E, m) {
  const s = scoresDe(m && m.scores) || [0, 0];
  return {
    h: 0, k: 0, x2: false,
    minute: Math.ceil(dureeDe(E && E.regles) / 60), chiffre: 0, annonceT: -1e9,
    paliers: [Math.floor(s[0] / 10), Math.floor(s[1] / 10)],
    fusees: [], gagnant: null, aMinuit: false, finRecue: false, finJouee: false, prolDite: false,
    anneau: '', erreurs: {},
  };
}
function etatClient(ctx) {
  const E = ctx && ctx.etat;
  if (!E) return null;
  return E.reveillon || (E.reveillon = etatNeuf(E, null));
}
const dire = (ctx, texte, duree, couleur) => { if (typeof ctx.annonce === 'function') ctx.annonce(texte, duree, couleur); };
const jouer = (ctx, nom, vol = 1) => { if (typeof ctx.son === 'function') ctx.son(nom, vol); };

// Appelle une méthode de DESSIN de la carte (reglerHorloge, couleurAnneau) : rien si elle manque ; si elle plante, une
// seule ligne en console et le reste du mode continue (sinon tout maj s'arrêterait à chaque image)
function appelCarte(ctx, R, nom, ...args) {
  const M = ctx.monde, f = M && M[nom];
  if (typeof f !== 'function') return;
  try { f.apply(M, args); } catch (e) {
    if (!R.erreurs[nom]) { R.erreurs[nom] = true; console.warn(`[mode reveillon] carte.${nom} a planté (la partie continue) :`, e); }
  }
}

// Le bandeau du haut (#infoZone) : le socle le réécrit à chaque image (majZone, juste avant maj) ; on lui ajoute
// « · 🕛 Vingt-Sept ●●○○ ×2 ». Un seul <span>, en textContent (jamais de HTML).
function majBandeau(R, noms, coul) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('infoZone');
  if (!el) return;
  let s = el.querySelector('.hud-reveillon');
  if (!s) { s = document.createElement('span'); s.className = 'hud-reveillon'; s.style.fontWeight = '800'; el.appendChild(s); }
  const x2 = R.x2 ? ' ×2' : '';
  let texte, c;
  if (R.h === 1 || R.h === 2) {
    const pleins = Math.min(4, (R.k | 0) + 1); // 1 rond par seconde tenue : ●○○○ → ●●●● → point
    texte = ` · 🕛 ${noms[R.h - 1]} ${'●'.repeat(pleins)}${'○'.repeat(4 - pleins)}${x2}`; c = R.h === 1 ? coul[0] : coul[1];
  } else if (R.h === 3) { texte = ` · 🕛 disputée !${x2}`; c = DISPUTEE; }
  else { texte = ` · 🕛 libre${x2}`; c = LIBRE; }
  if (s.textContent !== texte) s.textContent = texte;
  s.style.color = c;
}
function retirerBandeau() {
  if (typeof document === 'undefined') return;
  const s = document.querySelector('#infoZone .hud-reveillon');
  if (s) s.remove();
}

// ---------- Fusées (des particules du jeu : ni moteur de feux, ni shader) ----------
// Une fusée = { t (départ, en temps de partie), x, z, y0 (départ), y1 (éclat), c1, c2 } ; lancée sur etat.temps, jamais
// avec setTimeout (une fusée en attente disparaît avec ctx.etat.reveillon)
function programmerFusee(R, f) { if (R.fusees.length < FUSEES_MAX) R.fusees.push({ ...f, partie: false }); }
const hasardEntre = (a, b) => a + Math.random() * (b - a); // (dessin seulement : rien à voir avec la partie)
function fuseeHorloge(ho, t, c1, c2) {
  const sol = Number.isFinite(ho.y) ? ho.y : 3;
  return { t, x: ho.x + hasardEntre(-3, 3), z: ho.z + hasardEntre(-3, 3), y0: sol + 19.5, y1: sol + hasardEntre(32, 38), c1, c2 };
}
function fuseeFort(fort, sol, t, c1) {
  return { t, x: fort.x + hasardEntre(-4, 4), z: fort.z + hasardEntre(-6, 6), y0: sol + 3, y1: sol + hasardEntre(21, 26), c1, c2: OR };
}
function volumeA(ctx, f) {
  const moi = ctx.etat && ctx.etat.moi;
  if (!moi || !Number.isFinite(moi.x) || !Number.isFinite(moi.z)) return 0.6;
  return Math.max(0.25, Math.min(1, 1 - Math.hypot(moi.x - f.x, moi.z - f.z) / 220));
}
// 12 étincelles qui montent (plus ou moins vite : une traînée), de y0 jusqu'à l'éclat
function monter(ctx, f) {
  const P = ctx.particules;
  if (!P || typeof P.ajouter !== 'function') return;
  const v = (f.y1 - f.y0) / MONTEE;
  for (let i = 0; i < 12; i++) {
    P.ajouter({ x: f.x + hasardEntre(-0.15, 0.15), y: f.y0, z: f.z + hasardEntre(-0.15, 0.15), vy: v * (0.55 + 0.45 * i / 11),
      couleur: i % 3 ? '#ffe7a8' : f.c1, forme: 3, taille: 0.45, tailleFin: 0.08, vie: MONTEE, additif: true });
  }
}
// L'éclat : 30 particules en qualité basse, 60 sinon (si le tampon est plein, le jeu les ignore)
function eclater(ctx, f) {
  const P = ctx.particules;
  if (!P || typeof P.ajouter !== 'function') return;
  const n = ctx.monde && ctx.monde.qualiteRendu === 'basse' ? 30 : 60;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, c = Math.random() * 2 - 1, s = Math.sqrt(1 - c * c), v = 7 + Math.random() * 3;
    P.ajouter({ x: f.x, y: f.y1, z: f.z, vx: Math.cos(a) * s * v, vy: c * v, vz: Math.sin(a) * s * v,
      couleur: i % 5 === 0 ? BLANC : i % 2 ? f.c1 : f.c2, forme: 2, taille: 0.6, tailleFin: 0.1, vie: 1.4, additif: true, gravite: 3, frein: 1.2 });
  }
}
function majFusees(ctx, R, temps) {
  for (let i = R.fusees.length - 1; i >= 0; i--) {
    const f = R.fusees[i];
    if (f.t - temps > 15) f.t = temps; // (le chrono a reculé : la fusée part quand même)
    if (temps < f.t) continue;
    if (!f.partie) { f.partie = true; monter(ctx, f); jouer(ctx, 'feu_depart', 0.8 * volumeA(ctx, f)); }
    if (temps >= f.t + MONTEE) { eclater(ctx, f); jouer(ctx, 'feu_boum', 0.5 * volumeA(ctx, f)); R.fusees.splice(i, 1); }
  }
}

const client = {
  // Début de partie (peut être appelé deux fois) : état neuf
  debut(ctx, m) {
    const E = ctx && ctx.etat;
    if (!E) return;
    E.reveillon = etatNeuf(E, m);
  },

  // Message « mode » de l'hôte : { scores, fin, prolongation, p: { h, k, x2 } } (l'état du mode est dans m.p)
  message(ctx, m) {
    const E = ctx && ctx.etat, R = etatClient(ctx);
    if (!E || !R || !m) return;
    const temps = +E.temps || 0, regles = E.regles || REGLES, coul = couleursDe(regles), noms = nomsDe(regles);
    const p = m.p && typeof m.p === 'object' ? m.p : null;
    if (p) {
      const h = p.h === 1 || p.h === 2 || p.h === 3 ? p.h : 0;
      R.k = Math.max(0, Math.min(3, p.k | 0)); R.x2 = !!p.x2;
      if (h !== R.h) {
        R.h = h;
        // une équipe prend l'Horloge : annonce à sa couleur + 1 fusée au-dessus de l'Horloge (au plus toutes les 6 s)
        if ((h === 1 || h === 2) && !E.fini && temps - R.annonceT >= ANNONCE_PRISE) {
          R.annonceT = temps;
          dire(ctx, `🕛 Les ${noms[h - 1]} prennent l'Horloge !`, 2.5, coul[h - 1]);
          const ho = horlogeDe(ctx.monde);
          if (ho) programmerFusee(R, fuseeHorloge(ho, temps, coul[h - 1], OR));
        }
      }
    }
    // minuit, égalité : le point en or de CE mode (remplace l'annonce du socle, arrivée juste avant)
    if (m.prolongation && !R.prolDite && !E.fini) {
      R.prolDite = true;
      dire(ctx, '⚖️ Minuit, égalité ! Point en or : prochaine élimination OU prochain point de l\'Horloge', 3.5, OR);
    }
  },

  // Chaque image (après le bandeau du socle) : aiguilles, anneau, bandeau, annonces des minutes, décompte, fusées
  maj(ctx, dt) {
    const E = ctx && ctx.etat, R = etatClient(ctx);
    if (!E || !R) return;
    const regles = E.regles || REGLES, coul = couleursDe(regles), noms = nomsDe(regles), duree = dureeDe(regles);
    const temps = +E.temps || 0, ME = E.modeEtat || {}, prol = !!ME.prolongation, fini = !!E.fini;
    const reste = Math.max(0, duree - temps); // secondes avant minuit (0 pendant le point en or : l'Horloge reste à minuit)
    const ho = horlogeDe(ctx.monde);
    // 1. les aiguilles = le chrono (23 h 53 → minuit)
    appelCarte(ctx, R, 'reglerHorloge', reste);
    // 2. l'anneau au sol : libre (gris), tenu (couleur de l'équipe), disputé (rouge qui clignote)
    let hex = LIBRE, op = 0.45;
    if (R.h === 1 || R.h === 2) { hex = coul[R.h - 1]; op = 0.8; }
    else if (R.h === 3) { hex = DISPUTEE; op = Math.sin(temps * 12) > 0 ? 0.9 : 0.35; }
    const cle = hex + '|' + op;
    if (cle !== R.anneau) { R.anneau = cle; appelCarte(ctx, R, 'couleurAnneau', hex, op); }
    // 3. le bandeau
    majBandeau(R, noms, coul);
    // 4. « 🔔 23 h 54 » … « 23 h 59 », puis le décompte 10 → 1 (pas pendant le point en or, ni après la fin)
    if (!fini && !prol) {
      const minute = Math.ceil(reste / 60);
      if (minute < R.minute) {
        R.minute = minute;
        if (reste > 10 && minute >= 1) dire(ctx, `🔔 23 h ${60 - minute}${minute === 1 ? ' : l\'Horloge compte double !' : ''}`, 2.5, OR);
      }
      const chiffre = Math.ceil(reste);
      if (chiffre >= 1 && chiffre <= 10 && chiffre !== R.chiffre) { R.chiffre = chiffre; dire(ctx, String(chiffre), 0.9, OR); jouer(ctx, 'compte_tic'); }
    }
    // 5. chaque dizaine de points d'une équipe : 3 fusées au-dessus de son fort
    const s = scoresDe(ME.scores);
    if (s) for (let e = 0; e < 2; e++) {
      const palier = Math.floor(s[e] / 10);
      if (palier > R.paliers[e] && !fini) {
        const obj = (ctx.monde && ctx.monde.objectifs) || {}, fort = xz(obj.forts && obj.forts[e]) || { x: e ? 62 : -62, z: 0 };
        const sol = ho && Number.isFinite(ho.y) ? ho.y : 3;
        for (let i = 0; i < 3; i++) programmerFusee(R, fuseeFort(fort, sol, temps + i * 0.45, coul[e]));
      }
      R.paliers[e] = palier;
    }
    // 6. la fin (etat.fini passe à vrai ; maj continue après) : 6 fusées sur 3 s au-dessus de l'Horloge
    if (fini && !R.finJouee) {
      R.finJouee = true;
      const aMinuit = R.finRecue ? R.aMinuit : !prol && temps >= duree - 0.5;
      const g = R.finRecue ? R.gagnant : null;
      const teintes = g === 1 || g === 2 ? [coul[g - 1]] : [coul[0], coul[1]];
      if (ho) for (let i = 0; i < 6; i++) programmerFusee(R, fuseeHorloge(ho, temps + 0.3 + i * 0.5, teintes[i % teintes.length], i % 2 ? OR : BLANC));
      if (aMinuit) { if (typeof ctx.banniere === 'function') ctx.banniere('🎆 MINUIT !', 'Bonne année 2027 !'); jouer(ctx, 'bonne_annee'); }
      else jouer(ctx, 'cotillon');
    }
    // 7. les fusées en attente
    majFusees(ctx, R, temps);
  },

  // Mini-carte et grande carte : les 2 forts à leurs couleurs, le cercle de l'Horloge à la couleur de qui la tient
  dessinerCarte(ctx, g, px) {
    const ho = horlogeDe(ctx && ctx.monde);
    if (!ho || !g || typeof px !== 'function') return;
    const E = ctx.etat || {}, obj = ctx.monde.objectifs || {};
    const coul = couleursDe(E.regles || REGLES);
    const P = (x, z) => { const q = px(x, z); return Array.isArray(q) ? q : [q.x, q.y]; };
    const [x0] = P(0, 0), [x1] = P(10, 0), ech = Math.abs(x1 - x0) / 10; // pixels par mètre
    g.save();
    for (let e = 0; e < 2; e++) {
      const f = xz(obj.forts && obj.forts[e]) || { x: e ? 62 : -62, z: 0 }, [x, y] = P(f.x, f.z);
      g.fillStyle = rgba(coul[e], 0.22); g.strokeStyle = rgba(coul[e], 0.9); g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, Math.max(5, 9 * ech), 0, Math.PI * 2); g.fill(); g.stroke();
    }
    const R = E.reveillon, pe = E.modeEtat && E.modeEtat.p;
    const h = R ? R.h : pe && (pe.h === 1 || pe.h === 2 || pe.h === 3) ? pe.h : 0;
    const c = h === 1 || h === 2 ? coul[h - 1] : h === 3 ? DISPUTEE : LIBRE;
    const [hx, hy] = P(ho.x, ho.z), rr = Math.max(5, rayonDe(ho) * ech);
    g.fillStyle = rgba(c, h ? 0.35 : 0.18); g.strokeStyle = rgba(c, 0.95); g.lineWidth = Math.max(2, ech * 0.8);
    g.beginPath(); g.arc(hx, hy, rr, 0, Math.PI * 2); g.fill(); g.stroke();
    // deux aiguilles (minuit moins quelques minutes) : on reconnaît l'Horloge
    g.lineCap = 'round'; g.lineWidth = Math.max(1.5, rr * 0.12);
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx, hy - rr * 0.6); g.moveTo(hx, hy); g.lineTo(hx - rr * 0.35, hy - rr * 0.35); g.stroke();
    g.restore();
  },

  // Phrase de fin (et on note le gagnant pour le feu de la fin)
  texteFin(ctx, m) {
    const E = ctx && ctx.etat, R = etatClient(ctx);
    const regles = (E && E.regles) || REGLES, noms = nomsDe(regles), duree = dureeDe(regles);
    const temps = E ? +E.temps || 0 : 0, prol = !!(E && E.modeEtat && E.modeEtat.prolongation);
    const aMinuit = !prol && temps >= duree - 0.5; // « MINUIT ! » seulement pour une fin à minuit pile (pas après le point en or)
    const s = scoresDe(m && m.scores);
    const nul = !m || !!m.nul || !(m.equipe === 1 || m.equipe === 2);
    if (R) { R.finRecue = true; R.gagnant = nul ? 0 : m.equipe; R.aMinuit = aMinuit; }
    if (nul) return s ? `Match nul, ${s[0]} à ${s[1]} : les deux années trinquent ensemble !` : 'Match nul : les deux années trinquent ensemble !';
    const e = m.equipe - 1, score = s ? ` ${s[e]} à ${s[1 - e]}` : '';
    const suite = e === 1 ? 'bonne année 2027 !' : '2026 refuse de partir !';
    if (prol) return `Point en or ! Les ${noms[e]} gagnent${score} : ${suite}`;
    if (aMinuit) return `Minuit pile ! Les ${noms[e]} gagnent${score} : ${suite}`;
    return e === 1 ? `Les ${noms[e]} gagnent${score} avant minuit : 2027 arrive en avance !` : `Les ${noms[e]} gagnent${score} : ${suite}`;
  },

  // Fin de partie (retour au salon) : on oublie l'état du joueur (les objets 3D appartiennent à la carte)
  nettoyer(ctx) {
    if (ctx && ctx.etat) ctx.etat.reveillon = null;
    retirerBandeau();
  },
};

export default {
  id: 'reveillon',
  pret: true,
  regles: REGLES,
  hote,
  client,
};
