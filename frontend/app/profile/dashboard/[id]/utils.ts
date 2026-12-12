import type { fr } from "@/app/constants/locales/fr";
import { seasonEnd, seasonOfMonth, seasonStart } from "@/app/services/seasons";

export interface HourlyData {
  hour: string;
  value: number;
  streams: number;
}

/** Activité (minutes en `value`, streams) regroupée par jour de la semaine, mois ou année : la clé de regroupement varie. */
export interface WeekdayPoint { day: string; value: number; streams: number }
export interface MonthPoint { month: string; value: number; streams: number }
export interface YearPoint { year: string; value: number; streams: number }

/** Point de la courbe cumulée d'écoute (date AAAA-MM-JJ). */
export interface CumulativePoint {
  date: string;
  minutes: number;
  streams: number;
}

/** Point de la courbe de découvertes (cumul de titres, albums et artistes distincts). */
export interface DiscoveryPoint {
  date: string;
  tracks: number;
  albums: number;
  artists: number;
}

/** Libellés du pic en minutes puis du pic en streams (« N/A » sans donnée) ; vide avant le premier chargement. */
export type PeakLabels = string[];

export interface DashboardStats {
  isOwner?: boolean;
  totalTime: number;
  avgTimePerDay: number;
  totalStreams: number;
  avgStreamsPerDay: number;
  peakHour: PeakLabels;
  peakDay: PeakLabels;
  peakMonth: PeakLabels;
  ratio: string;
  clockData: HourlyData[];
  weeklyData: WeekdayPoint[];
  monthlyData: MonthPoint[];
  annualData: YearPoint[];
  cumulativeData: CumulativePoint[];
  uniqueTracks: number;
  uniqueAlbums: number;
  uniqueArtists: number;
  topTrack: TopItem[] | null;
  topAlbum: TopItem[] | null;
  topArtist: TopItem[] | null;
  entityEvolution: DiscoveryPoint[];
  streamsEvolution: CumulativePoint[];
}

export const INITIAL_STATS: DashboardStats = {
  totalTime: 0,
  avgTimePerDay: 0,
  totalStreams: 0,
  avgStreamsPerDay: 0,
  uniqueTracks: 0,
  uniqueAlbums: 0,
  uniqueArtists: 0,
  peakHour: [],
  peakDay: [],
  peakMonth: [],
  ratio: "0%",
  clockData: [],
  weeklyData: [],
  monthlyData: [],
  annualData: [],
  cumulativeData: [],
  topTrack: null,
  topAlbum: null,
  topArtist: null,
  entityEvolution: [],
  streamsEvolution: [],
};

/** Élément le plus écouté : le backend renvoie le couple [par minutes, par streams]. */
export interface TopItem {
  id?: number;
  name: string;
  artist?: string;
  album?: string;
  image: string | null;
}

export const formatToInputDate = (dateISO: string | null) => {
  if (!dateISO) return "";
  const d = new Date(dateISO);
  if (isNaN(d.getTime())) return "";
  
  // On récupère l'année, le mois et le jour localement
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  
  return `${year}-${month}-${day}`;
};

/**
 * Bornes de la période demandée, en ISO UTC.
 * Les journées sont calculées en heure locale de l'utilisateur (minuit local, 23:59:59.999 local)
 * puis converties en instants UTC : c'est voulu, l'API filtre ainsi sur les journées locales
 * de l'utilisateur et non sur les journées UTC. Les dates sont construites par composantes
 * (année, mois, jour) pour rester correctes lors des changements d'heure.
 */
