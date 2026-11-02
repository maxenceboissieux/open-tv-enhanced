import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { invoke } from "@tauri-apps/api/core";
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
