import { beforeEach, describe, expect, it } from "vitest";
import { countryLabel, countryOptions, loadPageCountry, resetPageCountries, savePageCountry } from "./countries";

beforeEach(() => localStorage.clear());

describe("countryLabel", () => {
  it("names known codes and keeps unknown ones as is", () => {
    expect(countryLabel("FR")).toBe("FR · France");
    expect(countryLabel("CA")).toBe("CA · Canada");
    expect(countryLabel("QC")).toBe("QC · Québec");
    expect(countryLabel("US")).toBe("US · États-Unis");
    expect(countryLabel("EX")).toBe("EX");
  });
});

describe("page country", () => {
  it("is remembered per page, an explicit Tous included", () => {
    expect(loadPageCountry("live")).toBeUndefined();
    savePageCountry("live", "FR");
    savePageCountry("movies", "US");
    expect(loadPageCountry("live")).toBe("FR");
    expect(loadPageCountry("movies")).toBe("US");
    expect(loadPageCountry("series")).toBeUndefined();
    savePageCountry("live", null);
    expect(loadPageCountry("live")).toBeNull();
  });

  it("is forgotten when the default country changes", () => {
    savePageCountry("live", null);
    savePageCountry("series", "US");
    resetPageCountries();
    expect(loadPageCountry("live")).toBeUndefined();
    expect(loadPageCountry("series")).toBeUndefined();
  });
});

describe("countryOptions", () => {
  const list = [
    { code: "US", count: 105, channels: 900 },
    { code: "FR", count: 61, channels: 2593 },
  ];
  it("counts channels in the all view, sorted by that count", () => {
    expect(countryOptions(list, "all")).toEqual([
      { code: "FR", label: "FR · France", n: 2593 },
      { code: "US", label: "US · États-Unis", n: 900 },
    ]);
  });
  it("counts categories in the categories view", () => {
    expect(countryOptions(list, "categories").map((o) => [o.code, o.n])).toEqual([["US", 105], ["FR", 61]]);
  });
});
