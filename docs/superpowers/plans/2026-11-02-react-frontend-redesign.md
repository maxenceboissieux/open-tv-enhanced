# Refonte du front en React — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** remplacer le front Angular par un front React + TypeScript au design « streaming » (style Movy), avec une parité fonctionnelle complète, sans toucher au backend Rust.

**Architecture :**
- Le nouveau front est un package autonome dans `web/` (Vite + React + TS). Il ne communique avec Tauri que via une couche API typée (`web/src/api/`).
- Pendant la migration, l'app Angular reste celle lancée par défaut. Le front React se lance avec un fichier de configuration Tauri de surcharge.
- La dernière tâche bascule la configuration par défaut et supprime Angular.
- La navigation (catégorie, série, saison) est portée par l'URL. Les listes passent par TanStack Query (pagination infinie sur la commande `search`). L'état transverse (sources, réglages, lectures en cours, téléchargements) est dans Zustand.

**Tech Stack :** React 19, TypeScript, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), shadcn/ui, Embla Carousel, Framer Motion (`motion`), React Router 7, TanStack Query 5, Zustand 5, react-hotkeys-hook, `@fontsource-variable/inter`. Tests : Vitest, @testing-library/react, @testing-library/user-event, jsdom. Paquets : pnpm.

**Spec :** `docs/superpowers/specs/2026-11-02-react-frontend-redesign-design.md`. La maquette validée est `docs/superpowers/specs/assets/2026-11-02-home-mockup.html`. Le code Angular de `src/app/` fait foi pour tout comportement de parité.

## Global Constraints

- Branche de travail : `feat/react-redesign`. Un commit par tâche au minimum.
- **Aucune modification Rust** dans ce plan (`src-tauri/src/**` intouché).
- Identifiant d'app inchangé : `dev.fredol.open-tv`. Même base SQLite et mêmes réglages.
- Les clés navigateur sont réutilisées telles quelles :
  - `localStorage["lastSeenVersion"]` ;
  - `sessionStorage["refreshedOnStart"]`.
- La lecture reste dans mpv. Aucun lecteur vidéo intégré.
- Thème sombre :
  - fond `#0b0b0f` ;
  - accent en dégradé `#e50914` → `#ff6a3d` ;
  - police Inter (`@fontsource-variable/inter`, embarquée, pas de CDN).
- Les éléments sans données (note, durée, synopsis, progression) **ne s'affichent pas**. Aucune valeur inventée.
- Toute image a un repli : initiales + dégradé déterministe (`placeholderFor`, tâche 3).
- Pagination serveur : `PAGE_SIZE = 36`, `filters.page` commence à `1`.
- EPG des tuiles : **uniquement** la rangée « En direct maintenant » de l'accueil. Au plus **12** chaînes, sources Xtream (`source_type === 2`) uniquement, cache **5 minutes**.
- Mapping du réglage `default_view` (valeurs `u8` inchangées en base) :

  | Valeur | Ancienne vue | Nouvelle route |
  |---|---|---|
  | 0 | Tout | `/` |
  | 1 | Favoris | `/my-list?tab=favorites` |
  | 2 | Catégories | `/live?view=categories` |
  | 3 | Historique | `/` |
  | 4 | Masqués | `/` |

- Langue de l'interface : français.
- Le texte de `WhatsNewDialog` est le changelog du fork. Aucun appel aux dons de l'upstream.
- Animations sobres pour WebKitGTK : `backdrop-filter` seulement sur la barre de navigation et les boutons de la bannière. Pas d'animation de layout sur les grilles de plus de 36 éléments.

## Review Focus

