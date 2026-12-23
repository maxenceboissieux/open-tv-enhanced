import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { MediaType, ViewType, type Channel } from "@/api/types";
import { usePlaybackStore } from "@/store/playback-store";
import { ChannelActionMenu } from "./ChannelActionMenu";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const channel: Channel = {
  id: 5,
  name: "Movie",
  url: "http://m",
  group: null,
  image: null,
  media_type: MediaType.Movie,
  source_id: 1,
  favorite: false,
  hidden: false,
};

function setup() {
  const client = new QueryClient();
  const spy = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <ChannelActionMenu channel={channel} view={ViewType.All}>
        {(menu) => (
          <div>
            card
            {menu}
          </div>
        )}
      </ChannelActionMenu>
    </QueryClientProvider>,
  );
  return spy;
}

beforeEach(() => {
  vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
  vi.mocked(writeText).mockReset();
  usePlaybackStore.setState({ playing: new Set() });
});

it("copies the URL from the context menu", async () => {
  setup();
  fireEvent.contextMenu(screen.getByText("card"));
  fireEvent.click(await screen.findByText("Copier l'URL"));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("http://m"));
});

it("favorites by patching the cache instead of invalidating every page", async () => {
  const spy = setup();
  fireEvent.contextMenu(screen.getByText("card"));
  fireEvent.click(await screen.findByText("Ajouter à ma liste"));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("favorite_channel", { channelId: 5 }));
  expect(spy).not.toHaveBeenCalledWith({ queryKey: ["search"] });
  expect(spy).not.toHaveBeenCalledWith({ queryKey: ["home"] });
});

it("shows the playing indicator while playing", () => {
  usePlaybackStore.setState({ playing: new Set([5]) });
  setup();
  expect(screen.getByTestId("playing-indicator")).toBeInTheDocument();
});
