import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DividerWidget, EmojiWidget, GradientWidget, QrCodeWidget, QuoteWidget, ShapeWidget, QUOTE_MAX_LENGTH } from "./LayoutWidgets";

vi.mock("../../../context/languageContext", async () => {
  const { languages } = await import("../../../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
const auth = vi.hoisted(() => ({ user: null as null | { id: number; slug?: string } }));
vi.mock("../../../context/authContext", () => ({ useAuth: () => ({ user: auth.user }) }));

describe("mise en page", () => {
  it("séparateur horizontal ou vertical selon le format, épaisseur bornée", () => {
    const { rerender } = render(<DividerWidget w={3} h={1} settings={{ thickness: 50, lineStyle: "dashed" }} />);
    expect(screen.getByTestId("divider-line").style.borderTop).toContain("8px dashed");
    rerender(<DividerWidget w={1} h={3} />);
    expect(screen.getByTestId("divider-line").style.borderLeft).toContain("2px solid");
  });
  it("forme : opacité et coins", () => {
    render(<ShapeWidget w={1} h={1} settings={{ opacity: 0.5, round: false }} />);
    expect(screen.getByTestId("shape")).toHaveStyle({ opacity: "0.5" });
    expect(screen.getByTestId("shape")).not.toHaveClass("rounded-2xl");
  });
  it("dégradé : direction choisie", () => {
    render(<GradientWidget w={1} h={1} settings={{ direction: "to-r", from: "#ff0000", to: "#0000ff" }} />);
    expect(screen.getByTestId("gradient").style.background).toContain("to right");
  });
  it("emoji par défaut", () => {
    render(<EmojiWidget w={1} h={1} />);
    expect(screen.getByRole("img", { name: "🎧" })).toBeInTheDocument();
  });
  it("citation tronquée, placeholder ignoré à l'export si vide", () => {
    const { rerender } = render(<QuoteWidget w={2} h={1} settings={{ text: "x".repeat(200) }} />);
    expect(screen.getByText("x".repeat(QUOTE_MAX_LENGTH))).toBeInTheDocument();
    rerender(<QuoteWidget w={2} h={1} />);
    expect(screen.getByText("Votre citation…")).toHaveAttribute("data-export-ignore", "true");
  });
  it("QR code : rien sans utilisateur, modules vers le profil sinon", () => {
    auth.user = null;
    const { rerender } = render(<QrCodeWidget w={1} h={1} />);
    expect(screen.queryByTestId("qr-modules")).toBeNull();
    auth.user = { id: 7, slug: "yvan" };
    rerender(<QrCodeWidget w={2} h={2} />);
    expect(screen.getByTestId("qr-modules").getAttribute("d")).not.toBe("");
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("/profile/yvan");
  });
});
