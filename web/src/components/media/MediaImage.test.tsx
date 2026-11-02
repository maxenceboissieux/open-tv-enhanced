import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MediaImage } from "./MediaImage";

describe("MediaImage", () => {
  it("shows initials when the image fails", () => {
    const { container } = render(<MediaImage src="http://x/y.png" name="|FR| TF1 HD" />);
    const img = container.querySelector("img")!;
    expect(img).toHaveAttribute("loading", "lazy");
    expect(img).toHaveAttribute("decoding", "async");
    fireEvent.error(img);
    expect(screen.getByText("TH")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows initials when src is empty", () => {
    const { container } = render(<MediaImage src="" name="|FR| TF1 HD" />);
    expect(screen.getByText("TH")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });
});
