import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { MediaRow } from "./MediaRow";

const api = vi.hoisted(() => ({
  scrollTo: vi.fn(),
  scrollPrev: vi.fn(),
  scrollNext: vi.fn(),
  slidesInView: vi.fn(() => [0]),
  canScrollPrev: () => false,
  canScrollNext: () => true,
  on: vi.fn(),
  off: vi.fn(),
}));
vi.mock("embla-carousel-react", () => ({ default: () => [vi.fn(), api] }));

describe("MediaRow keyboard navigation", () => {
  it("moves focus by one item and scrolls Embla once", () => {
    render(
      <MemoryRouter>
        <MediaRow title="Row">
          {[0, 1, 2].map((i) => (
            <div key={i} data-nav-item="" tabIndex={0} data-testid={`i${i}`} />
          ))}
        </MediaRow>
      </MemoryRouter>,
    );
    [0, 1, 2].forEach((i) => {
      screen.getByTestId(`i${i}`).getBoundingClientRect = () => ({ top: 0, left: i * 100 }) as DOMRect;
    });
    screen.getByTestId("i0").focus();
    fireEvent.keyDown(screen.getByTestId("i0"), { key: "ArrowRight" });
    expect(screen.getByTestId("i1")).toHaveFocus();
    expect(api.scrollTo).toHaveBeenCalledTimes(1);
    expect(api.scrollTo).toHaveBeenCalledWith(1);
    expect(api.scrollNext).not.toHaveBeenCalled();
  });
});
