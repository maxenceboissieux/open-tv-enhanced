import { Outlet, ScrollRestoration, type RouteObject } from "react-router";
import { ErrorDialog } from "@/components/layout/ErrorDialog";
import { AppShell } from "@/components/layout/AppShell";
import { BrowsePage } from "@/features/browse/BrowsePage";
import { HomePage } from "@/features/home/HomePage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { SetupPage } from "@/features/sources/SetupPage";
import { Toaster } from "@/components/ui/sonner";

function Root() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
      <Toaster />
      <ErrorDialog />
    </>
  );
}

export const routes: RouteObject[] = [
  {
    element: <Root />,
    children: [
      { path: "/setup", element: <SetupPage /> },
      {
        element: <AppShell />,
        children: [
          { path: "/", element: <HomePage /> },
          { path: "/live", element: <BrowsePage kind="live" /> },
          { path: "/movies", element: <BrowsePage kind="movies" /> },
          { path: "/series", element: <BrowsePage kind="series" /> },
          { path: "/my-list", element: <BrowsePage kind="myList" /> },
          { path: "/search", element: <BrowsePage kind="search" /> },
          { path: "/browse/category/:groupId", element: <BrowsePage kind="category" /> },
          { path: "/browse/series/:sourceId/:seriesId", element: <BrowsePage kind="series-seasons" /> },
          { path: "/browse/season/:sourceId/:seriesId/:seasonId", element: <BrowsePage kind="season" /> },
          { path: "/settings", element: <SettingsPage /> },
        ],
      },
    ],
  },
];
