// Registre des cartes : l'île de la saison + une carte par mode (plan docs/PLAN-MODES-ET-CARTES.md § 4.3 et § 4.4).
//
// ===================================== CONTRAT D'UNE CARTE =====================================
// Une carte est une SOUS-CLASSE de Monde, dans son fichier js/carte_<id>.js (à plat dans js/, jamais en sous-dossier).
// Elle est fabriquée à l'identique chez l'hôte et chez chaque invité à partir de SA graine fixe : aucune géométrie ne
// passe sur le réseau. La graine tirée à chaque partie ne sert qu'au butin, aux apparitions, à la zone, au dirigeable.
//
//   import { Monde } from './monde.js';
//   import * as O from './carte_outils.js';
//   const FORME = { demi: 110 };            // ignoré avant le lot L6 (monde paramétrable)
//   class CarteGivre extends Monde {
//     constructor(g) { super(g, FORME); O.finirCarte(this, { /* champs de carte, voir plus bas */ }); }
//     genererTerrain() { O.terrainDepuis(this, (x, z) => /* hauteur en mètres */ 3); /* + montagne, zones */ }
//     creuserRiviere() {} creuserLac() {} genererRoutes() {} genererSecrets() {}
//     genererLieux() { /* lieux, maisons (force:true), boîtes */ }
//     genererArbresRochers() { /* O.arbre(...), O.rocher(...), coffres */ }
//     genererPointsButin() { /* pointsButin, avec { fixe:{objet,rarete}, retour } pour les râteliers */ }
//     genererBonus() { this.trampolines = [/* champignons */]; this.sources = []; }
//     biome(x, z) { return 'neige'; }       // sert aussi aux bruits de pas ; 'glace' = on glisse
//     couleurSol(x, z, h, n, c) { /* … */ } poidsSol(x, z, h, w) { /* … */ }
//   }
//   export default { id: 'givre', nom: 'Hameau des Sapins-Givrés', version: 1, graine: 251224, pret: true, Classe: CarteGivre };
//
// Le constructeur de Monde appelle, dans cet ordre et par « this. » : genererTerrain, creuserRiviere, creuserLac,
// genererLieux, genererRoutes, calculerHMax, construireMaison (pour chaque maison), genererSecrets,
// genererArbresRochers, genererPointsButin, genererBonus ; puis il pose chaque point de butin sur ce qu'il y a dessous.
//
// Règles :
// - JAMAIS de champ de classe (« x = … » dans le corps de la classe) : il serait posé juste APRÈS la fabrication et
//   effacerait son travail. Les champs de carte se posent dans le constructeur APRÈS super(...), avec O.finirCarte.
// - Hasard : seulement this.rng ou hasard(this.graine + k). Interdits pendant la fabrication : Math.random, Date,
//   la qualité graphique, et tout ce qui dépend des modèles chargés. Les modèles (poserDecor) changent seulement le
//   DESSIN, jamais les collisions ni les positions. Maisons : O.maison (force:true, SANS modèle).
// - Toujours this.N et this.DEMI (jamais 417 ou 520 écrits en dur) : pas = 2 * this.DEMI / (this.N - 1) = O.pas(this).
// - Définir montagne, montagnes, zoneNeige, zoneDesert dans genererTerrain (O.terrainDepuis les pose, neutres par défaut).
// - Sol jouable entre 2 et 40 m ; eau à 0 m ou moins. Bords : collines ou murs invisibles (O.murCercle, O.invisible).
// - Champs de carte (valeur par défaut = comportement de l'île) :
//     carte          identifiant (posé par preparerMonde)                                  'ile'
//     rayonJeu       demi-côté de la zone jouable, centrée sur (0, 0)                      DEMI
//     apparition     'dirigeable' ou 'sol'                                                 'dirigeable'
//     apparitions    { libre:[{x,z,ry}], equipes:[[…],[…]] }                               null
//     zoneCarte      null (plan normal adapté à rayonJeu), {type:'aucune'}, {type:'fixe',x,z,r}  null
//     nav            graphe de chemins { noeuds:[[x,z]], liens:[[a,b]], sauts:[[a,b]] }    null
//     objectifs      points du mode : cadeau, mannequins, pointsBots, socles, refuges…      {}
//                    objectifs.autels [{x,z}] : places EXACTES des autels d'esprits (voir plus bas)
//     centreEsprits  autour de quel point poser les autels (si pas d'objectifs.autels)     null
//     mer, ilesLointaines   dessiner la mer / les îles au loin                             true
//     vueAccueil     caméra de l'accueil {r, h}                                            {r:330, h:120}
//     ambiance       { nuit: 0..1 } (soir figé)                                            {}
//     yVide          hauteur sous laquelle on est « tombé »                                -30
//     formesObjets   pour le déguisement (L7)                                              null
// - Budget téléphone (qualité basse) : sur la grille de l'île, pas plus lourd que l'île ; après L6 : fabrication en
//   moins de 0,25 s sur le PC, moins de 80 000 triangles, moins de 120 objets dessinés, moins de 4 000 boîtes solides.
//   Une carte hors budget reste pret:false. Tout se vérifie dans outils/test_cartes.html.
// - pret:true seulement quand TOUS ses tests sont faits pour de vrai. Une carte dont les vrais tests demandent le lot
//   L1 (bots qui la parcourent, autels posés, mode joué) reste pret:false jusqu'à ces tests (case « tester aussi les
//   cartes pas prêtes » de outils/test_cartes.html pour la vérifier quand même).
//
// ---------- Ce que le lot L1 (branchement dans hote.js / jeu.js) doit faire avec ces champs ----------
// - AUTELS : si monde.objectifs.autels existe, poser UN autel exactement sur chaque point, et pas plus (le nombre
//   d'esprits des règles du mode est alors ignoré) ; sinon, comme avant, autour de monde.centreEsprits.
//   (Tirés autour du centre, les 4 autels du Camp tombaient en moyenne à 26 m de leurs socles, jusqu'à 59 m.)
// - APPARITIONS : une place par joueur. S'il y a plus de joueurs que de places, reprendre les places dans l'ordre en
//   décalant de 1,5 m (en cercle autour de la place déjà prise), jamais deux joueurs au même endroit.
// - CHAMPIGNONS ET BOTS : quand chemin() renvoie saut:true et que le bot est sur un champignon, il rebondit comme le
//   joueur dans jeu.js (à moins de 1,25 m du champignon, pieds entre t.y - 0,6 et t.y + 1,25, vy <= 0,5 → vy = 24,
//   y = t.y + 1,26, sans dégâts de chute à l'arrivée). Aujourd'hui les bots ne rebondissent jamais (saut normal vy 9 :
//   1,6 m) : en attendant, un lien « saut » coûte 1000 m de plus dans le graphe (O.COUT_SAUT_SANS_REBOND), les bots ne
//   le prennent que s'il n'y a pas d'autre chemin. Quand le rebond est écrit : appeler O.reglerCoutSaut(8) une fois.
// - chemin(m, x, z, dx, dz, y, dy) : donner y et dy (hauteurs du bot et de la cible) ; une cible à moins de 4 m à plat
//   mais à 2 m ou plus au-dessus ou en dessous passe par le graphe (pas « tout droit »).
// ================================================================================================
import { Monde } from './monde.js';
import { GRAINE_ILE } from './saison.js';
import { INTEGRATION } from './modeles.js';
// (Noël fini : le Hameau des Sapins-Givrés, js/carte_givre.js, n'est plus importé ici. Il reste dans le dossier pour l'an
// prochain, mais ne part pas avec le jeu, comme js/noel*.js. Pour le rebrancher : l'import et « givre » dans CARTES.)
import canyon from './carte_canyon.js';
import ilot from './carte_ilot.js';
import tourbillon from './carte_tourbillon.js';
import gorges from './carte_gorges.js';
import lune from './carte_lune.js';
import camp from './carte_camp.js';
import boomerang from './carte_boomerang.js';
import gare from './carte_gare.js';
import labo from './carte_labo.js';
import chateaux from './carte_chateaux.js';
import vergers from './carte_vergers.js';
import ring from './carte_ring.js';
import manoir from './carte_manoir.js';
import nuages from './carte_nuages.js';
import foire from './carte_foire.js';
// Nouvel An : la Place de la Grande Horloge, carte du mode 🕛 2026 contre 2027 (copie du Hameau, sans le lot de Noël)
import horloge from './carte_horloge.js';

