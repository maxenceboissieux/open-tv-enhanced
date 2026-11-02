# Refonte du front en React — conception

> Date : 2026-11-02 · Projet : open-tv-enhanced (fork de Fred TV, désormais indépendant) · Statut : en attente d'approbation

## 1. Intention

Le front actuel est en Angular 17. Son propriétaire **ne connaît pas Angular mais maîtrise React** : il ne peut donc pas faire évoluer l'interface sereinement. On réécrit entièrement le front en **React + TypeScript**, et on en profite pour donner à l'app une interface **beaucoup plus belle et moderne**, dans l'esprit des services de streaming (référence : https://www.movy.sx/, elle-même dans la lignée de Netflix).

L'usage est **mixte** : TV en direct, films et séries comptent autant les uns que les autres. Aucun des trois ne doit être relégué au second plan.

Le backend Rust/Tauri (commandes `invoke`, base SQLite, mpv, ffmpeg) **reste en place**. Le nouveau front consomme les mêmes commandes.

**Le fork se détache de l'upstream.** Fred TV n'est plus développé par son auteur. On ne fusionnera plus rien depuis `Fredolx/open-tv`, ni pour le front ni pour le Rust. Le backend peut donc évoluer librement pour servir la nouvelle interface.

## 2. Objectifs

1. Remplacer le front Angular par un front React + TS, puis supprimer Angular du dépôt.
2. **Parité fonctionnelle** avec le front actuel (inventaire en §6) : aucune fonction ne disparaît.
3. Une interface sombre de type streaming, conforme à la maquette validée (§5).
4. Conserver la **navigation clavier et télécommande** (flèches, raccourcis) : c'est une fonction annoncée de l'app.
5. **Continuité des données** : même identifiant d'app (`dev.fredol.open-tv`), même base SQLite, mêmes réglages. L'utilisateur retrouve ses sources, favoris et historique sans rien faire.

## 3. Hors périmètre (cette phase)

- Lecteur vidéo intégré : la lecture **reste dans mpv** (fenêtre externe), comme aujourd'hui. *(Mon choix : la plupart des flux IPTV — MPEG-TS, HEVC, AC3 — ne sont pas lisibles dans un webview, et mpv gère déjà l'enregistrement, les en-têtes HTTP et la reprise de position.)*
- Enrichissement des métadonnées (note, année, durée, synopsis, image de fond, genres) et barres de progression de « Reprendre » : prévus en **phase 2** (§9). *(Mon choix.)*
- Rebranding (nom, icône, identifiant), changements CI/Docker hors build du front, refonte du backend.
- Version mobile (Android/iOS).

## 4. Anti-objectifs (ce qui serait un échec même si « ça marche »)

- Perdre une fonction existante, ou la rendre nettement plus difficile d'accès (ex. : actions groupées, chaînes custom, restream).
- Une app jolie mais **lente** : la recherche instantanée et la faible consommation mémoire sont des arguments de l'app. Les listes de dizaines de milliers de chaînes doivent rester fluides (pagination serveur de 36 éléments existante, virtualisation/défilement infini côté front).
- Une navigation clavier/télécommande cassée ou approximative.
- Une interface « Netflix » qui rend mal avec de vraies données IPTV : logos manquants ou flous, noms à rallonge (`|FR| TF1 HD ᴿᴬᵂ`), catégories par centaines. Chaque composant doit avoir un rendu soigné **sans image** (placeholder généré : initiales + dégradé déterministe dérivé du nom).
- Perdre les données utilisateur au passage au nouveau front.

## 5. Direction visuelle (validée sur maquette)

