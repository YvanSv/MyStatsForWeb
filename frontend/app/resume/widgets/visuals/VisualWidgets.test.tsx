import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ArtistGalleryWidget, CoverMosaicWidget, PodiumWidget, TopCoverWidget, gridFor } from "./VisualWidgets";

vi.mock("../../../context/languageContext", async () => {
  const { languages } = await import("../../../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});

const item = (name: string, image: string | null = `${name}.png`) => ({ name, image, streams: 10, minutes: 1 }) as never;
const tops = { tracks: [item("T1"), item("T2"), item("T3")], albums: [], artists: [item("A1")] };

describe("gridFor", () => {
  it.each([[0, 1, 1, 0], [16, 1, 1, 16], [16, 3, 1, 14], [9, 1, 1, 9], [3, 1, 1, 2]])("%i images en %ix%i → %i affichées", (count, w, h, shown) => {
    expect(gridFor(count, w, h).shown).toBe(shown);
  });
  it("plus de colonnes que de lignes pour un format large", () => {
    const g = gridFor(16, 3, 1);
    expect(g.cols).toBeGreaterThan(g.rows);
  });
});

describe("visuels", () => {
  it("mosaïque : seules les pochettes avec image", () => {
    render(<CoverMosaicWidget w={1} h={1} data={[item("a"), item("b", null), item("c"), item("d"), item("e")]} />);
    expect(screen.getAllByRole("img")).toHaveLength(4);
  });
  it("mosaïque vide", () => {
    render(<CoverMosaicWidget w={1} h={1} data={[]} />);
    expect(screen.queryByRole("img")).toBeNull();
  });
  it("galerie : images rondes et titre", () => {
    render(<ArtistGalleryWidget w={2} h={1} data={[item("x"), item("y")]} settings={{ label: "Mes artistes" }} />);
    expect(screen.getByText("Mes artistes")).toBeInTheDocument();
    screen.getAllByRole("img").forEach((img) => expect(img).toHaveClass("rounded-full"));
  });
  it("grande pochette : n°1 de l'entité choisie, fond flou", () => {
    render(<TopCoverWidget w={2} h={2} data={tops} settings={{ entity: "artists" }} />);
    expect(screen.getByText("A1")).toBeInTheDocument();
    expect(screen.getByTestId("top-cover-backdrop")).toBeInTheDocument();
  });
  it("grande pochette vide si l'entité n'a pas de n°1", () => {
    render(<TopCoverWidget w={2} h={2} data={tops} settings={{ entity: "albums" }} />);
    expect(screen.queryByTestId("top-cover-backdrop")).toBeNull();
  });
  it("podium : ordre 2e, 1er, 3e", () => {
    render(<PodiumWidget w={2} h={2} data={tops} />);
    const steps = screen.getAllByTestId("podium-step");
    expect(steps.map((s) => s.textContent)).toEqual(["T22", "T11", "T33"]);
  });
});
