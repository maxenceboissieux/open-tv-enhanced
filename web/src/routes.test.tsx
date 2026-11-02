import { act, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { routes } from "./routes";

vi.mock("@/features/sources/SetupPage", () => ({ SetupPage: () => <div>setup</div> }));
vi.mock("@/components/layout/AppShell", async () => {
  const { Outlet } = await import("react-router");
  return { AppShell: () => <Outlet /> };
});
vi.mock("@/features/home/HomePage", () => ({ HomePage: () => <div>home</div> }));
vi.mock("@/features/browse/BrowsePage", () => ({ BrowsePage: () => <div>browse</div> }));
vi.mock("@/features/settings/SettingsPage", () => ({ SettingsPage: () => <div>settings</div> }));

afterEach(() => vi.restoreAllMocks());

it("scrolls to the top when navigating to a new route", async () => {
  const scrollTo = vi.fn();
  window.scrollTo = scrollTo as never;
  const router = createMemoryRouter(routes, { initialEntries: ["/"] });
  render(<RouterProvider router={router} />);
  scrollTo.mockClear();
  await act(() => router.navigate("/movies"));
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
});
