// Règles communes à l'hôte et aux invités : zone, dirigeable, cases de construction.
import { CASE, DEMI, ECHELLE } from './monde.js';
import { borner } from './outils.js';
import { moduleDe } from './modes.js'; // Modes : les nouveaux modes (js/mode_*.js)
import { cartePrete } from './cartes.js'; // Modes : les cartes des modes (js/carte_*.js)
import { nouvelAnActif } from './nouvel_an.js'; // Nouvel An 2027 : un mode de l'event (2026 contre 2027) n'existe que pendant l'event (ce module n'importe rien)

// ---------- Zone qui rétrécit ----------
// [attente, durée du rétrécissement, rayon visé, dégâts par seconde]
const K = DEMI / 200;
// île 2× plus large (saison 2) : les premières étapes durent plus longtemps, pour que le mur n'avance pas plus vite qu'on court
const T1 = 1 + (ECHELLE - 1) * 0.6, T2 = 1 + (ECHELLE - 1) * 0.3;
const PLAN = [[100 * T1, 45 * T1, 150 * K, 1], [60 * T1, 35 * T1, 85 * K, 2], [50 * T2, 28 * T2, 45 * K, 4], [40, 22, 22 * K, 6], [30, 20, 8, 8], [25, 25, 0, 10]];

export const VITESSES_ZONE = { lente: 1.45, normale: 1, rapide: 0.62, eclair: 0.38 };
// Modes : sur une carte de mode (finie par O.finirCarte), tout est à l'échelle de son rayon de jeu R ; sur l'île
// (carteFinie absent), R = DEMI et le calcul est EXACTEMENT celui d'avant (mêmes tirages, dans le même ordre).
const planCarte = R => { const k = R / 200; return [[100, 45, 150 * k, 1], [60, 35, 85 * k, 2], [50, 28, 45 * k, 4], [40, 22, 22 * k, 6], [30, 20, Math.min(8, 8 * k), 8], [25, 25, 0, 10]]; };
export function creerPlanZone(r, monde, options = {}) {
  const etapes = [];
  const carte = !!(monde && monde.carteFinie); // Modes
  const R = carte ? monde.rayonJeu : DEMI; // Modes
  const R0 = R * 1.45;
  // Entraînement : la zone ne bouge jamais
  if (options.entrainement) return [{ debut: 1e7, fin: 1e7 + 1, x0: 0, z0: 0, r0: R0, x1: 0, z1: 0, r1: R0, deg: 0 }];
  // Modes : carte sans zone (zoneCarte { type: 'aucune' }) : une zone immobile qui ne fait jamais mal
  if (carte && monde.zoneCarte && monde.zoneCarte.type === 'aucune') return [{ debut: 1e7, fin: 1e7 + 1, x0: 0, z0: 0, r0: R0, x1: 0, z1: 0, r1: R0, deg: 0 }];
  // Mêlée : une petite zone qui ne bouge pas, autour d'un lieu de l'île
  const fixe = carte ? 0 : (MODES[options.mode] || {}).zoneFixe; // Modes : pas sur une carte de mode
  if (fixe) {
    const lieux = (monde.lieux || []).filter(l => !l.cote);
    const l = lieux.length ? lieux[Math.floor(r() * lieux.length)] : { x: 0, z: 0 };
    return [{ debut: 1e7, fin: 1e7 + 1, x0: l.x, z0: l.z, r0: fixe, x1: l.x, z1: l.z, r1: fixe, deg: 4 }];
  }
  const k = VITESSES_ZONE[options.vitesseZone] || 1;
  let cx = 0, cz = 0, rayon = R0, t = 0;
  for (const [att0, ret0, rc, deg] of (carte ? planCarte(R) : PLAN)) { // Modes : plan à l'échelle de la carte
    const att = att0 * k, ret = ret0 * k;
    let nx = cx, nz = cz;
    const marge = rayon === R0 ? R * 0.42 : (rayon - rc) * 0.85; // Modes : R (= DEMI sur l'île)
    for (let k = 0; k < 40; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * marge;
      nx = cx + Math.cos(a) * d; nz = cz + Math.sin(a) * d;
      if (monde.hauteurTerrain(nx, nz) > 1.5) break;
    }
    etapes.push({ debut: t + att, fin: t + att + ret, x0: cx, z0: cz, r0: rayon, x1: nx, z1: nz, r1: rc, deg });
    t += att + ret; cx = nx; cz = nz; rayon = rc;
  }
  return etapes;
}

