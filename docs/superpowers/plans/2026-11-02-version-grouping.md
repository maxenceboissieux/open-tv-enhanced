# Regroupement des versions — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dans les grilles Films et Séries, toutes les versions d'un même titre (même source, même `tmdb`) deviennent une seule carte. Une fenêtre permet de choisir la version, avec sa langue, sa qualité et sa catégorie. Un réglage « Version préférée » sert de repère visuel.

**Architecture :**
- **À l'import** (Rust), chaque film ou série reçoit en base :
  - son `tmdb` (lu dans les listes Xtream) ;
  - un titre nettoyé ;
  - une étiquette de langue, calculée à partir du nom et du préfixe de catégorie ;
  - un drapeau 4K.
- **`search()`** gagne un mode regroupé (une ligne par titre, avec le nombre de versions et l'indicateur de version préférée).
- **Nouvelles commandes** : la liste des versions d'un titre, les infos techniques d'une version (fournisseur, à la demande) et le masquage par ids.
- **Front** : badge sur `PosterCard`, nouvelle fenêtre `VersionPicker`, réglage dans `SettingsPage`.

**Tech Stack:**
- **Rust (Tauri 2)** : rusqlite, rusqlite_migration, reqwest (via `utils::http_client_builder()`) et serde_json.
- **Front** : React 19 + TS, TanStack Query 5, shadcn/ui (Dialog, Select), Tailwind v4 et Vitest (jsdom).

**Spec:** `docs/superpowers/specs/2026-11-02-version-grouping-design.md`. La maquette est dans `docs/superpowers/specs/assets/2026-11-02-version-picker-mockup.html`.

## Global Constraints

- **Migrations** : uniquement ajoutées en fin de `migrations()` (`src-tauri/src/sql.rs`), jamais en modifiant une migration existante.
- **Types synchronisés** : `web/src/api/types.ts` et `src-tauri/src/types.rs`. Tout nouveau champ Rust désérialisé depuis le front porte `#[serde(default)]`.
- **Client HTTP** : `utils::http_client_builder()` pour tout appel au fournisseur.
- **Tests** : aucun test ne touche le réseau ni la base de l'utilisateur.
  - Rust : base en mémoire via `create_structure_on` + `migrations().to_latest`, et une ligne `sources` insérée avant les `groups` ou `channels` (contrainte FK).
  - Front : `invoke` est mocké (voir `web/src/features/browse/BrowsePage.test.tsx`).
- **Regroupement** : uniquement pour `media_type` 1 (film) et 2 (série). Il faut un `tmdb` non nul et différent de 0, et la même `source_id`. Pas de regroupement pour l'accueil, la recherche globale ni Ma liste.
- **Pas de présélection** de version, nulle part.
- **Préférence** : « VO » est satisfaite par les étiquettes `VOSTFR`, `MULTI-ST` et `VO EN` ; « VF » par `VF` ; « Aucune » (valeur absente) ne marque rien.
- **Infos techniques** : 4 requêtes simultanées au plus côté front, uniquement pour les lignes affichées. Cache par version pendant la session.
- **Commandes** :
  - Rust : `cargo test --lib` dans `src-tauri/`.
  - Front : `pnpm vitest run` et `pnpm exec tsc -b` dans `web/`.
- **Messages de commit** : se terminent par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Base existante sans `tmdb`** (avant le rafraîchissement de la source) : les grilles restent identiques à aujourd'hui, une carte par entrée, et deux entrées à `tmdb` NULL ne sont jamais fusionnées. Test dans la tâche 3.
2. **`tmdb` sous toutes ses formes** : `"97546"`, `97546`, `""`, `"0"`, `0`, `null` ou absent. Seules les deux premières donnent `Some(97546)`. Test dans la tâche 2.
3. **Pagination sur des titres regroupés** : un titre n'apparaît que sur une page. Son nombre de versions compte les versions de toutes les pages, et la page 2 continue la page 1 sans trou ni doublon. Test dans la tâche 3.
4. **Fournisseur lent, en erreur ou sans `video`/`audio`** dans `info` : la ligne garde la qualité tirée du nom, sans chargement infini ni erreur bloquante. Les infos manquantes restent vides. Tests dans les tâches 4 et 7.
5. **Masquer depuis la fenêtre ou la carte** :
   - masquer une version fait baisser le nombre de versions ;
   - masquer toutes les versions fait disparaître la carte ;
   - les autres versions ne bougent pas.
   
   Test dans la tâche 7.

---

### Task 1 : Heuristiques de version (Rust, pur)

**Files:**
- Create: `src-tauri/src/versions.rs`
- Modify: `src-tauri/src/lib.rs` (déclarer `pub mod versions;` à côté de `pub mod country;`)

**Interfaces:**
- Consumes : `crate::country::country_code(group_name: &str) -> Option<String>`, qui existe déjà.
- Produces :
  - `pub fn lang_label(name: &str, category: Option<&str>) -> String` ;
  - `pub fn is_uhd(name: &str) -> bool` ;
  - `pub fn clean_title(name: &str) -> String` ;
  - `pub fn satisfies(preferred: &str, label: &str) -> bool` ;
  - `pub fn preferred_labels(preferred: &str) -> &'static [&'static str]`, qui renvoie `["VF"]` pour `"VF"`, `["VOSTFR","MULTI-ST","VO EN"]` pour `"VO"`, et `[]` sinon.

- [ ] **Step 1 : écrire les tests qui échouent**, dans `#[cfg(test)] mod tests` de `versions.rs`.
  - `lang_label_matches_spec_table` : un `assert_eq!` par ligne du tableau §6.4 de la spec. La catégorie est passée avec son préfixe réel, par exemple `Some("|FR| ✪ FRANCAISE")`.
    - `("Ted Lasso_fr", "|FR| ✪ FRANCAISE")` donne `"VF"`, et de même pour `Ted Lasso-fr`, `Ted Lasso.-fr` et `Ted Lasso 4k (2020) FR`.
    - `("Ted Lasso_eng", "|EN| ✪ APPLE TV+")` donne `"VO EN"`, et de même pour `Ted Lasso-eng`.
    - `("Ted Lasso (2020) Multi-s", "|MULTI| ✪ ENGLISH MULTISUB")` donne `"MULTI-ST"`.
    - `("Ted Lasso_sub", "|AR| ✪ مسلسلات مترجمه")` donne `"VOST AR"`.
    - `("Ted Lasso_esp", "|ES| ✪ ESPAÑOLAS")` donne `"ES"`.
    - `("Ted Lasso (2020) DE", "|DE| ✪ IMDB TOP 50")` donne `"DE"`.
    - `("IN - Ted Lasso (2020) IN", "|IN| ✪ INDIAN DAILY SOAP")` donne `"IN"`.
    - `("Ted Lasso (2020)", "|GR| ✪ GREECE SUB")` donne `"GR"`.
    - `("AR - AR - Dune  (2021)_sub", "|AR| x")` donne `"VOST AR"`.
    - `("EN -4k Dune - 2021", "x")` donne `"VO EN"`.
    - `("HBO - Dune - 2021", "Films")` donne `"?"`.
    - `("Dune vostfr", "|FR| x")` donne `"VOSTFR"` (le marqueur passe avant la catégorie).
    - `("Dune_eng", "|FR| x")` donne `"VO EN"` (le marqueur du nom passe avant la catégorie).
    - `("Dune", "|CA| x")` donne `"VF"` ; `("Dune", "|US| x")` donne `"VO EN"`.
    - `("Dune", None)` donne `"?"`.
    - `("NF - Dune", "Films")` donne `"?"`, car `HBO`, `OSN` et `NF` ne sont pas des langues.
  - `uhd_markers` :
    - `is_uhd` est vrai pour `"FR -4K Dune - 2021-4k"`, `"FR -uhd Dune | 2021"`, `"FR -4KL Dune"`, `"IT -uhd 65 (ᵁᴴᴰ)"` et `"Ted Lasso 4k (2020) FR"` ;
    - il est faux pour `"Ted Lasso_fr"` et `"Dune 1984"`.
  - `clean_title_strips_versions` :
    - `"Ted Lasso_fr"`, `"Ted Lasso-fr"`, `"Ted Lasso.-fr"`, `"Ted Lasso_eng"` et `"Ted Lasso_sub"` donnent tous `"Ted Lasso"` ;
    - `"Ted Lasso 4k (2020) FR"`, `"Ted Lasso (2020) Multi-s"` et `"IN - Ted Lasso (2020) IN"` donnent `"Ted Lasso (2020)"` ;
    - `"FR -4K Dune - 2021-4k"` et `"FR -uhd Dune | 2021"` donnent `"Dune (2021)"` ;
    - `"AR - AR - Dune  (2021)_sub"` et `"HBO - Dune - 2021"` donnent `"Dune (2021)"` ;
    - `"IT -uhd 65 (ᵁᴴᴰ)"` donne `"65"` ;
    - `"Dune: Part Two"` reste `"Dune: Part Two"` ;
    - un nom qui deviendrait vide (`"FR - "`) renvoie le nom d'origine nettoyé de ses espaces.
  - `preference` :
    - `satisfies("VO", "VOSTFR")`, `satisfies("VO", "MULTI-ST")`, `satisfies("VO", "VO EN")` et `satisfies("VF", "VF")` sont vrais ;
    - `satisfies("VO", "VF")`, `satisfies("VO", "VOST AR")`, `satisfies("VF", "VO EN")` et `satisfies("", "VF")` sont faux.

- [ ] **Step 2 : vérifier l'échec.** `cargo test --lib versions` doit échouer à la compilation, puisque les fonctions n'existent pas encore.

- [ ] **Step 3 : implémenter les quatre fonctions et `preferred_labels`.**
  - Règles de `lang_label` : spec §6.4, appliquées dans cet ordre (la première qui s'applique gagne). Le code de catégorie vient de `country_code(category)`.
  - Marqueurs du nom, comparés en minuscules :
    - en suffixe : séparateurs `_`, `-`, `.-`, `.` ou espace, en fin de nom ;
    - en préfixe : `XX - `, `XX -4K `, `XX -uhd `… ;
    - en plus, ` FR` ou ` IN` en fin de nom après une année entre parenthèses.
  - Plateformes ignorées comme marqueurs : `HBO`, `OSN`, `NF`.
  - `clean_title` :
    - retire les préfixes `XX - ` (éventuellement répétés et suivis de `4k`, `4kl` ou `uhd`) et les noms de plateforme `HBO - `, `OSN - `, `NF - ` ;
    - retire les suffixes de langue, de qualité et de sous-titres ;
    - remplace ` | 2021` et ` - 2021` (année finale) par ` (2021)` ;
    - normalise les espaces.

- [ ] **Step 4 : vérifier le succès.** `cargo test --lib versions` doit tout passer.

- [ ] **Step 5 : commit.** `git commit -m "feat(versions): language label, uhd and clean title heuristics"`

---

### Task 2 : Stockage à l'import (migration, `Channel`, Xtream, M3U)

**Files:**
- Modify :
  - `src-tauri/src/sql.rs` : `migrations()`, `insert_channel` et `row_to_channel` ;
  - `src-tauri/src/types.rs` : `Channel` ;
  - `src-tauri/src/xtream.rs` : `XtreamStream` et `convert_xtream_live_to_channel` ;
  - toutes les constructions littérales de `Channel` (14, à trouver avec `grep -rn "Channel {" src-tauri/src`) ;
  - `web/src/api/types.ts` : `Channel`.

**Interfaces:**
- Consumes : Task 1 (`lang_label`, `is_uhd`, `clean_title`).
- Produces :
  - **Colonnes** `channels.tmdb INTEGER`, `channels.title TEXT`, `channels.lang TEXT` et `channels.uhd INTEGER`, avec les index `(source_id, media_type, tmdb)` et `(title)`.
  - **Champs de `Channel`** (Rust et TS, tous optionnels, `#[serde(default)]`, et `skip_serializing_if = "Option::is_none"` côté Rust) : `tmdb: Option<i64>`, `title: Option<String>`, `lang: Option<String>`, `uhd: Option<bool>`, `versions: Option<u32>` et `has_preferred: Option<bool>`. Les deux derniers ne sont remplis que par les tâches 3 et 4.
  - **Fonction** `fn parse_tmdb(v: &serde_json::Value) -> Option<i64>` dans `xtream.rs`.

- [ ] **Step 1 : écrire les tests qui échouent.**
  - `xtream.rs`, test `parse_tmdb_forms` :
    - `json!("97546")` et `json!(97546)` donnent `Some(97546)` ;
    - `json!("")`, `json!("0")`, `json!(0)`, `json!(null)` et `json!("abc")` donnent `None`.
  - `sql.rs`, test `insert_channel_annotates_vod` : sur une base en mémoire, `insert_channel` reçoit un film `name = "FR -4K Dune - 2021-4k"`, `group = Some("|FR| ✪ MY CANAL")`, `media_type = 1`, `tmdb = Some(438631)`. Une lecture par `row_to_channel` doit donner `tmdb == Some(438631)`, `title == Some("Dune (2021)")`, `lang == Some("VF")` et `uhd == Some(true)`.
  - Même test, une chaîne live (`media_type = 0`) : `title`, `lang` et `uhd` restent `None`.

- [ ] **Step 2 : vérifier l'échec.** `cargo test --lib parse_tmdb insert_channel_annotates` doit échouer à la compilation ou à l'exécution.

- [ ] **Step 3 : implémenter.**
  - **Migration** en fin de liste : `ALTER TABLE` pour les 4 colonnes, puis les 2 index.
  - **`Channel`** : ajouter `#[derive(Default)]` et compléter les littéraux existants (`..Default::default()` est accepté).
  - **`XtreamStream`** : ajouter `#[serde(default)] tmdb: serde_json::Value`. `convert_xtream_live_to_channel` le passe dans `parse_tmdb`.
  - **`insert_channel`** : pour `media_type` 1 ou 2, calculer `title = clean_title(name)`, `lang = lang_label(name, group.as_deref())` et `uhd = is_uhd(name)`. Insérer `tmdb`, `title`, `lang` et `uhd`, et les ajouter au `DO UPDATE SET`.
  - **M3U** : il passe par `insert_channel`, il reçoit donc titre, langue et 4K sans `tmdb`.
  - **`row_to_channel`** : lire les 4 colonnes.

- [ ] **Step 4 : vérifier le succès.**
  - `cargo test --lib` : tout passe, y compris les tests existants.
  - `pnpm exec tsc -b` (dans `web/`) : OK.

- [ ] **Step 5 : commit.** `git commit -m "feat(versions): store tmdb, clean title, language and uhd at import"`

---

### Task 3 : Mode regroupé dans `search()`

**Files:**
- Modify : `src-tauri/src/sql.rs` (`search` et un helper extrait), `src-tauri/src/types.rs` (`Filters`), `web/src/api/types.ts` (`Filters`).

**Interfaces:**
- Consumes : les colonnes de la tâche 2, `versions::preferred_labels`, et `country::sql_filter`, qui existe déjà.
- Produces :
  - **Champs de `Filters`** : `#[serde(default)] group_versions: bool` et `#[serde(default)] preferred_version: Option<String>`. En TS : `group_versions?: boolean` et `preferred_version?: string | null`.
  - **Comportement** : quand `group_versions` est vrai, `view_type == ALL`, `series_id` est `None` et `media_types` ne contient que 1 et/ou 2, `search` renvoie une ligne par clé de regroupement.
    - La clé est `tmdb` pour les lignes à `tmdb` non NULL, sinon l'`id` (pas de fusion).
    - La ligne renvoyée est une version représentative. Le constructeur la choisit : par exemple le plus petit `id`, c'est-à-dire l'ordre du fournisseur.
    - Elle porte `versions = Some(n)`, `has_preferred = Some(bool)` (au moins une version du groupe a une étiquette dans `preferred_labels(preferred_version)`) et `favorite` = vrai si au moins une version du groupe est en favori.
  - **Filtres** : les mêmes qu'aujourd'hui (texte et mots-clés, sources, types, `hidden = 0`, `url IS NOT NULL`, `group_id`, pays) s'appliquent **avant** le regroupement.
  - **Tri et pagination** : ils portent sur les groupes. L'ordre du fournisseur suit la plus petite `id` du groupe ; l'ordre alphabétique suit `COALESCE(title, name)`.
  - **Helper** pour la tâche 4 : `fn channel_conditions(conn: &Connection, filters: &Filters, media_types: &[u8]) -> Result<(String, Vec<Box<dyn rusqlite::ToSql>>)>`, qui renvoie la clause WHERE et ses paramètres. Il est extrait de `search()` pour que `search` et `get_versions` partagent exactement les mêmes filtres. Le constructeur peut adapter la forme exacte, à condition que la tâche 4 l'utilise.
  - **Test** : `search` doit pouvoir s'exécuter sur une connexion de test. Extraire `fn search_on(conn: &Connection, filters: Filters) -> Result<Vec<Channel>>`, et faire de `search(filters)` un appel `search_on(&get_conn()?, filters)`.

- [ ] **Step 1 : écrire les tests qui échouent** (`sql.rs`, base en mémoire ; tous les noms suivants sont des tests).
  - **Données** : source 1 ; groupes `|FR| A` (id 1) et `|EN| B` (id 2). Séries, toutes avec `url` non NULL :
    - `Ted Lasso_fr` (g1, tmdb 97546, lang VF) ;
    - `Ted Lasso-fr` (g1, tmdb 97546, VF) ;
    - `Ted Lasso_eng` (g2, tmdb 97546, VO EN) ;
    - `Solo A` et `Solo B` (g1, tmdb NULL) ;
    - `Dune_fr` (g1, tmdb 1, VF, favorite = 1) ;
    - `Dune_eng` (g2, tmdb 1, VO EN, hidden = 1).
  - **`grouped_search_merges_by_tmdb`** (`group_versions = true`, `media_types = [2]`, tri A→Z) : 4 lignes. Ted Lasso a `versions == Some(3)` ; Dune a `versions == Some(1)` et `favorite == true` ; `Solo A` et `Solo B` sont séparées, avec `versions == Some(1)`.
  - **`grouped_search_without_flag_is_unchanged`** (`group_versions = false`) : 7 − 1 masquée = 6 lignes, sans `versions`.
  - **`grouped_search_respects_country`** (`country = Some("FR")`) : Ted Lasso a `versions == Some(2)`.
  - **`grouped_search_preferred_flag`** :
    - `preferred_version = Some("VO")` : Ted Lasso a `has_preferred == Some(true)` et Dune `Some(false)`, car sa VO est masquée ;
    - `Some("VF")` : les deux ont `Some(true)` ;
    - `None` : les deux ont `Some(false)`.
  - **`grouped_search_paginates_groups`** : 40 titres distincts à 2 versions chacun (80 lignes, `PAGE_SIZE` = 36). Page 1 : 36 groupes ; page 2 : 4 groupes. L'union des `title` fait 40 titres distincts, et chaque ligne a `versions == Some(2)`.
  - **`grouped_search_null_tmdb_never_merges`** : deux lignes nommées pareil (`url` différentes), `tmdb` NULL. On obtient 2 cartes.

- [ ] **Step 2 : vérifier l'échec.** `cargo test --lib grouped_search` doit échouer.

- [ ] **Step 3 : implémenter.**
  - Extraire `search_on` et `channel_conditions`, sans changer le comportement non regroupé : les tests existants le gardent.
  - Ajouter le mode regroupé, par exemple `WITH f AS (SELECT … WHERE <conditions>) SELECT … GROUP BY COALESCE('t'||tmdb, 'i'||id)` en joignant la ligne représentative.
  - `row_to_channel` lit `versions` et `has_preferred` s'ils sont présents ; le constructeur choisit comment.
  - Le mode regroupé ne doit pas s'appliquer à la vue Catégories : `search_group` reste inchangé.

- [ ] **Step 4 : vérifier le succès.** `cargo test --lib` doit tout passer.

- [ ] **Step 5 : commit.** `git commit -m "feat(versions): grouped search mode"`

---

### Task 4 : Commandes `get_versions`, `get_version_info` et `hide_channels`

**Files:**
- Modify : `src-tauri/src/sql.rs`, `src-tauri/src/xtream.rs`, `src-tauri/src/types.rs`, `src-tauri/src/lib.rs` (enregistrement des commandes), `web/src/api/types.ts`, `web/src/api/commands.ts`.

**Interfaces:**
- Consumes : `channel_conditions` et `search_on` de la tâche 3 ; `get_xtream_http_data`, `build_xtream_url` et `get_user_agent_from_source` de `xtream.rs`.
- Produces :
  - `sql::get_versions_on(conn: &Connection, filters: Filters, tmdb: i64) -> Result<Vec<Channel>>` : les mêmes conditions que la grille, plus `tmdb = ?`, sans pagination ni regroupement. Chaque ligne a `has_preferred = Some(satisfies(pref, lang))`. Commande Tauri `get_versions(filters, tmdb)`.
  - `sql::hide_channels(ids: &[i64]) -> Result<()>` : `UPDATE channels SET hidden = 1 WHERE id IN (…)`. Commande `hide_channels(ids)`.
  - Struct `VersionInfo` (Rust et TS ; tous les champs sont optionnels) :
    - `width: Option<u32>`, `height: Option<u32>` ;
    - `video_codec: Option<String>`, `audio_codec: Option<String>`, `audio_channels: Option<u32>` ;
    - `year: Option<String>`, `genre: Option<String>`, `rating: Option<f32>`.
  - `xtream::parse_version_info(body: &serde_json::Value, media_type: u8) -> VersionInfo` :
    - **film** : lit `info.video.{width,height,codec_name}`, `info.audio.{codec_name,channels}`, l'année de `info.releasedate` (4 premiers caractères), `info.genre` et `info.rating` ;
    - **série** : lit l'en-tête dans `info.{releaseDate,genre,rating}`, et la technique dans le **premier épisode de la plus petite saison** de `episodes` (`episodes[s][0].info.video` et `.audio`).
  - `xtream::get_version_info(channel: Channel) -> Result<VersionInfo>` :
    - appelle `get_vod_info&vod_id={stream_id}` (film) ou `get_series_info&series_id={url}` (série) ;
    - garde un cache de session `static CACHE: LazyLock<Mutex<HashMap<i64, VersionInfo>>>` indexé par l'id de la version ;
    - expose la commande Tauri `get_version_info(channel)`.
  - Front, dans `api` : `getVersions(filters: Filters, tmdb: number)`, `getVersionInfo(channel: Channel)` et `hideChannels(ids: number[])`.

- [ ] **Step 1 : écrire les tests qui échouent.**
  - **`get_versions_lists_filtered_versions`** (`sql.rs`, mêmes données que la tâche 3) :
    - `tmdb` 97546 avec `country = FR` donne 2 lignes ;
    - sans pays, 3 lignes ;
    - `tmdb` 1 donne 1 ligne (la version masquée est exclue) ;
    - avec `preferred_version = "VO"`, seule `Ted Lasso_eng` a `has_preferred == Some(true)`.
  - **`hide_channels_hides_only_given_ids`** : on masque `Ted Lasso_fr` et `Ted Lasso-fr`. En recherche regroupée, Ted Lasso a ensuite `versions == Some(1)` ; les autres titres ne changent pas.
  - **`parse_version_info_movie`** (`xtream.rs`) : un corps `json!({"info": {"releasedate": "2024-02-27", "genre": "Science-Fiction, Aventure", "rating": "8.301", "video": {"codec_name": "hevc", "width": 3840, "height": 1600}, "audio": {"codec_name": "eac3", "channels": 6}}})`. Résultat : `height == Some(1600)`, `video_codec == Some("hevc")`, `audio_channels == Some(6)`, `year == Some("2024")` et `rating == Some(8.301)`.
  - **`parse_version_info_movie_without_tech`** : le même corps sans `video` ni `audio` (cas réel : Dune FR 4K). Les champs techniques sont `None`, et `year` et `genre` sont présents.
  - **`parse_version_info_series`** :
    - le corps a `info: {"releaseDate": "2020-08-14", "genre": "Comédie / Drame", "rating": "9"}` ;
    - `episodes: {"2": [{"info": {"video": {"height": 1080}}}], "1": [{"info": {"video": {"codec_name": "h264", "width": 720, "height": 404}, "audio": {"codec_name": "aac", "channels": 2}}}]}` ;
    - résultat : `height == Some(404)` (saison 1), `year == Some("2020")` et `audio_channels == Some(2)`.
  - **`parse_version_info_garbage`** : `json!([])` et `json!({"info": []})` donnent un `VersionInfo::default()`, sans panique.

- [ ] **Step 2 : vérifier l'échec.** `cargo test --lib versions parse_version_info hide_channels` doit échouer.

- [ ] **Step 3 : implémenter.**
  - Les fonctions et les 3 commandes Tauri (`#[tauri::command(async)]`, erreurs via `map_err_frontend`), enregistrées dans `generate_handler!`.
  - `get_version_info` ne met en cache que les succès.

- [ ] **Step 4 : vérifier le succès.** `cargo test --lib` et `pnpm exec tsc -b` doivent passer.

- [ ] **Step 5 : commit.** `git commit -m "feat(versions): versions list, technical info and hide commands"`

---

### Task 5 : Réglage « Version préférée »

**Files:**
- Modify : `src-tauri/src/settings.rs`, `src-tauri/src/types.rs` (`Settings`), `web/src/api/types.ts` (`Settings`), `web/src/features/settings/SettingsPage.tsx`, `web/src/features/settings/SettingsPage.test.tsx`.

**Interfaces:**
- Produces :
  - clé `pub const PREFERRED_VERSION: &str = "preferredVersion";` ;
  - champ `preferred_version: Option<String>` dans `Settings` (Rust et TS : `preferred_version: string | null`). Valeurs : `"VF"`, `"VO"` ou absent (« Aucune »).

- [ ] **Step 1 : écrire le test qui échoue.**
  - Dans `SettingsPage.test.tsx`, sur le modèle des tests existants pour `default_sort`, test `"saves the preferred version"` :
    - la page affiche un select étiqueté « Version préférée » avec « Aucune », « VF » et « VO (VOSTFR, multi-sous-titres ou anglais) » ;
    - choisir VO envoie `update_settings` avec `preferred_version: "VO"` ;
    - choisir Aucune envoie `preferred_version: null`.
  - Côté Rust, test `settings_roundtrip_preferred_version` dans `settings.rs`, s'il existe déjà un test équivalent pour une autre clé. Sinon, le test front suffit.

- [ ] **Step 2 : vérifier l'échec.** `pnpm vitest run src/features/settings` doit échouer.

- [ ] **Step 3 : implémenter.** Lecture et écriture de la clé comme pour `default_sort`. Le select se place à côté de « Tri par défaut ».

- [ ] **Step 4 : vérifier le succès.** `pnpm vitest run` et `cargo test --lib` doivent passer.

- [ ] **Step 5 : commit.** `git commit -m "feat(settings): preferred version"`

---

### Task 6 : Grille regroupée (filtres, carte, badge)

**Files:**
- Modify :
  - `web/src/features/browse/filters.ts` et `filters.test.ts` ;
  - `web/src/features/browse/BrowsePage.tsx` ;
  - `web/src/components/media/PosterCard.tsx` ;
  - `web/src/features/browse/MediaGrid.tsx`.
- Test : `web/src/components/media/PosterCard.test.tsx` (à créer) et `web/src/features/browse/BrowsePage.test.tsx`.

**Interfaces:**
- Consumes : `Filters.group_versions` et `preferred_version` (tâche 3) ; `Channel.versions`, `has_preferred` et `title` (tâches 2 et 3) ; `Settings.preferred_version` (tâche 5).
- Produces :
  - `FilterContext.preferredVersion?: string | null` ;
  - `buildFilters` met `group_versions: true` pour `movies` et `series` en vue « Tout », et pour `category` quand ses types ne contiennent que Films et/ou Séries. Sinon il vaut `false`, et `preferred_version` vaut `ctx.preferredVersion ?? null`.
  - Dans `MediaGrid`, un clic sur une carte avec `versions > 1` appelle `onOpenVersions(channel)`, une nouvelle prop optionnelle de `MediaGrid`, au lieu de `activate`. Le menu d'actions de cette carte est remplacé par un menu à une seule entrée, « Masquer toutes les versions », qui appelle `onHideAllVersions(channel)`. Les deux props sont fournies par `BrowsePage` et branchées dans la tâche 7.

- [ ] **Step 1 : écrire les tests qui échouent.**
  - **`filters.test.ts`, `"groups versions on movies, series and vod categories only"`** :
    - `group_versions` est vrai pour `{kind:"movies"}`, `{kind:"series"}` et `{kind:"category", types:[1,2]}` ;
    - il est faux pour `{kind:"series", view:"categories"}`, `{kind:"live"}`, `{kind:"search"}`, `{kind:"myList"}` et `{kind:"category", types:[0]}` ;
    - `preferred_version` vaut `"VO"` quand `ctx.preferredVersion = "VO"`.
  - **`PosterCard.test.tsx`** :
    - `"shows the clean title in grouped results"` : `versions: 1`, `title: "Ted Lasso"` et `name: "Ted Lasso_fr"` affichent « Ted Lasso » ;
    - `"keeps the raw name outside grouped results"` : sans `versions` (accueil, recherche, Ma liste), `title: "Ted Lasso"` et `name: "Ted Lasso_fr"` affichent « Ted Lasso_fr », conformément à la spec §6.5 ;
    - `"shows the versions badge"` : `versions: 16` affiche « 16 versions », et `versions: 1` n'affiche aucun badge ;
    - `"marks the preferred version"` : `versions: 16`, `has_preferred: true` et le réglage `"VO"` affichent « 16 versions · VO ». Sans `has_preferred`, le badge n'a pas de marqueur.
  - **`BrowsePage.test.tsx`, `"sends grouped filters on the series page"`** : le store a `settings.preferred_version = "VO"`. Le premier `search` reçoit `group_versions: true` et `preferred_version: "VO"`.

- [ ] **Step 2 : vérifier l'échec.** `pnpm vitest run src/features/browse src/components/media` doit échouer.

- [ ] **Step 3 : implémenter.**
  - `PosterCard` affiche `channel.title ?? cleanDisplayName(channel.name)` seulement quand `channel.versions != null`, c'est-à-dire en résultat regroupé, où chaque ligne porte `versions`. Sinon, il garde `cleanDisplayName(channel.name)`.
  - Le badge se place en haut à droite, dans le style de la maquette : fond noir à 70 % d'opacité, bordure blanche à 20 %, texte de 9 à 10 px en gras. Le marqueur de préférence est un point coloré suivi de ` · VO` ou ` · VF`, avec le libellé lu dans le store (`useAppStore((s) => s.settings?.preferred_version)`).

- [ ] **Step 4 : vérifier le succès.** `pnpm vitest run` et `pnpm exec tsc -b` doivent passer.

- [ ] **Step 5 : commit.** `git commit -m "feat(versions): grouped grid cards with versions badge"`

---

### Task 7 : Fenêtre de choix de version

**Files:**
- Create :
  - `web/src/features/versions/VersionPicker.tsx` et `VersionPicker.test.tsx` ;
  - `web/src/features/versions/version-order.ts` et `version-order.test.ts` ;
  - `web/src/features/versions/use-version-info.ts`.
- Modify : `web/src/features/browse/BrowsePage.tsx`, pour gérer l'état ouvert/fermé et brancher `onOpenVersions` et `onHideAllVersions`.

**Interfaces:**
- Consumes :
  - `api.getVersions`, `api.getVersionInfo` et `api.hideChannels` (tâche 4) ;
  - `useActivateChannel(route).activate` (existant : un film se lance, une série charge ses épisodes et ouvre `/browse/series/...`) ;
  - `ChannelActionMenu` (existant) ;
  - `countryLabel` et `country` : la catégorie d'origine s'affiche à partir de `channel.group` si présent, sinon de `group_id`. Le constructeur peut ajouter `group` à la ligne renvoyée par `get_versions` (jointure sur `groups.name`).
- Produces :
  - `orderVersions(versions: Channel[], info: Map<number, VersionInfo>): { main: Channel[]; others: Channel[] }`. Ordre de `main` : d'abord les versions `has_preferred`, puis `VF`, `VOSTFR` et `MULTI-ST`, puis `VO EN`. Toutes les autres étiquettes (et `?`) vont dans `others`. Dans chaque groupe, on trie par hauteur connue décroissante, avec `uhd` compté comme 2160, puis par nom.
  - `qualityLabel(c: Channel, info?: VersionInfo): string | null` : `2160p` si la hauteur est ≥ 2000 ou si `uhd` est vrai, `1080p` si la hauteur est ≥ 1000, `720p` si elle est ≥ 700, `SD` si une hauteur est connue, sinon `null`.
  - `techLabel(info?: VersionInfo): string | null` : codec (`HEVC`, `H.264`…) suivi de l'audio (`stéréo` pour 2 canaux, `5.1` pour 6, sinon `N canaux`), par exemple `"HEVC · 5.1"`.
  - `useVersionInfo(channels: Channel[]): Map<number, VersionInfo>` : une `useQuery` par version (clé `["version-info", id]`, `staleTime: Infinity`, `retry: false`). La file est limitée à 4 requêtes simultanées par un sémaphore de module, et seules les versions passées sont chargées.
  - `<VersionPicker open card filters onClose />` : un `Dialog` shadcn qui contient :
    - l'affiche à gauche (`channelImages(card)`) ;
    - le titre (`card.title`) et la méta (`année · genre · ★ note · N versions`, dès que le premier `VersionInfo` est arrivé) ;
    - les lignes de `main`, puis un bouton « + N autres versions » qui déplie `others`.
    
    Chaque ligne affiche :
    - l'étiquette de langue (`?` affiché « Langue inconnue ») ;
    - la qualité (un squelette gris tant que l'info charge et que le nom ne donne rien) ;
    - le libellé technique ;
    - la catégorie d'origine.
    
    La ligne est entourée de `ChannelActionMenu`. Un clic appelle `activate(version)` et ferme la fenêtre. Rien n'est présélectionné ou focalisé d'office, à part ce que fait le `Dialog` pour l'accessibilité ; la première ligne peut prendre le focus clavier, mais sans style « sélectionné ».

- [ ] **Step 1 : écrire les tests qui échouent.**
  - **`version-order.test.ts`** :
    - `"preferred first, then VF/VOSTFR/MULTI-ST, then VO EN, others folded"` : les étiquettes `[ES, VO EN, VF, MULTI-ST(has_preferred), VOSTFR, ?]` donnent `main = [MULTI-ST, VF, VOSTFR, VO EN]` (dans cet ordre, à hauteur égale VF passe avant VOSTFR) et `others = [ES, ?]` ;
    - `"higher quality first within a bucket"` : deux VF de hauteurs 720 et 1080 donnent la 1080 en premier ; une VF avec `uhd` passe avant une VF de hauteur 1080 ;
    - `qualityLabel` et `techLabel`, avec les valeurs ci-dessus.
  - **`VersionPicker.test.tsx`** (`invoke` mocké) :
    - `"lists versions without preselection"` : `get_versions` renvoie 3 versions. Les 3 lignes s'affichent et aucune n'a `aria-selected="true"` ni `aria-current`.
    - `"loads technical info progressively and survives failures"` : `get_version_info` répond `{height: 1080, video_codec: "hevc", audio_channels: 6}` pour la version 1, rejette pour la 2, et renvoie `{}` pour la 3. La ligne 1 affiche « 1080p » et « HEVC · 5.1 ». Les lignes 2 et 3 n'ont plus de squelette une fois les promesses réglées, et `reportError` n'est pas appelé.
    - `"limits concurrent info requests to 4"` : avec 10 versions et des promesses `get_version_info` jamais résolues, `get_version_info` a été appelé au plus 4 fois.
    - `"folds other languages"` : `ES` n'est pas visible avant le clic sur « + 1 autres versions », puis il l'est.
    - `"activates a movie version and closes"` : un clic sur une ligne de film appelle `play_channel` (via `usePlay`) avec cette version, et `onClose` est appelé.
    - `"opens a series version"` : un clic sur une ligne de série appelle `get_episodes` puis navigue vers `/browse/series/{source_id}/{url}`.
    - `"hiding a version updates the list"` : le menu de la ligne, puis « Masquer » (action existante), fait que la ligne disparaît après le refetch de `get_versions`.
  - **`BrowsePage.test.tsx`** :
    - `"opens the picker for a grouped card"` : `search` renvoie une série avec `versions: 3` et `tmdb: 97546`. Le clic ouvre la fenêtre et appelle `get_versions` avec `tmdb: 97546` et les filtres de la page ; `get_episodes` n'est pas appelé.
    - `"hide all versions removes the card"` : le menu de la carte, puis « Masquer toutes les versions », appelle `get_versions` puis `hide_channels` avec les 3 ids. Le refetch de `search` ne renvoie plus la carte, qui disparaît.

- [ ] **Step 2 : vérifier l'échec.** `pnpm vitest run src/features/versions src/features/browse` doit échouer.

- [ ] **Step 3 : implémenter les fichiers ci-dessus.**
  - Les étiquettes reprennent les couleurs de la maquette :
    - VF : bleu `#1d4ed8` ;
    - VOSTFR et VOST… : violet `#7c3aed` ;
    - MULTI-ST : vert `#0f766e` ;
    - autres : gris `#3f3f46`.
  - Après un masquage, on invalide `["search"]` et la requête `get_versions` de la fenêtre.

- [ ] **Step 4 : vérifier le succès.** `pnpm vitest run`, `pnpm exec tsc -b` et `pnpm build` doivent passer.

- [ ] **Step 5 : commit.** `git commit -m "feat(versions): version picker"`

---

### Task 8 : Vérification sur les vraies données et documentation

**Files:**
- Modify : `src-tauri/src/versions.rs` (test `#[ignore]`) et `HANDOFF.md`.

- [ ] **Step 1 : ajouter un test réel ignoré**, `real_lists_labels`. Il lit `/tmp/otv-recon/series_list.json` et `/tmp/otv-recon/vod_list.json` (chemins donnés par `OTV_SERIES` et `OTV_VOD`), mais pas la base de l'utilisateur. Il calcule pour chaque entrée `lang_label(name, None)`, ainsi que `clean_title` et `is_uhd`, puis affiche :
  - la répartition des étiquettes ;
  - le pourcentage de `?` ;
  - 20 exemples de `clean_title` pour des noms qui partagent le `tmdb` 97546 et 438631.
  
  Pour ce test, les catégories manquent dans les listes. Le préfixe de nom suffit pour la tendance.

- [ ] **Step 2 : lancer le test.** `OTV_SERIES=/tmp/otv-recon/series_list.json OTV_VOD=/tmp/otv-recon/vod_list.json cargo test --lib real_lists_labels -- --ignored --nocapture`. Résultat attendu : tous les « Ted Lasso » donnent `clean_title` « Ted Lasso » ou « Ted Lasso (2020) ». Noter dans le rapport le pourcentage de `?` et les 5 marqueurs non reconnus les plus fréquents.

- [ ] **Step 3 : mettre à jour `HANDOFF.md`.** Ajouter une section « Regroupement des versions » qui couvre :
  - les colonnes `tmdb`, `title`, `lang` et `uhd` ;
  - le mode `group_versions` ;
  - les commandes ;
  - le réglage `preferredVersion` ;
  - l'activation, qui n'a lieu qu'après le rafraîchissement d'une source Xtream.

- [ ] **Step 4 : vérification complète.** `cargo test --lib` et, dans `web/`, `pnpm vitest run`, `pnpm exec tsc -b` et `pnpm build` doivent tous passer.

- [ ] **Step 5 : commit.** `git commit -m "docs: version grouping handoff and real-data check"`