// Augmenté à CHAQUE publication qui change une carte prête, une règle de mode, ou qui rend une carte ou un mode prêt.
// L'hôte et les invités doivent avoir le même (sinon refus avec le bon message : voir le plan § 4.8).
// (2 : la Place de la Grande Horloge et le mode 2026 contre 2027, Nouvel An 2027)
export const VERSION_CONTENU = 2;

// L'île de la saison : la classe Monde elle-même, inchangée
const ILE = { id: 'ile', nom: 'Île du Grand Réveil', version: 1, graine: GRAINE_ILE, pret: true, Classe: Monde };

export const CARTES = { ile: ILE, canyon, ilot, tourbillon, gorges, lune, camp, boomerang, gare, labo, chateaux, vergers, ring, manoir, nuages, foire, horloge };
export const IDS_CARTES = Object.keys(CARTES);

// Une fiche n'est prête que si elle est complète (sinon : message en console, et la carte retombe sur l'île)
const PRETES = new Set();
for (const [id, f] of Object.entries(CARTES)) {
  if (!f || f.id !== id) { console.warn(`[cartes] la fiche « ${id} » doit avoir id: '${id}'`); continue; }
  if (f.pret !== true) continue;
  const manque = [];
  if (typeof f.Classe !== 'function') manque.push('Classe');
  if (!Number.isInteger(f.graine)) manque.push('graine');
  if (!Number.isInteger(f.version)) manque.push('version');
  if (typeof f.nom !== 'string' || !f.nom) manque.push('nom');
  if (manque.length) { console.warn(`[cartes] « ${id} » est marquée prête mais il manque : ${manque.join(', ')} (elle retombe sur l'île)`); continue; }
  PRETES.add(id);
}

