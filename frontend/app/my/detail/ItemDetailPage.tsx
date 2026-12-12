"use client";

import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { usePeriodInUrl } from "@/app/hooks/usePeriodInUrl";
import { ErrorState } from "@/app/components/Atomic/Error/Error";
import { useLanguage } from "@/app/context/languageContext";
import type { ItemType } from "@/app/hooks/apiTypes";
import PeriodNav from "@/app/profile/dashboard/[id]/PeriodNav";
import { ApiError } from "@/app/services/api";
import { errorMessage } from "@/app/services/errors";
import ItemCharts from "./ItemCharts";
import ItemDetailHeader from "./ItemDetailHeader";
import ItemDetailSkeleton from "./ItemDetailSkeleton";
import ItemLists from "./ItemLists";
import ItemStats from "./ItemStats";
import { useItemDetail } from "./useItemDetail";

/** Page de détail statistique d'un élément (titre, album ou artiste) de l'utilisateur connecté, partagée par les trois routes. */
export default function ItemDetailPage({ type }: { type: ItemType }) {
  return <Suspense fallback={<ItemDetailSkeleton />}><ItemDetailContent type={type} /></Suspense>;
}

function ItemDetailContent({ type }: { type: ItemType }) {
  const { id } = useParams<{ id?: string }>();
  const { t } = useLanguage();
  const dict = t.itemDetail;
  const { period, periodQuery, selectPeriod, movePeriod, changeDate } = usePeriodInUrl();
  const { range, offset, anchor } = period;
  const [metric, setMetric] = useState<"streams" | "minutes">("minutes");
  const { data, loading, error, retry, startDate, endDate } = useItemDetail({
    type, id: id ? `${id}` : undefined, ...period,
  });

  if (!data && loading) return <ItemDetailSkeleton />;
  if (!data) {
    const status = error instanceof ApiError ? error.status : undefined;
    if (status === 404) return <ErrorState status={404} title={dict.notFound} message={dict.notFoundMessage} />;
    return <ErrorState status={status} title={dict.loadError} message={errorMessage(error, t)} onRetry={retry} />;
  }

  return (
    <main className="min-h-screen text-white">
      <div className="mx-auto p-3 py-6 sm:p-5 lg:p-8 max-w-[1440px]" aria-busy={loading}>
        <ItemDetailHeader entity={data.entity} periodQuery={periodQuery} />
        <PeriodNav range={range} offset={offset} anchor={anchor} startDate={startDate} endDate={endDate}
          onIntervalChange={(interval) => selectPeriod(interval, startDate, endDate)} onOffsetChange={movePeriod} onCustomDateChange={changeDate} />
        <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
          {loading && <p role="status" className="sr-only">{dict.loading}</p>}
          <ItemStats stats={data.stats} />
          <ItemCharts charts={data.charts} range={range} metric={metric} onMetricChange={setMetric} />
          <ItemLists detail={data} periodQuery={periodQuery} />
        </div>
      </div>
    </main>
  );
}
