import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { beforeEach, expect, it, vi } from "vitest";
import { ImportDialog } from "./ImportDialog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderDialog() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImportDialog sourceId={4} open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
  vi.mocked(open).mockReset();
});

it("imports the chosen file with an undefined override when blank", async () => {
  vi.mocked(open).mockResolvedValue("/tmp/a.otv");
  renderDialog();
  await userEvent.click(screen.getByRole("button", { name: "Choisir un fichier" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("import", { path: "/tmp/a.otv", sourceId: 4, nameOverride: undefined }),
  );
  expect(open).toHaveBeenCalledWith(
    expect.objectContaining({ filters: [{ name: "OpenTV Enhanced", extensions: ["otv", "otvg", "otvp"] }] }),
  );
});

it("passes the trimmed name override and does nothing when cancelled", async () => {
  const user = userEvent.setup();
  vi.mocked(open).mockResolvedValueOnce(null);
  renderDialog();
  await user.click(screen.getByRole("button", { name: "Choisir un fichier" }));
  expect(invoke).not.toHaveBeenCalledWith("import", expect.anything());
  vi.mocked(open).mockResolvedValueOnce("/tmp/b.otvp");
  await user.type(screen.getByLabelText("Renommer en (optionnel)"), "  Mine ");
  await user.click(screen.getByRole("button", { name: "Choisir un fichier" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("import", { path: "/tmp/b.otvp", sourceId: 4, nameOverride: "Mine" }),
  );
});