export const cartePrete = id => PRETES.has(id);
// La fiche de la carte, ou celle de l'île si la carte est absente ou pas prête
export const ficheCarte = id => (PRETES.has(id) ? CARTES[id] : ILE);

// ---------- Empreinte d'une carte ----------
// FNV-1a sur 32 bits (en hexadécimal), INDÉPENDANTE DE L'ORDRE (somme et ou-exclusif des empreintes de chaque élément),
// au centimètre près, sur : l'identifiant, N, DEMI, le relief (1 point sur 4), les boîtes de collision de m.cellules
// (chacune une fois, cylindres et rampes compris), les coffres, les points de butin, les arbres, les rochers, les
// champignons et fontaines, les apparitions, le graphe des bots, le nombre de maisons du manifeste, et (pour une carte
// finie par O.finirCarte, donc PAS pour l'île, dont l'empreinte ne change pas) rayonJeu, apparition, zoneCarte,
// centreEsprits et objectifs.
// Elle ne lit PAS m.C (boîtes de DESSIN, qui changent selon les modèles chargés et la qualité graphique).
// À calculer sur une carte neuve (juste fabriquée) : l'hôte l'envoie dans 'debut', l'invité compare la sienne.
const FNV = 0x811c9dc5, FNV_MULT = 0x01000193;
function fnv(texte, h = FNV) {
  for (let i = 0; i < texte.length; i++) { h ^= texte.charCodeAt(i); h = Math.imul(h, FNV_MULT); }
  return h >>> 0;
}
const cm = v => (typeof v === 'number' ? (Number.isFinite(v) ? Math.round(v * 100) : String(v)) : v === undefined || v === null ? '' : String(v));
// Texte stable d'une valeur (clés triées, nombres au centimètre), pour les champs de carte
function canon(v, prof = 0) {
  if (prof > 6) return '…';
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(cm(v));
  if (typeof v === 'boolean') return v ? 'v' : 'f';
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(x => canon(x, prof + 1)).join(',') + ']';
  if (typeof v === 'object') return '{' + Object.keys(v).sort().map(k => k + ':' + canon(v[k], prof + 1)).join(',') + '}';
  return '';
}

