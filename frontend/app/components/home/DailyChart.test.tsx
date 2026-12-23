import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import DailyChart from "./DailyChart";

vi.mock("../../context/languageContext", async () => {
  const { languages } = await import("../../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});

const DAYS = [{ date: "2026-12-11", minutes: 0 }, { date: "2026-12-12", minutes: 130 }];

describe("DailyChart", () => {
  it("affiche au survol une infobulle avec le jour et la durée de chaque barre", () => {
    render(<DailyChart days={DAYS} />);
    const [, last] = screen.getAllByRole("listitem");
    const tooltip = within(last).getByTestId("chart-tooltip");
    expect(tooltip).toHaveTextContent("sam. 12 déc.2 h 10");
    // Masquée par défaut, révélée au survol et au focus clavier
    expect(tooltip).toHaveClass("opacity-0", "group-hover:opacity-100", "group-focus-visible:opacity-100");
    expect(last).toHaveAttribute("tabindex", "0");
    expect(last).toHaveClass("group");
  });

  it("écrit le jour en toutes lettres sous chaque barre", () => {
    render(<DailyChart days={DAYS} />);
    const [first, last] = screen.getAllByRole("listitem");
    expect(within(first).getByText("vendredi")).toBeInTheDocument();
    expect(within(last).getByText("samedi")).toBeInTheDocument();
  });

  it("garde un texte complet pour les lecteurs d'écran, sans infobulle native", () => {
    render(<DailyChart days={DAYS} />);
    const [first] = screen.getAllByRole("listitem");
    expect(within(first).getByText("vendredi 11 décembre : 0 min")).toHaveClass("sr-only");
    expect(first).not.toHaveAttribute("title");
  });
});