1. **Vraies données IPTV.**
   - Noms préfixés ou à rallonge (`|FR| TF1 HD ᴿᴬᵂ`, `FR: BFM TV`) : nom affiché nettoyé et tronqué proprement.
   - Logo absent ou URL morte : placeholder.
   - Tests : tâche 3 (`cleanDisplayName`, `placeholderFor`) et tâche 5 (`MediaImage` bascule sur le placeholder à l'événement `error`).
2. **Listes énormes.**
   - Le défilement charge la page suivante une seule fois à la fois.
   - Il s'arrête quand une page renvoie moins de 36 éléments.
   - Test : tâche 7 (`getNextPageParam`).
3. **Double clic sur Lecture.**
   - Le second clic annule la lecture en cours (`cancel_play`).
   - Une erreur mpv (mpv absent, flux mort) affiche une erreur et remet la tuile dans l'état « non lancé ».
   - Test : tâche 6.
4. **Premier lancement et états vides.**
   - Sans source : redirection vers `/setup`.
   - Sans favoris ni historique : les rangées correspondantes de l'accueil sont **masquées**, pas affichées vides.
   - Tests : tâches 4 et 9.
5. **Raccourcis clavier pendant la saisie.**
   - Les flèches et les raccourcis à une touche ne détournent pas la frappe dans un champ texte.
   - `Ctrl/Cmd+F` fonctionne partout.
   - Test : tâche 8.

---

## Structure des fichiers

```
package.json                      # racine : @tauri-apps/cli + scripts délégués (Angular retiré en tâche 16)
src-tauri/tauri.react.conf.json   # surcharge dev/build vers web/ (supprimée en tâche 16)
web/
  package.json, vite.config.ts, tsconfig.json, components.json, index.html
  src/
    main.tsx, App.tsx, routes.tsx, index.css
    test/setup.ts                 # mocks @tauri-apps/* pour Vitest
    api/
      types.ts                    # miroirs de src-tauri/src/types.rs + enums u8
      commands.ts                 # un wrapper typé par commande invoke
      events.ts                   # listen() typés : progress-{id}, restream_started
    lib/
      utils.ts                    # cn() (shadcn)
      display.ts                  # cleanDisplayName, placeholderFor
      time.ts                     # timeAgo, timeUntil, formatClock
      epg.ts                      # currentProgramme
      featured.ts                 # pickFeatured
      default-view.ts             # routeForDefaultView, DEFAULT_VIEW_OPTIONS
      grid-nav.ts                 # nextFocusIndex
    store/
      app-store.ts                # sources, settings, isContainer, appVersion
      playback-store.ts           # lectures en cours
      downloads-store.ts          # téléchargements
    hooks/
      use-search.ts               # useInfiniteQuery autour de search
      use-now-playing.ts          # EPG de la rangée live
      use-grid-navigation.ts      # navigation flèches
      use-shortcuts.ts            # raccourcis globaux
    components/
      ui/                         # générés par shadcn (ne pas éditer à la main sauf thème)
      layout/                     # AppShell, TopNav, ErrorDialog
      media/                      # MediaImage, PosterCard, LandscapeCard, LiveTile, MediaRow, Hero, MediaCard
    features/
      startup/                    # useStartup, WhatsNewDialog
      actions/                    # channel-actions.ts, ChannelActionMenu.tsx, use-play.ts
      browse/                     # filters.ts, BrowsePage, BrowseToolbar, MediaGrid, BulkActions, Breadcrumbs
      home/                       # HomePage
      epg/                        # EpgDialog
      restream/                   # RestreamDialog
      downloads/                  # DownloadManager
      custom/                     # EditChannelDialog, EditGroupDialog, DeleteGroupDialog, ImportDialog
      sources/                    # SetupPage, SourceCard, EditSourceDialog
      settings/                   # SettingsPage
```

Les tests sont colocalisés : `foo.ts` → `foo.test.ts`, `Foo.tsx` → `Foo.test.tsx`.

---

### Task 1 : Socle du projet `web/` et lancement dans Tauri

**Files :**
- Create : `web/package.json`, `web/vite.config.ts`, `web/tsconfig.json`, `web/components.json`, `web/index.html`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/index.css`, `web/src/lib/utils.ts`, `web/src/test/setup.ts`, `web/src/App.test.tsx`, `src-tauri/tauri.react.conf.json`
- Modify : `package.json` (scripts racine), `.gitignore` (`/web/dist`, `/web/node_modules`)

**Interfaces :**
- Produces :
  - alias d'import `@/` → `web/src/` ;
  - `cn(...inputs: ClassValue[]): string` dans `web/src/lib/utils.ts` ;
  - tokens de thème Tailwind dans `index.css` : `--background: #0b0b0f`, `--primary: #e50914`, `--accent: #ff6a3d`, `--card: #16161d`, `--border: #23232c`, `--muted-foreground: #a1a1aa` ;
  - mocks Vitest globaux de `@tauri-apps/api/core` (`invoke: vi.fn()`), `@tauri-apps/api/event` (`listen: vi.fn(async () => () => {})`), `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-clipboard-manager`, `@tauri-apps/api/webview`, `@tauri-apps/api/app`.

- [ ] **Step 1 : Créer le package `web/`.**
  - Vite + React + TS. Dépendances : celles du Tech Stack, plus `@tauri-apps/api@^2.9`, `@tauri-apps/plugin-dialog@^2.4`, `@tauri-apps/plugin-clipboard-manager@^2.3`, `@tauri-apps/plugin-notification@^2.3`, `@tauri-apps/plugin-shell@^2.3`.
  - Vite : `server.port = 1420`, `strictPort: true`, `build.outDir = "dist"`, `test.environment = "jsdom"`, `test.setupFiles = ["src/test/setup.ts"]`.
  - Initialiser shadcn (`pnpm dlx shadcn@latest init`, style « new-york », base « neutral », CSS variables), puis ajouter : `button dialog alert-dialog dropdown-menu context-menu input label switch select tabs tooltip popover command sonner badge progress carousel separator checkbox slider skeleton`.
- [ ] **Step 2 : Écrire le test `web/src/App.test.tsx`.**
  - `it("renders the app shell")` : rendre `<App />` ; `expect(screen.getByText("OPEN TV")).toBeInTheDocument()`.
- [ ] **Step 3 : Lancer `pnpm --dir web test --run` ; attendu : FAIL** (le logo n'existe pas encore).
- [ ] **Step 4 : Implémenter un `App` minimal.**
  - Il affiche le logo texte « OPEN TV » en dégradé d'accent sur fond `--background`.
  - Charger Inter dans `main.tsx` (`import "@fontsource-variable/inter"`).
- [ ] **Step 5 : Lancer `pnpm --dir web test --run` ; attendu : PASS.**
- [ ] **Step 6 : Brancher Tauri.**
  - `src-tauri/tauri.react.conf.json` : `{"build": {"devUrl": "http://localhost:1420", "frontendDist": "../web/dist", "beforeDevCommand": "pnpm --dir web dev", "beforeBuildCommand": "pnpm --dir web build"}}`.
  - Scripts racine : `"dev:react": "tauri dev --config src-tauri/tauri.react.conf.json"`, `"build:web": "pnpm --dir web build"`, `"test:web": "pnpm --dir web test --run"`.
- [ ] **Step 7 : Vérifier.**
  - `pnpm --dir web build` : succès.
  - `pnpm dev:react` : une fenêtre Tauri s'ouvre et affiche « OPEN TV » sur fond sombre. Fermer ensuite.
- [ ] **Step 8 : Commit** — `feat(web): scaffold react frontend package`.

---

### Task 2 : Couche API typée

**Files :**
- Create : `web/src/api/types.ts`, `web/src/api/commands.ts`, `web/src/api/events.ts`, `web/src/api/commands.test.ts`

**Interfaces :**
- Produces, dans `types.ts` :
  - interfaces miroirs **exactes** (noms de champs snake_case identiques) de `src-tauri/src/types.rs` : `Channel`, `Source`, `Settings`, `Filters`, `ChannelHttpHeaders`, `CustomChannel`, `Group`, `IdName`, `CustomChannelExtraData`, `EPG`, `EPGNotify`, `NetworkInfo` (`wan_ip: string | null`) ;
  - enums numériques :
    - `SourceType {M3U=0, M3ULink=1, Xtream=2, Custom=3}` ;
    - `MediaType {Livestream=0, Movie=1, Serie=2, Group=3, Season=4}` ;
    - `ViewType {All=0, Favorites=1, Categories=2, History=3, Hidden=4}` ;
    - `SortType {AlphabeticalAsc=0, AlphabeticalDesc=1, Provider=2}` ;
    - `BulkAction {Hide=0, Unhide=1, Favorite=2, Unfavorite=3}` ;
  - `PAGE_SIZE = 36`.
- Produces, dans `commands.ts` : un objet `api` dont chaque méthode appelle `invoke` avec **ce nom et ces clés exactes** (Tauri convertit les arguments Rust snake_case en camelCase) :

| Méthode | Commande | Arguments `invoke` |
|---|---|---|
| `search(filters)` | `search` | `{filters}` → `Channel[]` |
| `bulkUpdate(filters, action)` | `bulk_update` | `{filters, action}` |
| `getSettings()` / `updateSettings(settings)` | `get_settings` / `update_settings` | `{}` / `{settings}` |
| `getSources()` / `getEnabledSources()` | `get_sources` / `get_enabled_sources` | `{}` |
| `addM3uFile(source)` / `addM3uLink(source)` / `addXtream(source)` | `get_m3u8` / `get_m3u8_from_link` / `get_xtream` | `{source}` |
| `addCustomSource(name)` | `add_custom_source` | `{name}` |
| `refreshSource(source)` / `refreshAll()` | `refresh_source` / `refresh_all` | `{source}` / `{}` |
| `updateSource(source)` / `deleteSource(id)` | `update_source` / `delete_source` | `{source}` / `{id}` |
| `toggleSource(sourceId, value)` | `toggle_source` | `{value, sourceId}` |
| `sourceNameExists(name)` | `source_name_exists` | `{name}` → `boolean` |
| `getAllExpiries()` | `get_all_expiries` | `{}` → `Record<number, number>` |
| `play(channel, record, recordPath?)` | `play` | `{channel, record, recordPath}` |
| `cancelPlay(sourceId, channelId)` | `cancel_play` | `{sourceId, channelId}` |
| `getEpisodes(channel)` | `get_episodes` | `{channel}` |
| `favorite(channelId)` / `unfavorite(channelId)` | `favorite_channel` / `unfavorite_channel` | `{channelId}` |
| `hideChannel(id, hidden)` / `hideGroup(id, hidden)` | `hide_channel` / `hide_group` | `{id, hidden}` |
| `addLastWatched(id)` / `removeFromHistory(id)` / `clearHistory()` | `add_last_watched` / `remove_from_history` / `clear_history` | `{id}` / `{id}` / `{}` |
| `addCustomChannel(channel)` / `editCustomChannel(channel)` | `add_custom_channel` / `edit_custom_channel` | `{channel}` (`CustomChannel`) |
| `deleteCustomChannel(id)` | `delete_custom_channel` | `{id}` |
| `getCustomChannelExtraData(id, groupId)` | `get_custom_channel_extra_data` | `{id, groupId}` |
| `channelExists(name, url, sourceId)` | `channel_exists` | `{name, url, sourceId}` |
| `addCustomGroup(group)` / `editCustomGroup(group)` | `add_custom_group` / `edit_custom_group` | `{group}` |
| `deleteCustomGroup(id, newId, doChannelsUpdate)` | `delete_custom_group` | `{id, newId, doChannelsUpdate}` |
| `groupNotEmpty(id)` / `groupExists(name, sourceId)` | `group_not_empty` / `group_exists` | `{id}` / `{name, sourceId}` |
| `groupAutoComplete(query, sourceId)` | `group_auto_complete` | `{query, sourceId}` → `IdName[]` |
| `shareCustomChannel(channel, path)` / `shareCustomGroup(group, path)` / `shareCustomSource(source, path)` | `share_custom_channel` / `share_custom_group` / `share_custom_source` | `{channel, path}` / `{group, path}` / `{source, path}` |
| `importFile(path, sourceId?, nameOverride?)` | `import` | `{path, sourceId, nameOverride}` |
| `getEpg(channel)` / `getEpgIds()` | `get_epg` / `get_epg_ids` | `{channel}` / `{}` |
| `addEpg(epg)` / `removeEpg(epgId)` / `onStartCheckEpg()` | `add_epg` / `remove_epg` / `on_start_check_epg` | `{epg}` / `{epgId}` / `{}` |
| `download(downloadId, channel, path?)` / `abortDownload(sourceId, downloadId)` | `download` / `abort_download` | `{downloadId, channel, path}` / `{sourceId, downloadId}` |
| `startRestream(channel, port)` / `stopRestream()` / `watchSelf(port)` | `start_restream` / `stop_restream` / `watch_self` | `{channel, port}` / `{}` / `{port}` |
| `getNetworkInfo()` / `shareRestream(address, channel, path)` | `get_network_info` / `share_restream` | `{}` / `{address, channel, path}` |
| `backupFavs(id, path)` / `restoreFavs(id, path)` | `backup_favs` / `restore_favs` | `{id, path}` |
| `deleteDatabase()` / `isContainer()` | `delete_database` / `is_container` | `{}` |

- Produces, dans `events.ts` :
  - `onDownloadProgress(downloadId: string, cb: (percent: number) => void): Promise<UnlistenFn>` (événement `progress-${downloadId}`) ;
  - `onRestreamStarted(cb: () => void): Promise<UnlistenFn>` (événement `restream_started`).

- [ ] **Step 1 : Écrire `commands.test.ts`.**
  - Test paramétré `it.each` sur ces lignes, avec l'assertion `expect(invoke).toHaveBeenCalledWith(<nom>, <args>)` :
    - `toggleSource(5, true)` → `("toggle_source", {value: true, sourceId: 5})` ;
    - `cancelPlay(1, 42)` → `("cancel_play", {sourceId: 1, channelId: 42})` ;
    - `favorite(42)` → `("favorite_channel", {channelId: 42})` ;
    - `removeEpg("e1")` → `("remove_epg", {epgId: "e1"})` ;
    - `deleteCustomGroup(3, 7, true)` → `("delete_custom_group", {id: 3, newId: 7, doChannelsUpdate: true})` ;
    - `importFile("/a.otv", 2, "x")` → `("import", {path: "/a.otv", sourceId: 2, nameOverride: "x"})` ;
    - `abortDownload(1, "d1")` → `("abort_download", {sourceId: 1, downloadId: "d1"})` ;
    - `play(ch, false)` → `("play", {channel: ch, record: false, recordPath: undefined})`.
- [ ] **Step 2 : Lancer `pnpm --dir web test --run src/api` ; attendu : FAIL** (module absent).
- [ ] **Step 3 : Implémenter `types.ts`, `commands.ts` et `events.ts`** selon le tableau.
- [ ] **Step 4 : Lancer le même test ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): typed tauri api layer`.

---

### Task 3 : Fonctions d'affichage pures

**Files :**
- Create : `web/src/lib/display.ts`, `web/src/lib/time.ts`, `web/src/lib/epg.ts`, `web/src/lib/featured.ts`, `web/src/lib/default-view.ts`, et leurs fichiers `.test.ts`

**Interfaces :**
- Produces :
  - `cleanDisplayName(name: string): string` : retire un préfixe de pays/fournisseur en tête (`|FR|`, `[FR]`, `FR:`, `FR -`, insensible à la casse, 2 à 4 lettres) et les espaces superflus. Ne renvoie jamais une chaîne vide : si le nettoyage vide tout, renvoie `name.trim()`.
  - `placeholderFor(name: string): { initials: string; gradient: string }` :
    - initiales calculées sur le nom nettoyé : premières lettres des 2 premiers mots, en majuscules, `?` si aucune lettre ;
    - `gradient` est une chaîne CSS `linear-gradient(135deg, hsl(H 60% 35%), hsl(H+40 70% 20%))`, avec `H` = hash djb2 du nom modulo 360.
  - `timeAgo(epochSeconds: number, now?: number): string` → « il y a 5 min », « il y a 3 h », « il y a 2 j ».
  - `timeUntil(epochSeconds: number, now?: number): string` → « dans 12 j », « dans 3 h », « expiré » si dépassé (sert à l'expiration Xtream).
  - `formatClock(epochSeconds: number): string` → `"HH:MM"`, heure locale.
  - `currentProgramme(epgs: EPG[], nowSeconds: number): { title: string; start: number; end?: number; progress?: number } | null`.
    - Choisit le dernier programme avec `start_timestamp <= now`, à défaut un programme `now_playing`.
    - `end` vaut le `start_timestamp` du programme suivant.
    - `progress` est dans `[0, 1]`, présent seulement si `end` existe.
  - `pickFeatured(candidates: { favorites: Channel[]; history: Channel[] }): Channel | null`. Ordre de préférence :
    1. favori film ou série avec `image` ;
    2. historique film ou série avec `image` ;
    3. favori live avec `image` ;
    4. `null`.
  - `routeForDefaultView(v: number | null | undefined): string`, selon le mapping des Global Constraints. Toute valeur inconnue ou nulle donne `/`.
  - `DEFAULT_VIEW_OPTIONS: { value: ViewType; label: string }[]` :
    - Accueil (0) ;
    - Ma liste (1) ;
    - TV en direct — catégories (2).

- [ ] **Step 1 : Écrire les tests.**
  - `display.test.ts` :
    - `cleanDisplayName("|FR| TF1 HD")` → `"TF1 HD"` ;
    - `cleanDisplayName("FR: BFM TV")` → `"BFM TV"` ;
    - `cleanDisplayName("[UK] BBC One")` → `"BBC One"` ;
    - `cleanDisplayName("|FR|")` → `"|FR|"` ;
    - `placeholderFor("|FR| TF1 HD").initials` → `"TH"` ;
    - `placeholderFor("M6").initials` → `"M6"` ;
    - `placeholderFor("!!!").initials` → `"?"` ;
    - `placeholderFor("x").gradient === placeholderFor("x").gradient`.
  - `time.test.ts` (avec `now` fixe) :
    - `timeUntil(now + 12*86400, now)` → `"dans 12 j"` ;
    - `timeUntil(now - 1, now)` → `"expiré"` ;
    - `timeAgo(now - 300, now)` → `"il y a 5 min"`.
  - `epg.test.ts` : trois programmes à 1000, 2000 et 3000.
    - `currentProgramme(list, 2500)` → `{title: <2e>, start: 2000, end: 3000, progress: 0.5}` ;
    - `currentProgramme(list, 3500)` → `end` indéfini ;
    - `currentProgramme([], 0)` → `null`.
  - `featured.test.ts` : chaque niveau de la préférence, plus le cas `null`.
  - `default-view.test.ts` : 0 → `/`, 1 → `/my-list?tab=favorites`, 2 → `/live?view=categories`, 3 → `/`, 4 → `/`, `undefined` → `/`, 99 → `/`.
- [ ] **Step 2 : Lancer `pnpm --dir web test --run src/lib` ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter les fonctions.**
- [ ] **Step 4 : Relancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): display helpers`.

---

### Task 4 : Coquille de l'app, stores et démarrage

**Files :**
- Create : `web/src/routes.tsx`, `web/src/store/app-store.ts`, `web/src/components/layout/AppShell.tsx`, `web/src/components/layout/TopNav.tsx`, `web/src/components/layout/ErrorDialog.tsx`, `web/src/lib/errors.ts`, `web/src/features/startup/use-startup.ts`, `web/src/features/startup/WhatsNewDialog.tsx`, `web/src/features/startup/use-startup.test.tsx`
- Modify : `web/src/App.tsx`

**Interfaces :**
- Consumes : `api.*` (tâche 2), `routeForDefaultView` (tâche 3).
- Produces :
  - `useAppStore` (Zustand) :
    - état `{ sources: Map<number, Source>; settings: Settings | null; isContainer: boolean; appVersion: string | null; loaded: boolean }` ;
    - actions `loadSources(): Promise<void>`, `loadSettings(): Promise<void>`, `setSettings(s: Settings): Promise<void>` (appelle `api.updateSettings`, puis applique le zoom) ;
    - sélecteurs `enabledSourceIds(): number[]`, `customSourceIds(): Set<number>`, `xtreamSourceIds(): Set<number>`.
  - `reportError(e: unknown, title?: string): void` dans `lib/errors.ts` : toast d'erreur (sonner), avec un bouton « Détails » qui ouvre `ErrorDialog` sur le message complet.
  - Routes :
    - `/`, `/live`, `/movies`, `/series` ;
    - `/my-list` (onglets via `?tab=favorites|history|hidden`) ;
    - `/search` ;
    - `/browse/category/:groupId`, `/browse/series/:sourceId/:seriesId`, `/browse/season/:sourceId/:seriesId/:seasonId` ;
    - `/setup`, `/settings`.
    
    Les routes des tâches suivantes rendent d'abord un composant vide nommé.
  - `TopNav` :
    - liens Accueil, TV en direct, Films, Séries, Ma liste ;
    - champ de recherche qui navigue vers `/search?q=` ;
    - emplacement `DownloadManager` (tâche 12) ;
    - lien Réglages ;
    - transparente en haut de page, fond `#0b0b0f` opaque après 20 px de défilement.
  - `useStartup()`, appelé une fois dans `AppShell`, dans cet ordre :
    1. `loadSettings` puis `loadSources` ;
    2. si aucune source → `navigate("/setup")` et arrêt ;
    3. appliquer le zoom : `getCurrentWebview().setZoom(Math.trunc(zoom * 100) / 10000)` si `zoom` est défini ;
    4. `api.onStartCheckEpg()` ;
    5. si `settings.refresh_on_start` et `sessionStorage.refreshedOnStart` absent → poser la clé, puis `api.refreshAll()` avec un toast de progression ;
    6. si l'URL courante est `/`, naviguer vers `routeForDefaultView(settings.default_view)` quand cette route n'est pas `/` ;
    7. `appVersion = await getVersion()`. Si différente de `localStorage.lastSeenVersion`, ouvrir `WhatsNewDialog`. Le bouton « Ne plus afficher » écrit la clé.

- [ ] **Step 1 : Écrire `use-startup.test.tsx`** (routeur mémoire, `invoke` mocké par nom de commande).
  - `it("redirects to /setup when there is no source")` → la route rendue est `/setup`.
  - `it("refreshes all sources only once per session")` : deux montages avec `refresh_on_start: true` → `refresh_all` appelé une fois.
  - `it("navigates to my list when default_view is 1")` → la route est `/my-list?tab=favorites`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter le store, `useStartup`, les routes, `AppShell`/`TopNav`, `ErrorDialog`, `reportError` et `WhatsNewDialog`.**
  - Le contenu de `WhatsNewDialog` est une liste statique en français, dans `WhatsNewDialog.tsx` : « Nouvelle interface », « Corrections de stabilité du backend ».
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Vérification manuelle.** Avec `pnpm dev:react`, la barre de navigation s'affiche et la recherche navigue vers `/search?q=…`.
- [ ] **Step 6 : Commit** — `feat(web): app shell, stores and startup flow`.

---

### Task 5 : Composants média

**Files :**
- Create, dans `web/src/components/media/` : `MediaImage.tsx`, `PosterCard.tsx`, `LandscapeCard.tsx`, `LiveTile.tsx`, `MediaRow.tsx`, `Hero.tsx`, `MediaCard.tsx`, `MediaImage.test.tsx`, `LiveTile.test.tsx`

**Interfaces :**
- Consumes : `placeholderFor`, `cleanDisplayName` (tâche 3), `Channel` (tâche 2).
- Produces :
  - `MediaImage({ src?: string | null; name: string; className?: string; fit?: "cover" | "contain" })` :
    - `loading="lazy"` et `decoding="async"` ;
    - sur `onError`, ou si `src` est vide, affiche le placeholder : dégradé + initiales.
  - `PosterCard({ channel; onActivate; menu?: ReactNode; focused?: boolean })` : ratio 2:3 et titre en surimpression.
  - `LandscapeCard({ channel; subtitle?: string; progress?: number; onActivate; menu? })` : ratio 16:9, barre de progression seulement si `progress` est défini.
  - `LiveTile({ channel; programme?: { title: string; start: number; end?: number; progress?: number } | null; onActivate; menu?; focused? })` :
    - logo en `fit="contain"` dans une boîte 40×40 ;
    - nom nettoyé ;
    - si `programme` : titre, plage `HH:MM – HH:MM`, barre `progress`.
  - `MediaCard({ channel; ... })` : choisit `LiveTile` pour `Livestream`, `PosterCard` pour `Movie`/`Serie`/`Season`, et une tuile catégorie (nom + icône dossier) pour `Group`.
  - `MediaRow({ title: string; subtitle?: string; seeAllHref?: string; children })` : carrousel Embla horizontal, flèches visibles au survol, `dragFree`.
  - `Hero({ channel; onPlay; onInfo?; onToggleList })` :
    - pleine largeur, image en fond, dégradés gauche et bas comme dans la maquette ;
    - boutons « ▶ Lecture », « Plus d'infos » (rendu seulement si `onInfo` est défini), « + / ✓ Ma liste ».
  - Survol (Framer Motion) : `scale: 1.06`, contour blanc 2 px, ombre. Désactivé si `prefers-reduced-motion`.
  - Tous les composants actionnables sont des `<button>` ou portent `role="button"` + `tabIndex`. Ils exposent `data-nav-item` pour la tâche 8.

- [ ] **Step 1 : Écrire les tests.**
  - `MediaImage.test.tsx` :
    - `it("shows initials when the image fails")` : `fireEvent.error(img)` → `getByText("TH")` pour le nom `"|FR| TF1 HD"` ;
    - `it("shows initials when src is empty")`.
  - `LiveTile.test.tsx` :
    - `it("renders programme title and time range")` → texte du programme et `"20:00 – 20:45"` (avec `TZ=UTC` dans le test) ;
    - `it("renders no progress bar without programme")` → `queryByRole("progressbar")` est nul.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter les composants** en suivant les proportions et couleurs de la maquette.
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): media components`.

---

### Task 6 : Actions sur une chaîne et lecture

**Files :**
- Create : `web/src/store/playback-store.ts`, `web/src/features/actions/use-play.ts`, `web/src/features/actions/channel-actions.ts`, `web/src/features/actions/ChannelActionMenu.tsx`, `web/src/features/actions/channel-actions.test.ts`, `web/src/features/actions/use-play.test.tsx`

**Interfaces :**
- Consumes : `api.*`, `useAppStore` (tâche 4), `reportError`.
- Produces :
  - `usePlaybackStore` : `{ playing: Set<number>; start(id): void; stop(id): void; isPlaying(id): boolean }`.
  - `usePlay()` → `{ play(channel: Channel, opts?: { record?: boolean }): Promise<void> }`.
    - Si la chaîne est déjà en lecture : `api.cancelPlay(channel.source_id, channel.id)`, puis retour.
    - Si `record` et (`isContainer` ou `settings.always_ask_save`) : boîte `save()` avec le nom par défaut `${sanitize(name)}_${YYYY-MM-DD-HH-mm-ss}.mp4`. Abandon si l'utilisateur annule.
    - Sinon `start(id)` → `await api.play(...)`. En cas d'erreur : `reportError`. Toujours `stop(id)`.
    - Puis `api.addLastWatched(id)`, qui ne bloque pas.
    - `play` ne résout qu'à la fermeture de mpv : la tuile affiche un état « en lecture » (anneau pulsé + icône stop) tant que `isPlaying`.
  - `type ActionId = "removeFromHistory" | "favorite" | "unfavorite" | "hide" | "unhide" | "record" | "download" | "cancelDownload" | "epg" | "edit" | "share" | "restream" | "copyUrl" | "delete"`.
  - `getAvailableActions(channel: Channel, ctx: { view: ViewType; isCustom: boolean; isXtream: boolean; isDownloading: boolean }): ActionId[]`. Ordre et conditions, recopiés de `channel-tile.component.html` :

    | Action | Condition d'affichage |
    |---|---|
    | `removeFromHistory` | vue Historique |
    | `favorite` / `unfavorite` | ni Group, ni Season, ni vue Historique ; selon `channel.favorite` |
    | `hide` / `unhide` | ni custom, ni vue Historique ; selon `channel.hidden` |
    | `record` | Livestream |
    | `download` / `cancelDownload` | Movie ; selon `isDownloading` |
    | `epg` | Livestream, non custom, Xtream |
    | `edit`, `share` | custom |
    | `restream` | Livestream |
    | `copyUrl` | ni Group, ni Season |
    | `delete` | custom |

    Pour un Group, `hide` appelle `api.hideGroup`. `edit`/`share`/`delete` sur un Group custom visent le groupe.
  - `ChannelActionMenu({ channel; view; children })` :
    - menu contextuel (clic droit) **et** bouton « … » sur la carte, mêmes entrées (libellés français) ;
    - exécute les actions, ouvre les dialogues des tâches 10 à 13 via un registre `openDialog(kind, channel)` exporté par `features/actions/dialogs.ts` (les dialogues absents sont des no-op jusqu'à leur tâche) ;
    - après favori ou masquage : invalider les requêtes `["search"]` et `["home"]` ;
    - `copyUrl` → `writeText(channel.url)` + toast « URL copiée ».
    - `delete` sur un groupe custom : si `api.groupNotEmpty(id)`, ouvrir `DeleteGroupDialog` (tâche 13). Sinon, confirmation puis `api.deleteCustomGroup(id, null, false)`.

- [ ] **Step 1 : Écrire les tests.**
  - `channel-actions.test.ts` :
    - Livestream Xtream non custom en vue All → `["favorite","hide","record","epg","restream","copyUrl"]` ;
    - Movie en vue Historique → `["removeFromHistory","download","copyUrl"]` ;
    - Group custom en vue Catégories → exactement `["edit","share","delete"]` ;
    - Season → ni `favorite` ni `copyUrl`.
  - `use-play.test.tsx` :
    - `it("cancels when clicking a channel already playing")` : `play` en attente (promesse non résolue), second `play(ch)` → `cancel_play` appelé avec `{sourceId, channelId}` ;
    - `it("resets playing state and reports when mpv fails")` : `play` rejette → `isPlaying(id)` est faux et `reportError` est appelé ;
    - `it("asks for a path when always_ask_save")` : `save` mocké renvoie `null` → `play` n'est pas appelé.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): channel actions and playback`.

