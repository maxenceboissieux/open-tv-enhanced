# Logos propres des chaînes live + correctifs résiduels — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** reconnaître le nom de chaque chaîne live dans la base publique iptv-org pour afficher un logo propre à la place du logo déformé du fournisseur. Le plan corrige aussi les 3 problèmes restants de la refonte React.

**Architecture :**
- Un module Rust pur, `logos.rs`, nettoie les noms et construit un index iptv-org (noms normalisés vers URL de logo).
- Un module `logo_catalog.rs` télécharge et met en cache les deux JSON d'iptv-org (7 jours, attente bornée à 30 s).
- Une colonne `channels.logo` reçoit le logo trouvé :
  - à l'import M3U et Xtream ;
  - lors d'une passe de rattrapage au démarrage, sur les lignes `logo IS NULL`.
- Le front affiche `logo` puis `image` puis le placeholder.

**Tech Stack :** Rust (rusqlite, reqwest via `utils::http_client_builder`, serde_json, `strsim` 0.11, déjà présent en dépendance transitive : le déclarer explicitement dans `Cargo.toml`), React/TS dans `web/` (Vitest).

**Specs :**
- `docs/superpowers/specs/2026-11-02-channel-logos-design.md` (logos) ;
- `docs/superpowers/specs/2026-11-02-react-frontend-redesign-design.md` (correctifs résiduels, anti-objectifs §4).

## Global Constraints

- Branche : `feat/react-redesign`, la même que la refonte.
- **Nouvelle migration** ajoutée en fin de `apply_migrations` (`src-tauri/src/sql.rs`). Ne jamais modifier une migration existante.
- Sources iptv-org :
  - `https://iptv-org.github.io/api/channels.json` ;
  - `https://iptv-org.github.io/api/logos.json`.
- Cache : `ProjectDirs::from("dev", "fredol", "open-tv").cache_dir()/iptv-org/`. Durée de validité : **7 jours**. Attente du téléchargement bornée à **30 s**. Un cache périmé est utilisé si le téléchargement échoue.
- Pays prioritaires : `FR, BE, CH, LU, MC, CA`. Classement des correspondances :
  1. exacte et pays prioritaire ;
  2. exacte, autre pays ;
  3. approximative et pays prioritaire ;
  4. approximative, autre pays.
  
  À rang égal : chaîne non fermée (`closed` nul), puis meilleure similarité.
- Logo retenu pour une chaîne iptv-org : `in_use == true`, `feed == null`, format PNG ou SVG, puis la plus grande surface (`width*height`).
- Un nom nettoyé de moins de 2 caractères ne déclenche **jamais** de correspondance.
- Valeur en base :
  - `channels.logo` NULL = jamais examinée ;
  - `''` = examinée, sans correspondance ;
  - une URL = logo trouvé.
- Seules les chaînes live (`media_type = 0`) sont concernées.
- Aucun test ne touche le réseau ni la base de l'utilisateur (le pool `sql::get_conn` pointe sur la vraie base). Les fonctions testées prennent leurs dépendances en paramètre : `&Connection` en mémoire, chemins de cache dans un `tempdir`, `now` injecté.
- Événement Tauri émis à la fin de la passe de rattrapage : `"logos_updated"`.
- Commandes : `cd src-tauri && cargo test`, `cargo build`, `pnpm --dir web test --run`, `pnpm --dir web build`.

## Review Focus

1. **Noms réels du fournisseur avec exposants Unicode et préfixes** (`VIP: CANAL+ FOOT ᴿᴬᵂ`, `CANAL+ ᴴᴰ`, `LIGUE1+ ᴮᴱ 2 ᴿᴬᵂ`). Le nettoyage doit les réduire au nom de chaîne, sans en faire une chaîne vide. Tests : tâche 1.
2. **Import hors ligne.** Pas de cache et réseau coupé : l'import réussit en moins de 30 s de plus, sans logos, et la passe de rattrapage complète plus tard. Test : tâche 2 (téléchargement injecté qui échoue → `None`, l'appelant continue).
3. **Grande source.** La reconnaissance de 50 000 noms reste rapide : index par nom exact (HashMap), approximatif limité aux candidats partageant un token. Test : tâche 1 (10 000 noms en moins de 2 s, en mode test).
4. **Logo propre mort.** Une URL iptv-org en 404 retombe sur le logo du fournisseur, puis sur le placeholder. Test : tâche 5.
5. **Démarrage en échec.** `get_settings` ou `get_sources` rejette : un écran d'erreur avec « Réessayer » s'affiche au lieu d'un splash infini. Test : tâche 6.

