import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { EditChannelDialog } from "./EditChannelDialog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderDialog(props: Partial<React.ComponentProps<typeof EditChannelDialog>> = {}) {
  const onOpenChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EditChannelDialog mode="add" sourceId={7} open onOpenChange={onOpenChange} {...props} />
    </QueryClientProvider>,
  );
  return onOpenChange;
}

async function fill(name: string, url: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Nom"), name);
  await user.type(screen.getByLabelText("URL"), url);
  return user;
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
});

it("blocks saving a duplicate channel", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "channel_exists" ? true : undefined));
  renderDialog();
  await fill("News", "http://n");
  expect(await screen.findByText("Cette chaîne existe déjà")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  expect(invoke).not.toHaveBeenCalledWith("add_custom_channel", expect.anything());
});

it("sends headers as undefined when all header fields are empty", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "channel_exists" ? false : undefined));
  const onOpenChange = renderDialog();
  const user = await fill("News", "http://n");
  const save = screen.getByRole("button", { name: "Enregistrer" });
  await waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("add_custom_channel", expect.anything()));
  const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "add_custom_channel")!;
  const sent = (call[1] as { channel: { data: Channel; headers?: unknown } }).channel;
  expect(sent.headers).toBeUndefined();
  expect(sent.data).toMatchObject({
    name: "News",
    url: "http://n",
    media_type: MediaType.Livestream,
    favorite: false,
    source_id: 7,
    group_id: null,
  });
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
});

it("loads headers and group when editing", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) =>
    cmd === "get_custom_channel_extra_data"
      ? {
          headers: { referrer: "http://ref", user_agent: null, http_origin: null, ignore_ssl: true },
          group: { id: 3, name: "Sports", image: null, hidden: false },
        }
      : undefined,
  );
  const channel: Channel = {
    id: 5, name: "News", url: "http://n", group: null, image: null,
    media_type: MediaType.Livestream, source_id: 7, group_id: 3, favorite: false, hidden: false,
  };
  renderDialog({ mode: "edit", channel });
  expect(await screen.findByDisplayValue("http://ref")).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Groupe" })).toHaveTextContent("Sports");
  expect(screen.getByRole("checkbox", { name: "Ignorer les erreurs SSL" })).toBeChecked();
  expect(invoke).toHaveBeenCalledWith("get_custom_channel_extra_data", { id: 5, groupId: 3 });
  expect(invoke).not.toHaveBeenCalledWith("channel_exists", expect.anything());
});
