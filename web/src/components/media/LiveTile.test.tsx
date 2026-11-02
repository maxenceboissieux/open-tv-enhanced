import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Channel } from "@/api/types";
import { LiveTile } from "./LiveTile";

const channel: Channel = {
  name: "|FR| TF1 HD",
  url: "http://x",
  group: null,
  image: null,
  media_type: 0,
  favorite: false,
  hidden: false,
};

describe("LiveTile", () => {
  it("renders programme title and time range", () => {
    render(
      <LiveTile
        channel={channel}
        onActivate={vi.fn()}
        programme={{ title: "Le Journal", start: Date.UTC(2024, 0, 1, 20, 0) / 1000, end: Date.UTC(2024, 0, 1, 20, 45) / 1000, progress: 0.5 }}
      />,
    );
    expect(screen.getByText("TF1 HD")).toBeInTheDocument();
    expect(screen.getByText("Le Journal")).toBeInTheDocument();
    expect(screen.getByText("20:00 – 20:45")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  });

  it("renders no progress bar without programme", () => {
    render(<LiveTile channel={channel} programme={null} onActivate={vi.fn()} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