export function etatZone(etapes, t) {
  for (let n = 0; n < etapes.length; n++) {
    const e = etapes[n];
    if (t < e.debut) return { x: e.x0, z: e.z0, r: e.r0, cx: e.x1, cz: e.z1, cr: e.r1, deg: e.deg, retrecit: false, dans: e.debut - t, etape: n };
    if (t < e.fin) {
      const k = (t - e.debut) / (e.fin - e.debut);
      return {
        x: e.x0 + (e.x1 - e.x0) * k, z: e.z0 + (e.z1 - e.z0) * k, r: e.r0 + (e.r1 - e.r0) * k,
        cx: e.x1, cz: e.z1, cr: e.r1, deg: e.deg, retrecit: true, dans: e.fin - t, etape: n,
      };
    }
  }
  const e = etapes[etapes.length - 1];
  return { x: e.x1, z: e.z1, r: e.r1, cx: e.x1, cz: e.z1, cr: e.r1, deg: e.deg, retrecit: false, dans: 0, etape: etapes.length };
}

// ---------- Dirigeable qui traverse l'île ----------
// cible = un point au-dessus duquel le dirigeable doit passer (la petite zone de la Mêlée)
export function creerDirigeable(r, cible = null, monde = null) {
  // Modes : sur une carte de mode à dirigeable (Gorges, Lune…), il traverse le rayon de jeu, plus court et plus bas
  if (monde && monde.carteFinie) {
    const R = monde.rayonJeu, a = r() * Math.PI * 2, decal = (r() - 0.5) * R * 0.46;
    const px = -Math.sin(a) * decal, pz = Math.cos(a) * decal, L = R * 0.96;
    return { ax: -Math.cos(a) * L + px, az: -Math.sin(a) * L + pz, bx: Math.cos(a) * L + px, bz: Math.sin(a) * L + pz, duree: Math.max(22, Math.round(40 * R / 240)), y: 120 };
  }
  const a = r() * Math.PI * 2, decal = (r() - 0.5) * (cible ? 40 : 120 * ECHELLE);
  const px = (cible ? cible.x : 0) - Math.sin(a) * decal, pz = (cible ? cible.z : 0) + Math.cos(a) * decal;
  const L = cible ? DEMI * 0.96 / ECHELLE : DEMI * 0.96;
  // (saison 2 : traversée plus longue et plus haute, pour pouvoir planer plus loin ; courte en Mêlée, au-dessus de la petite zone)
  return { ax: -Math.cos(a) * L + px, az: -Math.sin(a) * L + pz, bx: Math.cos(a) * L + px, bz: Math.sin(a) * L + pz, duree: cible ? 40 : 40 * (1 + (ECHELLE - 1) * 0.85), y: 120 + (ECHELLE - 1) * 40 };
}
export function posDirigeable(d, t) {
  const k = borner(t / d.duree, 0, 1);
  return { x: d.ax + (d.bx - d.ax) * k, y: d.y, z: d.az + (d.bz - d.az) * k, vx: (d.bx - d.ax) / d.duree, vz: (d.bz - d.az) / d.duree };
}

