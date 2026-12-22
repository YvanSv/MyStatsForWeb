import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProfileSkeleton } from "./Skeleton";

describe("ProfileSkeleton", () => {
  it("se rend sans contenu textuel", () => {
    const { container } = render(<ProfileSkeleton />);
    expect(container.textContent).toBe("");
  });

  it("n'expose aucun élément interactif", () => {
    const { container } = render(<ProfileSkeleton />);
    expect(container.querySelectorAll("button, a, input, img")).toHaveLength(0);
  });

  it("reprend le design : 3 stats en ligne, 2 bannières favoris, 3 sections de 8 éléments, 5 lignes d'écoutes", () => {
    render(<ProfileSkeleton />);
    expect(screen.getAllByTestId("skeleton-stat")).toHaveLength(3);
    expect(screen.getAllByTestId("skeleton-favorite")).toHaveLength(2);
    expect(screen.getAllByTestId("skeleton-top-section")).toHaveLength(3);
    expect(screen.getAllByTestId("skeleton-top-item")).toHaveLength(24);
    expect(screen.getAllByTestId("skeleton-recent")).toHaveLength(5);
  });

  it("n'a plus les anciennes cartes de stats grises", () => {
    const { container } = render(<ProfileSkeleton />);
    expect(container.querySelectorAll(".h-32.rounded-3xl")).toHaveLength(0);
  });

  it("utilise l'animation de pulsation pour indiquer le chargement", () => {
    const { container } = render(<ProfileSkeleton />);
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(10);
  });

  it("est stable entre deux rendus", () => {
    const a = render(<ProfileSkeleton />).container.innerHTML;
    const b = render(<ProfileSkeleton />).container.innerHTML;
    expect(a).toBe(b);
  });
});
