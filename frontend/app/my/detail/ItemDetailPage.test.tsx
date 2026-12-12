/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "@/app/constants/locales/lang";
import { ApiError } from "@/app/services/api";
import type { ItemDetail, ItemType } from "@/app/hooks/apiTypes";
import ItemDetailPage from "./ItemDetailPage";
import { makeDetail } from "./fixtures";
import { mockPeriodNavigation } from "@/test/periodNavigation";

const fr = languages.fr;
const dict = fr.itemDetail;

const h = vi.hoisted(() => ({
  params: { id: "12" } as Record<string, string>,
  state: { data: null, loading: false, error: null, retry: vi.fn(), startDate: "", endDate: "" } as any,
  query: vi.fn(),
}));

vi.mock("next/navigation", async () => {
  const { useTestSearchParams } = await import("@/test/periodNavigation");
  return { useParams: () => h.params, useSearchParams: useTestSearchParams, useRouter: () => ({ push: vi.fn(), back: vi.fn() }) };
});
vi.mock("next/image", () => ({
  default: ({ fill, alt, ...props }: any) => <img alt={alt} data-fill={fill ? "true" : undefined} {...props} />, // eslint-disable-line @next/next/no-img-element
}));
vi.mock("@/app/context/languageContext", async () => {
  const { languages } = await import("@/app/constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("./useItemDetail", () => ({ useItemDetail: (q: unknown) => { h.query(q); return h.state; } }));
vi.mock("@/app/components/dashboard/Charts", () => {
  const stub = (name: string) => {
    const Stub = (props: any) => <div data-testid={name} data-props={JSON.stringify(props)} />;
    return Stub;
  };
  return {
    WeeklyChart: stub("chart-weekly"), MonthlyChart: stub("chart-monthly"), ClockChart: stub("chart-clock"),
    CumulativeChart: stub("chart-cumulative"), AnnualChart: stub("chart-annual"),
  };
});
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  motion: { div: ({ children, className }: any) => <div className={className}>{children}</div> },
}));
vi.mock("@/app/components/Atomic/Error/Error", () => ({
  ErrorState: ({ title, message, status, onRetry }: any) => (
    <div data-testid="error-state" data-status={status}><h2>{title}</h2><p>{message}</p>{onRetry && <button onClick={onRetry}>retry-state</button>}</div>
  ),
}));

const setData = (data: ItemDetail | null, over: Record<string, unknown> = {}) => {
  h.state = { data, loading: false, error: null, retry: vi.fn(), startDate: "", endDate: "", ...over };
};

beforeEach(() => {
  mockPeriodNavigation();
  h.params = { id: "12" };
  h.query.mockClear();
  setData(makeDetail());
});
afterEach(() => vi.restoreAllMocks());

const norm = (n: number) => n.toLocaleString("fr-FR").replace(/\s/g, " ");

