import { render, screen } from "@testing-library/react";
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

const show = (c: Partial<Channel>) => render(<PosterCard channel={{ ...base, ...c }} onActivate={vi.fn()} />);

beforeEach(() => {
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
});
