import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../constants/locales/lang";
import PlaylistsOverview from "./PlaylistsOverview";

const dict = languages.fr.explore;

vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("./SmartPlaylistDialog", () => ({
  default: ({ kind, onClose }: { kind: string; onClose: () => void }) => <div role="dialog" aria-label={kind}><button onClick={onClose}>fermer</button></div>,
}));

describe("PlaylistsOverview", () => {
  it("propose les découvertes et les indémodables et ouvre l'aperçu du bon type", async () => {
    render(<PlaylistsOverview />);
    expect(screen.getByText(dict.playlists.discoveries.title)).toBeInTheDocument();
    expect(screen.getByText(dict.playlists.timeless.summary)).toBeInTheDocument();
    expect(screen.getByText(dict.playlists.gems.title)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(screen.getAllByRole("button", { name: dict.playlistButton })[1]);
    expect(screen.getByRole("dialog", { name: "timeless" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "fermer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
