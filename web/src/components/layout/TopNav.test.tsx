import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { TopNav } from "./TopNav";

// jsdom has no layout: assert the responsive contract through the classes.
it("keeps links on one line and collapses the search field below 900px", () => {
  render(
    <MemoryRouter>
      <TopNav />
    </MemoryRouter>,
  );
  expect(screen.getByRole("navigation")).toHaveClass("whitespace-nowrap", "shrink-0");
  const input = screen.getByLabelText("Rechercher");
  expect(input).toHaveClass("w-9", "focus:w-56", "min-[900px]:w-56");
});
