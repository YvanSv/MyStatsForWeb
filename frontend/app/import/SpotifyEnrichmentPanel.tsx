import { useEffect, useState } from "react";
import Link from "next/link";
import { FRONT_ROUTES } from "../constants/routes";
import { useLanguage } from "../context/languageContext";
import type { MetadataCounts, SpotifyEnrichment } from "../hooks/apiTypes";

const POLL_DELAY_MS = 4000;
const totalCount = (counts: MetadataCounts) => counts.available + counts.pending + counts.unavailable;

function MetadataProgress({ label, counts }: { label: string; counts: MetadataCounts }) {
  const { t } = useLanguage();
  const dict = t.importData.enrichment;
  const total = totalCount(counts);
  if (!total) return null;

  const percent = Math.floor((total - counts.pending) * 100 / total);
  const number = new Intl.NumberFormat(t.common.locale);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <p className="font-medium text-gray-200">{label}</p>
        <span className="shrink-0 tabular-nums text-gray-300">{percent}%</span>
      </div>
      <progress aria-label={label} value={total - counts.pending} max={total}
        className="block h-1.5 w-full overflow-hidden rounded-full bg-white/10 [&::-moz-progress-bar]:bg-vert [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-vert" />
      <dl className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-gray-400">
        <div className="flex items-baseline gap-1"><dt>{dict.available}</dt><dd className="text-gray-200">{number.format(counts.available)}</dd></div>
        <div className="flex items-baseline gap-1"><dt>{dict.remaining}</dt><dd className="text-gray-200">{number.format(counts.pending)}</dd></div>
        <div className="flex items-baseline gap-1"><dt>{dict.unavailable}</dt><dd className="text-gray-200">{number.format(counts.unavailable)}</dd></div>
      </dl>
    </div>
  );
}

export default function SpotifyEnrichmentPanel({ fetchStatus, revision, showWhenEmpty }: {
  fetchStatus: (signal: AbortSignal) => Promise<SpotifyEnrichment>;
  revision: number;
  showWhenEmpty: boolean;
}) {
  const { t } = useLanguage();
  const dict = t.importData.enrichment;
  const [status, setStatus] = useState<SpotifyEnrichment | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      try {
        const next = await fetchStatus(controller.signal);
        if (controller.signal.aborted) return;
        setStatus(next);
        setFailed(false);
        if (next.state === "running" || next.state === "rate_limited") {
          timer = setTimeout(check, POLL_DELAY_MS);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [fetchStatus, revision, retry]);

  const hasTracks = !!status && totalCount(status.tracks) > 0;
  if (!showWhenEmpty && !hasTracks) return null;
  const blocked = { configuration: dict.configuration, spotify: dict.spotifyBlocked, worker: dict.blocked };
  const labels = {
    complete: hasTracks ? dict.ready : dict.empty,
    running: dict.running,
    pending: dict.pending,
    rate_limited: dict.rateLimited(status?.retry_after_seconds ?? 0),
    blocked: status?.error ? blocked[status.error] : dict.blocked,
  };

  return (
    <section aria-labelledby="spotify-enrichment-title" className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
      <div className="space-y-1">
        <h2 id="spotify-enrichment-title" className="text-base font-semibold text-white">{dict.title}</h2>
        <p role="status" className={`text-sm ${failed || status?.state === "blocked" ? "text-amber-300" : "text-gray-300"}`}>
          {failed ? dict.statusError : status ? labels[status.state] : dict.loading}
        </p>
        {status?.state === "blocked" && <p className="text-sm text-gray-300">{dict.savedHint}</p>}
      </div>
      {status && hasTracks && (
        <>
          <MetadataProgress label={dict.tracks} counts={status.tracks} />
          <MetadataProgress label={dict.artistImages} counts={status.artist_images} />
          {(status.tracks.unavailable > 0 || status.artist_images.unavailable > 0) && (
            <p className="text-xs text-gray-400">{dict.missingHint}</p>
          )}
          <Link href={FRONT_ROUTES.MY_TRACKS} className="inline-block text-sm font-medium text-vert hover:underline">{dict.viewHistory}</Link>
        </>
      )}
      {failed && (
        <button type="button" className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-gray-200 hover:bg-white/10" onClick={() => setRetry((value) => value + 1)}>
          {dict.refresh}
        </button>
      )}
    </section>
  );
}