// ---------- Où poser une construction ----------
// x,y,z = pieds du joueur ; ry = direction du regard ; rx = haut/bas
export function cibleConstruction(monde, type, x, y, z, ry, rx) {
  const fx = -Math.sin(ry), fz = -Math.cos(ry);
  const surX = Math.abs(fx) > Math.abs(fz);
  const ax = surX ? Math.sign(fx) : 0, az = surX ? 0 : Math.sign(fz);
  const i = Math.floor(x / CASE), j = Math.floor(z / CASE);
  if (type === 'mur') {
    let k = Math.floor((y + 0.6) / CASE);
    if (rx > 0.75) k++;
    if (surX) { const ii = ax > 0 ? i + 1 : i; return { type, axe: 'x', i: ii, j, k, cle: `Mx|${ii}|${j}|${k}` }; }
    const jj = az > 0 ? j + 1 : j;
    return { type, axe: 'z', i, j: jj, k, cle: `Mz|${i}|${jj}|${k}` };
  }
  if (type === 'sol') {
    let ci = Math.floor((x + fx * 3) / CASE), cj = Math.floor((z + fz * 3) / CASE);
    let k = Math.floor((y + 0.6) / CASE);
    if (rx > 0.5) { ci = i; cj = j; k++; }
    return { type, i: ci, j: cj, k, cle: `S|${ci}|${cj}|${k}` };
  }
  // rampe
  const ci = Math.floor((x + ax * 2.2) / CASE), cj = Math.floor((z + az * 2.2) / CASE);
  let ex, ez;
  if (surX) { ex = ax > 0 ? ci * CASE + 0.01 : ci * CASE + CASE - 0.01; ez = borner(z, cj * CASE, cj * CASE + CASE); }
  else { ez = az > 0 ? cj * CASE + 0.01 : cj * CASE + CASE - 0.01; ex = borner(x, ci * CASE, ci * CASE + CASE); }
  const h = Math.max(monde.hauteurSol(ex, ez, y + 1.5), y);
  const k = Math.floor((h + 0.6) / CASE);
  const d = surX ? (ax > 0 ? 0 : 1) : (az > 0 ? 2 : 3);
  return { type, i: ci, j: cj, k, d, cle: `R|${ci}|${cj}|${k}` };
}

export const PV_CONSTR = { mur: 150, sol: 140, rampe: 140 };
export const COUT_CONSTR = 10;

// ---------- Ravitaillements (caisse qui descend en parachute) ----------
export const VITESSE_RAVITO = 6;
// ---------- Cargaison (événement) : un cargo volant traverse l'île et largue une caisse au parachute ----------
export const CARGO = { altitude: 72, vitesseVol: 26, demiTrajet: 1.6 * DEMI, vitesseChute: 4.5, portee: 3.4 };
export function posCargaison(c, t) {
  const dx = Math.sin(c.cap), dz = Math.cos(c.cap);
  const u = (t - c.tLargage) * CARGO.vitesseVol; // distance (signée) au point de largage
  const vol = { x: c.x + dx * u, z: c.z + dz * u, y: CARGO.altitude, visible: Math.abs(u) <= CARGO.demiTrajet };
  const yLargage = CARGO.altitude - 1.8; // point de largage sous la soute (livraison F)
  let caisse;
  if (t < c.tLargage) caisse = { etat: 'soute', x: vol.x, z: vol.z, y: yLargage };
  else {
    const y = yLargage - (t - c.tLargage) * CARGO.vitesseChute;
    caisse = y <= c.sol ? { etat: 'posee', x: c.x, z: c.z, y: c.sol } : { etat: 'chute', x: c.x, z: c.z, y };
  }
  return { vol, caisse };
}
export const debutCargaison = c => c.tLargage - CARGO.demiTrajet / CARGO.vitesseVol;

export function posRavito(r, t) {
  const y = r.y0 - Math.max(0, t - r.t0) * VITESSE_RAVITO;
  return y <= r.sol ? { y: r.sol, pose: true } : { y, pose: false };
}

// ---------- Équipes ----------
// Deux joueurs de la même équipe (équipe 0 = chacun pour soi)
export const memeEquipe = (a, b) => !!(a && b && a.equipe && a.equipe === b.equipe);

