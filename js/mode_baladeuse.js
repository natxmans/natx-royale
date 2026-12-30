// Mode « Zone Baladeuse » (id baladeuse) : BOUCHON du lot L0.
// Sera remplacé par le lot L15 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'vergers', manches courtes, zone qui se déplace.
// Tant que pret vaut false, moduleDe('baladeuse') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'baladeuse', pret: false };
