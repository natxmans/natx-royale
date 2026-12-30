// Mode 🆚 Rouges contre Bleus (id rouges_bleus), sur la carte « Canyon Coupé » (js/carte_canyon.js).
// Lot L3 du plan docs/PLAN-MODES-ET-CARTES.md (§ 2 « Rouges contre Bleus » et § 5 « L3 »).
// Le nom : c'est la demande du propriétaire du jeu (« un red vs blue »), dit en français ; « rouges contre bleus » est un genre de
// jeu (deux équipes de couleur), pas le nom d'un jeu ou d'une marque. S'il préfère un nom à lui (« Duel des Couleurs »…),
// il suffit de changer « nom » plus bas.
//
// Deux équipes face à face, avec réapparition : chaque élimination donne 1 point à son équipe ; 40 points, ou le plus
// de points en 8 minutes (égalité : 1 minute de « point en or », puis match nul). C'est le SOCLE (lot L1 : partage.js,
// hote.js, jeu.js) qui compte les points, fait réapparaître, protège et termine la partie, à partir des règles ci-dessous.
// Ce fichier ajoute seulement ce qui est propre au mode :
//   - hôte  : preparer (un couloir pour chaque bot, 1 bot sur 4 garde sa base ; les 2 autels posés au fond du canyon),
//             botObjectif (où va chaque bot), public (petit état envoyé aux joueurs) ;
//   - joueur : dessinerCarte (les 3 couloirs teintés aux couleurs des équipes, les 2 bases), texteFin.
//
// pret:true depuis le lot L1 (26 déc. 2026) : le jeu connaît les crochets ; parties jouées (15 bots jusqu'à 40 points,
// à deux onglets : même carte et mêmes scores, badge staff de l'hôte vérifié par le serveur). Réservé au staff.
//
// Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js : ici, rien du tout.
// Les points de la carte viennent de monde.objectifs (posés par js/carte_canyon.js) :
//   bases[e] = { equipe, x, z, y, r, coeur }, couloirs.{nord,centre,sud} = points de la Base Rouge à la Base Bleue,
//   gardes[e] = postes des gardiens, raterliers[e] = 3 armes fixes { x, y, z, objet }, autels = 2 points au fond du canyon.
// (e = 0 pour les Rouges = équipe 1, à l'ouest ; e = 1 pour les Bleus = équipe 2, à l'est.)

const REGLES = {
  nom: 'Rouges contre Bleus', icone: '🆚', categorie: 'combat', court: '2 équipes, réapparition',
  regle: 'Deux équipes face à face : chaque élimination donne 1 point. 40 points ou le plus de points en 8 minutes.',
  carte: 'canyon', taille: 1, zone: 'normale',
  equipes: 2, nomsEquipes: ['Rouges', 'Bleus'], couleursEquipes: ['#e8413c', '#3c7be8'],
  bots: 15, botsMax: 19,
  reapparition: true, delaiReapparition: 4, protection: 2,
  objectifEquipe: 40, duree: 480, prolongation: 60,
  construction: false, butin: 'carte', esprits: 2, ravitos: false, cargaison: false,
  depart: [{ objet: 'fusil', rarete: 2 }, { objet: 'pistolet', rarete: 1 }, { objet: 'pansements', qte: 2 }],
  regain: 20, plafondKills: 20,
};

const COULOIRS = ['centre', 'nord', 'sud'];         // donnés à tour de rôle aux attaquants de chaque équipe
const ARMES_RATELIER = ['pompe', 'smg', 'sniper'];
const PV_RECUL = 30;                                // sous 30 PV, le bot recule vers sa base
const ATTEINT = 7;                                  // un point du couloir est « atteint » à moins de 7 m
const DETOUR_RATELIER = 35;                         // un bot qui n'a que son arme de départ va chercher une arme à moins de 35 m

// ---------- Petits outils ----------
const equipeDe = j => (j && j.equipe === 2 ? 1 : 0);
const point = p => ({ x: p.x, z: p.z, y: p.y });
const atteint = (b, p) => Math.hypot(p.x - b.x, p.z - b.z) < ATTEINT && (p.y === undefined || b.y === undefined || Math.abs(p.y - b.y) < 4);
// Scores [Rouges, Bleus] quelle que soit leur forme ([r, b], [_, r, b] ou { 1: r, 2: b }) ; null si inconnus
function scoresDe(v) {
  if (!v || typeof v !== 'object') return null;
  const s = Array.isArray(v) ? (v.length >= 3 ? [v[1], v[2]] : [v[0], v[1]]) : [v[1] ?? v.Rouges, v[2] ?? v.Bleus];
  return s.every(Number.isFinite) ? s : null;
}
// '#e8413c' → 'rgba(232,65,60,0.5)'
function rgba(hex, a) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return Number.isFinite(n) ? `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})` : `rgba(255,255,255,${a})`;
}