export function signatureCarte(m) {
  let somme = 0, ou = 0, n = 0;
  const ajouter = texte => { const h = fnv(texte); somme = (somme + h) >>> 0; ou = (ou ^ h) >>> 0; n++; };
  ajouter('carte|' + (m.carte || 'ile'));
  ajouter('grille|' + m.N + '|' + cm(m.DEMI));
  // relief : 1 point sur 4, au centimètre (une seule empreinte, dans l'ordre de la grille)
  let hH = FNV;
  for (let k = 0; k < m.H.length; k += 4) {
    const v = Math.round(m.H[k] * 100) | 0;
    for (let o = 0; o < 32; o += 8) { hH ^= (v >>> o) & 255; hH = Math.imul(hH, FNV_MULT); }
  }
  ajouter('relief|' + (hH >>> 0));
  // boîtes de collision (une boîte qui touche plusieurs cases de la grille n'est comptée qu'une fois)
  const vues = new Set();
  for (const liste of m.cellules.values()) for (const b of liste) {
    if (vues.has(b)) continue;
    vues.add(b);
    if (b.cyl) ajouter(`cyl|${cm(b.cx)}|${cm(b.cz)}|${cm(b.r)}|${cm(b.minY)}|${cm(b.maxY)}|${b.solide ? 1 : 0}|${b.type || ''}`);
    else ajouter(`boite|${cm(b.minX)}|${cm(b.minY)}|${cm(b.minZ)}|${cm(b.maxX)}|${cm(b.maxY)}|${cm(b.maxZ)}|${b.solide ? 1 : 0}|${b.type || ''}`
      + (b.rampe ? `|rampe|${cm(b.rampe.A)}|${Math.round(b.rampe.gx * 1e4)}|${Math.round(b.rampe.gz * 1e4)}` : ''));
  }
  for (const c of m.coffres || []) ajouter(`coffre|${cm(c.x)}|${cm(c.y)}|${cm(c.z)}|${c.dore ? 1 : 0}|${c.secret ? 1 : 0}`);
  for (const p of m.pointsButin || []) ajouter(`butin|${cm(p.x)}|${cm(p.y)}|${cm(p.z)}|${p.bonus ? 1 : 0}|${p.fixe ? p.fixe.objet + ':' + (p.fixe.rarete ?? 0) : ''}|${cm(p.retour)}`);
  for (const a of m.arbres || []) ajouter(`arbre|${a.id}|${cm(a.x)}|${cm(a.y)}|${cm(a.z)}|${a.espece}|${cm(a.s)}`);
  for (const r of m.rochers || []) ajouter(`rocher|${r.id}|${cm(r.x)}|${cm(r.y)}|${cm(r.z)}|${cm(r.s)}`);
  for (const t of m.trampolines || []) ajouter(`champignon|${cm(t.x)}|${cm(t.y)}|${cm(t.z)}`);
  for (const s of m.sources || []) ajouter(`fontaine|${cm(s.x)}|${cm(s.y)}|${cm(s.z)}`);
  const ap = m.apparitions;
  if (ap) {
    for (const p of ap.libre || []) ajouter(`apparition|libre|${cm(p.x)}|${cm(p.z)}|${cm(p.ry)}`);
    (ap.equipes || []).forEach((l, e) => { for (const p of l || []) ajouter(`apparition|${e}|${cm(p.x)}|${cm(p.z)}|${cm(p.ry)}`); });
  }
  const nav = m.nav;
  if (nav) {
    (nav.noeuds || []).forEach((p, i) => ajouter(`noeud|${i}|${cm(p[0])}|${cm(p[1])}|${cm(p[2])}`));
    for (const [a, b] of nav.liens || []) ajouter(`lien|${Math.min(a, b)}|${Math.max(a, b)}`);
    for (const [a, b] of nav.sauts || []) ajouter(`saut|${a}|${b}`);
  }
  ajouter('maisons3d|' + INTEGRATION.maisons.length);
  if (m.carteFinie) ajouter('champs|' + canon({ rayonJeu: m.rayonJeu, apparition: m.apparition, zoneCarte: m.zoneCarte, centreEsprits: m.centreEsprits, objectifs: m.objectifs }));
  return fnv(`${somme}|${ou}|${n}`).toString(16).padStart(8, '0');
}
