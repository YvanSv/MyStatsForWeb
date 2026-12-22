import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { languages } from "../constants/locales/lang";
import { FRONT_ROUTES } from "../constants/routes";
import { TECHNOS } from "../constants/technos";
import AboutPage from "./page";

const h = vi.hoisted(() => ({ lang: "fr" as "fr" | "en", isLoggedIn: false }));
vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages[h.lang], language: h.lang, changeLanguage: vi.fn() }) };
});
vi.mock("../context/authContext", () => ({ useAuth: () => ({ isLoggedIn: h.isLoggedIn }) }));

const d = languages.fr.about;
const section = (title: string) => screen.getByRole("heading", { level: 2, name: title }).closest("section")!;

beforeEach(() => {
  h.lang = "fr";
  h.isLoggedIn = false;
});

describe("AboutPage", () => {
  it("affiche l'accroche et l'introduction", () => {
    render(<AboutPage />);
    expect(screen.getByRole("heading", { level: 1, name: d.subtitle })).toBeInTheDocument();
    expect(screen.getByText(d.title)).toBeInTheDocument();
    expect(screen.getByText(d.intro1)).toBeInTheDocument();
    expect(screen.getByText(d.intro2)).toBeInTheDocument();
  });

  it("déconnecté : invite à commencer et au classement global", () => {
    render(<AboutPage />);
    expect(screen.getByRole("link", { name: d.ctaStart })).toHaveAttribute("href", FRONT_ROUTES.AUTH);
    expect(screen.getByRole("link", { name: d.ctaGlobal })).toHaveAttribute("href", FRONT_ROUTES.GLOBAL_TRACKS);
    expect(screen.queryByRole("link", { name: d.privacyLink })).toBeNull();
  });

  it("connecté : mène aux classements, à l'import et aux réglages de confidentialité", () => {
    h.isLoggedIn = true;
    render(<AboutPage />);
    expect(screen.getByRole("link", { name: d.ctaRankings })).toHaveAttribute("href", FRONT_ROUTES.MY_RANKINGS);
    expect(screen.getByRole("link", { name: d.ctaImport })).toHaveAttribute("href", FRONT_ROUTES.IMPORT);
    expect(screen.getByRole("link", { name: d.privacyLink })).toHaveAttribute("href", FRONT_ROUTES.PROFILE_EDIT);
    expect(screen.queryByRole("link", { name: d.ctaStart })).toBeNull();
  });

  it("explique le fonctionnement en trois étapes ordonnées", () => {
    render(<AboutPage />);
    const steps = within(section(d.stepsTitle)).getAllByRole("listitem");
    expect(steps.map((s) => within(s).getByRole("heading", { level: 3 }).textContent))
      .toEqual([d.steps.import.title, d.steps.enrich.title, d.steps.explore.title]);
  });

  it("liste les fonctionnalités, avec un lien quand une page les montre", () => {
    render(<AboutPage />);
    const items = within(section(d.featuresTitle)).getAllByRole("listitem");
    expect(items).toHaveLength(Object.keys(d.features).length);
    expect(screen.getByRole("link", { name: new RegExp(d.features.global.title) })).toHaveAttribute("href", FRONT_ROUTES.GLOBAL_TRACKS);
    expect(screen.getByRole("link", { name: new RegExp(d.features.share.title) })).toHaveAttribute("href", FRONT_ROUTES.RESUME);
    expect(screen.queryByRole("link", { name: new RegExp(d.features.dashboard.title) })).toBeNull();
  });

  it("explique la note avec ses trois composantes", () => {
    render(<AboutPage />);
    const s = section(d.ratingTitle);
    for (const text of [d.ratingIntro, d.ratingText, d.ratingMinutes, d.ratingStreams, d.ratingEngagement]) {
      expect(within(s).getByText(text)).toBeInTheDocument();
    }
  });

  it("présente les sections que l'on peut masquer du profil", () => {
    render(<AboutPage />);
    const perms = within(section(d.privacyTitle)).getAllByRole("listitem").map((i) => i.textContent);
    expect(perms).toEqual(Object.values(d.privacyPerms));
  });

  it("affiche les technologies du projet", () => {
    render(<AboutPage />);
    expect(within(section(d.stackTitle)).getAllByRole("listitem").map((i) => i.textContent)).toEqual(TECHNOS);
  });

  it("renvoie vers la FAQ et l'accueil", () => {
    render(<AboutPage />);
    expect(screen.getByRole("link", { name: d.faqLink })).toHaveAttribute("href", FRONT_ROUTES.HELP);
    expect(screen.getByRole("link", { name: d.backHome })).toHaveAttribute("href", FRONT_ROUTES.ACCUEIL);
  });

  it("s'affiche en anglais quand la langue est en", () => {
    h.lang = "en";
    render(<AboutPage />);
    expect(screen.getByRole("heading", { level: 1, name: languages.en.about.subtitle })).toBeInTheDocument();
    expect(screen.queryByText(d.intro1)).toBeNull();
  });

  it("les textes fr et en ont les mêmes clés et aucun n'est vide", () => {
    const leaves = (o: object, prefix = ""): [string, unknown][] => Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === "object" ? leaves(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v] as [string, unknown]]);
    const fr = leaves(languages.fr.about), en = leaves(languages.en.about);
    expect(fr.map(([k]) => k).sort()).toEqual(en.map(([k]) => k).sort());
    for (const [key, value] of [...fr, ...en]) {
      expect(typeof value, key).toBe("string");
      expect((value as string).trim().length, key).toBeGreaterThan(0);
    }
  });
});
