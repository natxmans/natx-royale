// Carte « Châteaux Jumeaux » (id chateaux) pour le mode Capture du Fanion : BOUCHON du lot L0.
// Sera remplacée par le lot L14 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : 260 × 260 m, deux châteaux en miroir.
// Tant que pret vaut false, ficheCarte('chateaux') renvoie l'île et les modes qui demandent cette carte jouent comme avant.
// Contrat d'une carte : en tête de js/cartes.js ; briques : js/carte_outils.js.
export default { id: 'chateaux', nom: 'Châteaux Jumeaux', pret: false };