- **Thème sombre** (fond ~`#0b0b0f`), accent rouge → orange (`#e50914` → `#ff6a3d`), typographie sans-serif moderne (Inter), coins arrondis, survols animés (agrandissement léger + contour + ombre).
- **Barre de navigation en haut** : logo · Accueil · TV en direct · Films · Séries · Ma liste · [recherche] · [menu réglages]. Elle est transparente au-dessus de la bannière et devient opaque au défilement.
- **Accueil** :
  - **Bannière « à la une »** pleine largeur : image, titre, méta-données disponibles, boutons *Lecture* / *Plus d'infos* / *Ajouter à ma liste*.
  - **Rangées horizontales** défilantes :
    - *Reprendre* (historique `last_watched`, cartes paysage) ;
    - *En direct maintenant* (chaînes favorites : logo, nom, et programme en cours + barre de progression quand l'EPG est disponible) ;
    - *Films* et *Séries* (affiches portrait) ;
    - *Ma liste* (favoris).
- **Chaînes live** : présentation dédiée (tuiles logo + nom + programme courant), jamais en affiche portrait.
- **Films / séries** : affiches portrait 2:3, note en badge quand elle existe.

Maquette de référence : [`assets/2026-11-02-home-mockup.html`](assets/2026-11-02-home-mockup.html) — accueil avec bannière, rangées *Reprendre*, *En direct maintenant* et *Films populaires*. Elle fixe l'ambiance, les proportions des cartes et le style des tuiles live ; les tailles exactes s'adaptent à une fenêtre desktop réelle. Les éléments affichés dans la maquette mais absents des données de phase 1 (note, durée, synopsis, progression) **ne sont affichés que s'ils existent**.

## 6. Inventaire fonctionnel à conserver (parité)

Référence : le code Angular actuel dans `src/app/`. En cas de doute sur un comportement, **le code Angular fait foi**.

**Navigation et recherche** (`home/`)
- Vues : Tout, Favoris, Catégories, Historique, Masqués.
- Filtres de type : live, films, séries.
- Recherche texte, avec un mode « mots-clés » (`use_keywords`).
- Tri : alphabétique ascendant/descendant, ou ordre du fournisseur.
- Pagination par 36 éléments (« charger plus »).
- Navigation dans une catégorie, une série (saisons) et une saison (épisodes), avec retour arrière.
- Retour en haut de page.
- Actions groupées sur le résultat courant : masquer, démasquer, mettre en favori, retirer des favoris.

**Actions sur une chaîne / un film / un épisode** (`channel-tile/`)
- Lire (`play`), avec gestion de `always_ask_save` pour l'enregistrement.
- Enregistrer.
- Favori.
- Masquer (chaîne ou groupe).
- Retirer de l'historique.
- Télécharger un film ou annuler le téléchargement, avec progression via l'événement `progress-{id}`.
- EPG (modale avec programmes, replay et rappels de notification).
- Éditer, partager ou supprimer une chaîne custom.
- Restream (modale : démarrage, IP locales et WAN, se regarder soi-même, partage d'un `.otv`).
- Copier l'URL.
- Annuler une lecture en cours.

**Sources et configuration** (`setup/`, `settings/`)
- Ajout de source : fichier M3U, lien M3U, Xtream, custom.
- Validation : nom de source unique, champs non vides.
- Liste des sources : rafraîchir, activer/désactiver, éditer (identifiants, user-agent, nombre max de flux, user-agent de flux, `use_tvg_id`), supprimer, afficher l'expiration Xtream, sauvegarder/restaurer les favoris, partager une source custom.
- Bouton « tout rafraîchir ».
- Réglages : `mpv_params`, `use_stream_caching`, `recording_path`, `default_view`, `volume`, `refresh_on_start`, `restream_port`, `enable_tray_icon` (hors Linux), `zoom`, `default_sort`, `enable_hwdec`, `always_ask_save`, `enable_gpu`.
- Suppression de la base, avec confirmation.

**Contenu custom**
- Ajouter ou éditer une chaîne custom (en-têtes HTTP inclus).
- Ajouter, éditer ou supprimer un groupe custom (avec réaffectation des chaînes).
- Importer des fichiers `.otv`, `.otvg` et `.otvp`.
- Autocomplétion des groupes.

**Global**
- Modale « Quoi de neuf » au changement de version.
- Modale d'erreur.
- Toasts de notification.
- Gestionnaire de téléchargements.
- Détection conteneur (`is_container`).
- Rappels EPG relancés au démarrage (`on_start_check_epg`).
- « Refresh on start » une fois par session.
- Zoom de l'interface.

**Raccourcis clavier existants**
- `Ctrl/Cmd+F` : recherche.
- `Ctrl+A` / `S` / `D` / `R` : vues Tout / Catégories / Historique / Favoris.
- `Ctrl+Q` / `W` / `E` : afficher ou masquer live / films / séries.
- Flèches : navigation entre les tuiles.

Le nouveau front peut **réorganiser** où se trouvent ces fonctions (ex. : vues réparties entre « TV en direct », « Films », « Séries », « Ma liste »), à condition que chacune reste accessible et que les raccourcis équivalents existent.

## 7. Contraintes techniques

- **Stack choisie par le propriétaire** : React + TypeScript, Tailwind CSS, shadcn/ui, Embla Carousel, Framer Motion.
- **Mes choix complémentaires** : Vite, React Router, TanStack Query (appels backend et cache), Zustand (état global : sources, réglages, téléchargements), `react-hotkeys-hook` (raccourcis), gestion du focus maison pour la navigation par flèches.
- **Couche API typée** : un module unique qui encapsule tous les `invoke`. Types TS miroirs de `src-tauri/src/types.rs` et des « enums » `u8` (`source_type`, `media_type`, `view_type`, `sort_type`, `bulk_action_type`).
- **Intégration Tauri** : adapter `build.devUrl`, `build.frontendDist`, `beforeDevCommand` et `beforeBuildCommand` dans `src-tauri/tauri.conf.json`. Gestionnaire de paquets : **pnpm** (déclaré dans `package.json`) ; supprimer `package-lock.json`.
- **Backend** : il peut être modifié librement, puisqu'on ne suit plus l'upstream. En phase 1, on ne le touche que si la parité ou la fluidité de la nouvelle interface l'exige. Chaque modification Rust est listée explicitement dans le plan, avec ses tests, et doit préserver les données existantes (migrations ajoutées, jamais modifiées).
- **Images distantes** : les URL de logos et d'affiches viennent des fournisseurs (http/https, parfois mortes). Le front doit gérer le chargement paresseux et l'échec d'image, avec repli sur le placeholder.
- **Linux/WebKitGTK** : animations et flous (`backdrop-filter`) doivent rester raisonnables. WebKitGTK est plus lent que Chromium.
- **Travail sur une branche dédiée.** L'app doit rester utilisable à la fin de chaque étape livrée.

## 7 bis. Décisions prises à la relecture (mes choix)

- **Programme en cours sur les tuiles live.** Le seul accès EPG est `get_epg(channel)` : une requête au fournisseur par chaîne, Xtream uniquement. Pour ne pas inonder le fournisseur :
  - en phase 1, le programme en cours n'apparaît **que dans la rangée « En direct maintenant »** (chaînes favorites, Xtream, 12 maximum) ;
  - il est chargé en différé, avec un cache front de 5 minutes ;
  - les tuiles de la grille TV en direct affichent logo et nom, sans EPG ;
  - un EPG en lot ou en cache côté Rust est renvoyé en phase 2.
- **Réglage `default_view`.** On garde les mêmes valeurs numériques en base, pour qu'un retour arrière vers le build Angular reste possible. Le nouveau front les interprète ainsi :
  - Tout → Accueil ;
  - Favoris → Ma liste ;
  - Catégories → TV en direct, vue par catégories ;
  - Historique → Accueil ;
  - Masqués → Accueil.
  
  L'écran de réglages propose ces libellés.
- **Persistance navigateur.** Les clés `localStorage` (`lastSeenVersion`) et `sessionStorage` (`refreshedOnStart`) sont réutilisées telles quelles. L'origine du webview ne change pas.

## 8. Ce qui est laissé au constructeur

- L'arborescence du projet React, le découpage en composants et le nommage.
- Les pages TV en direct, Films, Séries, Ma liste et Détail : mise en page exacte, dans l'esprit de §5. Pour le live, privilégier une grille de tuiles filtrable par catégorie.
- La façon de choisir le contenu de la bannière « à la une » avec les données de phase 1. Par exemple : un film ou une série favori, ou récemment regardé, possédant une image. Repli : bannière sur la reprise ou sur une chaîne live.
- La place des actions secondaires (menu contextuel au clic droit, menu « … » sur la carte, panneau de détail).
- L'ordre de migration des écrans, et l'éventuelle cohabitation temporaire Angular/React pendant la transition.
- La stratégie de tests front (au minimum : la couche API typée et la logique de navigation au clavier).

## 9. Phase 2 (pour mémoire, non planifiée ici)

- **Métadonnées Xtream** : stocker note, date d'ajout, synopsis, genre et image de fond depuis les listes Xtream (le modèle `XtreamStream` actuel les ignore). Ajouter une commande de détail à la demande (`get_vod_info` / `get_series_info`). Rangées « Ajoutés récemment », « Top » et pages de détail riches.
- **Progression de lecture** : récupérer la position sauvegardée par mpv (`--save-position-on-quit`, dossier `watch_later`) ou passer par l'IPC mpv, pour alimenter les barres de « Reprendre ».
- Option TMDB pour enrichir les sources M3U.
