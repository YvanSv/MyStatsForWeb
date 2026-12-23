import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../constants/locales/lang";
import { FRONT_ROUTES } from "../constants/routes";
import Header from "./Header";

const dict = languages.fr.header;

// --- Mocks -----------------------------------------------------------------

const h = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  auth: {} as Record<string, any>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  spotify: {} as Record<string, any>,
  push: vi.fn(),
  pathname: "/",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
  usePathname: () => h.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  // Lien simulé : on garde href et onClick, mais on neutralise la navigation native de jsdom
  default: ({ href, children, onClick, ...rest }: { href: string; children: React.ReactNode; onClick?: () => void } & Record<string, unknown>) => (
    <a href={href} onClick={(e) => { e.preventDefault(); onClick?.(); }} {...rest}>{children}</a>
  ),
}));
vi.mock("next/image", () => ({
  // `priority` est une prop next/image qui n'existe pas sur <img>
  default: ({ priority, alt, ...props }: { priority?: boolean; alt?: string } & Record<string, unknown>) => {
    void priority;
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt={alt ?? ""} {...props} />;
  },
}));
vi.mock("../context/authContext", () => ({ useAuth: () => h.auth }));
vi.mock("../context/currentlyPlayingContext", () => ({ useSpotify: () => h.spotify }));
vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("./LibrarySearch", () => ({ default: () => null }));
vi.mock("./small_elements/SpotifyLiveCard", () => ({
  default: (props: { isListening: boolean; data: { title?: string }; currentProgress: number; size: string }) => (
    <div data-testid="live-card" data-listening={String(props.isListening)} data-progress={props.currentProgress} data-size={props.size}>
      {props.data?.title}
    </div>
  ),
}));

// --- Helpers ---------------------------------------------------------------

const makeUser = (overrides = {}) => ({ id: 1, user_name: "Yvan", avatar: "https://img/avatar.png", ...overrides });
const pcNav = () => screen.getAllByRole("navigation")[0];
const burger = (container: HTMLElement) => container.querySelector('button[aria-controls="menu-mobile"]') as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  h.pathname = "/";
  h.auth = { isLoggedIn: true, user: makeUser(), logout: vi.fn() };
  h.spotify = { listening: { is_listening: false, data: null }, localProgress: 0 };
});

// --- Tests -----------------------------------------------------------------

describe("Header – logo", () => {
  it("affiche le logo et le nom de l'application", () => {
    render(<Header />);
    expect(screen.getByAltText("Logo")).toHaveAttribute("src", "/logo.png");
    expect(screen.getByText("MyStats")).toBeInTheDocument();
  });

  it("redirige vers l'accueil au clic sur le logo", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(screen.getByText("MyStats"));
    expect(h.push).toHaveBeenCalledWith("/");
  });
});
const MY_STATS_PATHS = [
  // Lus ligne par ligne sur 2 colonnes : titres, albums et artistes empilés à droite
  FRONT_ROUTES.MY_RANKINGS, FRONT_ROUTES.MY_TRACKS, FRONT_ROUTES.MY_JOURNAL, FRONT_ROUTES.MY_ALBUMS,
  FRONT_ROUTES.DASHBOARD, FRONT_ROUTES.MY_ARTISTS, FRONT_ROUTES.MY_COMPARE,
];
const GLOBAL_PATHS = [FRONT_ROUTES.GLOBAL_TRACKS, FRONT_ROUTES.GLOBAL_ALBUMS, FRONT_ROUTES.GLOBAL_ARTISTS];
const SHARE_PATHS = [FRONT_ROUTES.PROFILE, FRONT_ROUTES.PROFILE_EDIT, FRONT_ROUTES.RESUME];
const HELP_PATHS = [FRONT_ROUTES.HELP, FRONT_ROUTES.ABOUT];
const ACCOUNT_PATHS = [FRONT_ROUTES.ACCOUNT, FRONT_ROUTES.IMPORT, FRONT_ROUTES.SETTINGS];
const ADMIN_PATHS = [FRONT_ROUTES.ADMIN, FRONT_ROUTES.ADMIN_CONFLICTS, FRONT_ROUTES.ADMIN_CREATE_REQUESTS, FRONT_ROUTES.ADMIN_MERGE_REQUESTS];

const trigger = (label: string) => within(pcNav()).getByRole("button", { name: label });
const panelOf = (label: string) => document.getElementById(trigger(label).getAttribute("aria-controls")!)!;
const hrefsIn = (root: HTMLElement) => Array.from(root.querySelectorAll("a")).map((a) => a.getAttribute("href"));

