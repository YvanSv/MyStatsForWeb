import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { languages } from "../constants/locales/lang";
import LibrarySearch, { openLibrarySearch } from "./LibrarySearch";

vi.mock("../context/languageContext", async () => {
  const { languages } = await import("../constants/locales/lang");
  return { useLanguage: () => ({ t: languages.fr, language: "fr", changeLanguage: vi.fn() }) };
});
vi.mock("../services/api", () => ({ apiRequest: vi.fn().mockResolvedValue([]) }));

const dict = languages.fr.explore;

beforeAll(() => {
  // jsdom n'implémente pas l'ouverture modale des <dialog>
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", "") };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")) };
});

const open = () => {
  render(<LibrarySearch/>);
  fireEvent.click(screen.getByRole("button", { name: dict.search }));
  const dialog = document.querySelector("dialog")!;
  // Fenêtre de 100 x 100 px en (100, 100)
  dialog.getBoundingClientRect = () => ({ left: 100, right: 200, top: 100, bottom: 200, width: 100, height: 100, x: 100, y: 100, toJSON: () => ({}) });
  expect(dialog).toHaveAttribute("open");
  return dialog;
};

describe("LibrarySearch", () => {
  it("se ferme au clic sur le fond, hors de la fenêtre", () => {
    const dialog = open();
    fireEvent.click(dialog, { clientX: 20, clientY: 20 });
    expect(dialog).not.toHaveAttribute("open");
  });

  it("reste ouverte au clic dans la fenêtre, y compris dans sa marge", () => {
    const dialog = open();
    fireEvent.click(dialog, { clientX: 150, clientY: 105 });
    fireEvent.click(screen.getByRole("searchbox"), { clientX: 150, clientY: 150 });
    expect(dialog).toHaveAttribute("open");
  });

  it("se ferme toujours avec la croix", () => {
    const dialog = open();
    fireEvent.click(screen.getByRole("button", { name: dict.close }));
    expect(dialog).not.toHaveAttribute("open");
  });

  it("s'ouvre depuis un autre endroit de la page via openLibrarySearch", () => {
    render(<LibrarySearch/>);
    const dialog = document.querySelector("dialog")!;
    expect(dialog).not.toHaveAttribute("open");
    act(() => { openLibrarySearch(); });
    expect(dialog).toHaveAttribute("open");
  });
});
