/**
 * Lecture de l'archive ZIP envoyée par Spotify (historique de streaming étendu), sans dépendance :
 * on lit le répertoire central du ZIP puis on décompresse avec DecompressionStream, uniquement les
 * fichiers Streaming_History_Audio_*.json (les vidéos, le PDF d'explication, etc. sont ignorés).
 * Seuls les morceaux lus sont chargés en mémoire, pas l'archive entière.
 */

// Fichiers d'écoute audio de l'export étendu, quel que soit le dossier dans l'archive
export const SPOTIFY_AUDIO_FILE = /(^|\/)Streaming_History_Audio_[^/]*\.json$/i;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;
const STORED = 0;
const DEFLATED = 8;

/** invalid : pas un ZIP lisible ; unsupported : ZIP chiffré, ZIP64 ou compression inconnue ; empty : aucun fichier d'écoute. */
export class SpotifyZipError extends Error {
  constructor(public kind: "invalid" | "unsupported" | "empty") {
    super(`zip: ${kind}`);
  }
}

const readView = async (blob: Blob) => new DataView(await blob.arrayBuffer());

async function inflate(data: Blob, method: number): Promise<Blob> {
  if (method === STORED) return data;
  if (method !== DEFLATED) throw new SpotifyZipError("unsupported");
  const bytes = new Uint8Array(await data.arrayBuffer());
  try {
    const source = new ReadableStream<BufferSource>({ start(controller) { controller.enqueue(bytes); controller.close(); } });
    return new Blob([await new Response(source.pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()]);
  } catch {
    // Données compressées corrompues : TypeError du flux, à ne pas confondre avec une erreur réseau
    throw new SpotifyZipError("invalid");
  }
}

/** Extrait les fichiers d'écoute Spotify d'une archive ZIP, triés par nom (ordre chronologique de l'export). */
export async function extractSpotifyHistory(zip: Blob): Promise<File[]> {
  if (zip.size < EOCD_SIZE) throw new SpotifyZipError("invalid");
  const tailStart = Math.max(0, zip.size - EOCD_SIZE - MAX_COMMENT);
  const tail = await readView(zip.slice(tailStart));
  let eocd = -1;
  for (let i = tail.byteLength - EOCD_SIZE; i >= 0; i--) {
    if (tail.getUint32(i, true) === EOCD_SIGNATURE) { eocd = i; break; }
  }
  if (eocd < 0) throw new SpotifyZipError("invalid");

  const count = tail.getUint16(eocd + 10, true);
  const directorySize = tail.getUint32(eocd + 12, true);
  const directoryOffset = tail.getUint32(eocd + 16, true);
  if (count === 0xffff || directoryOffset === 0xffffffff || directorySize === 0xffffffff) throw new SpotifyZipError("unsupported");
  if (directoryOffset + directorySize > zip.size) throw new SpotifyZipError("invalid");

  const directory = await readView(zip.slice(directoryOffset, directoryOffset + directorySize));
  const decoder = new TextDecoder();
  const files: File[] = [];
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > directory.byteLength || directory.getUint32(at, true) !== CENTRAL_SIGNATURE) throw new SpotifyZipError("invalid");
    const flags = directory.getUint16(at + 8, true);
    const method = directory.getUint16(at + 10, true);
    const compressedSize = directory.getUint32(at + 20, true);
    const nameLength = directory.getUint16(at + 28, true);
    const extraLength = directory.getUint16(at + 30, true);
    const commentLength = directory.getUint16(at + 32, true);
    const localOffset = directory.getUint32(at + 42, true);
    if (at + 46 + nameLength > directory.byteLength) throw new SpotifyZipError("invalid");
    const name = decoder.decode(new Uint8Array(directory.buffer, directory.byteOffset + at + 46, nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (!SPOTIFY_AUDIO_FILE.test(name)) continue;
    if (flags & 1) throw new SpotifyZipError("unsupported");
    if (compressedSize === 0xffffffff || localOffset === 0xffffffff) throw new SpotifyZipError("unsupported");

    // L'en-tête local a ses propres longueurs de nom et d'extra, qui peuvent différer du répertoire central
    const local = await readView(zip.slice(localOffset, localOffset + 30));
    if (local.byteLength < 30 || local.getUint32(0, true) !== LOCAL_SIGNATURE) throw new SpotifyZipError("invalid");
    const start = localOffset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    if (start + compressedSize > zip.size) throw new SpotifyZipError("invalid");
    const content = await inflate(zip.slice(start, start + compressedSize), method);
    files.push(new File([content], name.split("/").pop()!, { type: "application/json" }));
  }
  if (files.length === 0) throw new SpotifyZipError("empty");
  return files.sort((a, b) => a.name.localeCompare(b.name));
}
