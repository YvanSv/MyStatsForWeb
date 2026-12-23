import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_ENDPOINTS } from "../constants/routes";
import { flushAnalytics, setAnalyticsEnabled, track } from "./analytics";

const fetchMock = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 204 })));
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  localStorage.clear();
  setAnalyticsEnabled(true);
});

afterEach(() => {
  setAnalyticsEnabled(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("analytics", () => {
  it("regroupe les événements et les envoie après un court délai, avec un visiteur stable", () => {
    track("page_view", undefined, "/my");
    track("search", { found: true });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(API_ENDPOINTS.EVENTS);
    expect(init).toMatchObject({ method: "POST", credentials: "include", keepalive: true });
    const [body] = sent();
    expect(body.events).toEqual([{ name: "page_view", path: "/my" }, { name: "search", path: "/", props: { found: true } }]);
    expect(body.visitor_id).toMatch(/^[0-9a-f-]{36}$/);
    track("page_view");
    flushAnalytics();
    expect(sent()[1].visitor_id).toBe(body.visitor_id);
  });

  it("envoie tout de suite quand le lot est plein, et quand l'onglet passe en arrière-plan", () => {
    for (let i = 0; i < 30; i++) track("page_view");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    track("profile_share");
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  it("n'envoie rien quand la mesure est coupée et ignore les erreurs réseau", () => {
    setAnalyticsEnabled(false);
    track("page_view");
    vi.advanceTimersByTime(10000);
    expect(fetchMock).not.toHaveBeenCalled();
    setAnalyticsEnabled(true);
    fetchMock.mockImplementationOnce(() => Promise.reject(new Error("offline")));
    track("page_view");
    expect(() => flushAnalytics()).not.toThrow();
  });
});
