import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { useShortcuts } from "./use-shortcuts";

function Harness({ dialog = false }: { dialog?: boolean }) {
  useShortcuts();
  const l = useLocation();
  return (
    <>
      <div data-testid="where">{l.pathname + l.search}</div>
      <input id="global-search" aria-label="Rechercher" />
      <input aria-label="other" />
      {dialog && <div role="dialog" data-state="open" />}
    </>
  );
}

const setup = (path = "/live", dialog = false) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Harness dialog={dialog} />
    </MemoryRouter>,
  );

describe("useShortcuts", () => {
  it("ctrl+d opens history", async () => {
    setup();
    await userEvent.keyboard("{Control>}d{/Control}");
    expect(screen.getByTestId("where")).toHaveTextContent("/my-list?tab=history");
  });

  it("ignores ctrl+d while typing in an input", async () => {
    setup();
    await userEvent.click(screen.getByLabelText("other"));
    await userEvent.keyboard("{Control>}d{/Control}");
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/live$/);
  });

  it("ctrl+f focuses search even from an input", async () => {
    setup();
    await userEvent.click(screen.getByLabelText("other"));
    await userEvent.keyboard("{Control>}f{/Control}");
    expect(screen.getByLabelText("Rechercher")).toHaveFocus();
  });

  it("ctrl+s opens the categories view of the current page", async () => {
    setup("/movies");
    await userEvent.keyboard("{Control>}s{/Control}");
    expect(screen.getByTestId("where")).toHaveTextContent("/movies?view=categories");
  });

  it("ctrl+w toggles the movies chip via ?types=", async () => {
    setup("/my-list?tab=history");
    await userEvent.keyboard("{Control>}w{/Control}");
    expect(screen.getByTestId("where")).toHaveTextContent("/my-list?tab=history&types=0%2C2");
  });

  it("ignores shortcuts while a modal dialog is open", async () => {
    setup("/live", true);
    await userEvent.keyboard("{Control>}d{/Control}");
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/live$/);
  });

  it("does not bind the type toggles to meta", async () => {
    setup("/my-list?tab=history");
    await userEvent.keyboard("{Meta>}w{/Meta}");
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/my-list\?tab=history$/);
  });
});
