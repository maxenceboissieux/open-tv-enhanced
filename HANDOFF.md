# HANDOFF — open-tv-enhanced

> Document de reprise de contexte. À coller / référencer en début de nouvelle session.
> Mis à jour le 2026-11-02, après la bascule vers le front React (branche `feat/react-redesign`).

---

## 1. Qu'est-ce que c'est ?

**open-tv-enhanced** est un **fork personnel** de [Fredolx/open-tv](https://github.com/Fredolx/open-tv) (« **Fred TV** », anciennement Open TV) : un client **IPTV desktop** rapide, open-source (GPL-3.0).

- Remote : `origin` → `git@github.com:maxenceboissieux/open-tv-enhanced.git`
- **Fork indépendant** : plus de resynchronisation prévue avec `Fredolx/open-tv` (pas de remote `upstream`). L'historique initial vient d'upstream (dernier commit : PR #422 « expiry »), tout le reste est propre au fork.
- Correctifs Rust déjà mergés sur `main` (`a59c051`) : suppression des en-têtes HTTP avec leurs chaînes, rollback du refresh Xtream, refus de vider une source M3U vide, restream robuste (headers, port occupé), timeouts HTTP, `refresh_all` limité aux sources actives, IP WAN optionnelle, téléchargements nettoyés en cas d'erreur, EPG tolérant.
- Version de l'app : **2.0.0** (synchronisée dans `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` — y compris le titre de fenêtre `"OpenTV Enhanced (v2.0.0)"`). Penser à bumper les 3 ensemble.

### Fonctionnalités existantes
- Import de sources : **fichier M3U**, **lien M3U**, **Xtream Codes**, + source **Custom** (chaînes créées à la main)
- Lecture via **mpv** externe (pas de lecteur intégré), enregistrement pendant la lecture
- Multi-sources, activation/désactivation par source, refresh (manuel / au démarrage)
- Favoris, historique (« last watched »), masquage de chaînes/groupes, actions en masse (bulk)
- Vues : All / Favorites / Categories / History / Hidden ; filtres par type (live / films / séries)
- Séries Xtream : saisons + épisodes chargés à la demande
- EPG Xtream + notifications de début de programme, catch-up / timeshift (`tv_archive`)
- Chaînes/groupes/sources custom, partage (export/import JSON)
- **Re-stream** local/WAN via ffmpeg (HLS) + mini serveur HTTP warp
- Téléchargement de VOD, gestionnaire de téléchargements
- Affichage de la date d'expiration des comptes Xtream (dernière feature upstream)
- Navigation au clavier / télécommande, tray icon (macOS/Windows)

---

## 2. Stack technique

| Couche | Techno |
|---|---|
| Shell desktop | **Tauri 2** (`tauri 2.9.x`, plugins : dialog, shell, notification, clipboard-manager, single-instance) |
| Backend | **Rust** edition 2024, `rust-version = 1.91.1` — crate `open_tv` / lib `open_tv_lib` |
| DB | **SQLite** via `rusqlite` (bundled) + pool `r2d2` (max 20) + `rusqlite_migration` |
| HTTP | `reqwest`, `tokio` (full), serveur `warp` pour le restream |
| Frontend | **React 19** + Vite 8 + TypeScript, Tailwind v4, shadcn/ui (Radix), TanStack Query, Zustand, react-router, react-hotkeys-hook, sonner — dans `web/` (package pnpm autonome) |
| Dépendances runtime | **mpv**, **ffmpeg**, **yt-dlp** (binaires externes) |
| Tests | Vitest + Testing Library (jsdom) dans `web/` ; tests Rust (`m3u.rs`, `utils.rs`) |

Environnement local constaté (macOS) : rustc 1.93.0, node v26.6.0, pnpm/npm présents, `mpv`/`ffmpeg`/`yt-dlp` installés via Homebrew. `node_modules/` (racine et `web/`) à installer au premier build.

---

## 3. Démarrage rapide

```bash
# Dépendances JS : deux installations explicites (racine = CLI Tauri, web/ = front)
pnpm install
pnpm --dir web install

pnpm dev                 # = tauri dev : Vite sur :1420 (beforeDevCommand) puis fenêtre Tauri
pnpm build               # = tauri build (beforeBuildCommand = pnpm --dir web build)
# macOS universal : pnpm tauri build --target universal-apple-darwin (APPLE_SIGNING_IDENTITY à définir ; ancien script buildMac retiré)

# Tests
pnpm test                          # Vitest du front (pnpm --dir web test --run)
pnpm --dir web build               # tsc --noEmit + vite build
cd src-tauri && cargo test         # Rust
```

Node ≥ 22 recommandé (Vite 8). Le `Dockerfile` et la CI font les deux installs (`--frozen-lockfile`).

### Chemins de données (`src-tauri/src/paths.rs`)
- **DB SQLite** : data dir (macOS : `~/Library/Application Support/io.github.maxenceboissieux.opentv-enhanced/`, Linux : `~/.local/share/opentv-enhanced/`)
- **Logs** : cache dir + `/logs/<YYYY-MM-DD-HH-MM-SS>.log`
- L'app a sa propre identité (`io.github.maxenceboissieux.opentv-enhanced`, binaire installé `opentv-enhanced`). Au premier lancement, elle **copie** la base de Fred TV (`dev.fredol.open-tv`), qu'elle partageait jusque-là ; l'original n'est pas modifié. Une remise à zéro (« nuke ») repart d'une base vide, sans nouvelle copie.

---

## 4. Arborescence

```
.
├── web/                         # Frontend React (pnpm autonome)
│   └── src/
│       ├── api/                 # commands.ts (invoke typés), events.ts, types.ts (miroirs des structs Rust)
│       ├── components/{ui,layout,media}/  # shadcn/ui, AppShell/TopNav, cartes et rangées média
│       ├── features/            # home, browse, actions (menu, play, dialogs), sources (setup, cartes), settings,
│       │                        # custom (chaînes/groupes/import), epg, restream, downloads, startup
│       ├── hooks/               # raccourcis, navigation grille, recherche
│       ├── store/               # Zustand : app-store (réglages, flags), playback, downloads
│       ├── lib/, routes.tsx, test/setup.ts (mocks Tauri)
│       └── ...                  # tests *.test.ts(x) à côté du code
├── src-tauri/                   # Backend Rust / Tauri
│   ├── src/
│   │   ├── main.rs              # entrypoint (appelle open_tv_lib::run)
│   │   ├── lib.rs               # run(), plugins, tray, ~60 #[tauri::command]
│   │   ├── sql.rs               # (1837 l.) schéma, migrations, recherche, bulk, CRUD — le cœur
│   │   ├── xtream.rs            # API Xtream : live/vod/series, épisodes, EPG, timeshift, expiry
│   │   ├── m3u.rs               # parsing M3U (fichier / lien), headers HTTP (#EXTVLCOPT…)
│   │   ├── mpv.rs               # construction des args mpv + lancement/annulation
│   │   ├── restream.rs          # ffmpeg → HLS + serveur warp, IP locales/WAN (api.ipify.org)
│   │   ├── epg.rs               # thread de polling des notifications EPG
│   │   ├── share.rs             # export/import custom channel/group/source
│   │   ├── settings.rs          # clés de réglages (table key/value)
│   │   ├── utils.rs             # refresh, download, max_streams, résolution des binaires
│   │   ├── types.rs             # structs serde partagées avec le front
│   │   ├── log.rs               # simplelog vers fichier
│   │   ├── source_type.rs / media_type.rs / view_type.rs / sort_type.rs / bulk_action_type.rs  # « enums » en const u8
│   │   └── stalker.rs           # ⚠️ fichier VIDE, non déclaré dans lib.rs (portail Stalker jamais implémenté)
│   ├── tauri.conf.json, capabilities/default.json
│   ├── windows/fragments/deps.wxs   # embarque mpv/ffmpeg/yt-dlp dans le MSI
│   └── linux/custom.desktop
├── flatpak/                     # metainfo + .desktop Flathub
├── .github/workflows/           # buildAndUpload.yml (ubuntu-22.04 + windows), buildDocker.yml (GHCR)
├── Dockerfile                   # build .deb Debian trixie puis image runtime
└── README.md                    # README upstream (badges stores, dons, docker…)
```

---

## 5. Architecture & flux clés

### Communication front ↔ back
Le front appelle le back exclusivement via `invoke("<commande>", {...})` (`@tauri-apps/api/core`). Toutes les commandes sont enregistrées dans `generate_handler![...]` de `src-tauri/src/lib.rs:59`. Les erreurs remontent en `String` (`map_err_frontend`). **Ajouter une commande = fonction `#[tauri::command]` dans `lib.rs` + l'ajouter au `generate_handler!` + wrapper dans `web/src/api/commands.ts`.**

Commandes principales (non exhaustif) :
- Sources : `get_m3u8`, `get_m3u8_from_link`, `get_xtream`, `refresh_source`, `refresh_all`, `get_sources`, `get_enabled_sources`, `toggle_source`, `update_source`, `delete_source`, `source_name_exists`, `get_all_expiries`
- Navigation : `search`, `bulk_update`, `get_episodes`, `group_auto_complete`
- Actions chaîne : `play`, `cancel_play`, `favorite_channel`, `unfavorite_channel`, `hide_channel`, `hide_group`, `add_last_watched`, `remove_from_history`, `clear_history`
- Custom : `add_custom_channel`, `edit_custom_channel`, `delete_custom_channel`, `add_custom_group`, `edit_custom_group`, `delete_custom_group`, `add_custom_source`, `share_custom_*`, `import`, `channel_exists`, `group_exists`, `group_not_empty`, `get_custom_channel_extra_data`
- EPG : `get_epg`, `add_epg`, `remove_epg`, `get_epg_ids`, `on_start_check_epg`
- Restream : `start_restream`, `stop_restream`, `watch_self`, `get_network_info`, `share_restream`
- Divers : `get_settings`, `update_settings`, `download`, `abort_download`, `backup_favs`, `restore_favs`, `delete_database`, `is_container`

### État global Rust (`types.rs::AppState`, dans un `tokio::Mutex` managé par Tauri)
- `notify_stop` / `thread_handle` : thread de polling EPG
- `restream_stop_signal`
- `play_stop: HashMap<source_id, IndexMap<url, CancellationToken>>` → gère les lectures en cours et la limite `max_streams` par source

### Base de données
Tables : `sources`, `channels`, `groups`, `settings` (key/value), `channel_http_headers`, `epg`, `seasons`.
- Structure initiale dans `sql.rs::create_structure`, puis **migrations séquentielles** dans `sql.rs::apply_migrations` (vec de `M::up`). **Ne jamais modifier une migration existante : toujours en ajouter une à la fin.**
- Index unique chaînes : `(name, source_id, url, series_id, season_id)`
- Pagination : `PAGE_SIZE = 36` (`sql.rs:22`), `Filters.page` commence à 1.
- Un refresh de source fait un `wipe` puis réinsère, en **préservant** favoris/hidden/last_watched via `get_preserve` / `restore_preserve`.

### « Enums » partagés (const `u8` côté Rust, `enum` TS côté front — à garder synchronisés)
- `source_type` : 0 M3U, 1 M3U_LINK, 2 XTREAM, 3 CUSTOM
- `media_type` : 0 LIVESTREAM, 1 MOVIE, 2 SERIE, 3 GROUP, 4 SEASON
- `view_type` / `ViewMode` : All, Favorites, Categories, History, Hidden
- `bulk_action_type` : 0 HIDE, 1 UNHIDE, 2 FAVORITE, 3 UNFAVORITE

### Lecture (play)
`features/actions/use-play.ts` → `invoke("play")` → `mpv.rs::play` : récupère la source, applique `max_streams`, construit les args (cache, record, volume, headers HTTP / user-agent, hwdec, gpu-next, mpvParams utilisateur parsés via `shell-words`/`winsplit`), lance mpv en `tokio::process`, annulable via `CancellationToken`. Résolution des binaires : `utils::get_bin` (Windows : dossier deps embarqué ; macOS : `find_macos_bin` cherche Homebrew/MacPorts car l'app GUI n'a pas le PATH du shell).

### Réglages (`settings.rs`)
Clés : `mpvParams`, `useStreamingCaching`, `recordingPath`, `defaultView`, `volume`, `refreshOnStart`, `restreamPort`, `enableTrayIcon` (forcé `false` sur Linux), `zoom`, `defaultSort`, `enableHWDEC`, `alwaysAskSave`, `enableGPU`, `preferredVersion`. Ajouter un réglage = const + `get_settings` + `update_settings` + struct `Settings` (`types.rs`) + type dans `web/src/api/types.ts` + UI `features/settings/SettingsPage.tsx`.

### Regroupement des versions
Les fournisseurs publient un même film/série plusieurs fois (VF, VOSTFR, 4K...). Les grilles Films et Séries (onglet « Tout ») et les pages de catégorie qui ne listent que des films et/ou des séries affichent une carte par titre avec un badge du nombre de versions.
- **Colonnes `channels`** (migration ajoutée en fin de liste) : `tmdb` (id TMDB du fournisseur, null ou 0 = jamais regroupé), `title` (titre nettoyé, `versions::clean_title`), `lang` (étiquette VF / VOSTFR / VO EN / MULTI-ST / MULTI / VOST / code pays / `?`, `versions::lang_label`, déduite du nom puis du préfixe de catégorie), `uhd` (`versions::is_uhd`). Remplies par `sql::insert_channel` pour les types film et série uniquement ; index `(source_id, media_type, tmdb)` et `index_channels_sort (media_type, COALESCE(title, name))` pour le tri A→Z.
- **Mode `group_versions`** (`Filters.group_versions`, `sql::search_grouped`) : une ligne par `(source_id, media_type, tmdb)`, la ligne affichée est la première version visible dans l'ordre fournisseur (plus petit id) ; les filtres s'appliquent avant le groupement, tri et pagination après. La requête de page parcourt les représentants dans l'ordre voulu et s'arrête à la page ; nombre de versions, favori et `has_preferred` sont ensuite calculés pour les seuls titres de la page. Benchmark ignoré `sql::tests::grouped_search_real_size_benchmark` (`OTV_VOD=... OTV_SERIES=...`, base jetable sous /tmp). Actif seulement pour les types 1 et 2, vue All (onglet « Tout » ou page de catégorie), hors `series_id`. Jamais sur Accueil, recherche globale, Ma liste. `Channel.versions` et `Channel.has_preferred` sont renseignés.
- **Commandes** : `get_versions(filters, tmdb)` (versions visibles d'un titre) et `get_version_info(channel)` (infos techniques du fournisseur : résolution, codecs, année ; `get_vod_info` / `get_series_info`, cache de session par élément fournisseur — source, type, `stream_id` du film ou id de série — et non par id de chaîne, réutilisé après un rafraîchissement ; échecs non mis en cache). Le front limite à 4 requêtes simultanées, uniquement pour les lignes affichées. `hide_channels(ids)` masque plusieurs versions.
- **Réglage `preferredVersion`** (`"VO"`, `"VF"` ou vide) : « VO » est satisfait par VOSTFR, MULTI-ST, VO EN ; « VF » par VF (`versions::satisfies`). Il ne sert qu'à signaler (`has_preferred`) ; aucune version n'est présélectionnée.
- **Activation** : les colonnes ne sont remplies qu'au (re)import. Une base existante n'est donc regroupée qu'**après le rafraîchissement d'une source Xtream** (le tmdb vient de `get_vod_streams` / `get_series`) ; M3U et Custom n'ont pas de tmdb.
- **Vérification sur données réelles** : test ignoré `versions::tests::real_lists_labels` (`OTV_SERIES=... OTV_VOD=... cargo test --lib real_lists_labels -- --ignored --nocapture`) sur les listes brutes du fournisseur ; sans catégorie, seuls les marqueurs du nom comptent (environ 48 % de `?` sur les séries, 31,5 % sur les films).

### Raccourcis clavier (`web/src/hooks/use-shortcuts.ts`)
`Ctrl/Cmd+F` recherche · `Ctrl+A` All · `Ctrl+S` Categories · `Ctrl+D` History · `Ctrl+R` Favorites · `Ctrl+Q/W/E` toggle live/films/séries · flèches = navigation entre tuiles. Échap/Retour arrière = retour (`hooks/use-back-key.ts`), F1 = aide (`ShortcutsDialog`).

---

## 6. CI / Distribution
- `buildAndUpload.yml` : déclenché sur **tout push** et PR vers main ; matrice `ubuntu-22.04` + `windows-latest` (Node 22, pnpm via `pnpm/action-setup`). Windows télécharge mpv (nightly), ffmpeg (BtbN), yt-dlp pour les embarquer dans le MSI. Upload MSI / DEB / RPM (+ étapes DMG présentes).
- `buildDocker.yml` : build & push vers **GHCR** (`ghcr.io/fredolx/open-tv` upstream). Déclenchement manuel uniquement : le fork ne peut pas publier sous ce nom, tags à adapter avant de le réactiver.
- Flatpak (`flatpak/`), AUR, stores Microsoft/Apple/Google : tout est lié à l'upstream.

⚠️ Sur le fork, les workflows tourneront sur les pushes de `maxenceboissieux/open-tv-enhanced` : vérifier secrets / noms d'images avant d'activer Actions.

---

## 7. Points d'attention / dette repérée
1. `src-tauri/src/stalker.rs` vide et non référencé — piste naturelle pour un « enhancement » (support portail Stalker/MAC) ou à supprimer.
2. Gestionnaire unique : pnpm (lockfiles racine et `web/`).
3. Tests front : Vitest couvre les features principales ; peu de tests Rust (`m3u.rs`, `utils.rs`).
4. Bundle JS > 500 kB (pas de code-splitting pour l'instant).
5. Signature macOS, image Docker, Flatpak, README : tous pointent encore vers l'upstream.
6. `security.csp = null` dans `tauri.conf.json`.
7. `Filters.page` est un `u8` → limite à 255 pages × 36 = 9180 résultats paginables.
8. Fichier `sql.rs` monolithique (~1800 lignes) : la plupart des requêtes y sont construites à la main (placeholders dynamiques, LIKE / keywords).

---

## 8. Conventions de code
- Prettier (`.prettierrc.json`), `.editorconfig` présents.
- Rust : fonctions `Result<T>` (`anyhow`) dans les modules, conversion en `Result<T, String>` uniquement dans `lib.rs`. Transactions via `sql::do_tx`.
- TS : appels `invoke` centralisés dans `web/src/api/commands.ts`, données serveur via TanStack Query, état global via Zustand, toasts via sonner, erreurs via `ErrorDialog`. Tests à côté du code.
- Commits upstream courts, en anglais, minuscules (« add copyurl », « fix mpv params »), merge via PR.

---

## 9. État actuel & prochaines étapes
- **État** : front Angular supprimé, front React (`web/`) par défaut dans Tauri (`pnpm dev` / `pnpm build`). Vérification visuelle finale à faire par l'utilisateur sur sa base existante.
- **À faire** : adapter workflows Docker/GHCR et signature macOS, `stalker.rs` vide à implémenter ou supprimer.

---

## 10. Prompt de reprise conseillé
> « Je travaille sur `open-tv-enhanced`, fork Tauri 2 + React 19 (`web/`) + Rust/SQLite de Fred TV (client IPTV). Lis `HANDOFF.md` à la racine pour le contexte complet, puis [objectif de la session]. »