---

### Task 7 : Pages de navigation (grilles, recherche, catégories, séries, Ma liste)

**Files :**
- Create : `web/src/features/browse/filters.ts`, `filters.test.ts`, `web/src/hooks/use-search.ts`, `use-search.test.ts`, `web/src/features/browse/BrowsePage.tsx`, `BrowseToolbar.tsx`, `MediaGrid.tsx`, `BulkActions.tsx`, `Breadcrumbs.tsx`, `BrowsePage.test.tsx`
- Modify : `web/src/routes.tsx` (brancher les vraies pages)

**Interfaces :**
- Consumes : `api.search`, `api.bulkUpdate`, `api.getEpisodes`, `MediaCard`, `ChannelActionMenu`, `usePlay`, `useAppStore`.
- Produces :
  - `type BrowseRoute = { kind: "live" | "movies" | "series" | "myList" | "search" | "category" | "series-seasons" | "season"; tab?: "favorites" | "history" | "hidden"; view?: "all" | "categories"; groupId?: number; sourceId?: number; seriesId?: number; seasonId?: number; query?: string; types?: MediaType[] }`.
  - `buildFilters(route: BrowseRoute, ctx: { enabledSourceIds: number[]; sort: SortType; useKeywords: boolean }): Omit<Filters, "page">`. Règles :
    - `live` / `movies` / `series` : `media_types` = `[0]` / `[1]` / `[2]` ; `view_type` = Categories si `view === "categories"`, sinon All ;
    - `myList` : `media_types` = `route.types ?? [0,1,2]` ; `view_type` = Favorites, History ou Hidden selon `tab` ;
    - `search` : `media_types` = `route.types ?? [0,1,2]`, `view_type` = All, `query` ;
    - `category` : `view_type` = All, `group_id` ; `media_types` hérite des types d'origine, transmis par `?types=` (défaut `[0,1,2]`) ;
    - `series-seasons` : `series_id`, `source_ids = [sourceId]`, `view_type` = All ;
    - `season` : `series_id`, `season = seasonId`, `source_ids = [sourceId]` ;
    - sinon `source_ids = enabledSourceIds`.
  - `useSearch(filters)` : `useInfiniteQuery` avec la clé `["search", filters]`, `initialPageParam: 1`, `queryFn` = `api.search({...filters, page})`, et `getNextPageParam(last, all) => last.length < PAGE_SIZE ? undefined : all.length + 1`.
  - Comportement d'activation d'une carte dans `MediaGrid`, recopié de `channel-tile.component.ts:81-141` :
    - `Group` → `/browse/category/:id?types=<types courants>&name=<nom>` ;
    - `Serie` → si la série n'est pas dans `episodesFetched` (Set de session au niveau du module), `await api.getEpisodes(channel)` avec un état de chargement, puis `/browse/series/:source_id/:Number(channel.url)?name=` ;
    - `Season` → `/browse/season/:sourceId/:seriesId/:channel.id?name=`. `sourceId` et `seriesId` viennent de la route courante (`series-seasons`), car `search_series` renvoie des saisons sans `source_id` (`sql.rs::season_row_to_channel`) ;
    - `Livestream` / `Movie` → `usePlay().play(channel)`.
    - Depuis la vue Masqués, ouvrir un groupe force `view_type` = All (comportement Angular `home.component.ts:229`).
  - `BrowseToolbar` :
    - recherche locale avec debounce 300 ms ;
    - bascule « mots-clés » (`use_keywords`) ;
    - tri via `select` (`DEFAULT_SORT` initial = `settings.default_sort ?? 0`) ;
    - bascule Tout / Catégories (live, movies, series) ;
    - puces de type live / films / séries (myList, search, category) ;
    - menu des actions groupées.
  - `BulkActions` : Masquer, Démasquer, Favori, Retirer des favoris.
    - Une `AlertDialog` de confirmation donne le nombre d'éléments affichés.
    - Puis `api.bulkUpdate(filtersWithPage1, action)`, invalidation de `["search"]` et retour en haut de page.
    - Les actions sans effet dans la vue courante sont masquées : pas de Favori sur une liste de catégories ; Démasquer seulement en vue Masqués.
  - `Breadcrumbs` : titre de la page, chemin de navigation (nom tiré du paramètre `name`), bouton retour (`navigate(-1)`).
  - `MediaGrid` :
    - grille responsive : posters `minmax(150px,1fr)`, tuiles live `minmax(220px,1fr)` ;
    - squelettes pendant le chargement ;
    - défilement infini : `IntersectionObserver` sur une sentinelle, `fetchNextPage` seulement si `hasNextPage && !isFetchingNextPage` ;
    - bouton flottant « retour en haut » après 300 px ;
    - état vide illustré avec un message par vue (ex. : « Aucun favori pour l'instant »).

- [ ] **Step 1 : Écrire les tests.**
  - `filters.test.ts` : un cas par `kind`, avec les valeurs ci-dessus (ex. `myList` + `tab: "hidden"` → `view_type: 4`, `media_types: [0,1,2]`).
  - `use-search.test.ts` :
    - `getNextPageParam` (exporté) renvoie `undefined` pour une page de 35 éléments ;
    - il renvoie `3` après deux pages pleines de 36.
  - `BrowsePage.test.tsx` :
    - `it("fetches episodes only once per series")` : activer deux fois la même série → `get_episodes` appelé une fois, navigation vers `/browse/series/1/123` ;
    - `it("debounces search input")` : saisir « tf1 » rapidement avec des timers factices → un seul `search` avec `query: "tf1"` après 300 ms.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter et brancher les routes.**
  - `/live`, `/movies`, `/series`, `/my-list`, `/search`, `/browse/*` → `BrowsePage` avec la `BrowseRoute` correspondante.
  - `/my-list` affiche des onglets (`Tabs`) Favoris / Historique / Masqués. L'onglet Historique propose « Vider l'historique » (`api.clearHistory`, avec confirmation).
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Vérification manuelle** avec une vraie source :
  - recherche, tri, défilement infini ;
  - entrée dans une catégorie, puis une série, puis une saison, puis retour ;
  - action groupée.
- [ ] **Step 6 : Commit** — `feat(web): browse pages with infinite search`.

---

### Task 8 : Raccourcis clavier et navigation au clavier ou à la télécommande

**Files :**
- Create : `web/src/lib/grid-nav.ts`, `grid-nav.test.ts`, `web/src/hooks/use-grid-navigation.ts`, `web/src/hooks/use-shortcuts.ts`, `use-shortcuts.test.tsx`
- Modify : `AppShell.tsx` (monter `useShortcuts`), `MediaGrid.tsx` et `MediaRow.tsx` (monter `useGridNavigation`)

**Interfaces :**
- Produces :
  - `nextFocusIndex(rects: { top: number; left: number }[], current: number, dir: "up" | "down" | "left" | "right"): number`.
    - `left` / `right` : index ±1, borné.
    - `up` / `down` : élément de la ligne visuelle précédente ou suivante (les lignes sont regroupées par `top` égal) dont `left` est le plus proche. Si aucune ligne n'existe dans cette direction, renvoie `current`.
  - `useGridNavigation(containerRef)` :
    - gère les flèches sur les éléments `[data-nav-item]` du conteneur (focus réel du DOM, `scrollIntoView({block: "nearest"})`) ;
    - `Enter` active l'élément ;
    - `ContextMenu` ou `Shift+F10` ouvre son menu ;
    - n'agit pas si `document.activeElement` est un `input`, `textarea` ou `select`.
  - `useShortcuts()`, via `react-hotkeys-hook` :
    - `mod+f` : focus du champ de recherche de la `TopNav`, actif même dans un champ (`enableOnFormTags: true`) ;
    - `mod+a` : vue « Tout » de la page courante (live, movies ou series ; sinon `/live`) ;
    - `mod+s` : vue « Catégories » de la page courante (sinon `/live?view=categories`) ;
    - `mod+d` : `/my-list?tab=history` ;
    - `mod+r` : `/my-list?tab=favorites` ;
    - `mod+q` / `mod+w` / `mod+e` : basculent les puces live / films / séries sur les pages qui en ont. Ils écrivent `?types=` dans l'URL.
    - Tous les raccourcis sauf `mod+f` sont inactifs dans les champs de formulaire.
    - `preventDefault` sur chacun (`mod+r` rechargerait le webview).
  - Après la navigation vers une catégorie, une série ou une saison, le focus va au premier `[data-nav-item]` (parité avec `selectFirstChannelDelayed`).

- [ ] **Step 1 : Écrire les tests.**
  - `grid-nav.test.ts` : grille 3×2 aux positions fixes.
    - `right` depuis 0 → 1 ; `down` depuis 1 → 4 ; `up` depuis 4 → 1 ;
    - `down` depuis 4 → 4 (pas de ligne en dessous) ; `left` depuis 0 → 0 ;
    - ligne finale incomplète de 2 éléments : `down` depuis 2 → l'élément le plus proche, 4.
  - `use-shortcuts.test.tsx` :
    - `it("ctrl+d opens history")` → route `/my-list?tab=history` ;
    - `it("ignores ctrl+d while typing in an input")` → route inchangée ;
    - `it("ctrl+f focuses search even from an input")`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Vérification manuelle.**
  - Naviguer dans une grille et dans une rangée de l'accueil uniquement aux flèches.
  - `Entrée` lance la lecture.
- [ ] **Step 6 : Commit** — `feat(web): keyboard shortcuts and arrow navigation`.

---

### Task 9 : Page d'accueil

**Files :**
- Create : `web/src/features/home/HomePage.tsx`, `web/src/hooks/use-now-playing.ts`, `use-now-playing.test.ts`, `HomePage.test.tsx`
- Modify : `web/src/routes.tsx`

**Interfaces :**
- Consumes : `api.search`, `api.getEpg`, `currentProgramme`, `pickFeatured`, `Hero`, `MediaRow`, `LandscapeCard`, `LiveTile`, `PosterCard`, `ChannelActionMenu`, `usePlay`.
- Produces :
  - Requêtes de l'accueil (clé `["home", <nom>]`, page 1, sources activées) :

    | Nom | `media_types` | `view_type` | `sort` |
    |---|---|---|---|
    | `history` | `[0,1,2]` | History | — |
    | `favoritesLive` | `[0]` | Favorites | — |
    | `favoritesVod` | `[1,2]` | Favorites | — |
    | `movies` | `[1]` | All | Provider |
    | `series` | `[2]` | All | Provider |

  - Rangées, dans l'ordre. Une rangée **sans élément n'est pas rendue**.
    1. `Hero` avec `pickFeatured({favorites: favoritesLive + favoritesVod, history})`. Si `null`, pas de bannière : la barre de navigation passe en fond opaque.
    2. « Reprendre » : `history` sans les Livestream, en `LandscapeCard`. Sous-titre = « Film » ou « Épisode » selon le type. `search` ne renvoie pas `last_watched` : l'ordre de la requête History suffit. Pas de barre de progression (phase 2).
    3. « En direct maintenant » (point rouge pulsé) : `favoritesLive` ; à défaut, les Livestream de `history`. Rendu en `LiveTile` avec `programme` venant de `useNowPlaying`.
    4. « Ma liste » : `favoritesVod` en `PosterCard`, lien « Tout voir » vers `/my-list?tab=favorites`.
    5. « Films » : `movies`, lien vers `/movies`.
    6. « Séries » : `series`, lien vers `/series`.
  - `useNowPlaying(channels: Channel[], xtreamSourceIds: Set<number>): Map<number, ReturnType<typeof currentProgramme>>` :
    - ne garde que les chaînes Livestream d'une source Xtream ayant un `stream_id`, **au plus 12** ;
    - une requête `["epg", channel.id]` par chaîne via `useQueries`, `staleTime: 5 * 60_000`, `retry: 0` ;
    - recalcule `currentProgramme` chaque minute (`setInterval` 60 s) ;
    - les erreurs EPG sont silencieuses : la tuile s'affiche sans programme.
  - Activation d'une carte : même logique que `MediaGrid` (tâche 7). Extraire `useActivateChannel()` dans `features/browse/` et la réutiliser.

- [ ] **Step 1 : Écrire les tests.**
  - `use-now-playing.test.ts` :
    - avec 20 chaînes Xtream et 3 chaînes M3U → `get_epg` appelé **12** fois, jamais pour les M3U ;
    - une erreur `get_epg` → la carte n'a pas d'entrée pour cette chaîne.
  - `HomePage.test.tsx` :
    - `it("hides empty rows")` : `search` renvoie `[]` pour l'historique et les favoris → ni « Reprendre » ni « Ma liste » dans le document ;
    - `it("falls back to live history for the live row")`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter** en suivant la maquette.
  - La bannière est haute de 60 % de la fenêtre, avec 420 px au minimum.
  - Elle remonte sous la barre de navigation transparente.
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Vérification manuelle** avec une vraie source Xtream : programme en cours affiché sur les favoris live.
- [ ] **Step 6 : Commit** — `feat(web): home page`.

---

### Task 10 : Dialogue EPG

**Files :**
- Create : `web/src/features/epg/EpgDialog.tsx`, `EpgDialog.test.tsx`
- Modify : `web/src/features/actions/dialogs.ts` (enregistrer `epg`)

**Interfaces :**
- Consumes : `api.getEpg`, `api.getEpgIds`, `api.addEpg`, `api.removeEpg`, `usePlay`.
- Produces : `EpgDialog({ channel; open; onOpenChange })`.
  - Liste des programmes : heure de début–fin (`start_time`–`end_time` déjà formatés par le backend), titre, description repliable. Badge « En cours » si `now_playing`, badge « Replay » si `has_archive`.
  - Programme futur : bouton cloche. Il appelle `api.addEpg({epg_id, title, start_timestamp, channel_name: channel.name})` ou `api.removeEpg(epg_id)`. L'état « déjà programmé » vient de `api.getEpgIds()`.
  - Programme avec `timeshift_url` : bouton « Revoir ». Il lance `usePlay().play({...channel, url: timeshift_url, media_type: Movie})`, comme `epg-modal-item.component.ts:94`.
  - États de chargement, d'erreur et de liste vide.

- [ ] **Step 1 : Écrire les tests.**
  - `it("schedules a reminder with an EPGNotify payload")` → `add_epg` reçoit `{epg: {epg_id, title, start_timestamp, channel_name}}`.
  - `it("shows the reminder as active when its id is already scheduled")` → `get_epg_ids` renvoie l'id ; un clic appelle `remove_epg` avec `{epgId}`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): epg dialog`.

---

### Task 11 : Dialogue Restream

**Files :**
- Create : `web/src/features/restream/RestreamDialog.tsx`, `RestreamDialog.test.tsx`
- Modify : `dialogs.ts` (enregistrer `restream`)

**Interfaces :**
- Consumes : `api.getNetworkInfo`, `api.startRestream`, `api.stopRestream`, `api.watchSelf`, `api.shareRestream`, `onRestreamStarted`, `save` (plugin-dialog).
- Produces : `RestreamDialog({ channel; open; onOpenChange })`. Parité avec `restream-modal.component.*` :
  - Démarrer : `startRestream(channel, info.port)`. La promesse reste en attente pendant toute la diffusion ; l'état « démarré » vient de `onRestreamStarted`.
  - Une fois démarré :
    - liste des IP locales ;
    - adresse WAN, ou « Indisponible » si `wan_ip` est `null` ;
    - bouton « Se regarder » (`watchSelf(port)`) ;
    - sélecteur d'adresse (IP locales, plus l'adresse WAN si non nulle) ;
    - bouton « Partager » : `save` d'un fichier `.otv`, puis `shareRestream(address, channel, path)` ;
    - bouton « Arrêter » (`stopRestream`).
  - Fermer le dialogue pendant une diffusion appelle `stopRestream`.