---

### Task 1 : Module `logos.rs` — nettoyage et index iptv-org (Rust pur)

**Files :**
- Create : `src-tauri/src/logos.rs`
- Modify : `src-tauri/src/lib.rs` (ajouter `pub mod logos;`), `src-tauri/Cargo.toml` (`strsim = "0.11"`)

**Interfaces :**
- Produces :
  - `pub fn normalize_name(raw: &str) -> String`
  - `#[derive(Deserialize)] pub struct IptvChannel { id: String, name: String, #[serde(default)] alt_names: Vec<String>, country: Option<String>, closed: Option<String> }`
  - `#[derive(Deserialize)] pub struct IptvLogo { channel: String, feed: Option<String>, #[serde(default)] in_use: bool, width: Option<f64>, height: Option<f64>, format: Option<String>, url: String }`
  - `pub struct LogoIndex` avec :
    - `pub fn build(channels: Vec<IptvChannel>, logos: Vec<IptvLogo>) -> LogoIndex`
    - `pub fn find(&self, provider_name: &str) -> Option<String>` (URL du logo)
- Règles de `normalize_name` :
  - minuscules, accents retirés ;
  - préfixe `xxx:` ou `xxx |` en tête (2 à 6 caractères alphanumériques ou `/`, par exemple `vip:`, `fr:`, `24/7:`) retiré, ainsi que `|fr|` et `[fr]` ;
  - exposants et petites capitales Unicode retirés (blocs U+1D00–U+1DBF, U+2070–U+209F, U+02B0–U+02FF) ;
  - jetons de qualité retirés : `hd fhd uhd sd 4k 8k hevc h265 h264 raw vip backup multi 50fps 60fps` ;
  - `+` remplacé par ` plus ` ;
  - toute ponctuation remplacée par un espace, espaces fusionnés, résultat trimé.
- `find` :
  - pas de correspondance si `normalize_name` donne moins de 2 caractères ;
  - correspondance exacte : HashMap des noms et alt_names normalisés ;
  - approximative : seulement les candidats partageant au moins un token de 2 caractères ou plus (index inversé par token), score `strsim::jaro_winkler` au moins égal à **0.88** ;
  - classement selon les Global Constraints.

- [ ] **Step 1 : Écrire les tests** dans `#[cfg(test)] mod tests` de `logos.rs`, avec une mini-fixture construite en code :
  - `CanalPlusFoot.fr` « Canal+ Foot » (FR, avec logo) ;
  - `CanalPlus.fr` « Canal+ » ;
  - `RMCSport1.fr` « RMC Sport 1 » ;
  - `TF1.fr` ;
  - `SportTV.pt` « Sport TV » ;
  - `Sport.de` « Sport » (DE) ;
  - `Sport.fr` « Sport » (FR) ;
  - `TF1Old.fr` « TF1 » avec `closed: Some("2020-01-01")` ;
  - pour `CanalPlus.fr`, deux logos dont un avec `feed: Some(..)`.

  Assertions :
  - `normalize_name("VIP: CANAL+ FOOT ᴿᴬᵂ") == "canal plus foot"` ;
  - `normalize_name("FR: RMC SPORT 1 HEVC") == "rmc sport 1"` ;
  - `normalize_name("CANAL+ ᴴᴰ") == "canal plus"` ;
  - `normalize_name("|FR| TF1 FHD") == "tf1"` ;
  - `normalize_name("ᴿᴬᵂ") == ""` ;
  - `find("VIP: CANAL+ FOOT ᴿᴬᵂ")` renvoie l'URL de CanalPlusFoot.fr ;
  - `find("VIP: RMC SPORT 1 ᴴᴰ")` renvoie RMCSport1.fr ;
  - `find("CANAL+ ᴴᴰ")` renvoie le logo **sans feed** de CanalPlus.fr ;
  - `find("SPORT")` renvoie Sport.fr (pays prioritaire avant DE) ;
  - `find("TF1 HD")` renvoie TF1.fr (non fermée avant fermée) ;
  - `find("24/7: TED LASSO") == None` ;
  - `find("X") == None` ;
  - `find("RMC SPORTS 1")` (approximatif) renvoie RMCSport1.fr ;
  - perf : construire un index de 5 000 chaînes synthétiques, puis appeler `find` sur 10 000 noms en moins de 2 s.
