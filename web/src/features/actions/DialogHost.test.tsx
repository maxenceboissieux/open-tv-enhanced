import { act, render, screen } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { DialogHost } from "./DialogHost";
import { openDialog } from "./dialogs";

const channel: Channel = {
  id: 1, name: "Chan", url: "u", group: null, image: null,
  media_type: MediaType.Livestream, favorite: false, hidden: false,
};

it("opens the epg dialog via openDialog and unregisters on unmount", async () => {
  vi.mocked(invoke).mockResolvedValue([]);
  const { unmount } = render(<DialogHost />);
  act(() => openDialog("epg", channel));
  expect(await screen.findByText("Programme : Chan")).toBeInTheDocument();
  unmount();
  expect(() => openDialog("epg", channel)).not.toThrow();
});

it("registers download and cancelDownload actions", async () => {
  const { useDownloadsStore } = await import("@/store/downloads-store");
  const start = vi.fn().mockResolvedValue(undefined);
  const abort = vi.fn().mockResolvedValue(undefined);
  useDownloadsStore.setState({
    start,
    abort,
    downloads: new Map([["d1", { id: "d1", channel, progress: 0, status: "running" as const }]]),
  });
  render(<DialogHost />);
  act(() => openDialog("download", channel));
  expect(start).toHaveBeenCalledWith(channel);
  act(() => openDialog("cancelDownload", channel));
  expect(abort).toHaveBeenCalledWith("d1");
});
