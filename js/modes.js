// Registre des nouveaux modes de jeu (plan docs/PLAN-MODES-ET-CARTES.md § 4.6 et § 4.7).
// Les 10 modes qui existent déjà restent dans js/partage.js ; ici, les 11 nouveaux, un fichier js/mode_<id>.js chacun.
//
// ===================================== CONTRAT D'UN MODE =====================================
//   export default {
//     id: 'flocons', pret: true,
//     regles: { /* voir plus bas */ },
//     hote:   { preparer(H), tick(H, dt), surElimination(H, victime, tueur, arme), apparition(H, j), peutBlesser(H, cible, auteur, arme),
//               victoire(H), botObjectif(H, b), botCible(H, b, j), public(H), action(H, j, m), surDepart(H, j) },
//     client: { debut(ctx, m), message(ctx, m), maj(ctx, dt), hud(ctx), dessinerCarte(ctx, g, px), texteFin(ctx, m), nettoyer(ctx),
//               interaction(ctx), modifs(ctx), apparence(ctx, j) },
//   };
//
// - Un fichier de mode n'importe que 'three', './armes.js', './outils.js' et './carte_outils.js' (JAMAIS partage.js,
//   hote.js ou jeu.js : boucle d'imports). Tout le reste arrive en paramètre : H = l'hôte ;
//   ctx = { THREE, scene, etat, monde, annonce, banniere, son, particules, ajouterFil, envoyer }.
// - Tous les crochets sont facultatifs. Chaque appel passe par appeler(module, 'hote', 'tick', …), entouré d'un
//   try/catch qui écrit UNE SEULE FOIS l'erreur en console : un mode raté n'arrête jamais la partie.
// - surElimination répond 'eliminer', 'reapparaitre', 'attendre' (L7) ou 'convertir' (L7) ; sans réponse, la règle
//   du mode s'applique.
// - regles : champs OBLIGATOIRES (sinon le module est refusé avec un message en console) : nom, icone, court (liste du
//   salon), regle (bannière de début et salon), taille, zone, bots, botsMax, carte, categorie.
//   Champs nouveaux : categorie ('evenement', 'royale', 'combat', 'fun', 'entrainement') ; evenement ('noel', 'nouvel_an') ;
//   equipes (nombre d'équipes, réparties en alternance), nomsEquipes, couleursEquipes ; objectifEquipe, duree,
//   prolongation ; delaiReapparition, protection ; construction (false) ; butin ('aucun', 'carte', 'normal') ;
//   esprits (false ou un nombre) ; ravitos (false) ; cargaison (false) ; munitionsInfinies ; plafondKills ;
//   neige (réglages de la boule de neige) ; avec L7 : sansDegats, tailles, espritCommun, reapparitionAerienne.
//   depart accepte qte : { objet: 'pansements', qte: 2 }. Les anciens drapeaux restent valables (taille, reapparition,
//   objectif, zoneFixe, armes, depart, gravite, sansChute, fete, mats, regain, zone).
// - Un mode nouveau n'est disponible que si sa carte est prête (ficheCarte(regles.carte).id === regles.carte) :
//   c'est partage.js (lot L1) qui le vérifie avec modeDisponible.
// ===============================================================================================
// (Noël fini : Bataille Flocon, js/mode_flocons.js, n'est plus importé ici. Il reste dans le dossier pour l'an prochain,
// mais ne part pas avec le jeu, comme js/noel*.js. Pour le rebrancher : l'import et « flocons » dans MODULES.)
import rouges_bleus from './mode_rouges_bleus.js';
import boomerang from './mode_boomerang.js';
import valse from './mode_valse.js';
import contagion from './mode_contagion.js';
import fanion from './mode_fanion.js';
import baladeuse from './mode_baladeuse.js';
import caisses from './mode_caisses.js';
import cachecache from './mode_cachecache.js';
import parcours from './mode_parcours.js';
import kermesse from './mode_kermesse.js';
// Nouvel An 2027 : 🕛 2026 contre 2027 (réservé au staff, et seulement pendant l'event : voir modeDisponible dans partage.js)
import reveillon from './mode_reveillon.js';

