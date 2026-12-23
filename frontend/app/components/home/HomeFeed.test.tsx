import { describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../../constants/locales/lang";
import type { WeeklyStats } from "../../hooks/apiTypes";
import type { Memories } from "../../services/explore";
import HomeFeed from "./HomeFeed";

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
  start_date: "2026-12-06", end_date: "2026-12-12", minutes: 210, previous_minutes: 280,
  rising_artist: { id: 8, name: "Bekar", extra_streams: 4, image: "https://img/bekar.jpg" },
  discoveries: [{ id: 15, name: "nouveau groupe", image: null }],
  daily: DAILY,
};
const track = (id: number) => ({ id, name: `Titre ${id}`, plays: id, last_date: "2025-01-02" });
const MEMORIES = {
  start: "2025-12-01", end: "2025-12-31",
  anniversary: [track(1), track(2), track(3), track(4)],
  forgotten: [],
} as unknown as Memories;

const renderFeed = async (props: Partial<Parameters<typeof HomeFeed>[0]> = {}) => {
  await act(async () => {
    render(<HomeFeed today={{ streams: 3, minutes: 20 }} weekly={WEEKLY} loadMemories={async () => MEMORIES} {...props} />);
  });
};
const story = (name: string | RegExp) => screen.getByRole("article", { name });

describe("HomeFeed", () => {
  it("raconte la semaine : durée, écart avec la semaine d'avant et barres des 7 jours", async () => {
    await renderFeed();
    const week = story(/Cette semaine · 6 déc\. – 12 déc\./);
    expect(week).toHaveTextContent(`${feed.weekBefore} 3 h 30 ${feed.weekAfter}`);
    expect(week).toHaveTextContent(`1 h 10 ${feed.less}.`);
    expect(within(week).getAllByRole("listitem")).toHaveLength(7);
    expect(within(week).getByRole("link", { name: t.home.weekly.compareWeeks })).toHaveAttribute("href", "/my/compare?start_b=2026-12-06&end_b=2026-12-12");
  });

  it("compare la journée à la moyenne quotidienne", async () => {
    await renderFeed();
    expect(story(t.home.today)).toHaveTextContent(`${feed.todayBefore} 3 ${t.home.todayStreams} · 20 min`);
    expect(story(t.home.today)).toHaveTextContent(`${feed.belowAverage} 30 min ${t.home.perDay}.`);
  });

  it("met l'artiste en hausse en bannière cliquable sur fond de sa photo floutée", async () => {
    await renderFeed();
    const banner = within(story(t.home.weekly.risingArtist)).getByRole("link");
    expect(banner).toHaveAttribute("href", "/my/artists/8");
    expect(banner).toHaveTextContent(`${feed.risingBefore} Bekar`);
    expect(banner.querySelector(".blur-2xl")).toHaveStyle({ backgroundImage: 'url("https://img/bekar.jpg")' });
  });

  it("annonce les découvertes avec leur nombre accordé", async () => {
    await renderFeed();
    const discoveries = story(t.home.weekly.discoveries);
    expect(discoveries).toHaveTextContent(`1 nouvel artiste ${feed.discoveriesAfter}`);
    expect(within(discoveries).getByRole("link", { name: "nouveau groupe" })).toHaveAttribute("href", "/my/artists/15");
  });

  it("n'affiche que les souvenirs qui ont des titres, trois au plus", async () => {
    await renderFeed();
    const yearAgo = story(t.explore.yearAgo);
    expect(within(yearAgo).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.queryByRole("article", { name: t.explore.forgotten })).toBeNull();
  });

  it("masque l'artiste en hausse et les découvertes quand il n'y en a pas", async () => {
    await renderFeed({ weekly: { ...WEEKLY, rising_artist: null, discoveries: [] } });
    expect(screen.queryByRole("article", { name: t.home.weekly.risingArtist })).toBeNull();
    expect(screen.queryByRole("article", { name: t.home.weekly.discoveries })).toBeNull();
  });

  it("ouvre la playlist correspondant au moment", async () => {
    const user = userEvent.setup();
    await renderFeed();
    await user.click(within(story(t.explore.yearAgo)).getByRole("button", { name: t.explore.playlistButton }));
    expect(screen.getByTestId("playlist-dialog")).toHaveTextContent("year_ago");
    await user.click(within(story(t.explore.playlistsTitle)).getAllByRole("button", { name: t.explore.playlistButton })[2]);
    expect(screen.getByTestId("playlist-dialog")).toHaveTextContent("gems");
  });

  it("propose le résumé", async () => {
    await renderFeed();
    expect(within(story(t.home.shareTitle)).getByRole("link", { name: t.home.btnShare })).toHaveAttribute("href", "/resume");
  });

  it("affiche des squelettes pendant le chargement, puis l'indisponibilité de la semaine", async () => {
    await renderFeed({ today: undefined, weekly: undefined, loadMemories: () => new Promise(() => {}) });
    expect(story(feed.weekLabel).querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(story(t.home.today).querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("signale une semaine indisponible", async () => {
    await renderFeed({ weekly: null, today: null });
    expect(screen.getByText(t.home.weekly.unavailable)).toBeVisible();
    expect(story(t.home.today)).toHaveTextContent(`${feed.todayBefore} –`);
  });
});
