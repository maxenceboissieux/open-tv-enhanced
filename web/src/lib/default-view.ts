import { ViewType } from "@/api/types";

export function routeForDefaultView(v: number | null | undefined): string {
  switch (v) {
    case ViewType.Favorites:
      return "/my-list?tab=favorites";
    case ViewType.Categories:
      return "/live?view=categories";
    default:
      return "/";
  }
}

export const DEFAULT_VIEW_OPTIONS: { value: ViewType; label: string }[] = [
  { value: ViewType.All, label: "Accueil" },
  { value: ViewType.Favorites, label: "Ma liste" },
  { value: ViewType.Categories, label: "TV en direct — catégories" },
];
