// Mode « Boomerang » (id boomerang) : BOUCHON du lot L0.
// Sera remplacé par le lot L11 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'boomerang', battle royale à réapparition sur petite île.
// Tant que pret vaut false, moduleDe('boomerang') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'boomerang', pret: false };
