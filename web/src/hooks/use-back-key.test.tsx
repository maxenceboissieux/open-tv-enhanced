import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useHotkeys } from "react-hotkeys-hook";
import { useState } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { ShortcutsDialog } from "@/components/layout/ShortcutsDialog";
import { useBackKey } from "./use-back-key";

function Harness({ dialog = false }: { dialog?: boolean }) {
  useBackKey();
  const l = useLocation();
  return (
    <>
      <div data-testid="where">{l.pathname}</div>
      <input id="global-search" aria-label="Rechercher" />
      <button data-nav-item>first</button>
      {dialog && <div role="dialog" data-state="open" />}
    </>
  );
}

const setup = (entries: string[], dialog = false, index?: number) =>
  render(
    <MemoryRouter initialEntries={entries} initialIndex={index}>
      <Harness dialog={dialog} />
    </MemoryRouter>,
  );

describe("useBackKey", () => {
  it("Backspace on a category page goes back", async () => {
    setup(["/live", "/browse/category/1"], false, 1);
    await userEvent.keyboard("{Backspace}");
    expect(screen.getByTestId("where")).toHaveTextContent("/live");
  });

  it("falls back to / when there is no history", async () => {
    setup(["/browse/category/1"]);
    await userEvent.keyboard("{Escape}");
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/$/);
  });

  it("Backspace inside an input does nothing", async () => {
    setup(["/live", "/browse/category/1"], false, 1);
    await userEvent.click(screen.getByLabelText("Rechercher"));
    await userEvent.keyboard("{Backspace}");
    expect(screen.getByTestId("where")).toHaveTextContent("/browse/category/1");
  });

  it("does not navigate while a dialog is open", async () => {
    setup(["/live", "/browse/category/1"], true, 1);
    await userEvent.keyboard("{Escape}{Backspace}");
    expect(screen.getByTestId("where")).toHaveTextContent("/browse/category/1");
  });

  it("Escape in the search input blurs it and focuses the first item", async () => {
    setup(["/live"]);
    await userEvent.click(screen.getByLabelText("Rechercher"));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByLabelText("Rechercher")).not.toHaveFocus();
    expect(screen.getByText("first")).toHaveFocus();
  });

  it("Escape on a non-browse page focuses the first item", async () => {
    setup(["/live"]);
    await userEvent.keyboard("{Escape}");
    expect(screen.getByText("first")).toHaveFocus();
  });
});

function Help() {
  const [open, setOpen] = useState(false);
  useHotkeys("f1", () => setOpen(true), { preventDefault: true, enableOnFormTags: true });
  return <ShortcutsDialog open={open} onOpenChange={setOpen} />;
}

describe("ShortcutsDialog", () => {
  it("F1 opens the shortcuts list", async () => {
    render(<Help />);
    await userEvent.keyboard("[F1]");
    expect(await screen.findByText("Raccourcis clavier")).toBeInTheDocument();
    expect(screen.getByText("Échap / Retour arrière")).toBeInTheDocument();
  });
});
