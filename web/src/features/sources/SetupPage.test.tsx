import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { beforeEach, expect, it, vi } from "vitest";
import type { Source } from "@/api/types";
import { useAppStore } from "@/store/app-store";
import { SetupPage } from "./SetupPage";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

let nameExists = false;

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/setup"]}>
      <Routes>
        <Route path="/setup" element={<SetupPage />} />
        <Route path="/" element={<div>home</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  nameExists = false;
  useAppStore.setState({ sources: new Map() });
  vi.mocked(open).mockReset();
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd: string) => {
    if (cmd === "source_name_exists") return nameExists;
    if (cmd === "get_sources") return [];
    return undefined;
  });
});

it("rejects an existing source name", async () => {
  nameExists = true;
  const user = userEvent.setup();
  renderPage();
  await user.type(screen.getByLabelText("Nom de la source"), "Maison");
  expect(await screen.findByText("Ce nom est déjà utilisé")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Se connecter" })).toBeDisabled();
  await user.keyboard("{Enter}");
  expect(addCalls()).toHaveLength(0);
});

function addCalls() {
  return vi.mocked(invoke).mock.calls.filter(([c]) => ["get_xtream", "get_m3u8", "get_m3u8_from_link", "add_custom_source", "import"].includes(c));
}

it("does not submit before the name check has completed", async () => {
  nameExists = true;
  const user = userEvent.setup();
  renderPage();
  await user.type(screen.getByLabelText("Nom de la source"), "Maison");
  await user.type(screen.getByLabelText("URL du serveur"), "http://host.tv/player_api.php{Enter}");
  expect(screen.getByRole("button", { name: "Se connecter" })).toBeDisabled();
  expect(addCalls()).toHaveLength(0);
});

it("reports a failed name check and keeps submit disabled", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "source_name_exists") throw "boom";
    return undefined;
  });
  const user = userEvent.setup();
  renderPage();
  await user.type(screen.getByLabelText("Nom de la source"), "Maison");
  expect(await screen.findByText("Impossible de vérifier le nom")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Se connecter" })).toBeDisabled();
});

it("ignores a stale name-check response", async () => {
  const resolvers: Array<(v: boolean) => void> = [];
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "source_name_exists") return new Promise<boolean>((r) => resolvers.push(r));
    return undefined;
  });
  const user = userEvent.setup();
  renderPage();
  const input = screen.getByLabelText("Nom de la source");
  await user.type(input, "A");
  await waitFor(() => expect(resolvers).toHaveLength(1));
  await user.type(input, "B");
  await waitFor(() => expect(resolvers).toHaveLength(2));
  resolvers[1](false);
  await waitFor(() => expect(screen.getByRole("button", { name: "Se connecter" })).toBeEnabled());
  resolvers[0](true);
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText("Ce nom est déjà utilisé")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Se connecter" })).toBeEnabled();
});

async function typeName(user: ReturnType<typeof userEvent.setup>, name = "Maison") {
  await user.type(screen.getByLabelText("Nom de la source"), name);
}

it("submits an M3U link with source_type 1 and use_tvg_id", async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByRole("tab", { name: "Lien M3U" }));
  await typeName(user);
  await user.type(screen.getByLabelText("URL de la playlist"), " http://x.tv/l.m3u ");
  await user.type(screen.getByLabelText("User-Agent (optionnel)"), "UA");
  await user.click(screen.getByLabelText(/TVG-ID/));
  const btn = screen.getByRole("button", { name: "Récupérer" });
  await waitFor(() => expect(btn).toBeEnabled());
  await user.click(btn);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("get_m3u8_from_link", {
      source: expect.objectContaining({ source_type: 1, use_tvg_id: true, url: "http://x.tv/l.m3u", user_agent: "UA", username: null }),
    }),
  );
});

