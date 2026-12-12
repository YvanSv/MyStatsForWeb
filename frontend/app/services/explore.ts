export const SOURCE_NAMES: Record<string, string> = { SPOTIFY: "Spotify", APPLE_MUSIC: "Apple Music", MUSICBRAINZ: "MusicBrainz", ISRC: "ISRC" };

export interface ImportBatch { id: number; provider: string; created_at: string; undone_at: string | null; added: number; duplicates: number; skipped: number }
export interface ImportBatches { batches: ImportBatch[]; next_cursor: number | null }
