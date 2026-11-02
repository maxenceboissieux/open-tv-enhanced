import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSectionNavigation } from "./use-section-navigation";

function Harness() {
  useSectionNavigation();
  return (
    <div>
      <div data-nav-section="first">
        <button>tool-a</button>
        <button>tool-b</button>
      </div>
      <div data-nav-section="">
        <div data-nav-item="" tabIndex={0} data-testid="r1a" />
        <div data-nav-item="" tabIndex={0} data-testid="r1b" />
      </div>
      <div data-nav-section="">
        <div data-nav-item="" tabIndex={0} data-testid="r2a" />
        <div data-nav-item="" tabIndex={0} data-testid="r2b" />
      </div>
      <div data-nav-section="" />
    </div>
  );
}

const at = (id: string, left: number) => {
  screen.getByTestId(id).getBoundingClientRect = () => ({ top: 0, left }) as DOMRect;
};

describe("useSectionNavigation", () => {
  it("moves between sections keeping the nearest horizontal position", () => {
    render(<Harness />);
    at("r1a", 0);
    at("r1b", 200);
    at("r2a", 0);
    at("r2b", 190);
    screen.getByTestId("r1b").focus();
    fireEvent.keyDown(screen.getByTestId("r1b"), { key: "ArrowDown" });
    expect(screen.getByTestId("r2b")).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId("r2b"), { key: "ArrowUp" });
    expect(screen.getByTestId("r1b")).toHaveFocus();
  });

  it("goes up to the first control of a 'first' section and back down into the content", () => {
    render(<Harness />);
    at("r1a", 0);
    at("r1b", 200);
    screen.getByTestId("r1b").focus();
    fireEvent.keyDown(screen.getByTestId("r1b"), { key: "ArrowUp" });
    expect(screen.getByText("tool-a")).toHaveFocus();
    fireEvent.keyDown(screen.getByText("tool-a"), { key: "ArrowDown" });
    expect(screen.getByTestId("r1a")).toHaveFocus();
  });

  it("does nothing past the last section with items and ignores handled keys", () => {
    render(<Harness />);
    at("r2a", 0);
    at("r2b", 190);
    screen.getByTestId("r2a").focus();
    fireEvent.keyDown(screen.getByTestId("r2a"), { key: "ArrowDown" });
    expect(screen.getByTestId("r2a")).toHaveFocus();
    screen.getByTestId("r2a").addEventListener("keydown", (e) => e.preventDefault());
    fireEvent.keyDown(screen.getByTestId("r2a"), { key: "ArrowUp" });
    expect(screen.getByTestId("r2a")).toHaveFocus();
  });
});

describe("useSectionNavigation tablist", () => {
  it("ArrowUp into a tablist focuses the active tab, not the first one", () => {
    function TabsHarness() {
      useSectionNavigation();
      return (
        <div>
          <div data-nav-section="first">
            <div role="tablist">
              <button role="tab" data-state="inactive">Favoris</button>
              <button role="tab" data-state="active">Historique</button>
            </div>
          </div>
          <div data-nav-section="">
            <div data-nav-item="" tabIndex={0} data-testid="item" />
          </div>
        </div>
      );
    }
    render(<TabsHarness />);
    screen.getByTestId("item").focus();
    fireEvent.keyDown(screen.getByTestId("item"), { key: "ArrowUp" });
    expect(screen.getByRole("tab", { name: "Historique" })).toHaveFocus();
  });
});
