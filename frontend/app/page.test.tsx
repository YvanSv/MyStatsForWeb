/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "./constants/locales/lang";
import { FRONT_ROUTES } from "./constants/routes";
import HomePage from "./page";
import { OPEN_LIBRARY_SEARCH } from "./components/LibrarySearch";
import { cacheKey, localDateKey, writeCache } from "./services/cache";

const dict = languages.fr.home;

const h = vi.hoisted(() => ({
  push: vi.fn(),
  user: null as any,
  getHomeData: vi.fn(),
  refreshUserData: vi.fn(),
  getTodayStats: vi.fn(),
  getWeeklyStats: vi.fn(),
  getSmartPlaylist: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock("./context/languageContext", async () => {
  const { languages } = await import("./constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("./context/authContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("./hooks/useApiAllDatas", () => ({ useApiAllDatas: () => ({ getHomeData: h.getHomeData }) }));
vi.mock("./hooks/useApiMyDatas", () => ({
  useApiMyDatas: () => ({ refreshUserData: h.refreshUserData, getTodayStats: h.getTodayStats, getWeeklyStats: h.getWeeklyStats, getSmartPlaylist: h.getSmartPlaylist }),
}));

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const GLOBAL = { users: 1234, streams: 9876543, tracks: 4200, albums: 310, artists: 55 };
const WEEKLY = {
  start_date: "2026-12-06", end_date: "2026-12-12", minutes: 90, previous_minutes: 60,
  rising_artist: { id: 8, name: "Bekar", extra_streams: 4 },
  discoveries: [{ id: 15, name: "Nouveau groupe" }],
};
const loggedIn = (id = 1, spotifyLinked = true) => ({
  is_logged_in: true,
  id,
  user_name: "Yvan",
  providers: { SPOTIFY: { has: spotifyLinked, email: null } },
});

/** Valeur (ou squelette de chargement) affichée à côté de ce libellé. */
const statValue = (label: string) => {
  const labelEl = screen.getByText(label);
  return labelEl.parentElement!.firstElementChild!.textContent;
};

const renderHome = async () => {
  let utils!: ReturnType<typeof render>;
  await act(async () => { utils = render(<HomePage />); });
  return utils;
};

beforeEach(() => {
  h.push.mockReset();
  h.getHomeData.mockReset();
  h.refreshUserData.mockReset();
  h.getTodayStats.mockReset();
  h.getWeeklyStats.mockReset();
  h.getSmartPlaylist.mockReset().mockImplementation(async (kind: string) => ({ kind, size: 30, cutoff: null, tracks: [] }));
  h.user = null;
  h.getHomeData.mockResolvedValue(GLOBAL);
  h.refreshUserData.mockResolvedValue(undefined);
  h.getTodayStats.mockResolvedValue({ nb_streams: 12, nb_minutes: 3456 });
  h.getWeeklyStats.mockResolvedValue(WEEKLY);
});

afterEach(() => { vi.restoreAllMocks(); });

describe("HomePage - visiteur déconnecté", () => {
  it("affiche le hero, les libellés de stats et la section technique", async () => {
    await renderHome();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(dict.hero1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(`${dict.hero2}.`);
    expect(screen.getByText(new RegExp(dict.herop1))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(dict.herop2))).toBeInTheDocument();
    for (const l of [dict.stats1, dict.stats2, dict.stats3, dict.stats4, dict.stats5]) {
      expect(screen.getByText(l)).toBeInTheDocument();
    }
    expect(screen.getByRole("heading", { level: 2, name: dict.techtitre })).toBeInTheDocument();
    for (const tech of ["Next.js", "FastAPI", "SQLModel", "PostgreSQL"]) {
      expect(screen.getByText(tech)).toBeInTheDocument();
    }
  });

  it("n'affiche ni activité du jour ni partage de résumé", async () => {
    await renderHome();
    expect(screen.queryByText(dict.today)).toBeNull();
    expect(screen.queryByText(dict.todayTime)).toBeNull();
    expect(screen.queryByRole("link", { name: dict.btnShare })).toBeNull();
  });

  it("ne charge pas les stats du jour", async () => {
    await renderHome();
    expect(h.refreshUserData).not.toHaveBeenCalled();
    expect(h.getTodayStats).not.toHaveBeenCalled();
    expect(h.getWeeklyStats).not.toHaveBeenCalled();
  });

  it("traite user null et user sans is_logged_in comme déconnecté", async () => {
    h.user = { is_logged_in: false };
    await renderHome();
    expect(screen.queryByText(dict.today)).toBeNull();
    expect(h.refreshUserData).not.toHaveBeenCalled();
  });

  it("n'a qu'un seul élément main", async () => {
    const { container } = await renderHome();
    expect(container.querySelectorAll("main")).toHaveLength(1);
  });
});

describe("HomePage - stats globales", () => {
  it("affiche un squelette pendant le chargement puis les valeurs formatées fr-FR", async () => {
    const d = deferred<typeof GLOBAL>();
    h.getHomeData.mockReturnValue(d.promise);
    await renderHome();
    for (const l of [dict.stats1, dict.stats2, dict.stats3, dict.stats4, dict.stats5]) {
      expect(statValue(l)).toBe(dict.loading);
    }
    expect(screen.queryByText("...")).toBeNull();
    await act(async () => { d.resolve(GLOBAL); });
    const fmt = (n: number) => new Intl.NumberFormat("fr-FR").format(n);
    expect(statValue(dict.stats1)).toBe(fmt(GLOBAL.streams));
    expect(statValue(dict.stats2)).toBe(fmt(GLOBAL.users));
    expect(statValue(dict.stats3)).toBe(fmt(GLOBAL.tracks));
    expect(statValue(dict.stats4)).toBe(fmt(GLOBAL.albums));
    expect(statValue(dict.stats5)).toBe(fmt(GLOBAL.artists));
  });

  it("sépare les milliers par une espace (pas de virgule)", async () => {
    await renderHome();
    const v = statValue(dict.stats1)!;
    expect(v).not.toContain(",");
    expect(v.replace(/\s/g, " ")).toBe("9 876 543");
  });

  it("arrondit les décimales (maximumFractionDigits: 0)", async () => {
    h.getHomeData.mockResolvedValue({ ...GLOBAL, users: 1234.6, streams: 0.4 });
    await renderHome();
    expect(statValue(dict.stats2).replace(/\s/g, " ")).toBe("1 235");
    expect(statValue(dict.stats1)).toBe("0");
  });

  it("affiche 0 pour des compteurs à zéro", async () => {
    h.getHomeData.mockResolvedValue({ users: 0, streams: 0, tracks: 0, albums: 0, artists: 0 });
    await renderHome();
    expect(statValue(dict.stats3)).toBe("0");
  });

  it("n'appelle getHomeData qu'une fois au montage", async () => {
    await renderHome();
    expect(h.getHomeData).toHaveBeenCalledTimes(1);
  });

  it("se redéclenche quand la référence de getHomeData change", async () => {
    const { rerender } = await renderHome();
    const next = vi.fn().mockResolvedValue({ ...GLOBAL, users: 7 });
    const original = h.getHomeData;
    h.getHomeData = next;
    await act(async () => { rerender(<HomePage />); });
    h.getHomeData = original;
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("ne replante pas et revient aux valeurs initiales (0) si l'API échoue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.getHomeData.mockRejectedValue(new Error("boom"));
    await renderHome();
    expect(statValue(dict.stats1)).toBe("0");
    expect(statValue(dict.stats5)).toBe("0");
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("ne reste pas bloqué sur le squelette après un échec", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.getHomeData.mockRejectedValue(new Error("boom"));
    await renderHome();
    expect(screen.queryByText(dict.loading)).toBeNull();
  });

  it("journalise l'échec de getHomeData et garde les valeurs initiales", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("home");
    h.getHomeData.mockRejectedValue(boom);
    await renderHome();
    expect(err).toHaveBeenCalledWith(expect.any(String), boom);
    expect(statValue(dict.stats1)).toBe("0");
  });

  it("ne plante pas si getHomeData renvoie null", async () => {
    h.getHomeData.mockResolvedValue(null);
    await expect(renderHome()).resolves.toBeDefined();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("ne plante pas si getHomeData renvoie un objet partiel", async () => {
    h.getHomeData.mockResolvedValue({ users: 5 });
    await renderHome();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(statValue(dict.stats2)).toBe("5");
  });
});

describe("HomePage - visiteur connecté", () => {
  beforeEach(() => { h.user = loggedIn(); });

  // La carte « Aujourd'hui »
  const todayBox = () => screen.getByRole("article", { name: dict.today });
  const todayLoading = () => todayBox().closest('[aria-busy="true"]');

  it("salue l'utilisateur par son nom dans l'unique titre de niveau 1", async () => {
    await renderHome();
    const titles = screen.getAllByRole("heading", { level: 1 });
    expect(titles).toHaveLength(1);
    expect(titles[0].textContent).toMatch(/^(Bonjour|Bonsoir), Yvan$/);
  });

  it("ne montre plus la présentation du site : ni hero, ni stats globales, ni technos", async () => {
    await renderHome();
    expect(screen.queryByText(new RegExp(dict.herop1))).toBeNull();
    expect(screen.queryByRole("button", { name: dict.btn1 })).toBeNull();
    expect(screen.queryByText(dict.stats1)).toBeNull();
    expect(screen.queryByText(dict.techtitre)).toBeNull();
    expect(h.getHomeData).not.toHaveBeenCalled();
  });

  it("le champ de recherche se remplit directement, sans ouvrir la fenêtre de recherche", async () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_LIBRARY_SEARCH, opened);
    await renderHome();
    const field = screen.getByRole("combobox", { name: dict.searchHint });
    await userEvent.setup().type(field, "da");
    window.removeEventListener(OPEN_LIBRARY_SEARCH, opened);
    expect(field).toHaveValue("da");
    expect(opened).not.toHaveBeenCalled();
  });

  it("affiche un squelette dans l'activité du jour avant la réponse, sans « ... »", async () => {
    const d = deferred<{ nb_streams: number; nb_minutes: number }>();
    h.getTodayStats.mockReturnValue(d.promise);
    await renderHome();
    expect(todayLoading()).not.toBeNull();
    expect(screen.queryByText("...")).toBeNull();
    await act(async () => { d.resolve({ nb_streams: 1, nb_minutes: 2 }); });
    expect(todayLoading()).toBeNull();
    expect(todayBox()).toHaveTextContent(`1 ${dict.todayStream}`);
    expect(todayBox()).toHaveTextContent(`2 min ${dict.todayTime}`);
  });

  it("affiche tout de suite les stats gardées de la dernière visite, puis les fraîches", async () => {
    writeCache(cacheKey(1, `home:today:${localDateKey()}`), { streams: 5, minutes: 60 });
    const d = deferred<{ nb_streams: number; nb_minutes: number }>();
    h.getTodayStats.mockReturnValue(d.promise);
    await renderHome();
    expect(todayLoading()).toBeNull();
    expect(todayBox()).toHaveTextContent(`5 ${dict.todayStreams}`);
    await act(async () => { d.resolve({ nb_streams: 7, nb_minutes: 90 }); });
    expect(todayBox()).toHaveTextContent(`7 ${dict.todayStreams}`);
  });

  it("ne montre pas les stats d'hier comme celles d'aujourd'hui", async () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    writeCache(cacheKey(1, `home:today:${localDateKey(yesterday)}`), { streams: 5, minutes: 60 });
    h.getTodayStats.mockReturnValue(new Promise(() => {}));
    await renderHome();
    expect(todayLoading()).not.toBeNull();
  });

  it("garde les stats d'un utilisateur pour lui seul", async () => {
    writeCache(cacheKey(2, `home:today:${localDateKey()}`), { streams: 5, minutes: 60 });
    h.getTodayStats.mockReturnValue(new Promise(() => {}));
    await renderHome();
    expect(todayLoading()).not.toBeNull();
  });

  it("appelle refreshUserData puis getTodayStats, dans cet ordre", async () => {
    const order: string[] = [];
    h.refreshUserData.mockImplementation(async () => { order.push("refresh"); });
    h.getTodayStats.mockImplementation(async () => { order.push("today"); return { nb_streams: 1, nb_minutes: 1 }; });
    await renderHome();
    expect(order).toEqual(["refresh", "today"]);
  });

  it("affiche les stats du jour sans synchroniser un compte Spotify non lié", async () => {
    h.user = loggedIn(1, false);
    await renderHome();
    expect(h.refreshUserData).not.toHaveBeenCalled();
    expect(h.getTodayStats).toHaveBeenCalledTimes(1);
    expect(h.getWeeklyStats).toHaveBeenCalledTimes(1);
    expect(todayBox()).toHaveTextContent(`12 ${dict.todayStreams}`);
  });

  it("synchronise Spotify quand le même utilisateur vient de lier son compte", async () => {
    h.user = loggedIn(1, false);
    const { rerender } = await renderHome();
    h.user = loggedIn();
    await act(async () => { rerender(<HomePage />); });
    expect(h.refreshUserData).toHaveBeenCalledTimes(1);
    expect(h.getTodayStats).toHaveBeenCalledTimes(2);
  });

  it("n'appelle pas getTodayStats tant que refreshUserData n'a pas terminé", async () => {
    const d = deferred<void>();
    h.refreshUserData.mockReturnValue(d.promise);
    await renderHome();
    expect(h.getTodayStats).not.toHaveBeenCalled();
    await act(async () => { d.resolve(); });
    expect(h.getTodayStats).toHaveBeenCalledTimes(1);
  });

  it("affiche les stats du jour : écoutes et durée en heures", async () => {
    await renderHome();
    expect(todayBox()).toHaveTextContent(`12 ${dict.todayStreams}`);
    expect(todayBox()).toHaveTextContent(`57 h 36 ${dict.todayTime}`);
  });

  it("compare la journée à la moyenne quotidienne des 7 derniers jours", async () => {
    await renderHome();
    // 90 min sur 7 jours : 13 min par jour
    expect(todayBox()).toHaveTextContent(`${dict.feed.aboveAverage} 13 min ${dict.perDay}.`);
  });

  it("affiche la section de partage avec ses textes et un lien vers le résumé", async () => {
    await renderHome();
    expect(screen.getByRole("article", { name: dict.shareTitle })).toBeInTheDocument();
    expect(screen.getByText(dict.shareSub)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: dict.btnShare })).toHaveAttribute("href", FRONT_ROUTES.RESUME);
  });

  it("affiche « – » dans l'activité du jour si refreshUserData échoue, sans planter", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.refreshUserData.mockRejectedValue(new Error("refresh"));
    await renderHome();
    expect(h.getTodayStats).not.toHaveBeenCalled();
    expect(todayBox()).toHaveTextContent(`– ${dict.todayStreams}`);
    expect(todayBox()).toHaveTextContent(`– ${dict.todayTime}`);
    expect(screen.getByRole("link", { name: new RegExp(WEEKLY.rising_artist.name) })).toBeVisible();
  });

  it("affiche la comparaison en heures, l'artiste en hausse et les découvertes avec leurs liens", async () => {
    await renderHome();
    const overview = within(screen.getByRole("region", { name: dict.weekly.title }));
    expect(within(screen.getByRole("article", { name: new RegExp(dict.feed.weekLabel) })).getByText("1 h 30")).toBeVisible();
    expect(screen.getByRole("article", { name: new RegExp(dict.feed.weekLabel) })).toHaveTextContent(`30 min ${dict.feed.more}.`);
    expect(overview.getByRole("link", { name: dict.weekly.viewTracks })).toHaveAttribute("href", "/my/tracks?date_min=2026-12-06&date_max=2026-12-12&sort=total_minutes&direction=desc");
    expect(overview.getByRole("link", { name: dict.weekly.compareWeeks })).toHaveAttribute("href", "/my/compare?start_b=2026-12-06&end_b=2026-12-12");
    expect(overview.getByRole("link", { name: /Bekar/ })).toHaveAttribute("href", "/my/artists/8");
    expect(overview.getByRole("link", { name: "Nouveau groupe" })).toHaveAttribute("href", "/my/artists/15");
  });

  it("mène à l'artiste en hausse par sa phrase et par sa photo", async () => {
    await renderHome();
    const artist = screen.getByRole("link", { name: /Bekar/ });
    expect(artist).toHaveTextContent(`${dict.feed.risingBefore} Bekar`);
    // La photo est un doublon du lien : cliquable, mais hors tabulation et lecteurs d'écran
    const photo = [...document.querySelectorAll('a[href="/my/artists/8"]')].find((link) => link !== artist)!;
    expect(photo).toHaveAttribute("tabindex", "-1");
    expect(photo).toHaveAttribute("aria-hidden", "true");
  });

  it("affiche les états vides si aucun artiste ne se démarque", async () => {
    h.getWeeklyStats.mockResolvedValue({ ...WEEKLY, minutes: 0, previous_minutes: 0, rising_artist: null, discoveries: [] });
    await renderHome();
    // Rien à raconter : ces sections ne s'affichent pas
    expect(screen.queryByRole("article", { name: dict.weekly.risingArtist })).toBeNull();
    expect(screen.queryByRole("article", { name: dict.weekly.discoveries })).toBeNull();
    expect(screen.getByRole("article", { name: new RegExp(dict.feed.weekLabel) })).toHaveTextContent(dict.feed.same);
  });

  it("affiche « – » si getTodayStats échoue, sans planter", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.getTodayStats.mockRejectedValue(new Error("today"));
    await renderHome();
    expect(todayBox()).toHaveTextContent(`– ${dict.todayStreams}`);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("ne plante pas si getTodayStats renvoie null", async () => {
    h.getTodayStats.mockResolvedValue(null);
    await expect(renderHome()).resolves.toBeDefined();
    expect(todayBox()).toHaveTextContent(`0 ${dict.todayStreams}`);
  });

  it("ne plante pas si getTodayStats renvoie des champs absents", async () => {
    h.getTodayStats.mockResolvedValue({});
    await renderHome();
    expect(todayBox()).toHaveTextContent("0 min");
  });

  it("ne recharge pas les stats du jour quand l'objet user est recréé pour le même utilisateur", async () => {
    const { rerender } = await renderHome();
    expect(h.refreshUserData).toHaveBeenCalledTimes(1);
    h.user = loggedIn();
    await act(async () => { rerender(<HomePage />); });
    expect(h.refreshUserData).toHaveBeenCalledTimes(1);
    expect(h.getTodayStats).toHaveBeenCalledTimes(1);
  });

  it("recharge les stats du jour quand un autre utilisateur se connecte, avec un squelette entre-temps", async () => {
    const { rerender } = await renderHome();
    const d = deferred<void>();
    h.refreshUserData.mockReturnValue(d.promise);
    h.user = loggedIn(2);
    await act(async () => { rerender(<HomePage />); });
    expect(todayLoading()).not.toBeNull();
    await act(async () => { d.resolve(); });
    expect(h.refreshUserData).toHaveBeenCalledTimes(2);
    expect(h.getTodayStats).toHaveBeenCalledTimes(2);
  });

  it("ne reboucle pas : un seul appel de chaque après plusieurs rendus", async () => {
    const { rerender } = await renderHome();
    for (let i = 0; i < 3; i++) await act(async () => { rerender(<HomePage />); });
    expect(h.refreshUserData).toHaveBeenCalledTimes(1);
    expect(h.getTodayStats).toHaveBeenCalledTimes(1);
  });

  it("se relance quand la référence de getTodayStats change", async () => {
    const { rerender } = await renderHome();
    h.getTodayStats = vi.fn().mockResolvedValue({ nb_streams: 99, nb_minutes: 1 });
    await act(async () => { rerender(<HomePage />); });
    expect(h.getTodayStats).toHaveBeenCalledTimes(1);
    expect(todayBox()).toHaveTextContent(`99 ${dict.todayStreams}`);
  });

  it("charge les stats du jour après une connexion (déconnecté -> connecté)", async () => {
    h.user = null;
    const { rerender } = await renderHome();
    expect(h.refreshUserData).not.toHaveBeenCalled();
    h.user = loggedIn();
    await act(async () => { rerender(<HomePage />); });
    expect(h.refreshUserData).toHaveBeenCalledTimes(1);
    expect(screen.getByText(dict.today)).toBeInTheDocument();
  });

  it("revient à la présentation après une déconnexion", async () => {
    const { rerender } = await renderHome();
    h.user = null;
    await act(async () => { rerender(<HomePage />); });
    expect(screen.queryByText(dict.today)).toBeNull();
    expect(h.getHomeData).toHaveBeenCalledTimes(1);
    expect(statValue(dict.stats2).replace(/\s/g, " ")).toBe("1 234");
  });

  it("journalise l'échec de refreshUserData avec console.error", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("refresh");
    h.refreshUserData.mockRejectedValue(boom);
    await renderHome();
    expect(err).toHaveBeenCalledWith(expect.any(String), boom);
  });

  it("journalise l'échec de getTodayStats avec console.error", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("today");
    h.getTodayStats.mockRejectedValue(boom);
    await renderHome();
    expect(err).toHaveBeenCalledWith(expect.any(String), boom);
  });
});

describe("HomePage - navigation", () => {
  it("le bouton principal du hero mène à la connexion", async () => {
    const user = userEvent.setup();
    await renderHome();
    await user.click(screen.getByRole("button", { name: dict.btn1 }));
    expect(h.push).toHaveBeenCalledWith(FRONT_ROUTES.AUTH);
  });

  it("le bouton 'En savoir plus' déclenche une navigation", async () => {
    const user = userEvent.setup();
    await renderHome();
    await user.click(screen.getByRole("button", { name: new RegExp(dict.learnMore) }));
    expect(h.push).toHaveBeenCalledWith(FRONT_ROUTES.HELP);
  });
});

describe("HomePage - accessibilité", () => {
  it("expose un unique h1 et des boutons nommés", async () => {
    await renderHome();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("button", { name: dict.btn1 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(dict.learnMore) })).toBeInTheDocument();
  });

  it("expose le landmark main", async () => {
    await renderHome();
    expect(screen.getByRole("main")).toBeInTheDocument();
  });

  it("l'ordre de tabulation suit l'ordre visuel (hero puis section technique)", async () => {
    const user = userEvent.setup();
    await renderHome();
    await user.tab();
    expect(screen.getByRole("button", { name: dict.btn1 })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: new RegExp(dict.learnMore) })).toHaveFocus();
  });

  it("pour un connecté, la recherche puis le classement de la semaine sont les premiers éléments focalisables", async () => {
    h.user = loggedIn();
    const user = userEvent.setup();
    await renderHome();
    await user.tab();
    expect(screen.getByRole("combobox", { name: dict.searchHint })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("link", { name: dict.weekly.viewTracks })).toHaveFocus();
  });

  it("chaque carte de stat associe valeur et libellé dans le même conteneur", async () => {
    await renderHome();
    const main = screen.getByRole("main");
    const card = screen.getByText(dict.stats4).parentElement!;
    expect(within(main).getByText(dict.stats4)).toBe(card.lastElementChild);
    expect(card.children).toHaveLength(2);
  });
});
