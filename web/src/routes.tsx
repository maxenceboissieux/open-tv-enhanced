import { Outlet, type RouteObject } from "react-router";
import { ErrorDialog } from "@/components/layout/ErrorDialog";
import { AppShell } from "@/components/layout/AppShell";
import { Toaster } from "@/components/ui/sonner";

const placeholder = (name: string) => () => <div className="p-6">{name}</div>;

const Home = placeholder("Accueil");
const Live = placeholder("TV en direct");
const Movies = placeholder("Films");
const Series = placeholder("Séries");
const MyList = placeholder("Ma liste");
const Search = placeholder("Recherche");
const CategoryBrowse = placeholder("Catégorie");
const SeriesBrowse = placeholder("Série");
const SeasonBrowse = placeholder("Saison");
const Setup = placeholder("Configuration");
const SettingsPage = placeholder("Réglages");

function Root() {
  return (
    <>
      <Outlet />
      <Toaster />
      <ErrorDialog />
    </>
  );
}

export const routes: RouteObject[] = [
  {
    element: <Root />,
    children: [
      { path: "/setup", element: <Setup /> },
      {
        element: <AppShell />,
        children: [
          { path: "/", element: <Home /> },
          { path: "/live", element: <Live /> },
          { path: "/movies", element: <Movies /> },
          { path: "/series", element: <Series /> },
          { path: "/my-list", element: <MyList /> },
          { path: "/search", element: <Search /> },
          { path: "/browse/category/:groupId", element: <CategoryBrowse /> },
          { path: "/browse/series/:sourceId/:seriesId", element: <SeriesBrowse /> },
          { path: "/browse/season/:sourceId/:seriesId/:seasonId", element: <SeasonBrowse /> },
          { path: "/settings", element: <SettingsPage /> },
        ],
      },
    ],
  },
];
