import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import PageViewTracker from "./PageViewTracker";

const h = vi.hoisted(() => ({ track: vi.fn(), pathname: "/my" }));
vi.mock("../../services/analytics", () => ({ track: h.track }));
vi.mock("next/navigation", () => ({ usePathname: () => h.pathname }));

beforeEach(() => h.track.mockReset());

describe("PageViewTracker", () => {
  it("compte une page vue à chaque changement de page", () => {
    const { rerender } = render(<PageViewTracker />);
    expect(h.track).toHaveBeenCalledWith("page_view", undefined, "/my");
    rerender(<PageViewTracker />);
    expect(h.track).toHaveBeenCalledTimes(1);
    h.pathname = "/my/journal";
    rerender(<PageViewTracker />);
    expect(h.track).toHaveBeenLastCalledWith("page_view", undefined, "/my/journal");
  });
});
