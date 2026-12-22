"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import RankingView from "@/app/components/rankings/RankingView";
import SkeletonRanking from "@/app/components/rankings/SkeletonRanking";
import { useRankingLogic } from "@/app/hooks/useRankingLogic";
import { getProfileRanking, getProfileRankingMetadata, getSimpleProfile } from "@/app/hooks/useProfile";
import type { ItemType, QueryFilters } from "@/app/hooks/apiTypes";
import { useLanguage } from "@/app/context/languageContext";
import { useAuth } from "@/app/context/authContext";

/** Classement complet des titres, albums ou artistes d'un profil (lien « Voir plus » du profil). */
function ProfileRankingContent({ id, type }: { id: string; type: ItemType }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [owner, setOwner] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    getSimpleProfile(id).then((profile) => { if (!cancelled) setOwner(profile?.display_name) }).catch(() => {});
    return () => { cancelled = true };
  }, [id]);

  // Les pages de détail (/my/...) montrent les statistiques de la personne connectée : liens réservés au propriétaire
  const isOwner = useMemo(() => {
    const key = id.toLowerCase();
    return !!user && (String(user.id) === key || user.slug?.toLowerCase() === key);
  }, [user, id]);

  const fetchItems = useCallback((filters: QueryFilters) => getProfileRanking(id, type, filters), [id, type]);
  const fetchMetadata = useCallback(() => getProfileRankingMetadata(id, type), [id, type]);
  const { items, status, currentSort, filterConfig, handleSort, fetchData } = useRankingLogic(fetchItems, fetchMetadata, type);

  return (
    <RankingView
      title={t.ranking.allthe} type={type} items={items} owner={owner}
      sortConfig={currentSort} onSort={handleSort} loading={status.loading}
      hasMore={status.hasMore} loadMore={() => fetchData(status.offset + 50, false)}
      filterConfig={filterConfig} linkTo={isOwner}
    />
  );
}

export default function ProfileRanking(props: { id: string; type: ItemType }) {
  return (
    <Suspense fallback={<SkeletonRanking/>}>
      <ProfileRankingContent {...props}/>
    </Suspense>
  );
}
