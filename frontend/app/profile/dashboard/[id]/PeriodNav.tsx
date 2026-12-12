import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "@/app/context/languageContext";
import { referenceDate } from "@/app/services/period";
import IntervalsSelector from "./IntervalSelector";
import { getRangeLabel } from "./utils";

const NAV_BUTTON = "grid size-10 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5 text-gray-200 transition-colors enabled:cursor-pointer enabled:hover:border-vert/30 enabled:hover:text-vert disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-vert";
const DATE_INPUT = "min-h-10 w-full min-w-0 rounded-lg border border-white/10 bg-bg1/50 px-2 text-sm text-white [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-vert sm:px-3";

interface PeriodNavProps {
  range: string;
  offset: number;
  anchor?: string;
  startDate: string;
  endDate: string;
  onIntervalChange: (interval: string) => void;
  onOffsetChange: (delta: number) => void;
  onCustomDateChange: (which: "start" | "end", value: string) => void;
}

export default function PeriodNav({ range, offset, anchor, startDate, endDate, onIntervalChange, onOffsetChange, onCustomDateChange }: PeriodNavProps) {
  const { t } = useLanguage();
  const dict = t.itemDetail;
  const label = getRangeLabel(range, offset, t, referenceDate(anchor));
  const isCustom = range === "custom";
  const isLifetime = range === "lifetime";
  const customDates = isCustom ? (
    <div className="col-span-full grid grid-cols-2 gap-2 border-t border-white/10 pt-3 sm:w-fit sm:gap-3">
      <label className="grid min-w-0 gap-1 text-xs font-medium text-gray-300">
        {dict.dateStart}
        <input type="date" className={DATE_INPUT} value={startDate} max={endDate || undefined}
          onChange={(event) => onCustomDateChange("start", event.target.value)} />
      </label>
      <label className="grid min-w-0 gap-1 text-xs font-medium text-gray-300">
        {dict.dateEnd}
        <input type="date" className={DATE_INPUT} value={endDate} min={startDate || undefined}
          onChange={(event) => onCustomDateChange("end", event.target.value)} />
      </label>
    </div>
  ) : null;

  return (
    <IntervalsSelector range={range} onIntervalChange={onIntervalChange} customDates={customDates}>
      {!isLifetime && (
        <div className="col-start-1 row-start-1 grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5 sm:w-fit sm:min-w-56">
          <button type="button" className={NAV_BUTTON} aria-label={dict.prevPeriod}
            disabled={isCustom} onClick={() => onOffsetChange(-1)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <div className="flex min-h-10 min-w-0 items-center justify-center gap-2 rounded-lg bg-bg1/50 px-2 py-1 text-center text-sm font-semibold text-gray-100 sm:px-3">
            <CalendarDays size={16} className="shrink-0 text-vert" aria-hidden="true" />
            <span>{label ?? dict.periodTitle}</span>
          </div>
          <button type="button" className={NAV_BUTTON} aria-label={dict.nextPeriod}
            disabled={offset === 0 || isCustom} onClick={() => onOffsetChange(1)}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      )}
    </IntervalsSelector>
  );
}
