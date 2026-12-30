// Espace administrateur de NATX ROYALE.
// Aucun secret ici : la session est un cookie HttpOnly posé par le serveur ; chaque modification envoie le jeton
// anti-CSRF reçu à la connexion et un identifiant d'action (X-Action) contre les doubles clics.
// Le menu ne montre que ce que le rôle permet, mais c'est le SERVEUR qui vérifie la permission à chaque requête.
// Tout le texte venant du serveur passe par textContent (jamais innerHTML).
// Passe : pages « 👑 Passe Royal et gemmes » et « ⚔️ Tournois » (fichier à part, docs/PLAN-PASSE-ROYAL.md § 8.9)
import { installerVuesPasseTournois, vuePasse, vueTournois } from './vues_passe_tournois.js?v=1';
const $ = s => document.querySelector(s);
const VRAIE_ADRESSE = 'https://chrysalide.alwaysdata.net/natx/admin/';
if (/github\.io$/i.test(location.hostname)) location.replace(VRAIE_ADRESSE);
const BASE_API = new URL('../api/admin', location.href).pathname;
const JEU = 'https://natxmans.github.io/natx-royale/';
let CSRF = null, MOI = null;
const PERM = p => !!MOI && MOI.permissions.includes(p);

// ================================================================ outils
function el(tag, attrs = {}, ...enfants) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of enfants.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const svg = (tag, attrs = {}) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

// ---------- Visuels livrés par la session modélisation (dossier visuels/ = copie de modeles/admin/, faite par copier_visuels.py) ----------
// Logo, icônes en trait, badges et cadres de rareté, illustrations des pages, vignettes des cosmétiques.
// Si le dossier n'est pas là, le panel garde ses émojis (VISUELS.ok reste faux) et marche comme avant.
// (Passe : badges et cadres « passe » et « tournoi » copiés de modeles/interface/ par copier_visuels.py)
const VISUELS = { ok: false, dossier: 'visuels/', vignettes: {}, raretes: new Set(['commun', 'rare', 'epique', 'legendaire', 'collab', 'linkcode', 'staff', 'noel', 'passe', 'tournoi']),
  icones: new Set(['tableau', 'joueurs', 'signalements', 'sanctions', 'retours', 'cadeaux', 'cosmetiques', 'boutique', 'esprits', 'evenements', 'annonce', 'admins', 'journal', 'sauvegardes', 'serveur', 'compte', 'robot',
    'tenue', 'chapeau', 'dos', 'pioche', 'deltaplane', 'trainee', 'emote', 'rarete', 'cargaison', 'piece']),
  // icônes livrées dans leur propre fichier (pas dans icones.svg) : dessinées par admin.css (masque, couleur du texte)
  iconesFichier: new Set(['noel', 'passe', 'tournois']), // (Passe / Tournois : .ic-passe et .ic-tournois dans passe_tournois.css)
  // illustration de l'en-tête de chaque page (nom sans extension = la version « _petit.webp »)
  pages: { tableau: 'tableau', joueurs: 'joueurs', boutique: 'boutique', cadeaux: 'cadeaux', esprits: 'esprits_15', evenements: 'cargaisons', annonce: 'evenements', cosmetiques: 'raretes', noel: 'event_noel.svg',
    passe: 'passe_royal.svg', tournois: 'tournois.svg' } }; // Passe / Tournois
