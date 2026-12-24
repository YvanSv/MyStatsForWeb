import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import SkeletonRanking from "./SkeletonRanking";

const h = vi.hoisted(() => ({ viewMode: "grid" as string }));
vi.mock("@/app/context/viewModeContext", () => ({
  useViewMode: () => ({ viewMode: h.viewMode, toggleViewMode: vi.fn() }),
}));

beforeEach(() => {
  h.viewMode = "grid";
});

/** Conteneur des 20 éléments factices (celui qui a 20 enfants). */
const itemsContainer = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>("div")).find((d) => d.children.length === 20)!;

describe("SkeletonRanking", () => {
  it("affiche 20 éléments factices quel que soit le mode", () => {
    for (const mode of [undefined, "grid", "grid_sm", "list"] as const) {
      const { container, unmount } = render(<SkeletonRanking viewMode={mode} />);
      expect(itemsContainer(container).children).toHaveLength(20);
      unmount();
    }
  });

  it("utilise la grille standard par défaut", () => {
    const { container } = render(<SkeletonRanking />);
    expect(itemsContainer(container)).toHaveClass("grid", "grid-cols-3", "xl:grid-cols-6", "2xl:grid-cols-7");
  });

  it("utilise la grille standard en mode grid", () => {
    const { container } = render(<SkeletonRanking viewMode="grid" />);
    expect(itemsContainer(container)).toHaveClass("grid-cols-3", "md:gap-6");
  });

  it("utilise la petite grille en mode grid_sm", () => {
    const { container } = render(<SkeletonRanking viewMode="grid_sm" />);
    expect(itemsContainer(container)).toHaveClass("grid", "grid-cols-5", "xl:grid-cols-8", "2xl:grid-cols-10");
  });

  it("utilise une pile verticale en mode list, avec des badges à droite", () => {
    const { container } = render(<SkeletonRanking viewMode="list" />);
    const items = itemsContainer(container);
    expect(items).toHaveClass("space-y-3");
    expect(items).not.toHaveClass("grid");
    expect(items.children[0]).toHaveClass("h-20");
    // image + textes + badges de droite
    expect(items.children[0].children).toHaveLength(3);
  });

  it("n'affiche pas les badges de droite en mode grille", () => {
    const { container } = render(<SkeletonRanking viewMode="grid" />);
    expect(itemsContainer(container).children[0].children).toHaveLength(2);
  });

  it("contient la barre de filtres, les contrôles et le bouton « charger plus » factices, sans texte", () => {
    const { container } = render(<SkeletonRanking />);
    expect(container.querySelector("section")).toBeInTheDocument();
    expect(container.querySelector('[data-testid="filter-bar-skeleton"]')).toBeInTheDocument();
    expect(container.querySelector(".lg\\:block.w-72")).toBeNull();
    expect(container.querySelector(".h-14.w-40")).toBeInTheDocument();
    expect(container).toHaveTextContent("");
  });

  it("anime tous les blocs factices", () => {
    const { container } = render(<SkeletonRanking />);
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(20);
  });

  it.each([
    ["grid_sm", ["grid", "grid-cols-5", "xl:grid-cols-8"]],
    ["grid", ["grid", "grid-cols-3", "xl:grid-cols-6"]],
    ["list", ["space-y-3"]],
  ])("sans prop, reprend le mode de vue courant du contexte (%s)", (mode, classes) => {
    h.viewMode = mode;
    const { container } = render(<SkeletonRanking />);
    expect(itemsContainer(container)).toHaveClass(...classes);
  });

  it("la prop viewMode est prioritaire sur le contexte", () => {
    h.viewMode = "list";
    const { container } = render(<SkeletonRanking viewMode="grid_sm" />);
    expect(itemsContainer(container)).toHaveClass("xl:grid-cols-8");
    expect(itemsContainer(container)).not.toHaveClass("space-y-3");
  });

  it("suit le changement de mode du contexte au rendu suivant", () => {
    const { container, rerender } = render(<SkeletonRanking />);
    expect(itemsContainer(container)).toHaveClass("xl:grid-cols-6");
    h.viewMode = "list";
    rerender(<SkeletonRanking />);
    expect(itemsContainer(container)).toHaveClass("space-y-3");
  });
});
