import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { EditGroupDialog } from "./EditGroupDialog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderDialog(props: Partial<React.ComponentProps<typeof EditGroupDialog>> = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EditGroupDialog mode="add" sourceId={4} open onOpenChange={vi.fn()} {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.mocked(invoke).mockReset());

it("blocks saving when the group name exists", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "group_exists" ? true : undefined));
  renderDialog();
  await userEvent.type(screen.getByLabelText("Nom"), "Sports{Enter}");
  expect(await screen.findByText("Cette catégorie existe déjà")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  expect(invoke).not.toHaveBeenCalledWith("add_custom_group", expect.anything());
});

it("allows an unchanged name when editing without checking it", async () => {
  vi.mocked(invoke).mockResolvedValue(undefined);
  renderDialog({
    mode: "edit",
    group: { id: 9, name: "Sports", image: null, source_id: 4, hidden: false },
  });
  const save = screen.getByRole("button", { name: "Enregistrer" });
  await waitFor(() => expect(save).toBeEnabled());
  await userEvent.click(save);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("edit_custom_group", expect.anything()));
  expect(invoke).not.toHaveBeenCalledWith("group_exists", expect.anything());
});
