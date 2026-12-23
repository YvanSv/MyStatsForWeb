import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdminDashboardPage, { type Kpi } from "./page";

vi.mock("@/app/context/languageContext", async () => {
  const { languages } = await import("@/app/constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});

// recharts mesure son conteneur : en jsdom on se contente de vérifier que le graphe est rendu
vi.mock("recharts", async (original) => {
  const actual = await original<typeof import("recharts")>();
  return { ...actual, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => <div style={{ width: 600, height: 300 }}>{children}</div> };
});

const h = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/app/services/api", () => ({ apiRequest: h.apiRequest }));

const KPI: Kpi = {
  days: 30,
  totals: { users: 12, signups: 3, active_users: 7, visitors: 40, page_views: 321, spotify_linked: 9, importers: 6, playlist_creators: 2 },
  activity: { dau: 2, wau: 5, mau: 7 },
  daily: [{ date: "2026-12-22", active_users: 3, visitors: 10, page_views: 100, signups: 1 },
          { date: "2026-12-23", active_users: 4, visitors: 30, page_views: 221, signups: 2 }],
  features: [{ name: "search", count: 15, users: 4 }, { name: "playlist_create", count: 2, users: 2 }],
  pages: [{ path: "/my", views: 120, users: 6 }, { path: "/profile/:id", views: 30, users: 3 }],
  funnel: [{ step: "users", users: 12 }, { step: "spotify_linked", users: 9 }, { step: "imported", users: 6 },
           { step: "playlist_created", users: 2 }, { step: "active_7d", users: 5 }],
  users: [{ email: "bob@test.fr", first_seen: "2026-12-01T10:00:00", last_seen: "2026-12-23T09:00:00", events: 50, page_views: 40, spotify: true, imports: 2 },
          { email: "idle@test.fr", first_seen: null, last_seen: null, events: 0, page_views: 0, spotify: false, imports: 0 }],
};

// La section des appels API a ses propres tests (ApiCalls.test.tsx) : ici elle reste vide
vi.mock("./ApiCalls", () => ({ default: () => null }));

beforeEach(() => {
  h.apiRequest.mockReset().mockResolvedValue(KPI);
});

describe("Dashboard KPI admin", () => {
  it("affiche les totaux, l'entonnoir, les fonctionnalités, les pages et les emails", async () => {
    render(<AdminDashboardPage />);
    expect(await screen.findByText("321")).toBeInTheDocument();
    expect(h.apiRequest).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/kpi\?days=30$/));
    expect(screen.getByText("Spotify lié", { selector: "p" })).toBeInTheDocument();
    const funnel = screen.getByRole("region", { name: "Entonnoir d’activation" });
    expect(within(funnel).getByText("Données importées")).toBeInTheDocument();
    expect(within(funnel).getAllByText(/50 %/)).toHaveLength(1);
    expect(screen.getByText("Recherche")).toBeInTheDocument();
    expect(screen.getByText("/profile/:id")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-daily-chart")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("bob@test.fr")).toBeInTheDocument();
    expect(within(table).getAllByText("—")).toHaveLength(2);
  });

  it("filtre les utilisateurs par email et recharge sur une autre période", async () => {
    const user = userEvent.setup();
    render(<AdminDashboardPage />);
    await screen.findByText("bob@test.fr");
    await user.type(screen.getByRole("searchbox", { name: "Filtrer par email" }), "idle");
    expect(screen.queryByText("bob@test.fr")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "90 jours" }));
    expect(h.apiRequest).toHaveBeenLastCalledWith(expect.stringMatching(/days=90$/));
  });

  it("propose de réessayer en cas d'erreur", async () => {
    h.apiRequest.mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    render(<AdminDashboardPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossible de charger les KPI.");
    await user.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("321")).toBeInTheDocument();
  });
});
