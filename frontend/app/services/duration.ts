/** Durée lisible à partir de minutes : « 57 min », « 2 h 05 », « 3 h ». */
export const formatDuration = (minutes: number, locale: string): string => {
  const total = Math.round(Math.abs(minutes));
  if (total < 60) return `${total} min`;
  const hours = new Intl.NumberFormat(locale).format(Math.floor(total / 60));
  const rest = total % 60;
  return rest ? `${hours} h ${String(rest).padStart(2, "0")}` : `${hours} h`;
};

/** Écart signé : « +30 min », « −1 h 10 », « 0 min ». */
export const formatDurationDelta = (minutes: number, locale: string): string => {
  const rounded = Math.round(minutes);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${formatDuration(rounded, locale)}`;
};
