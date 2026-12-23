/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../constants/locales/lang";
import { ApiError } from "../services/api";
import SmartPlaylistDialog from "./SmartPlaylistDialog";
import { cacheKey, localDateKey, writeCache } from "../services/cache";
import { playlistCacheKey } from "../services/explore";

const dict = languages.fr.explore;

const h = vi.hoisted(() => ({
  user: null as any,
  loginSpotify: vi.fn(),
  getSmartPlaylist: vi.fn(),
  createPlaylist: vi.fn(),
}));

vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("../context/authContext", () => ({ useAuth: () => ({ user: h.user, loginSpotify: h.loginSpotify }) }));
vi.mock("../hooks/useApiMyDatas", () => ({
  useApiMyDatas: () => ({ getSmartPlaylist: h.getSmartPlaylist, createPlaylist: h.createPlaylist }),
}));

const track = (id: number) => ({ id, name: `Titre ${id}`, artist: "Bekar", cover: null, plays: 5, months: 1, rating: 1 });
const PLAYLIST = { kind: "rediscover", size: 2, cutoff: "2026-06-12", tracks: [track(1), track(2), track(3)] };

const titles = () => within(screen.getByRole("list")).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  h.user = { is_logged_in: true, id: 1, providers: { SPOTIFY: { has: true, email: null } } };
  h.loginSpotify.mockReset();
  h.getSmartPlaylist.mockReset().mockResolvedValue(PLAYLIST);
  h.createPlaylist.mockReset().mockResolvedValue({ url: "https://open.spotify.com/playlist/pl1", added: 2 });
});

describe("SmartPlaylistDialog", () => {
  it("affiche un squelette de la taille de la liste pendant le chargement, puis les titres", async () => {
    let resolve!: (value: unknown) => void;
    h.getSmartPlaylist.mockReturnValue(new Promise((done) => { resolve = done; }));
    render(<SmartPlaylistDialog kind="rediscover" onClose={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(dict.loading);
    expect(screen.getAllByTestId("playlist-skeleton-row")).toHaveLength(12);
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "true");
    resolve(PLAYLIST);
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(screen.queryByTestId("playlist-skeleton-row")).toBeNull();
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "false");
  });

  it("s'ouvre tout de suite sur la liste déjà chargée (pochettes de l'accueil), puis l'actualise", async () => {
    writeCache(cacheKey(1, playlistCacheKey("rediscover", localDateKey())), PLAYLIST);
    let resolve!: (value: unknown) => void;
    h.getSmartPlaylist.mockReturnValue(new Promise((done) => { resolve = done; }));
    render(<SmartPlaylistDialog kind="rediscover" onClose={vi.fn()} />);
    expect(titles()).toHaveLength(2);
    expect(screen.queryByTestId("playlist-skeleton-row")).toBeNull();
    await act(async () => resolve({ ...PLAYLIST, tracks: [track(7), track(8)] }));
    expect(screen.getByText("Titre 7")).toBeInTheDocument();
  });

  it("remplace un titre retiré par le suivant puis crée la playlist dans cet ordre", async () => {
    render(<SmartPlaylistDialog kind="rediscover" onClose={vi.fn()} />);
    await screen.findByText("Titre 1");
    expect(titles()).toHaveLength(2);
    expect(screen.queryByText("Titre 3")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: dict.removeTrack("Titre 1") }));
    expect(screen.queryByText("Titre 1")).toBeNull();
    expect(screen.getByText("Titre 3")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Spotify/ }));
    expect(h.getSmartPlaylist).toHaveBeenCalledWith("rediscover");
    expect(h.createPlaylist).toHaveBeenCalledWith(dict.playlists.rediscover.name, dict.playlists.rediscover.description, [2, 3], "rediscover");
    expect(await screen.findByRole("link", { name: new RegExp(dict.openSpotify) })).toHaveAttribute("href", "https://open.spotify.com/playlist/pl1");
  });

  it("propose de reconnecter Spotify quand le droit de créer une playlist manque", async () => {
    h.createPlaylist.mockRejectedValue(new ApiError(409, { detail: "Reconnecte ton compte Spotify." }));
    render(<SmartPlaylistDialog kind="rediscover" onClose={vi.fn()} />);
    await screen.findByText("Titre 1");
    await userEvent.click(screen.getByRole("button", { name: /Spotify/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Reconnecte ton compte Spotify.");
    await userEvent.click(screen.getByRole("button", { name: new RegExp(dict.reconnectSpotify) }));
    expect(h.loginSpotify).toHaveBeenCalledTimes(1);
  });

  it("désactive la création sans compte Spotify lié", async () => {
    h.user = { is_logged_in: true, id: 1, providers: { SPOTIFY: { has: false, email: null } } };
    render(<SmartPlaylistDialog kind="rediscover" onClose={vi.fn()} />);
    await screen.findByText("Titre 1");
    expect(screen.getByRole("button", { name: /^Spotify/ })).toBeDisabled();
    expect(screen.getByText(dict.noSpotify)).toBeInTheDocument();
  });

  it("ferme avec Échap", async () => {
    const onClose = vi.fn();
    render(<SmartPlaylistDialog kind="rediscover" onClose={onClose} />);
    await waitFor(() => expect(h.getSmartPlaylist).toHaveBeenCalled());
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("utilise les textes et le nom propres au type de playlist", async () => {
    h.getSmartPlaylist.mockResolvedValue({ ...PLAYLIST, kind: "timeless", cutoff: "2025-12-12" });
    render(<SmartPlaylistDialog kind="timeless" onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: dict.playlists.timeless.dialogTitle })).toBeInTheDocument();
    await screen.findByText("Titre 1");
    expect(h.getSmartPlaylist).toHaveBeenCalledWith("timeless");
    expect(screen.getByText(dict.playlists.timeless.intro("12 décembre 2025"))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Spotify/ }));
    expect(h.createPlaylist).toHaveBeenCalledWith(dict.playlists.timeless.name, dict.playlists.timeless.description, [1, 2], "timeless");
  });

  it("présente « Il y a un an ce mois-ci » avec le mois visé", async () => {
    h.getSmartPlaylist.mockResolvedValue({ ...PLAYLIST, kind: "year_ago", cutoff: "2025-12-01" });
    render(<SmartPlaylistDialog kind="year_ago" onClose={vi.fn()} />);
    expect(await screen.findByText(dict.playlists.year_ago.intro("décembre 2025"))).toBeInTheDocument();
    expect(h.getSmartPlaylist).toHaveBeenCalledWith("year_ago");
  });

  it("affiche l'introduction des pépites, qui ne dépend d'aucune date", async () => {
    h.getSmartPlaylist.mockResolvedValue({ ...PLAYLIST, kind: "gems", cutoff: null });
    render(<SmartPlaylistDialog kind="gems" onClose={vi.fn()} />);
    expect(await screen.findByText(dict.playlists.gems.intro)).toBeInTheDocument();
  });
});
