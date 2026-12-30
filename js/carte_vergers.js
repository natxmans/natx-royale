// Carte « Coteaux des Vergers » (id vergers) pour le mode Zone Baladeuse : BOUCHON du lot L0.
// Sera remplacée par le lot L15 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : 220 × 220 m, collines en terrasses.
// Tant que pret vaut false, ficheCarte('vergers') renvoie l'île et les modes qui demandent cette carte jouent comme avant.
// Contrat d'une carte : en tête de js/cartes.js ; briques : js/carte_outils.js.
export default { id: 'vergers', nom: 'Coteaux des Vergers', pret: false };
