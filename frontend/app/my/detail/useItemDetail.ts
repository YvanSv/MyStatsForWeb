import { useMemo } from "react";
import { useApiMyDatas } from "@/app/hooks/useApiMyDatas";
import { useAsyncData } from "@/app/hooks/useAsyncData";
import type { ItemDetail, ItemType } from "@/app/hooks/apiTypes";
import { formatToInputDate } from "@/app/profile/dashboard/[id]/utils";
import { resolveRange, type PeriodSelection } from "@/app/services/period";

export { resolveRange } from "@/app/services/period";

interface ItemDetailQuery extends PeriodSelection {
  type: ItemType;
  id: string | undefined;
}

/**
 * Charge les statistiques détaillées d'un élément sur la période choisie (réponses périmées ignorées, relance possible).
 * Expose aussi les bornes de la période au format des inputs date.
 */
export function useItemDetail({ type, id, range, offset, customStart, customEnd, anchor, exactStart, exactEnd }: ItemDetailQuery) {
  const { getItemDetail } = useApiMyDatas();
  const { start, end } = useMemo(() => resolveRange(range, offset, customStart, customEnd, anchor), [range, offset, customStart, customEnd, anchor]);

  const state = useAsyncData<ItemDetail | null>(
    () => (id ? getItemDetail(type, id, exactStart ?? start, exactEnd ?? end) : Promise.resolve(null)),
    [getItemDetail, type, id, start, end, exactStart, exactEnd],
  );

  return { ...state, startDate: formatToInputDate(start), endDate: formatToInputDate(end) };
}
