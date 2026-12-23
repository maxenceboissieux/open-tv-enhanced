import { MediaType, ViewType, type Channel } from "@/api/types";

export type ActionId =
  | "removeFromHistory"
  | "favorite"
  | "unfavorite"
  | "hide"
  | "unhide"
  | "record"
  | "download"
  | "cancelDownload"
  | "epg"
  | "edit"
  | "share"
  | "restream"
  | "copyUrl"
  | "delete";

export interface ActionContext {
  view: ViewType;
  isCustom: boolean;
  isXtream: boolean;
  isDownloading: boolean;
}

export const ACTION_LABELS: Record<ActionId, string> = {
  removeFromHistory: "Retirer de l'historique",
  favorite: "Ajouter à ma liste",
  unfavorite: "Retirer de ma liste",
  hide: "Masquer",
  unhide: "Afficher",
  record: "Enregistrer",
  download: "Télécharger",
  cancelDownload: "Annuler le téléchargement",
  epg: "Programme TV",
  edit: "Modifier",
  share: "Partager",
  restream: "Restream",
  copyUrl: "Copier l'URL",
  delete: "Supprimer",
};

export function getAvailableActions(channel: Channel, ctx: ActionContext): ActionId[] {
  const type = channel.media_type;
  const isGroup = type === MediaType.Group;
  const isSeason = type === MediaType.Season;
  const isLive = type === MediaType.Livestream;
  const isMovie = type === MediaType.Movie;
  const history = ctx.view === ViewType.History;
  const out: ActionId[] = [];
  if (history) out.push("removeFromHistory");
  if (!isGroup && !isSeason && !history) out.push(channel.favorite ? "unfavorite" : "favorite");
  if (!ctx.isCustom && !history) out.push(channel.hidden ? "unhide" : "hide");
  if (isLive) out.push("record");
  if (isMovie) out.push(ctx.isDownloading ? "cancelDownload" : "download");
  if (isLive && !ctx.isCustom && ctx.isXtream) out.push("epg");
  if (ctx.isCustom) out.push("edit", "share");
  if (isLive) out.push("restream");
  if (!isGroup && !isSeason) out.push("copyUrl");
  if (ctx.isCustom) out.push("delete");
  return out;
}
