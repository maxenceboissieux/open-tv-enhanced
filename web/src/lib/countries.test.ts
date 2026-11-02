import { beforeEach, describe, expect, it } from "vitest";
import { countryLabel, loadPageCountry, savePageCountry } from "./countries";

beforeEach(() => localStorage.clear());

describe("countryLabel", () => {
  it("names known codes and keeps unknown ones as is", () => {
    expect(countryLabel("FR")).toBe("FR · France");
    expect(countryLabel("CA")).toBe("CA · Canada");
    expect(countryLabel("US")).toBe("US · États-Unis");
    expect(countryLabel("EX")).toBe("EX");
  });
});

describe("page country", () => {
  it("is remembered per page", () => {
    expect(loadPageCountry("live")).toBeNull();
    savePageCountry("live", "FR");
    savePageCountry("movies", "US");
    expect(loadPageCountry("live")).toBe("FR");
    expect(loadPageCountry("movies")).toBe("US");
    expect(loadPageCountry("series")).toBeNull();
    savePageCountry("live", null);
    expect(loadPageCountry("live")).toBeNull();
  });
});
