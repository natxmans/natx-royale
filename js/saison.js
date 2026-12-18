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
export const COLLAB_ACTIVE = {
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
};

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
