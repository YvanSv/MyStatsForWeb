"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Timer, Music2, Mic2, Disc, Play, Clock, Zap, CalendarIcon, Percent, CalendarDays } from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { usePeriodInUrl } from "@/app/hooks/usePeriodInUrl";
import { FRONT_ROUTES } from "@/app/constants/routes";
import { journalPath } from "@/app/services/explore";
import {WeeklyChart, MonthlyChart, ClockChart, CumulativeChart, EvolutionChart, AnnualChart, EvolutionStreamsChart} from "@/app/components/dashboard/Charts";
import { MetricSwitch } from "./MetricSwitch";
import CompactStatCard from "./CompactStatCard";
import AccordionItem from "./AccordionItem";
import PeriodNav from "./PeriodNav";
import TopMediaCard from "./TopMediaCard";
import { smoothHourlyData } from "./utils";
import { useDashboardData } from "./useDashboardData";
import AvatarContainer from "./AvatarContainer";
import { SecondaryButton } from "@/app/components/Atomic/Buttons";
import { ErrorState } from "@/app/components/Atomic/Error/Error";
import { useLanguage } from "@/app/context/languageContext";
import { eachDayOfInterval, format, isAfter, min, parseISO } from 'date-fns';

// Périodes assez longues pour afficher le mois musical et le graphique mensuel
const WIDE_RANGES = ["6m", "year", "lifetime"];

const STYLES = {
  main: "min-h-screen text-white",
  container: "mx-auto p-2 py-6 sm:p-5 lg:p-8",
  
  nav: {
    bar: "flex flex-row gap-12 mb-6 justify-between",
    back: "flex gap-2 text-gray-400 hover:text-white transition-colors group",
    title: "text-xl lg:text-4xl font-bold",
    sub: "text-xs lg:text-md text-gray-400",
  },
  
  grid: {
    container: "flex flex-col lg:flex-row w-full items-stretch rounded-[32px] overflow-hidden border border-white/5 h-[800px]",
    stats: "grid grid-cols-3 gap-1 lg:gap-4",
    top_items: "flex flex-col md:grid md:grid-cols-3 gap-2 lg:gap-4",
    habits_stats: (range: string) => {
      const isWide = WIDE_RANGES.includes(range);
      return `gap-3 lg:gap-4 grid ${isWide ? "grid-cols-3" : range === "today" ? "grid-cols-1" : "grid-cols-2"}`;
    },
    habits: (range: string) => {
      const isWide = WIDE_RANGES.includes(range);
      return `gap-3 lg:gap-4 grid ${isWide ? "grid-cols-2 lg:grid-cols-3" : range === "today" ? "grid-cols-1" : "grid-cols-2"}`;
    },
  }
};

export default function DashboardPage() {
  return <Suspense><DashboardContent /></Suspense>;
}

