import { formatToInputDate, getDateRange } from "../profile/dashboard/[id]/utils";

const RANGES = new Set(["today", "week", "month", "1m", "season", "6m", "year", "custom"]);
const PERIOD_KEYS = ["range", "offset", "at", "from", "to", "start_date", "end_date"];

export interface PeriodSelection {
  range: string;
  offset: number;
  customStart: string;
  customEnd: string;
  anchor?: string;
  exactStart?: string;
  exactEnd?: string;
}

const defaultSelection: PeriodSelection = { range: "lifetime", offset: 0, customStart: "", customEnd: "" };

export const referenceDate = (anchor?: string) => anchor ? new Date(`${anchor}T12:00:00`) : undefined;

function validDay(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

function validInstant(value: string | null) {
  if (!value || !/^\d{4}-/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value ? value : null;
}

export function readPeriod(params: Pick<URLSearchParams, "get"> | null): PeriodSelection {
  const range = params?.get("range") ?? "lifetime";
  if (!params || !RANGES.has(range)) return defaultSelection;

  const anchor = validDay(params.get("at"));
  const requestedOffset = Number(params.get("offset"));
  const offset = Number.isInteger(requestedOffset) && requestedOffset >= -10000 && requestedOffset <= 0 ? requestedOffset : 0;
  const customStart = validDay(params.get("from"));
  const customEnd = validDay(params.get("to"));
  if (range === "custom" && (!customStart || !customEnd || customStart > customEnd)) return defaultSelection;

  const exactStart = validInstant(params.get("start_date"));
  const exactEnd = validInstant(params.get("end_date"));
  return {
    range, offset: range === "custom" ? 0 : offset,
    customStart: range === "custom" ? customStart : "", customEnd: range === "custom" ? customEnd : "",
    ...(anchor && { anchor }),
    ...(exactStart && exactEnd && exactStart <= exactEnd && { exactStart, exactEnd }),
  };
}

export const resolveRange = (range: string, offset: number, customStart: string, customEnd: string, anchor?: string) => {
  if (range === "custom" && customStart && customEnd) {
    const from = new Date(`${customStart}T00:00:00`);
    const to = new Date(`${customEnd}T23:59:59.999`);
    return {
      start: Number.isNaN(from.getTime()) ? null : from.toISOString(),
      end: Number.isNaN(to.getTime()) ? null : to.toISOString(),
    };
  }
  return getDateRange(range, offset, referenceDate(anchor));
};

export function periodParams(period: PeriodSelection, params = new URLSearchParams()) {
  for (const key of PERIOD_KEYS) params.delete(key);
  if (period.range === "lifetime") return params;
  const anchor = period.anchor ?? formatToInputDate(new Date().toISOString());
  const bounds = resolveRange(period.range, period.offset, period.customStart, period.customEnd, anchor);
  params.set("range", period.range);
  if (period.offset) params.set("offset", String(period.offset));
  params.set("at", anchor);
  if (period.customStart) params.set("from", period.customStart);
  if (period.customEnd) params.set("to", period.customEnd);
  const start = period.exactStart ?? bounds.start;
  const end = period.exactEnd ?? bounds.end;
  if (start && end) {
    params.set("start_date", start);
    params.set("end_date", end);
  }
  return params;
}
