// Mode « Cache-Cache Bric-à-Brac » (id cachecache) : BOUCHON du lot L0.
// Sera remplacé par le lot L17 (docs/PLAN-MODES-ET-CARTES.md § 2 et § 5) : carte 'manoir', les Planqués deviennent des objets.
// Tant que pret vaut false, moduleDe('cachecache') renvoie null : le mode n'apparaît nulle part.
// Contrat d'un mode : en tête de js/modes.js. Un fichier de mode n'importe que three, ./armes.js, ./outils.js et ./carte_outils.js.
export default { id: 'cachecache', pret: false };
