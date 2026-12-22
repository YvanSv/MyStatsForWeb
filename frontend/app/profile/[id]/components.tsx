import { formatRating } from "@/app/components/rankings/format";
import { RATING_GOOD, RATING_AVERAGE } from "@/app/constants/ui";
import { LoadingSpinner } from "@/app/components/small_elements/CustomSpinner";
import { useLanguage } from "@/app/context/languageContext";
import { ProfileItem, TopStatCardProps } from "@/app/data/DataInfos";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useFocusTrap } from "@/app/hooks/useFocusTrap";
import Link from "next/link";
import type { ItemType } from "@/app/hooks/apiTypes";
import { itemDetailPath } from "@/app/services/url";

/** Ids des pages de détail de l'élément, de son album et de son artiste (null si inconnus ou sans objet). */
function detailIds(type: ItemType, item: ProfileItem) {
  return {
    self: item.id ?? null,
    album: type === "track" ? item.album_id ?? null : null,
    artist: type !== "artist" ? item.artist_id ?? null : null,
  };
}

/** Texte cliquable vers une page de détail quand l'id est connu, texte simple sinon. */
function DetailText({ type, id, title, children }: { type: ItemType; id: number | null; title: string; children: ReactNode }) {
  if (id == null) return <>{children}</>;
  return (
    <Link href={itemDetailPath(type, id)} title={title}
      className="transition-colors underline-offset-2 decoration-1 hover:text-white hover:underline focus-visible:text-white focus-visible:underline focus-visible:outline-none">
      {children}
    </Link>
  );
}

/**
 * `showDetailLinks` : les pages de détail (/my/...) demandent une connexion et montrent les statistiques
 * de la personne connectée ; voir `canOpenDetails` dans client.tsx.
 */
