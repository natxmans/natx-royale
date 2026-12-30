// Mode « Parcours des Nuages » (id parcours) : BOUCHON du lot L0.
// Sera remplacé par le lot L18 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'nuages', course de plateformes en 6 étapes, sans armes.
// Tant que pret vaut false, moduleDe('parcours') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'parcours', pret: false };