- [ ] **Step 2 : `cd src-tauri && cargo test logos` ; attendu : FAIL** (module absent).
- [ ] **Step 3 : Implémenter `logos.rs`.**
- [ ] **Step 4 : `cargo test logos` ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(logos): iptv-org name normalization and logo index`

---

### Task 2 : Cache du catalogue iptv-org (`logo_catalog.rs`)

**Files :**
- Create : `src-tauri/src/logo_catalog.rs`
- Modify : `src-tauri/src/lib.rs` (`pub mod logo_catalog;`)

**Interfaces :**
- Consumes : `logos::{IptvChannel, IptvLogo, LogoIndex}`, `utils::http_client_builder()`.
- Produces :
  - `pub fn cache_dir() -> Result<PathBuf>` (`…/cache/iptv-org`, créé si absent)
  - `pub fn is_fresh(fetched_at: i64, now: i64) -> bool` : vrai si `now - fetched_at < 7*86400`
  - `pub fn load_cached(dir: &Path) -> Option<(LogoIndex, i64 /*fetched_at*/)>` : lit `channels.json`, `logos.json` et `meta.json` (`{"fetched_at": <epoch s>}`)
  - `pub async fn fetch_into(dir: &Path) -> Result<()>` : télécharge les deux URL, écrit dans des fichiers temporaires puis les renomme (écriture atomique), et écrit `meta.json`
  - `pub async fn get_index_with(dir: &Path, now: i64, fetch: impl Future<Output = Result<()>>) -> Option<LogoIndex>`. Logique :
    1. cache frais : il est renvoyé ;
    2. sinon `tokio::time::timeout(30 s, fetch)` ; en cas de succès, le cache relu est renvoyé ;
    3. en cas d'échec ou de dépassement, le cache périmé est renvoyé s'il existe, sinon `None`. L'erreur est journalisée via `log::log`.
  - `pub async fn get_index() -> Option<LogoIndex>`, qui appelle `get_index_with(cache_dir, now, fetch_into(cache_dir))`.
  - Un `static` (`tokio::sync::OnceCell` ou `Mutex<Option<Arc<LogoIndex>>>`) garde l'index en mémoire pour la session, afin de ne pas reparser les 14 Mo à chaque import. Il est rechargé si le cache sur disque est plus récent.

- [ ] **Step 1 : Tests** (`tempfile`, ajouté en `[dev-dependencies]` si absent) :
  - `is_fresh(now - 6*86400, now)` vrai, `is_fresh(now - 8*86400, now)` faux ;
  - `get_index_with` :
    - cache frais présent : le futur `fetch` n'est jamais interrogé (renvoyer un futur qui panique s'il est poll) ;
    - cache périmé et `fetch` en erreur : renvoie `Some` (le cache périmé) ;
    - pas de cache et `fetch` en erreur : `None` ;
    - pas de cache et `fetch` qui écrit des fixtures dans `dir` : `Some`, et `find` fonctionne ;
    - `fetch` qui dure plus que le délai : `None`, avec un délai réduit via un paramètre de test (`get_index_with_timeout(.., Duration::from_millis(50))` réutilisé par `get_index_with`).
- [ ] **Step 2 : `cargo test logo_catalog` ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : `cargo test` ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(logos): cached iptv-org catalogue with bounded fetch`

