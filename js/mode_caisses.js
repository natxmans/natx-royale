// Mode « Duel des Caisses » (id caisses) : BOUCHON du lot L0.
// Sera remplacé par le lot L16 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'ring', de 1 contre 1 à 4 contre 4, chacun dans sa caisse de murs.
// Tant que pret vaut false, moduleDe('caisses') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'caisses', pret: false };
