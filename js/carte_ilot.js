// Carte « Îlot Turbo » (id ilot) pour le mode Éclair : BOUCHON du lot L0.
// Sera remplacée par le lot L10 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : 340 × 340 m, fabriquée avec le générateur de l'île (il faut le lot L6).
// Tant que pret vaut false, ficheCarte('ilot') renvoie l'île et les modes qui demandent cette carte jouent comme avant.
// Contrat d'une carte : en tête de js/cartes.js ; briques : js/carte_outils.js.
export default { id: 'ilot', nom: 'Îlot Turbo', pret: false };