---

### Task 3 : Colonne `channels.logo`, type `Channel` et attribution à l'import

**Files :**
- Modify :
  - `src-tauri/src/sql.rs` : nouvelle migration `ALTER TABLE channels ADD COLUMN logo varchar(500);` ;
  - `insert_channel` écrit `logo` (et le met à jour dans `ON CONFLICT DO UPDATE`) ;
  - `row_to_channel` lit `logo` ;
  - `search_hidden` : ajouter `logo` au premier SELECT et `NULL as logo` au second ;
  - `season_row_to_channel`, `row_to_group` et le constructeur de `get_custom_channels` : `logo: None`.
- Modify : `src-tauri/src/types.rs` (`Channel` : `#[serde(default)] pub logo: Option<String>`).
- Modify (constructeurs de `Channel`, champ `logo: None`) : `m3u.rs:298`, `restream.rs:184,207`, `xtream.rs:269,498`.
- Modify : `src-tauri/src/m3u.rs` (`read_m3u8_from_path`) et `src-tauri/src/xtream.rs` (`get_xtream`/`process_xtream`) : obtenir `logo_catalog::get_index().await` **une fois** avant la transaction, puis pour chaque chaîne live poser `channel.logo = Some(index.find(&channel.name).unwrap_or_default())`. Sans index, `logo` reste `None`.
  - `read_m3u8` est synchrone : l'appelant asynchrone (`get_m3u8_from_link`, `refresh_source`, la commande `get_m3u8`) obtient l'index et le passe en paramètre `Option<&LogoIndex>`.
  - La commande `get_m3u8` passe de `#[tauri::command(async)] fn` à `async fn`.
- Create : `pub fn assign_logo(channel: &mut Channel, index: Option<&LogoIndex>)` dans `logos.rs`. Elle ne touche que `media_type == 0`.

**Interfaces :**
- Produces : `Channel.logo: Option<String>`, sérialisé vers le front (`null`, `""` ou une URL).

- [ ] **Step 1 : Tests.**
  - `logos.rs` :
    - `assign_logo` sur une chaîne live avec index, nom reconnu : URL ;
    - live, nom non reconnu : `Some("")` ;
    - film : `None` inchangé ;
    - sans index : `None`.
  - `sql.rs`, test de migration sur une `Connection::open_in_memory()`. Extraire la construction de `Migrations` dans une fonction `fn migrations() -> Migrations<'static>` réutilisée par `apply_migrations`. Le test exécute `create_structure` sur la connexion de test (rendre `create_structure_on(&Connection)`), applique `to_latest`, insère une chaîne avec `logo`, et vérifie que `SELECT logo` la relit.
- [ ] **Step 2 : `cargo test` ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.** Le refactor minimal de `create_structure`/`apply_migrations` doit garder le comportement actuel identique.
- [ ] **Step 4 : `cargo test` puis `cargo build` ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(logos): store matched logo per live channel on import`

---

### Task 4 : Passe de rattrapage `backfill_logos` et événement

**Files :**
- Modify : `src-tauri/src/sql.rs` :
  - `pub fn live_channels_without_logo(conn: &Connection) -> Result<Vec<(i64, String)>>` (`media_type = 0 AND logo IS NULL`) ;
  - `pub fn set_logos(tx: &Transaction, rows: &[(i64, String)]) -> Result<()>`.
- Modify : `src-tauri/src/logos.rs` : `pub fn backfill_on(conn: &mut Connection, index: &LogoIndex) -> Result<usize>`. Il lit, calcule, écrit en une transaction (par lots de 1 000 au maximum) et renvoie le nombre de lignes traitées.
- Modify : `src-tauri/src/lib.rs` : commande `#[tauri::command] async fn backfill_logos(app: AppHandle) -> Result<usize, String>`. Elle obtient l'index (sinon renvoie `0`), appelle `backfill_on` via `tokio::task::spawn_blocking` sur une connexion du pool, émet `app.emit("logos_updated", n)` si `n > 0`, et est enregistrée dans `generate_handler!`.

