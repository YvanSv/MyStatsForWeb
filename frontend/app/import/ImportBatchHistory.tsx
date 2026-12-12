import { useState } from "react";
import { useLanguage } from "../context/languageContext";
import { useAsyncData } from "../hooks/useAsyncData";
import { SOURCE_NAMES, type ImportBatches } from "../services/explore";

const BUTTON = "rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-vert disabled:opacity-50";

export default function ImportBatchHistory({ load, undo, onUndo }: {
  load: (before?: number) => Promise<ImportBatches>;
  undo: (id: number) => Promise<{ removed: number }>;
  onUndo: () => void;
}) {
  const { t } = useLanguage();
  const dict = t.explore;
  const imported = t.importData;
  const [pages, setPages] = useState<number[]>([]);
  const [confirmed, setConfirmed] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [undoError, setUndoError] = useState(false);
  const before = pages.at(-1);
  const { data, loading, error, retry } = useAsyncData(() => load(before), [load, before]);
  const date = new Intl.DateTimeFormat(t.common.locale, { dateStyle: "medium", timeStyle: "short" });
  const number = new Intl.NumberFormat(t.common.locale);

  async function undoConfirmed(id: number) {
    setPending(true);
    setUndoError(false);
    try {
      await undo(id);
      setConfirmed(null);
      retry();
      onUndo();
    } catch {
      setUndoError(true);
    } finally {
      setPending(false);
    }
  }

  return <section aria-labelledby="import-batches-title" aria-busy={loading} className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
    <h2 id="import-batches-title" className="text-base font-semibold">{dict.batches}</h2>
    {loading && <p role="status" className="text-sm text-gray-400">{dict.loading}</p>}
    {!loading && error != null && <p role="status" className="text-sm text-amber-300">{dict.failed} <button type="button" className="underline" onClick={retry}>{dict.retry}</button></p>}
    {data?.batches.length === 0 && <p className="text-sm text-gray-400">{dict.batchEmpty}</p>}
    {data && data.batches.length > 0 && <ul className="divide-y divide-white/10">
      {data.batches.map((batch) => <li key={batch.id} className="space-y-2 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-1 text-sm">
          <strong>{SOURCE_NAMES[batch.provider] ?? batch.provider}</strong>
          <time dateTime={batch.created_at} className="text-gray-400">{date.format(new Date(batch.created_at))}</time>
        </div>
        <dl className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-300">
          <div className="flex gap-1"><dt>{imported.saved}</dt><dd>{number.format(batch.added)}</dd></div>
          <div className="flex gap-1"><dt>{imported.duplicates}</dt><dd>{number.format(batch.duplicates)}</dd></div>
          <div className="flex gap-1"><dt>{imported.skipped}</dt><dd>{number.format(batch.skipped)}</dd></div>
        </dl>
        {batch.undone_at ? <p className="text-xs text-gray-400">{dict.undone}</p> : batch.added > 0 && (
          confirmed === batch.id ? <div className="space-y-2 rounded-xl border border-rouge/30 p-3 text-xs">
            <p className="font-semibold">{dict.undoTitle}</p>
            <p className="text-gray-300">{dict.undoText}</p>
            {undoError && <p role="alert" className="text-amber-300">{dict.undoFailed}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} className={`${BUTTON} border-rouge/40 text-rouge`} onClick={() => void undoConfirmed(batch.id)}>{dict.confirm}</button>
              <button type="button" disabled={pending} className={BUTTON} onClick={() => setConfirmed(null)}>{dict.cancel}</button>
            </div>
          </div> : <button type="button" disabled={pending} className={BUTTON} onClick={() => { setUndoError(false); setConfirmed(batch.id); }}>{dict.undo}</button>
        )}
      </li>)}
    </ul>}
    <div className="flex flex-wrap gap-2">
      {pages.length > 0 && <button type="button" disabled={loading || pending} className={BUTTON} onClick={() => { setConfirmed(null); setPages(pages.slice(0, -1)); }}>{dict.previous}</button>}
      {data?.next_cursor && <button type="button" disabled={loading || pending} className={BUTTON} onClick={() => { setConfirmed(null); setPages([...pages, data.next_cursor!]); }}>{dict.batchOlder}</button>}
    </div>
  </section>;
}
