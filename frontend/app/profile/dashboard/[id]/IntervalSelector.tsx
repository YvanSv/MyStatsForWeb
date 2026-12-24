import { useId, useState, type ReactNode } from "react";
import { ChevronRight, Infinity, SlidersHorizontal } from "lucide-react";
import { useLanguage } from "@/app/context/languageContext";
import styles from "@/app/components/StickyFilterBar.module.css";

const CONTROL = "inline-flex min-h-10 cursor-pointer items-center justify-center rounded-lg text-sm font-medium motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-vert";

export default function IntervalsSelector({ range, onIntervalChange, children, customDates }: {
  range: string;
  onIntervalChange: (interval: string) => void;
  children?: ReactNode;
  customDates?: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const panelId = useId();
  const { t } = useLanguage();
  const dict = t.dashboard;
  const optionsPlacement = children
    ? "col-span-2 row-start-2 lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:justify-end"
    : "col-start-1 row-start-1 justify-end lg:col-span-2";

  const intervals = [
    { id: "today", label: dict.today },
    { id: "week", label: dict.week },
    { id: "month", label: dict.month },
    { id: "1m", label: dict.lastMonth },
    { id: "season", label: dict.season },
    { id: "6m", label: dict.sixMonths },
    { id: "year", label: dict.year },
    { id: "lifetime", label: dict.lifetime },
    { id: "custom", label: dict.custom },
  ];

  return (
    <div role="group" aria-label={t.itemDetail.periodTitle}
      className={`sticky top-0 z-30 mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-2xl border border-transparent p-2.5 sm:p-3 lg:grid-cols-[minmax(0,1fr)_auto_auto] ${isOpen ? "" : "pointer-events-none"}`}>
      <div aria-hidden="true" data-open={isOpen}
        className={`${styles.backdrop} pointer-events-none absolute inset-0 -z-10 rounded-[inherit] border border-white/10 bg-bg1/95 backdrop-blur-md`} />
      <button type="button" onClick={() => setIsOpen((open) => !open)} aria-expanded={isOpen} aria-controls={panelId}
        className={`${CONTROL} pointer-events-auto relative z-10 col-start-2 row-start-1 gap-1 border border-white/10 px-2.5 text-gray-200 hover:border-white/25 focus-visible:outline-offset-2 sm:gap-2 sm:px-3 lg:col-start-3 ${isOpen ? "bg-white/5 hover:bg-white/10" : "bg-bg2"}`}>
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">{dict.filtersBtn}</span>
        <ChevronRight size={14} className={`text-gray-400 motion-safe:transition-transform ${isOpen ? "" : "rotate-180"}`} aria-hidden="true" />
      </button>

      <div id={panelId} inert={!isOpen} aria-hidden={!isOpen} className={`${styles.panel} contents`}>
        {children}
        <div className={`flex min-w-0 flex-wrap gap-1.5 ${optionsPlacement}`}>
          {intervals.map(({ id, label }) => (
            <button type="button" key={id} onClick={() => onIntervalChange(id)} aria-pressed={range === id}
              aria-label={id === "lifetime" ? label : undefined}
              className={`${CONTROL} min-w-10 whitespace-nowrap border px-2.5 ${range === id
                ? "border-vert/40 bg-vert/15 text-vert"
                : "border-white/10 bg-bg1/50 text-gray-300 hover:bg-white/10 hover:text-white"}`}>
              {id === "lifetime" ? <Infinity size={17} aria-hidden="true" /> : label}
            </button>
          ))}
        </div>
        {customDates}
      </div>
    </div>
  );
}
