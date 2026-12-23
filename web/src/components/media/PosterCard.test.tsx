import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { useAppStore } from "@/store/app-store";
import { PosterCard } from "./PosterCard";

const base: Channel = {
  name: "Ted Lasso_fr",
  title: "Ted Lasso",
  url: "1",
  group: null,
  image: null,
  media_type: MediaType.Serie,
  favorite: false,
  hidden: false,
};

const show = (c: Partial<Channel>) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PosterCard channel={{ ...base, ...c }} onActivate={vi.fn()} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  useAppStore.setState({ settings: { preferred_version: "VO" } as never });
});

describe("PosterCard", () => {
  it("shows the clean title in grouped results", () => {
    show({ versions: 1 });
    expect(screen.getByText("Ted Lasso")).toBeInTheDocument();
    expect(screen.queryByText("Ted Lasso_fr")).toBeNull();
  });

  it("keeps the raw name outside grouped results", () => {
    show({});
    expect(screen.getByText("Ted Lasso_fr")).toBeInTheDocument();
  });

  it("shows the versions badge", () => {
    const { unmount } = show({ versions: 16 });
    expect(screen.getByText("16 versions")).toBeInTheDocument();
    unmount();
    show({ versions: 1 });
    expect(screen.queryByText(/versions?$/)).toBeNull();
  });

  it("marks the preferred version", () => {
    const { unmount } = show({ versions: 16, has_preferred: true });
    expect(screen.getByText("16 versions · VO")).toBeInTheDocument();
    unmount();
    show({ versions: 16 });
    expect(screen.getByText("16 versions")).toBeInTheDocument();
  });

  it("asks TMDB for a poster when the provider's is unusable and a key is set", async () => {
    vi.mocked(invoke).mockResolvedValue("https://image.tmdb.org/t/p/w500/p.jpg");
    useAppStore.setState({ settings: { tmdb_api_key: "k" } as never });
    const { container } = show({ id: 7, source_id: 1, image: "https://image.tmdb.org/t/p/w600_and_h900_bestv2" });
    await waitFor(() => expect(container.querySelector("img")?.getAttribute("src")).toBe("https://image.tmdb.org/t/p/w500/p.jpg"));
    expect(invoke).toHaveBeenCalledWith("resolve_poster", { channelId: 7 });
  });

  it("leaves TMDB alone without a key or with a usable image", () => {
    show({ id: 7, source_id: 1, image: null }).unmount();
    useAppStore.setState({ settings: { tmdb_api_key: "k" } as never });
    show({ id: 8, source_id: 1, image: "http://x/p.jpg" });
    expect(invoke).not.toHaveBeenCalled();
  });
});
