import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { api } from "@/api/commands";
import type { Channel, Filters, VersionInfo, ViewType } from "@/api/types";
import { MediaImage } from "@/components/media/MediaImage";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ChannelActionMenu } from "@/features/actions/ChannelActionMenu";
import type { ActionId } from "@/features/actions/channel-actions";
import { useActivateChannel } from "@/features/browse/use-activate-channel";
import { useGridNavigation } from "@/hooks/use-grid-navigation";
import { channelImages } from "@/lib/channel-image";
import { cleanDisplayName } from "@/lib/display";
import { cn } from "@/lib/utils";
import { orderVersions, qualityLabel, techLabel, versionFilters } from "./version-order";
import { useVersionInfo } from "./use-version-info";

interface VersionPickerProps {
  open: boolean;
  /** Grouped card the picker was opened from */
  card: Channel;
  /** Filters of the grid, so the list matches the card's count */
  filters: Omit<Filters, "page">;
  onClose: () => void;
}

/** Actions that change which versions are listed, or their state in the grid. */
const LIST_CHANGES: ActionId[] = ["hide", "unhide", "favorite", "unfavorite"];

function langClass(lang: string): string {
  if (lang === "VF") return "bg-[#1d4ed8]";
  if (lang.startsWith("VOST")) return "bg-[#7c3aed]";
  if (lang === "MULTI-ST") return "bg-[#0f766e]";
  return "bg-[#3f3f46]";
}

// Category prefix as the backend reads it (`|FR| x`, `[UK] x`, `FR: x`, `FR - x`)
const PREFIX_RE = /^\s*(?:[|┃]\s*([A-Za-z0-9]{2,4})\s*[|┃]|\[\s*([A-Za-z0-9]{2,4})\s*\]|([A-Z]{2,3})\s*(?::|[|┃]|-(?=\s)))\s*/;

/** "FR · Apple TV+" from "|FR| Apple TV+"; the name as is when it carries no prefix. */
function categoryLabel(group: string | null | undefined): string | null {
  if (!group) return null;
  const m = PREFIX_RE.exec(group);
  const code = m?.slice(1).find(Boolean)?.toUpperCase();
  const rest = m ? group.slice(m[0].length).trim() : group.trim();
  if (!code) return rest || null;
  return rest ? `${code} · ${rest}` : code;
}

function headerMeta(info: VersionInfo | undefined, count: number): string {
  const parts = [info?.year, info?.genre, info?.rating ? `★ ${info.rating}` : null, `${count} versions`];
  return parts.filter(Boolean).join(" · ");
}

interface RowProps {
  version: Channel;
  info: VersionInfo | undefined;
  view: ViewType;
  onActivate: () => void;
  onDone: (id: ActionId) => void;
}

function VersionRow({ version, info, view, onActivate, onDone }: RowProps) {
  const lang = version.lang || "?";
  const loading = info === undefined;
  const quality = qualityLabel(version, info);
  const tech = techLabel(info);
  const category = categoryLabel(version.group);
  return (
    <ChannelActionMenu channel={version} view={view} onDone={onDone}>
      {(menu) => (
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="version-row"
            data-nav-item=""
            onClick={onActivate}
            className="grid min-w-0 flex-1 grid-cols-[88px_64px_1fr_auto] items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-left text-xs outline-none hover:bg-zinc-800 focus-visible:border-white focus-visible:bg-zinc-800"
          >
            <span className={cn("truncate rounded px-1.5 py-0.5 text-center text-[11px] font-extrabold text-white", langClass(lang))}>
              {lang === "?" ? "Langue inconnue" : lang}
            </span>
            {quality ? (
              <span className={cn("font-bold", quality === "4K" && "text-yellow-400")}>{quality}</span>
            ) : loading ? (
              <Skeleton data-testid="info-skeleton" className="h-2.5 w-14" />
            ) : (
              <span />
            )}
            {tech ? (
              <span className="truncate text-zinc-400">{tech}</span>
            ) : loading ? (
              <Skeleton data-testid="info-skeleton" className="h-2.5 w-20" />
            ) : (
              <span />
            )}
            <span className="truncate text-right text-[11px] text-zinc-500">{category}</span>
          </button>
          {menu}
        </div>
      )}
    </ChannelActionMenu>
  );
}