it("submits an M3U file with source_type 0 and the chosen path", async () => {
  vi.mocked(open).mockResolvedValue("/tmp/list.m3u");
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByRole("tab", { name: "Fichier M3U" }));
  await typeName(user);
  const btn = screen.getByRole("button", { name: "Choisir un fichier" });
  await waitFor(() => expect(btn).toBeEnabled());
  await user.click(btn);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("get_m3u8", {
      source: expect.objectContaining({ source_type: 0, url: "/tmp/list.m3u", use_tvg_id: false, user_agent: null }),
    }),
  );
});

it("does not show the busy state while the file picker is open", async () => {
  vi.mocked(open).mockReturnValue(new Promise(() => undefined));
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByRole("tab", { name: "Fichier M3U" }));
  await typeName(user);
  const btn = screen.getByRole("button", { name: "Choisir un fichier" });
  await waitFor(() => expect(btn).toBeEnabled());
  await user.click(btn);
  expect(screen.queryByText("Import en cours…")).not.toBeInTheDocument();
});

it("adds a custom source", async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByRole("tab", { name: "Custom" }));
  await typeName(user);
  const btn = screen.getByRole("button", { name: "Ajouter la source" });
  await waitFor(() => expect(btn).toBeEnabled());
  await user.click(btn);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("add_custom_source", { name: "Maison" }));
});

it("imports an .otvp playlist with the name override", async () => {
  vi.mocked(open).mockResolvedValue("/tmp/p.otvp");
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByRole("tab", { name: "Custom" }));
  await typeName(user);
  const btn = screen.getByRole("button", { name: "Importer une playlist (.otvp)" });
  await waitFor(() => expect(btn).toBeEnabled());
  await user.click(btn);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("import", { path: "/tmp/p.otvp", sourceId: undefined, nameOverride: "Maison" }),
  );
});

it("blocks the .otvp import when the override name is taken", async () => {
  nameExists = true;
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByRole("tab", { name: "Custom" }));
  await typeName(user);
  await screen.findByText("Ce nom est déjà utilisé");
  expect(screen.getByRole("button", { name: "Importer une playlist (.otvp)" })).toBeDisabled();
});

it("submits an xtream source with source_type 2", async () => {
  const user = userEvent.setup();
  renderPage();
  await user.type(screen.getByLabelText("Nom de la source"), "Maison");
  await user.type(screen.getByLabelText("URL du serveur"), "http://host.tv/player_api.php");
  await user.type(screen.getByLabelText("Identifiant"), "bob");
  await user.type(screen.getByLabelText("Mot de passe"), "secret");
  await waitFor(() => expect(screen.getByRole("button", { name: "Se connecter" })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: "Se connecter" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("get_xtream", {
      source: expect.objectContaining({
        name: "Maison",
        source_type: 2,
        username: "bob",
        password: "secret",
        enabled: true,
        user_agent: null,
      } satisfies Partial<Source>),
    }),
  );
  expect(await screen.findByText("home")).toBeInTheDocument();
});

it("offers to correct a root xtream URL", async () => {
  const user = userEvent.setup();
  renderPage();
  await user.type(screen.getByLabelText("Nom de la source"), "Maison");
  await user.type(screen.getByLabelText("URL du serveur"), "http://host.tv");
  await waitFor(() => expect(screen.getByRole("button", { name: "Se connecter" })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: "Se connecter" }));
  await user.click(await screen.findByRole("button", { name: "Corriger automatiquement" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("get_xtream", {
      source: expect.objectContaining({ url: "http://host.tv/player_api.php" }),
    }),
  );
});

it("hides cancel on first launch", () => {
  renderPage();
  expect(screen.queryByRole("button", { name: "Annuler" })).not.toBeInTheDocument();
});

it("shows cancel when sources exist", () => {
  useAppStore.setState({ sources: new Map([[1, { id: 1 } as Source]]) });
  renderPage();
  expect(screen.getByRole("button", { name: "Annuler" })).toBeInTheDocument();
});