// ---------- Modes de jeu ----------
// taille = joueurs par équipe (1 = chacun pour soi) ; bots = nombre proposé ; botsMax = limite du curseur
export const MODES = {
  br: {
    nom: 'Battle Royale', icone: '👑', taille: 1, bots: 49, botsMax: 59, zone: 'normale', court: 'Chacun pour soi, grande partie',
    regle: 'Chacun pour soi sur toute l\'île. Le dernier debout gagne.',
  },
  solo: {
    nom: 'Solo', icone: '👤', taille: 1, bots: 15, botsMax: 30, zone: 'rapide', regain: 25, court: 'Partie rapide contre les bots',
    regle: 'Zone rapide · chaque élimination te rend 25 PV. Le dernier debout gagne.',
  },
  duo: {
    nom: 'Duo', icone: '👥', taille: 2, bots: 19, botsMax: 39, zone: 'normale', court: 'Équipes de 2',
    regle: 'Équipes de 2, pas de tir ami. La dernière équipe debout gagne.',
  },
  trio: {
    nom: 'Trio', icone: '🔱', taille: 3, bots: 20, botsMax: 39, zone: 'normale', court: 'Équipes de 3',
    regle: 'Équipes de 3, pas de tir ami. La dernière équipe debout gagne.',
  },
  escouade: {
    nom: 'Escouade', icone: '🛡️', taille: 4, bots: 23, botsMax: 39, zone: 'normale', court: 'Équipes de 4',
    regle: 'Équipes de 4, pas de tir ami. La dernière équipe debout gagne.',
  },
  // regain = PV rendus par élimination ; fete = butin rare partout ; mats = matériaux au départ
  eclair: {
    nom: 'Éclair', icone: '⚡', taille: 1, bots: 11, botsMax: 23, zone: 'eclair', regain: 25, fete: true, mats: 100, court: 'Une partie en 4 minutes',
    regle: 'Tout va très vite : la zone fonce, le butin est rare partout et chaque élimination te rend 25 PV.',
  },
  // reapparition = personne n'est sorti de la partie ; objectif = éliminations pour gagner ;
  // zoneFixe = rayon d'une zone qui ne bouge pas ; depart = objets donnés au début
  melee: {
    nom: 'Mêlée', icone: '🔁', taille: 1, bots: 9, botsMax: 19, zone: 'normale', reapparition: true, objectif: 10, zoneFixe: 85, mats: 100,
    depart: [{ objet: 'fusil', rarete: 1 }], court: 'Tu réapparais · premier à 10',
    regle: 'Éliminé ? Tu réapparais tout de suite. Le premier à 10 éliminations gagne. La zone est petite et ne bouge pas.',
  },
  // armes = les seules armes de l'île
  tireurs: {
    nom: 'Tireurs d\'élite', icone: '🔭', taille: 1, bots: 19, botsMax: 39, zone: 'normale', armes: ['sniper'],
    depart: [{ objet: 'sniper', rarete: 0 }], court: 'Que des fusils de précision',
    regle: 'Une seule arme sur toute l\'île : le fusil de précision. Tu en as un dès le départ. Vise la tête !',
  },
  // gravite = part de la gravité normale ; sansChute = tomber ne fait pas mal
  lune: {
    nom: 'Lune', icone: '🌙', taille: 1, bots: 19, botsMax: 39, zone: 'normale', gravite: 0.4, sansChute: true, court: 'Gravité faible',
    regle: 'Gravité faible : tu sautes très haut, tu retombes doucement et les chutes ne font pas mal.',
  },
  entrainement: {
    nom: 'Entraînement', icone: '🎯', taille: 1, bots: 8, botsMax: 16, zone: 'normale', court: 'Sans danger, pour s\'exercer',
    regle: 'Pas de zone, munitions et matériaux à volonté, tu réapparais. Réussis les 3 défis pour gagner !',
  },
};
// ---------- Modes : modes et cartes réservés au staff (docs/PLAN-MODES-ET-CARTES.md § 4.6 à 4.9) ----------
// Les nouveaux modes proposés cette saison (PAS de Bataille Flocon : gardée pour l'an prochain). Un mode n'est ajouté à
// MODES que si son module (js/mode_*.js) ET sa carte sont prêts ; il est marqué « reserve » : seuls le staff (badge
// vérifié par le serveur) et les joueurs à qui l'espace admin l'a ouvert (modes_ouverts) le voient dans le menu.
export const MODES_RESERVES = ['rouges_bleus', 'reveillon']; // Nouvel An 2027 : 🕛 2026 contre 2027 (reveillon)
for (const id of MODES_RESERVES) {
  const mod = moduleDe(id);
  if (mod && cartePrete(mod.regles.carte)) MODES[id] = { ...mod.regles, reserve: true };
}
// La nouvelle carte de 4 modes qui existent déjà (sinon ils restent sur l'île) ; réservée elle aussi (clé « carte:<id> »)
export const NOUVELLES_CARTES = { melee: 'tourbillon', entrainement: 'camp', tireurs: 'gorges', lune: 'lune' };
// acces = { staff: true/false, ouverts: [clés] } (clés : nom du mode, ou « carte:<id> » pour une nouvelle carte)
export const accesOuvert = (cle, acces) => !!(acces && (acces.staff === true || (Array.isArray(acces.ouverts) && acces.ouverts.includes(cle))));
// mode REÇU de l'hôte : n'importe quel mode connu (c'est l'invité qui vérifie ensuite le badge de l'hôte)
export const modeValide = m => (MODES[m] ? m : 'br');
export const modeConnu = modeValide;
// mode proposé dans le menu / lancé par l'hôte : un mode réservé seulement avec l'accès
// Nouvel An 2027 : un mode de l'event (evenement 'nouvel_an') seulement pendant l'event. JAMAIS dans la création de MODES
// ni dans modeValide : l'invité doit connaître le mode (il vérifie seulement le badge de l'hôte, pas la date).
export const modeDisponible = (id, acces) => !!MODES[id] && (!MODES[id].reserve || accesOuvert(id, acces)) && (MODES[id].evenement !== 'nouvel_an' || nouvelAnActif());
export const modeChoisi = (id, acces) => (modeDisponible(id, acces) ? id : 'br');
// La nouvelle carte qu'on PEUT choisir pour ce mode (null s'il n'y en a pas, ou si elle n'est pas prête ou pas ouverte)
export function carteProposee(mode, acces) {
  const c = NOUVELLES_CARTES[mode];
  return c && cartePrete(c) && accesOuvert('carte:' + c, acces) ? c : null;
}
// La carte où se joue la partie : celle du mode nouveau, la nouvelle carte voulue (si permise), sinon l'île
export function carteDuMode(mode, voulue, acces) {
  const r = MODES[mode];
  if (r && r.reserve) return r.carte;
  const c = carteProposee(mode, acces);
  return c && voulue === c ? c : 'ile';
}
// Ce qu'un invité doit vérifier (badge de l'hôte) avant d'accepter une partie : la clé réservée, ou null
export function cleReservee(mode, carte) {
  if (MODES[mode] && MODES[mode].reserve) return mode;
  return carte && carte !== 'ile' ? 'carte:' + carte : null;
}
export const REGAIN_SOLO = 25;
// Entraînement : le premier qui réussit les 3 défis gagne
export const DEFIS_ENTRAINEMENT = [
  { id: 'mannequins', texte: 'Abats des mannequins', n: 5, icone: '🎯' },
  { id: 'constr', texte: 'Construis des murs, sols ou rampes', n: 15, icone: '🔨' },
  { id: 'esprit', texte: 'Capture un esprit élémentaire', n: 1, icone: '✨' },
];

