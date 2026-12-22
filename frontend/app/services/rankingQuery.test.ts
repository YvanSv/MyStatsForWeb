import { describe, expect, it } from "vitest";
import { rankingQuery } from "./rankingQuery";

describe("rankingQuery", () => {
  it("met la pagination et le tri par défaut", () => {
    expect(rankingQuery()).toBe("offset=0&limit=50&sort=play_count&direction=desc");
  });

  it("garde les filtres renseignés, ignore les vides et laisse les filtres remplacer les défauts", () => {
    const params = new URLSearchParams(rankingQuery({ sort: "rating", offset: 50, track: "", artist: null, album: undefined, rating_min: 0 }));
    expect(Object.fromEntries(params)).toEqual({ offset: "50", limit: "50", sort: "rating", direction: "desc", rating_min: "0" });
  });
});