export const MODULES = { rouges_bleus, boomerang, valse, contagion, fanion, baladeuse, caisses, cachecache, parcours, kermesse, reveillon };
export const IDS_MODULES = Object.keys(MODULES);
export const CHAMPS_OBLIGATOIRES = ['nom', 'icone', 'court', 'regle', 'taille', 'zone', 'bots', 'botsMax', 'carte', 'categorie'];
export const CATEGORIES_MODES = ['evenement', 'royale', 'combat', 'fun', 'entrainement'];
// Les crochets connus (un nom mal écrit serait sinon ignoré sans rien dire)
export const CROCHETS = {
  hote: ['preparer', 'tick', 'surElimination', 'apparition', 'peutBlesser', 'victoire', 'botObjectif', 'botCible', 'public', 'action', 'surDepart'],
  client: ['debut', 'message', 'maj', 'hud', 'dessinerCarte', 'texteFin', 'nettoyer', 'interaction', 'modifs', 'apparence'],
};

// Ce qui empêche un module de marcher (liste vide = il est bon)
export function problemesModule(mod, id = mod && mod.id) {
  const pb = [];
  if (!mod || typeof mod !== 'object') return ['pas de module'];
  if (mod.id !== id) pb.push(`id « ${mod.id} » au lieu de « ${id} »`);
  const r = mod.regles;
  if (!r || typeof r !== 'object') pb.push('pas de regles');
  else {
    const manque = CHAMPS_OBLIGATOIRES.filter(k => r[k] === undefined || r[k] === null || r[k] === '');
    if (manque.length) pb.push(`champs obligatoires manquants : ${manque.join(', ')}`);
    if (r.categorie !== undefined && !CATEGORIES_MODES.includes(r.categorie)) pb.push(`categorie inconnue « ${r.categorie} »`);
  }
  for (const cote of ['hote', 'client']) {
    const c = mod[cote];
    if (c === undefined) continue;
    if (!c || typeof c !== 'object') { pb.push(`${cote} doit être un objet`); continue; }
    for (const [k, f] of Object.entries(c)) if (CROCHETS[cote].includes(k) && typeof f !== 'function') pb.push(`${cote}.${k} n'est pas une fonction`);
  }
  return pb;
}
// Ce qui est sans doute une faute de frappe, sans empêcher le module de marcher (crochet au nom inconnu)
export function avertissementsModule(mod) {
  const av = [];
  for (const cote of ['hote', 'client']) {
    const c = mod && mod[cote];
    if (!c || typeof c !== 'object') continue;
    for (const k of Object.keys(c)) if (!CROCHETS[cote].includes(k)) av.push(`${cote}.${k} : crochet inconnu, jamais appelé (${CROCHETS[cote].join(', ')})`);
  }
  return av;
}

// Un module refusé (ou à surveiller) n'est signalé qu'une fois
const signales = new Set();
// Le module du mode, seulement s'il est prêt et complet ; sinon null (le mode n'existe pas pour le jeu)
export function moduleDe(id) {
  const mod = Object.prototype.hasOwnProperty.call(MODULES, id) ? MODULES[id] : null;
  if (!mod || mod.pret !== true) return null;
  const pb = problemesModule(mod, id), premiere = !signales.has(id);
  signales.add(id);
  if (pb.length) {
    if (premiere) console.warn(`[modes] « ${id} » refusé : ${pb.join(' ; ')}`);
    return null;
  }
  if (premiere) for (const a of avertissementsModule(mod)) console.warn(`[modes] « ${id} » : ${a}`);
  return mod;
}

// Appelle un crochet d'un module : appeler(module, 'hote', 'tick', H, dt). Renvoie sa réponse, ou undefined si le
// crochet n'existe pas ou s'il plante (l'erreur est écrite UNE SEULE FOIS en console par module et par crochet).
const dejaSignale = new Set();
export function appeler(module, cote, nom, ...args) {
  const c = module && module[cote], f = c && c[nom];
  if (typeof f !== 'function') return undefined;
  try {
    return f.apply(c, args);
  } catch (e) {
    const cle = (module.id || '?') + '|' + cote + '|' + nom;
    if (!dejaSignale.has(cle)) { dejaSignale.add(cle); console.error(`[mode ${module.id || '?'}] ${cote}.${nom} a planté (la partie continue) :`, e); }
    return undefined;
  }
}