let visuelsDemandes = null;
function chargerVisuels() { // une seule fois (dès l'écran de connexion : ce ne sont que des images, sans donnée du jeu)
  return visuelsDemandes || (visuelsDemandes = (async () => {
    try {
      const r = await fetch(VISUELS.dossier + 'vignettes.json?v=21');
      if (!r.ok) return;
      VISUELS.vignettes = (await r.json()).par_cle || {};
      VISUELS.ok = true;
      document.body.classList.add('visuels');
    } catch (e) { /* pas de visuels : émojis */ }
  })());
}
chargerVisuels();
// icône en trait (elle prend la couleur du texte) ; null si l'icône n'existe pas
function icone(id) {
  if (VISUELS.ok && VISUELS.iconesFichier.has(id)) return el('span', { class: 'ic ic-fichier ic-' + id, 'aria-hidden': 'true' });
  if (!VISUELS.ok || !VISUELS.icones.has(id)) return null;
  const s = svg('svg', { class: 'ic', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  s.append(svg('use', { href: VISUELS.dossier + 'icones/icones.svg?v=14#i-' + id }));
  return s;
}
const sansEmoji = titre => titre.replace(/^\S+\s/, '');
// vignette d'un cosmétique (« tenue:ninja ») ; null s'il n'y en a pas
function vignette(cle, classe = 'vig') {
  const chemin = VISUELS.ok && VISUELS.vignettes[cle];
  return chemin ? el('img', { class: classe, src: VISUELS.dossier + chemin + '?v=14', alt: '', loading: 'lazy', width: 256, height: 256 }) : null;
}
const badgeRarete = rarete => (VISUELS.ok && VISUELS.raretes.has(rarete) ? el('img', { class: 'badge-rarete', src: `${VISUELS.dossier}raretes/badge_${rarete}.svg?v=14`, alt: '', width: 20, height: 20 }) : null);
// carte d'un cosmétique : le cadre de sa rareté, sa vignette dans la zone image, son nom en bas
function carteCosmetique(o, rarete) {
  const v = vignette(o.cle, 'carte-cosm-image');
  if (!v || !VISUELS.raretes.has(rarete)) return null;
  return el('div', { class: 'carte-cosm' }, el('img', { class: 'carte-cosm-cadre', src: `${VISUELS.dossier}cadres/cadre_${rarete}.svg?v=14`, alt: '', width: 200, height: 260 }), v, el('span', { class: 'carte-cosm-nom' }, o.nom));
}
// en-tête d'une page : son icône devant le titre, son illustration à droite
function decorerPage(c, p) {
  if (!VISUELS.ok) return;
  const tete = c.querySelector(':scope > header.titre'), h1 = tete && tete.querySelector('h1');
  if (!h1) return;
  const i = icone(p.id);
  if (i) h1.prepend(i, ' ');
  const illus = VISUELS.pages[p.id];
  const fichier = illus && (illus.includes('.') ? `${illus}?v=21` : `${illus}_petit.webp?v=14`); // « event_noel.svg » : le dessin tel quel
  if (illus) { tete.classList.add('illustree'); tete.append(el('img', { class: 'illus-page', src: `${VISUELS.dossier}illustrations/${fichier}`, alt: '', width: 320, height: 180 })); }
}

// ---------- Saison en cours (js/saison.js du jeu, lue par le serveur dans son catalogue) : bandeau du menu + carte du tableau de bord ----------
// Ce qui change pour les joueurs cette saison (pour répondre à leurs questions) ; rien d'affiché pour une saison pas encore décrite ici.
const NOUVEAUTES_SAISON = {
  2: ['Île 2 fois plus grande : 17 lieux, dont le Labo de Bip (il remplace l\'arène)', 'Battle Royale : 49 bots · Éclair : parties de 4 minutes',
    'Cinématique de l\'histoire : une seule fois par saison (on peut la passer)', 'Antenne de Bip offerte à tout le monde · 4 objets LinkCode en boutique',
    'Collab de la saison 1 terminée : plus en vente, ceux qui ont ses objets les gardent'],
};
const ILLUS_COLLAB = { linkcode: 'collab_linkcode_bip.svg' }; // dessin de la collab (visuels/illustrations/)
let SAISON = null;
const couleurSure = c => (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c) ? c : null);
const estCollabSaison = o => !!SAISON?.collab?.rarete && o.rarete === SAISON.collab.rarete && !o.archive;
// « NATX × LINKCODE » (le logo de la collab, en texte)
function logoCollab(s) {
  const l = s?.collab?.logo || [];
  if (l.length === 3) return el('span', { class: 'logo-collab' }, el('b', {}, l[0]), el('i', {}, ` ${l[1]} `), el('em', {}, l[2]));
  return s?.collab?.nom ? el('span', { class: 'logo-collab' }, 'Collab ' + s.collab.nom) : null;
}
function dessinerSaison(s) {
  SAISON = s || null;
  const b = $('#bandeauSaison'), racine = document.documentElement;
  // couleurs de la collab en variables CSS (posées par le CSSOM, permis par la CSP) : bandeau, carte, pastilles, objets
  const c = s?.collab?.couleurs || {};
  for (const k of ['fond', 'bord', 'croix', 'nom', 'lueur']) { const v = couleurSure(c[k]); if (v) racine.style.setProperty('--collab-' + k, v); else racine.style.removeProperty('--collab-' + k); }
  if (!b) return;
  b.classList.toggle('cache', !s);
  if (!s) { b.replaceChildren(); return; }
  b.title = [s.nom, s.titre, s.collab ? 'Collab NATX × ' + s.collab.nom : ''].filter(Boolean).join(' · ');
  b.replaceChildren(el('span', { class: 'saison-ligne' }, el('span', { class: 'saison-num' }, s.nom), el('span', { class: 'saison-titre' }, s.titre)), logoCollab(s));
}
// carte « Saison » du tableau de bord : qui est passé à la saison, collab en cours, collabs terminées (profils envoyés par le jeu)
function panneauSaison(s) {
  if (!s) return null;
  const st = s.stats || {}, rar = s.collab?.rarete;
  const illus = VISUELS.ok && rar && ILLUS_COLLAB[rar] ? el('img', { class: 'saison-illus', src: `${VISUELS.dossier}illustrations/${ILLUS_COLLAB[rar]}?v=20`, alt: '', width: 120, height: 130 }) : null;
  const pc = (n, total) => (total ? `${Math.round(100 * n / total)} % des profils · ` : '');
  const cartes = [];
  if (st.passes !== null && st.passes !== undefined) {
    cartes.push(carteStat(`Passés à la ${s.nom.toLowerCase()}`, `${nombre(st.passes)} / ${nombre(st.profils)}`, 'violet',
      `${pc(st.passes, st.profils)}leur jeu a ${st.objet_offert || 'l\'objet offert'}, offert à tous par le jeu de la saison`));
  }
  if (s.collab) cartes.push(carteStat(`Collab ${s.collab.nom}`, nombre(st.collab_possesseurs), 'cyan', 'joueurs avec au moins un objet acheté ou offert (sans compter le cadeau pour tous)'));
  for (const f of st.collabs_finies || []) cartes.push(carteStat(`${f.nom} (terminée)`, nombre(f.possesseurs), '', `joueurs qui gardent au moins un de ses ${f.objets} objets · plus en vente`));
  const objets = (st.collab_objets || []).map(o => el('li', {}, vignette(o.cle, 'vig mini') || null, el('b', {}, o.nom), ` : ${nombre(o.joueurs)}`, o.gratuit ? el('span', { class: 'petit' }, ' (offert à tous)') : null));
  const nouveautes = NOUVEAUTES_SAISON[s.numero];
  return el('section', { class: 'panneau saison-panneau' },
    el('div', { class: 'saison-tete' }, illus,
      el('div', { class: 'saison-textes' }, el('h2', {}, `${s.nom} · ${s.titre}`), logoCollab(s),
        s.collab?.lieu ? el('p', { class: 'aide' }, `Lieu de la collab sur l'île : ${s.collab.lieu}.`) : null,
        nouveautes ? el('ul', { class: 'liste-simple saison-nouveautes' }, nouveautes.map(t => el('li', {}, t))) : null)),
    cartes.length ? el('div', { class: 'cartes-stats' }, cartes) : null,
    objets.length ? el('div', {}, el('h3', {}, `Objets de la collab ${s.collab?.nom || ''} (joueurs qui les ont)`), el('ul', { class: 'saison-objets' }, objets)) : null,
    el('p', { class: 'aide' }, 'Compté sur les profils que le jeu envoie (au plus toutes les 10 minutes) : indicatif, comme la page Joueurs. Un joueur qui n\'a pas rouvert le jeu depuis la nouvelle saison compte comme « pas encore passé ».'));
}
const date = s => s ? new Date(s * 1000).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const jour = s => s ? new Date(s * 1000).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
const duree = s => s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : s < 86400 ? (s / 3600).toFixed(1) + ' h' : (s / 86400).toFixed(1) + ' j';
const taille = o => o < 1024 ? o + ' o' : o < 1048576 ? (o / 1024).toFixed(1) + ' Ko' : (o / 1048576).toFixed(2) + ' Mo';
const nombre = n => (n ?? 0).toLocaleString('fr-FR');
const versInput = s => { if (!s) return ''; const d = new Date(s * 1000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const depuisInput = v => v ? Math.round(new Date(v).getTime() / 1000) : 0;
const idAction = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
let toastT = null;
function toast(texte, erreur = false) {
  const t = $('#toast');
  t.textContent = texte; t.classList.toggle('erreur-toast', erreur); t.classList.remove('cache');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('cache'), erreur ? 4200 : 2600);
}

async function api(methode, chemin, corps) {
  const r = await fetch(BASE_API + chemin, {
    method: methode, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(CSRF && methode !== 'GET' ? { 'X-CSRF': CSRF, 'X-Action': idAction() } : {}) },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  let d = {};
  try { d = await r.json(); } catch (e) { d = { erreur: `Ce n'est pas le serveur NATX ROYALE (erreur ${r.status}). Ouvre ${VRAIE_ADRESSE}` }; }
  if (r.status === 401 && chemin !== '/connexion') { montrerConnexion(d.erreur); throw new Error(d.erreur || 'Connexion nécessaire.'); }
  if (!r.ok) { const e = new Error(d.erreur || 'Erreur ' + r.status); e.code = r.status; throw e; }
  return d;
}
// bouton occupé pendant l'action (pas de double clic) + message de réussite ou d'erreur
async function action(bouton, f, ok) {
  if (bouton) bouton.disabled = true;
  try { const r = await f(); if (ok) toast(ok); return r; } catch (e) { toast(e.message, true); return null; } finally { if (bouton) bouton.disabled = false; }
}

// Fenêtre de confirmation des actions sensibles : renvoie { confirmation, mot_de_passe } ou null
function demander({ titre, texte, mot = null, mdp = false, bouton = 'Confirmer', danger = true }) {
  return new Promise(resolve => {
    $('#modaleTitre').textContent = titre;
    $('#modaleTexte').textContent = texte || '';
    $('#modaleBlocMot').classList.toggle('cache', !mot);
    $('#modaleConsigne').textContent = mot ? `Tape « ${mot} » pour confirmer` : '';
    $('#modaleMot').value = ''; $('#modaleMdp').value = '';
    $('#modaleBlocMdp').classList.toggle('cache', !mdp);
    $('#modaleOk').textContent = bouton;
    $('#modaleOk').className = 'bouton ' + (danger ? 'danger' : 'principal');
    $('#modale').classList.remove('cache');
    (mot ? $('#modaleMot') : mdp ? $('#modaleMdp') : $('#modaleOk')).focus();
    const fin = v => { $('#modale').classList.add('cache'); $('#modaleForm').onsubmit = null; $('#modaleAnnuler').onclick = null; resolve(v); };
    $('#modaleForm').onsubmit = e => {
      e.preventDefault();
      if (mot && $('#modaleMot').value.trim().toUpperCase() !== mot.toUpperCase()) { $('#modaleMot').focus(); toast(`Tape exactement « ${mot} ».`, true); return; }
      if (mdp && !$('#modaleMdp').value) { $('#modaleMdp').focus(); return; }
      fin({ confirmation: mot || undefined, mot_de_passe: mdp ? $('#modaleMdp').value : undefined });
    };
    $('#modaleAnnuler').onclick = () => fin(null);
  });
}

// petits composants
const carteStat = (titre, valeur, couleur = '', sous = '') => el('div', { class: 'stat ' + couleur }, el('b', {}, valeur), el('span', {}, titre), sous ? el('small', {}, sous) : null);
const panneau = (titre, ...contenu) => el('section', { class: 'panneau' }, titre ? el('h2', {}, titre) : null, ...contenu);
const tableau = (entetes, lignes, vide = 'Rien pour l\'instant.') => el('div', { class: 'table-cadre' },
  el('table', { class: 'table' }, el('thead', {}, el('tr', {}, entetes.map(h => el('th', {}, h)))), el('tbody', {}, lignes)),
  lignes.length ? null : el('p', { class: 'vide grand' }, vide));
const pastille = (texte, type = '') => el('span', { class: 'badge ' + type }, texte);
// Un joueur reconnaissable d'un coup d'œil : 🏷️ surnom (donné par les admins) · pseudo du jeu · code — clic = sa fiche
function personne(q, code) {
  q = q || (code ? { code } : null);
  if (!q || !q.code) return '—';
  return el('a', { href: '#joueur/' + q.code, class: 'personne', title: 'Voir sa fiche' },
    q.surnom ? el('b', { class: 'surnom' }, '🏷️ ' + q.surnom) : null,
    q.pseudo ? el('span', { class: 'pseudo' }, q.pseudo) : null,
    el('span', { class: 'code' }, q.code));
}
// même chose, mais sans lien pour les rôles qui ne voient pas les fiches des joueurs
const personneOuTexte = q => (!q ? '—' : PERM('joueurs.voir') ? personne(q) : el('span', { class: 'personne' }, q.pseudo ? el('span', { class: 'pseudo' }, q.pseudo) : null, el('span', { class: 'code' }, q.code)));
const champ = (libelle, input) => el('label', {}, libelle, input);
const choix = (options, valeur, attrs = {}) => el('select', attrs, Object.entries(options).map(([k, v]) => el('option', { value: k, selected: k === String(valeur) ? true : null }, v)));
function pages(total, page, parPage, aller) {
  const n = Math.max(1, Math.ceil(total / parPage));
  return el('div', { class: 'pages' },
    el('button', { class: 'bouton discret', disabled: page <= 0, onclick: () => aller(page - 1) }, '← Précédents'),
    el('span', {}, `Page ${page + 1} / ${n} · ${nombre(total)} au total`),
    el('button', { class: 'bouton discret', disabled: page + 1 >= n, onclick: () => aller(page + 1) }, 'Suivants →'));
}
function barres(series, couleurs) {
  // histogramme groupé (14 jours) en SVG : series = [{ nom, valeurs:[{x, y}] }]
  const w = 640, h = 180, marge = 22;
  const n = series[0].valeurs.length;
  const max = Math.max(1, ...series.flatMap(s => s.valeurs.map(v => v.y)));
  const g = svg('svg', { viewBox: `0 0 ${w} ${h + 30}`, class: 'graphe', role: 'img', 'aria-label': series.map(s => s.nom).join(', ') });
  const larg = (w - marge) / n, lb = Math.max(2, (larg - 6) / series.length);
  for (let k = 0; k <= 4; k++) {
    const y = h - (h - 10) * k / 4;
    g.append(svg('line', { x1: marge, x2: w, y1: y, y2: y, class: 'grille' }));
    const t = svg('text', { x: 0, y: y + 4, class: 'axe' }); t.textContent = Math.round(max * k / 4); g.append(t);
  }
  series.forEach((s, i) => s.valeurs.forEach((v, j) => {
    const hb = (h - 10) * v.y / max;
    const r = svg('rect', { x: marge + j * larg + 3 + i * lb, y: h - hb, width: lb - 1, height: Math.max(0, hb), rx: 2, fill: couleurs[i] });
    const titre = svg('title'); titre.textContent = `${s.nom} — ${v.x} : ${v.y}`; r.append(titre);
    g.append(r);
  }));
  const pas = Math.max(1, Math.ceil(n / 12));
  series[0].valeurs.forEach((v, j) => {
    if (j % pas) return;
    const t = svg('text', { x: marge + j * larg + 2, y: h + 16, class: 'axe' });
    t.textContent = v.x.includes('T') ? v.x.slice(11) + ' h' : v.x.slice(5).split('-').reverse().join('/');
    g.append(t);
  });
  const legende = el('div', { class: 'legende' }, series.map((s, i) => { const c = el('i'); c.style.background = couleurs[i]; return el('span', {}, c, s.nom); }));
  return el('div', {}, g, legende);
}

// ================================================================ connexion
function montrerConnexion(message = '') {
  CSRF = null; MOI = null;
  $('#ecranAdmin').classList.add('cache');
  $('#ecranConnexion').classList.remove('cache');
  $('#erreurConnexion').textContent = message;
  $('#motDePasse').value = '';
  $('#identifiant').focus();
}
$('#formConnexion').addEventListener('submit', async e => {
  e.preventDefault();
  const b = $('#formConnexion button'); b.disabled = true;
  try {
    const d = await api('POST', '/connexion', { identifiant: $('#identifiant').value, mot_de_passe: $('#motDePasse').value });
    CSRF = d.csrf;
    $('#motDePasse').value = '';
    await demarrer();
  } catch (err) { $('#erreurConnexion').textContent = err.message; }
  b.disabled = false;
});
$('#btnDeconnexion').addEventListener('click', async () => { try { await api('POST', '/deconnexion'); } catch (e) { /* rien */ } montrerConnexion('Tu es déconnecté.'); });

// ================================================================ navigation (menu selon le rôle)
// « c fini noël » (26/12/2026) : la page « Noël Givré » est cachée (ses routes n'existent plus sur le serveur tant que
// NOEL_BRANCHE vaut False dans gestion.py). Le code de la page reste là pour l'an prochain : true ici ET dans gestion.py.
const NOEL_BRANCHE = false;
const PAGES = [
  { id: 'tableau', titre: '📊 Tableau de bord', perm: 'tableau', f: vueTableau },
  { groupe: 'Joueurs' },
  { id: 'joueurs', titre: '👥 Joueurs', perm: 'joueurs.voir', f: vueJoueurs },
  { id: 'signalements', titre: '🚩 Signalements', perm: 'signalements', f: vueSignalements },
  { id: 'sanctions', titre: '⛔ Sanctions', perm: 'joueurs.voir', f: vueSanctions },
  { id: 'robot', titre: '🤖 Robot modérateur', perm: 'signalements', f: vueRobot },
  { id: 'retours', titre: '💬 Avis et bugs', perm: 'retours', f: vueRetours },
  { groupe: 'Le jeu' },
  { id: 'cadeaux', titre: '🎁 Cadeaux', perm: 'cadeaux.voir', f: vueCadeaux },
  { id: 'cosmetiques', titre: '🎩 Cosmétiques', perm: 'cosmetiques.voir', f: vueCosmetiques },
  { id: 'boutique', titre: '🛒 Boutique et promos', perm: 'cosmetiques.voir', f: vueBoutique },
  { id: 'esprits', titre: '✨ Esprits', perm: 'esprits.voir', f: vueEsprits },
  { id: 'evenements', titre: '📦 Cargaisons et événements', perm: 'evenements.voir', f: vueEvenements },
  { id: 'noel', titre: '🎄 Noël Givré', perm: 'evenements.voir', f: vueNoel },
  { id: 'nouvel_an', titre: '🎆 Nouvel An 2027', perm: 'evenements.voir', f: vueNouvelAn }, // Nouvel An 2027
  { id: 'passe', titre: '👑 Passe Royal et gemmes', perm: 'passe.voir', f: vuePasse }, // Passe
  { id: 'tournois', titre: '⚔️ Tournois', perm: 'tournois.voir', f: vueTournois }, // Tournois
  { id: 'modes', titre: '🆚 Nouveaux modes', perm: 'modes.voir', f: vueModes }, // Modes
  { id: 'annonce', titre: '📢 Annonce et bonus', perm: 'annonce', f: vueAnnonce },
  { groupe: 'Sécurité' },
  { id: 'admins', titre: '🛡️ Administrateurs', perm: 'admins.voir', f: vueAdmins },
  { id: 'journal', titre: '📜 Journal d\'audit', perm: 'journal', f: vueJournal },
  { id: 'sauvegardes', titre: '💾 Sauvegardes', perm: 'sauvegardes.voir', f: vueSauvegardes },
  { id: 'serveur', titre: '🖥️ État du serveur', perm: 'serveur', f: vueServeur },
  { id: 'compte', titre: '👤 Mon compte', perm: null, f: vueCompte },
].filter(p => NOEL_BRANCHE || p.id !== 'noel'); // Noël débranché : pas de page « Noël Givré » dans le menu

function dessinerMenu() {
  const nav = $('#navigation');
  nav.replaceChildren();
  let groupe = null;
  for (const p of PAGES) {
    if (p.groupe) { groupe = el('span', { class: 'separateur' }, p.groupe); continue; }
    if (p.perm && !PERM(p.perm)) continue;
    if (groupe) { nav.append(groupe); groupe = null; }
    const i = icone(p.id);
    nav.append(i ? el('a', { href: '#' + p.id, 'data-page': p.id }, i, sansEmoji(p.titre)) : el('a', { href: '#' + p.id, 'data-page': p.id }, p.titre));
  }
}
function menuMobile(ouvrir) {
  document.body.classList.toggle('menu-ouvert', ouvrir);
  $('#btnMenu').setAttribute('aria-expanded', String(ouvrir));
}
$('#btnMenu').addEventListener('click', () => menuMobile(!document.body.classList.contains('menu-ouvert')));
$('#voileMenu').addEventListener('click', () => menuMobile(false));
$('#fermerTiroir').addEventListener('click', fermerTiroir);

let vueActuelle = null;
async function router() {
  if (!MOI) return;
  menuMobile(false);
  fermerTiroir();
  let [id, ...arg] = (location.hash.slice(1) || 'tableau').split('/');
  if (MOI.doit_changer_mdp) id = 'compte';
  let p = PAGES.find(x => x.id === id && (!x.perm || PERM(x.perm)));
  if (id === 'joueur' && PERM('joueurs.voir')) p = { id: 'joueurs', titre: '👥 Joueur', f: () => vueFicheJoueur(decodeURIComponent(arg[0] || '')) };
  if (!p) p = PAGES.find(x => x.id === 'tableau');
  for (const a of document.querySelectorAll('#navigation a')) a.classList.toggle('actif', a.dataset.page === p.id);
  $('#titreMobile').textContent = p.titre.replace(/^\S+\s/, '');
  const c = $('#contenu');
  c.replaceChildren(el('p', { class: 'chargement' }, 'Chargement…'));
  vueActuelle = p.id + arg.join('/');
  const moiVue = vueActuelle;
  try {
    const contenu = await p.f(c);
    if (moiVue !== vueActuelle) return; // l'admin a changé de page entre-temps
    if (contenu) c.replaceChildren(...[].concat(contenu).filter(x => x !== null && x !== undefined && x !== false)); // jamais « null » écrit dans la page
    decorerPage(c, p);
  } catch (e) {
    if (moiVue === vueActuelle) c.replaceChildren(el('p', { class: 'erreur' }, e.message));
  }
  c.focus({ preventScroll: true });
}
window.addEventListener('hashchange', router);
const recharger = () => router();
// Passe / Tournois : les deux pages reçoivent les outils du panel (juste APRÈS « recharger », qui n'existe pas avant)
installerVuesPasseTournois({ el, api, action, demander, pastille, carteStat, nombre, date, duree, recharger, PERM, personneOuTexte, icone, vignette, toast });

function ouvrirTiroir(titre, ...contenu) {
  $('#tiroirTitre').textContent = titre;
  $('#tiroirCorps').replaceChildren(...contenu.filter(x => x !== null && x !== undefined && x !== false));
  $('#tiroir').classList.remove('cache');
}
function fermerTiroir() { $('#tiroir').classList.add('cache'); }

async function demarrer() {
  MOI = await api('GET', '/moi');
  CSRF = MOI.csrf;
  await chargerVisuels();
  $('#nomAdmin').replaceChildren(icone('compte') || '👤', ' ' + MOI.identifiant);
  $('#roleAdmin').textContent = MOI.role_nom;
  dessinerSaison(MOI.saison);
  dessinerMenu();
  $('#ecranConnexion').classList.add('cache');
  $('#ecranAdmin').classList.remove('cache');
  router();
}

// ================================================================ tableau de bord
async function vueTableau() {
  const d = await api('GET', '/tableau');
  const j = d.jeu, s = d.stats || {};
  const cartes = [
    carteStat('Joueurs inscrits', nombre(j.joueurs), 'violet'),
    carteStat('Connectés maintenant', nombre(j.connectes), 'vert', 'vus il y a moins de 2 min'),
    carteStat('Nouveaux comptes', nombre(j.nouveaux_24h), 'cyan', `${nombre(j.nouveaux_7j)} sur 7 jours`),
    carteStat('Actifs (24 h)', nombre(j.actifs_24h), ''),
    carteStat('Parties (24 h)', nombre(j.parties_24h), 'jaune'),
    carteStat('Cadeaux envoyés', nombre(j.cadeaux_envoyes), 'jaune', `${nombre(j.cadeaux_livres)} livrés · ${nombre(j.cadeaux_ouverts)} ouverts`),
    carteStat('Cadeaux pas ouverts', nombre(j.cadeaux_en_attente), ''),
    carteStat('Cosmétiques', nombre(j.cosmetiques_anciens + j.cosmetiques_250_livres), 'cyan', `dont ${j.cosmetiques_250_livres} / ${j.cosmetiques_250_total} nouveaux`),
    carteStat('Esprits obtenus', nombre(j.esprits_obtenus), 'violet'),
    carteStat('Signalements à traiter', nombre(j.signalements_nouveaux), j.signalements_nouveaux ? 'rouge' : ''),
    carteStat('Sanctions en cours', nombre(j.sanctions_actives), ''),
    carteStat('Serveur', j.serveur.erreurs_24h ? `⚠️ ${j.serveur.erreurs_24h} erreur(s)` : '✅ OK', j.serveur.erreurs_24h ? 'rouge' : 'vert', 'démarré il y a ' + duree(j.serveur.depuis_s)),
    carteStat('Sauvegardes', j.sauvegardes.nb ? nombre(j.sauvegardes.nb) : 'aucune', j.sauvegardes.nb ? 'vert' : 'rouge', j.sauvegardes.derniere ? 'dernière : ' + date(j.sauvegardes.derniere) : 'pas encore faite'),
  ];
  if (PERM('retours')) cartes.push(carteStat('Avis à lire', nombre(s.nouveaux), 'cyan'), carteStat('Bugs signalés', nombre(s.bugs), 'rouge'));
  const evs = j.evenements_actifs.length
    ? el('ul', { class: 'liste-simple' }, j.evenements_actifs.map(e => el('li', {}, el('b', {}, '📦 ' + e.nom), ' — jusqu\'au ' + date(e.fin))))
    : el('p', { class: 'vide' }, 'Aucun événement en cours.');
  const serie = d.serie14.map(x => x);
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Tableau de bord'), el('button', { class: 'bouton discret', onclick: recharger }, '↻ Actualiser')),
    el('div', { class: 'cartes-stats' }, cartes),
    panneauSaison(d.saison),
    el('div', { class: 'grille-2' },
      panneau('Les 14 derniers jours', barres([
        { nom: 'Joueurs actifs', valeurs: serie.map(x => ({ x: x.jour, y: x.actifs })) },
        { nom: 'Nouveaux', valeurs: serie.map(x => ({ x: x.jour, y: x.nouveaux })) },
        { nom: 'Parties', valeurs: serie.map(x => ({ x: x.jour, y: x.parties })) },
      ], ['#4fd1ff', '#b552ff', '#ffd23f'])),
      panneau('Activité récente', d.activite.length ? el('ul', { class: 'journal' }, d.activite.map(a => el('li', {}, el('time', {}, date(a.quand)), ' ', a.texte)))
        : el('p', { class: 'vide' }, 'Rien pour l\'instant.'))),
    el('div', { class: 'grille-2' },
      panneau('📦 Événements actifs', evs),
      panneau('✨ Esprits obtenus', Object.keys(j.esprits_par_type).length
        ? el('ul', { class: 'liste-simple' }, Object.entries(j.esprits_par_type).map(([t, n]) => el('li', {}, `${t} : ${n}`)))
        : el('p', { class: 'vide' }, 'Aucun esprit gagné pour l\'instant (cargaisons).'))),
    PERM('retours') && d.populaires.length ? panneau('💡 Suggestions les plus populaires', el('ol', { class: 'populaires' }, d.populaires.map(p => el('li', {}, el('b', {}, '▲ ' + p.votes), ' ', p.texte)))) : null,
  ];
}

// ================================================================ joueurs
const etatJoueurs = { q: '', filtre: '', page: 0 };
const NOMS_SANCTIONS = { avertissement: '⚠️ Avertissement', muet: '🔇 Muet', cadeaux: '🎁 Privé de cadeaux', suspension: '⛔ Suspendu' };
async function vueJoueurs() {
  const p = new URLSearchParams({ q: etatJoueurs.q, filtre: etatJoueurs.filtre, page: etatJoueurs.page });
  const d = await api('GET', '/joueurs?' + p);
  const recherche = el('input', { type: 'search', placeholder: 'Surnom, pseudo (même ancien) ou code joueur (ex. 80FD-FB83)…', value: etatJoueurs.q, maxlength: 40 });
  let minuterie;
  recherche.addEventListener('input', () => { clearTimeout(minuterie); minuterie = setTimeout(() => { etatJoueurs.q = recherche.value; etatJoueurs.page = 0; recharger(); }, 350); });
  const filtre = choix({ '': 'Tous', connectes: '🟢 Connectés', nouveaux: '🆕 Nouveaux (24 h)', sanctionnes: '⛔ Sanctionnés', signales: '🚩 Signalés' }, etatJoueurs.filtre,
    { onchange: e => { etatJoueurs.filtre = e.target.value; etatJoueurs.page = 0; recharger(); } });
  const lignes = d.joueurs.map(j => el('tr', { class: 'cliquable', onclick: () => { location.hash = 'joueur/' + j.code; } },
    el('td', {}, personne({ code: j.code, pseudo: j.pseudo, surnom: j.surnom }), j.connecte ? ' 🟢' : ''), el('td', {}, j.niveau ?? '—'),
    el('td', {}, jour(j.cree_le)), el('td', {}, date(j.vu_le)), el('td', {}, j.parties), el('td', {}, j.cadeaux),
    el('td', {}, j.signalements ? pastille('🚩 ' + j.signalements, 'rouge') : '—'),
    el('td', {}, j.sanctions.map(s => pastille(NOMS_SANCTIONS[s] || s, 'rouge')))));
  setTimeout(() => recherche.focus(), 0);
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Joueurs'), el('span', { class: 'compte' }, nombre(d.total) + ' trouvé(s)')),
    el('p', { class: 'aide' }, 'Les joueurs sont anonymes : un code joueur (visible dans la Boutique du jeu) et le pseudo que leur jeu déclare. ',
      'Le profil (niveau, inventaire, esprits) est celui envoyé par leur jeu : il est indicatif, pas vérifié.'),
    el('div', { class: 'filtres' }, recherche, filtre),
    tableau(['Joueur', 'Niveau', 'Arrivé le', 'Vu le', 'Parties', 'Cadeaux', 'Signalé', 'Sanctions'], lignes, 'Aucun joueur.'),
    pages(d.total, d.page, 50, n => { etatJoueurs.page = n; recharger(); }),
  ];
}

async function vueFicheJoueur(code) {
  const c = code.replace(/[^0-9A-Fa-f]/g, '').toLowerCase();
  const d = await api('GET', '/joueurs/j' + c);
  const p = d.profil;
  const blocs = [];
  const q = d.qui || {};
  blocs.push(el('header', { class: 'titre' }, el('h1', {}, (q.surnom ? '🏷️ ' + q.surnom : p?.pseudo || 'Joueur') + ' '),
    q.surnom && p?.pseudo ? el('span', { class: 'pseudo gros' }, 'pseudo : ' + p.pseudo) : null, el('span', { class: 'code gros' }, d.code),
    d.connecte ? pastille('🟢 connecté', 'vert') : null, el('a', { class: 'bouton discret', href: '#joueurs' }, '← Tous les joueurs')));
  blocs.push(el('div', { class: 'cartes-stats' },
    carteStat('Arrivé le', jour(d.cree_le)), carteStat('Vu le', date(d.vu_le)), carteStat('Niveau', p ? p.niveau : '—', 'jaune'),
    carteStat('Pièces (déclarées)', p ? nombre(p.pieces) : '—', 'jaune'), carteStat('Objets', p ? p.possedes.length : '—', 'cyan'),
    carteStat('Éclats d\'esprit 💠', d.eclats ? `${nombre(d.eclats.solde)} (gagnés ${nombre(d.eclats.gagnes)}, dépensés ${nombre(d.eclats.depenses)})` : '—', 'cyan'),
    carteStat('Esprits améliorés', d.niveaux_esprits && Object.keys(d.niveaux_esprits).length ? Object.entries(d.niveaux_esprits).map(([t, n]) => `${t} ${'★'.repeat(n)}`).join(', ') : 'aucun', 'jaune'),
    carteStat('Esprits perdus', d.esprits_perdus && d.esprits_perdus.length ? d.esprits_perdus.join(', ') : 'aucun', 'rouge'),
    carteStat('Règles 📜', d.regles && d.regles.version ? 'version ' + d.regles.version : 'pas encore acceptées', d.regles && d.regles.a_jour ? 'vert' : 'rouge',
      d.regles && d.regles.accepte_le ? 'acceptées le ' + date(d.regles.accepte_le) + (d.regles.a_jour ? '' : ' · version actuelle : ' + d.regles.actuelle)
        : 'version actuelle : ' + (d.regles ? d.regles.actuelle : '—')),
    carteStat('Parties', p?.stats?.parties ?? d.parties.length, ''), carteStat('Avis envoyés', d.retours, ''),
    carteStat('Sanctions en cours', d.sanctions_actives.length ? d.sanctions_actives.map(s => NOMS_SANCTIONS[s] || s).join(', ') : 'aucune', d.sanctions_actives.length ? 'rouge' : 'vert')));
  const actions = el('div', { class: 'actions' });
  if (PERM('cadeaux.creer')) actions.append(el('a', { class: 'bouton', href: '#cadeaux', onclick: () => { brouillonCadeau.cible = 'joueur'; brouillonCadeau.joueur = d.code; } }, '🎁 Offrir un cadeau'));
  if (PERM('joueurs.sanctionner')) actions.append(el('button', { class: 'bouton danger', onclick: () => formSanction(d.code) }, '⛔ Sanctionner'));
  blocs.push(actions);
  blocs.push(panneauQuiEstCe(d));
  blocs.push(panneauCompte(d));
  if (p) {
    const parCat = {};
    for (const o of p.possedes) (parCat[o.cle.split(':')[0]] ||= []).push(o.nom);
    blocs.push(el('div', { class: 'grille-2' },
      panneau('🎒 Inventaire (déclaré par le jeu le ' + date(p.maj_le) + ')', Object.keys(parCat).length
        ? el('div', { class: 'inventaire' }, Object.entries(parCat).map(([cat, noms]) => el('details', {}, el('summary', {}, `${cat} (${noms.length})`), el('p', {}, noms.join(', ')))))
        : el('p', { class: 'vide' }, 'Rien.'),
      el('h3', {}, 'Équipé'), el('p', {}, Object.entries(p.equipe).map(([k, v]) => `${k} : ${v}`).join(' · ') || '—')),
      panneau('✨ Esprits', p.esprits.length ? el('ul', { class: 'liste-simple' }, p.esprits.map(e => el('li', {}, `${e.type} (${e.rarete}) × ${e.n}`))) : el('p', { class: 'vide' }, 'Aucun esprit dans sa collection.'),
        d.esprits_obtenus.length ? el('p', { class: 'aide' }, `${d.esprits_obtenus.length} gagné(s) dans des cargaisons (serveur).`) : null)));
  } else blocs.push(panneau('Profil', el('p', { class: 'vide' }, 'Son jeu n\'a pas encore envoyé de profil (ancienne version du jeu ?).')));
  blocs.push(el('div', { class: 'grille-2' },
    panneau('🎁 Cadeaux', tableau(['Cadeau', 'De', 'Reçu', 'Ouvert'], d.cadeaux.map(x => el('tr', {}, el('td', {}, x.titre), el('td', {}, x.expediteur), el('td', {}, date(x.recu_le)),
      el('td', {}, x.annule_le ? pastille('annulé', 'gris') : x.ouvert_le ? date(x.ouvert_le) : pastille('pas ouvert', 'jaune')))), 'Aucun cadeau.')),
    panneau('📅 Historique des connexions (30 jours)', tableau(['Jour', 'Première', 'Dernière', 'Sessions'], d.connexions.map(x => el('tr', {}, el('td', {}, x.jour),
      el('td', {}, new Date(x.premiere * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })),
      el('td', {}, new Date(x.derniere * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })), el('td', {}, x.nb))), 'Aucune connexion notée.'))));
  blocs.push(el('div', { class: 'grille-2' },
    panneau('🚩 Signalements reçus', tableau(['Date', 'Motif', 'Texte', 'Statut'], d.signalements_recus.map(x => el('tr', {}, el('td', {}, date(x.cree_le)), el('td', {}, x.motif), el('td', {}, x.texte || '—'), el('td', {}, x.statut))), 'Aucun.')),
    panneau('🎮 Dernières parties', tableau(['Date', 'Mode', 'Joueurs', 'Place', 'Élim.'], d.parties.map(x => el('tr', {}, el('td', {}, date(x.cree_le)), el('td', {}, x.mode_nom || x.mode /* Modes : nom du mode (+ carte) */), el('td', {}, x.nb_joueurs), el('td', {}, x.place || '—'), el('td', {}, x.kills))), 'Aucune partie envoyée.'))));
  blocs.push(panneau('⛔ Sanctions (historique complet)', tableau(['Type', 'Motif', 'Début', 'Fin', 'Par', 'État', ''], d.sanctions.map(s => el('tr', {},
    el('td', {}, NOMS_SANCTIONS[s.type] || s.type), el('td', {}, s.motif), el('td', {}, date(s.debut)), el('td', {}, s.fin ? date(s.fin) : 'sans limite'), el('td', {}, s.par || '—'),
    el('td', {}, s.active ? pastille('en cours', 'rouge') : s.leve_le ? pastille('levée le ' + jour(s.leve_le) + (s.leve_par_nom ? ' par ' + s.leve_par_nom : ''), 'gris') : pastille('terminée', 'gris')),
    el('td', {}, s.active && PERM('joueurs.sanctionner') ? el('button', { class: 'bouton discret', onclick: e => leverSanction(s.id, e.target) }, 'Lever') : null))), 'Aucune sanction.')));
  blocs.push(panneau('📜 Historique des interventions', d.interventions.length ? el('ul', { class: 'journal' }, d.interventions.map(i => el('li', {}, el('time', {}, date(i.cree_le)), ' ', el('b', {}, i.par || 'serveur'), ' : ', i.action)))
    : el('p', { class: 'vide' }, 'Aucune intervention.')));
  return blocs;
}