describe.each(["track", "album", "artist"] as ItemType[])("ItemDetailPage (%s)", (type) => {
  const typeLabel = { track: dict.typeTrack, album: dict.typeAlbum, artist: dict.typeArtist }[type];
  const back = { track: ["/my/tracks", dict.backTrack], album: ["/my/albums", dict.backAlbum], artist: ["/my/artists", dict.backArtist] }[type];

  it("interroge l'API avec le type, l'id de l'adresse et la période par défaut (tout l'historique)", () => {
    setData(makeDetail(type));
    render(<ItemDetailPage type={type} />);
    expect(h.query).toHaveBeenCalledWith({ type, id: "12", range: "lifetime", offset: 0, customStart: "", customEnd: "" });
  });

  it("affiche l'en-tête : titre h1, type, pochette et lien de retour vers le classement", () => {
    setData(makeDetail(type));
    render(<ItemDetailPage type={type} />);
    expect(screen.getByRole("heading", { level: 1, name: "Nom de l'élément" })).toBeInTheDocument();
    expect(screen.getByText(typeLabel)).toBeInTheDocument();
    expect(screen.getByAltText("Nom de l'élément")).toHaveAttribute("src", "https://img/cover.jpg");
    expect(screen.getByRole("link", { name: back[1] })).toHaveAttribute("href", back[0]);
  });

  it("pochette ronde pour un artiste uniquement", () => {
    setData(makeDetail(type));
    render(<ItemDetailPage type={type} />);
    const wrapper = screen.getByAltText("Nom de l'élément").parentElement!;
    expect(wrapper.className.includes("rounded-full")).toBe(type === "artist");
  });

  it("affiche les cartes de stats et les rangs", () => {
    setData(makeDetail(type));
    render(<ItemDetailPage type={type} />);
    const stats = screen.getByRole("region", { name: dict.statsTitle });
    expect(within(stats).getByText(dict.statStreams).nextSibling).toHaveTextContent(norm(1234));
    expect(within(stats).getByText(dict.statTime).nextSibling).toHaveTextContent(`${norm(5678)} min`);
    expect(within(stats).getByText(dict.statRating).nextSibling).toHaveTextContent("1,50 ★");
    expect(within(stats).getByText(dict.statRating).nextSibling!.firstChild).toHaveClass("text2");
    expect(within(stats).getByText(dict.statFirstPlay).nextSibling).toHaveTextContent("05/03/2024");
    expect(within(stats).getByText(dict.statLastPlay).nextSibling).toHaveTextContent("20/09/2026");
    expect(within(stats).getByText(dict.statActiveDays).nextSibling).toHaveTextContent("88 j");
    expect(within(stats).getByText(dict.statAvgPerDay).nextSibling).toHaveTextContent("12,3 min");
    expect(within(stats).getByText(dict.statShare).nextSibling).toHaveTextContent("2,5%");
    const ranks = screen.getByRole("region", { name: dict.ranksTitle });
    expect(within(ranks).getByText(dict.rankStreams).nextSibling).toHaveTextContent("#3 sur 412");
    expect(within(ranks).getByText(dict.rankMinutes).nextSibling).toHaveTextContent("#5 sur 412");
    expect(within(ranks).getByText(dict.rankRating).nextSibling).toHaveTextContent(dict.noRank);
  });

  it("affiche les graphiques de la période par défaut avec la métrique minutes, puis streams au clic", async () => {
    setData(makeDetail(type));
    render(<ItemDetailPage type={type} />);
    for (const id of ["chart-clock", "chart-weekly", "chart-monthly", "chart-annual", "chart-cumulative"]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
    expect(JSON.parse(screen.getByTestId("chart-clock").dataset.props!).metric).toBe("minutes");
    await userEvent.click(screen.getByRole("button", { name: fr.dashboard.metricStreams }));
    expect(JSON.parse(screen.getByTestId("chart-clock").dataset.props!).metric).toBe("streams");
  });

  it("regroupe les dernières écoutes par jour et sépare l'heure de la durée", () => {
    setData(makeDetail(type, { recent_plays: [
      { played_at: "2026-09-20T18:30:00", ms_played: 185000 },
      { played_at: "2026-09-20T09:10:00", ms_played: 60000 },
      { played_at: "2026-09-19T08:00:00", ms_played: 35000 },
    ] }));
    render(<ItemDetailPage type={type} />);
    const recent = screen.getByRole("region", { name: dict.recentPlays });
    const days = within(recent).getAllByRole("list");
    expect(days).toHaveLength(2);
    expect(days[0]).toHaveAccessibleName("dimanche 20 septembre 2026");
    const plays = within(days[0]).getAllByRole("listitem");
    expect(plays).toHaveLength(2);
    expect(within(plays[0]).getByText("18:30")).toHaveAttribute("datetime", "2026-09-20T18:30:00");
    expect(within(plays[0]).getByText("3:05")).toBeInTheDocument();
    expect(within(plays[1]).getByText("1:00")).toBeInTheDocument();
    expect(within(days[1]).getAllByRole("listitem")).toHaveLength(1);
  });

  it("affiche un état vide pour les dernières écoutes", () => {
    setData(makeDetail(type, { recent_plays: [] }));
    render(<ItemDetailPage type={type} />);
    expect(screen.getByRole("status")).toHaveTextContent(dict.noRecentPlays);
  });

  it("affiche le titre réellement écouté seulement sur les fiches album et artiste", () => {
    setData(makeDetail(type, { recent_plays: [{
      played_at: "2026-06-10T18:30:00", ms_played: 185000, track: { id: 11, name: "Titre réellement écouté" },
    }] }));
    const query = new URLSearchParams({ range: "month", at: "2026-06-15",
      start_date: "2026-06-01T04:00:00.000Z", end_date: "2026-07-01T03:59:59.999Z" });
    window.history.replaceState(null, "", `/my/${type}s/12?${query}`);
    render(<ItemDetailPage type={type} />);

    const recent = within(screen.getByRole("region", { name: dict.recentPlays }));
    expect(recent.getByText("18:30")).toBeVisible();
    expect(recent.getByText("3:05")).toBeVisible();
    if (type === "track") {
      expect(recent.queryByText("Titre réellement écouté")).toBeNull();
    } else {
      expect(recent.getByRole("link", { name: "Titre réellement écouté" })).toHaveAttribute("href", `/my/tracks/11?${query}`);
    }
  });
});

describe("ItemDetailPage – parents cliquables", () => {
  it("titre : artiste et album mènent à leur page de détail", () => {
    render(<ItemDetailPage type="track" />);
    expect(screen.getByRole("link", { name: "Artiste Parent" })).toHaveAttribute("href", "/my/artists/3");
    expect(screen.getByRole("link", { name: "Album Parent" })).toHaveAttribute("href", "/my/albums/7");
  });

  it("album : artiste seul", () => {
    setData(makeDetail("album"));
    render(<ItemDetailPage type="album" />);
    expect(screen.getByRole("link", { name: "Artiste Parent" })).toHaveAttribute("href", "/my/artists/3");
    expect(screen.queryByRole("link", { name: "Album Parent" })).toBeNull();
  });

  it("artiste : aucun parent", () => {
    setData(makeDetail("artist"));
    render(<ItemDetailPage type="artist" />);
    expect(screen.queryByRole("link", { name: "Artiste Parent" })).toBeNull();
  });

  it("sans pochette : repli accessible", () => {
    const d = makeDetail("track");
    setData({ ...d, entity: { ...d.entity, image: null } });
    render(<ItemDetailPage type="track" />);
    expect(screen.getByRole("img", { name: dict.noCover })).toBeInTheDocument();
  });
});

describe("ItemDetailPage – listes", () => {
  it("titre : aucune liste d'enfants", () => {
    render(<ItemDetailPage type="track" />);
    expect(screen.queryByText(dict.topTracks)).toBeNull();
    expect(screen.queryByText(dict.topAlbums)).toBeNull();
    expect(screen.queryByText(dict.albumTracks)).toBeNull();
  });

  it("album : titres de l'album avec liens vers leur page", () => {
    setData(makeDetail("album"));
    render(<ItemDetailPage type="album" />);
    const list = screen.getByRole("region", { name: dict.albumTracks });
    expect(within(list).getByRole("link", { name: "Enfant Titre 1" })).toHaveAttribute("href", "/my/tracks/21");
    expect(within(list).getByRole("link", { name: "Enfant Titre 2" })).toHaveAttribute("href", "/my/tracks/22");
    expect(screen.queryByText(dict.topAlbums)).toBeNull();
  });

  it("artiste : top titres et top albums avec liens", () => {
    setData(makeDetail("artist"));
    render(<ItemDetailPage type="artist" />);
    expect(within(screen.getByRole("region", { name: dict.topTracks })).getByRole("link", { name: "Enfant Titre 1" })).toHaveAttribute("href", "/my/tracks/21");
    expect(within(screen.getByRole("region", { name: dict.topAlbums })).getByRole("link", { name: "Enfant Album" })).toHaveAttribute("href", "/my/albums/31");
  });

  it("liste défilante : tous les éléments sont affichés (plus de plafond à 10), hauteur bornée", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: 100 + i, name: `Titre ${i}`, image: null, streams: 60 - i, minutes: 10, rating: 1 }));
    setData({ ...makeDetail("album"), children: { tracks: many, albums: null } });
    render(<ItemDetailPage type="album" />);
    const region = screen.getByRole("region", { name: dict.albumTracks });
    expect(within(region).getAllByRole("link")).toHaveLength(60);
    const scroll = within(region).getByTestId("child-scroll");
    expect(scroll.className).toContain("overflow-y-auto");
    expect(scroll.className).toMatch(/max-h-\[\d+px\]/);
  });

  describe("tri des listes", () => {
    const names = (region: HTMLElement) => within(region).getAllByRole("link").map((l) => l.textContent);
    const open = () => {
      const d = makeDetail("album");
      setData({ ...d, children: { tracks: [
        { id: 21, name: "Alpha", image: null, streams: 50, minutes: 120, rating: 1.2 },
        { id: 22, name: "Bravo", image: null, streams: 10, minutes: 300, rating: null },
        { id: 23, name: "Charlie", image: null, streams: 30, minutes: 200, rating: 1.9 },
      ], albums: null } });
      render(<ItemDetailPage type="album" />);
      return screen.getByRole("region", { name: dict.albumTracks });
    };

    it("au départ : le tri de base (streams, décroissant) a sa flèche, les deux autres un tiret", () => {
      const list = open();
      const buttons = within(within(list).getByRole("group", { name: dict.sortGroup })).getAllByRole("button");
      expect(buttons.map((b) => b.textContent)).toEqual(["", "–", "–"]);
      expect(buttons[0].querySelector("svg")).not.toBeNull();
      expect(within(list).getByRole("button", { name: `${dict.sortByStreams} (${dict.sortDescending})` })).toBeInTheDocument();
      expect(names(list)).toEqual(["Alpha", "Charlie", "Bravo"]);
    });

    it("chaque colonne garde sa largeur et son alignement à droite, mais seul le glyphe est cliquable (bouton sans largeur de colonne)", () => {
      const list = open();
      for (const b of within(within(list).getByRole("group", { name: dict.sortGroup })).getAllByRole("button")) {
        expect(b.className).not.toMatch(/\bw-(12|20|24)\b/); // le bouton ne prend plus la largeur de la colonne
        expect(b.className).toContain("px-1");
        const column = b.parentElement!;
        expect(column.className).toContain("justify-end");
        expect(column.className).toMatch(/\bw-(12|20|24)\b/);
        expect(column.className).toMatch(/(^|\s)(flex|sm:flex)(\s|$)/);
        expect(column.className).not.toMatch(/\bblock\b|sm:block/);
      }
    });

    it("l'en-tête garde la marge droite des lignes (4 + 8 px) plus la barre de défilement mesurée", () => {
      const list = open();
      const header = within(list).getByTestId("sort-header");
      expect(header.style.paddingRight).toBe("12px"); // jsdom : pas de barre de défilement mesurable
      for (const b of within(header).getAllByRole("button")) expect(b.className).toContain("-mr-1");
    });

    it("la barre de défilement mesurée s'ajoute à la marge de l'en-tête", () => {
      const spy = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(500);
      const spy2 = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(484);
      try {
        const list = open();
        expect(within(list).getByTestId("sort-header").style.paddingRight).toBe("28px"); // 12 + 16
      } finally {
        spy.mockRestore();
        spy2.mockRestore();
      }
    });

    it("premier clic : du plus grand au plus petit, flèche vers le bas ; second clic : sens inverse, flèche vers le haut", async () => {
      const list = open();
      await userEvent.click(within(list).getByRole("button", { name: dict.sortByMinutes }));
      expect(names(list)).toEqual(["Bravo", "Charlie", "Alpha"]);
      const active = within(list).getByRole("button", { name: `${dict.sortByMinutes} (${dict.sortDescending})` });
      expect(active.querySelector("svg")).not.toBeNull();
      await userEvent.click(active);
      expect(names(list)).toEqual(["Alpha", "Charlie", "Bravo"]);
      expect(within(list).getByRole("button", { name: `${dict.sortByMinutes} (${dict.sortAscending})` })).toBeInTheDocument();
    });

    it("un autre tri remet le bouton précédent à un tiret", async () => {
      const list = open();
      await userEvent.click(within(list).getByRole("button", { name: dict.sortByMinutes }));
      await userEvent.click(within(list).getByRole("button", { name: dict.sortByRating }));
      expect(names(list)).toEqual(["Charlie", "Alpha", "Bravo"]);
      const buttons = within(within(list).getByRole("group", { name: dict.sortGroup })).getAllByRole("button");
      expect(buttons.map((b) => b.textContent)).toEqual(["–", "–", ""]); // seul le rating est actif (flèche)
    });

    it("cliquer sur le tri de base (streams) l'inverse puis le rétablit", async () => {
      const list = open();
      await userEvent.click(within(list).getByRole("button", { name: `${dict.sortByStreams} (${dict.sortDescending})` }));
      expect(names(list)).toEqual(["Bravo", "Charlie", "Alpha"]);
      await userEvent.click(within(list).getByRole("button", { name: `${dict.sortByStreams} (${dict.sortAscending})` }));
      expect(names(list)).toEqual(["Alpha", "Charlie", "Bravo"]);
    });

    it("tri par rating : une note absente reste en dernier", async () => {
      const list = open();
      await userEvent.click(within(list).getByRole("button", { name: dict.sortByRating }));
      expect(names(list)).toEqual(["Charlie", "Alpha", "Bravo"]);
    });

    it("chaque liste a son propre tri (artiste : titres et albums indépendants)", async () => {
      setData(makeDetail("artist"));
      render(<ItemDetailPage type="artist" />);
      const tracks = screen.getByRole("region", { name: dict.topTracks });
      const albums = screen.getByRole("region", { name: dict.topAlbums });
      await userEvent.click(within(tracks).getByRole("button", { name: dict.sortByRating }));
      expect(within(albums).queryAllByRole("button")).toHaveLength(0); // un seul album : pas de boutons de tri
      expect(within(tracks).getByRole("button", { name: `${dict.sortByRating} (${dict.sortDescending})` })).toBeInTheDocument();
    });
  });

  it("liste d'enfants vide : message d'état", () => {
    const d = makeDetail("artist");
    setData({ ...d, children: { tracks: [], albums: [] } });
    render(<ItemDetailPage type="artist" />);
    expect(screen.getAllByText(dict.emptyList)).toHaveLength(2);
  });
});

