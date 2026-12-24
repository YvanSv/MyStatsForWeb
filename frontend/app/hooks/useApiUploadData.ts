import { useCallback } from "react";
import { useApi } from "./useApi";
import { API_ENDPOINTS } from "../constants/routes";
import type { SpotifyEnrichment, UploadResult } from "./apiTypes";
import { apiRequest } from "../services/api";
import type { ImportBatches } from "../services/explore";
import { CleanAppleData } from "../data/DataInfos";

// Le suivi en arrière-plan ne doit pas faire passer le bouton d'import en chargement.
const getSpotifyEnrichment = (signal: AbortSignal) => apiRequest<SpotifyEnrichment>(API_ENDPOINTS.SPOTIFY_ENRICHMENT, {
  signal, cache: "no-store",
});
const getImportBatches = (before?: number) => apiRequest<ImportBatches>(`${API_ENDPOINTS.IMPORT_BATCHES}${before ? `?before=${before}` : ""}`, { cache: "no-store" });
// Ticket d'import (5 min) : autorise l'envoi Spotify et le WebSocket, faits directement au backend, sans son cookie
const getImportTicket = async () => (await apiRequest<{ ticket: string }>(API_ENDPOINTS.IMPORT_TICKET, { cache: "no-store" })).ticket;
const undoImportBatch = (id: number) => apiRequest<{ removed: number }>(`${API_ENDPOINTS.IMPORT_BATCHES}/${id}`, { method: "DELETE" });

export const useApiUploadData = () => {
  const { request, loading } = useApi();
  const uploadSpotifyJson = useCallback(async (files: File[], transferId?: string, ticket?: string) => {
    const formData = new FormData();
    files.forEach(file => {formData.append("files", file)});
    const query = transferId ? `?transfer_id=${encodeURIComponent(transferId)}` : "";
    return await request<UploadResult>(API_ENDPOINTS.SPOTIFY_IMPORT + query, {
      method: "POST",
      body: formData,
      ...(ticket ? { headers: { "X-Import-Ticket": ticket } } : {}),
    });
  }, [request]);

  const uploadAppleJson = useCallback(async (files: CleanAppleData[], batchKey?: string, skippedRows?: number) => {
    const params = new URLSearchParams();
    if (batchKey) params.set("batch_key", batchKey);
    if (skippedRows) params.set("skipped_rows", String(skippedRows));
    return await request<UploadResult>(`${API_ENDPOINTS.APPLE_IMPORT}${params.size ? `?${params}` : ""}`, {
      method: "POST",
      body: files,
    });
  }, [request]);

  return { uploadSpotifyJson, uploadAppleJson, getSpotifyEnrichment, getImportBatches, undoImportBatch, getImportTicket, loading };
};