// Surnom et note privés : pour que tous les admins sachent qui est derrière un code
function panneauQuiEstCe(d) {
  const modif = PERM('joueurs.sanctionner');
  const surnom = el('input', { maxlength: 30, value: d.qui?.surnom || '', placeholder: 'Ex. : Amir (pote de Nathan)', disabled: !modif });
  const note = el('input', { maxlength: 300, value: d.note || '', placeholder: 'Ex. : joue sur le Samsung de son frère', disabled: !modif });
  const b = modif ? el('button', { class: 'bouton principal' }, 'Enregistrer') : null;
  if (b) b.onclick = async () => { if (await action(b, () => api('POST', `/joueurs/j${d.code.replace('-', '').toLowerCase()}/surnom`, { surnom: surnom.value, note: note.value }), 'Surnom enregistré.')) recharger(); };
  const pseudos = d.pseudos || [];
  return panneau('🏷️ Qui est-ce ?',
    d.staff ? el('p', { class: 'alerte staff' }, `🛡️ Compte joueur de l'admin « ${d.staff.admin} » (${d.staff.role_nom})${d.staff.actif ? '' : ' — compte admin désactivé'}. Il porte la Tenue Staff.`) : null,
    el('p', { class: 'aide' }, 'Visible seulement par les admins, jamais dans le jeu. Le surnom s\'affiche partout dans le panel (joueurs, cadeaux, signalements, sanctions, journal) et sert à la recherche.'),
    el('div', { class: 'form-grille' }, champ('Surnom', surnom), champ('Note privée', note)), b ? el('div', { class: 'actions' }, b) : null,
    el('h3', {}, 'Pseudos utilisés dans le jeu'),
    pseudos.length ? el('ul', { class: 'liste-simple' }, pseudos.map(x => el('li', {}, el('b', {}, x.pseudo), ` — du ${jour(x.premier)} au ${jour(x.dernier)}`)))
      : el('p', { class: 'vide' }, 'Pas encore connu (le jeu l\'envoie avec le profil).'));
}

// Sauvegarde en ligne du joueur + nouveau code de sauvegarde (s'il a perdu le sien)
function panneauCompte(d) {
  const c = d.compte || {};
  const b = PERM('joueurs.compte') ? el('button', { class: 'bouton' }, '🔑 Faire un nouveau code de sauvegarde') : null;
  if (b) b.onclick = async () => {
    const conf = await demander({ titre: 'Nouveau code de sauvegarde', texte: `Pour ${d.qui?.surnom || d.profil?.pseudo || d.code}. Son ancien code ne marchera plus. Donne-le-lui en privé : avec ce code, on joue avec son compte.`, mot: 'CONFIRMER' });
    const r = conf && await action(b, () => api('POST', `/joueurs/j${d.code.replace('-', '').toLowerCase()}/code-sauvegarde`, conf));
    if (r) ouvrirTiroir('Code de sauvegarde', el('p', {}, `Pour ${d.code}. Il le tape dans le jeu : ⚙️ Paramètres → 👤 Compte → « Récupérer mon compte ».`),
      el('code', { class: 'mdp-provisoire' }, r.code), el('p', { class: 'aide' }, "Ce code ne sera plus affiché ici. Il remplace l'ancien."));
  };
  return panneau('☁️ Compte et sauvegarde',
    el('ul', { class: 'liste-simple' },
      el('li', {}, c.sauvegarde ? `Sauvegarde en ligne : oui (version ${c.rev}, ${Math.round((c.taille || 0) / 1024)} Ko, le ${date(c.maj_le)})` : "Sauvegarde en ligne : pas encore (son jeu n'a pas la dernière version, ou n'a pas encore joué)."),
      el('li', {}, c.code ? `Code de sauvegarde : créé le ${date(c.code_cree_le)} (le serveur ne peut pas le relire)` : 'Code de sauvegarde : pas encore créé')),
    el('p', { class: 'aide' }, 'Un joueur qui a perdu son code (ou qui change de téléphone) : fais-lui un nouveau code et donne-le-lui en privé.'), b);
}

function formSanction(code) {
  const types = MOI.types_sanctions;
  const type = choix(types, 'avertissement');
  const motif = el('textarea', { rows: 3, maxlength: 300, placeholder: 'Ex. : insultes dans la discussion le 21/11' });
  const dureeS = choix({ 1: '1 heure', 24: '1 jour', 72: '3 jours', 168: '1 semaine', 720: '30 jours', 0: 'Sans limite de durée' }, '24');
  const b = el('button', { class: 'bouton danger' }, 'Appliquer la sanction');
  b.onclick = async () => {
    const corps = { joueur: code, type: type.value, motif: motif.value, duree_heures: +dureeS.value };
    if (type.value === 'suspension' || (+dureeS.value === 0 && type.value !== 'avertissement')) {
      const c = await demander({ titre: 'Sanction lourde', texte: `${types[type.value]} pour ${code} (${dureeS.selectedOptions[0].textContent}).`, mot: 'CONFIRMER' });
      if (!c) return;
      corps.confirmation = c.confirmation;
    }
    if (await action(b, () => api('POST', '/sanctions', corps), 'Sanction appliquée.')) { fermerTiroir(); recharger(); }
  };
  ouvrirTiroir('Sanctionner ' + code, el('div', { class: 'bloc' },
    champ('Type', type), champ('Motif (le joueur le verra)', motif), champ('Durée (sauf avertissement)', dureeS),
    el('p', { class: 'aide' }, 'Avertissement : message affiché une fois dans le jeu. Muet : plus d\'avis, de votes ni de signalements. ',
      'Privé de cadeaux : plus de cadeaux, codes ni cargaisons. Suspendu : tout le serveur + plus de parties en ligne (contrôle fait par le jeu).'),
    el('div', { class: 'actions' }, b)));
}
async function leverSanction(id, bouton) {
  const c = await demander({ titre: 'Lever la sanction', texte: 'La sanction s\'arrête tout de suite.', bouton: 'Lever', danger: false });
  if (!c) return;
  if (await action(bouton, () => api('POST', `/sanctions/${id}/lever`, { motif: 'Levée depuis le panel' }), 'Sanction levée.')) recharger();
}

async function vueSanctions() {
  const actives = location.hash.includes('toutes') ? '0' : '1';
  const d = await api('GET', '/sanctions?actives=' + actives);
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Journal des sanctions'),
      el('a', { class: 'bouton discret', href: actives === '1' ? '#sanctions/toutes' : '#sanctions' }, actives === '1' ? 'Voir aussi les anciennes' : 'Seulement celles en cours')),
    tableau(['Joueur', 'Type', 'Motif', 'Début', 'Fin', 'Par', 'État', ''], d.sanctions.map(s => el('tr', {},
      el('td', {}, personne(s.joueur_qui, s.joueur)), el('td', {}, NOMS_SANCTIONS[s.type] || s.type), el('td', {}, s.motif),
      el('td', {}, date(s.debut)), el('td', {}, s.fin ? date(s.fin) : 'sans limite'), el('td', {}, s.par || '—'),
      el('td', {}, s.active ? pastille('en cours', 'rouge') : pastille(s.leve_le ? 'levée' : 'terminée', 'gris')),
      el('td', {}, s.active && PERM('joueurs.sanctionner') ? el('button', { class: 'bouton discret', onclick: e => leverSanction(s.id, e.target) }, 'Lever') : null))), 'Aucune sanction.'),
  ];
}

// ================================================================ robot modérateur (serveur/robot.py)
// Il passe tout seul une fois par jour : signalements (il regarde les parties du joueur signalé), avis (spam, bugs très votés).
const MOTIFS_SIGNAL = { triche: 'Triche', insultes: 'Insultes ou harcèlement', pseudo: 'Pseudo inapproprié', antijeu: 'Anti-jeu', autre: 'Autre' };
const NOMS_DECISION = { traite: ['traité', 'vert'], en_cours: ['à vérifier par un humain', 'jaune'], rejete: ['rejeté', 'gris'] };
function blocRapport(r, ouvert) {
  const d = r.details || {}, av = d.avis || {};
  const sig = (d.signalements || []).map(s => el('li', {}, pastille(...(NOMS_DECISION[s.decision] || [s.decision, 'gris'])), ' ',
    el('b', {}, MOTIFS_SIGNAL[s.motif] || s.motif), ' · ', s.qui ? personne(s.qui) : (s.joueur || 'joueur introuvable'), el('div', { class: 'petit' }, s.note)));
  const sanc = (d.sanctions || []).map(s => el('li', {}, pastille(s.type === 'avertissement' ? 'avertissement' : `suspension ${s.heures} h`, 'rouge'), ' ',
    s.qui ? personne(s.qui) : s.joueur, ` — règle ${s.regle}`));
  const regarder = (d.a_regarder || []).map(t => el('li', {}, t));
  const recomp = (d.recompenses || []).map(x => el('li', {}, x.qui ? personne(x.qui) : x.joueur, ` : +${x.pieces} pièces (il avait signalé ${x.tricheur})`));
  const spam = (av.spam || []).map(a => el('li', {}, `Avis #${a.id} caché (${a.raison}) : « ${a.texte} »`));
  const etude = (av.a_etudier || []).map(a => el('li', {}, `Avis #${a.id} (${a.categorie}, ${a.votes} votes) → À étudier : « ${a.texte} »`));
  const top = (av.top || []).map(a => el('li', {}, `${a.votes} 👍 · ${a.categorie} · « ${a.texte} »`));
  const section = (titre, items) => (items.length ? [el('h3', {}, titre), el('ul', { class: 'liste-simple' }, items)] : []);
  return el('details', { class: 'rapport-robot', open: ouvert ? true : null },
    el('summary', {}, el('b', {}, date(r.cree_le)), ' · ', el('span', { class: 'petit' }, r.declenche || ''), el('div', {}, r.resume)),
    ...section('👀 À regarder par un humain', regarder), ...section('⛔ Sanctions données', sanc), ...section('🎁 Récompenses (signalement d’un vrai tricheur)', recomp), ...section('🚩 Signalements', sig),
    ...section('🧹 Avis cachés (spam)', spam), ...section('📌 Avis passés « À étudier »', etude), ...section('🏆 Avis les plus votés', top),
    !regarder.length && !sanc.length && !sig.length && !spam.length && !etude.length ? el('p', { class: 'vide' }, 'Rien à signaler ce jour-là.') : null);
}
async function vueRobot() {
  const d = await api('GET', '/robot');
  const peutRegler = PERM('robot.regler');
  const actif = el('input', { type: 'checkbox', checked: d.reglages.actif, disabled: !peutRegler });
  const suspendre = el('input', { type: 'checkbox', checked: d.reglages.peut_suspendre, disabled: !peutRegler });
  const heure = choix(Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, `${h} h`])), d.reglages.heure, { disabled: !peutRegler });
  const recompense = el('input', { type: 'number', min: 0, max: 2000, step: 50, value: d.reglages.recompense, disabled: !peutRegler });
  const enregistrer = peutRegler ? el('button', { class: 'bouton principal' }, 'Enregistrer') : null;
  if (enregistrer) enregistrer.onclick = async () => {
    if (await action(enregistrer, () => api('POST', '/robot/reglages', { actif: actif.checked, peut_suspendre: suspendre.checked, heure: +heure.value, recompense: +recompense.value }), 'Réglages du robot enregistrés.')) recharger();
  };
  const lancer = el('button', { class: 'bouton' }, '▶️ Le faire passer maintenant');
  lancer.onclick = async () => { const r = await action(lancer, () => api('POST', '/robot/lancer', {})); if (r) { toast(r.resume); recharger(); } };
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Robot modérateur'), el('span', { class: 'compte' }, d.reglages.actif ? 'allumé' : 'éteint')),
    el('div', { class: 'grille-2' },
      panneau('🤖 Ce qu\'il fait',
        el('p', { class: 'aide' }, `Il passe tout seul une fois par jour, à la première visite du jeu ou du panel après ${d.reglages.heure} h (dernier passage automatique : ${d.dernier_jour || 'jamais'}). Personne n'a besoin d'être connecté.`),
        el('ul', { class: 'liste-simple' },
          el('li', {}, 'Signalement de triche : il regarde les 30 dernières parties et les statistiques du joueur. Résultat impossible → sanction. Seulement suspect → il te le laisse.'),
          el('li', {}, 'Insultes, anti-jeu : la discussion n\'est pas enregistrée, donc il attend que plusieurs joueurs DIFFÉRENTS signalent la même personne.'),
          el('li', {}, 'Pseudo : il cherche les gros mots et les faux « admin / staff ».'),
          el('li', {}, 'Avis : il cache le spam et met « À étudier » les bugs (3 votes) et les idées (5 votes).'),
          el('li', {}, 'Échelle : avertissement → suspension 24 h → 3 jours. Jamais plus, jamais le staff, une seule sanction par joueur et par jour.'),
          el('li', {}, 'Récompense : quand la triche est PROUVÉE par les parties, les joueurs qui l’avaient signalée reçoivent des pièces dans leur boîte de cadeaux (les 5 premiers, une fois par tricheur, 3 fois par semaine au plus, jamais le compte du tricheur lui-même).')),
        el('p', { class: 'aide' }, 'Tu peux lever n\'importe quelle sanction du robot dans ⛔ Sanctions. Tout ce qu\'il fait est dans le journal d\'audit (catégorie « robot »).'),
        el('div', { class: 'actions' }, lancer)),
      panneau('⚙️ Réglages', el('label', { class: 'ligne' }, actif, ' Robot allumé'), el('label', { class: 'ligne' }, suspendre, ' Il a le droit de suspendre (sinon : seulement des avertissements)'),
        champ('Heure du passage', heure), champ('Récompense pour avoir signalé un vrai tricheur (pièces, 0 = aucune)', recompense), enregistrer ? el('div', { class: 'actions' }, enregistrer) : el('p', { class: 'aide' }, 'Seuls les admins et super admins changent ces réglages.'),
        el('h3', {}, '📜 Règles qu\'il applique'), el('ol', { class: 'liste-simple' }, d.regles.map(r => el('li', {}, r.titre))))),
    panneau('🗓️ Rapports (les 30 derniers)', d.rapports.length ? d.rapports.map((r, i) => blocRapport(r, i === 0)) : el('p', { class: 'vide' }, 'Le robot n\'est pas encore passé.')),
  ];
}

const etatSignal = { statut: 'nouveau' };
async function vueSignalements() {
  const d = await api('GET', '/signalements?statut=' + etatSignal.statut);
  const filtre = choix({ '': 'Tous', ...d.statuts }, etatSignal.statut, { onchange: e => { etatSignal.statut = e.target.value; recharger(); } });
  const lignes = d.signalements.map(s => {
    const statut = choix(d.statuts, s.statut);
    const note = el('input', { placeholder: 'Note pour l\'équipe', value: s.note || '', maxlength: 500 });
    const b = el('button', { class: 'bouton' }, 'Enregistrer');
    b.onclick = async () => { if (await action(b, () => api('POST', '/signalements/' + s.id, { statut: statut.value, note: note.value }), 'Signalement mis à jour.')) recharger(); };
    return el('tr', {}, el('td', {}, date(s.cree_le)), el('td', {}, s.motif_nom), el('td', {}, s.texte || '—'),
      el('td', {}, s.cible ? personne(s.cible_qui, s.cible) : (s.cible_pseudo || '?'), s.cible_pseudo ? el('div', { class: 'petit' }, `pseudo dans la partie : ${s.cible_pseudo}`) : null,
        s.cible_deja_signale > 1 ? el('div', {}, pastille(`signalé ${s.cible_deja_signale} fois`, 'rouge')) : null),
      el('td', {}, personne(s.auteur_qui, s.auteur)),
      el('td', {}, PERM('signalements') ? el('div', { class: 'ligne-form' }, statut, note, b) : s.statut));
  });
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Signalements'), el('span', { class: 'compte' }, nombre(d.total))),
    el('p', { class: 'aide' }, "Envoyés depuis le jeu (bouton 🚩 du classement). Le joueur signalé est retrouvé par une référence anonyme. Le robot 🤖 les lit tous les jours : ses notes commencent par 🤖. Dès que tu enregistres un signalement toi-même, il n'y touche plus."),
    el('div', { class: 'filtres' }, filtre),
    tableau(['Date', 'Motif', 'Texte', 'Joueur signalé', 'Par', 'Traitement'], lignes, 'Aucun signalement.'),
  ];
}