describe("Header – navigation principale", () => {
  it("affiche les menus Mes stats, Communauté, Partager et Aide quand on est connecté", () => {
    render(<Header />);
    const labels = within(pcNav()).getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual([dict.myStats, dict.global, dict.share, dict.help]);
  });

  it("n'affiche que Communauté et Aide à un visiteur", () => {
    h.auth = { isLoggedIn: false, user: null, logout: vi.fn() };
    render(<Header />);
    const labels = within(pcNav()).getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual([dict.global, dict.help]);
  });

  it("range chaque page dans son menu", () => {
    render(<Header />);
    expect(hrefsIn(panelOf(dict.myStats))).toEqual(MY_STATS_PATHS);
    expect(hrefsIn(panelOf(dict.global))).toEqual(GLOBAL_PATHS);
    expect(hrefsIn(panelOf(dict.share))).toEqual(SHARE_PATHS);
    expect(hrefsIn(panelOf(dict.help))).toEqual(HELP_PATHS);
  });

  it("donne un titre et une description à chaque page", () => {
    render(<Header />);
    const panel = panelOf(dict.myStats);
    expect(panel).toHaveTextContent(dict.items.journal.title);
    expect(panel).toHaveTextContent(dict.items.journal.desc);
  });

  it("garde les menus fermés par défaut", () => {
    render(<Header />);
    for (const label of [dict.myStats, dict.global, dict.share, dict.help]) {
      expect(trigger(label)).toHaveAttribute("aria-expanded", "false");
      expect(panelOf(label)).not.toBeVisible();
    }
  });

  it("ouvre un menu au clic et le referme au second clic", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(trigger(dict.global));
    expect(trigger(dict.global)).toHaveAttribute("aria-expanded", "true");
    expect(within(panelOf(dict.global)).getByRole("link", { name: new RegExp(dict.items.globalAlbums.title) })).toBeVisible();
    await user.click(trigger(dict.global));
    expect(trigger(dict.global)).toHaveAttribute("aria-expanded", "false");
  });

  it("ouvre et referme un menu au clavier (Entrée sur le bouton, sans survol)", () => {
    render(<Header />);
    fireEvent.click(trigger(dict.share));
    expect(panelOf(dict.share)).toBeVisible();
    fireEvent.click(trigger(dict.share));
    expect(panelOf(dict.share)).not.toBeVisible();
  });

  it("ouvre un menu au survol et le referme quand la souris s'en va", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.hover(trigger(dict.help));
    expect(panelOf(dict.help)).toBeVisible();
    await user.unhover(trigger(dict.help));
    expect(panelOf(dict.help)).not.toBeVisible();
  });

  it("referme le menu avec Échap", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(trigger(dict.myStats));
    await user.keyboard("{Escape}");
    expect(panelOf(dict.myStats)).not.toBeVisible();
  });

  it("referme le menu au clic sur une page", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(trigger(dict.myStats));
    await user.click(within(panelOf(dict.myStats)).getByRole("link", { name: new RegExp(dict.items.tracks.title) }));
    expect(panelOf(dict.myStats)).not.toBeVisible();
  });

  it("met en avant la page ouverte et son menu", () => {
    h.pathname = FRONT_ROUTES.MY_TRACKS;
    render(<Header />);
    expect(panelOf(dict.myStats).querySelector(`a[href="${FRONT_ROUTES.MY_TRACKS}"]`)).toHaveAttribute("aria-current", "page");
    // La vue d'ensemble (/my) ne s'allume que sur sa propre page
    expect(panelOf(dict.myStats).querySelector(`a[href="${FRONT_ROUTES.MY_RANKINGS}"]`)).not.toHaveAttribute("aria-current");
    expect(trigger(dict.myStats)).toHaveClass("text-vert");
    expect(trigger(dict.global)).not.toHaveClass("text-vert");
  });

  it("n'allume pas le profil public sur la page de modification du profil", () => {
    h.pathname = FRONT_ROUTES.PROFILE_EDIT;
    render(<Header />);
    const panel = panelOf(dict.share);
    expect(panel.querySelector(`a[href="${FRONT_ROUTES.PROFILE}"]`)).not.toHaveAttribute("aria-current");
    expect(panel.querySelector(`a[href="${FRONT_ROUTES.PROFILE_EDIT}"]`)).toHaveAttribute("aria-current", "page");
  });
});

