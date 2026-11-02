import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { useDownloadsStore } from "@/store/downloads-store";
import { DownloadManager } from "./DownloadManager";

const channel: Channel = {
  id: 7, name: "Film", url: "u", group: null, image: null,
  media_type: MediaType.Movie, favorite: false, hidden: false, source_id: 3,
};

beforeEach(() => {
  vi.clearAllMocks();
  useDownloadsStore.setState({ downloads: new Map() });
});

it("renders nothing without downloads", () => {
  const { container } = render(<DownloadManager />);
  expect(container).toBeEmptyDOMElement();
});

it("lists downloads, aborts and clears finished", async () => {
  vi.mocked(invoke).mockResolvedValue(undefined);
  useDownloadsStore.setState({
    downloads: new Map([
      ["a", { id: "a", channel, progress: 30, status: "running" }],
      ["b", { id: "b", channel: { ...channel, id: 8, name: "Autre" }, progress: 100, status: "done" }],
    ]),
  });
  render(<DownloadManager />);
  const user = userEvent.setup();
  expect(screen.getByText("1")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Téléchargements" }));
  expect(await screen.findByText("Autre")).toBeInTheDocument();
  expect(screen.getByText("Terminé")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Annuler le téléchargement de Film/ }));
  expect(invoke).toHaveBeenCalledWith("abort_download", { sourceId: 3, downloadId: "a" });
  await user.click(screen.getByRole("button", { name: "Effacer les terminés" }));
  expect(screen.queryByText("Autre")).not.toBeInTheDocument();
  expect(screen.getByText("Film")).toBeInTheDocument();
});