// ================================================================ avis et bugs (fonctions d'avant, gardées)
const filtres = { groupe: '', categorie: '', statut: '', public: '', q: '', tri: 'recent', page: 0, spam: '0' };
const NOMS_STATUTS = { nouveau: 'Nouveau', a_etudier: 'À étudier', en_cours: 'En cours', accepte: 'Accepté', refuse: 'Refusé', corrige: 'Corrigé' };
async function vueRetours() {
  const p = new URLSearchParams();
  for (const k of Object.keys(filtres)) if (filtres[k] !== '' && filtres[k] !== null) p.set(k, filtres[k]);
  const d = await api('GET', '/retours?' + p);
  const maj = (k, v) => { filtres[k] = v; filtres.page = 0; recharger(); };
  const recherche = el('input', { type: 'search', placeholder: 'Mot ou numéro…', value: filtres.q, maxlength: 80 });
  let t; recherche.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => maj('q', recherche.value), 350); });
  const groupe = choix({ '': 'Tous les retours', bugs: '🐞 Bugs', idees: '💡 Idées et avis', spam: '🚫 Spams' }, filtres.spam === '1' ? 'spam' : filtres.groupe,
    { onchange: e => { const v = e.target.value; filtres.groupe = v === 'spam' ? '' : v; filtres.spam = v === 'spam' ? '1' : '0'; filtres.page = 0; recharger(); } });
  const cat = choix({ '': 'Toutes les catégories', ...MOI.categories }, filtres.categorie, { onchange: e => maj('categorie', e.target.value) });
  const st = choix({ '': 'Tous les statuts', ...NOMS_STATUTS }, filtres.statut, { onchange: e => maj('statut', e.target.value) });
  const tri = choix({ recent: 'Plus récents', ancien: 'Plus anciens', votes: 'Plus de votes', note: 'Meilleure note' }, filtres.tri, { onchange: e => maj('tri', e.target.value) });
  const purge = filtres.spam === '1' ? el('button', { class: 'bouton danger', onclick: async e => {
    const c = await demander({ titre: 'Supprimer tous les spams', texte: 'Ils seront effacés pour de bon.', mot: 'CONFIRMER' });
    if (c && await action(e.target, () => api('POST', '/spams/purger', c), 'Spams supprimés.')) recharger();
  } }, 'Supprimer tous les spams') : null;
  const lignes = d.retours.map(r => el('tr', { class: 'cliquable', onclick: () => ouvrirRetour(r.id) },
    el('td', {}, '#' + r.id), el('td', {}, date(r.cree_le)), el('td', {}, MOI.categories[r.categorie] || r.categorie),
    el('td', {}, r.note ? '★'.repeat(r.note) : '—'), el('td', { class: 'texte-court' }, r.texte_public || r.texte || '—'),
    el('td', {}, pastille(NOMS_STATUTS[r.statut], 'st-' + r.statut)), el('td', {}, r.votes), el('td', {}, r.public ? '👁️' : '')));
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Avis, bugs et idées'), el('span', { class: 'compte' }, nombre(d.total))),
    el('div', { class: 'filtres' }, recherche, groupe, cat, st, tri, purge),
    tableau(['N°', 'Date', 'Catégorie', 'Note', 'Message', 'Statut', 'Votes', 'Public'], lignes, 'Aucun retour ici.'),
    pages(d.total, d.page, 50, n => { filtres.page = n; recharger(); }),
  ];
}
async function ouvrirRetour(id) {
  let r;
  try { r = await api('GET', '/retours/' + id); } catch (e) { toast(e.message, true); return; }
  const statut = choix(NOMS_STATUTS, r.statut);
  const publie = el('input', { type: 'checkbox', checked: !!r.public });
  const textePublic = el('textarea', { rows: 3, maxlength: 300, value: r.texte_public || '', placeholder: 'Laisser vide pour le message d\'origine' });
  const note = el('textarea', { rows: 3, maxlength: 2000, placeholder: 'Note pour l\'équipe…' });
  const enregistrer = el('button', { class: 'bouton principal' }, 'Enregistrer');
  enregistrer.onclick = async () => { if (await action(enregistrer, () => api('POST', '/retours/' + id, { statut: statut.value, public: publie.checked, texte_public: textePublic.value }), 'Enregistré.')) { ouvrirRetour(id); recharger(); } };
  const spam = el('button', { class: 'bouton discret' }, r.spam ? 'Pas un spam' : 'Marquer comme spam');
  spam.onclick = async () => { if (await action(spam, () => api('POST', '/retours/' + id, { spam: !r.spam }), 'Fait.')) { fermerTiroir(); recharger(); } };
  const suppr = el('button', { class: 'bouton danger' }, 'Supprimer');
  suppr.onclick = async () => { const c = await demander({ titre: 'Supprimer ce retour', texte: 'Il sera effacé pour de bon.' }); if (c && await action(suppr, () => api('DELETE', '/retours/' + id), 'Supprimé.')) { fermerTiroir(); recharger(); } };
  const ajoutNote = el('button', { class: 'bouton' }, 'Ajouter la note');
  ajoutNote.onclick = async () => { if (await action(ajoutNote, () => api('POST', `/retours/${id}/notes`, { texte: note.value }), 'Note ajoutée.')) ouvrirRetour(id); };
  ouvrirTiroir(`Retour #${id}`,
    el('div', { class: 'meta' }, `${MOI.categories[r.categorie] || r.categorie} · ${date(r.cree_le)} · ${r.plateforme || '?'} · v${r.version_jeu || '?'} · joueur `,
      personne(r.joueur_qui, r.joueur_code), ` · ${r.votes} vote(s) · ${r.autres_du_joueur} autre(s) avis de ce joueur`),
    el('blockquote', { class: 'texte' }, r.texte || '(pas de texte)'),
    el('div', { class: 'bloc' }, champ('Statut', statut), el('label', { class: 'ligne' }, publie, 'Publier pour que les joueurs votent'), champ('Texte affiché aux joueurs', textePublic),
      el('div', { class: 'actions' }, enregistrer, spam, suppr)),
    el('div', { class: 'bloc' }, el('h3', {}, 'Notes internes (jamais visibles par les joueurs)'),
      el('ul', { class: 'notes' }, r.notes.map(n => el('li', {}, el('b', {}, n.auteur || '?'), ' · ', date(n.cree_le), el('p', {}, n.texte)))), note, ajoutNote),
    el('div', { class: 'bloc' }, el('h3', {}, 'Historique'), el('ul', { class: 'journal' }, r.journal.map(j => el('li', {}, el('time', {}, date(j.cree_le)), ' ', j.auteur || '?', ' : ', j.action)))));
}

// ================================================================ cadeaux
const brouillonCadeau = { cible: 'tous', joueur: '', objets: new Set() };
let CATALOGUE = null;
async function catalogue() { if (!CATALOGUE) CATALOGUE = await api('GET', '/catalogue'); return CATALOGUE; }
const etatCadeaux = { q: '', origine: '', etat: '', page: 0 };
async function vueCadeaux() {
  const [d, cat] = await Promise.all([api('GET', '/cadeaux?' + new URLSearchParams(etatCadeaux)), catalogue()]);
  const blocs = [el('header', { class: 'titre' }, el('h1', {}, 'Cadeaux'), el('button', { class: 'bouton discret', onclick: recharger }, '↻ Actualiser'))];
  if (PERM('cadeaux.creer')) blocs.push(formCadeau(cat, d.expediteur_defaut));
  const recherche = el('input', { type: 'search', placeholder: 'Titre, expéditeur, code cadeau, code joueur ou pseudo…', value: etatCadeaux.q, maxlength: 40 });
  let t; recherche.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { etatCadeaux.q = recherche.value; etatCadeaux.page = 0; recharger(); }, 400); });
  const origine = choix({ '': 'Toutes les origines', admin: 'Envoyés par l\'équipe', cargaison: 'Gagnés dans une cargaison', export: 'Esprits exportés sur un autel', robot: 'Récompenses du robot', noel: 'Calendrier de Noël', nouvel_an: 'Nouvel An 2027' }, etatCadeaux.origine,
    { onchange: e => { etatCadeaux.origine = e.target.value; recharger(); } });
  // un cadeau que tous ses destinataires ont ouvert sort tout seul de la liste ; on peut quand même les revoir
  const etat = choix({ '': 'Cadeaux en cours', ouverts: `Cadeaux ouverts, retirés tout seuls (${d.ouverts_retires || 0})`, tous: 'Tous les cadeaux' }, etatCadeaux.etat,
    { onchange: e => { etatCadeaux.etat = e.target.value; etatCadeaux.page = 0; recharger(); } });
  const lignes = d.cadeaux.map(c => {
    const pour = c.cible === 'tous' ? '🌍 Tout le monde' : c.cible === 'joueur' ? personne(c.joueur_qui, c.joueur_code) : `🔑 ${c.code}${c.max_utilisations ? ` (max ${c.max_utilisations})` : ''}`;
    const contenu = [c.pieces ? `🪙 ${c.pieces}` : null, c.objets.length ? `${c.objets.length} objet(s)` : null, c.esprit ? `✨ ${c.esprit.type} (${c.esprit.rarete})` : null].filter(Boolean).join(' · ');
    const boutons = el('div', { class: 'boutons-ligne' }, el('button', { class: 'bouton discret', onclick: () => livraisons(c) }, 'Livraisons'));
    if (PERM('cadeaux.creer')) boutons.append(el('button', { class: 'bouton discret', onclick: async e => { if (await action(e.target, () => api('POST', '/cadeaux/' + c.id, { actif: !c.actif }), c.actif ? 'Cadeau arrêté.' : 'Cadeau réactivé.')) recharger(); } }, c.actif ? 'Arrêter' : 'Réactiver'));
    if (PERM('cadeaux.supprimer')) boutons.append(el('button', { class: 'bouton danger', onclick: async e => {
      const conf = await demander({ titre: 'Supprimer le cadeau', texte: `« ${c.titre} » : il disparaît des boîtes de ceux qui ne l'ont pas ouvert. Ceux qui l'ont ouvert le gardent.`, mot: 'CONFIRMER' });
      if (conf && await action(e.target, () => api('DELETE', '/cadeaux/' + c.id, conf), 'Cadeau supprimé.')) recharger();
    } }, 'Supprimer'));
    return el('tr', { class: c.actif ? '' : 'eteint' }, el('td', {}, el('b', {}, c.titre), el('div', { class: 'petit' }, date(c.cree_le), ' · ', c.auteur || c.origine)),
      el('td', {}, c.expediteur), el('td', {}, pour), el('td', {}, contenu || '—'),
      el('td', {}, `${c.recus} livré(s)`, el('div', { class: 'petit' }, `${c.ouverts} ouvert(s) · ${c.en_attente} en attente${c.annules ? ` · ${c.annules} annulé(s)` : ''}`)),
      el('td', {}, c.expire_le ? jour(c.expire_le) : 'sans limite'), el('td', {}, boutons));
  });
  blocs.push(panneau('Liste des cadeaux', el('p', { class: 'aide' }, 'Un cadeau disparaît tout seul de cette liste quand tous ceux qui devaient le recevoir l’ont ouvert. ',
    'Un cadeau pour tout le monde reste tant qu’il n’est pas arrêté ou expiré.'), el('div', { class: 'filtres' }, recherche, origine, etat),
    tableau(['Cadeau', 'Expéditeur', 'Pour', 'Contenu', 'Statut de livraison', 'Jusqu\'au', ''], lignes, etatCadeaux.etat === 'ouverts' ? 'Aucun cadeau ouvert.' : 'Aucun cadeau en cours.'),
    pages(d.total, d.page, 100, n => { etatCadeaux.page = n; recharger(); })));
  blocs.push(await panneauProblemes());
  return blocs;
}

function formCadeau(cat, expediteurDefaut) {
  const b = brouillonCadeau;
  const titre = el('input', { maxlength: 60, placeholder: 'Ex. : Merci pour ton idée !' });
  const message = el('input', { maxlength: 200, placeholder: 'Ex. : Bravo pour ton TOP 1 !' });
  const expediteur = el('input', { maxlength: 40, placeholder: expediteurDefaut });
  const cible = choix({ tous: '🌍 Tout le monde', joueur: '👤 Un seul joueur', code: '🔑 Ceux qui tapent un code cadeau' }, b.cible);
  const joueur = el('input', { maxlength: 9, placeholder: 'ABCD-1234', value: b.joueur, autocomplete: 'off' });
  const code = el('input', { maxlength: 24, placeholder: 'Vide = au hasard', autocomplete: 'off' });
  const maxi = el('input', { type: 'number', min: 1, max: 100000, placeholder: 'Illimité' });
  const pieces = el('input', { type: 'number', min: 0, max: 100000, step: 50, value: 0 });
  const dureeC = choix({ 0: 'Sans limite', 1: '1 jour', 3: '3 jours', 7: '7 jours', 30: '30 jours' }, '7');
  const blocJoueur = champ('Code joueur', joueur), blocCode = champ('Code cadeau', code), blocMax = champ('Utilisations max', maxi);
  const majCible = () => { b.cible = cible.value; blocJoueur.classList.toggle('cache', cible.value !== 'joueur'); blocCode.classList.toggle('cache', cible.value !== 'code'); blocMax.classList.toggle('cache', cible.value !== 'code'); };
  cible.onchange = majCible; majCible();
  const offrables = cat.objets.filter(o => !o.gratuit);
  const rech = el('input', { type: 'search', placeholder: 'Chercher un objet…', maxlength: 40 });
  const filtreCat = choix({ '': 'Toutes catégories', ...Object.fromEntries(cat.categories.map(c => [c.id, c.icone + ' ' + c.nom])) }, '');
  const grille = el('div', { class: 'objets' });
  const compte = el('span', { class: 'compte' });
  const filtreRar = choix({ '': 'Toutes raretés', ...Object.fromEntries(Object.entries(cat.raretes).map(([k, v]) => [k, v.nom])) }, '');
  let affiches = [];
  const dessiner = () => {
    const q = rech.value.toLowerCase();
    affiches = offrables.filter(o => (!filtreCat.value || o.cat === filtreCat.value) && (!filtreRar.value || o.rarete === filtreRar.value) && (!q || o.nom.toLowerCase().includes(q)));
    grille.replaceChildren(...affiches.slice(0, 400).map(o => {
      // collab terminée (saison passée) : plus en vente, mais on peut encore l'offrir ; collab de la saison : marquée aussi
      const etiquette = o.archive ? ' · collab terminée' : estCollabSaison(o) ? ' · collab de la saison' : '';
      const c = el('button', { class: 'objet' + (b.objets.has(o.cle) ? ' choisi' : '') + (o.archive ? ' archive' : ''), type: 'button', title: o.cle },
        el('b', {}, o.nom), el('small', {}, `${o.cat} · ${cat.raretes[o.rarete]?.nom || o.rarete}${o.nouveau250 ? ' · nouveau' : ''}${etiquette}`));
      c.style.setProperty('--rarete', cat.raretes[o.rarete]?.couleur || '#888');
      c.onclick = () => { b.objets.has(o.cle) ? b.objets.delete(o.cle) : b.objets.add(o.cle); dessiner(); };
      return c;
    }));
    compte.textContent = `${b.objets.size} objet(s) choisi(s)`;
  };
  rech.oninput = dessiner; filtreCat.onchange = dessiner; filtreRar.onchange = dessiner; dessiner();
  const creer = el('button', { class: 'bouton principal' }, '🎁 Envoyer le cadeau');
  const resultat = el('p', { class: 'resultat cache', role: 'status' });
  creer.onclick = async () => {
    const corps = { titre: titre.value, message: message.value, expediteur: expediteur.value, cible: cible.value, joueur: joueur.value, code: code.value,
      max_utilisations: maxi.value, pieces: +pieces.value || 0, duree_jours: +dureeC.value, objets: [...b.objets] };
    const r = await action(creer, () => api('POST', '/cadeaux', corps), 'Cadeau envoyé.');
    if (r) {
      resultat.textContent = r.code ? `Code cadeau à donner : ${r.code}` : 'Le cadeau arrive dans la boîte de réception des joueurs (≈ 30 s si le jeu est ouvert, sinon à leur prochaine connexion).';
      resultat.classList.remove('cache');
      b.objets.clear(); b.joueur = ''; titre.value = ''; message.value = ''; dessiner();
      setTimeout(recharger, 1500);
    }
  };
  return panneau('🎁 Nouveau cadeau',
    el('p', { class: 'aide' }, 'Pièces, cosmétiques : pour tout le monde, un seul joueur (son code joueur est dans la Boutique du jeu) ou ceux qui tapent un code. ',
      'Le serveur le livre une seule fois par joueur ; le joueur le voit dans sa boîte de réception avec le nom de l\'expéditeur. ',
      'Les objets d\'une collab terminée ne sont plus en vente, mais on peut encore les offrir. ',
      'Les objets du Passe Royal et des tournois : seulement pour un seul joueur, et seulement par un administrateur.'),
    el('div', { class: 'form-grille' }, champ('Nom du cadeau', titre), champ('Message (facultatif)', message), champ('Expéditeur affiché', expediteur),
      champ('Pour qui ?', cible), blocJoueur, blocCode, blocMax, champ('Pièces offertes', pieces), champ('Valable', dureeC)),
    el('div', { class: 'titre-objets' }, el('h3', {}, 'Objets à offrir'), compte),
    el('div', { class: 'filtres' }, rech, filtreCat, filtreRar,
      el('button', { class: 'bouton discret', type: 'button', onclick: () => { for (const o of affiches) b.objets.add(o.cle); dessiner(); } }, '+ Tout ce qui est affiché'),
      el('button', { class: 'bouton discret', type: 'button', onclick: () => { b.objets.clear(); dessiner(); } }, 'Rien')),
    grille, el('div', { class: 'actions bas' }, creer), resultat);
}

async function livraisons(c) {
  let d;
  try { d = await api('GET', `/cadeaux/${c.id}/livraisons`); } catch (e) { toast(e.message, true); return; }
  const lignes = d.livraisons.map(l => {
    const etat = l.annule_le ? pastille('annulé' + (l.remplace_par ? ` → copie #${l.remplace_par}` : ''), 'gris') : l.ouvert_le ? pastille('ouvert le ' + date(l.ouvert_le), 'vert') : pastille('pas encore ouvert', 'jaune');
    const boutons = el('div', { class: 'boutons-ligne' });
    if (PERM('cadeaux.reparer') && !l.annule_le) {
      if (!l.ouvert_le) boutons.append(el('button', { class: 'bouton discret', onclick: async e => { if (await action(e.target, () => api('POST', `/cadeaux/${c.id}/annuler`, { joueur: l.joueur }), 'Retiré de sa boîte.')) livraisons(c); } }, 'Retirer'));
      boutons.append(el('button', { class: 'bouton discret', onclick: async e => {
        let corps = { joueur: l.joueur };
        if (l.ouvert_le) {
          const conf = await demander({ titre: 'Renvoyer un cadeau déjà ouvert', texte: `${l.joueur} l'a ouvert le ${date(l.ouvert_le)}. Le renvoyer = le lui donner une 2e fois.`, mot: 'RENVOYER' });
          if (!conf) return;
          corps = { ...corps, ...conf };
        }
        if (await action(e.target, () => api('POST', `/cadeaux/${c.id}/renvoyer`, corps), 'Copie envoyée.')) livraisons(c);
      } }, 'Renvoyer'));
    }
    return el('tr', {}, el('td', {}, personne(l.qui, l.joueur)), el('td', {}, date(l.recu_le)), el('td', {}, etat), el('td', {}, boutons));
  });
  ouvrirTiroir('Livraisons : ' + c.titre,
    el('p', { class: 'aide' }, 'Un cadeau n\'est livré qu\'une fois par joueur (protection côté serveur). « Renvoyer » crée une copie avec un nouveau numéro ; « Retirer » enlève un cadeau pas encore ouvert.'),
    tableau(['Joueur', 'Livré le', 'Statut', ''], lignes, 'Personne ne l\'a encore reçu.'));
}

async function panneauProblemes() {
  const p = await api('GET', '/cadeaux/problemes');
  const items = [];
  items.push(el('li', {}, p.doubles_attributions ? pastille(`${p.doubles_attributions} double(s) attribution(s) !`, 'rouge') : pastille('Aucune double attribution', 'vert')));
  if (p.objets_inconnus.length) items.push(el('li', {}, `⚠️ ${p.objets_inconnus.length} cadeau(x) avec des objets qui n'existent plus dans le jeu : `, p.objets_inconnus.map(x => `#${x.id} ${x.titre} (${x.objets.join(', ')})`).join(' · ')));
  items.push(el('li', {}, `${p.non_ouverts_7j.length} cadeau(x) livré(s) il y a plus de 7 jours et jamais ouvert(s)`));
  items.push(el('li', {}, `${p.expires_non_ouverts.length} cadeau(x) expiré(s) ou arrêté(s) avant d'être ouvert(s) (utilise « Renvoyer » si c'est une erreur)`));
  items.push(el('li', {}, `${p.cargaisons_perdues} cargaison(s) jamais ouverte(s) (personne ne l'a atteinte, ou ouverte par un bot)`));
  return panneau('🩺 Problèmes de réception', el('ul', { class: 'liste-simple' }, items),
    p.non_ouverts_7j.length ? tableau(['Cadeau', 'Joueur', 'Livré le'], p.non_ouverts_7j.slice(0, 20).map(x => el('tr', {}, el('td', {}, '#' + x.cadeau + ' ' + x.titre), el('td', {}, personne(x.qui, x.joueur)), el('td', {}, date(x.recu_le))))) : null);
}

