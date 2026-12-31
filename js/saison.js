// Saison en cours de NATX ROYALE : son numéro, sa collab, ses textes. Une nouvelle saison = changer ce fichier
// (et l'île : js/monde.js). Le numéro sert aussi à vérifier que l'hôte et les invités ont la même île (js/hote.js).
export const SAISON = 2;
export const NOM_SAISON = 'Saison 2';
export const TITRE_SAISON = 'Le Grand Réveil';
// L'île de la saison est toujours la même (comme une vraie carte) : ses lieux sont connus, la cinématique la survole,
// et le jeu n'a pas à la refabriquer au début d'une partie. Le butin, la zone et le dirigeable changent à chaque partie.
export const GRAINE_ILE = 202612;

// Collab de la saison : ses objets ont la rareté `rarete` (js/boutique.js). La collab 2K27 de la saison 1 est terminée :
// ses objets ne sont plus en vente, mais ceux qui les ont les gardent.
// Nouvel An 2027 : la collab change TOUTE SEULE à minuit (heure de Paris, horloge du joueur) : LinkCode → Pizza Fusée
// (partenaire inventé : une pizzeria de l'espace). Les objets LinkCode ne sont plus en vente, ceux qui les ont les gardent.
export const COLLABS = {
  linkcode: {
    rarete: 'linkcode',
    nom: 'LinkCode',
    logo: ['NATX', '×', 'LINKCODE'],
    couleurs: { fond: '#120a2a', bord: '#7c4dff', croix: '#5ef3ff', nom: '#b79bff', lueur: '#5ef3ff' },
    bandeau: 'Collab avec LinkCode, le jeu pour apprendre à coder avec Bip le robot : le Labo de Bip est sur l\'île + objets exclusifs en boutique !',
    entete: 'Événement collab : les objets exclusifs de LinkCode et de Bip le robot',
    lieu: 'Labo de Bip',
    // les objets de la collab (js/boutique.js) et leur fichier 3D, chargé à la demande (js/modeles.js)
    fichier: 'collab_linkcode_v001.glb',
    objets: ['chapeau:antenne_de_bip', 'chapeau:casquette_code', 'dos:mini_bip', 'pioche:loupe_a_bugs', 'deltaplane:ecran_de_bip'],
    // ce que dit Bip dans la cinématique de la saison (js/histoire.js)
    repliques: ['Bip bip ! C’est moi, Bip le robot de LinkCode ! J’ai apporté des objets exclusifs.', 'Et après la partie… viens apprendre à coder avec moi !'],
  },
  pizza_fusee: {
    rarete: 'pizza_fusee',
    nom: 'Pizza Fusée',
    logo: ['NATX', '×', 'PIZZA FUSÉE'],
    couleurs: { fond: '#1b1f4a', bord: '#e8432e', croix: '#ffc53d', nom: '#ffc53d', lueur: '#ff7a1a' },
    bandeau: 'Nouvelle collab avec Pizza Fusée, la pizzeria de l\'espace : la Pizzeria Orbitale est sur l\'île + objets exclusifs en boutique !',
    entete: 'Événement collab : les objets exclusifs de Pizza Fusée, la pizzeria de l\'espace',
    lieu: 'Pizzeria Orbitale',
    fichier: 'collab_pizza_fusee_v001.glb',
    objets: ['chapeau:part_de_pizza', 'chapeau:casque_de_livreur', 'dos:fusee_a_pizza', 'pioche:pelle_a_pizza', 'deltaplane:boite_volante'],
    repliques: ['Bip bip ! Mon labo est devenu une pizzeria de l’espace : bienvenue chez Pizza Fusée !', 'Ils ont apporté des objets exclusifs… et des pizzas toutes chaudes !'],
  },
};
// Minuit à Paris le 1er janvier 2027 = 31 décembre 2026 à 23 h UTC
export const DEBUT_PIZZA_FUSEE = Date.UTC(2026, 11, 31, 23, 0, 0);
// Test (SEULEMENT sur localhost) : ?collab=pizza_fusee ou ?collab=linkcode
function collabTest() {
  try {
    if (typeof location === 'undefined' || !['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname)) return null;
    const c = new URLSearchParams(location.search).get('collab');
    return COLLABS[c] ? c : null;
  } catch (e) { return null; }
}
export const collabDuMoment = (t = Date.now()) => (t >= DEBUT_PIZZA_FUSEE ? 'pizza_fusee' : 'linkcode');
export const COLLAB_ACTIVE = COLLABS[collabTest() || collabDuMoment()];
// INDICES de la prochaine collab (demande du 31 déc. : « à chaque nouvelle collab, des petits indices sur les cartes pour
// prédire ») : tant que la collab annoncée n'a pas commencé, chaque carte cache quelques indices (js/monde.js,
// poserIndicesCollab) et l'écran géant de l'arène « bugge » de temps en temps. Purement décoratif : rien ne compte dans le jeu.
// Chaque entrée : la collab annoncée, quand ses indices apparaissent (debut) et disparaissent (fin = début de la collab),
// et la date montrée par l'écran qui « bugge ». Les indices se dessinent dans monde.js (poserIndicesCollab).
// Collab d'après Pizza Fusée (choisie le 31 déc., à la même date que la saison suivante de Fortnite, prévue le 3 mars 2027
// sans confirmation d'Epic) : son nom reste SECRET jusque-là (partenaire inventé). Pour l'instant, seulement ses indices.
export const DEBUT_COLLAB_0303 = Date.UTC(2027, 2, 2, 23, 0, 0); // minuit à Paris le 3 mars 2027 (heure d'hiver, UTC+1)
export const INDICES_COLLAB = [
  { collab: 'pizza_fusee', debut: 0, fin: DEBUT_PIZZA_FUSEE, date: '01 · 01' },
  { collab: 'collab_0303', debut: DEBUT_PIZZA_FUSEE, fin: DEBUT_COLLAB_0303, date: '03 · 03' },
];
// Test (SEULEMENT sur localhost) : ?indices=pizza_fusee, ?indices=collab_0303, ?indices=0 (aucun)
function indicesTest() {
  try {
    if (typeof location === 'undefined' || !['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname)) return null;
    const v = new URLSearchParams(location.search).get('indices');
    if (v === null) return null;
    return INDICES_COLLAB.find(i => i.collab === v) || false;
  } catch (e) { return null; }
}
// les indices à montrer maintenant (ou null) : jamais ceux de la collab déjà commencée
export function indicesDuMoment(t = Date.now()) {
  const test = indicesTest();
  if (test !== null) return test || null;
  return INDICES_COLLAB.find(i => t >= i.debut && t < i.fin && COLLAB_ACTIVE.rarete !== i.collab) || null;
}
export const indicesCollabActifs = () => !!indicesDuMoment();

// vrai si la collab a changé depuis le chargement de la page (le jeu propose alors de recharger)
export const collabAChange = () => !collabTest() && COLLABS[collabDuMoment()] !== COLLAB_ACTIVE;

// Banderole de la collab (dirigeable, écrans du Labo) : dessinée dans un canvas de 512 × 128
export function dessinerBanderole(gb, l = 512, h = 128) {
  const c = COLLAB_ACTIVE.couleurs, [a, x, b] = COLLAB_ACTIVE.logo;
  gb.fillStyle = c.fond; gb.fillRect(0, 0, l, h);
  gb.strokeStyle = c.bord; gb.lineWidth = 8; gb.strokeRect(4, 4, l - 8, h - 8);
  gb.textAlign = 'center'; gb.textBaseline = 'middle';
  gb.font = "900 52px Orbitron, 'Lilita One', system-ui";
  gb.fillStyle = '#ffffff'; gb.fillText(a, l * 0.19, h * 0.53);
  gb.fillStyle = c.croix; gb.fillText(x, l * 0.37, h * 0.53);
  gb.font = "900 46px Orbitron, 'Lilita One', system-ui";
  gb.shadowColor = c.lueur; gb.shadowBlur = 14; gb.fillStyle = c.nom; gb.fillText(b, l * 0.69, h * 0.53); gb.shadowBlur = 0;
}
