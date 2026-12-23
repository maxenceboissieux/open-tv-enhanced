import { useHotkeys } from "react-hotkeys-hook";
import { useLocation, useNavigate } from "react-router";
import { MediaType } from "@/api/types";
import { ALL_TYPES, parseTypes } from "@/features/browse/filters";

export const SEARCH_INPUT_ID = "global-search";

const VIEW_PAGES = ["/live", "/movies", "/series"];
const OPTS = { preventDefault: true } as const;

function modalOpen() {
  return document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') !== null;
}

function hasTypeChips(pathname: string) {
  return pathname === "/my-list" || pathname === "/search" || pathname.startsWith("/browse/category/");
}

/** Global keyboard shortcuts (parity with the Angular home component). */
export function useShortcuts() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const viewPage = VIEW_PAGES.includes(pathname) ? pathname : null;

  useHotkeys("mod+f", () => document.getElementById(SEARCH_INPUT_ID)?.focus(), { ...OPTS, enableOnFormTags: true });
  useHotkeys("mod+a", () => !modalOpen() && navigate(viewPage ?? "/live"), OPTS, [viewPage]);
  useHotkeys("mod+s", () => !modalOpen() && navigate(`${viewPage ?? "/live"}?view=categories`), OPTS, [viewPage]);
  useHotkeys("mod+d", () => !modalOpen() && navigate("/my-list?tab=history"), OPTS);
  useHotkeys("mod+r", () => !modalOpen() && navigate("/my-list?tab=favorites"), OPTS);

  const toggle = (type: MediaType) => {
    if (modalOpen() || !hasTypeChips(pathname)) return;
    const params = new URLSearchParams(search);
    const current = parseTypes(params.get("types")) ?? ALL_TYPES;
    const next = current.includes(type) ? current.filter((t) => t !== type) : [...current, type];
    if (next.length === 0) return;
    params.set("types", next.sort().join(","));
    navigate({ pathname, search: `?${params}` }, { replace: true });
  };
  useHotkeys("ctrl+q", () => toggle(MediaType.Livestream), OPTS, [pathname, search]);
  useHotkeys("ctrl+w", () => toggle(MediaType.Movie), OPTS, [pathname, search]);
  useHotkeys("ctrl+e", () => toggle(MediaType.Serie), OPTS, [pathname, search]);
}
