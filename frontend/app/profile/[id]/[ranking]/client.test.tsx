import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { languages } from "@/app/constants/locales/lang";
import ProfileRanking from "./client";

const h = vi.hoisted(() => ({
  getProfileRanking: vi.fn(),
  getProfileRankingMetadata: vi.fn(),
  getSimpleProfile: vi.fn(),
  useRankingLogic: vi.fn(),
  viewProps: { current: null as Record<string, unknown> | null },
  auth: { user: null as null | { id: number; slug: string } },
}));

vi.mock("@/app/hooks/useProfile", () => ({
  getProfileRanking: h.getProfileRanking,
  getProfileRankingMetadata: h.getProfileRankingMetadata,
  getSimpleProfile: h.getSimpleProfile,
}));
vi.mock("@/app/hooks/useRankingLogic", () => ({ useRankingLogic: (...args: unknown[]) => h.useRankingLogic(...args) }));
vi.mock("@/app/components/rankings/RankingView", () => ({
  default: (props: Record<string, unknown>) => { h.viewProps.current = props; return <div data-testid="ranking-view"/> },
}));
vi.mock("@/app/context/authContext", () => ({ useAuth: () => h.auth }));
vi.mock("@/app/context/languageContext", async () => {
  const { languages } = await import("@/app/constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});

const logic = {
  items: [{ id: 1, title: "10'" }], status: { loading: false, hasMore: true, offset: 0 },
  currentSort: { sort: "rating", direction: "desc" }, filterConfig: {}, handleSort: vi.fn(), fetchData: vi.fn(),
};

const renderRanking = async (id = "yvan", type: "track" | "album" | "artist" = "album") => {
  render(<ProfileRanking id={id} type={type}/>);
  await act(async () => {});
};

beforeEach(() => {
  vi.clearAllMocks();
  h.auth.user = null;
  h.useRankingLogic.mockReturnValue(logic);
  h.getSimpleProfile.mockResolvedValue({ display_name: "Yvan" });
});

describe("classement complet d'un profil", () => {
  it("charge le classement du profil pour le type demandé et le nomme d'après son propriétaire", async () => {
    await renderRanking("yvan", "album");
    const [fetchItems, fetchMetadata, type] = h.useRankingLogic.mock.calls[0];
    expect(type).toBe("album");
    fetchItems({ sort: "rating" });
    expect(h.getProfileRanking).toHaveBeenCalledWith("yvan", "album", { sort: "rating" });
    fetchMetadata();
    expect(h.getProfileRankingMetadata).toHaveBeenCalledWith("yvan", "album");
    expect(h.getSimpleProfile).toHaveBeenCalledWith("yvan");
    expect(h.viewProps.current).toMatchObject({ title: languages.fr.ranking.allthe, type: "album", owner: "Yvan", items: logic.items });
  });

  it("liens vers les pages de détail pour toute personne connectée, pas pour un visiteur déconnecté", async () => {
    await renderRanking("yvan");
    expect(h.viewProps.current?.linkTo).toBe(false);
    h.auth.user = { id: 2, slug: "autre" };
    await renderRanking("yvan");
    expect(h.viewProps.current?.linkTo).toBe(true);
  });

  it("reste affiché si le nom du profil ne se charge pas", async () => {
    h.getSimpleProfile.mockRejectedValue(new Error("down"));
    await renderRanking();
    expect(screen.getByTestId("ranking-view")).toBeInTheDocument();
    expect(h.viewProps.current?.owner).toBeUndefined();
  });

  it("« charger plus » demande la page suivante", async () => {
    await renderRanking();
    (h.viewProps.current?.loadMore as () => void)();
    expect(logic.fetchData).toHaveBeenCalledWith(50, false);
  });
});
