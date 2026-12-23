# Logos propres pour les chaînes live — conception

> Date : 2026-11-02 · Projet : open-tv-enhanced · Statut : en attente d'approbation

## 1. Intention

Beaucoup de logos de chaînes live fournis par la source IPTV de l'utilisateur sont **déformés à la source**. Exemple : le fournisseur sert des carrés 96×96 dans lesquels des logos larges ou hauts ont été étirés (`…/stalker_portal/misc/logos/320/14536.png` pour CANAL+ FOOT). L'app les affiche fidèlement (`object-contain`), mais ils paraissent « écrasés ». La nouvelle interface (spec `2026-11-02-react-frontend-redesign-design.md`) met les logos en avant, donc ce défaut se voit beaucoup.

On remplace ces logos par de **vrais logos propres**, trouvés en reconnaissant le nom de la chaîne dans une base publique de chaînes TV.

## 2. Objectifs

1. Afficher un logo propre pour les chaînes live reconnues, en priorité les **chaînes françaises** (l'usage principal : Canal+, beIN, RMC, TF1, France TV, M6, Ligue 1+…).
2. Fonctionner sans action de l'utilisateur. Les sources existantes reçoivent les nouveaux logos à leur prochain rafraîchissement, et les nouvelles sources dès l'import.
3. Garder un affichage instantané, y compris avec des dizaines de milliers de chaînes. La reconnaissance se fait à l'import, pas à l'affichage.

## 3. Hors périmètre

- Correction manuelle d'un logo par l'utilisateur. *(Choix de l'utilisateur : « pas important ».)*
- Films, séries, épisodes et catégories : seules les chaînes live (`media_type = 0`) sont concernées.
- Métadonnées autres que le logo (EPG, descriptions…).
- Sources TMDB ou d'autres bases de logos que celle du §5.

## 4. Anti-objectifs

- Ralentir l'affichage ou la navigation. Aucun appel réseau, aucune reconnaissance coûteuse au rendu d'une tuile.
- Faire échouer ou ralentir nettement un import ou un rafraîchissement de source parce que la base de logos est injoignable. L'import doit réussir même hors ligne.
- Perdre le logo du fournisseur : il reste le repli quand aucune correspondance n'est trouvée ou que le logo propre ne charge pas.
- Télécharger la base de logos à chaque rafraîchissement.

## 5. Décisions

**Prises par l'utilisateur :**
- **Tolérance aux erreurs :** quand l'app hésite, elle prend **le logo le plus probable**, même au risque qu'il soit faux. Mieux vaut un logo propre parfois faux qu'un logo écrasé.
- **Pas de correction manuelle.**

**Mes choix :**
- **Source : l'API publique iptv-org** (`https://iptv-org.github.io/api/channels.json` et `https://iptv-org.github.io/api/logos.json`).
  - Vérifié le 2026-11-02 : environ 31 700 chaînes, dont 598 françaises, et environ 35 600 logos. Les deux fichiers pèsent environ 8 Mo et 6 Mo.
  - Champs utiles :
    - dans `channels` : `id`, `name`, `alt_names`, `country`, `closed`, `replaced_by` ;
    - dans `logos` : `channel`, `feed`, `in_use`, `width`, `height`, `format`, `url`.
  - Exemples vérifiés :
    - « Canal+ Foot » correspond à `CanalPlusFoot.fr` (logo Wikimedia) ;
    - « RMC Sport 1 » correspond à `RMCSport1.fr` ;
    - « TF1 » correspond à `TF1.fr`.
  - Certaines chaînes récentes, comme « Ligue 1+ », n'y sont pas. Elles gardent le logo du fournisseur.
- **Où se fait la reconnaissance : côté Rust, pendant l'import ou le rafraîchissement** d'une source M3U, lien M3U ou Xtream. Le logo trouvé est **enregistré en base**. La table `channels` reçoit une nouvelle colonne via une **nouvelle migration** (ne jamais modifier les migrations existantes). Le front lit ce champ et l'affiche en priorité.
- **Cache de la base iptv-org** :
  - téléchargée puis enregistrée dans le dossier de cache de l'app ;
  - réutilisée tant qu'elle a moins de **7 jours** ;
  - téléchargée en arrière-plan dès le premier import ou rafraîchissement où elle manque ou est périmée ;
  - si le téléchargement échoue, le cache existant est utilisé même périmé. Sans cache, l'import se fait sans nouveaux logos.
- **Reconnaissance des noms** :
  1. **Nettoyage** :
     - retirer les préfixes de catégorie ou de pays du fournisseur (`VIP:`, `FR:`, `|FR|`, `[FR]`, `24/7:`…) ;
     - retirer les marqueurs de qualité ou de flux (HD, FHD, UHD, 4K, SD, HEVC, H265, RAW, les exposants Unicode comme `ᴿᴬᵂ`, `ᴴᴰ`, `ⱽᴵᴾ`, et `BE` utilisé comme marqueur…) ;
     - normaliser la casse, les accents, la ponctuation et les espaces ;
     - normaliser « + » et « plus » de la même façon des deux côtés.
  2. **Comparaison** : le nom nettoyé est comparé au `name` et aux `alt_names` de chaque chaîne iptv-org, nettoyés de la même façon.
     - Les correspondances exactes passent en premier, puis les approximatives.
     - En cas d'égalité, les chaînes françaises passent en priorité (FR, puis BE, CH, LU, MC, CA), puis les chaînes non fermées (`closed` vide).
  3. **Logo retenu pour la chaîne iptv-org** : priorité aux logos `in_use`, sans `feed` (logo principal de la chaîne), PNG ou SVG, et de la plus grande taille.
  4. Le seuil de l'approximatif est permissif, conformément au choix de l'utilisateur. Mais un nom nettoyé vide ou très court (moins de 2 caractères) ne déclenche jamais de correspondance.
- **Affichage côté front** : la tuile live affiche le logo propre s'il existe. S'il échoue à charger, elle retombe sur le logo du fournisseur, puis sur le placeholder actuel (initiales et dégradé).

## 5 bis. Précisions issues de la relecture (mes choix)

- **Premier import sans cache.** Si la base iptv-org est absente du cache, l'import la télécharge d'abord, de façon **bloquante mais bornée à 30 secondes** au total. En cas d'échec ou de dépassement, l'import continue sans nouveaux logos, et la passe de rattrapage ci-dessous complétera plus tard.
- **Passe de rattrapage pour les chaînes déjà en base.** Une commande de reconnaissance « hors ligne » relit les chaînes live de la base sans interroger le fournisseur, et leur attribue un logo. Elle est lancée en arrière-plan au démarrage de l'app :
  - elle ne traite que les chaînes jamais examinées : colonne `NULL` ;
  - une chaîne examinée sans correspondance reçoit une valeur « aucune correspondance » (par exemple une chaîne vide) pour ne pas être recalculée à chaque démarrage ;
  - une fois la passe terminée, l'accueil et les grilles sont rafraîchis (invalidation de `["home"]` et `["search"]`, ou un événement Tauri écouté par le front).
  
  Les sources existantes reçoivent donc leurs logos dès le premier lancement de la nouvelle version, sans rafraîchissement manuel. Les imports et rafraîchissements recalculent toujours le logo de leurs chaînes.
- **Où le logo propre s'affiche.** Partout où l'image d'une chaîne live est rendue : `LiveTile`, la bannière `Hero` quand la chaîne mise en avant est live, et les autres cartes ou rangées. On passe par une seule fonction utilitaire côté front, qui choisit l'URL à afficher pour une chaîne avec l'ordre de repli du §5.
- **Classement des correspondances**, du meilleur au moins bon :
  1. exacte et française ou francophone (FR, BE, CH, LU, MC, CA) ;
  2. exacte, autre pays ;
  3. approximative et française ou francophone ;
  4. approximative, autre pays.
  
  À rang égal, la chaîne non fermée passe en premier, puis la meilleure similarité.
- **Le logo propre remplace toujours celui du fournisseur** quand une correspondance existe, même si le logo du fournisseur était correct. C'est cohérent avec le choix de l'utilisateur de prendre le logo le plus probable.
- **Hébergement des images.** Les logos sont chargés directement depuis leurs hôtes (imgur, Wikimedia…). La CSP de Tauri est `null` (`src-tauri/tauri.conf.json`), donc aucun hôte n'est bloqué, et le chargement paresseux avec repli sur erreur existe déjà dans `MediaImage`. Le cache de la base iptv-org va dans le dossier de cache de l'app (`ProjectDirs::cache_dir`, déjà utilisé par `m3u.rs` et `restream.rs`).

## 6. Contraintes

- **Migration de base :** ajoutée en fin de `apply_migrations` (`src-tauri/src/sql.rs`), jamais en modifiant une migration existante.
- **Préservation lors du rafraîchissement :** le mécanisme de rafraîchissement (`wipe` puis réinsertion avec `get_preserve`/`restore_preserve`) ne doit rien perdre. Le logo est recalculé à chaque import, il n'a pas besoin d'être préservé.
- **Client HTTP :** utiliser le client avec délais d'expiration existant, `utils::http_client_builder()`.
- **Performance :** la reconnaissance d'une source de 50 000 chaînes ne doit pas ajouter plus de quelques secondes à l'import. Il faut donc un index pré-calculé (noms nettoyés vers chaînes iptv-org) construit une fois par import, et pas une comparaison de chaque nom avec chaque entrée.
- **Tests :** tests Rust unitaires sur le nettoyage et la reconnaissance, avec au minimum les cas réels du §7. Ils ne doivent pas appeler le réseau ni toucher la base de l'utilisateur. Tests front sur l'ordre de repli de l'image.
- **Compatibilité :** le front React existant (`web/`) et les types partagés (`web/src/api/types.ts` ↔ `src-tauri/src/types.rs`) restent synchronisés.

## 7. Cas réels de référence (base de l'utilisateur)

| Nom fournisseur | Attendu |
|---|---|
| `VIP: CANAL+ FOOT ᴿᴬᵂ` | Canal+ Foot (`CanalPlusFoot.fr`) |
| `FR: CANAL+ FOOT HEVC` | Canal+ Foot (`CanalPlusFoot.fr`) |
| `VIP: RMC SPORT 1 ᴿᴬᵂ` / `FR: RMC SPORT 1 HEVC` / `VIP: RMC SPORT 1 ᴴᴰ` | RMC Sport 1 (`RMCSport1.fr`) |
| `CANAL+ ᴴᴰ` | Canal+ (chaîne française) |
| `24/7: TED LASSO` | pas de chaîne iptv-org pertinente : logo du fournisseur conservé (ne pas forcer une correspondance absurde quand aucun nom n'est proche) |
| `LIGUE1+ ᴮᴱ 2 ᴿᴬᵂ` | absente d'iptv-org : logo du fournisseur conservé, sauf si une entrée proche existe |

## 8. Ce qui est laissé au constructeur

- L'algorithme exact de similarité approximative (distance d'édition, tokens, trigrammes…) et le seuil, dans le respect du §5 et des cas du §7.
- Le nom de la nouvelle colonne, et le partage du code entre M3U et Xtream.
- La structure du cache sur disque (JSON brut ou index pré-calculé sérialisé).
- Le choix d'une crate Rust de similarité, si elle est légère et maintenue, ou d'une implémentation maison.