- [ ] **Step 1 : Écrire les tests.**
  - `it("does not offer the WAN address when it is null")` → l'option WAN est absente et le texte « Indisponible » est présent.
  - `it("stops the restream when the dialog closes while running")`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): restream dialog`.

---

### Task 12 : Téléchargements

**Files :**
- Create : `web/src/store/downloads-store.ts`, `downloads-store.test.ts`, `web/src/features/downloads/DownloadManager.tsx`
- Modify : `TopNav.tsx` (afficher `DownloadManager`), `channel-actions` (brancher `download` / `cancelDownload`)

**Interfaces :**
- Consumes : `api.download`, `api.abortDownload`, `onDownloadProgress`, `save`.
- Produces : `useDownloadsStore`.
  - État : `{ downloads: Map<string, { id: string; channel: Channel; progress: number; status: "running" | "done" | "error" | "aborted" }> }`.
  - `start(channel: Channel): Promise<void>` :
    - `id = crypto.randomUUID()` ;
    - si `isContainer` ou `always_ask_save` : `save` d'abord, abandon si annulé ;
    - écoute de la progression, puis `await api.download(id, channel, path)` ;
    - fin : `status = "done"` et toast de succès ;
    - erreur : si le message contient « download aborted », statut « aborted » sans erreur affichée ; sinon `reportError` ;
    - toujours désabonner l'écoute.
  - `abort(id): Promise<void>` → `api.abortDownload(channel.source_id, id)`.
  - `isDownloading(channelId): boolean`.
  - `DownloadManager` : icône dans la `TopNav` avec un badge du nombre en cours. Un popover liste les téléchargements avec leur barre `Progress` et un bouton annuler. Il est masqué s'il n'y a aucun téléchargement.

- [ ] **Step 1 : Écrire `downloads-store.test.ts`.**
  - `it("tracks progress events")` : le callback de `listen` reçoit 42 → `progress === 42`.
  - `it("treats an aborted download as aborted, not as an error")` : `download` rejette avec `"download aborted"` → `status === "aborted"` et `reportError` n'est pas appelé.
  - `it("unlistens after completion")`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): downloads`.