- [ ] **Step 1 : Test** de `backfill_on` sur une base en mémoire migrée (via les helpers de la tâche 3) :
  - 3 chaînes live avec `logo` NULL (une reconnue, une non reconnue) ;
  - 1 film avec `logo` NULL ;
  - 1 chaîne live avec `logo = 'x'`.
  
  Attendus : renvoie 2 ; la chaîne reconnue reçoit l'URL ; la non reconnue reçoit `''` ; le film et la ligne `'x'` sont inchangés ; un second appel renvoie 0.
- [ ] **Step 2 : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : `cargo test` + `cargo build` ; PASS.**
- [ ] **Step 5 : Commit** — `feat(logos): startup backfill command`

---

### Task 5 : Front — affichage du logo propre et rattrapage au démarrage

**Files :**
- Modify : `web/src/api/types.ts` (`Channel.logo?: string | null`), `web/src/api/commands.ts` (`backfillLogos(): Promise<number>` → `invoke("backfill_logos")`), `web/src/api/events.ts` (`onLogosUpdated(cb: () => void): Promise<UnlistenFn>`).
- Create : `web/src/lib/channel-image.ts` : `channelImages(channel: Channel): string[]`.
  - Live : `[logo, image]`, sans les valeurs vides ou dupliquées.
  - Autres types : `[image]`.
- Modify : `web/src/components/media/MediaImage.tsx` : nouvelle prop `sources?: string[]`, en plus de `src`. Sur `onError`, l'image passe à la source suivante, puis au placeholder. La réinitialisation se fait quand la liste change.
- Modify : `LiveTile.tsx`, `Hero.tsx`, ainsi que `PosterCard.tsx`/`LandscapeCard.tsx` s'ils peuvent rendre une chaîne live : utiliser `sources={channelImages(channel)}`. Dans `Hero.tsx`, passer aussi `cleanDisplayName(channel.name, channel.media_type === MediaType.Livestream)` (minor reporté).
- Modify : `web/src/features/startup/use-startup.ts` : après le chargement des sources, appeler `api.backfillLogos()` sans l'attendre (`catch` → `console.warn`, pas de toast). Écouter `onLogosUpdated` dans `AppShell` (abonnement nettoyé), qui invalide `["home"]` et `["search"]`.

- [ ] **Step 1 : Tests.**
  - `channel-image.test.ts` :
    - live `{logo: "a", image: "b"}` → `["a","b"]` ;
    - live `{logo: "", image: "b"}` → `["b"]` ;
    - live `{logo: "b", image: "b"}` → `["b"]` ;
    - film `{logo: "a", image: "b"}` → `["b"]`.
  - `MediaImage.test.tsx` : `sources=["a","b"]` ; l'erreur sur `a` affiche `b` ; l'erreur sur `b` affiche les initiales.
  - `use-startup.test.tsx` : `backfill_logos` invoqué une fois après le chargement des sources ; un rejet ne produit aucun `reportError`.
  - AppShell : l'événement `logos_updated` invalide les requêtes (espionner `invalidateQueries`).
- [ ] **Step 2 : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : `pnpm --dir web test --run` + `pnpm --dir web build` ; PASS.**
- [ ] **Step 5 : Commit** — `feat(web): show clean channel logos with fallback chain`

---

### Task 6 : Correctif R16 — démarrage en échec (pas de splash infini)

**Files :**
- Modify : `web/src/features/startup/use-startup.ts`, `web/src/components/layout/AppShell.tsx`

**Interfaces :**
- Produces : `useStartup()` expose aussi `error: unknown | null` et `retry(): void`. `AppShell` affiche un écran plein, sur fond sombre, avec le logo, le message « Impossible de charger l'application » et un bouton « Réessayer » quand `error` est défini. Le splash ne reste affiché qu'en chargement.

