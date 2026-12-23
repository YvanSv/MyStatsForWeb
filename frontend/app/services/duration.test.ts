import { describe, expect, it } from "vitest";
import { formatDuration, formatDurationDelta } from "./duration";

describe("formatDuration", () => {
  it("affiche les minutes sous une heure", () => {
    expect(formatDuration(0, "fr-FR")).toBe("0 min");
    expect(formatDuration(57.4, "fr-FR")).toBe("57 min");
  });
  it("passe en heures à partir de 60 minutes", () => {
    expect(formatDuration(60, "fr-FR")).toBe("1 h");
    expect(formatDuration(125, "fr-FR")).toBe("2 h 05");
    expect(formatDuration(130, "fr-FR")).toBe("2 h 10");
  });
  it("sépare les milliers d'heures selon la langue", () => {
    expect(formatDuration(1234 * 60, "fr-FR").replace(/\s/g, " ")).toBe("1 234 h");
    expect(formatDuration(1234 * 60, "en-US")).toBe("1,234 h");
  });
});

describe("formatDurationDelta", () => {
  it("signe l'écart", () => {
    expect(formatDurationDelta(30, "fr-FR")).toBe("+30 min");
    expect(formatDurationDelta(-70, "fr-FR")).toBe("−1 h 10");
    expect(formatDurationDelta(0.2, "fr-FR")).toBe("0 min");
  });
});
