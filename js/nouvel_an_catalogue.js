// Nouvel An 2027 · La Nuit des Étincelles : les 9 cosmétiques de l'event, la rareté « Nouvel An », et les APERÇUS des
// 2 cadeaux et des 5 bonnes résolutions (plan docs/PLAN-EVENT-NOUVEL-AN.md § 2.2, § 3 et § 6).
// Ce fichier n'importe RIEN : boutique.js, modeles.js, menus.js, nouvel_an_accueil.js… peuvent l'importer sans boucle.
//
// ATTENTION :
// - le SERVEUR (serveur/nouvel_an.py : NOUVEL_AN_OBJETS, NA_CADEAUX, NA_RESOLUTIONS) garde SA copie des prix, des cadeaux
//   et des récompenses : c'est elle qui fait foi. Ici, tout ne sert qu'à l'AFFICHAGE (boutique, casier, fenêtre de l'event) ;
// - les 9 objets doivent AUSSI être écrits en lignes L(...) dans le CATALOGUE de js/boutique.js (branchement, plan § 11.3) :
//   serveur/extraire_catalogue.py ne lit que celles-là (sinon le serveur refuse de les donner dans un cadeau).
//   completerCatalogueNouvelAn(CATALOGUE) ajoute ensuite le prix, « offert » et nouvelAn = true à ces lignes.
// - Clés vérifiées ABSENTES du jeu le 26/12/2026 (boutique.js, catalogue250.js, livraisons_jour.js, fiches des traînées).

export const RARETE_NOUVEL_AN = 'nouvel_an';
// à mettre dans RARETES_COSM de js/boutique.js : RARETES_COSM.nouvel_an (le prix de la rareté sert seulement de secours :
// chaque objet a son propre prix, posé par completerCatalogueNouvelAn)
export const INFOS_RARETE_NOUVEL_AN = Object.freeze({ nom: 'Nouvel An', couleur: '#ffe066', prix: 1000 });
// modèles 3D : un nœud racine <categorie>_<id> par objet (lot 5, Blender). Nouveau nom de fichier à chaque version.
export const FICHIER_COSMETIQUES_NOUVEL_AN = 'nouvel_an_v001.glb'; // dans modeles/
export const FICHIER_DECOR_NOUVEL_AN = 'nouvel_an_decor_v001.glb'; // dans modeles/ (js/nouvel_an_decor.js)

// cat, id, nom, prix (null = jamais vendu), description, offert ('bienvenue' | 'minuit' : le cadeau du serveur qui le donne)
const C = (cat, id, nom, prix, desc, offert = null) => Object.freeze({
  cle: cat + ':' + id, cat, id, nom, rarete: RARETE_NOUVEL_AN, prix, desc, offert,
  // (la traînée n'a pas de modèle 3D : ce sont des particules dessinées par jeu.js, voir TRAINEE_NOUVEL_AN)
  fichier: cat === 'trainee' ? null : FICHIER_COSMETIQUES_NOUVEL_AN, objet: cat === 'trainee' ? null : cat + '_' + id,
  vignette: `modeles/admin/vignettes/${cat}/${id}.webp`,
});

// Les 9, dans l'ordre du tableau du plan (§ 3). Boutique : 7 700 🪙 pour les 7 vendus.
export const COSMETIQUES_NOUVEL_AN = Object.freeze([
  C('chapeau', 'cone_de_minuit', 'Cône de Minuit', null, 'Le chapeau officiel du compte à rebours, avec son pompon doré qui brille.', 'bienvenue'),
  C('chapeau', 'minuit_pile', 'Minuit Pile', 1100, 'Ses aiguilles sont bloquées sur minuit : pour toi, c\'est la fête toute l\'année.'),
  C('dos', 'canon_a_confettis', 'Canon à Confettis', 1000, 'Il ne tire que des confettis. Beaucoup de confettis.'),
  C('dos', 'ballons_2027', 'Ballons 2027', 1200, 'Quatre ballons pour ne jamais oublier l\'année. Ils flottent même sous la pluie.'),
  C('pioche', 'mirliton_geant', 'Mirliton Géant', 800, 'Le plus gros mirliton de l\'île. Il casse les murs au lieu de faire pouet.'),
  C('pioche', 'cierge_etincelant', 'Cierge Étincelant', 900, 'Une pioche qui crépite comme un cierge magique. Elle ne brûle pas, promis.'),
  C('deltaplane', 'bouquet_final', 'Bouquet Final', 1300, 'Une voile couverte de feux d\'artifice, pour finir la chute en beauté.'),
  C('deltaplane', 'voile_de_minuit', 'Voile de Minuit', 1400, 'Un grand cadran dans le ciel : il est toujours l\'heure de faire la fête.'),
  C('trainee', 'pluie_d_etincelles', 'Pluie d\'Étincelles', null, 'Le cadeau de minuit : une pluie d\'étincelles dorées derrière toi.', 'minuit'),
]);

const PAR_CLE = new Map(COSMETIQUES_NOUVEL_AN.map(o => [o.cle, o]));
export const cosmetiqueNouvelAn = cle => PAR_CLE.get(cle) || null;
export const estCosmetiqueNouvelAn = cle => PAR_CLE.has(cle);
// les 7 vendus pendant l'event (« Boutique du Nouvel An ») et les 2 offerts par les cadeaux du serveur
export const CLES_NOUVEL_AN_BOUTIQUE = Object.freeze(COSMETIQUES_NOUVEL_AN.filter(o => !o.offert).map(o => o.cle));
export const CLES_NOUVEL_AN_OFFERTES = Object.freeze(['chapeau:cone_de_minuit', 'trainee:pluie_d_etincelles']);
export const PRIX_BOUTIQUE_NOUVEL_AN = COSMETIQUES_NOUVEL_AN.reduce((s, o) => s + (o.prix || 0), 0); // 7 700

