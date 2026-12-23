# Regroupement des versions de films et séries — conception

> Date : 2026-11-02 · Projet : open-tv-enhanced (v2.0.0, front React `web/`, back Rust `src-tauri/`) · Statut : en attente d'approbation

## 1. Intention

Le fournisseur Xtream de l'utilisateur publie chaque film ou série en de nombreuses **versions**. Ce sont des entrées séparées, dans des catégories différentes, avec des noms incohérents :

- « Ted Lasso » existe en 16 versions : `Ted Lasso_fr`, `Ted Lasso-fr`, `Ted Lasso.-fr`, `Ted Lasso 4k (2020) FR`, `Ted Lasso_eng`, `Ted Lasso (2020) Multi-s`, `Ted Lasso_sub`, `IN - Ted Lasso (2020) IN`…
- « Dune » existe en `FR -4K Dune - 2021-4k`, `FR -uhd Dune | 2021`, `FR -4KL Dune`, `AR - AR - Dune  (2021)_sub`, `EN -4k Dune - 2021`, `HBO - Dune - 2021`…

La grille Séries ou Films affiche donc des rangées de doublons aux noms bizarres. L'utilisateur ne sait pas laquelle choisir, et ce qu'il cherche est noyé.

On regroupe toutes les versions d'un même titre en **une seule carte**. Le choix de la version se fait en ouvrant la carte, en voyant clairement pour chacune **la langue** (VF, VOSTFR, VO…) et **la qualité** (4K, 1080p…).

## 2. Faisabilité (vérifiée le 2026-11-02 sur les vraies données)

- **Clé de regroupement fiable : l'identifiant TMDB fourni par le fournisseur.** Le champ `tmdb` est présent dans les listes `get_series` et `get_vod_streams`. Les 16 versions de Ted Lasso ont toutes `tmdb = 97546`.
  - Séries : 52 527 entrées, dont 85 % avec un `tmdb`, soit environ 20 300 titres distincts.
  - Films : 229 083 entrées, dont 84 % avec un `tmdb`, soit environ 67 000 titres distincts. Certains ont plus de 10 versions.
  - Le champ n'est **pas enregistré aujourd'hui** (`XtreamStream` ne le lit pas).
- **Qualité réelle disponible à la demande :**
  - `get_series_info` (pour un épisode) et `get_vod_info` renvoient `info.video` (`codec_name`, `width`, `height`), `info.audio` (`codec_name`, `channels`) et `info.bitrate`.
  - Exemples : `Ted Lasso_fr` est en 720×404, H.264, AAC stéréo ; `Ted Lasso (2020) Multi-s` est en 1920×960, HEVC, E-AC3 5.1.
  - Environ 120 Ko par requête.
- **La langue audio des métadonnées n'est pas fiable** (souvent `und`). Les sous-titres n'y figurent pas. La langue se déduit donc du **préfixe de catégorie** (voir le filtre pays, `src-tauri/src/country.rs`) et des **marqueurs du nom**. Les plus fréquents sont `sub` (6 900), `de`, `fr`, `tr`, `eng`, `it`, `esp`, `vost` (1 840), `multi` (1 570) et `4k` (1 340), plus les formes `FR -uhd`, `FR -4K`, `(ᵁᴴᴰ)`, `_sub`, `-fr`, `.-fr`.
- **Le fournisseur ne donne pas la langue d'origine d'une œuvre.**

## 3. Objectifs

