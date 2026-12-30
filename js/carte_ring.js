// Carte « Ring Carré » (id ring) pour le mode Duel des Caisses : BOUCHON du lot L0.
// Sera remplacée par le lot L16 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : arène de 80 × 80 m, sol aligné sur les cases de construction.
// Tant que pret vaut false, ficheCarte('ring') renvoie l'île et les modes qui demandent cette carte jouent comme avant.
// Contrat d'une carte : en tête de js/cartes.js ; briques : js/carte_outils.js.
export default { id: 'ring', nom: 'Ring Carré', pret: false };
