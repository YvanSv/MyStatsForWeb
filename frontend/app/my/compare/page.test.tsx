import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { frExplore as dict } from "@/app/constants/locales/explore";
import { languages } from "@/app/constants/locales/lang";
import { API_ENDPOINTS } from "@/app/constants/routes";
import { apiRequest } from "@/app/services/api";
import ComparePage from "./page";
import { cacheKey, localDateKey, writeCache } from "@/app/services/cache";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/app/context/languageContext", async () => {
  const { languages } = await import("@/app/constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr }) };
});
vi.mock("@/app/components/auth/ProtectedRoute", () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/app/services/api", () => ({ apiRequest: vi.fn() }));
vi.mock("@/app/context/authContext", () => ({ useCurrentUserId: () => 1 }));
const chart = vi.hoisted(() => ({ line: vi.fn(), tooltip: vi.fn() }));
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => children,
  LineChart: ({ data, children }: { data: unknown; children: React.ReactNode }) => {
    chart.line(data);
    return children;
  },
  Tooltip: ({ formatter }: { formatter: unknown }) => { chart.tooltip(formatter); return null; },
  CartesianGrid: () => null, Line: () => null, XAxis: () => null, YAxis: () => null,
}));

const initialQuery = "start_a=2026-06-01&end_a=2026-06-03&start_b=2026-06-10&end_b=2026-06-14";
const request = vi.mocked(apiRequest);
const originalUrl = window.location.href;

