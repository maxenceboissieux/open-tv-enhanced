import { describe, expect, it } from "vitest";
import { cleanDisplayName, placeholderFor } from "./display";

describe("cleanDisplayName", () => {
  it("strips country prefixes", () => {
    expect(cleanDisplayName("|Fr| TF1 HD")).toBe("TF1 HD");
    expect(cleanDisplayName("FR: BFM TV")).toBe("BFM TV");
    expect(cleanDisplayName("FR - Canal")).toBe("Canal");
    expect(cleanDisplayName("[UK] BBC One")).toBe("BBC One");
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
    expect(placeholderFor("!!!").initials).toBe("?");
  });
  it("is deterministic and a css gradient", () => {
    expect(placeholderFor("x").gradient).toBe(placeholderFor("x").gradient);
    expect(placeholderFor("x").gradient).toMatch(
      /^linear-gradient\(135deg, hsl\(\d+ 60% 35%\), hsl\(\d+ 70% 20%\)\)$/,
    );
  });
});
