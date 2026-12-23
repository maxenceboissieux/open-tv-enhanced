import { invoke } from "@tauri-apps/api/core";
import type {
  BulkAction,
  Channel,
  CountryCount,
  CustomChannel,
  CustomChannelExtraData,
  EPG,
  EPGNotify,
  Featured,
  Filters,
  Group,
  IdName,
  NetworkInfo,
  Settings,
  Source,
  SportsBoard,
  VersionInfo,
} from "./types";

export const api = {
  search: (filters: Filters) => invoke<Channel[]>("search", { filters }),
  getVersions: (filters: Filters, tmdb: number) =>
    invoke<Channel[]>("get_versions", { filters, tmdb }),
  getVersionInfo: (channel: Channel) => invoke<VersionInfo>("get_version_info", { channel }),
  featured: (filters: Filters) => invoke<Featured[] | null>("featured", { filters }),
  trending: (filters: Filters) => invoke<Channel[] | null>("trending", { filters }),
  sportsEvents: (sourceIds: number[], country: string | null) =>
    invoke<SportsBoard>("sports_events", { sourceIds, country }),
  resolvePoster: (channelId: number) => invoke<string | null>("resolve_poster", { channelId }),
  bulkUpdate: (filters: Filters, action: BulkAction) =>
    invoke<void>("bulk_update", { filters, action }),
  getCountries: (sourceIds: number[], mediaTypes: number[]) =>
    invoke<CountryCount[]>("get_countries", { sourceIds, mediaTypes }),

  getSettings: () => invoke<Settings>("get_settings", {}),
  updateSettings: (settings: Settings) => invoke<void>("update_settings", { settings }),

  getSources: () => invoke<Source[]>("get_sources", {}),
  getEnabledSources: () => invoke<Source[]>("get_enabled_sources", {}),
  addM3uFile: (source: Source) => invoke<void>("get_m3u8", { source }),
  addM3uLink: (source: Source) => invoke<void>("get_m3u8_from_link", { source }),
  addXtream: (source: Source) => invoke<void>("get_xtream", { source }),
  addCustomSource: (name: string) => invoke<void>("add_custom_source", { name }),
  refreshSource: (source: Source) => invoke<void>("refresh_source", { source }),
  refreshAll: () => invoke<void>("refresh_all", {}),
  updateSource: (source: Source) => invoke<void>("update_source", { source }),
  deleteSource: (id: number) => invoke<void>("delete_source", { id }),
  toggleSource: (sourceId: number, value: boolean) =>
    invoke<void>("toggle_source", { value, sourceId }),
  sourceNameExists: (name: string) => invoke<boolean>("source_name_exists", { name }),
  getAllExpiries: () => invoke<Record<number, number>>("get_all_expiries", {}),

  play: (channel: Channel, record: boolean, recordPath?: string) =>
    invoke<void>("play", { channel, record, recordPath }),
  cancelPlay: (sourceId: number, channelId: number) =>
    invoke<void>("cancel_play", { sourceId, channelId }),
  getEpisodes: (channel: Channel) => invoke<void>("get_episodes", { channel }),

  favorite: (channelId: number) => invoke<void>("favorite_channel", { channelId }),
  unfavorite: (channelId: number) => invoke<void>("unfavorite_channel", { channelId }),
  hideChannel: (id: number, hidden: boolean) => invoke<void>("hide_channel", { id, hidden }),
  hideChannels: (ids: number[]) => invoke<void>("hide_channels", { ids }),
  hideGroup: (id: number, hidden: boolean) => invoke<void>("hide_group", { id, hidden }),
  addLastWatched: (id: number) => invoke<void>("add_last_watched", { id }),
  removeFromHistory: (id: number) => invoke<void>("remove_from_history", { id }),
  clearHistory: () => invoke<void>("clear_history", {}),

  addCustomChannel: (channel: CustomChannel) =>
    invoke<void>("add_custom_channel", { channel }),
  editCustomChannel: (channel: CustomChannel) =>
    invoke<void>("edit_custom_channel", { channel }),
  deleteCustomChannel: (id: number) => invoke<void>("delete_custom_channel", { id }),
  getCustomChannelExtraData: (id: number, groupId: number | null) =>
    invoke<CustomChannelExtraData>("get_custom_channel_extra_data", { id, groupId }),
  channelExists: (name: string, url: string, sourceId: number) =>
    invoke<boolean>("channel_exists", { name, url, sourceId }),

  addCustomGroup: (group: Group) => invoke<void>("add_custom_group", { group }),
  editCustomGroup: (group: Group) => invoke<void>("edit_custom_group", { group }),
  deleteCustomGroup: (id: number, newId: number | null, doChannelsUpdate: boolean) =>
    invoke<void>("delete_custom_group", { id, newId, doChannelsUpdate }),
  groupNotEmpty: (id: number) => invoke<boolean>("group_not_empty", { id }),
  groupExists: (name: string, sourceId: number) =>
    invoke<boolean>("group_exists", { name, sourceId }),
  groupAutoComplete: (query: string | null, sourceId: number) =>
    invoke<IdName[]>("group_auto_complete", { query, sourceId }),

  shareCustomChannel: (channel: Channel, path: string) =>
    invoke<void>("share_custom_channel", { channel, path }),
  // Rust side takes the group as a Channel (media_type Group).
  shareCustomGroup: (group: Channel, path: string) =>
    invoke<void>("share_custom_group", { group, path }),
  shareCustomSource: (source: Source, path: string) =>
    invoke<void>("share_custom_source", { source, path }),
  importFile: (path: string, sourceId?: number, nameOverride?: string) =>
    invoke<void>("import", { path, sourceId, nameOverride }),

  getEpg: (channel: Channel) => invoke<EPG[]>("get_epg", { channel }),
  getEpgIds: () => invoke<string[]>("get_epg_ids", {}),
  addEpg: (epg: EPGNotify) => invoke<void>("add_epg", { epg }),
  removeEpg: (epgId: string) => invoke<void>("remove_epg", { epgId }),
  backfillLogos: () => invoke<number>("backfill_logos", {}),
  onStartCheckEpg: () => invoke<void>("on_start_check_epg", {}),

  download: (downloadId: string, channel: Channel, path?: string) =>
    invoke<void>("download", { downloadId, channel, path }),
  abortDownload: (sourceId: number, downloadId: string) =>
    invoke<void>("abort_download", { sourceId, downloadId }),

  startRestream: (channel: Channel, port: number) =>
    invoke<void>("start_restream", { channel, port }),
  stopRestream: () => invoke<void>("stop_restream", {}),
  watchSelf: (port: number) => invoke<void>("watch_self", { port }),
  getNetworkInfo: () => invoke<NetworkInfo>("get_network_info", {}),
  shareRestream: (address: string, channel: Channel, path: string) =>
    invoke<void>("share_restream", { address, channel, path }),

  backupFavs: (id: number, path: string) => invoke<void>("backup_favs", { id, path }),
  restoreFavs: (id: number, path: string) => invoke<void>("restore_favs", { id, path }),

  deleteDatabase: () => invoke<void>("delete_database", {}),
  isContainer: () => invoke<boolean>("is_container", {}),
};
