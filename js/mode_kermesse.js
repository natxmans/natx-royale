// Mode « Grande Kermesse » (id kermesse) : BOUCHON du lot L0.
// Sera remplacé par le lot L19 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'foire', 4 épreuves de fête, un seul gagnant.
// Tant que pret vaut false, moduleDe('kermesse') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'kermesse', pret: false };
