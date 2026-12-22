import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ActivityCalendarWidget, ActivityCurveWidget, ArtistShareWidget, HoursChartWidget, WeekdaysChartWidget, calendarWeeks, fillDays } from "./ChartWidgets";

vi.mock("../../../context/languageContext", async () => {
  const { languages } = await import("../../../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});

const hours = Array.from({ length: 24 }, (_, i) => (i === 21 ? 50 : i));
const artist = (name: string, streams: number) => ({ name, streams, minutes: 0, image: null }) as never;

describe("fillDays", () => {
  it("comble les jours sans écoute avec 0", () => {
    expect(fillDays([{ date: "2026-01-01", streams: 3, minutes: 9 }, { date: "2026-01-04", streams: 1, minutes: 2 }], "streams"))
      .toEqual([{ date: "2026-01-01", value: 3 }, { date: "2026-01-02", value: 0 }, { date: "2026-01-03", value: 0 }, { date: "2026-01-04", value: 1 }]);
  });
  it("utilise la métrique demandée et ignore les dates invalides", () => {
    expect(fillDays([{ date: "nope", streams: 1, minutes: 1 }, { date: "2026-01-01", streams: 3, minutes: 9 }], "minutes")).toEqual([{ date: "2026-01-01", value: 9 }]);
    expect(fillDays(undefined as never, "streams")).toEqual([]);
  });
});

describe("graphiques", () => {
  it("heures : 24 barres, la plus haute en pleine couleur", () => {
    render(<HoursChartWidget w={3} h={1} data={hours} />);
    const bars = screen.getAllByTestId("bar");
    expect(bars).toHaveLength(24);
    expect(bars[21]).toHaveStyle({ opacity: "1" });
    expect(bars[0]).toHaveStyle({ opacity: "0.35" });
    expect(screen.getByText("Écoutes par heure")).toBeInTheDocument();
  });
  it("heures : vide si données absentes ou incomplètes", () => {
    render(<HoursChartWidget w={2} h={1} data={[1, 2]} />);
    expect(screen.queryByTestId("bar")).toBeNull();
  });
  it("jours : 7 barres et titre personnalisé", () => {
    render(<WeekdaysChartWidget w={2} h={1} data={[1, 2, 3, 4, 5, 6, 7]} settings={{ label: "Ma semaine" }} />);
    expect(screen.getAllByTestId("bar")).toHaveLength(7);
    expect(screen.getByText("Ma semaine")).toBeInTheDocument();
  });
  it("courbe : dessinée à partir de 2 jours", () => {
    const { container, rerender } = render(<ActivityCurveWidget w={3} h={1} data={[{ date: "2026-01-01", streams: 2, minutes: 1 }, { date: "2026-01-03", streams: 5, minutes: 1 }]} />);
    expect(container.querySelectorAll("path")).toHaveLength(2);
    rerender(<ActivityCurveWidget w={3} h={1} data={[{ date: "2026-01-01", streams: 2, minutes: 1 }]} />);
    expect(container.querySelector("path")).toBeNull();
  });
  it("calendrier : 7 cases par semaine selon la largeur", () => {
    expect(calendarWeeks(1)).toBe(9);
    expect(calendarWeeks(10)).toBe(53);
    render(<ActivityCalendarWidget w={2} h={1} data={[{ date: "2026-03-04", streams: 2, minutes: 1 }]} />);
    expect(screen.getAllByTestId("calendar-day")).toHaveLength(18 * 7);
    expect(screen.getByTitle("2026-03-04 : 2")).toBeInTheDocument();
  });
  it("répartition : une part par artiste plus « Autres », légende en grand format", () => {
    render(<ArtistShareWidget w={2} h={2} data={{ artists: [artist("A", 50), artist("B", 25)], streams: 100 }} />);
    expect(screen.getAllByTestId("share-slice")).toHaveLength(3);
    expect(screen.getByText("Autres")).toBeInTheDocument();
    expect(screen.getAllByText("25%")).toHaveLength(2);
  });
  it("répartition : vide sans streams", () => {
    render(<ArtistShareWidget w={1} h={1} data={{ artists: [artist("A", 5)], streams: 0 }} />);
    expect(screen.queryByTestId("share-slice")).toBeNull();
  });
});
