// Mirrors src-tauri/src/types.rs (snake_case field names, Option<T> -> T | null).
// Fields with `skip_serializing_if` may be absent and are marked optional.

export enum SourceType {
  M3U = 0,
  M3ULink = 1,
  Xtream = 2,
  Custom = 3,
}

export enum MediaType {
  Livestream = 0,
  Movie = 1,
  Serie = 2,
  Group = 3,
  Season = 4,
}

export enum ViewType {
  All = 0,
  Favorites = 1,
  Categories = 2,
  History = 3,
  Hidden = 4,
}

export enum SortType {
  AlphabeticalAsc = 0,
  AlphabeticalDesc = 1,
  Provider = 2,
}

export enum BulkAction {
  Hide = 0,
  Unhide = 1,
  Favorite = 2,
  Unfavorite = 3,
}

export const PAGE_SIZE = 36;

export interface Channel {
  id?: number | null;
  name: string;
  url: string | null;
  group: string | null;
  image: string | null;
  media_type: number;
  source_id?: number | null;
  series_id?: number | null;
  group_id?: number | null;
  favorite: boolean;
  stream_id?: number | null;
  tv_archive?: boolean | null;
  season_id?: number | null;
  episode_num?: number | null;
  hidden: boolean | null;
  logo?: string | null;
  tmdb?: number | null;
  title?: string | null;
  lang?: string | null;
  uhd?: boolean | null;
  versions?: number | null;
  has_preferred?: boolean | null;
  /** Client-only: set when removed from history while cached pages stay intact. Never produced by the backend. */
  _removedFromHistory?: true;
}

export interface Source {
  id?: number | null;
  name: string;
  url?: string | null;
  url_origin?: string | null;
  username?: string | null;
  password?: string | null;
  source_type: number;
  use_tvg_id: boolean | null;
  enabled: boolean;
  user_agent: string | null;
  max_streams: number | null;
  stream_user_agent: string | null;
  last_updated?: number | null;
}

export interface Settings {
  recording_path: string | null;
  mpv_params: string | null;
  use_stream_caching: boolean | null;
  default_view: number | null;
  volume: number | null;
  refresh_on_start: boolean | null;
  restream_port: number | null;
  enable_tray_icon: boolean | null;
  zoom: number | null;
  default_sort: number | null;
  preferred_version: string | null;
  /** Country code applied by default on the live/movies/series pages */
  default_country?: string | null;
  /** TMDB v3 key or v4 read token, for missing posters */
  tmdb_api_key?: string | null;
  enable_hwdec: boolean | null;
  always_ask_save: boolean | null;
  enable_gpu: boolean | null;
}

export interface Filters {
  query: string | null;
  source_ids: number[];
  media_types: number[] | null;
  view_type: number;
  page: number;
  series_id: number | null;
  group_id: number | null;
  use_keywords: boolean;
  sort: number;
  season: number | null;
  /** Category prefix code (FR, US…), live/movies/series pages only */
  country?: string | null;
  /** Movies/series "all" grid: one card per title, versions counted */
  group_versions?: boolean;
  /** "VO" or "VF": flags groups holding a version in that language */
  preferred_version?: string | null;
  /** Only these titles (TMDB ids) */
  tmdb_ids?: number[] | null;
}

/** A football match of the coming hours and the channel airing it, when one was found */
export interface SportEvent {
  id: string;
  home: string;
  away: string;
  home_logo: string | null;
  away_logo: string | null;
  /** Set while the match runs */
  home_score: number | null;
  away_score: number | null;
  competition: string;
  /** Kick-off, unix seconds */
  start: number;
  live: boolean;
  status_text: string | null;
  channel: Channel | null;
}

export interface SportsBoard {
  events: SportEvent[];
  /** Guides are still being read: channels may be missing, ask again shortly */
  pending: boolean;
  /** Nothing in the coming hours: these are the next matches, days away */
  upcoming: boolean;
}

/** A trending title of the catalogue with what the billboard shows of it */
export interface Featured {
  channel: Channel;
  /** Position among the featured titles, from 1 */
  rank: number;
  backdrop: string | null;
  logo: string | null;
  overview: string | null;
  rating: number | null;
  year: string | null;
  genres: string[];
}

export interface CountryCount {
  code: string;
  /** Visible categories */
  count: number;
  /** Channels the "all" grid shows */
  channels: number;
}

export interface ChannelHttpHeaders {
  id?: number | null;
  channel_id?: number | null;
  referrer: string | null;
  user_agent: string | null;
  http_origin: string | null;
  ignore_ssl: boolean | null;
}

export interface CustomChannel {
  data: Channel;
  headers?: ChannelHttpHeaders | null;
}

export interface Group {
  id?: number | null;
  name: string;
  image: string | null;
  source_id?: number | null;
  hidden: boolean | null;
}

export interface IdName {
  id: number;
  name: string;
}

export interface CustomChannelExtraData {
  headers: ChannelHttpHeaders | null;
  group: Group | null;
}

export interface VersionInfo {
  width: number | null;
  height: number | null;
  video_codec: string | null;
  audio_codec: string | null;
  audio_channels: number | null;
  year: string | null;
  genre: string | null;
  rating: number | null;
}

export interface EPG {
  epg_id: string;
  title: string;
  description: string;
  start_time: string;
  start_timestamp: number;
  end_time: string;
  timeshift_url: string | null;
  has_archive: boolean;
  now_playing: boolean;
}

export interface EPGNotify {
  epg_id: string;
  title: string;
  start_timestamp: number;
  channel_name: string;
}

export interface NetworkInfo {
  port: number;
  local_ips: string[];
  wan_ip: string | null;
}
