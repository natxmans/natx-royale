// Carte « Île Boomerang » (id boomerang) pour le mode Boomerang : BOUCHON du lot L0.
// Sera remplacée par le lot L11 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : île en croissant de 560 × 560 m (il faut le lot L6 : demi 280).
// Tant que pret vaut false, ficheCarte('boomerang') renvoie l'île et les modes qui demandent cette carte jouent comme avant.
// Contrat d'une carte : en tête de js/cartes.js ; briques : js/carte_outils.js.
export default { id: 'boomerang', nom: 'Île Boomerang', pret: false };
