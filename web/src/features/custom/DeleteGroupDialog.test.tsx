import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { DeleteGroupDialog } from "./DeleteGroupDialog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const group: Channel = {
  id: 9, name: "Sports", url: null, group: null, image: null,
  media_type: MediaType.Group, source_id: 4, favorite: false, hidden: false,
};

function renderDialog() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DeleteGroupDialog group={group} open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  // cmdk scrolls the active item into view; jsdom lacks it.
  Element.prototype.scrollIntoView = vi.fn();
});

it("deletes with a null destination by default", async () => {
  vi.mocked(invoke).mockResolvedValue(undefined);
  renderDialog();
  await userEvent.click(screen.getByRole("button", { name: "Supprimer" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("delete_custom_group", { id: 9, newId: null, doChannelsUpdate: true }),
  );
});

it("moves channels to the chosen group", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) =>
    cmd === "group_auto_complete" ? [{ id: 9, name: "Sports" }, { id: 2, name: "Films" }] : undefined,
  );
  const user = userEvent.setup();
  renderDialog();
  await user.click(screen.getByRole("combobox", { name: "Groupe de destination" }));
  await user.click(await screen.findByText("Films"));
  expect(screen.queryByText("Sports", { selector: "[cmdk-item]" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Supprimer" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("delete_custom_group", { id: 9, newId: 2, doChannelsUpdate: true }),
  );
});