// ================================================================ cosmétiques
const etatCosm = { cat: '', rarete: '', statut: '', collection: '', q: '', page: 0 };
async function vueCosmetiques() {
  const d = await api('GET', '/cosmetiques?' + new URLSearchParams(etatCosm));
  const maj = (k, v) => { etatCosm[k] = v; etatCosm.page = 0; recharger(); };
  const cats = Object.fromEntries(d.categories.map(c => [c.id, c.icone + ' ' + c.nom]));
  const recherche = el('input', { type: 'search', placeholder: 'Nom, identifiant ou référence du CSV…', value: etatCosm.q, maxlength: 40 });
  let t; recherche.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => maj('q', recherche.value), 350); });
  const filtresB = el('div', { class: 'filtres' }, recherche,
    choix({ '': 'Toutes catégories', ...cats }, etatCosm.cat, { onchange: e => maj('cat', e.target.value) }),
    choix({ '': 'Toutes raretés', ...Object.fromEntries(Object.entries(d.raretes).map(([k, v]) => [k, v.nom])) }, etatCosm.rarete, { onchange: e => maj('rarete', e.target.value) }),
    choix({ '': 'Tous', nouveaux: 'Les 250 nouveaux', anciens: 'Les anciens', livres: 'Avec ressource', manquants: '⚠️ Ressource manquante', hors_vente: 'Hors vente', modifies: 'Modifiés par l\'admin', ajouts: 'Ajoutés par l\'admin',
      ...(d.saison?.collab ? { collab_saison: `🤖 Collab de la saison (${d.saison.collab.nom})` } : {}), collab_finie: '📦 Collabs terminées' }, etatCosm.statut, { onchange: e => maj('statut', e.target.value) }),
    choix({ '': 'Toutes collections', ...Object.fromEntries(d.collections.map(c => [c.n, `${c.n}. ${c.nom}`])) }, etatCosm.collection, { onchange: e => maj('collection', e.target.value) }));
  const lignes = d.cosmetiques.map(o => {
    const r = d.raretes[o.rarete] || {};
    const nomRar = el('span', { class: 'rarete' }, badgeRarete(o.rarete), r.nom || o.rarete); nomRar.style.color = r.couleur || '';
    const nomCat = d.categories.find(c => c.id === o.cat)?.nom || o.cat, iCat = icone(o.cat);
    return el('tr', { class: 'cliquable', onclick: () => ficheCosmetique(o, d) },
      el('td', {}, el('div', { class: 'avec-vignette' }, vignette(o.cle), el('div', {}, el('b', {}, o.nom), el('div', { class: 'petit' }, o.cle)))),
      el('td', {}, iCat ? [iCat, ' ' + nomCat] : (cats[o.cat] || o.cat)), el('td', {}, nomRar),
      el('td', {}, EXCLUSIFS_JEU[o.exclusif] ? EXCLUSIFS_JEU[o.exclusif].prix : o.prix != null ? [icone('piece') || '🪙', ' ' + o.prix] : '—'), el('td', {}, o.collection ? (d.collections.find(c => c.n === o.collection)?.nom || o.collection) : '—'),
      el('td', {}, o.livre ? pastille('✔ ' + (o.nouveau250 ? 'livré' : 'intégré'), 'vert') : pastille('modèle manquant', 'rouge')),
      el('td', {}, o.archive ? pastille('collab terminée', 'archive') : o.en_vente ? pastille('en vente', 'cyan') : o.gratuit ? pastille('offert à tous', 'vert') : pastille('hors vente', 'gris'),
        estCollabSaison(o) ? pastille('collab de la saison', 'collab-saison') : null,
        EXCLUSIFS_JEU[o.exclusif] ? pastille(EXCLUSIFS_JEU[o.exclusif].nom, 'jaune') : o.exclusif ? pastille('exclusif du calendrier', 'noel') : o.noel ? pastille('Noël Givré', 'noel') : null, // (Passe)
        o.nouvel_an ? pastille('Nouvel An 2027', 'nouvel_an') : null, // Nouvel An 2027
        o.modifie ? pastille('modifié', 'jaune') : null, o.nouveau250 ? pastille('nouveau', 'violet') : null));
  });
  const c = d.controle;
  const controle = panneau('🔎 Contrôle des identifiants et des ressources',
    el('ul', { class: 'liste-simple' },
      el('li', {}, c.doublons.length ? pastille('Identifiants en double : ' + c.doublons.join(', '), 'rouge') : pastille('Aucun identifiant en double', 'vert')),
      el('li', {}, c.manquants ? pastille(`${c.manquants} cosmétique(s) sans ressource (pas encore en vente)`, 'jaune') : pastille('Toutes les ressources sont là', 'vert')),
      el('li', {}, `${c.ressources_libres.length} modèle(s) livré(s) pas encore utilisé(s) par un cosmétique`)),
    tableau(['Catégorie', 'Total', 'Avec ressource', 'Nouveaux (250)', 'Nouveaux livrés'], Object.entries(c.par_categorie).map(([k, v]) => el('tr', {},
      el('td', {}, cats[k] || k), el('td', {}, v.total), el('td', {}, v.livres), el('td', {}, v.nouveaux), el('td', {}, v.nouveaux_livres)))));
  const blocs = [el('header', { class: 'titre' }, el('h1', {}, 'Cosmétiques'), el('span', { class: 'compte' }, `${d.trouves} / ${d.total}`)),
    el('p', { class: 'aide' }, 'Un cosmétique n\'est vendu dans le jeu que si sa ressource (modèle, image, animation) est livrée et activée. Clique sur une ligne pour modifier son nom, sa description, sa rareté, son prix ou sa disponibilité.'),
    filtresB, tableau(['Cosmétique', 'Catégorie', 'Rareté', 'Prix', 'Collection', 'Ressource', 'Boutique'], lignes, 'Aucun cosmétique.'),
    pages(d.trouves, d.page, 60, n => { etatCosm.page = n; recharger(); }), controle, panneauCollections(d)];
  if (PERM('cosmetiques.modifier')) blocs.push(panneauAjout(d));
  return blocs;
}

// Passe / Tournois : objets EXCLUSIFS du Passe Royal et des tournois (o.exclusif = leur rareté, donné par le serveur) :
// jamais en vente, ni en cargaison, ni en promotion, ni portés par les bots ; le serveur refuse de les mettre en vente
const EXCLUSIFS_JEU = {
  passe: { nom: 'exclusif du Passe Royal', prix: '👑 Passe Royal', texte: '👑 Exclusif du Passe Royal : jamais vendu, ni en cargaison, ni en promotion, ni porté par les bots (le serveur refuse de le mettre en vente). Il se gagne seulement dans le passe.' },
  tournoi: { nom: 'exclusif des tournois', prix: '⚔️ Tournois', texte: '⚔️ Exclusif des tournois : jamais vendu, ni en cargaison, ni en promotion, ni porté par les bots (le serveur refuse de le mettre en vente). Il se gagne seulement en gagnant des tournois.' },
};
function ficheCosmetique(o, d) {
  const modif = PERM('cosmetiques.modifier');
  const nom = el('input', { maxlength: 40, value: o.nom, disabled: !modif });
  const desc = el('textarea', { rows: 3, maxlength: 200, value: o.desc || '', disabled: !modif });
  // (Passe : un objet exclusif garde sa rareté ; les autres ne peuvent pas prendre « Passe Royal » ni « Tournoi » : le serveur refuse)
  const rarete = choix(Object.fromEntries(Object.entries(d.raretes).filter(([k]) => k === o.rarete || !EXCLUSIFS_JEU[k]).map(([k, v]) => [k, v.nom])), o.rarete, { disabled: !modif || !!EXCLUSIFS_JEU[o.exclusif] });
  const prix = el('input', { type: 'number', min: 0, max: 100000, step: 50, value: o.prix ?? '', placeholder: 'prix de la rareté', disabled: !modif });
  const vente = el('input', { type: 'checkbox', checked: o.en_vente, disabled: !modif || !o.livre || o.archive || !!o.exclusif });
  const coll = choix({ '': 'Aucune', ...Object.fromEntries(d.collections.map(c => [c.n, `${c.n}. ${c.nom}`])) }, o.collection ?? '', { disabled: !modif });
  const b = el('button', { class: 'bouton principal' }, 'Enregistrer');
  b.onclick = async () => {
    const corps = { cle: o.cle, nom: nom.value, description: desc.value, rarete: rarete.value, prix: prix.value === '' || +prix.value === o.prix_base ? null : +prix.value,
      en_vente: o.archive || o.exclusif ? null : vente.checked, collection: coll.value === '' ? null : +coll.value }; // collab terminée, exclusif de Noël : le jeu décide (jamais en vente)
    if (await action(b, () => api('POST', '/cosmetiques', corps), 'Cosmétique modifié (le jeu le voit à sa prochaine mise à jour, ≤ 3 min).')) { fermerTiroir(); recharger(); }
  };
  const reinit = el('button', { class: 'bouton discret' }, 'Revenir aux valeurs d\'origine');
  reinit.onclick = async () => {
    if (await action(reinit, () => api('POST', '/cosmetiques', { cle: o.cle, nom: o.nom_origine, description: '', rarete: o.rarete_origine, prix: null, en_vente: null, collection: null }), 'Valeurs d\'origine.')) { fermerTiroir(); recharger(); }
  };
  ouvrirTiroir(o.nom, carteCosmetique(o, o.rarete),
    el('div', { class: 'meta' }, `${o.cle}${o.ref ? ' · CSV : ' + o.ref : ''}`),
    o.archive ? el('p', { class: 'alerte' }, '📦 Collab terminée : plus en vente dans le jeu (ni boutique, ni bots). Ceux qui l\'ont la gardent, et on peut encore l\'offrir en cadeau.') : null,
    estCollabSaison(o) ? el('p', { class: 'alerte collab-saison' }, `🤖 Collab de la saison : ${SAISON.collab.nom} (${SAISON.nom} · ${SAISON.titre}).`) : null,
    EXCLUSIFS_JEU[o.exclusif] ? el('p', { class: 'alerte' }, EXCLUSIFS_JEU[o.exclusif].texte) // (Passe)
      : o.exclusif ? el('p', { class: 'alerte noel' }, '🎄 Exclusif du calendrier de Noël : jamais vendu (le serveur refuse de le mettre en vente). On peut encore l\'offrir en cadeau.')
      : o.noel ? el('p', { class: 'alerte noel' }, '🎄 Boutique de Noël Givré : en vente pendant l\'event (20 décembre → 3 janvier).') : null,
    el('p', {}, 'Ressource : ', o.livre ? pastille(o.ressource, 'vert') : pastille(o.ressource, 'rouge'), o.triangles ? ` · ${o.triangles} triangles` : ''),
    o.livre ? el('p', {}, el('a', { class: 'bouton', href: JEU + '?essayer=' + encodeURIComponent(o.cle), target: '_blank', rel: 'noopener' }, '👁️ Prévisualiser dans le jeu')) : null,
    el('div', { class: 'bloc' }, champ('Nom', nom), champ('Description', desc), champ('Rareté', rarete), champ(`Prix (vide = ${o.prix_base ?? '?'} 🪙, prix de la rareté)`, prix),
      el('label', { class: 'ligne' }, vente, o.archive ? 'En vente (impossible : collab terminée)' : EXCLUSIFS_JEU[o.exclusif] ? `En vente (impossible : ${EXCLUSIFS_JEU[o.exclusif].nom})` : o.exclusif ? 'En vente (impossible : exclusif du calendrier de Noël)' : o.livre ? 'En vente dans la boutique' : 'En vente (impossible : ressource manquante)'), champ('Collection', coll),
      modif ? el('div', { class: 'actions' }, b, o.modifie ? reinit : null) : el('p', { class: 'aide' }, 'Ton rôle permet seulement de consulter.')));
}

function panneauCollections(d) {
  const modif = PERM('cosmetiques.modifier');
  return panneau('📦 Collections', el('details', {}, el('summary', {}, `${d.collections.length} collections (chaque numéro du catalogue des 250 = un thème)`),
    tableau(['N°', 'Nom', 'Objets', 'Avec ressource', 'Visible', ''], d.collections.map(c => {
      const nom = el('input', { value: c.nom, maxlength: 40, disabled: !modif });
      const vis = el('input', { type: 'checkbox', checked: c.visible, disabled: !modif });
      const b = modif ? el('button', { class: 'bouton discret' }, 'OK') : null;
      if (b) b.onclick = async () => { if (await action(b, () => api('POST', '/collections', { n: c.n, nom: nom.value === c.nom_origine ? '' : nom.value, visible: vis.checked }), 'Collection modifiée.')) recharger(); };
      return el('tr', {}, el('td', {}, c.n), el('td', {}, nom), el('td', {}, c.objets), el('td', {}, c.livres), el('td', {}, vis), el('td', {}, b));
    }))));
}

function panneauAjout(d) {
  const libres = d.controle.ressources_libres;
  if (!libres.length) return panneau('➕ Ajouter un cosmétique', el('p', { class: 'aide' }, 'Pour ajouter un cosmétique, il faut un modèle livré par la session modélisation et pas encore utilisé. ',
    'Il n\'y en a aucun pour l\'instant : chaque modèle livré a déjà son cosmétique. On ne met jamais en vente un objet sans ressource.'));
  const modele = choix(Object.fromEntries(libres.map(r => [r.fichier + '|' + r.objet, `${r.categorie} — ${r.objet} (${r.fichier})`])), '');
  const nom = el('input', { maxlength: 40 }), desc = el('input', { maxlength: 200 });
  const rarete = choix(Object.fromEntries(Object.entries(d.raretes).filter(([k]) => !EXCLUSIFS_JEU[k]).map(([k, v]) => [k, v.nom])), 'rare'); // (Passe : raretés réservées exclues)
  const prix = el('input', { type: 'number', min: 0, max: 100000, step: 50, placeholder: 'prix de la rareté' });
  const b = el('button', { class: 'bouton principal' }, 'Ajouter');
  b.onclick = async () => {
    const [fichier, objet] = modele.value.split('|');
    if (await action(b, () => api('POST', '/cosmetiques/ajouts', { fichier, objet, nom: nom.value, description: desc.value, rarete: rarete.value, prix: prix.value }), 'Cosmétique ajouté.')) recharger();
  };
  return panneau('➕ Ajouter un cosmétique', el('div', { class: 'form-grille' }, champ('Modèle livré', modele), champ('Nom', nom), champ('Description', desc), champ('Rareté', rarete), champ('Prix', prix)), el('div', { class: 'actions' }, b));
}

// ================================================================ boutique et promotions
async function vueBoutique() {
  const [d, cat] = await Promise.all([api('GET', '/boutique'), catalogue()]);
  const modif = PERM('boutique.modifier');
  const r = d.rotation;
  const nomDe = cle => cat.objets.find(o => o.cle === cle)?.nom || cle;
  const vedettes = choix({ 1: '1', 2: '2', 3: '3', 4: '4' }, String(r.vedettes || 2), { disabled: !modif });
  const quotidiens = el('input', { type: 'number', min: 4, max: 16, value: r.quotidiens || 8, disabled: !modif });
  const melange = el('input', { type: 'number', min: 0, max: 1000000, value: r.melange || 0, disabled: !modif });
  const jours = el('input', { type: 'number', min: 0, max: 60, value: r.nouveautes_jours ?? 14, disabled: !modif });
  const epingles = new Set(r.epingles || []), retires = new Set(r.retires || []);
  const listeObj = (ensemble, nom) => {
    const zone = el('div', { class: 'puces' });
    const dessiner = () => zone.replaceChildren(...[...ensemble].map(c => el('span', { class: 'puce' }, nomDe(c), modif ? el('button', { type: 'button', onclick: () => { ensemble.delete(c); dessiner(); } }, '✕') : null)),
      modif ? ajouterObjet(cat, c => { ensemble.add(c); dessiner(); }, vendable) : null);
    dessiner();
    return champ(nom, zone);
  };
  const b = el('button', { class: 'bouton principal' }, 'Enregistrer la rotation');
  b.onclick = async () => {
    if (await action(b, () => api('POST', '/boutique', { vedettes: +vedettes.value, quotidiens: +quotidiens.value, melange: +melange.value, nouveautes_jours: +jours.value,
      epingles: [...epingles], retires: [...retires] }), 'Rotation enregistrée (le jeu la voit à sa prochaine mise à jour).')) recharger();
  };
  const blocs = [el('header', { class: 'titre' }, el('h1', {}, 'Boutique et promotions')),
    panneau('🔄 Rotation des articles', el('p', { class: 'aide' }, 'Chaque jour à minuit, le jeu tire au hasard les articles du jour parmi les objets en vente. Ici : combien, lesquels forcer « à la une », lesquels ne jamais tirer. Changer le « numéro de mélange » refait le tirage du jour.'),
      el('div', { class: 'form-grille' }, champ('Articles à la une', vedettes), champ('Articles du jour', quotidiens), champ('Numéro de mélange', melange), champ('Badge « nouveau » pendant (jours)', jours)),
      listeObj(epingles, 'Toujours à la une (4 max)'), listeObj(retires, 'Jamais tirés dans la boutique du jour'), modif ? el('div', { class: 'actions' }, b) : null)];
  blocs.push(panneauPromos(d, cat, modif));
  blocs.push(panneau('📜 Historique des modifications (boutique et cosmétiques)', d.historique.length ? el('ul', { class: 'journal' }, d.historique.map(h => el('li', {}, el('time', {}, date(h.cree_le)), ' ', el('b', {}, h.par || '?'), ' : ', h.action))) : el('p', { class: 'vide' }, 'Rien pour l\'instant.')));
  return blocs;
}
// garder : quels objets proposer (la boutique et les promos ne proposent pas les collabs terminées, jamais en vente dans le jeu)
const vendable = o => !o.archive;
function ajouterObjet(cat, ajouter, garder = () => true) {
  const proposes = cat.objets.filter(o => !o.gratuit && garder(o));
  const liste = el('datalist', { id: 'objets-' + Math.random().toString(36).slice(2) }, proposes.map(o => el('option', { value: o.cle }, o.nom)));
  const input = el('input', { list: liste.id, placeholder: '+ objet (tape son nom)…', class: 'petit-input' });
  input.addEventListener('change', () => {
    const v = input.value.trim();
    const o = cat.objets.find(x => garder(x) && (x.cle === v || x.nom.toLowerCase() === v.toLowerCase()));
    if (o) { ajouter(o.cle); input.value = ''; } else toast('Objet inconnu.', true);
  });
  return el('span', {}, input, liste);
}
function panneauPromos(d, cat, modif) {
  const lignes = d.promotions.map(p => el('tr', {}, el('td', {}, el('b', {}, p.nom)), el('td', {}, `-${p.reduction} %`),
    el('td', {}, d.cibles[p.cible_type] + (p.cible_valeurs.length ? ' : ' + p.cible_valeurs.join(', ') : '')), el('td', {}, date(p.debut) + ' → ' + date(p.fin)),
    el('td', {}, p.en_cours ? pastille('en cours', 'vert') : p.actif ? pastille(p.debut * 1000 > Date.now() ? 'programmée' : 'terminée', 'gris') : pastille('désactivée', 'gris')),
    el('td', {}, modif ? el('div', { class: 'boutons-ligne' },
      el('button', { class: 'bouton discret', onclick: async e => { if (await action(e.target, () => api('POST', '/promotions/' + p.id, { actif: !p.actif }), 'OK.')) recharger(); } }, p.actif ? 'Désactiver' : 'Activer'),
      el('button', { class: 'bouton danger', onclick: async e => { const c = await demander({ titre: 'Supprimer la promotion', texte: p.nom }); if (c && await action(e.target, () => api('DELETE', '/promotions/' + p.id), 'Supprimée.')) recharger(); } }, 'Supprimer')) : null)));
  const blocs = [tableau(['Promotion', 'Réduction', 'Sur', 'Période', 'État', ''], lignes, 'Aucune promotion.')];
  if (modif) {
    const nom = el('input', { maxlength: 40, placeholder: 'Ex. : Soldes d\'hiver' });
    const reduction = el('input', { type: 'number', min: 5, max: 90, value: 20 });
    const cible = choix(d.cibles, 'tout');
    const valeurs = el('div', { class: 'valeurs-promo' });
    const choisis = new Set();
    const majValeurs = () => {
      choisis.clear();
      if (cible.value === 'tout') { valeurs.replaceChildren(); return; }
      const opts = cible.value === 'categorie' ? Object.fromEntries(cat.categories.map(c => [c.id, c.nom])) : cible.value === 'rarete' ? Object.fromEntries(Object.entries(cat.raretes).map(([k, v]) => [k, v.nom]))
        : cible.value === 'collection' ? Object.fromEntries((cat.collections || []).map(c => [c.n, `${c.n}. ${c.nom}`])) : null;
      if (opts) valeurs.replaceChildren(...Object.entries(opts).map(([k, v]) => el('label', { class: 'ligne' }, el('input', { type: 'checkbox', onchange: e => (e.target.checked ? choisis.add(k) : choisis.delete(k)) }), v)));
      else { const zone = el('div', { class: 'puces' }); const dess = () => zone.replaceChildren(...[...choisis].map(c => el('span', { class: 'puce' }, cat.objets.find(o => o.cle === c)?.nom || c)), ajouterObjet(cat, c => { choisis.add(c); dess(); }, vendable)); dess(); valeurs.replaceChildren(zone); }
    };
    cible.onchange = majValeurs;
    const maintenant = Math.floor(Date.now() / 1000);
    const debut = el('input', { type: 'datetime-local', value: versInput(maintenant) }), fin = el('input', { type: 'datetime-local', value: versInput(maintenant + 3 * 86400) });
    const b = el('button', { class: 'bouton principal' }, 'Créer la promotion');
    b.onclick = async () => {
      if (await action(b, () => api('POST', '/promotions', { nom: nom.value, reduction: +reduction.value, cible_type: cible.value, cible_valeurs: [...choisis].map(v => (cible.value === 'collection' ? +v : v)),
        debut: depuisInput(debut.value), fin: depuisInput(fin.value) }), 'Promotion créée.')) recharger();
    };
    blocs.push(el('h3', {}, 'Nouvelle promotion'), el('div', { class: 'form-grille' }, champ('Nom', nom), champ('Réduction (%)', reduction), champ('Sur', cible), champ('Début', debut), champ('Fin', fin)), valeurs, el('div', { class: 'actions' }, b));
  }
  return panneau('🏷️ Promotions (prix réduits dans la boutique du jeu)', ...blocs);
}