describe("Header – utilisateur déconnecté", () => {
  beforeEach(() => { h.auth = { isLoggedIn: false, user: null, logout: vi.fn() }; });

  it("affiche le bouton de connexion qui mène à la page d'authentification", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(screen.getByRole("button", { name: dict.login }));
    expect(h.push).toHaveBeenCalledWith(FRONT_ROUTES.AUTH);
  });

  it("n'affiche ni menu utilisateur ni pastille d'écoute", () => {
    h.spotify.listening = { is_listening: true, data: { cover_url: "c.png", title: "Song" } };
    render(<Header />);
    expect(screen.queryByRole("button", { name: /Yvan/ })).not.toBeInTheDocument();
    expect(screen.queryByText(dict.live)).not.toBeInTheDocument();
  });
});

describe("Header – menu utilisateur", () => {
  const userButton = () => screen.getByRole("button", { name: /Yvan/ });
  const userPanel = () => document.getElementById("menu-user")!;

  it("est fermé par défaut et s'ouvre au clic sur l'avatar", async () => {
    const user = userEvent.setup();
    render(<Header />);
    expect(userPanel()).not.toBeVisible();
    await user.click(userButton());
    expect(userButton()).toHaveAttribute("aria-expanded", "true");
    expect(userPanel()).toBeVisible();
  });

  it("mène au profil public, au compte, à l'import et aux paramètres", () => {
    render(<Header />);
    expect(hrefsIn(userPanel())).toEqual([FRONT_ROUTES.PROFILE, ...ACCOUNT_PATHS]);
    expect(userPanel()).toHaveTextContent(dict.viewProfile);
  });

  it("ajoute les pages d'administration pour un administrateur", () => {
    h.auth.user = makeUser({ isAdmin: true });
    render(<Header />);
    expect(hrefsIn(userPanel())).toEqual([FRONT_ROUTES.PROFILE, ...ACCOUNT_PATHS, ...ADMIN_PATHS]);
  });

  it("déconnecte l'utilisateur", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(userButton());
    await user.click(within(userPanel()).getByRole("button", { name: dict.logout }));
    expect(h.auth.logout).toHaveBeenCalledTimes(1);
    expect(userPanel()).not.toBeVisible();
  });

  it("se referme avec Échap", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(userButton());
    await user.keyboard("{Escape}");
    expect(userPanel()).not.toBeVisible();
  });
});

describe("Header – toutes les pages sont accessibles", () => {
  it("propose chaque page du site à un utilisateur connecté", () => {
    h.auth.user = makeUser({ isAdmin: true });
    const { container } = render(<Header />);
    const hrefs = hrefsIn(container);
    for (const path of [...MY_STATS_PATHS, ...GLOBAL_PATHS, ...SHARE_PATHS, ...HELP_PATHS, ...ACCOUNT_PATHS, ...ADMIN_PATHS]) {
      expect(hrefs).toContain(path);
    }
  });

  it("ne montre aucune page d'administration à un non-administrateur", () => {
    const { container } = render(<Header />);
    for (const path of ADMIN_PATHS) expect(hrefsIn(container)).not.toContain(path);
  });
});