---

### Task 13 : Contenu custom (chaînes, groupes, import)

**Files :**
- Create, dans `web/src/features/custom/` : `EditChannelDialog.tsx`, `EditGroupDialog.tsx`, `DeleteGroupDialog.tsx`, `ImportDialog.tsx`, `GroupCombobox.tsx`, `EditChannelDialog.test.tsx`
- Modify : `dialogs.ts` (enregistrer `edit`, `share`, `deleteGroup`) ; `BrowseToolbar.tsx` (sur une source custom : menu « Ajouter une chaîne / un groupe / Importer »)

**Interfaces :**
- Consumes : les commandes custom de la tâche 2.
- Produces :
  - `GroupCombobox({ sourceId; value: IdName | null; onChange })` : `Command` dans un `Popover`, avec `api.groupAutoComplete(query, sourceId)` (debounce 200 ms).
  - `EditChannelDialog({ mode: "add" | "edit"; channel?: Channel; sourceId; open; onOpenChange })`. Parité avec `edit-channel-modal.component.ts` :
    - champs : nom, URL, logo, type (live/film), groupe, et en-têtes (referrer, user-agent, origin, ignorer SSL) dans une section repliable ;
    - en mode édition : préremplissage via `api.getCustomChannelExtraData(id, group_id)` ;
    - validation : nom et URL non vides. En ajout, `api.channelExists(name, url, sourceId)` bloque l'enregistrement avec le message « Cette chaîne existe déjà » ;
    - envoi d'un `CustomChannel` `{data, headers}`. `headers` vaut `undefined` si tous ses champs sont vides.
  - `EditGroupDialog({ mode; group?; sourceId; open; onOpenChange })` : nom (validation asynchrone `api.groupExists`, sauf si le nom est inchangé) et image. Appelle `addCustomGroup` ou `editCustomGroup`.
  - `DeleteGroupDialog({ group; open; onOpenChange })` : choix du groupe de destination via `GroupCombobox` (vide = sans groupe), puis `api.deleteCustomGroup(id, newId ?? null, true)`.
  - `ImportDialog({ sourceId?; open; onOpenChange })` :
    - `open()` filtré sur `otv`, `otvg` et `otvp` ;
    - champ « Renommer en » optionnel ;
    - `api.importFile(path, sourceId, nameOverride || undefined)`.
  - Partage : `save` avec l'extension `.otv` (chaîne), `.otvg` (groupe) ou `.otvp` (source), puis la commande de partage correspondante.