export const getDateRange = (range: string, offset: number = 0, now = new Date()) => {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const endOfDay = (yy: number, mm: number, dd: number) => new Date(yy, mm, dd, 23, 59, 59, 999);
  let start: Date;
  let end: Date;

  switch (range) {
    case 'today':
      start = new Date(y, m, d + offset);
      end = endOfDay(y, m, d + offset);
      break;

    case 'week': {
      // La semaine commence le lundi
      const sinceMonday = (now.getDay() + 6) % 7;
      start = new Date(y, m, d - sinceMonday + offset * 7);
      end = endOfDay(start.getFullYear(), start.getMonth(), start.getDate() + 6);
      break;
    }

    case 'month':
      // Décale de X mois calendaires
      start = new Date(y, m + offset, 1);
      end = endOfDay(y, m + offset + 1, 0);
      break;

    case '1m':
      // 30 jours glissants alignés sur les jours, aujourd'hui compris
      start = new Date(y, m, d + offset * 30 - 29);
      end = endOfDay(y, m, d + offset * 30);
      break;

    case 'season':
      start = seasonStart(now, offset);
      end = seasonEnd(start);
      break;

    case '6m':
      // 6 mois calendaires, le mois courant compris
      start = new Date(y, m + offset * 6 - 5, 1);
      end = endOfDay(y, m + offset * 6 + 1, 0);
      break;

    case 'year':
      start = new Date(y + offset, 0, 1);
      end = endOfDay(y + offset, 11, 31);
      break;

    case 'lifetime':
      return { start: null, end: null };

    default:
      start = new Date(y, m, d);
      end = now;
  }

  return { start: start.toISOString(), end: end.toISOString() };
};

type Dictionary = typeof fr;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// « 5 oct. – 11 oct. 2026 » ; l'année du début n'apparaît que si elle diffère de celle de la fin
const formatDaySpan = (from: Date, to: Date, locale: string) => {
  const day = (x: Date, withYear: boolean) =>
    x.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
  return `${day(from, from.getFullYear() !== to.getFullYear())} – ${day(to, true)}`;
};

const formatMonthSpan = (from: Date, to: Date, locale: string) => {
  const month = (x: Date) => x.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
  return `${month(from)} – ${month(to)}`;
};

/** Libellé de la période affichée (dans la langue du dictionnaire), ou null pour une période personnalisée (dates éditables). */
export const getRangeLabel = (range: string, offset: number, t: Dictionary, referenceDate?: Date) => {
  const { start, end } = getDateRange(range, offset, referenceDate);
  if (!start || !end) return range === 'lifetime' ? t.dashboard.lifetime : null;

  const locale = t.common.locale;
  const from = new Date(start);
  const to = new Date(end);
  const year = from.getFullYear();
  const isCurrent = offset === 0 && (!referenceDate || referenceDate.toDateString() === new Date().toDateString());
  const seasons = [t.common.seasonWinter, t.common.seasonSpring, t.common.seasonSummer, t.common.seasonAutumn];

  switch (range) {
    case 'today': return from.toLocaleDateString(locale);

    case 'week': return formatDaySpan(from, to, locale);

    case 'month': return `${capitalize(from.toLocaleDateString(locale, { month: 'long' }))} ${year}`;

    case 'season': return `${seasons[seasonOfMonth(from.getMonth())]} ${year}`;

    case '1m': return isCurrent ? t.dashboard.last30Days : formatDaySpan(from, to, locale);

    case '6m': return isCurrent ? t.dashboard.last6Months : formatMonthSpan(from, to, locale);

    case 'year': return `${year}`;

    default: return null;
  }
};

/**
 * Lisse les minutes d'une journée (24 entrées horaires) : chaque heure est plafonnée à 60 minutes
 * et le surplus est reporté sur les heures suivantes, de façon cyclique (23h -> 0h), sur 24 heures
 * au plus. Le total est conservé, sauf s'il dépasse 24 * 60 minutes (le reste est alors perdu).
 * L'entrée n'est pas modifiée ; moins de 24 entrées : renvoyée telle quelle.
 */
export const smoothHourlyData = (rawData: HourlyData[]): HourlyData[] => {
  if (rawData.length < 24) return rawData;
  const data = rawData.map(h => ({ ...h }));
  let carry = 0;

  // Premier tour : chaque heure reçoit son propre volume plus le report des heures précédentes
  for (let i = 0; i < 24; i++) {
    const total = rawData[i].value + carry;
    data[i].value = Math.min(60, total);
    carry = total - data[i].value;
  }
  // Second tour (cycle 23h -> 0h) : le report comble la place restante, heure après heure
  for (let i = 0; i < 24 && carry > 0; i++) {
    const added = Math.min(60 - data[i].value, carry);
    data[i].value += added;
    carry -= added;
  }

  return data;
};