function DashboardContent() {
  const { id } = useParams();
  const router = useRouter();
  const { t } = useLanguage();
  const dict = t.dashboard;
  const { period, periodQuery, selectPeriod, movePeriod, changeDate } = usePeriodInUrl();
  const { range, offset, anchor } = period;
  const { profile, profileError, statsError, extendedStats, startDate, endDate, loading, retry } = useDashboardData({
    id: id ? `${id}` : undefined, ...period,
  });
  const detailQuery = extendedStats.isOwner ? periodQuery : undefined;
  const compareParams = startDate && endDate ? `?${new URLSearchParams({ start_b: startDate, end_b: endDate })}` : "";
  const [activeTab, setActiveTab] = useState<'activite' | 'diversite' | 'habitudes'>("activite");
  const [metric, setMetric] = useState<'streams' | 'minutes'>('minutes');

  const formatter = new Intl.NumberFormat(t.common.locale, { maximumFractionDigits: 0 });

  const filledEvolutionData = useMemo(() => {
    const rawData = extendedStats.streamsEvolution;
    if (!rawData || rawData.length === 0) return [];

    try {
      const start = startDate 
          ? parseISO(startDate) 
          : parseISO(rawData[0].date);
      const endRequested = endDate ? parseISO(endDate) : new Date();
      const actualEnd = min([endRequested, new Date()]);

      if (isNaN(start.getTime()) || isNaN(actualEnd.getTime())) return [];
      if (isAfter(start, actualEnd)) return [];

      const allDays = eachDayOfInterval({ start, end: actualEnd });
      const dataMap = new Map(rawData.map(item => [item.date, item]));

      return allDays.map((day: Date) => {
        const dateStr = format(day, 'yyyy-MM-dd');
        const existing = dataMap.get(dateStr);

        return {
          date: dateStr,
          streams: existing ? Number(existing.streams) : 0,
          minutes: existing ? Number(existing.minutes) : 0,
        };
      });
    } catch (e) {
      console.error("Erreur Evolution Chart:", e);
      return [];
    }
  }, [extendedStats.streamsEvolution, startDate, endDate]);

  const filledCumlativeData = useMemo(() => {
    const rawData = extendedStats.cumulativeData;
    if (!rawData || rawData.length === 0) return [];

    try {
        const start = startDate 
            ? parseISO(startDate) 
            : parseISO(rawData[0].date);
        const endRequested = endDate ? parseISO(endDate) : new Date();
        const actualEnd = min([endRequested, new Date()]);

        if (isNaN(start.getTime()) || isNaN(actualEnd.getTime())) return [];
        if (isAfter(start, actualEnd)) return [];

        const allDays = eachDayOfInterval({ start, end: actualEnd });
        const dataMap = new Map(rawData.map(item => [item.date, item]));
        
        let lastValidStreams = 0;
        let lastValidMinutes = 0;

        const result = allDays.map((day: Date) => {
            const dateStr = format(day, 'yyyy-MM-dd');
            const existing = dataMap.get(dateStr);

            if (existing) {
                lastValidStreams = Number(existing.streams);
                lastValidMinutes = Number(existing.minutes);
            }

            return {
                date: dateStr,
                streams: lastValidStreams,
                minutes: lastValidMinutes,
            };
        });
        return result;
    } catch (e) {
        console.error("Erreur format dates Cumulative:", e);
        return [];
    }
  }, [extendedStats.cumulativeData, startDate, endDate]);

  const processedData = useMemo(() => {
    if (range === "today") return smoothHourlyData(extendedStats.clockData);
    return extendedStats.clockData;
  }, [extendedStats.clockData, range]);

  // Après tous les hooks (règle des hooks) : une page introuvable n'affiche que l'erreur
  if (profileError && profileError.status === 404 && !profile) return <ErrorState title={dict.notFound} status={profileError.status}/>;
  const loadError = profileError || statsError;

  return (
    <main className={STYLES.main}>
      <div className={STYLES.container}>
        {loadError && (
          <div role="alert" className="flex items-center justify-between gap-4 mb-4 px-4 py-3 rounded-2xl border border-rouge/30 bg-rouge/10 text-sm">
            <span>{dict.loadError}</span>
            <SecondaryButton onClick={retry} additional="px-3 py-1">{dict.retry}</SecondaryButton>
          </div>
        )}
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <AvatarContainer additional="flex-1" url={profile?.avatar} username={profile?.display_name} special={!!profile?.is_special} title={
            <header>
              <h1 className={STYLES.nav.title}>{dict.title}</h1>
              <p className={STYLES.nav.sub}>{dict.subtitle}</p>
            </header>
          }/>
          {/* À droite de la photo et du titre sur grand écran, en dessous sur mobile */}
          {extendedStats.isOwner && <div className="flex flex-wrap gap-2 lg:mb-5 lg:justify-end">
            <Link className="rounded-xl border border-white/15 px-3 py-2 text-sm hover:border-vert/50" href={journalPath(startDate, endDate)}>{t.explore.journal}</Link>
            <Link className="rounded-xl border border-white/15 px-3 py-2 text-sm hover:border-vert/50" href={`${FRONT_ROUTES.MY_COMPARE}${compareParams}`}>{t.explore.comparison}</Link>
          </div>}
        </div>

        <PeriodNav range={range} offset={offset} anchor={anchor} startDate={startDate} endDate={endDate}
          onIntervalChange={(interval) => selectPeriod(interval, startDate, endDate)} onOffsetChange={movePeriod}
          onCustomDateChange={changeDate} />

        {/* --- CONTENU --- */}
        <div className={STYLES.grid.container}>
          {/* SECTION 1 : ACTIVITÉ */}
          <AccordionItem id="activite" title={dict.tabActivity}
            isOpen={activeTab === "activite"} onClick={() => setActiveTab("activite")}
            icon={<Timer className="text-vert" />}
          >
            <div className={STYLES.grid.stats}>
              <CompactStatCard label={dict.statTime} icon={<Timer className="text2 w-4 h-4 lg:w-6 lg:h-6"/>}
                value={loading ? "..." : `${formatter.format(extendedStats.totalTime)} ${dict.unitMin}`} />
              <CompactStatCard label={dict.statStreams} icon={<Play className="text2 w-4 h-4 lg:w-6 lg:h-6"/>}
                value={loading ? "..." : formatter.format(extendedStats.totalStreams)} />
              <CompactStatCard label={dict.statEngagement} icon={<Percent className="text2 w-4 h-4 lg:w-6 lg:h-6"/>}
                value={loading ? "..." : extendedStats.ratio} />
            </div>
            {range !== "today" && (
              <>
                <CumulativeChart data={filledCumlativeData} onDateSelect={extendedStats.isOwner ? (date) => router.push(journalPath(date)) : undefined} />
                <EvolutionStreamsChart data={filledEvolutionData}/>
              </>
            )}
          </AccordionItem>

          {/* SECTION 2 : BIBLIOTHÈQUE */}
          <AccordionItem id="diversite" title={dict.tabLibrary}
            isOpen={activeTab === "diversite"} onClick={() => setActiveTab("diversite")}
            icon={<Disc className="text-blue-400" />} switchOption={
              <div className="flex w-full justify-end mb-1">
                <MetricSwitch value={metric} onChange={setMetric}/>
              </div>
            }
          >
            <div className={STYLES.grid.stats}>
              <CompactStatCard label={dict.statTracks} icon={<Music2 className="text-blue-400 w-6 h-6"/>}
                value={loading ? "..." : formatter.format(extendedStats.uniqueTracks)} />
              <CompactStatCard label={dict.statAlbums} icon={<Disc className="text-blue-400 w-6 h-6"/>}
                value={loading ? "..." : formatter.format(extendedStats.uniqueAlbums)} />
              <CompactStatCard label={dict.statArtists} icon={<Mic2 className="text-blue-400 w-6 h-6"/>}
                value={loading ? "..." : formatter.format(extendedStats.uniqueArtists)} />
            </div>

            <div className={STYLES.grid.top_items}>
              <TopMediaCard type="track" label={dict.topTrack} item={extendedStats.topTrack} loading={loading} metric={metric} detailQuery={detailQuery}/>
              <TopMediaCard type="album" label={dict.topAlbum} item={extendedStats.topAlbum} loading={loading} metric={metric} detailQuery={detailQuery}/>
              <TopMediaCard type="artist" label={dict.topArtist} item={extendedStats.topArtist} loading={loading} metric={metric} detailQuery={detailQuery}/>
            </div>

            {range !== "today" && <EvolutionChart data={extendedStats.entityEvolution}/>}
          </AccordionItem>

          {/* SECTION 3 : HABITUDES */}
          <AccordionItem id="habitudes" title={dict.tabHabits}
            isOpen={activeTab === "habitudes"} onClick={() => setActiveTab("habitudes")}
            icon={<Zap className="text-purple-400" />} switchOption={
              <div className="flex w-full justify-end mb-1">
                <MetricSwitch value={metric} onChange={setMetric}/>
              </div>
            }
          >
            <div className={STYLES.grid.habits_stats(range)}>
              <CompactStatCard label={dict.statPeakHour} icon={<Clock className="text-purple-400 w-4 h-4"/>}
                value={loading ? "..." : metric === "minutes" ? extendedStats.peakHour[0] : extendedStats.peakHour[1]} />
              {range !== "today" && <CompactStatCard label={dict.statPeakDay} icon={<CalendarIcon className="text-purple-400 w-4 h-4"/>}
                value={loading ? "..." : metric === "minutes" ? extendedStats.peakDay[0] : extendedStats.peakDay[1]} />}
              {WIDE_RANGES.includes(range) && 
                <CompactStatCard label={dict.statPeakMonth} icon={<CalendarDays className="text-purple-400 w-4 h-4"/>}
                  value={loading ? "..." : metric === "minutes" ? extendedStats.peakMonth[0] : extendedStats.peakMonth[1]} />
              }
            </div>

            <div className={STYLES.grid.habits(range)}>
              <ClockChart data={processedData} metric={metric} daysCount={range==="today" ? 1 : 0}/>
              {range !== "today" && <WeeklyChart data={extendedStats.weeklyData} metric={metric}/>}
              {WIDE_RANGES.includes(range) && 
                <div className={`${range === "lifetime" ? "col-span-1" : "col-span-2 lg:col-span-1"}`}><MonthlyChart data={extendedStats.monthlyData} metric={metric}/></div>
              }
              {range === "lifetime" &&
                <div className="col-span-1 lg:col-span-3"><AnnualChart data={extendedStats.annualData} metric={metric}/></div>
              }
            </div>
          </AccordionItem>
        </div>
      </div>
    </main>
  );
}
