import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { MediaRow } from "./MediaRow";

function renderRow() {
  return render(
    <MemoryRouter>
      <MediaRow title="Row">
        {[0, 1, 2].map((i) => (
          <div key={i} data-nav-item="" tabIndex={0} data-testid={`i${i}`} />
        ))}
      </MediaRow>
    </MemoryRouter>,
  );
}

describe("MediaRow", () => {
  it("moves focus by one item and brings it into view", () => {
    renderRow();
    [0, 1, 2].forEach((i) => {
      const el = screen.getByTestId(`i${i}`);
      el.getBoundingClientRect = () => ({ top: 0, left: i * 100 }) as DOMRect;
      el.scrollIntoView = vi.fn();
    });
    screen.getByTestId("i0").focus();
    fireEvent.keyDown(screen.getByTestId("i0"), { key: "ArrowRight" });
    expect(screen.getByTestId("i1")).toHaveFocus();
    expect(screen.getByTestId("i1").scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest", behavior: "smooth" });
  });

  it("shows only the arrows it can scroll with, and pages by a screen", () => {
    renderRow();
    const scroller = screen.getByTestId("row-scroller");
    Object.defineProperties(scroller, {
      clientWidth: { configurable: true, value: 1000 },
      scrollWidth: { configurable: true, value: 3000 },
    });
    scroller.scrollBy = vi.fn();
    fireEvent.scroll(scroller);
    expect(screen.getByRole("button", { name: "Précédent" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Suivant" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    expect(scroller.scrollBy).toHaveBeenCalledWith({ left: 840, behavior: "smooth" });
    scroller.scrollLeft = 2000;
    fireEvent.scroll(scroller);
    expect(screen.getByRole("button", { name: "Précédent" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Suivant" })).toBeDisabled();
  });
});