// ================================================================ esprits
async function vueEsprits() {
  const d = await api('GET', '/esprits');
  const modif = PERM('esprits.modifier');
  const cartes = d.esprits.map(e => {
    const actif = el('input', { type: 'checkbox', checked: e.actif, disabled: !modif });
    const poids = el('input', { type: 'number', min: 0, max: 1000, value: e.poids, disabled: !modif });
    const desc = el('textarea', { rows: 2, maxlength: 300, value: e.description_admin || '', placeholder: 'Phrase de personnalité affichée dans la collection (facultatif)', disabled: !modif });
    const b = modif ? el('button', { class: 'bouton' }, 'Enregistrer') : null;
    if (b) b.onclick = async () => { if (await action(b, () => api('POST', '/esprits', { type: e.type, actif: actif.checked, poids: +poids.value, description: desc.value }), 'Esprit modifié.')) recharger(); };
    const icone = el('div', { class: 'icone-esprit' }, e.icone); icone.style.background = e.couleur;
    if (VISUELS.ok) { // vignette livrée de l'esprit, les 65 sont livrées (son émoji revient si l'image manque)
      const img = el('img', { class: 'vig-esprit', src: `${VISUELS.dossier}vignettes/esprit/${e.type}.webp?v=14`, alt: '', loading: 'lazy', width: 256, height: 256 });
      img.addEventListener('error', () => img.remove());
      img.addEventListener('load', () => { icone.replaceChildren(img); icone.classList.add('avec-image'); });
      icone.append(img);
    }
    return el('article', { class: 'carte-esprit' + (e.actif ? '' : ' eteint') },
      el('header', {}, icone, el('div', {}, el('h3', {}, e.nom), el('span', { class: 'petit' }, e.role))),
      el('p', {}, el('b', {}, 'Passif : '), e.passif), el('p', {}, el('b', {}, 'Pouvoir « ' + e.pouvoir + ' » : '), e.descPouvoir, ` (recharge ${e.recharge} s)`),
      el('p', { class: 'petit' }, 'Obtenus : ', Object.entries(e.obtenus).map(([r, n]) => `${d.raretes[r] || r} ${n}`).join(' · ') || 'aucun', ` · ${e.joueurs} joueur(s)`),
      el('label', { class: 'ligne' }, actif, 'Disponible (autels + cargaisons)'), champ(`Poids dans les cargaisons (≈ ${e.chance_cargaison} %)`, poids), champ('Personnalité', desc), b);
  });
  const poids = Object.fromEntries(Object.keys(d.raretes).map(k => [k, el('input', { type: 'number', min: 0, max: 1000, value: d.poids_raretes[k] ?? 0, disabled: !modif })]));
  const b = modif ? el('button', { class: 'bouton principal' }, 'Enregistrer les chances') : null;
  if (b) b.onclick = async () => { if (await action(b, () => api('POST', '/esprits', { poids_raretes: Object.fromEntries(Object.entries(poids).map(([k, i]) => [k, +i.value])) }), 'Chances enregistrées.')) recharger(); };
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Esprits'), el('span', { class: 'compte' }, `${nombre(d.total_obtenus)} obtenus`)),
    el('p', { class: 'aide' }, 'Les pouvoirs sont réglés dans le code du jeu pour rester équilibrés (ils ne dépendent pas de la rareté). ',
      'La rareté change l\'aura, le son et la valeur en collection. Un esprit indisponible n\'apparaît plus sur les autels ni dans les cargaisons.'),
    el('div', { class: 'grille-esprits' }, cartes),
    panneau('🎲 Chances des raretés (cargaisons)', el('div', { class: 'form-grille' }, Object.entries(poids).map(([k, i]) => champ(`${d.raretes[k]} (≈ ${d.chances_raretes[k] ?? 0} %)`, i))), b),
  ];
}

// ================================================================ événements et cargaisons
async function vueEvenements() {
  const [d, c, cat, prog] = await Promise.all([api('GET', '/evenements'), api('GET', '/cargaisons'), catalogue(), api('GET', '/programme')]);
  const modif = PERM('evenements.modifier');
  const lignes = d.evenements.map(e => el('tr', {},
    el('td', {}, el('b', {}, e.nom), e.description ? el('div', { class: 'petit' }, e.description) : null),
    el('td', {}, date(e.debut) + ' → ' + date(e.fin)),
    el('td', {}, pastille(e.etat, e.etat === 'en cours' ? 'vert' : e.etat === 'programmé' ? 'cyan' : 'gris')),
    el('td', {}, `délai ${e.config.delai_min}–${e.config.delai_max} s · ${e.config.max_par_partie}/partie · 🪙 ${e.config.pieces_min}–${e.config.pieces_max}${e.config.objets.length ? ` · ${e.config.proba_objet} % objet` : ''}`),
    el('td', {}, `${e.tirages} tirée(s) · ${e.reclames} ouverte(s)`, Object.keys(e.par_esprit).length ? el('div', { class: 'petit' }, Object.entries(e.par_esprit).map(([k, n]) => `${k} ${n}`).join(' · ')) : null),
    el('td', {}, modif ? el('div', { class: 'boutons-ligne' },
      el('button', { class: 'bouton discret', onclick: () => formEvenement(d, cat, e) }, 'Modifier'),
      el('button', { class: 'bouton discret', onclick: async ev => { if (await action(ev.target, () => api('POST', '/evenements/' + e.id, { actif: !e.actif }), 'OK.')) recharger(); } }, e.actif ? 'Désactiver' : 'Activer'),
      el('button', { class: 'bouton danger', onclick: async ev => { const conf = await demander({ titre: 'Supprimer l\'événement', texte: e.nom, mot: 'CONFIRMER' }); if (conf && await action(ev.target, () => api('DELETE', '/evenements/' + e.id, conf), 'Supprimé.')) recharger(); } }, 'Supprimer')) : null)));
  const lignesC = c.cargaisons.map(x => el('tr', {}, el('td', {}, date(x.cree_le)), el('td', {}, el('span', { class: 'code' }, x.partie_id)), el('td', {}, personne(x.hote_qui, x.hote)),
    el('td', {}, `✨ ${x.recompense.esprit} (${x.recompense.rarete}) · 🪙 ${x.recompense.pieces}${x.recompense.objet ? ' · ' + x.recompense.objet : ''}`),
    el('td', {}, x.reclame_par ? personne(x.reclame_qui, x.reclame_par) : '—'),
    el('td', {}, pastille(x.etat, x.etat === 'ouverte' ? 'vert' : x.etat === 'perdue' ? 'gris' : 'cyan'))));
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Cargaisons et événements'), modif ? el('button', { class: 'bouton principal', onclick: () => formEvenement(d, cat, null) }, '➕ Nouvel événement') : null),
    el('p', { class: 'aide' }, 'Pendant un événement en cours, chaque partie (si le serveur est joignable) a une cargaison : un cargo volant traverse l\'île et largue une caisse en parachute. ',
      'Le SERVEUR tire l\'esprit et la récompense au début de la partie, et ne la donne qu\'au premier joueur qui ouvre la caisse (dans sa boîte de réception).'),
    panneauProgramme(prog, modif),
    panneau('📅 Événements', tableau(['Événement', 'Période', 'État', 'Réglages', 'Statistiques', ''], lignes, 'Aucun événement. Crée-en un pour lancer les cargaisons.')),
    panneau('📦 Historique des cargaisons', tableau(['Tirée le', 'Partie', 'Hôte', 'Récompense', 'Ouverte par', 'État'], lignesC, 'Aucune cargaison pour l\'instant.')),
  ];
}
// Programme du jour : des mini-événements qui démarrent tout seuls, tous les jours aux mêmes heures
function panneauProgramme(p, modif) {
  const r = p.reglage;
  const actif = el('input', { type: 'checkbox', checked: !!r.actif });
  const heures = el('input', { maxlength: 60, value: r.heures.join(', '), placeholder: '12:30, 17:30, 20:00' });
  const duree = el('input', { type: 'number', min: 15, max: 180, step: 5, value: r.duree });
  const cases = Object.entries(p.types).map(([id, t]) => {
    const c = el('input', { type: 'checkbox', checked: r.types.includes(id) });
    c.dataset.type = id;
    return el('label', { class: 'ligne' }, c, `${t.icone} ${t.nom} — ${t.texte}`);
  });
  const hm = t => new Date(t * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const jour = t => new Date(t * 1000).toLocaleDateString('fr-FR', { weekday: 'long' });
  const etat = e => (p.maintenant >= e.fin ? ['terminé', 'gris'] : p.maintenant >= e.debut ? ['en cours', 'vert'] : ['à venir', 'cyan']);
  const lignes = p.programme.map(e => el('tr', {}, el('td', {}, jour(e.debut)), el('td', {}, hm(e.debut) + ' → ' + hm(e.fin)),
    el('td', {}, el('b', {}, `${e.icone} ${e.nom}`)), el('td', {}, e.texte), el('td', {}, pastille(...etat(e)))));
  const b = el('button', { class: 'bouton principal' }, 'Enregistrer le programme');
  b.onclick = async () => {
    // « 17h30 », « 17:30 » ou « 9:00 » : tout devient 17:30 / 09:00
    const liste = heures.value.split(/[,;\s]+/).map(h => h.trim().toLowerCase().replace('h', ':')).filter(Boolean).map(h => (/^\d:\d\d$/.test(h) ? '0' + h : /^\d\d?:$/.test(h) ? h.padStart(3, '0') + '00' : h));
    const corps = { actif: actif.checked, heures: liste, duree: +duree.value, types: cases.map(l => l.querySelector('input')).filter(c => c.checked).map(c => c.dataset.type) };
    if (await action(b, () => api('POST', '/programme', corps), 'Programme enregistré.')) recharger();
  };
  return panneau('🗓️ Programme du jour (automatique)',
    el('p', { class: 'aide' }, 'Tous les jours, aux heures choisies (heure de Paris), un mini-événement démarre tout seul. Le serveur tire au sort lequel, sans mettre deux fois le même dans la journée tant qu\'il y a assez de sortes cochées. Les joueurs le voient sur l\'accueil du jeu, avec le prochain à venir. ',
      'Un événement « Cargaison » créé plus bas passe avant la cargaison du programme.'),
    modif ? el('div', { class: 'grille-2' },
      el('div', {}, el('label', { class: 'ligne' }, actif, 'Programme allumé'), champ('Heures de début, séparées par des virgules', heures), champ('Durée de chaque événement (minutes)', duree)),
      el('div', {}, el('p', { class: 'aide' }, 'Sortes d\'événements tirées au sort :'), ...cases, el('div', { class: 'actions' }, b))) : null,
    tableau(['Jour', 'Heure', 'Événement', 'Effet', 'État'], lignes, 'Le programme est éteint : aucun événement automatique.'));
}
function formEvenement(d, cat, e) {
  const cfg = e ? e.config : d.config_defaut;
  const maintenant = Math.floor(Date.now() / 1000);
  const nom = el('input', { maxlength: 60, value: e?.nom || '', placeholder: 'Ex. : Pluie d\'étoiles' });
  const desc = el('input', { maxlength: 300, value: e?.description || '' });
  const debut = el('input', { type: 'datetime-local', value: versInput(e?.debut || maintenant) });
  const fin = el('input', { type: 'datetime-local', value: versInput(e?.fin || maintenant + 7 * 86400) });
  const actif = el('input', { type: 'checkbox', checked: e ? !!e.actif : true });
  const n = (k, mini, maxi) => el('input', { type: 'number', min: mini, max: maxi, value: cfg[k] });
  const ch = { delai_min: n('delai_min', 30, 1500), delai_max: n('delai_max', 30, 1500), max_par_partie: n('max_par_partie', 1, 3), joueurs_min: n('joueurs_min', 1, 100),
    pieces_min: n('pieces_min', 0, 5000), pieces_max: n('pieces_max', 0, 5000), proba_objet: n('proba_objet', 0, 100) };
  const objets = new Set(cfg.objets || []);
  const zone = el('div', { class: 'puces' });
  const dess = () => zone.replaceChildren(...[...objets].map(c => el('span', { class: 'puce' }, cat.objets.find(o => o.cle === c)?.nom || c, el('button', { type: 'button', onclick: () => { objets.delete(c); dess(); } }, '✕'))), ajouterObjet(cat, c => { objets.add(c); dess(); }));
  dess();
  const raretes = cfg.raretes || d.poids_raretes;
  const persoRar = el('input', { type: 'checkbox', checked: !!cfg.raretes });
  const rar = Object.fromEntries(Object.keys(d.raretes).map(k => [k, el('input', { type: 'number', min: 0, max: 1000, value: raretes[k] ?? 0 })]));
  const b = el('button', { class: 'bouton principal' }, e ? 'Enregistrer' : 'Créer l\'événement');
  b.onclick = async () => {
    const config = Object.fromEntries(Object.entries(ch).map(([k, i]) => [k, +i.value]));
    config.objets = [...objets];
    if (persoRar.checked) config.raretes = Object.fromEntries(Object.entries(rar).map(([k, i]) => [k, +i.value]));
    const corps = { nom: nom.value, description: desc.value, debut: depuisInput(debut.value), fin: depuisInput(fin.value), actif: actif.checked, config };
    if (await action(b, () => api('POST', e ? '/evenements/' + e.id : '/evenements', corps), e ? 'Événement modifié.' : 'Événement créé.')) { fermerTiroir(); recharger(); }
  };
  ouvrirTiroir(e ? 'Modifier : ' + e.nom : 'Nouvel événement de cargaison', el('div', { class: 'bloc' },
    champ('Nom (affiché comme expéditeur de la récompense)', nom), champ('Description', desc), champ('Début', debut), champ('Fin', fin), el('label', { class: 'ligne' }, actif, 'Activé'),
    el('h3', {}, 'Période d\'apparition (secondes après le début de la partie)'), el('div', { class: 'form-grille' }, champ('Au plus tôt', ch.delai_min), champ('Au plus tard', ch.delai_max),
      champ('Cargaisons par partie', ch.max_par_partie), champ('Joueurs minimum', ch.joueurs_min)),
    el('h3', {}, 'Récompense (tirée par le serveur)'), el('div', { class: 'form-grille' }, champ('Pièces min', ch.pieces_min), champ('Pièces max', ch.pieces_max), champ('Chance d\'un objet (%)', ch.proba_objet)),
    champ('Objets possibles (seulement ceux qui existent dans le jeu)', zone),
    el('label', { class: 'ligne' }, persoRar, 'Chances de rareté propres à cet événement (sinon celles de la page Esprits)'),
    el('div', { class: 'form-grille' }, Object.entries(rar).map(([k, i]) => champ(d.raretes[k], i))),
    el('div', { class: 'actions' }, b)));
}

// ================================================================ Noël Givré (event du 20 décembre au 3 janvier)
// Le SERVEUR (gestion.py) garde l'heure, les cases du calendrier, les récompenses (tirées par lui) et l'interrupteur.
// Ici on regarde, et on choisit la position de l'interrupteur : permission « evenements.modifier » vérifiée par le serveur,
// mot CONFIRMER demandé, changement noté au journal d'audit.
const AIDE_MODES_NOEL = {
  auto: 'Allumé tout seul du 20 décembre 00:00 au 3 janvier 23:59 (heure de Paris), éteint le reste de l\'année.',
  on: 'Allumé tout de suite, même hors des dates (pour essayer le décor et la boutique de Noël). Le calendrier, lui, suit toujours les vraies dates : jamais une case en avance.',
  off: 'Tout éteint, même pendant les dates : plus de décor ni de boutique de Noël, et plus aucune case du calendrier ne s\'ouvre.',
};
const jourNoel = t => new Date(t * 1000).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
async function vueNoel() {
  const d = await api('GET', '/noel');
  const modif = PERM('evenements.modifier');
  // l'interrupteur à 3 positions
  const positions = Object.entries(d.modes).map(([m, nom]) => {
    const b = el('button', { type: 'button', class: 'bouton position-noel' + (m === d.mode ? ' choisie' : ''), 'aria-pressed': String(m === d.mode), disabled: !modif }, nom);
    b.onclick = async () => {
      if (m === d.mode) return;
      const conf = await demander({ titre: `Noël Givré : « ${nom} » ?`, texte: AIDE_MODES_NOEL[m], mot: 'CONFIRMER', bouton: 'Changer l\'interrupteur', danger: m === 'off' });
      if (conf && await action(b, () => api('POST', '/noel', { mode: m, ...conf }), `Interrupteur sur « ${nom} ». Le jeu le voit à sa prochaine mise à jour (3 min au plus).`)) recharger();
    };
    return b;
  });
  const etat = d.actif ? pastille('allumé en ce moment', 'vert') : pastille('éteint en ce moment', 'gris');
  const cartes = [
    carteStat('Cases ouvertes', nombre(d.total.ouvertes), 'vert', `${nombre(d.joueurs)} joueur(s) différent(s)`),
    carteStat('Pièces données', nombre(d.total.pieces), 'jaune', d.total.secours ? `dont ${nombre(d.total.secours)} fois des pièces à la place d'un objet` : 'par le calendrier'),
    carteStat('Éclats donnés', nombre(d.total.eclats), 'cyan', 'ajoutés par le serveur'),
    carteStat('Objets donnés', nombre(d.total.objets), 'violet', 'Bonnet, Aurore et objets de la boutique'),
  ];
  const nomObjet = cle => d.objets.find(o => o.cle === cle)?.nom || cle;
  const lignesCases = d.cases.map(c => el('tr', {},
    el('td', {}, el('b', {}, `${c.jour} décembre`), c.jour === 25 ? pastille('gros cadeau', 'noel') : null, el('div', { class: 'petit' }, 'dès le ' + date(c.ouvrable_le))),
    el('td', { class: 'petit' }, c.contenu),
    el('td', {}, c.ouvrable ? pastille('ouvrable', 'vert') : d.maintenant < c.ouvrable_le ? pastille('pas encore', 'cyan') : pastille('fermée', 'gris')),
    el('td', {}, nombre(c.ouvertes)), el('td', {}, nombre(c.pieces)), el('td', {}, nombre(c.eclats)),
    el('td', {}, Object.keys(c.objets).length ? Object.entries(c.objets).map(([k, n]) => el('div', { class: 'petit' }, `${nomObjet(k)} × ${n}`)) : '—',
      c.secours ? el('div', { class: 'petit' }, `pièces à la place : ${c.secours}`) : null)));
  const lignesDernieres = d.dernieres.map(x => el('tr', {}, el('td', {}, date(x.ouvert_le)), el('td', {}, personneOuTexte(x.qui || { code: x.code })),
    el('td', {}, `${x.jour} déc.`), el('td', {}, x.recompense)));
  const objets = d.objets.map(o => el('div', { class: 'objet-noel' },
    carteCosmetique(o, 'noel') || el('div', { class: 'carte-cosm vide-noel' }, el('span', { class: 'carte-cosm-nom' }, o.nom)),
    el('div', { class: 'petit' }, o.prix ? [icone('piece') || '🪙', ` ${nombre(o.prix)} · boutique de Noël`] : `exclusif : case du ${o.offert_le} décembre`),
    el('div', { class: 'petit' }, `${nombre(o.joueurs)} joueur(s) l'ont · ${nombre(o.donnes)} donné(s) par le calendrier`),
    o.dans_catalogue ? null : pastille('pas encore dans le jeu', 'jaune')));
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Noël Givré'), el('button', { class: 'bouton discret', onclick: recharger }, '↻ Actualiser')),
    el('p', { class: 'aide' }, `Du ${jourNoel(d.debut)} au ${jourNoel(d.fin)} (heure de Paris) : neige, décor de Noël, Boutique de Noël et calendrier de l'Avent (une case par jour, du 20 au 25 décembre). `,
      'Le SERVEUR tire chaque récompense, ajoute lui-même les éclats et ne donne chaque case qu\'une seule fois par joueur, avec SON heure (changer l\'heure du téléphone ne sert à rien).'),
    panneau('🎚️ Interrupteur', el('div', { class: 'interrupteur-noel' }, positions), el('p', { class: 'aide' }, AIDE_MODES_NOEL[d.mode]),
      el('p', {}, 'En ce moment : ', etat, d.jour ? [' · case du jour : ', el('b', {}, `${d.jour} décembre`)] : d.fini ? ' · calendrier fermé' : null, el('span', { class: 'petit' }, ` · heure du serveur : ${date(d.maintenant)}`)),
      modif ? null : el('p', { class: 'aide' }, 'Ton rôle permet seulement de consulter.')),
    el('div', { class: 'cartes-stats' }, cartes),
    panneau('📅 Calendrier de l\'Avent (case par case)', tableau(['Case', 'Contenu (tiré par le serveur)', 'État', 'Ouvertes', 'Pièces', 'Éclats', 'Objets donnés'], lignesCases),
      el('p', { class: 'aide' }, `Au plus, un joueur reçoit ${nombre(d.maximums.pieces)} pièces et ${nombre(d.maximums.eclats)} éclats sur les 6 cases (en plus du Bonnet Givré, de l'Aurore Givrée et d'objets de la boutique). `,
        'Un objet de la boutique n\'est jamais donné en double : s\'il les a tous (ou si le serveur ne connaît pas encore ses objets), il reçoit des pièces à la place.')),
    panneau('🎁 Les 30 dernières cases ouvertes', tableau(['Quand', 'Joueur', 'Case', 'Récompense'], lignesDernieres, 'Aucune case ouverte pour l\'instant.')),
    panneau('🎄 Les 10 cosmétiques de Noël', el('div', { class: 'objets-noel' }, objets),
      d.catalogue_ok && d.rarete_ok ? null : el('p', { class: 'alerte' }, 'Le catalogue du serveur ne connaît pas encore tous les objets de Noël : il sera mis à jour à la prochaine publication du jeu (deployer.sh relance extraire_catalogue.py).')),
  ];
}