- [ ] **Step 1 : Écrire `EditChannelDialog.test.tsx`.**
  - `it("blocks saving a duplicate channel")` : `channel_exists` → `true` ; le message s'affiche et `add_custom_channel` n'est pas appelé.
  - `it("sends headers as undefined when all header fields are empty")`.
  - `it("loads headers and group when editing")`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): custom channels and groups`.

---

### Task 14 : Ajout de source (`/setup`)

**Files :**
- Create : `web/src/features/sources/SetupPage.tsx`, `SetupPage.test.tsx`

**Interfaces :**
- Consumes : `api.addM3uFile`, `api.addM3uLink`, `api.addXtream`, `api.addCustomSource`, `api.sourceNameExists`, `api.importFile`, `useAppStore.loadSources`.
- Produces : `SetupPage`. Parité avec `setup.component.*`. Page plein écran, sans `TopNav` tant qu'aucune source n'existe.
  - Onglets : Xtream, Lien M3U, Fichier M3U, Custom.
  - Champs communs : nom (requis, unique via `api.sourceNameExists` avec debounce 300 ms, message « Ce nom est déjà utilisé »).
  - Xtream : URL, identifiant, mot de passe (bouton afficher/masquer), user-agent optionnel.
  - Lien M3U : URL, user-agent optionnel, case `use_tvg_id`.
  - Fichier : bouton `open()` sur `m3u`/`m3u8`, case `use_tvg_id`.
  - Custom : nom seul, plus un bouton « Importer une playlist (.otvp) » qui appelle `api.importFile(path, undefined, nameOverride)`.
  - L'objet `Source` envoyé contient `{name, url, username, password, source_type, use_tvg_id, enabled: true, user_agent, max_streams: null, stream_user_agent: null}`.
  - Pendant l'import : bouton désactivé avec spinner et texte « Import en cours… ».
  - Succès : `loadSources()`, puis navigation vers `/`. Erreur : `reportError`.
  - Bouton « Annuler » visible seulement si des sources existent déjà.

- [ ] **Step 1 : Écrire `SetupPage.test.tsx`.**
  - `it("rejects an existing source name")` → `source_name_exists` vaut `true` ; le message s'affiche et le bouton est désactivé.
  - `it("submits an xtream source with source_type 2")` → `get_xtream` reçoit `{source: expect.objectContaining({source_type: 2, username, password, enabled: true})}`.
  - `it("hides cancel on first launch")`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): setup page`.