describe("ItemDetailPage – période", () => {
  it("recharge les bornes exactes de l'URL et les transmet aux fiches liées", () => {
    const query = new URLSearchParams({ range: "month", at: "2026-06-15",
      start_date: "2026-06-01T04:00:00.000Z", end_date: "2026-07-01T03:59:59.999Z" });
    window.history.replaceState(null, "", `/my/tracks/12?${query}`);
    render(<ItemDetailPage type="track" />);

    expect(screen.getByText("Juin 2026")).toBeInTheDocument();
    expect(h.query).toHaveBeenCalledWith(expect.objectContaining({ range: "month",
      exactStart: query.get("start_date"), exactEnd: query.get("end_date") }));
    expect(screen.getByRole("link", { name: "Artiste Parent" })).toHaveAttribute("href", `/my/artists/3?${query}`);
  });
  it("masque cumul, semaine, mois et année pour « 24h » et réinterroge avec la période choisie", async () => {
    render(<ItemDetailPage type="track" />);
    await userEvent.click(screen.getByRole("button", { name: fr.dashboard.today }));
    expect(h.query).toHaveBeenLastCalledWith(expect.objectContaining({ range: "today", offset: 0 }));
    expect(screen.queryByTestId("chart-weekly")).toBeNull();
    expect(screen.queryByTestId("chart-cumulative")).toBeNull();
    expect(screen.getByTestId("chart-clock")).toBeInTheDocument();
  });

  it("navigation − / + entre périodes", async () => {
    render(<ItemDetailPage type="track" />);
    await userEvent.click(screen.getByRole("button", { name: fr.dashboard.month }));
    await userEvent.click(screen.getByRole("button", { name: dict.prevPeriod }));
    expect(h.query).toHaveBeenLastCalledWith(expect.objectContaining({ range: "month", offset: -1 }));
    await userEvent.click(screen.getByRole("button", { name: dict.nextPeriod }));
    expect(h.query).toHaveBeenLastCalledWith(expect.objectContaining({ range: "month", offset: 0 }));
  });

  it("période personnalisée : champs de dates", async () => {
    setData(makeDetail(), { startDate: "2026-01-01", endDate: "2026-01-31" });
    render(<ItemDetailPage type="track" />);
    await userEvent.click(screen.getByRole("button", { name: fr.dashboard.custom }));
    expect(h.query).toHaveBeenLastCalledWith(expect.objectContaining({ range: "custom", customStart: "2026-01-01", customEnd: "2026-01-31" }));
    expect(screen.getByLabelText(dict.dateStart)).toBeInTheDocument();
  });

  it("replie toute la barre et conserve les dates personnalisées au dépliage", async () => {
    setData(makeDetail(), { startDate: "2026-01-01", endDate: "2026-01-31" });
    render(<ItemDetailPage type="track" />);
    await userEvent.click(screen.getByRole("button", { name: fr.dashboard.custom }));
    const toolbar = within(screen.getByRole("group", { name: dict.periodTitle }));
    const toggle = toolbar.getByRole("button", { name: fr.dashboard.filtersBtn });
    const start = toolbar.getByLabelText(dict.dateStart);
    const end = toolbar.getByLabelText(dict.dateEnd);

    await userEvent.click(toggle);
    expect(toolbar.getAllByRole("button")).toEqual([toggle]);
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(panel).toHaveAttribute("inert");
    expect(panel).toContainElement(start);
    expect(panel).toContainElement(end);
    expect(toggle).toHaveFocus();

    await userEvent.click(toggle);
    expect(panel).not.toHaveAttribute("inert");
    expect(toolbar.getByRole("button", { name: fr.dashboard.custom })).toHaveAttribute("aria-pressed", "true");
    expect(toolbar.getByRole("button", { name: dict.prevPeriod })).toBeVisible();
    expect(start).toBeVisible();
    expect(start).toHaveValue("2026-01-01");
    expect(end).toHaveValue("2026-01-31");
  });
});