export function HorizontalTopSection({ title, items, type = "track", showDetailLinks = false, moreHref }:
  { title: string, items: ProfileItem[], type?: ItemType, showDetailLinks?: boolean, moreHref?: string }) {
  const [selectedItem, setSelectedItem] = useState<ProfileItem | null>(null);
  const { t } = useLanguage();
  const dict = t.common;
  // Focus piégé dans la modale, Échap la ferme, le focus revient au déclencheur
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeModal = useCallback(() => setSelectedItem(null), []);
  useFocusTrap(dialogRef, !!selectedItem, closeModal);
  const RATING = (rating: number) => {
    const color = rating >= RATING_GOOD ? `text2` : rating >= RATING_AVERAGE ? 'text-jaune' : 'text-rouge';
    return `text-3xl font-mono font-bold text-center ${color}`;
  }
  return (
    <section className="flex flex-col gap-4 my-12">
      {/* Header de la section */}
      <div className="flex justify-between items-end px-2">
        <h2 className="text1 text-xl font-bold tracking-tight">{title}</h2>
        {moreHref && (
          <Link href={moreHref} aria-label={`${t.profilePage.seeMore} – ${title}`}
            className="text-vert text-sm font-semibold whitespace-nowrap underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">
            {t.profilePage.seeMore}
          </Link>
        )}
      </div>

      {/* Conteneur de scroll horizontal */}
      <>
        <div className="flex overflow-x-auto gap-4 pb-6 snap-x no-scrollbar">
          {items.map((item, index) => (
            <div key={index} role="button" tabIndex={0} className="flex-shrink-0 w-[100px] md:w-[120px] snap-start group cursor-pointer"
              onClick={() => setSelectedItem(item)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedItem(item) }
              }}
            >
              {/* Image avec Overlay de Rank */}
              <div className="relative aspect-square mb-3 overflow-hidden rounded-xl shadow-lg border border-white/5">
                {item.image_url
                  ? <img src={item.image_url} alt={item.name}
                      className={`w-full h-full object-cover transition-transform duration-500 group-hover:scale-110`}
                    />
                  : <div data-testid="top-image-fallback" className="w-full h-full bg-white/5"/>}
                {/* Badge de classement */}
                <div className="absolute top-2 left-2 bg-black/60 backdrop-blur-md px-2 py-1 rounded-md border border-white/10">
                  <span className="text-[10px] font-mono font-bold text-white">#{index + 1}</span>
                </div>
              </div>

              {/* Légendes */}
              <p className="text1 font-bold truncate group-hover:text-vert transition-colors text-sm">{item.name}</p>
              <p className="text3 text-xs truncate opacity-60 font-medium">{formatRating(item.rating, t.common.locale)}★</p>
            </div>
          ))}
        </div>
        {/* --- POPUP (MODALE) --- */}
        <AnimatePresence>
          {selectedItem && (
            <div ref={dialogRef} className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={selectedItem.name}>
              {/* Overlay sombre */}
              <motion.div 
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                onClick={() => setSelectedItem(null)}
                className="absolute inset-0 bg-black/80 backdrop-blur-sm"
              />
              
              {/* Contenu de la Popup */}
              <motion.div 
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="relative bg-bg1 border border-white/10 w-full max-w-md rounded-[32px] overflow-hidden shadow-2xl"
              >
                {/* Image de fond floutée pour le style */}
                {selectedItem.image_url && (
                  <div className="absolute top-0 inset-x-0 h-32 opacity-20 blur-2xl" 
                    style={{ backgroundImage: `url(${selectedItem.image_url})`, backgroundSize: 'cover' }}
                  />
                )}

                <div className="relative p-8 flex flex-col items-center">
                  {selectedItem.image_url
                    ? <img src={selectedItem.image_url} alt={selectedItem.name} className="w-32 h-32 rounded-2xl shadow-2xl mb-6 border border-white/10" />
                    : <div data-testid="modal-image-fallback" className="w-32 h-32 rounded-2xl mb-6 border border-white/10 bg-white/5"/>}
                  
                  {(() => {
                    // Sans showDetailLinks, tous les ids sont ignorés
                    const ids = showDetailLinks ? detailIds(type, selectedItem) : { self: null, album: null, artist: null };
                    return (<>
                      <h3 className="text-2xl font-black text-white text-center mb-1">
                        <DetailText type={type} id={ids.self}
                          title={type === "track" ? t.ranking.seeTrack : type === "album" ? t.ranking.seeAlbum : t.ranking.seeArtist}>
                          {selectedItem.name}
                        </DetailText>
                      </h3>
                      <p className="text-vert font-bold mb-8 uppercase tracking-widest text-xs w-full text-center">
                        {selectedItem.album_name && <>
                          <DetailText type="album" id={ids.album} title={t.ranking.seeAlbum}>{selectedItem.album_name}</DetailText>
                          {" ● "}
                        </>}
                        <DetailText type="artist" id={ids.artist} title={t.ranking.seeArtist}>{selectedItem.artist_name}</DetailText>
                      </p>
                    </>);
                  })()}

                  {/* Grille de stats locales */}
                  <div className="grid grid-cols-3 gap-4 w-full">
                    <div className="bg-white/5 p-4 rounded-2xl border border-white/5">
                      <p className="text-[10px] uppercase text-gray-500 font-bold mb-1">{dict.streams}</p>
                      <p className="text-xl font-mono font-bold text-white">
                        {selectedItem.count?.toLocaleString(t.common.locale) || '—'}
                      </p>
                    </div>
                    <div className="bg-white/5 p-4 rounded-2xl border border-white/5">
                      <p className="text-[10px] uppercase text-gray-500 font-bold mb-1">{dict.minutes}</p>
                      <p className="text-xl font-mono font-bold text-white">
                        {(selectedItem.minutes || 0).toLocaleString(t.common.locale)}
                      </p>
                    </div>
                    <div className="bg-white/5 p-4 rounded-2xl border border-white/5">
                      <p className="text-[10px] uppercase text-gray-500 font-bold mb-1">{dict.engagement}</p>
                      <p className="text-xl font-mono font-bold text-white">
                        {(selectedItem.engagement || 0).toLocaleString(t.common.locale)}%
                      </p>
                    </div>
                    <div className="bg-white/5 p-3 rounded-2xl border border-white/5 col-span-3">
                      <p className={RATING(selectedItem.rating || 0)}>
                        {formatRating(selectedItem.rating || 0, t.common.locale)}★
                      </p>
                    </div>
                  </div>

                  <button 
                    onClick={() => setSelectedItem(null)}
                    className="mt-8 text-xs uppercase tracking-widest font-bold text-gray-500 hover:text-white transition-colors"
                  >{t.ranking.closeBtn}</button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </>
    </section>
  );
}

