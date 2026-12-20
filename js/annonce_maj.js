// Annonce du 20 décembre 2026 pour TOUS les joueurs : une grosse mise à jour arrive ce soir.
// Le jeu reste ouvert à tout le monde : c'est juste un message, ajouté au début de la barre d'annonce de l'accueil
// (#annonceJeu, celle du « Prochain événement »).
// À retirer à la publication de la grosse mise à jour (ce fichier + le petit bloc « annonce-maj » d'index.html).
const TEXTE = '🚧 Grosse mise à jour ce soir !';

function poser() {
  const barre = document.getElementById('annonceJeu');
  if (!barre) return false;
  if (!barre.querySelector('.annonce-maj')) {
    const s = document.createElement('span');
    s.className = 'annonce-maj';
    s.textContent = TEXTE;
    barre.prepend(s);
  }
  return true;
}

if (!poser()) document.addEventListener('DOMContentLoaded', poser, { once: true });
