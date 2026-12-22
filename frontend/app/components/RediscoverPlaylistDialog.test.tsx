/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../constants/locales/lang";
import { ApiError } from "../services/api";
import RediscoverPlaylistDialog from "./RediscoverPlaylistDialog";

const dict = languages.fr.explore;

const h = vi.hoisted(() => ({
  user: null as any,
  loginSpotify: vi.fn(),
  getRediscoverPlaylist: vi.fn(),
  createRediscoverPlaylist: vi.fn(),
}));

vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("../context/authContext", () => ({ useAuth: () => ({ user: h.user, loginSpotify: h.loginSpotify }) }));
vi.mock("../hooks/useApiMyDatas", () => ({
  useApiMyDatas: () => ({ getRediscoverPlaylist: h.getRediscoverPlaylist, createRediscoverPlaylist: h.createRediscoverPlaylist }),
}));

const track = (id: number) => ({ id, name: `Titre ${id}`, artist: "Bekar", cover: null, plays: 5, rating: 1, last_date: "2025-11-01" });
const PLAYLIST = { size: 2, cutoff: "2026-06-12", tracks: [track(1), track(2), track(3)] };

const titles = () => within(screen.getByRole("list")).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  h.user = { is_logged_in: true, id: 1, providers: { SPOTIFY: { has: true, email: null } } };
  h.loginSpotify.mockReset();
  h.getRediscoverPlaylist.mockReset().mockResolvedValue(PLAYLIST);
  h.createRediscoverPlaylist.mockReset().mockResolvedValue({ url: "https://open.spotify.com/playlist/pl1", added: 2 });
});

describe("RediscoverPlaylistDialog", () => {
  it("remplace un titre retiré par le suivant puis crée la playlist dans cet ordre", async () => {
    render(<RediscoverPlaylistDialog onClose={vi.fn()} />);
    await screen.findByText("Titre 1");
    expect(titles()).toHaveLength(2);
    expect(screen.queryByText("Titre 3")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: dict.removeTrack("Titre 1") }));
    expect(screen.queryByText("Titre 1")).toBeNull();
    expect(screen.getByText("Titre 3")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Spotify/ }));
    expect(h.createRediscoverPlaylist).toHaveBeenCalledWith(dict.playlistName, dict.playlistDescription, [2, 3]);
    expect(await screen.findByRole("link", { name: new RegExp(dict.openSpotify) })).toHaveAttribute("href", "https://open.spotify.com/playlist/pl1");
  });

  it("propose de reconnecter Spotify quand le droit de créer une playlist manque", async () => {
    h.createRediscoverPlaylist.mockRejectedValue(new ApiError(409, { detail: "Reconnecte ton compte Spotify." }));
    render(<RediscoverPlaylistDialog onClose={vi.fn()} />);
    await screen.findByText("Titre 1");
    await userEvent.click(screen.getByRole("button", { name: /Spotify/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Reconnecte ton compte Spotify.");
    await userEvent.click(screen.getByRole("button", { name: new RegExp(dict.reconnectSpotify) }));
    expect(h.loginSpotify).toHaveBeenCalledTimes(1);
  });

  it("désactive la création sans compte Spotify lié", async () => {
    h.user = { is_logged_in: true, id: 1, providers: { SPOTIFY: { has: false, email: null } } };
    render(<RediscoverPlaylistDialog onClose={vi.fn()} />);
    await screen.findByText("Titre 1");
    expect(screen.getByRole("button", { name: /^Spotify/ })).toBeDisabled();
    expect(screen.getByText(dict.noSpotify)).toBeInTheDocument();
  });

  it("ferme avec Échap", async () => {
    const onClose = vi.fn();
    render(<RediscoverPlaylistDialog onClose={onClose} />);
    await waitFor(() => expect(h.getRediscoverPlaylist).toHaveBeenCalled());
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});
