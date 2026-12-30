// Mode « Valse des Armes » (id valse) : BOUCHON du lot L0.
// Sera remplacé par le lot L12 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'gare', chaque élimination change ton arme.
// Tant que pret vaut false, moduleDe('valse') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'valse', pret: false };