// Donne un rôle à un bot : 1 sur 4 garde sa base, les autres reçoivent un couloir à tour de rôle (par équipe)
function affecter(H, b) {
  const c = H.rougesBleus || (H.rougesBleus = { arrivee: [0, 0], attaquants: [0, 0] });
  const e = equipeDe(b), k = c.arrivee[e]++;
  b.rbGarde = k % 4 === 3;
  b.rbCouloir = b.rbGarde ? 'centre' : COULOIRS[c.attaquants[e]++ % COULOIRS.length];
  b.rbEtape = 0;
}

// Une arme de râtelier encore là, à moins de « rayon » mètres, pour un bot qui n'a que son arme de départ.
// Correctif après vérification (L1) : seulement une arme POSÉE par le râtelier (H.butinsPoses, pas une arme jetée à côté),
// pas celle qu'un autre bot est déjà allé chercher, et un bot qui ne l'a pas en 8 s la laisse 15 s (ils se poussaient sur place).
const ESSAI_RATELIER = 8, OUBLI_RATELIER = 15;
function armeDeRatelier(H, b, obj, rayon) {
  if (!b.arme || ARMES_RATELIER.includes(b.arme.objet) || !H.butins || !obj.raterliers) return null;
  const places = obj.raterliers.flat(), temps = H.temps || 0;
  const visees = new Set();
  for (const j of H.joueurs ? H.joueurs.values() : []) if (j !== b && j.bot && j.vivant && j.rbRatelier) visees.add(j.rbRatelier.id);
  let best = null, bd = rayon;
  for (const it of H.butins.values()) {
    if (!ARMES_RATELIER.includes(it.objet) || Math.abs((it.y ?? b.y) - b.y) > 5) continue;
    if (H.butinsPoses && !H.butinsPoses.has(it.id)) continue;
    if (visees.has(it.id) || (b.rbOubli && b.rbOubli.id === it.id && temps < b.rbOubli.jusqua)) continue;
    const d = Math.hypot(it.x - b.x, it.z - b.z);
    if (d < bd && places.some(p => Math.hypot(p.x - it.x, p.z - it.z) < 2.5)) { bd = d; best = it; }
  }
  if (!best) { b.rbRatelier = null; return null; }
  if (!b.rbRatelier || b.rbRatelier.id !== best.id) b.rbRatelier = { id: best.id, depuis: temps };
  else if (temps - b.rbRatelier.depuis > ESSAI_RATELIER) { b.rbOubli = { id: best.id, jusqua: temps + OUBLI_RATELIER }; b.rbRatelier = null; return null; }
  return point(best);
}

