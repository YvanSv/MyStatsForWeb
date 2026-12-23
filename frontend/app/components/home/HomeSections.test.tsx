import { describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../../constants/locales/lang";
import type { WeeklyStats } from "../../hooks/apiTypes";
import type { PlaylistKind, SmartPlaylist } from "../../services/explore";
import HomeSections from "./HomeSections";

vi.mock("../../context/languageContext", async () => {
  const { languages } = await import("../../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("../SmartPlaylistDialog", () => ({
  default: ({ kind }: { kind: string }) => <div data-testid="playlist-dialog">{kind}</div>,
}));

const t = languages.fr;
const feed = t.home.feed;
const DAILY = ["06", "07", "08", "09", "10", "11", "12"].map((day, index) => ({ date: `2026-12-${day}`, minutes: index * 10 }));
const WEEKLY: WeeklyStats = {
  start_date: "2026-12-06", end_date: "2026-12-12", minutes: 210, previous_minutes: 150,
  rising_artist: { id: 8, name: "Bekar", extra_streams: 4, image: "https://img/bekar.jpg" },
  discoveries: [{ id: 15, name: "nouveau groupe", image: null }, { id: 16, name: "Avec image", image: "https://img/16.jpg" }],
  daily: DAILY,
};
const track = (id: number) => ({ id, name: `Titre ${id}`, plays: id, months: 1, rating: 5 - id, last_date: "2025-12-02",
  artist: `Artiste ${id}`, cover: id === 1 ? "https://img/c1.jpg" : null });
// « Il y a un an ce mois-ci » : 4 titres de décembre 2025 ; les autres playlists sont vides
const PLAYLISTS = async (kind: PlaylistKind): Promise<SmartPlaylist> => kind === "year_ago"
  ? { kind, size: 30, cutoff: "2025-12-01", tracks: [track(1), track(2), track(3), track(4)] }
  : { kind, size: 30, cutoff: null, tracks: [] };

const renderSections = async (props: Partial<Parameters<typeof HomeSections>[0]> = {}) => {
  await act(async () => {
    render(<HomeSections userId={1} today={{ streams: 3, minutes: 75 }} weekly={WEEKLY} loadPlaylist={PLAYLISTS} {...props} />);
  });
};

describe("HomeSections", () => {
  it("raconte la semaine en une phrase, avec l'écart et une barre par jour", async () => {
    await renderSections();
    const week = screen.getByRole("article", { name: /Cette semaine · 6 déc\. – 12 déc\./ });
    expect(week).toHaveTextContent(`${feed.weekBefore} 3 h 30 ${feed.weekAfter}`);
    expect(week).toHaveTextContent(`1 h ${feed.more}.`);
    expect(within(week).getByText("3 h 30")).toHaveClass("text-vert");
    const chart = screen.getByRole("list", { name: t.home.weekly.listeningTime });
    const days = within(chart).getAllByRole("listitem");
    expect(days).toHaveLength(7);
    expect(days[6]).toHaveTextContent("samedi 12 décembre : 1 h");
    // La journée la plus chargée remplit toute la hauteur, un jour sans écoute n'a pas de barre
    expect(days[6].querySelector<HTMLElement>(".bg-vert")!.style.height).toBe("100%");
    expect(days[0].querySelector<HTMLElement>("[style]")!.style.height).toBe("0%");
  });

  it("propose le classement et la comparaison de la semaine", async () => {
    await renderSections();
    const tracks = screen.getByRole("link", { name: t.home.weekly.viewTracks });
    expect(tracks).toHaveAttribute("href", "/my/tracks?date_min=2026-12-06&date_max=2026-12-12&sort=total_minutes&direction=desc");
    expect(screen.getByRole("link", { name: t.home.weekly.compareWeeks })).toHaveAttribute("href", "/my/compare?start_b=2026-12-06&end_b=2026-12-12");
  });

  it("affiche l'artiste en hausse avec sa photo et un fond flouté", async () => {
    const { container } = render(<HomeSections userId={1} today={null} weekly={WEEKLY} loadPlaylist={PLAYLISTS} />);
    await act(async () => {});
    expect(screen.getByRole("link", { name: `${feed.risingBefore} Bekar` })).toHaveAttribute("href", "/my/artists/8");
    expect(container.querySelector(".blur-2xl")).toHaveStyle({ backgroundImage: 'url("https://img/bekar.jpg")' });
    expect(screen.getByRole("article", { name: t.home.weekly.risingArtist })).toHaveTextContent(`${t.home.weekly.extraStreams(4, "4")} ${t.home.weekly.comparedWithPreviousWeek}`);
    // L'écart est un lien vers la comparaison de la semaine avec la précédente, ouverte sur les artistes
    expect(within(screen.getByRole("article", { name: t.home.weekly.risingArtist }))
      .getByRole("link", { name: `${t.home.weekly.extraStreams(4, "4")} ${t.home.weekly.comparedWithPreviousWeek}` }))
      .toHaveAttribute("href", "/my/compare?start_b=2026-12-06&end_b=2026-12-12&type=artist");
  });

  it("annonce les découvertes avec leur nombre, en pastilles avec photo ou initiale", async () => {
    await renderSections();
    expect(screen.getByRole("article", { name: t.home.weekly.discoveries })).toHaveTextContent("2 nouveaux artistes");
    expect(screen.getByRole("link", { name: "nouveau groupe" })).toHaveTextContent(/^Nnouveau groupe$/);
    expect(screen.getByRole("link", { name: "Avec image" }).querySelector("img")).toHaveAttribute("src", "https://img/16.jpg");
  });

  it("affiche l'activité du jour et la moyenne quotidienne", async () => {
    await renderSections();
    const today = screen.getByRole("article", { name: t.home.today });
    expect(today).toHaveTextContent(`3 ${t.home.todayStreams}`);
    expect(today).toHaveTextContent(`1 h 15 ${t.home.todayTime}`);
    expect(today).toHaveTextContent(`${feed.aboveAverage} 30 min ${t.home.perDay}.`);
  });

  it("limite les souvenirs à trois titres et affiche l'état vide", async () => {
    await renderSections();
    expect(screen.getByText("Titre 3")).toBeVisible();
    expect(screen.queryByText("Titre 4")).toBeNull();
    expect(screen.getByText(t.explore.noForgotten)).toBeVisible();
  });

  it("« À redécouvrir » montre les 3 premiers titres de la playlist du même nom, avec leur dernière écoute", async () => {
    const tracks = [1, 2, 3, 4].map((id) => ({ id: 100 + id, name: `Oublié ${id}`, artist: `Artiste ${id}`, cover: null,
      plays: 5, months: 1, rating: 9 - id, last_date: "2026-03-30" }));
    const loadPlaylist = vi.fn(async (kind: string) => ({ kind, size: 30, cutoff: "2026-06-23", tracks: kind === "rediscover" ? tracks : [] }) as never);
    await renderSections({ loadPlaylist });
    expect(loadPlaylist).toHaveBeenCalledWith("rediscover");
    const article = screen.getByRole("article", { name: t.explore.forgotten });
    expect(within(article).getAllByRole("link").map((link) => link.textContent)).toEqual([
      expect.stringContaining("Oublié 1"), expect.stringContaining("Oublié 2"), expect.stringContaining("Oublié 3"),
    ]);
    expect(within(article).getAllByRole("link")[0]).toHaveTextContent("Artiste 1");
    expect(within(article).getAllByRole("link")[0]).toHaveTextContent("30 mars 2026");
  });

  it("ouvre la playlist correspondant à la section", async () => {
    const user = userEvent.setup();
    await renderSections();
    const buttons = screen.getAllByRole("button", { name: t.explore.playlistButton });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[0]);
    expect(screen.getByTestId("playlist-dialog")).toHaveTextContent("year_ago");
    await user.click(buttons[1]);
    expect(screen.getByTestId("playlist-dialog")).toHaveTextContent("rediscover");
    // Les autres playlists : une pastille chacune, à leur nom
    await user.click(screen.getByRole("button", { name: new RegExp(t.explore.playlists.gems.title) }));
    expect(screen.getByTestId("playlist-dialog")).toHaveTextContent("gems");
  });

  it("propose de créer le résumé", async () => {
    await renderSections();
    expect(screen.getByRole("link", { name: t.home.btnShare })).toHaveAttribute("href", "/resume");
  });

  it("affiche des squelettes pendant le chargement de la semaine et du jour", async () => {
    await renderSections({ today: undefined, weekly: undefined, loadPlaylist: () => new Promise(() => {}) });
    expect(screen.getByRole("article", { name: t.home.today })).toHaveAttribute("aria-busy", "true");
    expect(screen.getAllByText(t.home.loading)).toHaveLength(2);
    expect(screen.queryByRole("link", { name: t.home.weekly.viewTracks })).toBeNull();
  });

  it("signale une semaine indisponible et une journée en erreur", async () => {
    await renderSections({ today: null, weekly: null });
    expect(screen.getByText(t.home.weekly.unavailable)).toBeVisible();
    // Sans semaine, ni artiste en hausse ni découvertes : leurs sections ne s'affichent pas
    expect(screen.queryByRole("article", { name: t.home.weekly.risingArtist })).toBeNull();
    expect(screen.queryByRole("article", { name: t.home.weekly.discoveries })).toBeNull();
    expect(within(screen.getByRole("article", { name: t.home.today })).getAllByText("–")).toHaveLength(2);
  });

  it("titre les souvenirs par une phrase", async () => {
    await renderSections();
    expect(screen.getByRole("article", { name: t.explore.yearAgo })).toHaveTextContent(feed.yearAgo);
    expect(screen.getByRole("article", { name: t.explore.forgotten })).toHaveTextContent(feed.forgotten);
  });

  it("montre l'artiste de chaque souvenir et ses pochettes en éventail", async () => {
    await renderSections();
    const yearAgo = screen.getByRole("article", { name: t.explore.yearAgo });
    expect(yearAgo).toHaveTextContent("Titre 1Artiste 1");
    // Le mois de la playlist « Il y a un an ce mois-ci », vers le journal de ce mois
    expect(within(yearAgo).getByRole("link", { name: "décembre 2025" })).toHaveAttribute("href", "/my/journal?start=2025-12-01&end=2025-12-31");
    expect(within(yearAgo).getAllByRole("link", { name: /Titre 1/ })[0]).toHaveAttribute("href", expect.stringContaining("2025-12-01"));
    const covers = screen.getAllByTestId("cover");
    // Trois pochettes par souvenir ; un carré neutre quand la pochette manque
    expect(covers).toHaveLength(6);
    expect(covers[0].querySelector("img")).toHaveAttribute("src", "https://img/c1.jpg");
    expect(covers[1].querySelector("img")).toBeNull();
  });

  it("alterne texte et visuel d'une ligne à l'autre", async () => {
    await renderSections();
    // Ligne 2 (artistes) et ligne 4 (à redécouvrir) : le visuel passe à gauche sur grand écran
    const visualOf = (name: string) => screen.getByRole("article", { name }).closest(".grid")!.querySelectorAll(":scope > div")[1];
    expect(visualOf(t.home.weekly.risingArtist)).toHaveClass("lg:order-first");
    expect(screen.getByRole("article", { name: t.explore.yearAgo }).nextElementSibling).not.toHaveClass("lg:order-first");
    expect(screen.getByRole("article", { name: t.explore.forgotten }).nextElementSibling).toHaveClass("lg:order-first");
  });

  it("présente les trois playlists avec leur description et leurs pochettes colorées", async () => {
    await renderSections();
    const playlists = screen.getByRole("article", { name: t.explore.playlistsTitle });
    expect(playlists).toHaveTextContent(t.home.feed.playlistsSub);
    for (const kind of ["discoveries", "timeless", "gems"] as const) {
      expect(within(playlists).getByRole("button", { name: new RegExp(t.explore.playlists[kind].title) }))
        .toHaveTextContent(t.explore.playlists[kind].summary);
    }
    const covers = screen.getAllByTestId("playlist-cover");
    expect(covers.map((cover) => cover.className.match(/bg-(vert|bleu|purple-500)\b/)![1])).toEqual(["vert", "bleu", "purple-500"]);
  });

  it("habille chaque pochette des 4 premiers titres de la playlist, sous un voile de sa couleur", async () => {
    const tracks = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i, name: `T${i}`, cover: i === 2 ? null : `https://img/p${i}.jpg` }));
    const loadPlaylist = vi.fn(async (kind: string) => ({ kind, size: 10, cutoff: null, tracks: kind === "gems" ? [] : tracks(6) }) as never);
    await renderSections({ loadPlaylist });
    expect(new Set(loadPlaylist.mock.calls.map(([kind]) => kind))).toEqual(new Set(["discoveries", "timeless", "gems", "rediscover", "year_ago"]));
    const [discoveries, , gems] = screen.getAllByTestId("playlist-cover");
    // Grille 2×2 : les 4 premiers titres seulement, une case vide pour un titre sans pochette
    expect(within(discoveries).getAllByTestId("playlist-track-cover").map((img) => img.getAttribute("src")))
      .toEqual(["https://img/p0.jpg", "https://img/p1.jpg", "https://img/p3.jpg"]);
    expect(discoveries.querySelector(".bg-vert\\/35")).not.toBeNull();
    // L'icône en haut et le nom en bas restent
    expect(discoveries).toHaveTextContent(t.explore.playlists.discoveries.title);
    expect(discoveries.querySelector("svg")).not.toBeNull();
    // Playlist vide : la couleur pleine, sans grille
    expect(within(gems).queryAllByTestId("playlist-track-cover")).toHaveLength(0);
    expect(gems).toHaveClass("bg-purple-500");
  });

  it("montre un aperçu du résumé avec les données de la semaine", async () => {
    await renderSections();
    expect(screen.getByRole("article", { name: t.home.shareTitle })).toHaveTextContent(t.home.feed.shareSentence);
    const preview = screen.getByTestId("share-preview");
    expect(preview).toHaveTextContent("3 h 30");
    expect(preview).toHaveTextContent("Bekar");
    expect(preview).toHaveAttribute("aria-hidden", "true");
  });
});