---

### Task 15 : Réglages et gestion des sources (`/settings`)

**Files :**
- Create : `web/src/features/settings/SettingsPage.tsx`, `web/src/features/sources/SourceCard.tsx`, `web/src/features/sources/EditSourceDialog.tsx`, `SettingsPage.test.tsx`, `SourceCard.test.tsx`

**Interfaces :**
- Consumes : les commandes sources et réglages, `timeUntil`, `DEFAULT_VIEW_OPTIONS`, `useAppStore`.
- Produces :
  - `SettingsPage`, organisée en sections.
    - **Sources** : grille de `SourceCard`, bouton « Ajouter une source » (`/setup`), bouton « Tout rafraîchir » (`api.refreshAll`, avec toast de progression, puis invalidation de `["search"]` et `["home"]`).
    - **Lecture** :
      - `mpv_params` (texte) ;
      - `use_stream_caching` (switch, défaut vrai) ;
      - `enable_hwdec` (défaut vrai) ;
      - `enable_gpu` (défaut faux) ;
      - `volume` (slider de 0 à 100).
    - **Enregistrement** : `recording_path` (bouton `open({directory: true})`), `always_ask_save`.
    - **Interface** :
      - `default_view` (select sur `DEFAULT_VIEW_OPTIONS`) ;
      - `default_sort` (Alphabétique A→Z / Z→A / Ordre du fournisseur) ;
      - `zoom` (slider de 50 à 200, pas de 10, défaut 100) ;
      - `refresh_on_start` ;
      - `enable_tray_icon` (masqué sous Linux : `navigator.userAgent` contient `Linux`).
    - **Restream** : `restream_port` (nombre, défaut 3000).
    - **Zone dangereuse** : « Vider l'historique » et « Supprimer la base de données ». La seconde demande une `AlertDialog` de confirmation, puis appelle `api.deleteDatabase()` (l'app se ferme).
  - Chaque changement appelle `setSettings`, avec un debounce de 400 ms pour les champs texte et les sliders. Il n'y a pas de bouton « Enregistrer ».
  - `SourceCard({ source; expiry?: number })` :
    - nom, type, statut activé ;
    - « Dernière mise à jour » (`timeAgo(last_updated)`) ;
    - pour une source Xtream, « Expire » (`timeUntil(expiry)`).
    - Actions :
      - rafraîchir (désactivé pour une source custom) ;
      - activer/désactiver (`api.toggleSource`) ;
      - éditer (`EditSourceDialog` : URL, identifiant, mot de passe, user-agent, `max_streams`, `stream_user_agent`, `use_tvg_id`, puis `api.updateSource`) ;
      - sauvegarder ou restaurer les favoris (`save` / `open` en `.json`, puis `api.backupFavs` / `api.restoreFavs`) ;
      - partager (source custom uniquement, `.otvp`) ;
      - supprimer (avec confirmation).
    - Après une action : `loadSources()` et invalidation des requêtes.
  - Les expirations viennent de `api.getAllExpiries()`, chargé à l'ouverture de la page sans bloquer l'affichage.