export function VersionPicker({ open, card, filters, onClose }: VersionPickerProps) {
  const queryClient = useQueryClient();
  const { activate } = useActivateChannel();
  const [expanded, setExpanded] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useGridNavigation(listRef);

  const scope = versionFilters(filters, card);
  const queryKey = ["versions", scope, card.tmdb];
  const versions = useQuery({
    queryKey,
    queryFn: () => api.getVersions(scope, card.tmdb as number),
    enabled: open && card.tmdb != null,
    refetchOnWindowFocus: false,
  });
  const all = useMemo(() => versions.data ?? [], [versions.data]);

  // Which rows are unfolded does not depend on technical info: load info for the displayed rows only
  const split = useMemo(() => orderVersions(all, new Map()), [all]);
  const displayed = useMemo(() => (expanded ? [...split.main, ...split.others] : split.main), [split, expanded]);
  const info = useVersionInfo(open ? displayed : []);
  const { main, others } = orderVersions(all, info);
  const shown = expanded ? [...main, ...others] : main;
  const firstInfo = shown.map((v) => info.get(v.id as number)).find((i) => i && (i.year || i.genre || i.rating));

  const title = card.title ?? cleanDisplayName(card.name);
  const count = versions.data ? all.length : (card.versions ?? 0);
  const otherLabels = [...new Set(others.map((v) => v.lang || "?"))];

  const onDone = (id: ActionId) => {
    if (!LIST_CHANGES.includes(id)) return;
    void queryClient.invalidateQueries({ queryKey: ["search"] });
    void queryClient.invalidateQueries({ queryKey });
  };

  const pick = (version: Channel) => {
    onClose();
    void activate(version);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        ref={contentRef}
        className="sm:max-w-2xl"
        // No preselection: focus the window itself, arrows then reach the rows
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          contentRef.current?.focus();
        }}
        onKeyDown={(e) => {
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.target === contentRef.current) {
            e.preventDefault();
            listRef.current?.querySelector<HTMLElement>("[data-nav-item]")?.focus();
          }
        }}
      >
        <div className="flex gap-4">
          <div className="relative aspect-[2/3] w-[120px] shrink-0 self-start overflow-hidden rounded-lg bg-zinc-900">
            <MediaImage sources={channelImages(card)} name={card.name} className="size-full text-3xl" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <DialogTitle className="text-xl font-extrabold tracking-tight">{title}</DialogTitle>
            <DialogDescription className="mt-1 mb-3 text-xs text-zinc-400">{headerMeta(firstInfo, count)}</DialogDescription>
            <div ref={listRef} className="flex max-h-[60vh] flex-col gap-1.5 overflow-y-auto pr-1">
              {versions.isPending && open
                ? Array.from({ length: Math.min(card.versions ?? 3, 6) }, (_, i) => <Skeleton key={i} className="h-9" />)
                : shown.map((v) => (
                    <VersionRow
                      key={v.id}
                      version={v}
                      info={info.get(v.id as number)}
                      view={filters.view_type as ViewType}
                      onActivate={() => pick(v)}
                      onDone={onDone}
                    />
                  ))}
              {versions.isError && <p className="py-4 text-center text-sm text-zinc-500">Impossible de charger les versions.</p>}
              {versions.isSuccess && all.length === 0 && (
                <p className="py-4 text-center text-sm text-zinc-500">Aucune version disponible</p>
              )}
              {!expanded && others.length > 0 && (
                <button
                  type="button"
                  data-nav-item=""
                  onClick={() => setExpanded(true)}
                  className="flex items-center gap-1 self-start rounded px-1 py-1 text-xs text-zinc-400 outline-none hover:text-white focus-visible:text-white focus-visible:ring-1 focus-visible:ring-white"
                >
                  {`+ ${others.length} autres versions (${otherLabels.slice(0, 4).join(", ")}${otherLabels.length > 4 ? "…" : ""})`}
                  <ChevronDown className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
