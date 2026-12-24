import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../../constants/locales/lang";
import { apiRequest } from "../../services/api";
import LibrarySearch from "../LibrarySearch";
import HomeSearch from "./HomeSearch";

vi.mock("../../context/languageContext", async () => {
  const { languages } = await import("../../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("next/link", () => ({
  default: ({ href, children, onClick, ...rest }: { href: string; children: React.ReactNode; onClick?: () => void } & Record<string, unknown>) => (
    <a href={href} onClick={(e) => { e.preventDefault(); onClick?.(); }} {...rest}>{children}</a>
  ),
}));
vi.mock("../../services/api", () => ({ apiRequest: vi.fn() }));

const t = languages.fr;
const request = vi.mocked(apiRequest);
const RESULTS = [
  { type: "track", id: 1, name: "Daft Punk Is Playing" },
  { type: "artist", id: 7, name: "Daft Punk" },
];

beforeEach(() => { request.mockReset().mockResolvedValue(RESULTS); });

const field = () => screen.getByRole("combobox", { name: t.home.searchHint });
const typeQuery = async (text: string) => {
  const user = userEvent.setup();
  await user.type(field(), text);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
  return user;
};

describe("HomeSearch", () => {
  it("on écrit directement dans le champ et les résultats s'affichent dessous, groupés par type", async () => {
    render(<HomeSearch />);
    expect(screen.queryByTestId("search-results")).toBeNull();
    await typeQuery("daft");
    expect(request).toHaveBeenCalledWith(expect.stringContaining("q=daft"), expect.anything());
    const results = screen.getByTestId("search-results");
    expect(field()).toHaveAttribute("aria-expanded", "true");
    expect(within(results).getByRole("link", { name: "Daft Punk" })).toHaveAttribute("href", expect.stringContaining("/my/artists/7"));
    expect(within(results).getByText(t.explore.searchGroups.track)).toBeInTheDocument();
  });

  it("chaque résultat montre son image (ou l'icône du type), l'artiste, les écoutes et le texte recherché en évidence", async () => {
    request.mockResolvedValue([
      { type: "track", id: 1, name: "Daft Punk Is Playing", artist: "LCD Soundsystem", plays: 12, image: "https://img/cover.jpg" },
      { type: "artist", id: 7, name: "Daft Punk", artist: null, plays: 1, image: null },
      { type: "album", id: 3, name: "Punk Album", artist: "Daft Punk", plays: 4, image: null },
    ]);
    render(<HomeSearch />);
    await typeQuery("punk");
    const results = screen.getByTestId("search-results");
    const track = within(results).getByRole("link", { name: /Daft Punk Is Playing/ });
    expect(track.querySelector("img")).toHaveAttribute("src", "https://img/cover.jpg");
    expect(within(track).getByText("LCD Soundsystem · 12 écoutes")).toBeInTheDocument();
    expect(within(track).getByText("Punk", { selector: "mark" })).toBeInTheDocument();
    const artist = within(results).getByRole("link", { name: /^Daft Punk\s*1 écoute/ });
    expect(artist.querySelector("img")).toBeNull();
    expect(within(results).getAllByRole("region").map((group) => group.getAttribute("aria-label")))
      .toEqual([t.explore.searchGroups.track, t.explore.searchGroups.album, t.explore.searchGroups.artist]);  // titres, albums, artistes
  });

  it("n'interroge pas l'API avant 2 caractères", async () => {
    render(<HomeSearch />);
    await typeQuery("d");
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByTestId("search-results")).toBeNull();
  });

  it("se referme avec Échap, au clic à côté et au choix d'un résultat", async () => {
    render(<><HomeSearch /><p>ailleurs</p></>);
    const user = await typeQuery("daft");
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("search-results")).toBeNull();

    await user.click(field());
    expect(screen.getByTestId("search-results")).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByText("ailleurs"));
    expect(screen.queryByTestId("search-results")).toBeNull();

    await user.click(field());
    await user.click(screen.getByRole("link", { name: "Daft Punk" }));
    expect(screen.queryByTestId("search-results")).toBeNull();
    expect(field()).toHaveValue("");
  });

  it("la croix vide le champ", async () => {
    render(<HomeSearch />);
    const user = await typeQuery("daft");
    await user.click(screen.getByRole("button", { name: t.explore.close }));
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
  });

  it("Ctrl K place le curseur dans le champ de l'accueil au lieu d'ouvrir la fenêtre", () => {
    render(<><LibrarySearch /><HomeSearch /></>);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(field()).toHaveFocus();
    // La barre du header ne s'est pas dépliée : un seul champ de recherche
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
  });
});
