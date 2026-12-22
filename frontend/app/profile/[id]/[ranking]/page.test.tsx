import { describe, expect, it, vi } from "vitest";
import ProfileRankingPage from "./page";

const h = vi.hoisted(() => ({ notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND") }) }));
vi.mock("next/navigation", () => ({ notFound: h.notFound }));
vi.mock("./client", () => ({ default: () => null }));

const page = (ranking: string) => ProfileRankingPage({ params: Promise.resolve({ id: "yvan", ranking }) });

describe("page de classement d'un profil", () => {
  it.each([["tracks", "track"], ["albums", "album"], ["artists", "artist"]])("%s → classement des %s", async (segment, type) => {
    const element = await page(segment);
    expect(element.props).toEqual({ id: "yvan", type });
  });

  it("404 pour un segment inconnu", async () => {
    await expect(page("playlists")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