export default {
  id: 'rouges_bleus',
  pret: true,
  regles: REGLES,

  hote: {
    // Avant le message « debut » : rôles des bots, et les autels posés au fond du canyon (le socle les a posés autour
    // de centreEsprits ; le plan veut les 2 autels en bas, dans le canyon)
    preparer(H) {
      H.rougesBleus = { arrivee: [0, 0], attaquants: [0, 0] };
      const bots = [...H.joueurs.values()].filter(j => j.bot).sort((a, b) => (a.n || 0) - (b.n || 0));
      for (const b of bots) affecter(H, b);
      const autels = H.monde && H.monde.objectifs && H.monde.objectifs.autels;
      if (autels && Array.isArray(H.sanctuaires)) H.sanctuaires.forEach((sa, i) => { const a = autels[i]; if (a) { sa.x = a.x; sa.y = a.y; sa.z = a.z; } });
    },

    // Où va le bot (toutes les 2 à 3 s) : { x, z, y } ; null = le comportement normal du socle
    botObjectif(H, b) {
      const obj = H.monde && H.monde.objectifs;
      if (!obj || !obj.couloirs || !obj.bases) return null;
      if (b.rbCouloir === undefined) affecter(H, b); // (un bot arrivé en cours de partie, à la place d'un joueur parti)
      const e = equipeDe(b), base = obj.bases[e];
      // 1. blessé : il recule vers sa base
      if ((b.pv ?? 100) < PV_RECUL) return point(base.coeur);
      // 2. il n'a que son arme de départ : il prend une arme d'un râtelier proche
      const arme = armeDeRatelier(H, b, obj, DETOUR_RATELIER);
      if (arme) return arme;
      const temps = H.temps || 0, n = b.n || 0;
      // 3. gardien : un poste de sa base, qui change toutes les 25 s
      if (b.rbGarde) { const postes = obj.gardes[e]; return point(postes[(Math.floor(temps / 25) + n) % postes.length]); }
      // 4. attaquant : les points de son couloir dans l'ordre, jusqu'à la base ennemie
      const c = H.rougesBleus, inverses = c.inverses || (c.inverses = Object.fromEntries(Object.entries(obj.couloirs).map(([k, l]) => [k, l.slice().reverse()])));
      const liste = e === 0 ? obj.couloirs[b.rbCouloir] : inverses[b.rbCouloir]; // (les Bleus partent de l'est)
      if (!liste || !liste.length) return null;
      if (b.rbEtape > 1 && Math.hypot(b.x - base.coeur.x, b.z - base.coeur.z) < 20) b.rbEtape = 0; // réapparu chez lui : on recommence
      while (b.rbEtape < liste.length - 1 && atteint(b, liste[b.rbEtape])) b.rbEtape++;
      // au bout du couloir : il rôde dans la base ennemie (postes des gardiens d'en face)
      if (b.rbEtape >= liste.length - 1 && atteint(b, liste[liste.length - 1])) { const postes = obj.gardes[1 - e]; return point(postes[(Math.floor(temps / 12) + n) % postes.length]); }
      return point(liste[b.rbEtape]);
    },

    // Petit état public (moins de 500 octets) : les scores et le nombre de gardiens par équipe
    public(H) {
      const gardes = [0, 0];
      for (const j of H.joueurs.values()) if (j.bot && j.rbGarde) gardes[equipeDe(j)]++;
      return { scores: scoresDe(H.scores), gardes };
    },
  },

  client: {
    // Mini-carte et grande carte : les 3 couloirs (moitié rouge à l'ouest, moitié bleue à l'est) et les 2 bases
    dessinerCarte(ctx, g, px) {
      const obj = ctx.monde && ctx.monde.objectifs;
      if (!obj || !obj.couloirs || !obj.bases) return;
      const coul = (ctx.etat && ctx.etat.regles && ctx.etat.regles.couleursEquipes) || REGLES.couleursEquipes;
      const [x0] = px(0, 0), [x1] = px(10, 0), ech = Math.abs(x1 - x0) / 10; // pixels par mètre
      g.save();
      g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(2, ech * 3);
      for (const nom of ['nord', 'centre', 'sud']) {
        const L = obj.couloirs[nom] || [];
        for (let i = 2; i < L.length - 1; i++) { // (sans les bouts : le point d'apparition derrière le fortin)
          const p = L[i - 1], q = L[i];
          const morceaux = p.x * q.x < 0 ? (() => { const m = { x: 0, z: p.z + ((q.z - p.z) * p.x) / (p.x - q.x) }; return [[p, m], [m, q]]; })() : [[p, q]];
          for (const [u, v] of morceaux) {
            g.strokeStyle = rgba(coul[u.x + v.x < 0 ? 0 : 1], 0.55);
            const [ax, ay] = px(u.x, u.z), [bx, by] = px(v.x, v.z);
            g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
          }
        }
      }
      for (let e = 0; e < 2; e++) {
        const b = obj.bases[e], [x, y] = px(b.x, b.z);
        g.fillStyle = rgba(coul[e], 0.22); g.strokeStyle = rgba(coul[e], 0.9); g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, Math.max(6, b.r * ech), 0, Math.PI * 2); g.fill(); g.stroke();
      }
      g.restore();
    },

    // Phrase de fin : « Les Bleus gagnent 40 à 33 ! »
    texteFin(ctx, m) {
      const noms = (ctx && ctx.etat && ctx.etat.regles && ctx.etat.regles.nomsEquipes) || REGLES.nomsEquipes;
      const s = scoresDe(m && m.scores);
      if (!m || m.nul) return s ? `Match nul, ${s[0]} à ${s[1]} ! Le canyon reste à tout le monde.` : 'Match nul ! Le canyon reste à tout le monde.';
      const e = m.equipe === 2 ? 1 : 0;
      return s ? `Les ${noms[e]} gagnent ${s[e]} à ${s[1 - e]} !` : `Les ${noms[e]} gagnent !`;
    },
  },
};