// ================================================================ Nouvel An 2027 (event du 30 décembre au 3 janvier)
// Le SERVEUR (section « Nouvel An » de gestion.py) garde l'heure, les 2 cadeaux, les résolutions et l'interrupteur.
// Ici on regarde, et on choisit la position de l'interrupteur (evenements.modifier, mot CONFIRMER, journal d'audit).
const AIDE_MODES_NOUVEL_AN = {
  auto: 'Allumé tout seul du 30 décembre 00:00 au 3 janvier 23:59 (heure de Paris), éteint le reste de l\'année.',
  on: 'Allumé tout de suite, même hors des dates (pour essayer le décor et la boutique). Le feu de minuit, les cadeaux et les résolutions suivent toujours les vraies dates.',
  off: 'Tout éteint : plus de décor, de feu, de boutique du Nouvel An, plus de nouveau cadeau, plus de résolution à récupérer. Les cadeaux déjà créés se gèrent dans la page Cadeaux.',
};
const jourNouvelAn = t => new Date(t * 1000).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
async function vueNouvelAn() {
  const d = await api('GET', '/nouvel_an');
  const modif = PERM('evenements.modifier');
  const positions = Object.entries(d.modes).map(([m, nom]) => {
    const b = el('button', { type: 'button', class: 'bouton position-nouvel-an' + (m === d.mode ? ' choisie' : ''), 'aria-pressed': String(m === d.mode), disabled: !modif }, nom);
    b.onclick = async () => {
      if (m === d.mode) return;
      const conf = await demander({ titre: `Nouvel An 2027 : « ${nom} » ?`, texte: AIDE_MODES_NOUVEL_AN[m], mot: 'CONFIRMER', bouton: 'Changer l\'interrupteur', danger: m === 'off' });
      if (conf && await action(b, () => api('POST', '/nouvel_an', { mode: m, ...conf }), `Interrupteur sur « ${nom} ». Le jeu le voit à sa prochaine mise à jour (3 min au plus).`)) recharger();
    };
    return b;
  });
  const etat = d.actif ? pastille('allumé en ce moment', 'vert') : pastille('éteint en ce moment', 'gris');
  const cartes = [
    carteStat('Résolutions récupérées', nombre(d.resolutions.reduce((s, r) => s + r.recuperees, 0)), 'vert', `${nombre(d.total.joueurs)} joueur(s) différent(s)`),
    carteStat('Pièces données', nombre(d.total.pieces), 'jaune', 'résolutions (les cadeaux à part)'),
    carteStat('Éclats donnés', nombre(d.total.eclats), 'cyan', 'ajoutés par le serveur'),
    carteStat('Parties pendant l\'event', nombre(d.total.parties_event), 'violet', 'enregistrées par le serveur'),
  ];
  const lignesCadeaux = d.cadeaux.map(c => el('tr', {}, el('td', {}, el('b', {}, c.titre), el('div', { class: 'petit' }, 'dès le ' + date(c.dispo_le) + (c.contenu ? ' · ' + c.contenu : ''))),
    el('td', {}, c.cadeau_id ? pastille('créé', 'vert') : d.maintenant < c.dispo_le ? pastille('pas encore', 'cyan') : pastille('pas créé', 'jaune')),
    el('td', {}, nombre(c.recus || 0)), el('td', {}, nombre(c.ouverts || 0))));
  const lignesResolutions = d.resolutions.map(r => el('tr', {}, el('td', {}, el('b', {}, r.titre), el('div', { class: 'petit' }, r.texte || '')),
    el('td', {}, [r.pieces ? `${nombre(r.pieces)} 🪙` : null, r.eclats ? ` ${nombre(r.eclats)} 💠` : null]), el('td', {}, nombre(r.recuperees))));
  const lignesDernieres = d.dernieres.map(x => el('tr', {}, el('td', {}, date(x.quand)), el('td', {}, personneOuTexte(x.qui)),
    el('td', {}, x.resolution), el('td', {}, x.recompense)));
  const objets = d.objets.map(o => el('div', { class: 'objet-nouvel-an' },
    carteCosmetique(o, 'nouvel_an') || el('div', { class: 'carte-nouvel-an' }, el('b', {}, o.nom), el('div', { class: 'petit' }, o.cle)),
    el('div', { class: 'petit' }, o.prix ? [icone('piece') || '🪙', ` ${nombre(o.prix)} · boutique du Nouvel An`] : `offert : ${o.offert}`),
    o.dans_catalogue ? null : pastille('pas encore dans le jeu', 'jaune')));
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Nouvel An 2027'), el('button', { class: 'bouton discret', onclick: recharger }, '↻ Actualiser')),
    el('p', { class: 'aide' }, `Du ${jourNouvelAn(d.debut)} au ${jourNouvelAn(d.fin)} (heure de Paris), grand feu à minuit pile le ${jourNouvelAn(d.minuit)}. `,
      'Le SERVEUR crée les 2 cadeaux, compte les résolutions à partir des parties qu\'il enregistre, ajoute lui-même les éclats et ne donne chaque récompense qu\'une seule fois, avec SON heure.'),
    panneau('🎚️ Interrupteur', el('div', { class: 'interrupteur-nouvel-an' }, positions), el('p', { class: 'aide' }, AIDE_MODES_NOUVEL_AN[d.mode]),
      el('p', {}, 'En ce moment : ', etat, ` · phase : ${d.phase}`, el('span', { class: 'petit' }, ` · heure du serveur : ${date(d.maintenant)}`)),
      modif ? null : el('p', { class: 'aide' }, 'Ton rôle permet seulement de consulter.')),
    el('div', { class: 'cartes-stats' }, cartes),
    panneau('🎁 Les 2 cadeaux pour tout le monde', tableau(['Cadeau', 'État', 'Reçus', 'Ouverts'], lignesCadeaux)),
    panneau('🎯 Les 5 résolutions', tableau(['Résolution', 'Récompense', 'Récupérées'], lignesResolutions)),
    panneau('🕛 Les 30 dernières récupérées', tableau(['Quand', 'Joueur', 'Résolution', 'Récompense'], lignesDernieres, 'Aucune pour l\'instant.')),
    panneau('🎆 Les 9 cosmétiques', el('div', { class: 'objets-nouvel-an' }, objets),
      d.catalogue_ok && d.rarete_ok ? null : el('p', { class: 'alerte' }, 'Le catalogue du serveur ne connaît pas encore tous les objets du Nouvel An : les cadeaux ne seront créés qu\'après la mise à jour de catalogue.json.')),
  ];
}

// ================================================================ Modes : nouveaux modes et nouvelles cartes réservés au staff
// Le SERVEUR (gestion.py, MODES_RESERVES) garde la liste « modes_ouverts » et l'envoie au jeu (GET /api/jeu).
// Par défaut, chaque nouveau mode et chaque nouvelle carte ne sont proposés qu'aux joueurs liés au staff (et à ceux
// qu'un joueur du staff invite dans sa partie). Ici on choisit, pour chacun : « Staff seulement » ou « Tout le monde ».
// Permission « modes.modifier » vérifiée par le serveur ; ouvrir demande le mot CONFIRMER ; chaque changement va au journal.
async function vueModes() {
  const d = await api('GET', '/modes');
  const modif = PERM('modes.modifier');
  const lignes = d.modes.map(m => {
    const positions = [[false, '🛡️ Staff seulement'], [true, '🌍 Tout le monde']].map(([ouvert, nom]) => {
      const choisie = m.ouvert === ouvert;
      const b = el('button', { type: 'button', class: 'bouton position-mode' + (choisie ? ' choisie ' + (ouvert ? 'tous' : 'staff') : ''), 'aria-pressed': String(choisie), disabled: !modif }, nom);
      b.onclick = async () => {
        if (choisie) return;
        const conf = await demander(ouvert
          ? { titre: `Ouvrir « ${m.nom} » à tout le monde ?`, texte: `${m.texte} Tous les joueurs pourront y jouer à la prochaine mise à jour de leur jeu (3 minutes au plus).`, mot: 'CONFIRMER', bouton: 'Ouvrir à tout le monde', danger: true }
          : { titre: `« ${m.nom} » : staff seulement ?`, texte: 'Seuls les joueurs liés au staff le verront de nouveau (et ceux qu\'ils invitent dans leur partie).', bouton: 'Réserver au staff', danger: false });
        if (conf && await action(b, () => api('POST', '/modes', { cle: m.cle, ouvert, ...conf }), ouvert ? `« ${m.nom} » : ouvert à tout le monde.` : `« ${m.nom} » : de nouveau réservé au staff.`)) recharger();
      };
      return b;
    });
    return el('div', { class: 'ligne-mode' + (m.ouvert ? ' ouvert' : '') },
      el('div', { class: 'ligne-mode-texte' },
        el('div', {}, el('b', {}, `${m.icone} ${m.nom}`), ' ', m.ouvert ? pastille('tout le monde', 'vert') : pastille('staff seulement', 'jaune')),
        el('div', { class: 'petit' }, m.texte),
        el('div', { class: 'petit' }, `Mode « ${m.nom_mode} » · carte « ${m.nom_carte} » · ${nombre(m.parties_7j)} partie(s) et ${nombre(m.joueurs_7j)} joueur(s) en 7 jours (${nombre(m.parties_total)} en tout)`)),
      el('div', { class: 'interrupteur-mode', role: 'group', 'aria-label': 'Qui peut jouer : ' + m.nom }, positions));
  });
  const nbOuverts = d.ouverts.length;
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Nouveaux modes'), el('button', { class: 'bouton discret', onclick: recharger }, '↻ Actualiser')),
    el('p', { class: 'aide' }, 'Rouges contre Bleus et les nouvelles cartes des modes ne sont proposés qu\'aux joueurs dont le compte est lié au staff (page « Mon compte »), pour les essayer. ',
      'Un joueur du staff qui lance une partie peut y inviter n\'importe qui : le jeu de l\'invité demande au serveur si l\'hôte est vraiment du staff. ',
      'Tant que c\'est « Staff seulement », les autres joueurs gardent exactement le jeu d\'avant.'),
    panneau('🎚️ Qui peut y jouer ?',
      el('p', {}, nbOuverts ? `${nbOuverts} sur ${d.modes.length} ouvert(s) à tout le monde.` : 'Tout est réservé au staff (réglage de départ).'),
      el('div', { class: 'liste-modes' }, lignes),
      modif ? null : el('p', { class: 'aide' }, 'Ton rôle permet seulement de consulter.'),
      el('p', { class: 'aide' }, 'Le jeu voit le changement à sa prochaine mise à jour (3 minutes au plus, ou en rechargeant la page). Tant que la version du jeu qui contient ces modes n\'est pas publiée, cet interrupteur ne change rien pour les joueurs. ',
        'Les parties d\'une nouvelle carte ne sont comptées que si le jeu envoie le nom de la carte. Chaque changement est écrit au journal d\'audit (catégorie « modes »).')),
  ];
}

// ================================================================ annonce et bonus
async function vueAnnonce() {
  const d = await api('GET', '/jeu');
  const a = d.annonce, b = d.bonus;
  const texte = el('textarea', { rows: 3, maxlength: 200, value: a.texte || '', placeholder: 'Ex. : Nouvelle carte ce week-end !' });
  const style = choix({ info: '💬 Info (bleu)', evenement: '🎉 Événement (violet)', alerte: '⚠️ Important (orange)' }, a.style || 'info');
  const active = el('input', { type: 'checkbox', checked: !!a.active });
  const apercu = el('div', { class: 'apercu-annonce ' + (a.style || 'info') }, a.texte || '');
  const majApercu = () => { apercu.textContent = texte.value; apercu.className = 'apercu-annonce ' + style.value; };
  texte.oninput = majApercu; style.onchange = majApercu;
  const bA = el('button', { class: 'bouton principal' }, 'Enregistrer l\'annonce');
  bA.onclick = async () => { if (await action(bA, () => api('POST', '/jeu', { annonce: { texte: texte.value, style: style.value, active: active.checked } }), 'Annonce enregistrée.')) recharger(); };
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Annonce et bonus')),
    el('div', { class: 'grille-2' },
      panneau('📢 Annonce dans le menu du jeu', champ('Message (200 caractères)', texte), champ('Style', style), el('label', { class: 'ligne' }, active, 'Afficher dans le jeu'), el('p', { class: 'aide' }, 'Aperçu :'), apercu, el('div', { class: 'actions' }, bA)),
      panneauBonusEnCours(d)),
    panneauLancerBonus(d),
  ];
}

