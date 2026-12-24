import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../constants/locales/lang";
import { apiRequest } from "../services/api";
import LibrarySearch, { openLibrarySearch } from "./LibrarySearch";

vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("next/link", () => ({
  default: ({ href, children, onClick, ...rest }: { href: string; children: React.ReactNode; onClick?: () => void } & Record<string, unknown>) => (
    <a href={href} onClick={(e) => { e.preventDefault(); onClick?.(); }} {...rest}>{children}</a>
  ),
}));
vi.mock("../services/api", () => ({ apiRequest: vi.fn() }));

const dict = languages.fr.explore;
const request = vi.mocked(apiRequest);
beforeEach(() => { request.mockReset().mockResolvedValue([{ type: "album", id: 3, name: "Discovery" }]); });

const loupe = () => screen.getByRole("button", { name: dict.search });
const field = () => screen.getByRole("combobox", { name: dict.searchHint });

describe("LibrarySearch (header)", () => {
  it("la loupe se déplie en barre de recherche, avec le curseur dedans", async () => {
    render(<LibrarySearch />);
    expect(screen.queryByRole("combobox")).toBeNull();
    await userEvent.setup().click(loupe());
    expect(field()).toHaveFocus();
    expect(screen.queryByRole("button", { name: dict.search })).toBeNull();
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("on écrit directement dedans et les résultats s'affichent dessous ; choisir un résultat replie la barre", async () => {
    render(<LibrarySearch />);
    const user = userEvent.setup();
    await user.click(loupe());
    await user.type(field(), "disc");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
    const results = screen.getByTestId("search-results");
    await user.click(within(results).getByRole("link", { name: "Discovery" }));
    expect(loupe()).toBeInTheDocument();
  });

  it("se replie avec Échap et au clic à côté", async () => {
    render(<><LibrarySearch /><p>ailleurs</p></>);
    const user = userEvent.setup();
    await user.click(loupe());
    await user.keyboard("{Escape}");
    expect(loupe()).toBeInTheDocument();
    await user.click(loupe());
    fireEvent.pointerDown(screen.getByText("ailleurs"));
    expect(loupe()).toBeInTheDocument();
  });

  it("se déplie avec Ctrl K et depuis un autre endroit de la page via openLibrarySearch", () => {
    const { unmount } = render(<LibrarySearch />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(field()).toHaveFocus();
    unmount();
    render(<LibrarySearch />);
    act(() => { openLibrarySearch(); });
    expect(field()).toBeInTheDocument();
  });

  it("liste les utilisateurs au profil public, avec leur @identifiant, vers leur profil", async () => {
    request.mockResolvedValue([
      { type: "track", id: 1, name: "Alibi", artist: "Bekar", plays: 3 },
      { type: "user", id: 9, name: "Alice Martin", image: "alice.jpg", slug: "alice" },
      { type: "user", id: 12, name: "Alix", image: null, slug: null },
    ]);
    render(<LibrarySearch />);
    const user = userEvent.setup();
    await user.click(loupe());
    await user.type(field(), "ali");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
    const results = screen.getByTestId("search-results");
    const users = within(within(results).getByRole("region", { name: dict.searchGroups.user }));
    const alice = users.getByRole("link", { name: /Alice Martin/ });
    expect(alice).toHaveAttribute("href", "/profile/alice");
    expect(alice).toHaveTextContent("@alice");
    expect(alice.querySelector("img")).toHaveClass("rounded-full");
    // Sans identifiant public : profil par son numéro
    expect(users.getByRole("link", { name: /Alix/ })).toHaveAttribute("href", "/profile/12");
    // Groupe après titres, albums et artistes
    const groups = within(results).getAllByRole("region").map(group => group.getAttribute("aria-label"));
    expect(groups).toEqual([dict.searchGroups.track, dict.searchGroups.user]);
  });
});
