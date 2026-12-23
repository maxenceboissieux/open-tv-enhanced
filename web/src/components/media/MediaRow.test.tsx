import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { MediaRow } from "./MediaRow";

describe("MediaRow", () => {
  it("navigates via router link on Tout voir", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<MediaRow title="Films" seeAllHref="/movies"><div>a</div><div>b</div></MediaRow>} />
          <Route path="/movies" element={<div>movies page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText(/Tout voir/));
    expect(screen.getByText("movies page")).toBeInTheDocument();
  });
});
