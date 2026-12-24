import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../constants/locales/lang";
import { FRONT_ROUTES } from "../constants/routes";
import MyPage from "./page";
import { scatterLayout } from "./CoverScatter";
import { apiRequest } from "../services/api";

const dict = languages.fr.rankingcategories;

const h = vi.hoisted(() => ({ push: vi.fn(), user: { id: 1 } as { id: number } | null }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("../components/auth/ProtectedRoute", () => ({
  default: ({ children, skeleton }: { children: React.ReactNode; skeleton: React.ReactNode }) =>
    h.user ? <>{children}</> : <div data-testid="skeleton">{skeleton}</div>,
}));

vi.mock("../services/api", () => ({ apiRequest: vi.fn() }));
vi.mock("../context/authContext", () => ({ useCurrentUserId: () => 1 }));
const request = vi.mocked(apiRequest);

beforeEach(() => {
  localStorage.clear();
  request.mockReset().mockResolvedValue({ tracks: [], albums: [], artists: [] });
  h.push.mockReset();
  h.user = { id: 1 };
});

describe("MyPage", () => {
  it("affiche les trois catégories avec le libellé de la langue", () => {
    render(<MyPage />);
    for (const label of [dict.tracks, dict.albums, dict.artists]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getAllByText(dict.viewRanking)).toHaveLength(3);
  });

  it("affiche le squelette quand l'utilisateur n'est pas connecté", () => {
    h.user = null;
    render(<MyPage />);
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(screen.queryByText(dict.tracks)).toBeNull();
  });

  it.each([
    ["tracks", "/tracks"],
    ["albums", "/albums"],
    ["artists", "/artists"],
  ] as const)("un clic sur %s ouvre le classement correspondant", async (key, path) => {
    const user = userEvent.setup();
    render(<MyPage />);
    await user.click(screen.getByText(dict[key]));
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith(`${FRONT_ROUTES.MY_RANKINGS}${path}`);
  });

  it("les catégories sont utilisables au clavier (focus + Entrée)", async () => {
    const user = userEvent.setup();
    render(<MyPage />);
    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
    await user.keyboard("{Enter}");
    expect(h.push).toHaveBeenCalledWith(`${FRONT_ROUTES.MY_RANKINGS}/tracks`);
  });

  it("expose chaque catégorie comme un lien ou un bouton nommé", () => {
    render(<MyPage />);
    for (const label of [dict.tracks, dict.albums, dict.artists]) {
      const el = screen.getByRole("button", { name: new RegExp(label) });
      expect(el).toBeInTheDocument();
    }
  });
});

describe("fond des catégories", () => {
  it("éparpille les images du top de chaque catégorie, rondes pour les artistes", async () => {
    const images = (prefix: string) => Array.from({ length: 12 }, (_, i) => `${prefix}${i}.jpg`);
    request.mockResolvedValue({ tracks: images("t"), albums: images("a"), artists: images("p").slice(0, 3) });
    render(<MyPage />);
    const scatters = await screen.findAllByTestId("cover-scatter");
    expect(scatters).toHaveLength(3);
    const covers = scatters.map(scatter => [...scatter.querySelectorAll("img")]);
    expect(covers.map(list => list.length)).toEqual([12, 12, 3]);
    expect(covers[0][0]).toHaveAttribute("src", "t0.jpg");
    expect(covers[2][0]).toHaveClass("rounded-full");
    expect(covers[0][0]).not.toHaveClass("rounded-full");
    // Décoratif : masqué aux lecteurs d'écran
    expect(scatters[0]).toHaveAttribute("aria-hidden", "true");
  });

  it("tire une nouvelle disposition à chaque survol", async () => {
    request.mockResolvedValue({ tracks: Array.from({ length: 12 }, (_, i) => `t${i}.jpg`), albums: [], artists: [] });
    render(<MyPage />);
    const [scatter] = await screen.findAllByTestId("cover-scatter");
    const positions = () => [...scatter.querySelectorAll("img")].map(img => `${img.style.left}|${img.style.top}`).join(",");
    const button = screen.getByText(dict.tracks).closest("button")!;
    const user = userEvent.setup();
    await user.hover(button);
    const first = positions();
    await user.unhover(button);
    await user.hover(button);
    expect(positions()).not.toBe(first);
  });

  it("garde le fond coloré seul quand il n'y a pas d'image", async () => {
    render(<MyPage />);
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.queryByTestId("cover-scatter")).toBeNull();
  });

  it("dispose les images au hasard, mais pareil pour une même graine, sans sortir du cadre", () => {
    const first = scatterLayout(12, "tracks:2026-12-24");
    expect(scatterLayout(12, "tracks:2026-12-24")).toEqual(first);
    expect(scatterLayout(12, "albums:2026-12-24")).not.toEqual(first);
    for (const place of first) {
      expect(place.left).toBeGreaterThan(0); expect(place.left).toBeLessThan(100);
      expect(place.top).toBeGreaterThan(0); expect(place.top).toBeLessThan(100);
      expect(Math.abs(place.rotate)).toBeLessThanOrEqual(25);
    }
    // Une case différente par image : elles couvrent toute la surface au lieu de s'empiler au même endroit
    const cells = first.map(place => `${Math.floor(place.left / (100 / 3))}:${Math.floor(place.top / 25)}`);
    expect(new Set(cells).size).toBe(12);
    // Les plus écoutées passent au-dessus
    expect(first[0].zIndex).toBeGreaterThan(first[11].zIndex);
  });
});