- [ ] **Step 1 : Écrire les tests.**
  - `SettingsPage.test.tsx` :
    - `it("saves a toggled setting with the full settings object")` → `update_settings` reçoit `{settings: expect.objectContaining({enable_gpu: true})}` ;
    - `it("asks for confirmation before deleting the database")` → `delete_database` n'est pas appelé avant la confirmation.
  - `SourceCard.test.tsx` :
    - `it("shows xtream expiry")` → texte « dans 12 j » ;
    - `it("disables refresh for custom sources")` ;
    - `it("toggles with value and sourceId")` → `toggle_source` reçoit `{value: false, sourceId: 3}`.
- [ ] **Step 2 : Lancer ; attendu : FAIL.**
- [ ] **Step 3 : Implémenter.**
- [ ] **Step 4 : Lancer ; attendu : PASS.**
- [ ] **Step 5 : Commit** — `feat(web): settings and source management`.

---

### Task 16 : Bascule et suppression d'Angular

**Files :**
- Modify : `src-tauri/tauri.conf.json` (`build` → valeurs de `tauri.react.conf.json`), `package.json` racine, `.github/workflows/buildAndUpload.yml`, `Dockerfile`, `HANDOFF.md`, `README.md` (section développement)
- Delete : `src/`, `angular.json`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.spec.json`, `package-lock.json`, `src-tauri/tauri.react.conf.json`

**Interfaces :**
- Produces : `pnpm tauri dev` et `pnpm tauri build` utilisent le front React.

- [ ] **Step 1 : Vérification de parité.** Parcourir l'inventaire du §6 de la spec. Pour chaque ligne, noter dans le message de commit la tâche qui la couvre. Toute ligne non couverte bloque la bascule : l'ajouter à la tâche concernée avant de continuer.
- [ ] **Step 2 : Basculer le build Tauri.** Recopier `build` dans `tauri.conf.json`, puis supprimer la surcharge et le script `dev:react`.
- [ ] **Step 3 : Nettoyer le `package.json` racine.**
  - Ne garder que `@tauri-apps/cli` et les scripts `tauri`, `dev` (= `tauri dev`), `build` (= `tauri build`), `test` (= `pnpm --dir web test --run`).
  - Supprimer toutes les dépendances Angular et Karma.
  - Régénérer `pnpm-lock.yaml`.
- [ ] **Step 4 : Supprimer les fichiers Angular** listés ci-dessus.
- [ ] **Step 5 : Mettre à jour la CI et le Dockerfile.**
  - CI : `pnpm/action-setup`, `pnpm install` à la racine et dans `web/`, puis le build Tauri existant.
  - Dockerfile : remplacer `npm install` par l'installation pnpm (`corepack enable && pnpm install && pnpm --dir web install`).
- [ ] **Step 6 : Mettre à jour la documentation.**
  - `HANDOFF.md` : stack front React, structure `web/`, commandes, fork indépendant de l'upstream (supprimer la section resynchronisation).
  - `README.md` : section développement.
- [ ] **Step 7 : Vérifier.**
  - `pnpm test` : tous les tests passent.
  - `pnpm --dir web build` : succès, sans erreur TypeScript.
  - `cd src-tauri && cargo build` : succès.
  - `pnpm tauri dev` : la fenêtre ouvre le nouveau front sur la base existante (sources, favoris et historique présents).
- [ ] **Step 8 : Commit** — `feat: switch to react frontend and remove angular`.
