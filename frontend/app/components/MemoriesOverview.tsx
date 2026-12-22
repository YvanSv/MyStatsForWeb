import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, History, ListMusic, Music2 } from "lucide-react";
import { useLanguage } from "../context/languageContext";
import { useAsyncData } from "../hooks/useAsyncData";
import { dateAtUtc, journalPath, utcPeriodQuery, type Memories, type PlaylistKind } from "../services/explore";
import { itemDetailPath } from "../services/url";
import SmartPlaylistDialog from "./SmartPlaylistDialog";

export default function MemoriesOverview({ load }: { load: () => Promise<Memories> }) {
  const { t } = useLanguage();
  const dict = t.explore;
  const { data, loading } = useAsyncData(load, [load]);
  const [playlistOpen, setPlaylistOpen] = useState<PlaylistKind | null>(null);
  const date = new Intl.DateTimeFormat(t.common.locale, { dateStyle: "medium", timeZone: "UTC" });
  const number = new Intl.NumberFormat(t.common.locale);
  if (!data) return null;

  return <section aria-labelledby="memories-title" aria-busy={loading} className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6">
    <h2 id="memories-title" className="mb-4 text-2xl font-bold tracking-tight sm:text-3xl">{dict.memories}</h2>
    <div className="grid gap-3 md:grid-cols-2">
      {(["anniversary", "forgotten"] as const).map((kind) => {
        const anniversary = kind === "anniversary";
        return <div key={kind} className="rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-semibold">
              {anniversary ? <History size={17} className="text-vert" aria-hidden="true" /> : <Music2 size={17} className="text-vert" aria-hidden="true" />}
              {anniversary ? dict.yearAgo : dict.forgotten}
            </h3>
            <button type="button" onClick={() => setPlaylistOpen(anniversary ? "year_ago" : "rediscover")}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-vert/40 px-3 py-1 text-xs font-semibold text-vert hover:bg-vert/10 focus-visible:outline-2 focus-visible:outline-vert">
              <ListMusic size={14} aria-hidden="true" /> {dict.playlistButton}
            </button>
          </div>
          {anniversary && <Link href={journalPath(data.start, data.end)} className="mt-1 inline-block text-xs text-gray-400 hover:text-vert">
            {date.format(dateAtUtc(data.start))} – {date.format(dateAtUtc(data.end))}
          </Link>}
          {data[kind].length === 0 ? <p className="mt-3 text-sm text-gray-400">{anniversary ? dict.noAnniversary : dict.noForgotten}</p> : (
            <ul className="mt-2 divide-y divide-white/10">
              {data[kind].map((track) => <li key={track.id}>
                <Link href={itemDetailPath("track", track.id, anniversary ? utcPeriodQuery(data.start, data.end) : "")}
                  className="flex items-center justify-between gap-2 rounded-md py-2 text-sm hover:text-vert focus-visible:outline-2 focus-visible:outline-vert">
                  <span className="min-w-0 wrap-anywhere font-medium">{track.name || t.rankingcell.unknown}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-gray-400">
                    {anniversary ? `${number.format(track.plays)} ${dict.plays.toLowerCase()}` : date.format(dateAtUtc(track.last_date))}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </span>
                </Link>
              </li>)}
            </ul>
          )}
        </div>;
      })}
    </div>
    {playlistOpen && <SmartPlaylistDialog kind={playlistOpen} onClose={() => setPlaylistOpen(null)} />}
  </section>;
}
