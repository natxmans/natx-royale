// Carte « Tour des Nuages » (id nuages) pour le mode Parcours des Nuages : BOUCHON du lot L0.
// Sera remplacée par le lot L18 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : 120 × 120 m au sol et 160 m de haut, 6 étapes.
// Tant que pret vaut false, ficheCarte('nuages') renvoie l'île et les modes qui demandent cette carte jouent comme avant.
// Contrat d'une carte : en tête de js/cartes.js ; briques : js/carte_outils.js.
export default { id: 'nuages', nom: 'Tour des Nuages', pret: false };
