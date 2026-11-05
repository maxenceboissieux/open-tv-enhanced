import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MediaType, type Channel, type Featured } from "@/api/types";
import { Billboard } from "./Billboard";

const item = (id: number, title: string, extra: Partial<Featured> = {}): Featured => ({
  channel: { id, name: title, title, url: "u", group: null, image: null, media_type: MediaType.Movie, favorite: false, hidden: false, versions: 3 } as Channel,
  rank: id,
  backdrop: `http://x/${id}.jpg`,
  logo: null,
  overview: `Résumé ${id}`,
  rating: 7.46,
  year: "2026",
  genres: ["Drame", "Action"],
  ...extra,
});

describe("Billboard", () => {
  it("shows the current title with its facts, and switches with the markers", () => {
    const onPlay = vi.fn();
    render(<Billboard items={[item(1, "Hope"), item(2, "Obsession")]} onPlay={onPlay} onToggleList={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Hope" })).toBeInTheDocument();
    expect(screen.getByText("N°1 des films cette semaine")).toBeInTheDocument();
    expect(screen.getByText("7.5")).toBeInTheDocument();
    expect(screen.getByText("3 versions")).toBeInTheDocument();
    expect(screen.getByText("Résumé 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Obsession" }));
    expect(screen.getByRole("heading", { name: "Obsession" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Lecture/ }));
    expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
  });

  it("uses the title logo when TMDB has one", () => {
    render(<Billboard items={[item(1, "Hope", { logo: "http://x/logo.png" })]} onPlay={vi.fn()} onToggleList={vi.fn()} />);
    expect(screen.getByRole("img", { name: "Hope" })).toHaveAttribute("src", "http://x/logo.png");
    expect(screen.queryByRole("tablist")).toBeNull();
  });
});
