"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ExternalLink, Music2, X } from "lucide-react";
import toast from "react-hot-toast";
import { useLanguage } from "../context/languageContext";
import { useAuth } from "../context/authContext";
import { useApiMyDatas } from "../hooks/useApiMyDatas";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useCachedData } from "../hooks/useCachedData";
import { localDateKey } from "../services/cache";
import { track as trackEvent } from "../services/analytics";
import { ApiError } from "../services/api";
import { errorMessage } from "../services/errors";
import { dateAtUtc, playlistCacheKey, type CreatedPlaylist, type PlaylistKind, type SmartPlaylist } from "../services/explore";
import { TOAST_ERROR_OPTIONS } from "../constants/ui";
import { PrimaryButton, SecondaryButton } from "./Atomic/Buttons";
import { SpotifyIcon } from "./Atomic/Icons";

/**
 * Aperçu d'une playlist générée (voir backend smart_playlists) : les `size` premiers titres encore présents.
 * Retirer un titre fait monter le suivant de la réserve renvoyée par le backend.
 */
export default function SmartPlaylistDialog({ kind, onClose }: { kind: PlaylistKind; onClose: () => void }) {
  const { t } = useLanguage();
  const dict = t.explore;
  const texts = dict.playlists[kind];
  const { user, loginSpotify } = useAuth();
  const { getSmartPlaylist, createPlaylist } = useApiMyDatas();
  const hasSpotify = user?.providers?.SPOTIFY?.has === true;
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [removed, setRemoved] = useState<Set<number>>(() => new Set());
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedPlaylist | null>(null);
  const [reconnect, setReconnect] = useState<string | null>(null);
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t }, [t]);
  useFocusTrap(dialogRef, true, () => { if (!creating) onClose() });
  useEffect(() => { trackEvent("playlist_open", { kind }) }, [kind]);

  // Même cache que les pochettes de l'accueil : la liste déjà chargée s'affiche tout de suite, puis s'actualise
  const query = useCachedData<SmartPlaylist>(user?.id, playlistCacheKey(kind, localDateKey()), () => getSmartPlaylist(kind), [getSmartPlaylist, kind]);
  const data = query.data;
  const failed = query.error != null && !data;

  const visible = useMemo(
    () => (data ? data.tracks.filter((track) => !removed.has(track.id)).slice(0, data.size) : []),
    [data, removed],
  );
  // « Il y a un an ce mois-ci » porte sur un mois entier : on affiche « décembre 2025 » plutôt qu'une date
  const date = new Intl.DateTimeFormat(t.common.locale, kind === "year_ago"
    ? { month: "long", year: "numeric", timeZone: "UTC" } : { dateStyle: "long", timeZone: "UTC" });

  const create = async () => {
    setCreating(true);
    setReconnect(null);
    try {
      const current = tRef.current.explore.playlists[kind];
      const result = await createPlaylist(current.name, current.description, visible.map((item) => item.id), kind);
      setCreated(result);
      toast.success(tRef.current.explore.playlistCreated(result.added));
    } catch (e) {
      // 409 : jeton Spotify sans le droit de créer des playlists (compte lié avant cette fonction) ou expiré
      if (e instanceof ApiError && e.status === 409) setReconnect(errorMessage(e, tRef.current));
      else toast.error(errorMessage(e, tRef.current, tRef.current.explore.playlistFailed), TOAST_ERROR_OPTIONS);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => { if (!creating) onClose() }} aria-hidden="true" />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-busy={!data && !failed}
        className="relative flex max-h-[90vh] w-full max-w-lg flex-col rounded-[32px] border border-white/10 bg-bg1 p-6 shadow-2xl sm:p-8">
        <div className="mb-2 flex items-start justify-between gap-4">
          <h2 id={`${id}-title`} className="text-xl font-black text-white">{texts.dialogTitle}</h2>
          <button type="button" onClick={onClose} disabled={creating} aria-label={dict.close}
            className="rounded-full p-1 text-gray-400 hover:bg-white/10 hover:text-white disabled:opacity-40">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {data ? <p className="mb-4 text-sm text-gray-400">{typeof texts.intro === "string" ? texts.intro : texts.intro(data.cutoff ? date.format(dateAtUtc(data.cutoff)) : "")}</p>
          : !failed && <div aria-hidden="true" className="mb-4 flex flex-col gap-2"><span className="h-4 w-full animate-pulse rounded bg-white/10" /><span className="h-4 w-2/3 animate-pulse rounded bg-white/10" /></div>}

        <div className="-mx-2 min-h-24 flex-1 overflow-y-auto px-2">
          {failed ? <p className="py-6 text-sm text-gray-400">{dict.failed}</p>
            : !data ? <PlaylistSkeleton label={dict.loading} />
            : visible.length === 0 ? <p className="py-6 text-sm text-gray-400">{texts.empty}</p>
            : <ol className="divide-y divide-white/10">
              {visible.map((track, index) => <li key={track.id} className="group flex items-center gap-3 py-2">
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-gray-500">{index + 1}</span>
                {track.cover
                  ? <img src={track.cover} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />
                  : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-white/5 text-gray-500"><Music2 size={16} aria-hidden="true" /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-white">{track.name || t.rankingcell.unknown}</span>
                  <span className="block truncate text-xs text-gray-400">{track.artist || t.rankingcell.unknown}</span>
                </span>
                {!created && <button type="button" disabled={creating} aria-label={dict.removeTrack(track.name)}
                  onClick={() => setRemoved((prev) => new Set(prev).add(track.id))}
                  className="shrink-0 rounded-full p-1.5 text-gray-400 opacity-0 transition hover:text-rouge focus-visible:text-rouge focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-0 [@media(hover:none)]:opacity-100">
                  <X size={16} aria-hidden="true" />
                </button>}
              </li>)}
            </ol>}
        </div>

        <div className="mt-5 flex flex-col gap-3 border-t border-white/10 pt-5">
          {created ? (
            <a href={created.url} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-full bg-vert py-3 font-semibold text4 hover:bg-vert/90">
              {dict.openSpotify} <ExternalLink size={16} aria-hidden="true" />
            </a>
          ) : reconnect ? (
            <>
              <p className="text-sm text-gray-300" role="alert">{reconnect}</p>
              <PrimaryButton onClick={loginSpotify} additional="gap-2 py-3"><SpotifyIcon size={18} /> {dict.reconnectSpotify}</PrimaryButton>
            </>
          ) : (
            <>
              <p className="text-xs uppercase tracking-widest text-gray-500">{dict.createOn}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <PrimaryButton onClick={create} disabled={!hasSpotify || creating || visible.length === 0} additional="gap-2 py-3">
                  <SpotifyIcon size={18} /> {creating ? dict.loading : "Spotify"}
                </PrimaryButton>
                <SecondaryButton disabled additional="py-3">Apple Music ({dict.soon})</SecondaryButton>
              </div>
              {!hasSpotify && <p className="text-xs text-gray-400">{dict.noSpotify}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Lignes du squelette : assez pour remplir la fenêtre comme la vraie liste (30 titres), sans saut à l'arrivée des titres
const SKELETON_ROWS = 12;

/** Squelette de la liste : mêmes lignes que les titres (numéro, pochette, titre et artiste) */
function PlaylistSkeleton({ label }: { label: string }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <ol aria-hidden="true" className="divide-y divide-white/10">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <li key={index} data-testid="playlist-skeleton-row" className="flex items-center gap-3 py-2">
            <span className="w-5 shrink-0" />
            <span className="h-10 w-10 shrink-0 animate-pulse rounded-md bg-white/10" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="h-3.5 animate-pulse rounded bg-white/10" style={{ width: `${55 + ((index * 37) % 35)}%` }} />
              <span className="h-3 animate-pulse rounded bg-white/5" style={{ width: `${30 + ((index * 23) % 25)}%` }} />
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
