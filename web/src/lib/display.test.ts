import { describe, expect, it } from "vitest";
import { cleanDisplayName, episodeTitle, placeholderFor } from "./display";

describe("cleanDisplayName", () => {
  it("strips country prefixes", () => {
    expect(cleanDisplayName("|Fr| TF1 HD")).toBe("TF1 HD");
    expect(cleanDisplayName("FR: BFM TV", true)).toBe("BFM TV");
    expect(cleanDisplayName("FR - Canal", true)).toBe("Canal");
    expect(cleanDisplayName("UK - BBC One", true)).toBe("BBC One");
    expect(cleanDisplayName("[UK] BBC One")).toBe("BBC One");
  });
  it("handles flexible colon spacing", () => {
    expect(cleanDisplayName("FR:BFM TV", true)).toBe("BFM TV");
  });
  it("keeps real titles intact", () => {
    for (const t of ["Thor: Love and Thunder", "Dune: Part Two", "CSI: Miami", "Tron: Legacy", "Saw - The Final"]) {
      expect(cleanDisplayName(t)).toBe(t);
    }
  });
  it("only strips colon/dash prefixes for uppercase codes on live channels", () => {
    expect(cleanDisplayName("Thor: Love and Thunder", true)).toBe("Thor: Love and Thunder");
    expect(cleanDisplayName("FR: BFM TV")).toBe("FR: BFM TV");
  });
  it("keeps hyphenated names intact", () => {
    expect(cleanDisplayName("Sky-Sport")).toBe("Sky-Sport");
    expect(cleanDisplayName("Abu-Dhabi")).toBe("Abu-Dhabi");
    expect(cleanDisplayName("Al-Jazeera English")).toBe("Al-Jazeera English");
  });
  it("never returns an empty string", () => {
    expect(cleanDisplayName("|FR|")).toBe("|FR|");
    expect(cleanDisplayName("  |FR|  ")).toBe("|FR|");
  });
});

describe("placeholderFor", () => {
  it("computes initials on the cleaned name", () => {
    expect(placeholderFor("|FR| TF1 HD").initials).toBe("TH");
    expect(placeholderFor("M6").initials).toBe("M6");
    expect(placeholderFor("AZ - Pink.Butterfly-2024").initials).toBe("PB");
    expect(placeholderFor("!!!").initials).toBe("?");
  });
  it("is deterministic and a css gradient", () => {
    expect(placeholderFor("x").gradient).toBe(placeholderFor("x").gradient);
    expect(placeholderFor("x").gradient).toMatch(
      /^linear-gradient\(135deg, hsl\(\d+ 60% 35%\), hsl\(\d+ 70% 20%\)\)$/,
    );
  });
});

describe("episodeTitle", () => {
  it("keeps the episode code and its own title", () => {
    expect(episodeTitle("Bass X Machina (2026) FR - S01E01 - Until Then…I'm Bass Reeves")).toBe("Épisode 1 · Until Then…I'm Bass Reeves");
    expect(episodeTitle("La Comtesse de Monte-Cristo (2026) - S01E02 - Episode 2")).toBe("Épisode 2");
    expect(episodeTitle("Show s2e5: Pilot")).toBe("Épisode 5 · Pilot");
    expect(episodeTitle("Show - S01E07")).toBe("Épisode 7");
    expect(episodeTitle("|FR| Show 3")).toBe("Show 3");
  });
});
