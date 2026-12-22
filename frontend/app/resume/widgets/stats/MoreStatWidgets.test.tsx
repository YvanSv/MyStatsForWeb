import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DaysListenedWidget, EngagementWidget, FavoriteDayWidget, PeakHourWidget, TopShareWidget, topShare } from "./MoreStatWidgets";

vi.mock("../../../context/languageContext", async () => {
  const { languages } = await import("../../../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});

const item = (name: string, streams: number) => ({ name, streams, minutes: 0, image: null }) as never;
const tops = { tracks: [item("Titre", 10)], albums: [], artists: [item("Artiste", 40)] };

describe("topShare", () => {
  it("part du n°1 dans les streams", () => {
    expect(topShare({ tops, streams: 200 }, "artists")).toEqual({ name: "Artiste", pct: 20 });
    expect(topShare({ tops, streams: 0 }, "artists")).toBeNull();
    expect(topShare({ tops, streams: 100 }, "albums")).toBeNull();
    expect(topShare({ tops: { ...tops, tracks: [item("T", 500)] }, streams: 100 }, "tracks")?.pct).toBe(100);
  });
});

describe("chiffres", () => {
  it("heure de pointe", () => {
    render(<PeakHourWidget w={1} h={1} data={Array.from({ length: 24 }, (_, i) => (i === 21 ? 9 : 1))} />);
    expect(screen.getByText("21 h")).toBeInTheDocument();
  });
  it("heure de pointe vide sans écoute", () => {
    render(<PeakHourWidget w={1} h={1} data={new Array(24).fill(0)} />);
    expect(screen.getByText("Heure de pointe")).toBeInTheDocument();
    expect(screen.queryByText(/ h$/)).toBeNull();
  });
  it("jour favori (lundi = index 0), avec majuscule", () => {
    render(<FavoriteDayWidget w={2} h={1} data={[1, 1, 1, 1, 9, 1, 1]} />);
    expect(screen.getByText("Vendredi")).toBeInTheDocument();
  });
  it("engagement borné à 100 %", () => {
    render(<EngagementWidget w={1} h={1} data={140} />);
    expect(screen.getByText("100 %")).toBeInTheDocument();
  });
  it("jours d'écoute", () => {
    render(<DaysListenedWidget w={1} h={1} data={2880} />);
    expect(screen.getByText("2 j")).toBeInTheDocument();
  });
  it("part du n°1 : artiste par défaut", () => {
    render(<TopShareWidget w={2} h={1} data={{ tops, streams: 160 }} />);
    expect(screen.getByText("25 %")).toBeInTheDocument();
    expect(screen.getByText("Artiste")).toBeInTheDocument();
  });
});