// ---------- Bonus : plusieurs en même temps (pièces, XP, éclats, cadeau de connexion, défis, butin de fête) ----------
// Le panel les construit à partir de la liste du SERVEUR (types_bonus) : c'est lui qui vérifie les valeurs permises,
// la durée (1 h à 14 jours) et la permission « annonce » à chaque requête, et qui note tout au journal.
const DUREES_BONUS = { 1: '1 heure', 3: '3 heures', 6: '6 heures', 12: '12 heures', 24: '1 jour', 48: '2 jours', 72: '3 jours', 168: '1 semaine', 336: '2 semaines' };
const fois = m => '× ' + String(m).replace('.', ',');
// temps qui reste, facile à lire : « encore 2 j 3 h », « encore 5 h 20 min », « encore 12 min »
function resteBonus(fin) {
  const s = fin - Math.floor(Date.now() / 1000);
  if (s <= 0) return 'terminé';
  const j = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return 'encore ' + (j ? `${j} j${h ? ` ${h} h` : ''}` : h ? `${h} h${m ? ` ${m} min` : ''}` : `${Math.max(1, m)} min`);
}
async function envoyerBonus(bouton, corps, ok) {
  if (await action(bouton, () => api('POST', '/jeu', corps), ok)) recharger();
}
const heureCourte = s => new Date(s * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// Ce qui tourne en ce moment (lancé ici), et le programme du jour (automatique) pour comparer
function panneauBonusEnCours(d) {
  const liste = d.en_cours || [];
  const lignes = liste.map(b => {
    const stop = el('button', { class: 'bouton danger' }, 'Arrêter');
    stop.onclick = () => envoyerBonus(stop, { bonus: { type: b.type, arreter: true } }, `${b.nom} : arrêté.`);
    return el('li', { class: 'bonus-actif' }, el('span', { class: 'bonus-icone', 'aria-hidden': 'true' }, b.icone),
      el('div', { class: 'bonus-infos' }, el('b', {}, b.texte, b.multiplicateur ? ' ' + fois(b.multiplicateur) : ''),
        el('small', {}, `${b.nom} · jusqu'au ${date(b.fin)} (${resteBonus(b.fin)})`)), stop);
  });
  const tout = el('button', { class: 'bouton danger' }, 'Arrêter tous les bonus');
  tout.onclick = async () => {
    const ok = await demander({ titre: 'Arrêter tous les bonus', texte: `Les ${liste.length} bonus en cours s'arrêtent tout de suite sur le serveur (les éclats d'esprit aussi, même en pleine partie). `
      + 'Les jeux ouverts le voient en moins de 3 minutes : une partie qui finit juste après peut encore avoir ses pièces, son XP et ses défis multipliés.', bouton: 'Tout arrêter' });
    if (ok) envoyerBonus(tout, { arreter_tout: true }, 'Tous les bonus sont arrêtés.');
  };
  const maintenant = d.maintenant || Math.floor(Date.now() / 1000);
  // le soir, les prochains événements sont ceux de demain : on le dit
  const jour = s => new Date(s * 1000).toDateString();
  const quand = s => (jour(s) === jour(maintenant) ? 'à ' : 'demain à ') + heureCourte(s);
  const prog = (d.programme || []).map(e => el('li', {}, e.debut <= maintenant ? pastille('en ce moment', 'jaune') : pastille(quand(e.debut), 'gris'),
    ` ${e.icone} ${e.nom} : ${e.texte} (jusqu'à ${heureCourte(e.fin)})`));
  return panneau('🎁 Bonus en cours',
    lignes.length ? el('ul', { class: 'liste-bonus' }, lignes) : el('p', { class: 'etat-bonus' }, 'Aucun bonus lancé en ce moment.'),
    liste.length > 1 ? el('div', { class: 'actions' }, tout) : null,
    el('p', { class: 'aide' }, 'Les joueurs les voient en haut de l\'accueil du jeu (et le bonus d\'XP à la fin de chaque partie).'),
    el('p', { class: 'aide' }, 'Lancer ou arrêter : les jeux ouverts le voient en moins de 3 minutes, même en pleine partie '
      + '(une partie qui finit juste après peut encore avoir ses pièces, son XP et ses défis multipliés ; le butin de fête est choisi au début de chaque partie). '
      + 'Les éclats d\'esprit, comptés par le serveur, changent tout de suite.'),
    el('h3', {}, '🗓️ Programme du jour (automatique)'),
    prog.length ? el('ul', { class: 'liste-simple' }, prog) : el('p', { class: 'aide' }, 'Rien d\'automatique aujourd\'hui (programme éteint ou terminé).'),
    el('p', { class: 'aide' }, 'Quand un événement du programme fait la même chose qu\'un bonus (heure dorée = pièces × 2, mode vedette = XP × 2, butin de fête), le plus fort des deux compte : ils ne s\'additionnent pas.'));
}

// Une carte par sorte de bonus : valeur, durée, nom affiché, Lancer (ou Remplacer) et Arrêter
function panneauLancerBonus(d) {
  const enCours = Object.fromEntries((d.en_cours || []).map(b => [b.type, b]));
  const cartes = (d.types_bonus || []).map(t => {
    const actuel = enCours[t.type];
    // (liste dans l'ordre : un objet JS rangerait « 1,5 » après « 2 » et « 3 »)
    const choisi = String(actuel?.multiplicateur ?? (t.valeurs.includes(2) ? 2 : t.valeurs[0]));
    const mult = t.valeurs.length ? el('select', { 'aria-label': 'Multiplicateur : ' + t.nom },
      t.valeurs.map(v => el('option', { value: String(v), selected: String(v) === choisi ? true : null }, fois(v)))) : null;
    const dureeB = choix(DUREES_BONUS, '24', { 'aria-label': 'Durée : ' + t.nom });
    const nom = el('input', { maxlength: 40, placeholder: 'Ex. : ' + (t.type === 'pieces' ? 'Week-end double pièces' : t.nom + ' du week-end') });
    const lancer = el('button', { class: 'bouton principal' }, actuel ? 'Remplacer' : 'Lancer');
    lancer.onclick = () => envoyerBonus(lancer, { bonus: { type: t.type, ...(mult ? { multiplicateur: +mult.value } : { actif: true }), heures: +dureeB.value, texte: nom.value } },
      `${t.nom} : lancé pour ${DUREES_BONUS[dureeB.value]}.`);
    const stop = actuel ? el('button', { class: 'bouton danger' }, 'Arrêter') : null;
    if (stop) stop.onclick = () => envoyerBonus(stop, { bonus: { type: t.type, arreter: true } }, `${t.nom} : arrêté.`);
    return el('section', { class: 'carte-bonus' + (actuel ? ' actif' : '') },
      el('header', {}, el('span', { class: 'bonus-icone', 'aria-hidden': 'true' }, t.icone), el('h3', {}, t.nom), actuel ? pastille('en cours', 'vert') : null),
      el('p', { class: 'aide' }, t.effet),
      actuel ? el('p', { class: 'etat-bonus' }, `En cours : ${actuel.texte}${actuel.multiplicateur ? ' ' + fois(actuel.multiplicateur) : ''} jusqu'au ${date(actuel.fin)}`) : null,
      el('div', { class: 'form-bonus' }, mult ? champ('Multiplicateur', mult) : null, champ('Durée', dureeB)),
      champ('Nom affiché dans le jeu (facultatif)', nom),
      el('div', { class: 'actions' }, lancer, stop));
  });
  const promo = PERM('cosmetiques.voir') ? el('a', { href: '#boutique' }, 'Boutique et promos') : el('b', {}, 'Boutique et promos');
  return panneau('🚀 Lancer un bonus',
    el('p', { class: 'aide' }, 'Plusieurs bonus peuvent tourner en même temps. Lancer un bonus qui tourne déjà le remplace (nouvelle valeur, nouvelle fin). Tout est noté au journal.'),
    el('div', { class: 'grille-bonus' }, cartes),
    el('p', { class: 'aide rappel-promo' }, '🏷️ Promo boutique (−X % sur les prix) : elles existent déjà, dans la page « ', promo, ' » (pas en double ici).'));
}

// ================================================================ administrateurs
async function vueAdmins() {
  const d = await api('GET', '/admins');
  const gerer = d.peut_gerer;
  const lignes = d.admins.map(a => {
    const role = choix(d.roles, a.role, { disabled: !gerer });
    const boutons = gerer ? el('div', { class: 'boutons-ligne' },
      el('button', { class: 'bouton discret', onclick: async e => {
        if (role.value === a.role) { toast('Choisis d\'abord un autre rôle.', true); return; }
        const conf = await demander({ titre: 'Changer le rôle', texte: `${a.identifiant} : ${d.roles[a.role]} → ${d.roles[role.value]}. Il sera déconnecté.`, mdp: true, danger: role.value === 'super_admin' });
        if (conf && await action(e.target, () => api('POST', '/admins/' + a.id, { role: role.value, ...conf }), 'Rôle changé.')) recharger();
      } }, 'Changer le rôle'),
      el('button', { class: 'bouton discret', onclick: async e => {
        const conf = await demander({ titre: a.actif ? 'Désactiver le compte' : 'Réactiver le compte', texte: a.identifiant, mdp: true });
        if (conf && await action(e.target, () => api('POST', '/admins/' + a.id, { actif: !a.actif, ...conf }), 'OK.')) recharger();
      } }, a.actif ? 'Désactiver' : 'Réactiver'),
      el('button', { class: 'bouton discret', onclick: async e => {
        const conf = await demander({ titre: 'Nouveau mot de passe provisoire', texte: `Pour ${a.identifiant}. Il devra le changer à sa prochaine connexion.`, mdp: true });
        const r = conf && await action(e.target, () => api('POST', '/admins/' + a.id, { reinitialiser: true, ...conf }));
        if (r) { await recharger(); montrerMdpProvisoire(a.identifiant, r.mot_de_passe_provisoire); }
      } }, 'Réinitialiser le mot de passe'),
      a.joueur ? el('button', { class: 'bouton discret', onclick: async e => {
        const conf = await demander({ titre: 'Délier le compte joueur', texte: `${a.identifiant} ↔ ${a.joueur.code}. Ce compte joueur perdra la Tenue Staff.`, mdp: true });
        if (conf && await action(e.target, () => api('POST', '/admins/' + a.id, { delier: true, ...conf }), 'Compte joueur délié.')) recharger();
      } }, 'Délier le compte joueur') : null,
      a.moi ? null : el('button', { class: 'bouton danger', onclick: async e => {
        const conf = await demander({ titre: 'Supprimer le compte', texte: a.identifiant, mdp: true });
        if (conf && await action(e.target, () => api('DELETE', '/admins/' + a.id, conf), 'Compte supprimé.')) recharger();
      } }, 'Supprimer')) : null;
    return el('tr', { class: a.actif ? '' : 'eteint' }, el('td', {}, el('b', {}, a.identifiant), a.moi ? ' (toi)' : '', a.doit_changer_mdp ? el('div', {}, pastille('mot de passe provisoire', 'jaune')) : null),
      el('td', {}, role), el('td', {}, a.actif ? pastille('actif', 'vert') : pastille('désactivé', 'gris')), el('td', {}, a.joueur ? personneOuTexte(a.joueur) : '—'),
      el('td', {}, date(a.derniere_connexion)), el('td', {}, a.sessions), el('td', {}, boutons));
  });
  const blocs = [el('header', { class: 'titre' }, el('h1', {}, 'Administrateurs')),
    panneau('Comptes', el('p', { class: 'aide' }, "« Compte joueur » : le compte du jeu lié à ce compte admin (il porte la Tenue Staff). Chacun lie le sien dans « Mon compte »."),
      tableau(['Identifiant', 'Rôle', 'État', 'Compte joueur', 'Dernière connexion', 'Sessions', ''], lignes))];
  if (gerer) {
    const ident = el('input', { maxlength: 60, placeholder: 'ex. moderateur.lea', autocomplete: 'off' });
    const role = choix(d.roles, 'moderateur');
    const b = el('button', { class: 'bouton principal' }, 'Créer le compte');
    b.onclick = async () => {
      const conf = await demander({ titre: 'Créer un compte admin', texte: `${ident.value} (${d.roles[role.value]})`, mdp: true, danger: role.value === 'super_admin' });
      const r = conf && await action(b, () => api('POST', '/admins', { identifiant: ident.value, role: role.value, ...conf }));
      if (r) { await recharger(); montrerMdpProvisoire(r.identifiant, r.mot_de_passe_provisoire); }
    };
    blocs.push(panneau('➕ Nouveau compte', el('p', { class: 'aide' }, 'Le serveur crée un mot de passe provisoire, montré UNE seule fois ici. La personne doit le changer à sa première connexion. Seul un super administrateur peut créer des comptes et donner les rôles.'),
      el('div', { class: 'form-grille' }, champ('Identifiant', ident), champ('Rôle', role)), el('div', { class: 'actions' }, b)));
  }
  const perms = Object.keys(Object.values(d.permissions).reduce((s, l) => { l.forEach(p => { s[p] = 1; }); return s; }, {})).sort();
  blocs.push(panneau('🔐 Permissions de chaque rôle (vérifiées par le serveur)', tableau(['Permission', ...Object.values(d.roles)], perms.map(p => el('tr', {}, el('td', {}, p),
    Object.keys(d.roles).map(r => el('td', { class: 'centre' }, d.permissions[r].includes(p) ? '✅' : '—')))))));
  blocs.push(panneau('🕑 Historique des connexions admin', tableau(['Date', 'Identifiant', 'Résultat', 'Navigateur'], d.connexions.map(c => el('tr', {}, el('td', {}, date(c.cree_le)), el('td', {}, c.identifiant),
    el('td', {}, c.ok ? pastille('réussie', 'vert') : pastille('ratée', 'rouge')), el('td', { class: 'petit' }, c.navigateur || '—'))))));
  return blocs;
}
function montrerMdpProvisoire(ident, mdp) {
  const zone = el('code', { class: 'mdp-provisoire' }, mdp);
  ouvrirTiroir('Mot de passe provisoire', el('p', {}, `Compte « ${ident} ». Donne-lui ce mot de passe en main propre (pas par un message public). Il ne sera plus jamais affiché :`), zone,
    el('button', { class: 'bouton', onclick: () => navigator.clipboard?.writeText(mdp).then(() => toast('Copié.')) }, 'Copier'),
    el('p', { class: 'aide' }, 'À sa première connexion, il devra en choisir un nouveau (12 caractères ou plus).'));
}

// ================================================================ journal d'audit
const etatJournal = { categorie: '', admin: '', q: '', page: 0 };
async function vueJournal() {
  const d = await api('GET', '/journal?' + new URLSearchParams(etatJournal));
  const maj = (k, v) => { etatJournal[k] = v; etatJournal.page = 0; recharger(); };
  const q = el('input', { type: 'search', placeholder: 'Chercher une action ou une cible…', value: etatJournal.q, maxlength: 60 });
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => maj('q', q.value), 400); });
  const admin = el('input', { placeholder: 'Identifiant admin', value: etatJournal.admin, maxlength: 60, onchange: e => maj('admin', e.target.value) });
  const lignes = d.journal.map(j => el('tr', {}, el('td', {}, date(j.cree_le)), el('td', {}, j.identifiant || (j.categorie === 'robot' ? '🤖 Robot' : 'serveur')), el('td', {}, pastille(j.categorie || '—', 'gris')),
    el('td', {}, j.action), el('td', { class: 'petit' }, j.cible_qui ? personne(j.cible_qui) : (j.cible || '')),
    el('td', {}, j.details ? el('details', {}, el('summary', {}, 'voir'), el('pre', { class: 'details' }, JSON.stringify(j.details, null, 1))) : '')));
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Journal d\'audit'), el('span', { class: 'compte' }, nombre(d.total))),
    el('p', { class: 'aide' }, 'Toutes les actions des administrateurs (qui, quand, quoi, avant / après). Ce journal ne peut pas être modifié depuis le panel.'),
    el('div', { class: 'filtres' }, q, choix({ '': 'Toutes catégories', ...Object.fromEntries(d.categories.map(c => [c, c])) }, etatJournal.categorie, { onchange: e => maj('categorie', e.target.value) }), admin),
    tableau(['Date', 'Admin', 'Catégorie', 'Action', 'Cible', 'Détails'], lignes, 'Rien.'),
    pages(d.total, d.page, 50, n => { etatJournal.page = n; recharger(); }),
  ];
}

// ================================================================ sauvegardes
async function vueSauvegardes() {
  const d = await api('GET', '/sauvegardes');
  const lignes = d.sauvegardes.map(s => el('tr', {}, el('td', {}, el('span', { class: 'code' }, s.nom)), el('td', {}, date(s.cree_le)),
    el('td', {}, { auto: 'automatique', manuelle: 'manuelle', 'avant-restauration': 'avant une restauration' }[s.motif]), el('td', {}, taille(s.taille)),
    el('td', {}, PERM('sauvegardes.restaurer') ? el('button', { class: 'bouton danger', onclick: async e => {
      const mot = s.nom.slice(5, 20);
      const conf = await demander({ titre: 'Restaurer cette sauvegarde', texte: `Toute la base revient à l'état du ${date(s.cree_le)} (joueurs, cadeaux, comptes admin…). L'état actuel est sauvegardé juste avant.`, mot, mdp: true });
      const r = conf && await action(e.target, () => api('POST', '/sauvegardes/restaurer', { nom: s.nom, ...conf }));
      if (r) { toast('Base restaurée. Reconnecte-toi.'); setTimeout(() => location.reload(), 1500); }
    } }, 'Restaurer') : null)));
  const b = PERM('sauvegardes.creer') ? el('button', { class: 'bouton principal' }, '💾 Faire une sauvegarde maintenant') : null;
  if (b) b.onclick = async () => { if (await action(b, () => api('POST', '/sauvegardes', {}), 'Sauvegarde faite.')) recharger(); };
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Sauvegardes'), b),
    el('p', { class: 'aide' }, `Base actuelle : ${taille(d.taille_base)}. Une sauvegarde automatique est faite chaque jour (14 gardées), plus les manuelles (20 gardées). `,
      'Restaurer demande un super administrateur, son mot de passe et la date de la sauvegarde tapée à la main ; le fichier est vérifié avant, et l\'état actuel est sauvegardé.'),
    tableau(['Fichier', 'Date', 'Sorte', 'Taille', ''], lignes, 'Aucune sauvegarde pour l\'instant.'),
  ];
}

// ================================================================ état du serveur
async function vueServeur() {
  const t0 = performance.now();
  const d = await api('GET', '/serveur');
  const aller = Math.round(performance.now() - t0);
  const ok = v => v ? pastille('OK', 'vert') : pastille('problème', 'rouge');
  const mes = [...d.mesures].reverse();
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'État du serveur'), el('button', { class: 'bouton discret', onclick: recharger }, '↻ Actualiser')),
    el('div', { class: 'cartes-stats' },
      carteStat('API', '✅ en ligne', 'vert', `version ${d.api.version} · aller-retour ${aller} ms`),
      carteStat('Démarré il y a', duree(d.api.depuis_s), ''),
      carteStat('Joueurs connectés', nombre(d.joueurs_connectes), 'vert', 'vus il y a moins de 2 min'),
      carteStat('Temps de réponse', d.temps.p95_ms != null ? d.temps.p95_ms + ' ms' : '—', 'cyan', `95 % des ${d.temps.echantillon} dernières requêtes · moyenne de l'heure ${d.temps.moyen_heure_ms ?? '—'} ms`),
      carteStat('Erreurs (24 h)', nombre(d.erreurs.dernieres_24h), d.erreurs.dernieres_24h ? 'rouge' : 'vert'),
      carteStat('Base de données', taille(d.base.taille), d.base.controle === 'ok' ? 'vert' : 'rouge', `contrôle : ${d.base.controle} · ${nombre(d.base.joueurs)} joueurs`),
      carteStat('Dernière sauvegarde', d.sauvegardes.derniere ? date(d.sauvegardes.derniere.cree_le) : 'aucune', d.sauvegardes.derniere ? 'vert' : 'rouge',
        d.sauvegardes.derniere_auto_il_y_a_h != null ? `automatique il y a ${d.sauvegardes.derniere_auto_il_y_a_h} h` : '')),
    panneau('🧩 Services', el('ul', { class: 'liste-simple' },
      el('li', {}, 'Base de données : ', ok(d.services.base)), el('li', {}, 'Catalogue des objets : ', ok(d.services.catalogue)),
      el('li', {}, 'Sauvegarde automatique (moins de 2 jours) : ', ok(d.services.sauvegarde_auto)),
      el('li', {}, 'Relais pour la 4G (TURN) : ', d.services.relais_turn ? pastille('configuré (' + ({ metered: 'Metered', fixe: 'identifiants fixes', cloudflare: 'Cloudflare' }[d.services.relais_fournisseur] || '?') + ')', 'vert') : pastille('pas configuré (voir LISEZMOI du serveur)', 'jaune'),
        d.services.relais_erreur ? el('div', { class: 'petit' }, pastille('dernier refus du fournisseur', 'rouge'), ' ', date(d.services.relais_erreur.le), ' : ', d.services.relais_erreur.message) : null))),
    mes.length ? panneau('📈 Requêtes et temps de réponse (48 dernières heures)', barres([
      { nom: 'Requêtes', valeurs: mes.map(m => ({ x: m.heure.replace(' ', 'T'), y: m.requetes })) },
      { nom: 'Refusées (4xx)', valeurs: mes.map(m => ({ x: m.heure.replace(' ', 'T'), y: m.refus })) },
      { nom: 'Erreurs (5xx)', valeurs: mes.map(m => ({ x: m.heure.replace(' ', 'T'), y: m.erreurs })) },
    ], ['#4fd1ff', '#ffd23f', '#ff6b6b']), tableau(['Heure (UTC)', 'Requêtes', 'Moyenne', 'Max'], d.mesures.slice(0, 12).map(m => el('tr', {}, el('td', {}, m.heure + ' h'), el('td', {}, m.requetes),
      el('td', {}, Math.round(m.total_ms / Math.max(1, m.requetes)) + ' ms'), el('td', {}, m.max_ms + ' ms'))))) : null,
    panneau('⚠️ Dernières erreurs', tableau(['Date', 'Route', 'Type', 'Message'], d.erreurs.liste.map(e => el('tr', {}, el('td', {}, date(e.cree_le)), el('td', {}, e.route), el('td', {}, e.type), el('td', { class: 'petit' }, e.message))), 'Aucune erreur 🎉')),
  ];
}

// ================================================================ mon compte
async function vueCompte() {
  const d = await api('GET', '/compte');
  const ancien = el('input', { type: 'password', autocomplete: 'current-password' });
  const nouveau = el('input', { type: 'password', autocomplete: 'new-password', minlength: 12 });
  const encore = el('input', { type: 'password', autocomplete: 'new-password' });
  const b = el('button', { class: 'bouton principal' }, 'Changer le mot de passe');
  b.onclick = async () => {
    if (nouveau.value !== encore.value) { toast('Les deux nouveaux mots de passe sont différents.', true); return; }
    if (await action(b, () => api('POST', '/mdp', { ancien: ancien.value, nouveau: nouveau.value }), 'Mot de passe changé. Tes autres appareils sont déconnectés.')) {
      await demarrer();
    }
  };
  return [
    el('header', { class: 'titre' }, el('h1', {}, 'Mon compte')),
    d.doit_changer_mdp ? el('p', { class: 'alerte' }, '🔑 Tu utilises un mot de passe provisoire : choisis-en un nouveau pour accéder au panel.') : null,
    el('div', { class: 'grille-2' },
      panneau('👤 ' + d.identifiant, el('p', {}, 'Rôle : ', el('b', {}, d.role_nom)), el('h3', {}, 'Changer de mot de passe'),
        champ('Mot de passe actuel', ancien), champ('Nouveau (12 caractères ou plus)', nouveau), champ('Encore une fois', encore), el('div', { class: 'actions' }, b)),
      panneau('💻 Mes sessions ouvertes', tableau(['Ouverte le', 'Active le', 'Navigateur', ''], d.sessions.map(s => el('tr', {}, el('td', {}, date(s.cree_le)), el('td', {}, date(s.vu_le)),
        el('td', { class: 'petit' }, s.navigateur || '—'), el('td', {}, s.actuelle ? pastille('celle-ci', 'vert') : el('button', { class: 'bouton discret', onclick: async e => {
          if (await action(e.target, () => api('DELETE', '/sessions/' + s.id, {}), 'Session fermée.')) recharger();
        } }, 'Fermer'))))),
      el('p', { class: 'aide' }, 'Une session se ferme seule après 2 h sans rien faire, et au plus tard 12 h après la connexion.'))),
    d.doit_changer_mdp ? null : panneauLiaison(d.liaison),
    panneau('🕑 Mes dernières connexions', tableau(['Date', 'Résultat', 'Navigateur'], d.connexions.map(c => el('tr', {}, el('td', {}, date(c.cree_le)),
      el('td', {}, c.ok ? pastille('réussie', 'vert') : pastille('ratée', 'rouge')), el('td', { class: 'petit' }, c.navigateur || '—'))))),
  ];
}

// Liaison staff : l'admin choisit le code de SON compte joueur ; le jeu de ce compte doit accepter la demande
// (personne ne peut lier le compte d'un autre). Une fois lié, ce compte joueur reçoit la Tenue Staff.
function panneauLiaison(l) {
  l = l || {};
  const code = el('input', { maxlength: 9, placeholder: 'ex. 80FD-FB83', autocomplete: 'off', spellcheck: 'false', class: 'code-joueur' });
  code.addEventListener('input', () => { const v = code.value.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 8); code.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v; });
  const lier = el('button', { class: 'bouton principal' }, l.joueur ? 'Lier ce compte à la place' : '🔗 Lier');
  lier.onclick = async () => {
    if (code.value.replace('-', '').length !== 8) { toast('Tape le code de ton compte joueur (8 caractères, ex. 80FD-FB83).', true); code.focus(); return; }
    if (await action(lier, () => api('POST', '/liaison', { joueur: code.value }), 'Demande envoyée : accepte-la dans le jeu.')) recharger();
  };
  const contenu = [el('p', { class: 'aide' }, "Lie ton compte admin à TON compte du jeu : il reçoit la Tenue Staff (jamais en vente, jamais offrable, les bots ne la portent pas). Ton code joueur est dans le jeu : ⚙️ Paramètres → 👤 Compte. Le jeu de ce compte doit ensuite accepter la demande.")];
  if (l.joueur) {
    const delier = el('button', { class: 'bouton danger' }, 'Délier');
    delier.onclick = async () => {
      const conf = await demander({ titre: 'Délier mon compte joueur', texte: `${l.joueur.code} perdra la Tenue Staff.`, bouton: 'Délier' });
      if (conf && await action(delier, () => api('DELETE', '/liaison', {}), 'Compte joueur délié.')) recharger();
    };
    contenu.push(el('p', { class: 'lien-staff' }, '✅ Lié au compte joueur ', personneOuTexte(l.joueur), ` depuis le ${date(l.liaison_le)}.`), el('div', { class: 'actions' }, delier));
  }
  if (l.attente) {
    const annuler = el('button', { class: 'bouton discret' }, 'Annuler la demande');
    annuler.onclick = async () => { if (await action(annuler, () => api('DELETE', '/liaison', { quoi: 'demande' }), 'Demande annulée.')) recharger(); };
    contenu.push(el('p', { class: 'alerte' }, '⏳ Demande envoyée à ', personneOuTexte(l.attente), ` le ${date(l.demande_le)}. Ouvre le jeu avec ce compte : sur le menu, une fenêtre « Demande de liaison staff » apparaît (30 secondes au plus) → « Accepter ».`),
      el('div', { class: 'actions' }, annuler));
  }
  contenu.push(el('h3', {}, l.joueur ? 'Changer de compte joueur' : 'Lier mon compte joueur'), el('div', { class: 'form-grille' }, champ('Code de mon compte joueur', code)), el('div', { class: 'actions' }, lier));
  return panneau('🎮 Mon compte joueur · Tenue Staff', ...contenu);
}

// ================================================================ démarrage
(async () => {
  try { await demarrer(); } catch (e) { montrerConnexion(''); }
})();