describe("Header – écoute Spotify en direct", () => {
  it("n'affiche pas la pastille quand aucune donnée d'écoute n'est disponible", () => {
    render(<Header />);
    expect(screen.queryByText(dict.live)).not.toBeInTheDocument();
    expect(screen.queryByTestId("live-card")).not.toBeInTheDocument();
  });

  it("affiche la pochette, le badge « Direct » et la carte d'écoute quand des données existent", () => {
    h.spotify.listening = { is_listening: true, data: { cover_url: "https://img/cover.png", title: "Song" } };
    h.spotify.localProgress = 4200;
    const { container } = render(<Header />);
    expect(screen.getByText(dict.live)).toBeInTheDocument();
    expect(container.querySelector('img[src="https://img/cover.png"]')).toBeInTheDocument();
    const card = screen.getByTestId("live-card");
    expect(card).toHaveTextContent("Song");
    expect(card).toHaveAttribute("data-listening", "true");
    expect(card).toHaveAttribute("data-progress", "4200");
    expect(card).toHaveAttribute("data-size", "xs");
  });

  it("ouvre la page Spotify du titre dans un nouvel onglet", () => {
    h.spotify.listening = { is_listening: true, data: { cover_url: "c.png", title: "Song", spotify_url: "https://open.spotify.com/track/abc" } };
    render(<Header />);
    const link = screen.getByRole("link", { name: languages.fr.a11y.openInSpotify });
    expect(link).toHaveAttribute("href", "https://open.spotify.com/track/abc");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("ouvre le lecteur web de Spotify quand le titre n'a pas d'adresse, ou une adresse douteuse", () => {
    h.spotify.listening = { is_listening: true, data: { cover_url: "c.png", title: "Song", spotify_url: "https://evil.example/x" } };
    render(<Header />);
    expect(screen.getByRole("link", { name: languages.fr.a11y.openInSpotify })).toHaveAttribute("href", "https://open.spotify.com");
  });

  it("décrit la pochette avec le titre du morceau (texte alternatif)", () => {
    h.spotify.listening = { is_listening: true, data: { cover_url: "https://img/cover.png", title: "Song" } };
    render(<Header />);
    expect(screen.getByAltText("Song")).toHaveAttribute("src", "https://img/cover.png");
  });

  it("transmet l'état « en pause » à la carte quand is_listening est faux", () => {
    h.spotify.listening = { is_listening: false, data: { cover_url: "c.png", title: "Paused" } };
    render(<Header />);
    expect(screen.getByTestId("live-card")).toHaveAttribute("data-listening", "false");
  });
});

describe("Header – images absentes (pas de <img> sans src)", () => {
  it("affiche l'initiale du pseudo quand l'utilisateur n'a pas d'avatar", () => {
    h.auth.user = makeUser({ avatar: undefined });
    const { container } = render(<Header />);
    expect(screen.queryByAltText("Aperçu de l'avatar")).not.toBeInTheDocument();
    expect(container.querySelector("img:not([src])")).toBeNull();
    expect(screen.getAllByText("Y").length).toBeGreaterThan(0);
  });

  it("affiche l'initiale du pseudo par défaut traduit sans avatar ni utilisateur chargé", () => {
    h.auth.user = null;
    render(<Header />);
    expect(screen.getAllByText("N").length).toBeGreaterThan(0);
  });

  it("affiche un repli à la place de la pochette quand cover_url est absent", () => {
    h.spotify.listening = { is_listening: true, data: { title: "Song" } };
    const { container } = render(<Header />);
    expect(screen.queryByAltText("Song")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Song" })).toBeInTheDocument();
    expect(container.querySelector("img:not([src])")).toBeNull();
    expect(screen.getByText(dict.live)).toBeInTheDocument();
  });

  it("n'affiche aucune balise <img> sans src, même sans avatar ni pochette", () => {
    h.auth.user = makeUser({ avatar: "" });
    h.spotify.listening = { is_listening: true, data: { cover_url: "", title: "Song" } };
    const { container } = render(<Header />);
    for (const img of Array.from(container.querySelectorAll("img"))) expect(img).toHaveAttribute("src");
  });
});


describe("Header – menu mobile", () => {
  it("est fermé par défaut", () => {
    const { container } = render(<Header />);
    expect(burger(container)).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("menu-mobile")).toBeNull();
  });

  it("liste toutes les parties du site et le compte, puis se referme au clic sur une page", async () => {
    const user = userEvent.setup();
    const { container } = render(<Header />);
    await user.click(burger(container));
    const menu = document.getElementById("menu-mobile")!;
    for (const label of [dict.myStats, dict.global, dict.share, dict.help]) {
      expect(within(menu).getByRole("region", { name: label })).toBeInTheDocument();
    }
    expect(hrefsIn(menu)).toEqual([...MY_STATS_PATHS, ...GLOBAL_PATHS, ...SHARE_PATHS, ...HELP_PATHS, ...ACCOUNT_PATHS]);
    await user.click(within(menu).getByRole("link", { name: dict.items.journal.title }));
    expect(document.getElementById("menu-mobile")).toBeNull();
  });

  it("déconnecte depuis le menu mobile", async () => {
    const user = userEvent.setup();
    const { container } = render(<Header />);
    await user.click(burger(container));
    await user.click(within(document.getElementById("menu-mobile")!).getByRole("button", { name: dict.logout }));
    expect(h.auth.logout).toHaveBeenCalledTimes(1);
    expect(document.getElementById("menu-mobile")).toBeNull();
  });

  it("propose la connexion à un visiteur", async () => {
    h.auth = { isLoggedIn: false, user: null, logout: vi.fn() };
    const user = userEvent.setup();
    const { container } = render(<Header />);
    await user.click(burger(container));
    const menu = document.getElementById("menu-mobile")!;
    expect(hrefsIn(menu)).toEqual([...GLOBAL_PATHS, ...HELP_PATHS, FRONT_ROUTES.AUTH]);
  });
});