describe("ItemDetailPage – états", () => {
  it("replie et déplie une journée sans fermer les autres", async () => {
    setData(makeDetail("track", { recent_plays: [
      { played_at: "2026-09-20T18:30:00", ms_played: 185000 },
      { played_at: "2026-09-19T08:00:00", ms_played: 35000 },
    ] }));
    render(<ItemDetailPage type="track" />);

    const day = screen.getByText("dimanche 20 septembre 2026");
    const firstPlay = screen.getByText("18:30");
    const otherPlay = screen.getByText("08:00");
    expect(firstPlay).toBeVisible();

    await userEvent.click(day);
    expect(firstPlay).not.toBeVisible();
    expect(otherPlay).toBeVisible();

    await userEvent.click(day);
    expect(firstPlay).toBeVisible();
  });

  it("chargement initial : squelette annoncé, sans titre", () => {
    setData(null, { loading: true });
    render(<ItemDetailPage type="track" />);
    expect(screen.getByRole("status", { name: dict.loading })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("rechargement avec des données : le contenu reste affiché et la zone est occupée", () => {
    setData(makeDetail(), { loading: true });
    const { container } = render(<ItemDetailPage type="track" />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(screen.getByText(dict.loading)).toBeInTheDocument();
  });

  it("404 : état d'erreur traduit, sans bouton Réessayer", () => {
    setData(null, { error: new ApiError(404, "Not found") });
    render(<ItemDetailPage type="album" />);
    const state = screen.getByTestId("error-state");
    expect(state).toHaveAttribute("data-status", "404");
    expect(state).toHaveTextContent(dict.notFound);
    expect(state).toHaveTextContent(dict.notFoundMessage);
    expect(screen.queryByText("retry-state")).toBeNull();
  });

  it("autre erreur : message traduit selon le statut et Réessayer", async () => {
    const retry = vi.fn();
    setData(null, { error: new ApiError(500, null), retry });
    render(<ItemDetailPage type="artist" />);
    expect(screen.getByTestId("error-state")).toHaveTextContent(fr.api.errorServer);
    await userEvent.click(screen.getByText("retry-state"));
    expect(retry).toHaveBeenCalled();
  });

  it("erreur réseau : message de connexion", () => {
    setData(null, { error: new TypeError("Failed to fetch") });
    render(<ItemDetailPage type="track" />);
    expect(screen.getByTestId("error-state")).toHaveTextContent(fr.api.errorConnecting);
  });

  it("graphiques sans donnée : les composants reçoivent des tableaux vides (leur état vide s'affiche)", () => {
    const d = makeDetail();
    setData({ ...d, charts: { hourly: [], weekly: [], monthly: [], annual: [], cumulative: [] } });
    render(<ItemDetailPage type="track" />);
    expect(JSON.parse(screen.getByTestId("chart-clock").dataset.props!).data).toEqual([]);
  });
});
