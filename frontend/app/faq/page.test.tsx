import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { languages } from "../constants/locales/lang";
import FAQPage from "./page";

const h = vi.hoisted(() => ({ lang: "fr" as "fr" | "en" }));
vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages[h.lang], language: h.lang, changeLanguage: vi.fn() }) };
});

const getItems = () => screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-expanded"));
const faq = languages.fr.faq;
const ITEM_COUNT = Object.keys(faq.items).length;

describe("FAQPage", () => {
  beforeEach(() => {
    h.lang = "fr";
  });

  it("affiche le titre et la phrase d'introduction", () => {
    render(<FAQPage />);
    expect(screen.getByRole("heading", { level: 1, name: "FAQ" })).toBeInTheDocument();
    expect(screen.getByText(/Tout ce que vous devez savoir/)).toBeInTheDocument();
  });

  it("affiche toutes les questions sous forme de boutons, rangées par catégorie", () => {
    render(<FAQPage />);
    expect(getItems()).toHaveLength(ITEM_COUNT);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(Object.values(faq.categories));
    expect(screen.getByRole("button", { name: faq.items.rating.q })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: faq.items.deleteAccount.q })).toBeInTheDocument();
  });

  it("filtre les questions par recherche, sans tenir compte des accents ni de la casse", async () => {
    const user = userEvent.setup();
    render(<FAQPage />);
    await user.type(screen.getByRole("searchbox", { name: faq.searchLabel }), "ENGAGEMENT");
    const names = getItems().map((b) => b.textContent);
    expect(names).toContain(faq.items.engagement.q);
    expect(names).not.toContain(faq.items.language.q);
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "securisees");
    expect(getItems().map((b) => b.textContent)).toEqual([faq.items.security.q]);
  });

  it("annonce l'absence de résultat", async () => {
    const user = userEvent.setup();
    render(<FAQPage />);
    await user.type(screen.getByRole("searchbox"), "xyzzy introuvable");
    expect(getItems()).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent(faq.noResults);
  });

  it("filtre par catégorie, et « Tout » ou un second clic les réaffiche toutes", async () => {
    const user = userEvent.setup();
    render(<FAQPage />);
    const chip = screen.getByRole("button", { name: faq.categories.spotify });
    await user.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(getItems().map((b) => b.textContent)).toEqual([faq.items.linkSpotify.q, faq.items.playlists.q, faq.items.reconnect.q]);
    await user.click(chip);
    expect(getItems()).toHaveLength(ITEM_COUNT);
    await user.click(screen.getByRole("button", { name: faq.categories.account }));
    await user.click(screen.getByRole("button", { name: faq.all }));
    expect(getItems()).toHaveLength(ITEM_COUNT);
  });

  it("transforme les [texte](lien) des réponses en liens, externes dans un nouvel onglet", () => {
    render(<FAQPage />);
    const panel = document.getElementById("faq-spotifyData-answer")!;
    const privacy = within(panel).getByRole("link", { name: "page Confidentialité de votre compte" });
    expect(privacy).toHaveAttribute("href", "https://www.spotify.com/account/privacy/");
    expect(privacy).toHaveAttribute("target", "_blank");
    expect(privacy).toHaveAttribute("rel", "noopener noreferrer");
    const importLink = within(panel).getByRole("link", { name: "Import de données" });
    expect(importLink).toHaveAttribute("href", "/import");
    expect(importLink).not.toHaveAttribute("target");
    expect(panel.textContent).not.toMatch(/\]\(|\[/);
  });

  it("cherche dans le texte des liens, pas dans leur adresse", async () => {
    const user = userEvent.setup();
    render(<FAQPage />);
    await user.type(screen.getByRole("searchbox"), "spotify.com");
    expect(getItems()).toHaveLength(0);
  });

  it("ouvre la question visée par l'ancre de l'URL", () => {
    window.location.hash = "#faq-engagement";
    Element.prototype.scrollIntoView = vi.fn();
    render(<FAQPage />);
    expect(screen.getByRole("button", { name: faq.items.engagement.q })).toHaveAttribute("aria-expanded", "true");
    expect(getItems()[0]).toHaveAttribute("aria-expanded", "false");
    window.location.hash = "";
  });

  it("ouvre la première question par défaut et ferme les autres", () => {
    render(<FAQPage />);
    const items = getItems();
    expect(items[0]).toHaveAttribute("aria-expanded", "true");
    items.slice(1).forEach((b) => expect(b).toHaveAttribute("aria-expanded", "false"));
  });

  it("ouvre une question au clic et referme la précédente (un seul panneau ouvert)", async () => {
    const user = userEvent.setup();
    render(<FAQPage />);
    const items = getItems();
    await user.click(items[2]);
    expect(items[2]).toHaveAttribute("aria-expanded", "true");
    expect(items[0]).toHaveAttribute("aria-expanded", "false");
    expect(items.filter((b) => b.getAttribute("aria-expanded") === "true")).toHaveLength(1);
  });

  it("referme la question ouverte quand on clique de nouveau dessus", async () => {
    const user = userEvent.setup();
    render(<FAQPage />);
    const items = getItems();
    await user.click(items[0]);
    expect(items[0]).toHaveAttribute("aria-expanded", "false");
    expect(items.every((b) => b.getAttribute("aria-expanded") === "false")).toBe(true);
  });

  it("est utilisable au clavier (Entrée et Espace)", async () => {
    const user = userEvent.setup();
    render(<FAQPage />);
    const items = getItems();
    items[3].focus();
    await user.keyboard("{Enter}");
    expect(items[3]).toHaveAttribute("aria-expanded", "true");
    await user.keyboard(" ");
    expect(items[3]).toHaveAttribute("aria-expanded", "false");
  });

  it("relie chaque bouton à son panneau de réponse (aria-controls)", () => {
    render(<FAQPage />);
    for (const b of getItems()) {
      const id = b.getAttribute("aria-controls");
      expect(id).toBeTruthy();
      expect(document.getElementById(id!)).not.toBeNull();
    }
  });

  it("n'expose aux lecteurs d'écran que la réponse ouverte", async () => {
    const user = userEvent.setup();
    render(<FAQPage />);
    const items = getItems();
    const panel = (i: number) => document.getElementById(items[i].getAttribute("aria-controls")!)!;
    expect(panel(0)).toHaveAttribute("aria-hidden", "false");
    expect(panel(1)).toHaveAttribute("aria-hidden", "true");
    await user.click(items[1]);
    expect(panel(1)).toHaveAttribute("aria-hidden", "false");
    expect(panel(0)).toHaveAttribute("aria-hidden", "true");
    expect(within(panel(1)).getByRole("link", { name: "privacy.apple.com" })).toBeInTheDocument();
  });

  it("propose de découvrir MyStats si la réponse manque", () => {
    render(<FAQPage />);
    expect(screen.getByText(faq.notFound)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: faq.aboutLink })).toHaveAttribute("href", "/about");
  });

  it("affiche les textes en anglais quand la langue est en", () => {
    h.lang = "en";
    render(<FAQPage />);
    expect(screen.getByText(languages.en.faq.subtitle)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: languages.en.faq.items.rating.q })).toBeInTheDocument();
    expect(screen.queryByText(faq.items.rating.q)).toBeNull();
  });

  it("a une question et une réponse non vides pour chaque entrée, avec les mêmes entrées dans les deux langues", () => {
    expect(Object.keys(languages.en.faq.items).sort()).toEqual(Object.keys(faq.items).sort());
    for (const lang of ["fr", "en"] as const) {
      for (const [id, { q, a }] of Object.entries(languages[lang].faq.items)) {
        expect(q.trim(), `${lang}.${id}.q`).toBeTruthy();
        expect(a.trim(), `${lang}.${id}.a`).toBeTruthy();
      }
    }
  });

  describe("hauteur du panneau de réponse", () => {
    const panel = (i: number) => document.getElementById(getItems()[i].getAttribute("aria-controls")!)!;

    it("n'impose aucune hauteur maximale fixe (une réponse longue ne peut pas être coupée)", () => {
      render(<FAQPage />);
      for (let i = 0; i < getItems().length; i++) expect(panel(i).className).not.toMatch(/max-h-/);
    });

    it("le panneau ouvert s'étend à la hauteur de son contenu, les autres sont repliés", () => {
      render(<FAQPage />);
      expect(panel(0).className).toContain("grid-rows-[1fr]");
      expect(panel(1).className).toContain("grid-rows-[0fr]");
    });

    it("ouvrir une question déplie son panneau et replie le précédent", async () => {
      const user = userEvent.setup();
      render(<FAQPage />);
      await user.click(getItems()[3]);
      expect(panel(3).className).toContain("grid-rows-[1fr]");
      expect(panel(0).className).toContain("grid-rows-[0fr]");
    });

    it("le contenu est dans un conteneur qui masque le débordement pendant l'animation", () => {
      render(<FAQPage />);
      expect(panel(0).firstElementChild!.className).toContain("overflow-hidden");
    });

    it("la réponse complète reste dans le DOM, sans troncature du texte", () => {
      render(<FAQPage />);
      expect(panel(4).textContent).toBe(faq.items.skipped.a); // réponse sans lien : texte identique
    });
  });
});
