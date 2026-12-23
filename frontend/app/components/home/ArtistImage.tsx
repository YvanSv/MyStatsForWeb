import type { WeeklyArtist } from "../../hooks/apiTypes";

/** Image d'artiste ou, à défaut, son initiale */
export default function ArtistImage({ artist, className }: { artist: WeeklyArtist; className: string }) {
  return artist.image
    // eslint-disable-next-line @next/next/no-img-element -- images Spotify externes, comme sur le reste du site
    ? <img src={artist.image} alt="" className={`shrink-0 object-cover ${className}`} />
    : <span aria-hidden="true" className={`grid shrink-0 place-items-center bg-white/10 font-bold text-gray-300 ${className}`}>{artist.name.charAt(0).toUpperCase()}</span>;
}