/** Chiffre clé du profil, posé sur la page sans case ; `sub` précise le chiffre au survol. */
export function StatCard({title,value,sub,color}:{title:string,value:React.ReactNode,sub:string,color:string}) {
  return (
    <div className="flex flex-col min-w-0" title={sub || undefined}>
      <h3 className={`text-3xl md:text-4xl font-black tracking-tight tabular-nums leading-none ${color}`}>{value}</h3>
      <p className="text3 mt-2 text-[10px] uppercase tracking-[0.2em]">{title}</p>
    </div>
  );
}

const BANNER = "group relative isolate overflow-hidden rounded-3xl min-h-[136px] h-full";

/** Titre ou artiste favori en bannière : son image floutée en fond, sa pochette, son nom et sa note. */
export function TopStatCard({title,color,item,loading=false,showDetailLinks=false}:
  {title?:string,color:string,item:TopStatCardProps|null|undefined,loading?:boolean,showDetailLinks?:boolean}) {
  const { t } = useLanguage();
  // Sans showDetailLinks, rien n'est cliquable (comme dans la fenêtre des 50 meilleurs)
  const link = (id: number | null | undefined) => (showDetailLinks ? id ?? null : null);
  const label = title && <p className="text-[10px] uppercase tracking-[0.2em] text-white/60 mb-1">{title}</p>;
  // Trois états : chargement (spinner), échec ou absence de données (« — »), données
  if (!item) return(
    <div className={`${BANNER} flex flex-col justify-center gap-2 border border-dashed border-white/10 p-5`}>
      {label}
      {loading ? <LoadingSpinner/> : <p data-testid="top-stat-empty" className="text3 text-2xl font-bold">—</p>}
    </div>
  );
  return (
    <div className={BANNER}>
      {item.img_url && (
        <div aria-hidden data-testid="top-stat-backdrop"
          className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-70 blur-2xl transition-transform duration-700 group-hover:scale-150"
          style={{ backgroundImage: `url(${JSON.stringify(item.img_url)})` }}/>
      )}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-black/75 via-black/50 to-black/20"/>
      <div className="flex h-full items-center gap-5 p-5">
        {item.img_url
          ? <img src={item.img_url} alt={item.name} className="shrink-0 object-cover w-24 h-24 rounded-2xl shadow-2xl ring-1 ring-white/10 transition-transform duration-300 group-hover:scale-105"/>
          : <div data-testid="top-stat-image-fallback" className="shrink-0 bg-white/10 w-24 h-24 rounded-2xl"/>}
        <div className="flex-1 min-w-0">
          {label}
          <h3 className="text-white text-xl font-black truncate leading-tight pb-0.5">
            <DetailText type={item.isTrack ? "track" : "artist"} id={link(item.id)} title={item.isTrack ? t.ranking.seeTrack : t.ranking.seeArtist}>
              {item.name}
            </DetailText>
          </h3>
          {item.isTrack && (
            <p className="text-white/70 truncate mt-1 pb-0.5 text-xs">
              <DetailText type="artist" id={link(item.artist_id)} title={t.ranking.seeArtist}>{item.artist_name}</DetailText>
              {item.album_name && <span className="italic text-white/50"> · <DetailText type="album" id={link(item.album_id)} title={t.ranking.seeAlbum}>{item.album_name}</DetailText></span>}
            </p>
          )}
        </div>
        <p className={`${color} shrink-0 self-start text-3xl font-black tracking-tighter tabular-nums drop-shadow`}>
          {item.rating} <span className="text-xs font-bold opacity-70">/100</span>
        </p>
      </div>
    </div>
  );
}