beforeEach(() => {
  window.history.replaceState(null, "", `/my/compare?${initialQuery}`);
  request.mockReset().mockResolvedValue({ a: [], b: [], up: [], down: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", originalUrl);
});

it("actualise le compteur de jours avant de comparer les nouvelles dates", async () => {
  const consoleError = vi.spyOn(console, "error");
  const { rerender } = render(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  const periodA = within(screen.getByRole("group", { name: dict.periodA }));
  expect(periodA.getByText("3 jours")).toBeInTheDocument();

  fireEvent.change(periodA.getByLabelText(dict.end), { target: { value: "2026-06-04" } });
  expect(periodA.getByText("4 jours")).toBeInTheDocument();
  expect(window.location.search).toBe(`?${initialQuery}`);
  expect(request).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: dict.apply }));
  rerender(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  const updatedQuery = initialQuery.replace("end_a=2026-06-03", "end_a=2026-06-04");
  expect(request).toHaveBeenLastCalledWith(`${API_ENDPOINTS.COMPARISON}?${updatedQuery}`);
  expect(consoleError.mock.calls.map(([message]) => message)).not.toContainEqual(
    expect.stringContaining("Encountered two children with the same key"),
  );
});

it("signale une période inversée sans modifier la comparaison", async () => {
  render(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  const periodB = within(screen.getByRole("group", { name: dict.periodB }));
  fireEvent.change(periodB.getByLabelText(dict.end), { target: { value: "2026-06-09" } });
  fireEvent.click(screen.getByRole("button", { name: dict.apply }));

  expect(screen.getByRole("alert")).toHaveTextContent(dict.periodLimit);
  expect(window.location.search).toBe(`?${initialQuery}`);
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([
  [dict.previousComparisonPeriod, initialQuery.replace("2026-06-01", "2026-06-05").replace("2026-06-03", "2026-06-09")],
  [dict.samePeriodLastYear, initialQuery.replace("2026-06-01", "2025-06-10").replace("2026-06-03", "2025-06-14")],
  [dict.swapPeriods, "start_a=2026-06-10&end_a=2026-06-14&start_b=2026-06-01&end_b=2026-06-03"],
])("applique le raccourci %s", async (label, query) => {
  const { rerender } = render(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  fireEvent.click(screen.getByRole("button", { name: label }));
  rerender(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  expect(window.location.search).toBe(`?${query}`);
  expect(request).toHaveBeenLastCalledWith(`${API_ENDPOINTS.COMPARISON}?${query}`);
});

it("ramène le 29 février au 28 février pour la comparaison avec l’année précédente", async () => {
  window.history.replaceState(null, "", "/my/compare?start_b=2024-02-28&end_b=2024-02-29");
  render(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  fireEvent.click(screen.getByRole("button", { name: dict.samePeriodLastYear }));
  expect(new URLSearchParams(window.location.search).get("end_a")).toBe("2023-02-28");
});

it("compare les moyennes sur la durée de chaque période et ouvre les fiches filtrées", async () => {
  const album = { id: 8, name: "Album en hausse", artist: "Artiste de l’album", artist_id: 31, a: 0, b: 3, delta: 3 };
  const track = { id: 9, name: "Titre en baisse", artist: "Artiste du titre", artist_id: 32, album: "Album du titre", album_id: 33, a: 2, b: 0, delta: -2 };
  request.mockResolvedValue({
    a: [{ date: "2026-06-01", ms: 360000, plays: 6 }],
    b: [{ date: "2026-06-10", ms: 300000, plays: 5 }],
    distinct: { a: { tracks: 3, albums: 2, artists: 2 }, b: { tracks: 4, albums: 3, artists: 3 } },
    discoveries: { a: { tracks: 1, albums: 1, artists: 0 }, b: { tracks: 3, albums: 2, artists: 1 } },
    up: [], down: [],
    track_changes: { up: [], down: [track] },
    album_changes: { up: [album], down: [] },
  });
  render(<ComparePage />);
  const table = within(await screen.findByRole("table", { name: dict.comparisonSummary }));
  const cells = (label: string) => within(table.getByRole("rowheader", { name: label }).closest("tr")!)
    .getAllByRole("cell").map(cell => cell.textContent);
  expect(cells(dict.playsPerDay)).toEqual(["2", "1", "-1"]);
  expect(cells(dict.distinctTracks)).toEqual(["3", "4", "+1"]);
  expect(cells(dict.discoveredTracks)).toEqual(["1", "3", "+2"]);

  // Bascule à icônes, dans l'ordre Titres / Albums / Artistes ; les titres sont affichés par défaut
  const types = [dict.searchGroups.track, dict.searchGroups.album, dict.searchGroups.artist].map(name => screen.getByRole("button", { name }));
  types.forEach(button => expect(button.querySelector("svg")).not.toBeNull());
  expect(types[0].compareDocumentPosition(types[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(types[1].compareDocumentPosition(types[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(types[0]).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("link", { name: track.name })).toBeInTheDocument();
  // Nom de l'artiste sous le titre, hors du lien
  // « artiste · album » cliquables, vers leurs fiches sur la période où le titre a été écouté (A ici, il est en baisse)
  const trackArtist = screen.getByRole("link", { name: track.artist });
  const trackAlbum = screen.getByRole("link", { name: track.album });
  expect(trackArtist).toHaveAttribute("href", expect.stringMatching(/^\/my\/artists\/32\?.*2026-06-01/));
  expect(trackAlbum).toHaveAttribute("href", expect.stringMatching(/^\/my\/albums\/33\?.*2026-06-01/));
  expect(trackArtist.parentElement).toHaveTextContent(`${track.artist} · ${track.album}`);
  expect(trackAlbum.parentElement).toHaveClass("italic");
  expect(screen.getByRole("link", { name: track.name })).not.toHaveTextContent(track.artist);

  fireEvent.click(screen.getByRole("button", { name: dict.searchGroups.album }));
  expect(screen.getByRole("link", { name: album.name })).toHaveAttribute("href", expect.stringContaining("/my/albums/8?"));
  expect(screen.getByRole("link", { name: album.artist })).toHaveAttribute("href", expect.stringContaining("/my/artists/31?"));
  fireEvent.click(screen.getByRole("button", { name: dict.searchGroups.track }));
  expect(screen.getByRole("link", { name: track.name })).toHaveAttribute("href", expect.stringContaining("2026-06-01"));
});

it("affiche les écoutes par jour et conserve les deux mesures dans l’infobulle", async () => {
  request.mockResolvedValue({
    a: [{ date: "2026-06-01", ms: 75000, plays: 4 }],
    b: [{ date: "2026-06-10", ms: 180000, plays: 2 }, { date: "2026-06-11", ms: 0, plays: 0 }],
    up: [], down: [],
  });
  render(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  expect(chart.line).toHaveBeenLastCalledWith([{ day: 1, a: 1.25, b: 3 }, { day: 2, a: null, b: 0 }]);
  // Sans données par titre ni album : seule la bascule Artistes, sélectionnée
  expect(screen.getByRole("button", { name: dict.searchGroups.artist })).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByRole("button", { name: dict.searchGroups.track })).toBeNull();

  const plays = screen.getByRole("button", { name: languages.fr.dashboard.metricStreams });
  expect(screen.getByRole("button", { name: languages.fr.dashboard.metricMinutes })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(plays);
  expect(plays).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("heading", { name: dict.playsPerDay })).toBeVisible();
  expect(chart.line).toHaveBeenLastCalledWith([{ day: 1, a: 4, b: 2 }, { day: 2, a: null, b: 0 }]);
  const formatter = chart.tooltip.mock.lastCall?.[0];
  expect(formatter(2, dict.periodB, { dataKey: "b", payload: { day: 1 } })).toBe("3 min · 2 écoutes");
});

it("affiche tout de suite la dernière comparaison gardée, et la garde si l'appel échoue", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  writeCache(cacheKey(1, `compare:${initialQuery}`), { a: [], b: [], up: [], down: [] });
  request.mockRejectedValue(new Error("réseau"));
  render(<ComparePage />);
  expect(screen.getByRole("heading", { name: dict.minutesPerDay })).toBeInTheDocument();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(dict.failed, { exact: false })).not.toBeInTheDocument();
});

it("écrit les durées en heures plutôt qu'en centaines de minutes", async () => {
  request.mockResolvedValue({
    a: [{ date: "2026-06-01", ms: 390 * 60000, plays: 6 }],
    b: [{ date: "2026-06-10", ms: 300 * 60000, plays: 5 }],
    up: [], down: [],
  });
  render(<ComparePage />);
  const table = within(await screen.findByRole("table", { name: dict.comparisonSummary }));
  // A : 390 min sur 3 jours ; B : 300 min sur 5 jours
  const cells = within(table.getByRole("rowheader", { name: dict.minutesPerDay }).closest("tr")!).getAllByRole("cell").map(cell => cell.textContent);
  expect(cells).toEqual(["2 h 10", "1 h", "−1 h 10"]);
  expect(screen.getByText("6 h 30")).toBeInTheDocument();
  expect(screen.getByText("5 h")).toBeInTheDocument();
});

it("s'ouvre sur les artistes avec ?type=artist", async () => {
  window.history.replaceState(null, "", `/my/compare?${initialQuery}&type=artist`);
  render(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  expect(screen.getByRole("button", { name: dict.searchGroups.artist })).toHaveAttribute("aria-pressed", "true");
  expect(request).toHaveBeenCalledWith(`${API_ENDPOINTS.COMPARISON}?${initialQuery}`);
});

it("« Comparer » ne s'active qu'après une modification des dates", async () => {
  render(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  const apply = screen.getByRole("button", { name: dict.apply });
  expect(apply).toBeDisabled();
  fireEvent.change(within(screen.getByRole("group", { name: dict.periodA })).getByLabelText(dict.end), { target: { value: "2026-06-04" } });
  expect(apply).toBeEnabled();
});

it("les raccourcis « n derniers jours » comparent aux n jours précédents", async () => {
  const { rerender } = render(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  fireEvent.click(screen.getByRole("button", { name: dict.lastDays(7) }));
  rerender(<ComparePage />);
  await screen.findByRole("heading", { name: dict.minutesPerDay });
  const params = new URLSearchParams(window.location.search);
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return localDateKey(d); };
  expect(Object.fromEntries(params)).toEqual({ start_a: day(-13), end_a: day(-7), start_b: day(-6), end_b: day(0) });
  expect(screen.getByRole("button", { name: dict.lastDays(7) })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: dict.previousComparisonPeriod })).toHaveAttribute("aria-pressed", "true");
});

it("montre l'évolution du temps d'écoute de B par rapport à A", async () => {
  request.mockResolvedValue({
    a: [{ date: "2026-06-01", ms: 3600000, plays: 10 }],
    b: [{ date: "2026-06-10", ms: 5400000, plays: 12 }],
    up: [], down: [],
  });
  render(<ComparePage />);
  expect(await screen.findByText("+50 %", { exact: false })).toBeInTheDocument();
});
