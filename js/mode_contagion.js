// Mode « Contagion Gluante » (id contagion) : BOUCHON du lot L0.
// Sera remplacé par le lot L13 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'labo', les Gluants contre les survivants.
// Tant que pret vaut false, moduleDe('contagion') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'contagion', pret: false };
