import { useSyncExternalStore } from "react";
import { vi } from "vitest";

const subscribe = (notify: () => void) => {
  window.addEventListener("popstate", notify);
  return () => window.removeEventListener("popstate", notify);
};

export const useTestSearchParams = () => new URLSearchParams(useSyncExternalStore(
  subscribe, () => window.location.search, () => window.location.search,
));

export function mockPeriodNavigation() {
  window.history.replaceState(null, "", "/");
  const replace = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replace(...args);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}
