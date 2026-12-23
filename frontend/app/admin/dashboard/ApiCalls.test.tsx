import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ApiCallsSection, { type ApiCalls, type ApiQueue } from "./ApiCalls";

vi.mock("@/app/context/languageContext", async () => {
  const { languages } = await import("@/app/constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("recharts", async (original) => {
  const actual = await original<typeof import("recharts")>();
  return { ...actual, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => <div style={{ width: 600, height: 300 }}>{children}</div> };
});

const h = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/app/services/api", () => ({ apiRequest: h.apiRequest }));

const CALLS: ApiCalls = {
  hours: 1,
  providers: ["spotify", "musicbrainz"],
  series: [{ minute: "2026-12-24T10:00:00", spotify: 4, musicbrainz: 1, wait_ms: 1800, max_wait_ms: 3000 },
           { minute: "2026-12-24T10:01:00", spotify: 0, musicbrainz: 0, wait_ms: null, max_wait_ms: null }],
  totals: [{ provider: "spotify", calls: 4, errors: 1, rate_limited: 2, peak: 4 }, { provider: "musicbrainz", calls: 1, errors: 0, rate_limited: 0, peak: 1 }],
  endpoints: [{ provider: "spotify", endpoint: "/v1/tracks", calls: 4, errors: 1, rate_limited: 2 }],
  users: [{ user: "7", email: "bob@test.fr", calls: 4, errors: 1, rate_limited: 2, by_provider: { spotify: 4 }, tasks: 3, avg_wait_ms: 1800 },
          { user: "system", email: null, calls: 1, errors: 0, rate_limited: 0, by_provider: { musicbrainz: 1 }, tasks: 0, avg_wait_ms: null }],
  queue: { tasks: 3, avg_wait_ms: 1800, max_wait_ms: 3000, avg_run_ms: 250,
    by_task: [{ task: "tracks", tasks: 3, avg_wait_ms: 1800, max_wait_ms: 3000, avg_run_ms: 250 }] },
};
const QUEUE: ApiQueue = {
  queues: [
    { queue: "spotify", waiting_count: 2, oldest_wait_s: 4.5, running: { task: "tracks", email: "bob@test.fr", seconds: 0.4 },
      waiting: [{ task: "search", email: null, seconds: 4.5 }, { task: "artists", email: "bob@test.fr", seconds: 1 }] },
    { queue: "musicbrainz", waiting_count: 0, oldest_wait_s: null, running: null, waiting: [] },
  ],
};

beforeEach(() => {
  h.apiRequest.mockReset().mockImplementation((url: string) => Promise.resolve(url.includes("api-queue") ? QUEUE : CALLS));
});
afterEach(() => vi.useRealTimers());

describe("Section des appels API externes", () => {
  it("affiche les totaux par API, l'attente de la file Spotify, les endpoints et les utilisateurs", async () => {
    render(<ApiCallsSection />);
    expect(await screen.findByTestId("kpi-api-chart")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-wait-chart")).toBeInTheDocument();
    expect(screen.getAllByText("1,8 s").length).toBeGreaterThan(0);
    expect(screen.getAllByText("250 ms").length).toBeGreaterThan(0);
    expect(screen.getByText("/v1/tracks")).toBeInTheDocument();
    const users = screen.getByRole("region", { name: "Par utilisateur" });
    expect(within(users).getByText("bob@test.fr")).toBeInTheDocument();
    expect(within(users).getByText("Système (sans utilisateur)")).toBeInTheDocument();
  });

  it("montre les files en direct avec l'appel en cours et les appels en attente", async () => {
    render(<ApiCallsSection />);
    const spotify = await screen.findByTestId("queue-spotify");
    expect(within(spotify).getByText("2")).toBeInTheDocument();
    expect(within(spotify).getByText(/En cours/)).toHaveTextContent("tracks · bob@test.fr");
    expect(within(spotify).getByText("search")).toBeInTheDocument();
    expect(within(screen.getByTestId("queue-musicbrainz")).getByText("Aucun appel en cours")).toBeInTheDocument();
  });

  it("filtre par utilisateur et change de fenêtre", async () => {
    const user = userEvent.setup();
    render(<ApiCallsSection />);
    await screen.findByTestId("kpi-api-chart");
    await user.selectOptions(screen.getByRole("combobox", { name: "Utilisateur" }), "7");
    expect(h.apiRequest).toHaveBeenLastCalledWith(expect.stringMatching(/api-calls\?hours=1&user=7$/));
    await user.click(screen.getByRole("button", { name: "24 h" }));
    expect(h.apiRequest).toHaveBeenLastCalledWith(expect.stringMatching(/hours=24&user=7$/));
  });

  it("relève les files toutes les 2 secondes", async () => {
    vi.useFakeTimers();
    render(<ApiCallsSection />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const polls = () => h.apiRequest.mock.calls.filter(([url]) => String(url).includes("api-queue")).length;
    const before = polls();
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(polls()).toBe(before + 2);
  });
});