- [ ] **Step 1 : Tests** (`use-startup.test.tsx`) :
  - `get_settings` rejette → l'écran d'erreur s'affiche, sans splash ;
  - un clic sur « Réessayer » avec `get_settings` qui réussit → le shell s'affiche ;
  - même chose quand `get_sources` rejette.
- [ ] **Step 2 : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : PASS** (suite et build).
- [ ] **Step 5 : Commit** — `fix(web): startup error screen with retry`

---

### Task 7 : Correctif R17 — retirer une carte ne casse plus le défilement infini

**Files :**
- Modify : `web/src/features/actions/cache-patch.ts`, `web/src/features/browse/MediaGrid.tsx` (ou `BrowsePage.tsx`), le rendu des rangées de `HomePage.tsx`

**Interfaces :**
- Changement de stratégie : `patchList` ne **retire plus** d'éléments des pages en cache. Il **met à jour** les champs de la carte (`favorite`, `hidden`), avec un nouveau champ client facultatif `_removedFromHistory?: true` pour l'historique.
- Create : `belongsToView(channel: Channel, view: ViewType | undefined): boolean` dans `cache-patch.ts`. Il renvoie faux si :
  - la vue est Favoris et `!favorite` ;
  - la vue est Masqués et `!hidden` ;
  - la vue n'est pas Masqués et `hidden` ;
  - la vue est Historique et `_removedFromHistory`.
- Le rendu filtre avec `belongsToView` sur la vue de la requête. Les longueurs de pages restent intactes, donc `getNextPageParam` et l'offset serveur ne changent pas.

- [ ] **Step 1 : Tests** (`cache-patch.test.ts`, `BrowsePage.test.tsx`) :
  - masquer une carte d'une dernière page pleine de 36 éléments : la page en cache garde 36 éléments, `hasNextPage` reste vrai et la carte n'est plus rendue ;
  - retirer des favoris dans la vue Favoris : la carte disparaît du rendu, la page en cache est intacte ;
  - les tests existants de `cache-patch` sont adaptés à la nouvelle stratégie.
- [ ] **Step 2 : FAIL.**
- [ ] **Step 3 : Implémenter.** Le filtrage se fait aussi dans les rangées de l'accueil.
- [ ] **Step 4 : PASS.**
- [ ] **Step 5 : Commit** — `fix(web): keep cached pages intact when a card leaves a view`

---

### Task 8 : Correctif R18 et mineurs reportés de navigation

**Files :**
- Modify : `web/src/hooks/use-back-key.ts`, `web/src/hooks/use-section-navigation.ts`, `web/src/features/actions/cache-patch.ts`

**Interfaces / changements :**
- R18 : après `navigate(-1)`, `focusFirst` ne doit pas faire défiler la page. Il utilise `focus({ preventScroll: true })` et cible le premier `[data-nav-item]` **visible dans la fenêtre** (via `getBoundingClientRect`, avec repli sur le premier tout court), pour respecter la position restaurée par `ScrollRestoration`.
- Mineur reporté : ArrowUp vers une `tablist` (Ma liste) focalise `[role=tab][data-state=active]`, pas le premier onglet, ce qui évite l'activation automatique de Favoris.
- Mineur reporté : mettre une carte en favori depuis l'accueil rafraîchit activement `["home", "favorites…"]` (`refetchType: "active"`) au lieu de seulement la marquer périmée.

- [ ] **Step 1 : Tests.**
  - `use-back-key.test.tsx` : après le retour, `focus` est appelé avec `{preventScroll: true}` sur un élément visible (mocker `getBoundingClientRect`).
  - `use-section-navigation` : depuis la barre d'outils de Ma liste en vue Historique, ArrowUp focalise l'onglet actif « Historique ».
  - `cache-patch.test.ts` : un favori depuis une rangée de l'accueil appelle `invalidateQueries` pour les clés `home` favoris avec `refetchType: "active"`.
- [ ] **Step 2 : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : PASS** (suite complète, build, `cargo test`).
- [ ] **Step 5 : Commit** — `fix(web): keep scroll position on back, active tab focus, home favorites refresh`