// Pour js/modeles.js : enregistrerAjouts(AJOUTS_MODELES_NOUVEL_AN) → les 8 objets 3D (pas la traînée) chargés depuis
// modeles/nouvel_an_v001.glb à la demande. Toujours enregistrés (même après l'event : ceux qui les ont les gardent).
export const AJOUTS_MODELES_NOUVEL_AN = Object.freeze(COSMETIQUES_NOUVEL_AN.filter(o => o.fichier)
  .map(o => Object.freeze({ cat: o.cat, id: o.id, fichier: o.fichier, objet: o.objet })));

// Pour js/boutique.js, juste après le CATALOGUE : pose sur les 9 lignes L(...) du Nouvel An leur prix (o.prix), « offert »
// (o.offert : jamais vendu, donné par un cadeau du serveur) et o.nouvelAn = true (« en vente seulement pendant l'event »,
// même si l'admin change la rareté). Ne crée aucun objet : renvoie le nombre d'objets complétés (9 si tout est là).
export function completerCatalogueNouvelAn(catalogue) {
  let n = 0;
  for (const o of Array.isArray(catalogue) ? catalogue : []) {
    const c = o && PAR_CLE.get(o.cat + ':' + o.id);
    if (!c) continue;
    if (c.prix != null) o.prix = c.prix;
    o.offert = c.offert || null;
    o.nouvelAn = true;
    n++;
  }
  return n;
}

// La traînée « Pluie d'Étincelles » (dessinée par jeu.js, plan § 11.2) : couleurs, forme de particule (3 = étincelle),
// durée de vie (s) et chute (les étincelles TOMBENT au lieu de monter)
export const TRAINEE_NOUVEL_AN = Object.freeze({ id: 'pluie_d_etincelles', couleurs: Object.freeze(['#ffd23f', '#fff3b0', '#ffffff', '#ff9a1f']), forme: 3, vie: 1.3, chute: 0.6 });

// ---------- APERÇUS (affichage seulement : le SERVEUR décide, crée et donne) ----------
// Les 2 cadeaux « pour tout le monde » (§ 6.1) : mêmes valeurs que NA_CADEAUX de serveur/nouvel_an.py
export const CADEAUX_APERCU = Object.freeze([
  Object.freeze({ nom: 'bienvenue', titre: '🎉 Prêt pour minuit !', dispoLe: 1798585200, pieces: 200, objets: Object.freeze(['chapeau:cone_de_minuit']),
    message: 'Le Nouvel An arrive sur l\'île ! Voici ton Cône de Minuit pour fêter 2027 avec nous.' }),
  Object.freeze({ nom: 'minuit', titre: '🎆 Bonne année 2027 !', dispoLe: 1798758000, pieces: 2027, objets: Object.freeze(['trainee:pluie_d_etincelles']),
    message: 'Bonne année de la part de toute l\'équipe ! Une pluie d\'étincelles pour commencer l\'année en beauté.' }),
]);

// Les 5 bonnes résolutions (§ 6.2) : mêmes valeurs que NA_RESOLUTIONS de serveur/nouvel_an.py.
// unite : 'parties', 'podiums', 'eliminations', 'secondes' (affichées en minutes), 'resolutions'
export const RESOLUTIONS_APERCU = Object.freeze([
  Object.freeze({ id: 'jouer', titre: 'Jouer plus souvent', texte: 'Termine 5 parties.', but: 5, unite: 'parties', pieces: 300, eclats: 0, icone: '🎮' }),
  Object.freeze({ id: 'podium', titre: 'Monter sur le podium', texte: 'Finis 3 fois dans le top 3 (parties d\'au moins 4 joueurs, avec au moins un pote).', but: 3, unite: 'podiums', pieces: 0, eclats: 60, icone: '🏆' }),
  Object.freeze({ id: 'courage', titre: 'Être plus courageux', texte: 'Fais 15 éliminations (10 au plus par partie).', but: 15, unite: 'eliminations', pieces: 400, eclats: 0, icone: '⚡' }),
  Object.freeze({ id: 'endurance', titre: 'Tenir bon', texte: 'Survis 30 minutes en tout (20 min au plus par partie).', but: 1800, unite: 'secondes', pieces: 0, eclats: 50, icone: '⏳' }),
  Object.freeze({ id: 'toutes', titre: 'Tenir toutes ses résolutions', texte: 'Récupère les 4 autres résolutions.', but: 4, unite: 'resolutions', pieces: 1000, eclats: 100, icone: '⭐' }),
]);
export const resolutionApercu = id => RESOLUTIONS_APERCU.find(r => r.id === id) || null;
// Le plus qu'un joueur peut gagner avec les résolutions (pour vérifier les chiffres) : 1 700 🪙 + 210 💠
export const maximumsResolutions = () => RESOLUTIONS_APERCU.reduce((s, r) => ({ pieces: s.pieces + r.pieces, eclats: s.eclats + r.eclats }), { pieces: 0, eclats: 0 });
