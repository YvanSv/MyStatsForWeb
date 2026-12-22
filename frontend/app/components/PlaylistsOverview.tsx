"use client";
import { useState } from "react";
import { Gem, Infinity as InfinityIcon, ListMusic, Sparkles } from "lucide-react";
import { useLanguage } from "../context/languageContext";
import type { PlaylistKind } from "../services/explore";
import SmartPlaylistDialog from "./SmartPlaylistDialog";

// « À redécouvrir » et « Il y a un an ce mois-ci » ont leur bouton dans les cartes de MemoriesOverview
const KINDS = [
  { kind: "discoveries", Icon: Sparkles },
  { kind: "timeless", Icon: InfinityIcon },
  { kind: "gems", Icon: Gem },
] as const satisfies readonly { kind: PlaylistKind; Icon: unknown }[];

export default function PlaylistsOverview() {
  const { t } = useLanguage();
  const dict = t.explore;
  const [open, setOpen] = useState<PlaylistKind | null>(null);

  return <section aria-labelledby="playlists-title" className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6">
    <h2 id="playlists-title" className="mb-4 text-2xl font-bold tracking-tight sm:text-3xl">{dict.playlistsTitle}</h2>
    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
      {KINDS.map(({ kind, Icon }) => <div key={kind} className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <Icon size={17} className="text-vert" aria-hidden="true" /> {dict.playlists[kind].title}
          </h3>
          <p className="mt-1 text-sm text-gray-400">{dict.playlists[kind].summary}</p>
        </div>
        <button type="button" onClick={() => setOpen(kind)}
          className="flex w-fit items-center gap-1.5 rounded-full border border-vert/40 px-3 py-1 text-xs font-semibold text-vert hover:bg-vert/10 focus-visible:outline-2 focus-visible:outline-vert">
          <ListMusic size={14} aria-hidden="true" /> {dict.playlistButton}
        </button>
      </div>)}
    </div>
    {open && <SmartPlaylistDialog kind={open} onClose={() => setOpen(null)} />}
  </section>;
}