1. Dans les grilles **Films** et **Séries** (vue « Tout » et intérieur d'une catégorie, voir §6), les versions d'un même titre de la même source deviennent **une seule carte**, avec un badge « N versions ».
2. Un clic sur une carte regroupée ouvre **le choix de la version**. Chaque version y affiche :
   - sa langue (étiquette) ;
   - sa qualité, d'abord d'après le nom, puis la vraie résolution, le codec et l'audio dès que le fournisseur répond ;
   - sa catégorie d'origine.
3. **Rien n'est présélectionné** (choix de l'utilisateur).
4. **Version préférée dans les réglages** (choix de l'utilisateur), qui ne sert que de repère visuel :
   - si le titre a une version du type préféré, le badge de la carte le montre (par exemple « 16 versions · VO » avec un marqueur coloré) ;
   - dans la fenêtre de choix, ces versions sont mises en tête et en valeur, sans être sélectionnées.

## 4. Hors périmètre

- Chaînes live.
- Sources M3U (pas d'identifiant TMDB). Leurs films et séries restent affichés comme aujourd'hui.
- Interroger TMDB ou un autre service externe : pas de clé d'API, pas de langue d'origine.
- Fusionner des versions de **sources différentes**.
- Présélection ou lecture automatique de la version préférée.
- Détection de la langue des sous-titres au-delà des marqueurs du nom.

## 5. Anti-objectifs

- Perdre ou mélanger des **favoris, l'historique, la reprise de lecture ou les éléments masqués**. Ils restent attachés à une version précise, comme aujourd'hui.
- Ralentir la grille. Le regroupement se fait en base, avec la pagination actuelle. Aucune requête au fournisseur pour afficher la grille.
- Inonder le fournisseur de requêtes. Les infos techniques ne sont demandées qu'à l'ouverture du choix, pour les versions affichées, avec un nombre limité de requêtes simultanées et un cache.
- Casser le filtre pays, le filtre texte, le tri, les actions groupées ou le retour arrière avec filtres conservés.

## 6. Comportement détaillé

### 6.1 Grilles

- **Où.** Pages Films et Séries, vue « Tout » ; intérieur d'une catégorie (`/browse/category/:id`) quand elle contient des films ou séries.
  - *Mon choix :* dans une catégorie, on regroupe aussi (une catégorie « Apple TV+ » peut contenir `_eng` et `-fr`).
  - La vue « Catégories » liste des catégories, pas des titres : elle est inchangée.
- **Ce qui est regroupé.** Les entrées de même `source_id`, même `media_type` (film ou série) et même `tmdb` non vide et non « 0 ». Une entrée sans `tmdb` reste seule.
- **Avec les filtres.** Le regroupement porte sur les entrées qui passent déjà les filtres : pays, texte, masquées exclues. Avec le pays FR, la carte « Ted Lasso » regroupe 4 versions.
- **Une seule version après filtrage :** carte normale, comportement actuel. Le clic lance le film ou ouvre les saisons.
- **Titre affiché sur toutes les cartes Films et Séries**, *mon choix* : les cartes à une seule version et les entrées sans `tmdb` affichent elles aussi le **titre nettoyé**. On évite ainsi « FR -4K Dune - 2021-4k » trié sous « F » au milieu de titres propres. Le titre nettoyé est **stocké pour chaque film et chaque série** à l'import, avec un index, et sert au tri alphabétique. Le nom brut reste visible dans la fenêtre de choix et ailleurs dans l'app (§6.5).
- **Carte regroupée :**
  - titre nettoyé (par exemple « Ted Lasso » plutôt que « Ted Lasso_fr ») ;
  - image d'une des versions ;
  - badge « N versions » ;
  - marqueur de version préférée si applicable.
  - *Mon choix :* le titre nettoyé et l'image viennent de la version la plus représentative. Le nettoyage reprend l'esprit de `logos::normalize_name` : retirer les préfixes `XX -` / `XX:` / `|XX|`, les suffixes de langue et de qualité (`_fr`, `-eng`, `.-fr`, `4K`, `(ᵁᴴᴰ)`, `Multi-s`…), et garder l'année si elle est présente.
- **Pagination et tri** : ils s'appliquent aux cartes (titres regroupés), pas aux versions. Le tri alphabétique utilise le titre nettoyé ; « Ordre du fournisseur » utilise la première version rencontrée.

### 6.2 Fenêtre de choix de version

Maquette : `assets/2026-11-02-version-picker-mockup.html`. Elle montre une affiche à gauche, puis le titre, l'année, le genre et la note, puis la liste des versions.

- **Versions listées**, *mon choix* : exactement celles que la carte a comptées. Elles passent les mêmes filtres : la page, la catégorie si l'on est dedans, le pays, le texte et les mots-clés, en excluant les masquées. Le nombre « N versions » correspond donc toujours à la liste. La commande de liste des versions reçoit les `Filters` complets, plus le `tmdb`.
- **Année, genre et note**, *mon choix* : ils viennent de la réponse `get_vod_info` / `get_series_info` de la première version chargée (`info.releaseDate`/`releasedate`, `info.genre`, `info.rating`). C'est la même requête que pour les infos techniques, sans appel supplémentaire. Tant qu'elle n'est pas arrivée, la ligne d'en-tête n'affiche que le titre et « N versions ».

Chaque ligne affiche :
- **Langue**, une étiquette parmi les suivantes (règles exactes au §6.4) : `VF`, `VOSTFR`, `MULTI-ST` (multi-sous-titres), `VO EN` (catégorie EN, UK ou US sans marqueur de doublage), `VOST` (VO sous-titrée, langue de sous-titres autre ou inconnue, par exemple `_sub` en catégorie AR), sinon le code de langue ou de pays (`ES`, `DE`, `IT`, `AR`…).
- **Qualité** : `4K` si le nom le dit. Ensuite, une fois chargée, la hauteur réelle en `2160p` / `1080p` / `720p` / `SD`, le codec vidéo et l'audio (`stéréo`, `5.1`). Un emplacement gris s'affiche pendant le chargement. Si la requête échoue, la ligne reste avec ce que donne le nom.
- **Catégorie d'origine** (par exemple « FR · Apple TV+ »).

Ordre des lignes, *mes choix* :
1. versions du type préféré ;
2. VF, VOSTFR et MULTI-ST ;
3. VO EN ;
4. les autres langues, repliées derrière « + N autres versions » qui les déplie.

Dans chaque groupe, la meilleure qualité connue passe en premier.

- **Clic sur une ligne** : un film se lance (même chemin qu'aujourd'hui, y compris la reprise) ; une série ouvre ses saisons pour cette version (route actuelle `/browse/series/:sourceId/:seriesId`). Le retour arrière ramène à la grille avec les filtres conservés.
- **Clavier** : la fenêtre se navigue aux flèches comme le reste de l'app ; Échap la ferme.
- **Actions par version**, *mon choix* : chaque ligne donne accès au menu d'actions existant (`ChannelActionMenu` : favori, masquer, télécharger…).
- **Menu de la carte regroupée**, *mon choix* : il contient une seule action, « Masquer toutes les versions ». Elle masque les versions comptées par la carte, via une nouvelle commande qui prend une liste d'ids, puis rafraîchit la grille. Il n'y a pas de favori au niveau du groupe, mais la carte affiche l'état favori si au moins une version est en favori.

### 6.3 Réglage « Version préférée »

- Dans les réglages, *mon choix pour les libellés* : « Aucune » (par défaut), « VF », « VO ».
  - **VO** est satisfait par une version `VOSTFR`, `MULTI-ST` ou `VO EN`. Choix de l'utilisateur : pour un film anglophone, il veut la VO anglaise ; pour une autre langue, la VO sous-titrée français. Comme l'app ne connaît pas la langue d'origine, le marqueur s'allume pour l'une de ces trois étiquettes. **Limite acceptée par l'utilisateur :** une série étrangère disponible seulement en doublage anglais allumera aussi le marqueur.
  - **VF** est satisfait par une version `VF`.
- Stocké avec les autres réglages (`settings`, côté Rust et front).

### 6.4 Règles de l'étiquette de langue (*mes choix*)

On les applique dans l'ordre : la première règle qui s'applique donne l'étiquette. Les **marqueurs du nom passent avant la catégorie**, parce qu'ils décrivent la version elle-même alors que la catégorie est souvent thématique (« Apple TV+ », « IMDB TOP 50 »).

1. Le nom contient `vostfr` ou `vost` : `VOSTFR`.
2. Le nom contient `multi-s`, `multisub` ou `multi sub`, ou la catégorie a le préfixe `MULTI` : `MULTI-ST`.
3. Le nom contient un marqueur sous-titré générique (`_sub`, `-sub`, ` sub`, `vose`) : `VOST`, suivi du code de la catégorie s'il existe (par exemple `VOST AR`).
4. Le nom porte un marqueur de langue explicite :
   - `fr`, `vf`, `vff`, `french` : `VF` ;
   - `eng`, `en` : `VO EN` ;
   - `esp`, `es`, `de`, `it`, `pl`, `tr`… : ce code en majuscules (`ES`, `DE`…).
   
   Un marqueur compte en suffixe (`_fr`, `-fr`, `.-fr`, ` FR`) ou en préfixe (`FR - `, `FR -4K `, `EN -4k `).
5. Sinon, on prend le code de la catégorie :
   - `FR`, `BE`, `CH`, `CA` (catégorie francophone) : `VF` ;
   - `EN`, `UK`, `US` : `VO EN` ;
   - autre code : ce code.
6. Sinon (pas de marqueur, catégorie sans code) : `?`, affiché « Langue inconnue ».

Un « marqueur de doublage » qui empêcherait `VO EN` n'existe pas dans les données observées : il n'y a pas de règle pour ça.

Les tests unitaires couvrent au minimum, avec le préfixe de catégorie réel indiqué :

| Version | Catégorie | Étiquette attendue |
|---|---|---|
| `Ted Lasso_fr` | `FR` | `VF` |
| `Ted Lasso-fr` | `FR` | `VF` |
| `Ted Lasso.-fr` | `FR` | `VF` |
| `Ted Lasso 4k (2020) FR` | `FR` | `VF` |
| `Ted Lasso_eng` | `EN` | `VO EN` |
| `Ted Lasso-eng` | `EN` | `VO EN` |
| `Ted Lasso (2020) Multi-s` | `MULTI` | `MULTI-ST` |
| `Ted Lasso_sub` | `AR` | `VOST AR` |
| `Ted Lasso_esp` | `ES` | `ES` |
| `Ted Lasso (2020) DE` | `DE` | `DE` |
| `IN - Ted Lasso (2020) IN` | `IN` | `IN` |
| `Ted Lasso (2020)` | `GR` | `GR` |
| `AR - AR - Dune  (2021)_sub` | catégorie au choix | `VOST…` |
| `EN -4k Dune - 2021` | catégorie au choix | `VO EN` |
| `HBO - Dune - 2021` | catégorie sans code | `?` |

`HBO`, `OSN` et `NF` sont des noms de plateformes, pas des langues : ils ne comptent pas comme marqueur.

Qualité tirée du nom : `4K` si le nom contient `4k`, `4kl`, `uhd` ou `ᵁᴴᴰ`. Le reste vient des infos techniques.

### 6.5 Ailleurs dans l'app

Accueil, recherche globale et Ma liste (favoris, historique, masqués) : **pas de regroupement**. Les cartes restent des versions précises, avec leur nom brut, car favoris et historique y sont propres à une version.

## 7. Données et contraintes techniques

- **Nouvelle colonne** sur `channels` pour l'identifiant TMDB, remplie à l'import et au rafraîchissement Xtream (`XtreamStream` doit lire `tmdb`, qui peut être une chaîne, un nombre, vide ou « 0 »). Elle est ajoutée par une **nouvelle migration** en fin de liste (ne jamais modifier les migrations existantes). Les données existantes ne l'ont pas : elles se remplissent au prochain rafraîchissement de la source. *Mon choix :* pas de passe de rattrapage, puisque le rafraîchissement est le chemin normal. Avant le rafraîchissement, aucune carte n'est regroupée, comme aujourd'hui.
- **Étiquette de langue et marqueur de qualité** : calculés côté Rust à partir du nom et de la catégorie, au même endroit que le code pays.
  - *Mon choix :* les stocker en base à l'import (colonnes dédiées), pour que la grille puisse calculer en SQL « a une version du type préféré » et le nombre de versions sans relire tous les noms.
  - L'heuristique de langue a des tests unitaires construits sur les noms réels du §2 et du §1.
- **Activation du regroupement**, *mon choix* : l'accueil et la recherche globale passent aussi par `search()`. Le regroupement est donc activé par un champ explicite de `Filters` (par exemple `group_versions`). Seules les pages Films, Séries et l'intérieur d'une catégorie l'envoient, et il est absent par défaut (`#[serde(default)]`).
- **Requête de grille regroupée** : `search` (pages Films et Séries, catégories) renvoie une ligne par titre. Elle porte le nombre de versions, l'indicateur « contient le type préféré », l'état favori agrégé et une version représentative. Elle doit rester rapide sur 229 000 films : indexer la nouvelle colonne.
- **Liste des versions d'un titre** : nouvelle commande qui prend la source, le type et le `tmdb`, applique les mêmes filtres (pays, masquées) et renvoie les versions avec étiquette et catégorie.
- **Infos techniques d'une version** : nouvelle commande qui appelle `get_vod_info` (film) ou `get_series_info` (série ; premier épisode disponible) et renvoie hauteur, largeur, codecs et canaux audio.
  - Client HTTP : `utils::http_client_builder()`.
  - Cache en mémoire par version pendant la session.
  - Côté front, chargement progressif : 4 requêtes simultanées au plus, uniquement pour les lignes visibles, dépliées comprises.
- **Préservation au rafraîchissement** : le mécanisme `get_preserve`/`restore_preserve` doit continuer de restaurer favoris, historique et masqués par version. Le `tmdb` est recalculé à chaque import.
- **Types partagés** : `web/src/api/types.ts` et `src-tauri/src/types.rs` restent synchronisés.
- **Tests** : unitaires Rust (heuristique de langue et de qualité, nettoyage du titre, requête regroupée sur base en mémoire via `create_structure_on` et `migrations()`) ; tests front (badge, marqueur, ordre des lignes, repli « autres versions », clic film et série, chargement progressif). Aucun test ne touche le réseau ni la base de l'utilisateur.

## 8. Ce qui est laissé au constructeur

- La forme exacte de la fenêtre (dialogue ou panneau), dans le style de la maquette et de l'app (shadcn/ui, Tailwind).
- Le schéma exact des nouvelles colonnes et la requête SQL de regroupement (GROUP BY, fenêtre…), dans le respect des performances.
- Le choix de la version représentative pour l'image et le titre.
- Les libellés précis et les couleurs des étiquettes de langue.
