import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { useGridNavigation } from "./use-grid-navigation";

function Grid() {
  const ref = useRef<HTMLDivElement>(null);
  useGridNavigation(ref);
  return (
    <div ref={ref}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} data-nav-item="" tabIndex={0} data-testid={`i${i}`} />
      ))}
      <input aria-label="field" />
    </div>
  );
}

function layout() {
  // 2 columns x 2 rows
  [0, 1, 2, 3].forEach((i) => {
    const el = screen.getByTestId(`i${i}`);
    el.getBoundingClientRect = () => ({ top: i < 2 ? 0 : 100, left: (i % 2) * 100, width: 50, height: 50 }) as DOMRect;
  });
}

describe("useGridNavigation", () => {
  it("moves DOM focus with arrow keys", () => {
    render(<Grid />);
    layout();
    screen.getByTestId("i0").focus();
    fireEvent.keyDown(screen.getByTestId("i0"), { key: "ArrowRight" });
    expect(screen.getByTestId("i1")).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId("i1"), { key: "ArrowDown" });
    expect(screen.getByTestId("i3")).toHaveFocus();
  });

  it("opens the context menu with the ContextMenu key", () => {
    render(<Grid />);
    layout();
    const spy = vi.fn();
    screen.getByTestId("i2").addEventListener("contextmenu", spy);
    fireEvent.keyDown(screen.getByTestId("i2"), { key: "ContextMenu" });
    expect(spy).toHaveBeenCalledOnce();
  });

  it("does nothing while an input is focused", () => {
    render(<Grid />);
    layout();
    const input = screen.getByLabelText("field");
    input.focus();
    fireEvent.keyDown(screen.getByTestId("i0"), { key: "ArrowRight" });
    expect(input).toHaveFocus();
    expect(screen.getByTestId("i1")).not.toHaveFocus();
  });

  it("keeps working when the container is empty first and remounts later", () => {
    function Late({ show }: { show: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useGridNavigation(ref);
      return show ? (
        <div ref={ref}>
          {[0, 1].map((i) => (
            <div key={i} data-nav-item="" tabIndex={0} data-testid={`i${i}`} />
          ))}
        </div>
      ) : (
        <p>empty</p>
      );
    }
    const { rerender } = render(<Late show={false} />);
    rerender(<Late show />);
    [0, 1].forEach((i) => {
      screen.getByTestId(`i${i}`).getBoundingClientRect = () => ({ top: 0, left: i * 100 }) as DOMRect;
    });
    screen.getByTestId("i0").focus();
    fireEvent.keyDown(screen.getByTestId("i0"), { key: "ArrowRight" });
    expect(screen.getByTestId("i1")).toHaveFocus();
  });
});
