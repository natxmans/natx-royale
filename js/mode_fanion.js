// Mode « Capture du Fanion » (id fanion) : BOUCHON du lot L0.
// Sera remplacé par le lot L14 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'chateaux', ramener le fanion adverse chez soi.
// Tant que pret vaut false, moduleDe('fanion') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'fanion', pret: false };
