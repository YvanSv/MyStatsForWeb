import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { FirstPlayWidget, LongestRepeatWidget, YearAgoWidget } from "./MemoryWidgets";

vi.mock("../../../context/languageContext", async () => {
  const { languages } = await import("../../../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});

const play = { name: "Titre", artist: "Artiste", image: null, played_at: "2026-01-05T12:00:00Z", count: 6 } as never;

describe("souvenirs", () => {
  it("il y a un an : nom et streams", () => {
    render(<YearAgoWidget w={2} h={1} data={{ name: "Vieux tube", image: null, streams: 42, minutes: 1 } as never} />);
    expect(screen.getByText("Vieux tube")).toBeInTheDocument();
    expect(screen.getByText(/^42 /)).toBeInTheDocument();
  });
  it("vide sans données", () => {
    render(<YearAgoWidget w={1} h={1} data={null} />);
    expect(screen.queryByText("Vieux tube")).toBeNull();
  });
  it("premier titre : date dans le fuseau du navigateur", () => {
    render(<FirstPlayWidget w={2} h={1} data={play} />);
    expect(screen.getByText("5 janvier 2026")).toBeInTheDocument();
    expect(screen.getByText("Artiste")).toBeInTheDocument();
  });
  it("plus long d'affilée", () => {
    render(<LongestRepeatWidget w={2} h={1} data={play} />);
    expect(screen.getByText("6 fois d'affilée")).toBeInTheDocument();
  });
  it("plus long d'affilée vide sans compte", () => {
    render(<LongestRepeatWidget w={2} h={1} data={{ ...(play as object), count: 0 } as never} />);
    expect(screen.queryByText("Titre")).toBeNull();
  });
});