// ---------- Grenades : trajectoire qui rebondit (même calcul chez tout le monde) ----------
export function simulerGrenade(monde, g, dt) {
  g.vy -= 22 * dt;
  const nx = g.x + g.vx * dt, ny = g.y + g.vy * dt, nz = g.z + g.vz * dt;
  const dx = nx - g.x, dy = ny - g.y, dz = nz - g.z, L = Math.hypot(dx, dy, dz);
  if (L > 1e-4) {
    const h = monde.lancerRayon(g.x, g.y, g.z, dx / L, dy / L, dz / L, L + 0.15);
    if (h) {
      // rebond : on renvoie la vitesse sur l'axe le plus probable
      g.x = g.x + dx / L * Math.max(0, h.t - 0.15); g.y = g.y + dy / L * Math.max(0, h.t - 0.15); g.z = g.z + dz / L * Math.max(0, h.t - 0.15);
      if (h.type === 'terrain' || Math.abs(dy) > Math.max(Math.abs(dx), Math.abs(dz))) { g.vy = Math.abs(g.vy) * 0.35; g.vx *= 0.6; g.vz *= 0.6; }
      else if (Math.abs(dx) > Math.abs(dz)) { g.vx = -g.vx * 0.4; } else { g.vz = -g.vz * 0.4; }
      if (Math.abs(g.vy) < 1.2 && h.type === 'terrain') g.vy = 0;
      g.rebonds = (g.rebonds || 0) + 1;
      return true;
    }
  }
  g.x = nx; g.y = ny; g.z = nz;
  const sol = monde.hauteurTerrain(g.x, g.z);
  if (g.y < sol + 0.12) { g.y = sol + 0.12; g.vy = Math.abs(g.vy) * 0.3; g.vx *= 0.6; g.vz *= 0.6; if (g.vy < 1.2) g.vy = 0; }
  return false;
}
