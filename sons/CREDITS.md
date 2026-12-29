# Sons de NATX ROYALE

Les bruitages et les musiques du jeu viennent de [Pixabay](https://pixabay.com/) ([bruitages](https://pixabay.com/sound-effects/),
[musiques](https://pixabay.com/music/)) et sont utilisés selon la [licence de contenu Pixabay](https://pixabay.com/service/license-summary/)
(usage gratuit, pas besoin de citer l'auteur, mais on le fait quand même pour les remercier). Ils ne doivent pas être revendus ni
redistribués seuls, hors du jeu.

Le jeu les règle lui-même (volume, début du son, toute petite variation à chaque fois, nombre de copies en même temps) : voir
`js/sons.js`. Si un fichier manque, le jeu joue à la place un bruitage (ou une petite musique) fabriqué. Seul le vent de la chute
est fabriqué par le jeu.

Tout a été remplacé le 18 décembre 2026, sauf `elimination.mp3` (choisi par le propriétaire du jeu le 22 novembre). Les anciens
fichiers sont gardés dans `.claude/tests/sons_anciens/` pour comparer sur la page `.claude/tests/ecoute_sons.html`.

Certaines musiques sont enregistrées dans le système « Content ID » de YouTube : si une vidéo du jeu est publiée sur YouTube,
l'auteur de la musique peut y être signalé (c'est normal avec la licence Pixabay ; la vidéo n'est pas supprimée).

## Musiques (`sons/musique/`)

| Fichier | Sert à | Musique sur Pixabay | Auteur | Durée | Octets |
|---|---|---|---|---|---|
| `musique/menu.mp3` | accueil et salon (en boucle) | [Adventure - Adventure Music](https://pixabay.com/music/orchestral-adventure-adventure-music-528059/) | JonasBlakewood | 63.74 s | 2041311 |
| `musique/dirigeable.mp3` | dans le dirigeable, avant le saut (en boucle) | [Suspense Adventure Loop - Positive Cartoon Music](https://pixabay.com/music/sneaky-suspense-adventure-loop-positive-cartoon-music-249645/) | Cyberwave-Orchestra | 40.05 s | 1281462 |
| `musique/histoire.mp3` | cinématique « Le Grand Réveil » de la saison 2 (une fois) | [Toward the Mountains! Epic Adventure Music](https://pixabay.com/music/main-title-toward-the-mountains-epic-adventure-music-7581/) | JoelFazhari | 80.04 s | 2562816 |
| `musique/noel.mp3` | accueil et salon pendant l'event « Noël Givré » (en boucle) | [Jingle For Christmas Santa - Loop](https://pixabay.com/music/christmas-jingle-for-christmas-santa-loop-637722/) | Sonican | 72.05 s | 2305462 |
| `musique/nouvel_an.mp3` | accueil et salon pendant l'event « Nouvel An 2027 » (en boucle) | [Party Celebration - Positive Loop](https://pixabay.com/music/upbeat-party-celebration-positive-loop-353074/) | Sonican | 88.66 s | 2837107 |

Total des musiques : 11028158 octets.

`noel.mp3` (ajoutée le 19 décembre) est instrumentale (grelots, glockenspiel, cordes en pizzicato) et faite pour tourner en
rond : 132 temps à 110 par minute (72 s pile), le jeu la recolle à l'échantillon près et elle a la même force au début et à la
fin. Elle n'est jouée que si l'event de Noël l'a choisie (`reglerMusiqueAccueil('noel')`).

`menu.mp3` et `histoire.mp3` ont été baissés de 1,5 dB puis réencodés en MP3 256 kb/s (LAME 3.100) le 18 décembre au soir :
les versions de Pixabay dépassaient le maximum une fois décodées (le navigateur les écrêtait, ce qui grésille).

## Bruitages (`sons/`)

| Fichier | Sert à | Son sur Pixabay | Auteur | Durée | Octets |
|---|---|---|---|---|---|
| `pistolet.mp3` | tir du pistolet | [Powerful Pistol Gunshot](https://pixabay.com/sound-effects/film-special-effects-powerful-pistol-gunshot-636239/) | Universfield | 1.78 s | 56842 |
| `smg.mp3` | tir de la mitraillette | [Gun shot 1](https://pixabay.com/sound-effects/film-special-effects-gun-shot-1-530788/) | EAGLAXLE | 1.1 s | 35328 |
| `fusil.mp3` | tir du fusil d'assaut | [Gunshot](https://pixabay.com/sound-effects/film-special-effects-gunshot-352466/) | Universfield | 1.06 s | 33792 |
| `pompe.mp3` | tir du fusil à pompe | [Shotgun Firing (3)](https://pixabay.com/sound-effects/film-special-effects-shotgun-firing-3-14483/) | freesound_community | 1.97 s | 39360 |
| `sniper.mp3` | tir du fusil de précision | [Sniper Rifle Firing Shot (1)](https://pixabay.com/sound-effects/film-special-effects-sniper-rifle-firing-shot-1-39789/) | freesound_community | 4.68 s | 93600 |
| `roquette.mp3` | départ de la roquette | [Missile Blast 2](https://pixabay.com/sound-effects/film-special-effects-missile-blast-2-95177/) | freesound_community | 2.14 s | 42720 |
| `lancer.mp3` | lancer une grenade | [Movement Swipe Whoosh 3](https://pixabay.com/sound-effects/film-special-effects-movement-swipe-whoosh-3-186577/) | floraphonic | 1.04 s | 33436 |
| `explosion.mp3` | explosion | [Epic Cinematic Explosion](https://pixabay.com/sound-effects/epic-cinematic-explosion-454857/) | Universfield | 2.98 s | 95294 |
| `recharge.mp3` | recharger | [Gun Reload](https://pixabay.com/sound-effects/film-special-effects-gun-reload-123781/) | Universfield | 0.97 s | 30929 |
| `vide.mp3` | chargeur vide | [Empty Gun Shot](https://pixabay.com/sound-effects/film-special-effects-empty-gun-shot-6209/) | freesound_community | 0.39 s | 7837 |
| `pioche.mp3` | coup de pioche dans le vide | [Whoosh](https://pixabay.com/sound-effects/film-special-effects-whoosh-6316/) | freesound_community | 0.48 s | 9600 |
| `bois.mp3` | pioche sur un arbre | [Chopping wood](https://pixabay.com/sound-effects/film-special-effects-chopping-wood-96709/) | freesound_community | 0.77 s | 15360 |
| `pierre.mp3` | pioche sur un rocher | [Hit Rock 02](https://pixabay.com/sound-effects/film-special-effects-hit-rock-02-266304/) | u_xjrmmgxfru | 0.62 s | 19968 |
| `arbre.mp3` | arbre qui tombe | [Heavy Object Falling](https://pixabay.com/sound-effects/film-special-effects-heavy-object-falling-291096/) | Universfield | 2.16 s | 69120 |
| `construire.mp3` | poser une construction | [Pop!](https://pixabay.com/sound-effects/film-special-effects-pop-402323/) | DRAGON-STUDIO | 0.72 s | 23040 |
| `casse.mp3` | construction cassée | [Crate Break 1](https://pixabay.com/sound-effects/film-special-effects-crate-break-1-93926/) | freesound_community | 1.25 s | 40124 |
| `touche.mp3` | mon tir touche | [Punch Impact Hit](https://pixabay.com/sound-effects/film-special-effects-punch-impact-hit-567196/) | Universfield | 1.59 s | 50991 |
| `tete.mp3` | tir dans la tête | [086230_Headshot.wav](https://pixabay.com/sound-effects/film-special-effects-086230-headshotwav-40654/) | freesound_community | 1.01 s | 32256 |
| `aie.mp3` | je suis touché | [Power Punch](https://pixabay.com/sound-effects/film-special-effects-power-punch-192118/) | Universfield | 0.78 s | 25077 |
| `verre.mp3` | bouclier cassé | [Glass Bottle Smash](https://pixabay.com/sound-effects/film-special-effects-glass-bottle-smash-277554/) | Universfield | 2.16 s | 69120 |
| `mort.mp3` | je suis éliminé | [Sad Trumpet](https://pixabay.com/sound-effects/film-special-effects-sad-trumpet-278822/) | Universfield | 2.9 s | 92928 |
| `elimination.mp3` | j'élimine quelqu'un (gardé : choisi par le propriétaire du jeu le 22 nov. 2026) | [Video game bonus](https://pixabay.com/sound-effects/323603/) | Universfield | 1.49 s | 47616 |
| `serie.mp3` | série d'éliminations | [Game Bonus 02](https://pixabay.com/sound-effects/film-special-effects-game-bonus-02-294436/) | Universfield | 1.85 s | 59136 |
| `coeur.mp3` | battement de cœur (peu de vie) | [Heartbeat loop](https://pixabay.com/sound-effects/people-heartbeat-loop-96879/) | freesound_community | 0.79 s | 15840 |
| `ramasser.mp3` | ramasser un objet | [Key Collect SFX](https://pixabay.com/sound-effects/film-special-effects-key-collect-sfx-522219/) | LitUpSubway | 0.86 s | 27585 |
| `eclat.mp3` | ramasser un éclat d'esprit | [snd_fragment_retrieve.wav](https://pixabay.com/sound-effects/film-special-effects-snd-fragment-retrievewav-14728/) | freesound_community | 1.75 s | 35040 |
| `coffre.mp3` | ouvrir un coffre (et le coffre doré) | [Short Success Sound Glockenspiel Treasure Video Game](https://pixabay.com/sound-effects/film-special-effects-short-success-sound-glockenspiel-treasure-video-game-6346/) | freesound_community | 2.54 s | 50880 |
| `ravito.mp3` | ravitaillement annoncé | [New Notification 051](https://pixabay.com/sound-effects/technology-new-notification-051-494246/) | Universfield | 2.46 s | 78576 |
| `soin.mp3` | se soigner | [084373_Heal](https://pixabay.com/sound-effects/film-special-effects-084373-heal-36672/) | freesound_community | 1.3 s | 25920 |
| `rebond.mp3` | champignon rebondissant | [Cartoon jump](https://pixabay.com/sound-effects/film-special-effects-cartoon-jump-6462/) | freesound_community | 1.78 s | 35520 |
| `teleport.mp3` | passage secret | [teleport](https://pixabay.com/sound-effects/film-special-effects-teleport-14639/) | freesound_community | 0.57 s | 18390 |
| `chute.mp3` | atterrissage brutal | [Ground Impact](https://pixabay.com/sound-effects/film-special-effects-ground-impact-352053/) | Universfield | 1.44 s | 46080 |
| `saut.mp3` | saut du dirigeable / deltaplane | [Simple Whoosh](https://pixabay.com/sound-effects/film-special-effects-simple-whoosh-382724/) | DRAGON-STUDIO | 0.57 s | 18390 |
| `clic.mp3` | clic dans les menus | [Button Press](https://pixabay.com/sound-effects/film-special-effects-button-press-382713/) | DRAGON-STUDIO | 0.57 s | 18390 |
| `niveau.mp3` | niveau gagné | [Cute Level Up 3](https://pixabay.com/sound-effects/film-special-effects-cute-level-up-3-189853/) | floraphonic | 2.04 s | 65280 |
| `ameliorer.mp3` | un esprit monte de niveau | [Power Up Sparkle 1](https://pixabay.com/sound-effects/film-special-effects-power-up-sparkle-1-177983/) | floraphonic | 2.59 s | 82944 |
| `victoire.mp3` | victoire | [success 1](https://pixabay.com/sound-effects/film-special-effects-success-1-6297/) | freesound_community | 3.36 s | 67200 |
| `zone.mp3` | alerte de la zone | [Warning Notification](https://pixabay.com/sound-effects/film-special-effects-warning-notification-199277/) | Universfield | 1.54 s | 49319 |
| `cadeau.mp3` | cadeau reçu | [Level Up 03](https://pixabay.com/sound-effects/film-special-effects-level-up-03-199576/) | Universfield | 2.14 s | 68545 |
| `message.mp3` | message reçu | [New Notification 09](https://pixabay.com/sound-effects/film-special-effects-new-notification-09-352705/) | Universfield | 1.15 s | 36864 |
| `arrivee.mp3` | un joueur arrive | [Notification Sound Effect](https://pixabay.com/sound-effects/film-special-effects-notification-sound-effect-372475/) | DRAGON-STUDIO | 1.1 s | 35108 |
| `pasHerbe1.mp3` | pas dans l'herbe | [St1 - Footstep sfx](https://pixabay.com/sound-effects/film-special-effects-st1-footstep-sfx-323053/) | Yarzur_ofc | 0.42 s | 13374 |
| `pasHerbe2.mp3` | pas dans l'herbe | [St2 - Footstep sfx](https://pixabay.com/sound-effects/film-special-effects-st2-footstep-sfx-323055/) | Yarzur_ofc | 0.39 s | 12538 |
| `pasHerbe3.mp3` | pas dans l'herbe | [St3 - Footstep sfx](https://pixabay.com/sound-effects/film-special-effects-st3-footstep-sfx-323056/) | Yarzur_ofc | 0.44 s | 14210 |
| `pasSable1.mp3` | pas dans le sable | [Walk On Dirt 1](https://pixabay.com/sound-effects/film-special-effects-walk-on-dirt-1-291981/) | joentnt | 0.44 s | 14210 |
| `pasSable2.mp3` | pas dans le sable | [Walk On Dirt 2](https://pixabay.com/sound-effects/film-special-effects-walk-on-dirt-2-291982/) | joentnt | 0.47 s | 15046 |
| `pasSable3.mp3` | pas dans le sable | [Walk On Dirt 3](https://pixabay.com/sound-effects/film-special-effects-walk-on-dirt-3-291983/) | joentnt | 0.37 s | 11702 |
| `pasNeige1.mp3` | pas dans la neige | [Foot Step Snow 4](https://pixabay.com/sound-effects/film-special-effects-foot-step-snow-4-189865/) | floraphonic | 0.55 s | 17554 |
| `pasNeige2.mp3` | pas dans la neige | [Foot Step Snow 12](https://pixabay.com/sound-effects/film-special-effects-foot-step-snow-12-189872/) | floraphonic | 0.68 s | 21733 |
| `pasBois.mp3` | pas sur du bois | [Footsteps on Wood](https://pixabay.com/sound-effects/film-special-effects-footsteps-on-wood-397989/) | DRAGON-STUDIO | 4.34 s | 138762 |
| `pasEau.mp3` | pas dans l'eau | [water step](https://pixabay.com/sound-effects/household-water-step-90358/) | freesound_community | 0.6 s | 19200 |
| `scintille.mp3` | coffre doré, esprit rare | [Sound Effect: Twinkle/Sparkle](https://pixabay.com/sound-effects/film-special-effects-sound-effect-twinklesparkle-115095/) | ShidenBeatsMusic | 2.04 s | 65201 |
| `magie.mp3` | esprit : soin | [Heal Up](https://pixabay.com/sound-effects/film-special-effects-heal-up-39285/) | freesound_community | 0.6 s | 19226 |
| `elan.mp3` | esprit : mobilité | [Boost](https://pixabay.com/sound-effects/film-special-effects-boost-100537/) | freesound_community | 1.8 s | 36000 |
| `bouclier.mp3` | esprit : protection | [Spell Casting](https://pixabay.com/sound-effects/film-special-effects-spell-casting-229208/) | Universfield | 2.5 s | 79872 |
| `vision.mp3` | esprit : vision | [Deepsea Sonar](https://pixabay.com/sound-effects/film-special-effects-deepsea-sonar-386156/) | DRAGON-STUDIO | 1.1 s | 35108 |
| `batisseur.mp3` | esprit : bâtisseur | [080245_SFX Magic](https://pixabay.com/sound-effects/film-special-effects-080245-sfx-magic-84935/) | freesound_community | 1.92 s | 38400 |
| `feu.mp3` | esprit : feu | [Fire Torch Whoosh 2](https://pixabay.com/sound-effects/film-special-effects-fire-torch-whoosh-2-186586/) | floraphonic | 0.6 s | 19200 |
| `glace.mp3` | esprit : glace (et, tout bas, le frisson quand une boule de neige me touche) | [iceSpell](https://pixabay.com/sound-effects/film-special-effects-icespell-89677/) | freesound_community | 0.7 s | 13920 |
| `foudre.mp3` | esprit : foudre | [Lightning Spell](https://pixabay.com/sound-effects/film-special-effects-lightning-spell-386163/) | DRAGON-STUDIO | 1.1 s | 35108 |
| `vent.mp3` | esprit : vent | [Fast Whoosh](https://pixabay.com/sound-effects/film-special-effects-fast-whoosh-118248/) | StudioKolomna | 1.2 s | 38452 |
| `nature.mp3` | esprit : nature | [Leaves Rustle 03](https://pixabay.com/sound-effects/nature-leaves-rustle-03-329001/) | TanwerAman | 1.59 s | 50991 |
| `ombre.mp3` | esprit : ombre | [Dark Magic Loop](https://pixabay.com/sound-effects/film-special-effects-dark-magic-loop-47178/) | freesound_community | 1.39 s | 27840 |
| `temps.mp3` | esprit : temps | [FX time freeze](https://pixabay.com/sound-effects/film-special-effects-fx-time-freeze-107808/) | freesound_community | 1.9 s | 37920 |
| `eau.mp3` | esprit : eau | [Splash](https://pixabay.com/sound-effects/nature-splash-6213/) | freesound_community | 1.39 s | 27840 |
| `chance.mp3` | esprit : chance | [Drop Coin](https://pixabay.com/sound-effects/film-special-effects-drop-coin-384921/) | freesound_gamestudio | 1.1 s | 35108 |
| `etoile.mp3` | esprit : étoile | [Fairy Sparkle](https://pixabay.com/sound-effects/fairy-sparkle-451414/) | humordome | 1.91 s | 61022 |
| `grelots.mp3` | Noël Givré : grelots du traîneau volant (morceaux de 1,62 s rejoués en boucle) | [Sleigh Bells Steady Shake Loop](https://pixabay.com/sound-effects/film-special-effects-sleigh-bells-steady-shake-loop-632056/) | Vadim_Makes_Sound | 6.02 s | 192768 |
| `neige_lancer.mp3` | Noël Givré : lancer une boule de neige | [Swing Whoosh 5](https://pixabay.com/sound-effects/film-special-effects-swing-whoosh-5-198498/) | floraphonic | 0.24 s | 7680 |
| `neige_impact.mp3` | Noël Givré : boule de neige qui s'écrase (au hasard avec le suivant) | [Snowball Hit 02](https://pixabay.com/sound-effects/film-special-effects-snowball-hit-02-279698/) | Alex_Jauk | 0.55 s | 17554 |
| `neige_impact2.mp3` | Noël Givré : boule de neige qui s'écrase (au hasard avec le précédent) | [Hitting Snow](https://pixabay.com/sound-effects/nature-hitting-snow-283338/) | Alex_Jauk | 0.86 s | 27585 |
| `neige_touche.mp3` | Noël Givré : je suis touché par une boule de neige | [Snowball Hit 01](https://pixabay.com/sound-effects/film-special-effects-snowball-hit-01-279699/) | Alex_Jauk | 0.55 s | 17554 |
| `calendrier.mp3` | Noël Givré : ouvrir une case du calendrier de l'Avent | [Christmas Twinkle Effect](https://pixabay.com/sound-effects/musical-christmas-twinkle-effect-451850/) | DRAGON-STUDIO | 2.04 s | 65280 |
| `gros_lot.mp3` | Noël Givré : case du 25 décembre (gros cadeau) | [Win Jingle](https://pixabay.com/sound-effects/film-special-effects-win-jingle-638340/) | Chisper | 3 s | 96000 |
| `papier_dechire.mp3` | Noël Givré : papier déchiré (avec les cases du calendrier) | [Paper Rip Fast](https://pixabay.com/sound-effects/film-special-effects-paper-rip-fast-252617/) | TanwerAman | 1.05 s | 33436 |
| `papier_cadeau.mp3` | Noël Givré : coffre-cadeau qui s'ouvre (avec le son du coffre) | [Crumpling paper wrapping](https://pixabay.com/sound-effects/household-crumpling-paper-wrapping-478933/) | OxidVideos | 1.66 s | 52992 |
| `guirlande.mp3` | Noël Givré : guirlandes qui s'allument | [Magic Twinkle](https://pixabay.com/sound-effects/film-special-effects-magic-twinkle-244951/) | Universfield | 2.83 s | 90624 |
| `feu_depart.mp3` | Nouvel An 2027 : sifflement d'une fusée de feu d'artifice qui monte | [Firework Whistle](https://pixabay.com/sound-effects/190306/) | Alex_Jauk | 1.32 s | 42240 |
| `feu_boum.mp3` | Nouvel An 2027 : éclat d'un feu d'artifice proche | [Firework Explosion With Echo](https://pixabay.com/sound-effects/147321/) | Alex_Jauk | 6.0 s | 192000 |
| `feu_boum_loin.mp3` | Nouvel An 2027 : éclat de feu d'artifice lointain et sourd | [086151_Distant Firework.wav](https://pixabay.com/sound-effects/80283/) | freesound_community | 1.01 s | 32256 |
| `feu_crepitement.mp3` | Nouvel An 2027 : crépitement d'un feu d'artifice | [Crackling Fireworks 1](https://pixabay.com/sound-effects/371030/) | TommyLynn | 9.41 s | 301056 |
| `compte_tic.mp3` | Nouvel An 2027 : tic du compte à rebours de minuit | [Clock Ticking](https://pixabay.com/sound-effects/149907/) | Universfield | 7.26 s | 232385 |
| `bonne_annee.mp3` | Nouvel An 2027 : petite fanfare de « Bonne année 2027 ! » à minuit | [Tada fanfare](https://pixabay.com/sound-effects/356032/) | KoiRoylers | 2.12 s | 67709 |
| `cotillon.mp3` | Nouvel An 2027 : mirliton (fenêtre du Nouvel An, Mirliton Géant) | [Party Blower 5](https://pixabay.com/sound-effects/211734/) | floraphonic | 1.32 s | 42240 |
| `confettis.mp3` | Nouvel An 2027 : « pof » de confettis à minuit | [Sparkle Burst](https://pixabay.com/sound-effects/645301/) | Chisper | 2.64 s | 84480 |
| `resolution.mp3` | Nouvel An 2027 : résolution tenue | [Achievement Unlock](https://pixabay.com/sound-effects/243762/) | Universfield | 4.42 s | 141312 |

Total des bruitages : 4436033 octets.

Les sons « Noël Givré » ont été ajoutés le 19 décembre 2026 pour l'event de Noël (20 décembre → 3 janvier).

Les sons « Nouvel An 2027 » (`feu_depart.mp3`, `feu_boum.mp3`, `feu_boum_loin.mp3`, `feu_crepitement.mp3`, `compte_tic.mp3`, `bonne_annee.mp3`, `cotillon.mp3`, `confettis.mp3`, `resolution.mp3`, `musique/nouvel_an.mp3`) ont été ajoutés le 28 décembre 2026 pour l'event du Nouvel An (30 décembre → 3 janvier) : choisis pour le propriétaire du jeu, à sa demande, en suivant un ordre de préférence, parmi 5 propositions par son, tous de Pixabay.

`vision.mp3` et `verre.mp3` ont été remplacés le 18 décembre au soir : les premiers choisis étaient de basse qualité
(8 000 Hz pour la vision, 24 000 Hz pour le verre), donc étouffés.
