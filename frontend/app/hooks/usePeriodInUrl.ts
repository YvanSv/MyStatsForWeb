import { useSearchParams } from "next/navigation";
import { formatToInputDate } from "../profile/dashboard/[id]/utils";
import { periodParams, readPeriod, type PeriodSelection } from "../services/period";

export function usePeriodInUrl() {
  const period = readPeriod(useSearchParams());

  const update = (next: PeriodSelection) => {
    const url = new URL(window.location.href);
    url.search = periodParams(next, url.searchParams).toString();
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  };

  const selectPeriod = (range: string, startDate: string, endDate: string) => {
    if (range === "custom" && period.range === "custom") return;
    const today = formatToInputDate(new Date().toISOString());
    update({ range, offset: 0, customStart: range === "custom" ? startDate || today : "",
      customEnd: range === "custom" ? endDate || today : "" });
  };

  const movePeriod = (delta: number) => {
    update({ ...period, offset: period.offset + delta, exactStart: undefined, exactEnd: undefined });
  };

  const changeDate = (which: "start" | "end", value: string) => {
    if (!value) return;
    const from = which === "start" ? value : period.customStart;
    const to = which === "end" ? value : period.customEnd;
    update({ range: "custom", offset: 0, customStart: which === "end" && from > value ? value : from,
      customEnd: which === "start" && to < value ? value : to });
  };

  return { period, periodQuery: periodParams(period).toString(), selectPeriod, movePeriod, changeDate };
}
