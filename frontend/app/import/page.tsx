"use client";
import { useState } from "react";
import { BASE_UI } from "../styles/general";
import { useApiUploadData } from "../hooks/useApiUploadData";
import type { UploadResult } from "../hooks/apiTypes";
import { ApiError } from "../services/api";
import { errorMessage } from "../services/errors";
import ProtectedRoute from "../components/auth/ProtectedRoute";
import { PrimaryButton } from "../components/Atomic/Buttons";
import { FileIcon, QuestionIcon, UploadIcon } from "../components/Atomic/Icons";
import { DoubleFrame } from "../components/Atomic/DoubleFrame/DoubleFrame";
import { SkeletonImport } from "./Skeleton";
import { useAuth } from "../context/authContext";
import { API_ENDPOINTS } from "../constants/routes";
import { useLanguage } from "../context/languageContext";
import Papa from 'papaparse';
import { AppleCSVRow, CleanAppleData } from "../data/DataInfos";
import { AppleRowError, appleRowToPlays, toBatches } from "./apple";
import { extractSpotifyHistory, SpotifyZipError } from "./spotifyZip";
import SpotifyEnrichmentPanel from "./SpotifyEnrichmentPanel";
import ImportBatchHistory from "./ImportBatchHistory";

type ImportReceipt = { added: number; duplicates: number; skipped: number; source: "spotify" | "apple" };

export default function ImportPage() {
  return (
    <ProtectedRoute skeleton={<SkeletonImport/>}>
      <ImportContent/>
    </ProtectedRoute>
  );
}

const IMPORT_STYLES = {
  // En-têtes de colonnes
  ICON_BOX: "inline-flex p-4 rounded-3xl mb-6",
  get ICON_BOX_VERT() { return `${this.ICON_BOX} text2 bg-vert/10` },
  get ICON_BOX_BLUE() { return `${this.ICON_BOX} text-blue-400 bg-blue-500/10` },

  // Dropzone
  DROPZONE: (hasFiles: boolean) => `border-2 border-dashed ${BASE_UI.rounded.medium} p-8 ${BASE_UI.anim.base} flex flex-col items-center justify-center gap-4 peer-focus-visible:ring-2 peer-focus-visible:ring-vert peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-transparent ${
    hasFiles ? "border-vert/50 bg-vert/5" : "border-white/10 bg-white/[0.02] group-hover:border-white/20"
  }`,
  
  // Liste de fichiers
  FILE_LIST_WRAPPER: "flex flex-wrap gap-2 max-h-32 overflow-y-auto p-2",
  FILE_BADGE: `text3 text-[9px] bg-white/5 px-3 py-1 ${BASE_UI.rounded.badge} border border-white/5 animate-in fade-in zoom-in-95`,
  
  // Alertes & Progress
  ALERT_BASE: `border text-[10px] p-4 ${BASE_UI.rounded.input} font-bold uppercase tracking-widest`,
  get ALERT_ERROR() { return `${this.ALERT_BASE} bg-rouge/10 border-rouge/20 text-rouge animate-shake` },
  get ALERT_SUCCESS() { return `${this.ALERT_BASE} bg-vert/10 border-vert/20 text2` },
  PROGRESS_CONTAINER: "flex items-center text-[10px] text-white mb-4 gap-2",
  PROGRESS_BAR: "w-full bg-white/5 h-1 rounded-full overflow-hidden",
  PROGRESS_FILL: "bg-vert h-full animate-progress-fast",

  // Bouton
  FOOTER_TEXT: `text3 text-[10px] text-center leading-relaxed uppercase tracking-[0.12em] font-bold`,

  // Guide (Droite)
  GUIDE_STEP_WRAPPER: "flex gap-4",
  STEP_NUMBER: `text1 flex-shrink-0 w-6 h-6 ${BASE_UI.rounded.badge} bg-white/5 border border-white/10 ${BASE_UI.common.flexCenter} text-[10px] font-bold`,
  STEP_TEXT: `text1 text-sm leading-relaxed`,
  EXTERNAL_LINK: `text2 hover:underline break-all font-mono text-[12px] mt-2 block`,
  
  // Note technique
  TECH_NOTE: `text3 mt-8 p-6 bg-white/[0.03] border border-white/5 ${BASE_UI.rounded.medium} italic text-[11px] space-y-3`,
  TECH_NOTE_TITLE: `text3 font-bold not-italic uppercase tracking-wider block mb-1`
};

export function ImportContent() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const dict = t.importData;
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [receipt, setReceipt] = useState<ImportReceipt | null>(null);
  const [spotifyRevision, setSpotifyRevision] = useState(0);
  const [batchRevision, setBatchRevision] = useState(0);
  const [progress, setProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [processingMsg, setProcessingMsg] = useState<string | null>("");
  const { uploadSpotifyJson, uploadAppleJson, getSpotifyEnrichment, getImportBatches, undoImportBatch, getImportTicket, loading } = useApiUploadData();
  const busy = submitting || processing || loading || extracting;
  const number = new Intl.NumberFormat(t.common.locale);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const selectedFiles = Array.from(e.target.files);
      // On vide le champ dans tous les cas (même après un refus) : sans cela, re-choisir le même fichier
      // ne déclencherait pas de nouvel événement change. Les File sont déjà copiés dans le tableau.
      e.target.value = "";

      // Tous les fichiers doivent avoir la même extension (.zip ou .json Spotify, .csv Apple)
      const extensions = new Set(selectedFiles.map(f => f.name.toLowerCase().split('.').pop()));
      const valid = extensions.size === 1 && (extensions.has('json') || extensions.has('csv') || extensions.has('zip'));
      if (!valid) return setError(dict.errorJsonOnly);

      // Archive envoyée par Spotify : on en extrait les fichiers Streaming_History_Audio, envoyés ensuite comme des .json
      let chosen = selectedFiles;
      if (extensions.has('zip')) {
        setError("");
        setExtracting(true);
        try {
          chosen = (await Promise.all(selectedFiles.map(extractSpotifyHistory))).flat();
        } catch (err) {
          const kind = err instanceof SpotifyZipError ? err.kind : "invalid";
          setFiles([]);
          return setError(kind === "empty" ? dict.errorZipEmpty : kind === "unsupported" ? dict.errorZipUnsupported : dict.errorZipInvalid);
        } finally {
          setExtracting(false);
        }
      }

      setFiles(chosen);
      setError("");
      setSuccess("");
      setReceipt(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (files.length === 0) return setError(dict.errorNoFile);
    // Sans utilisateur connecté, pas de suivi de progression possible (le serveur refuserait la connexion)
    if (!user?.id) return setError(dict.errorSession);
    
    // Supposons qu'on détecte le type par l'extension du premier fichier
    const isApple = files[0].name.toLowerCase().endsWith('.csv');

    setError("");
    setSuccess("");
    setReceipt(null);
    setProgress(0);
    setSubmitting(true);

    // Ticket d'import : le WebSocket et l'envoi Spotify vont directement au backend, qui n'y voit pas le cookie de session
    let ticket: string;
    try {
      ticket = await getImportTicket();
    } catch {
      setSubmitting(false);
      return setError(dict.errorSession);
    }
    const transferId = crypto.randomUUID?.();
    const params = new URLSearchParams();
    if (transferId) params.set("transfer_id", transferId);
    params.set("ticket", ticket);
    const ws = new WebSocket(`${API_ENDPOINTS.WEBSOCKET_PROGRESS}/${user.id}?${params}`);

    const startUpload = () => {
      return new Promise<UploadResult>((resolve, reject) => {
        let opened = false;
        ws.onopen = async () => {
          opened = true;
          try {
            if (isApple) {
              const batchKey = crypto.randomUUID();
              setProcessing(true);
              let nb = 0;
              let totalAdded = 0;
              let duplicates = 0;
              let skipped = 0;
              let skippedRows = 0;
              let hasCounters = false;
              for (const file of files) {
                nb++;
                skippedRows += await parseAppleCSVInChunks(
                  file, 
                  async (chunk) => {
                    const response = await uploadAppleJson(chunk, batchKey);
                    if (typeof response?.duplicates === "number" || typeof response?.skipped === "number") {
                      duplicates += response.duplicates ?? 0;
                      skipped += response.skipped ?? 0;
                      hasCounters = true;
                    }
        
                    // On incrémente le compteur avec la valeur retournée par le backend
                    if (response && typeof response.added === 'number') {
                      totalAdded += response.added;
                      // Optionnel : mettre à jour un message pour afficher le cumul
                      setProcessingMsg(dict.appleProgress(file.name, nb, files.length, totalAdded));
                    }
                  },
                  (processed, total) => {
                    const percent = Math.round((processed / total) * 100);
                    setProgress(percent);
                  }
                );
              }
              if (skippedRows && hasCounters) await uploadAppleJson([], batchKey, skippedRows);
              skipped += skippedRows;
              setProcessing(false);
              setProcessingMsg(null);
              resolve({ message: dict.appleSent(totalAdded), added: totalAdded, ...(hasCounters || skipped ? { duplicates, skipped } : {}) });
            } else resolve(await uploadSpotifyJson(files, transferId, ticket));
          } catch (err) {
            setProcessing(false);
            setProcessingMsg(null);
            reject(err);
          }
        };

        ws.onmessage = (event) => {
          let data;
          try { data = JSON.parse(event.data) } catch { return }
          if (typeof data?.percentage !== 'number') return;
          setProgress(data.percentage);
          if (data.percentage === 100) ws.close();
        };
        
        ws.onerror = () => { if (!opened) reject(new Error(dict.errorWs)) };
        // Connexion refusée ou coupée avant l'ouverture : sans cela la promesse ne se terminerait jamais
        ws.onclose = () => { if (!opened) reject(new Error(dict.errorWs)) };
      });
    };

    try {
      const res = await startUpload();
      const added = res.added ?? res.count ?? 0;
      if (typeof res.duplicates === "number" || typeof res.skipped === "number") {
        setReceipt({ added, duplicates: res.duplicates ?? 0, skipped: res.skipped ?? 0, source: isApple ? "apple" : "spotify" });
      } else {
        setSuccess(res.message || dict.successImport(added));
      }
      if (!isApple) setSpotifyRevision((value) => value + 1);
      setFiles([]);
    } catch (err) {
      if (err instanceof ApiError) setError(errorMessage(err, t));
      else if (err instanceof AppleRowError) setError(err.kind === "date" ? dict.errorAppleDate(err.value) : dict.errorAppleHour(err.value));
      else setError((err as Error)?.message === dict.errorWs ? dict.errorWs : dict.errorGeneric);
    } finally {
      if (ws.readyState === WebSocket.OPEN) ws.close();
      setSubmitting(false);
      setBatchRevision((value) => value + 1);
    }
  };

  const parseAppleCSVInChunks = (file: File, onChunk: (data: CleanAppleData[]) => Promise<void>,
    onProgress: (processed: number, total: number) => void
  ): Promise<number> => {
    return new Promise((resolve, reject) => {
      const totalSize = file.size; // On utilise la taille du fichier pour la progression globale
      let skippedRows = 0;

      Papa.parse<AppleCSVRow>(file, {
        header: true,
        skipEmptyLines: true,
        worker: false,
        transformHeader: (h) => h.trim(),
        
        chunk: async (results, parser) => {
          parser.pause();
          try {

          // 1. Filtrage et Mapping (une ligne = autant d'écoutes que de lectures, voir apple.ts)
          const cleanData = results.data.flatMap((row) => {
            const plays = appleRowToPlays(row);
            if (!plays.length) skippedRows++;
            return plays;
          });

          // 2. Envoi au backend, par lots pour borner la taille de chaque requête
          for (const batch of toBatches(cleanData)) await onChunk(batch);

          // 3. Notification de progression (basée sur la position du curseur dans le fichier)
          // meta.cursor donne l'index de l'octet actuel dans le fichier
          onProgress(results.meta.cursor, totalSize);

          parser.resume();
          } catch (err) {
            // Sans cela, l'erreur (ligne mal formée, échec d'un envoi) resterait une promesse rejetée non gérée et l'import ne se terminerait jamais
            reject(err);
            parser.abort(); // déclenche `complete`, sans effet : la promesse est déjà rejetée
          }
        },
        complete: () => {
          // On force à 100% à la fin pour être sûr
          onProgress(totalSize, totalSize);
          resolve(skippedRows);
        },
        error: (err) => reject(err)
      });
    });
  };

  const left_col = {
    icon: <div className={IMPORT_STYLES.ICON_BOX_VERT}><UploadIcon size={32}/></div>,
    title: dict.title,
    subtitle: dict.subtitle,
    content:
    <form className="space-y-6" onSubmit={handleSubmit}>
      <div className="relative group">
        <input type="file" multiple accept=".zip, .json, .csv" disabled={busy} aria-label={dict.fileInputLabel} onChange={handleFileChange} className="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"/>
        <div className={`${IMPORT_STYLES.DROPZONE(files.length > 0)} text3`}>
          <FileIcon size={40}/>
          <p className={`text3 text-xs text-center`}>
            {extracting ? dict.extracting : files.length > 0 ? dict.dropzoneActive(files.length) : dict.dropzoneIdle}
          </p>
        </div>
      </div>

      {files.length > 0 && (
        <div className={IMPORT_STYLES.FILE_LIST_WRAPPER}>
          {files.map((f, i) => (
            <span key={i} className={IMPORT_STYLES.FILE_BADGE}>{f.name}</span>
          ))}
        </div>
      )}

      {(busy || files.length === 0) ? (
        <button type="submit" disabled={true} className="text3 w-full py-4 rounded-full font-bold bg-white/5 border border-white/5 cursor-not-allowed">
          {busy ? dict.loadingBtn : dict.submitBtn}
        </button>
      ) : (
        <PrimaryButton type="submit" additional="w-full py-4">
          {dict.submitBtn}
        </PrimaryButton>
      )}
      {processingMsg && <div className={IMPORT_STYLES.FOOTER_TEXT}>{processingMsg}</div>}
      {busy && (
        <div className={IMPORT_STYLES.PROGRESS_CONTAINER}>
          {progress}%
          <div className={IMPORT_STYLES.PROGRESS_BAR}>
            <div className={IMPORT_STYLES.PROGRESS_FILL} style={{ width: `${progress}%`, transition: 'width 0.3s ease-out' }} />
          </div>
        </div>
      )}
      <p className={IMPORT_STYLES.FOOTER_TEXT}>{dict.footerHint}</p>
      {error && <div className={IMPORT_STYLES.ALERT_ERROR}>{error}</div>}
      {success && <div className={IMPORT_STYLES.ALERT_SUCCESS}>{success}</div>}
      {receipt && (
        <section aria-labelledby="import-receipt-title" className="space-y-3 rounded-2xl border border-vert/25 bg-vert/[0.06] p-4 sm:p-5">
          <h2 id="import-receipt-title" className="text-base font-semibold text-white">{dict.receipt}</h2>
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <div className="flex flex-col-reverse"><dt className="text-xs text-gray-300">{dict.saved}</dt><dd className="text-xl font-semibold tabular-nums text-vert">{number.format(receipt.added)}</dd></div>
            <div className="flex flex-col-reverse"><dt className="text-xs text-gray-300">{dict.duplicates}</dt><dd className="text-xl font-semibold tabular-nums text-white">{number.format(receipt.duplicates)}</dd></div>
            <div className="flex flex-col-reverse"><dt className="text-xs text-gray-300">{dict.skipped}</dt><dd className="text-xl font-semibold tabular-nums text-white">{number.format(receipt.skipped)}</dd></div>
          </dl>
          {receipt.skipped > 0 && <p className="text-xs text-gray-400">{receipt.source === "apple" ? dict.appleSkippedHint : dict.skippedHint}</p>}
        </section>
      )}
      {user?.id && <SpotifyEnrichmentPanel key={user.id} fetchStatus={getSpotifyEnrichment} revision={spotifyRevision} showWhenEmpty={receipt?.source === "spotify"} />}

      {user?.id && <ImportBatchHistory key={`${user.id}-${batchRevision}`} load={getImportBatches} undo={undoImportBatch}
        onUndo={() => setSpotifyRevision((value) => value + 1)} />}
    </form>
  }

  const right_col = {
    icon: <div className={IMPORT_STYLES.ICON_BOX_BLUE}><QuestionIcon size={32} /></div>,
    title: dict.helpTitle,
    subtitle: dict.helpSubtitle,
    content:
      <div className="space-y-6">
        <div className={IMPORT_STYLES.GUIDE_STEP_WRAPPER}>
          <span className={IMPORT_STYLES.STEP_NUMBER}>1</span>
          <div className={IMPORT_STYLES.STEP_TEXT}>
            {dict.step1}
            <a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noopener noreferrer" className={IMPORT_STYLES.EXTERNAL_LINK}>
              https://www.spotify.com/account/privacy/
            </a>
          </div>
        </div>

        <div className={IMPORT_STYLES.GUIDE_STEP_WRAPPER}>
          <span className={IMPORT_STYLES.STEP_NUMBER}>2</span>
          <p className={IMPORT_STYLES.STEP_TEXT}>
            {dict.step2}
          </p>
        </div>

        <div className={IMPORT_STYLES.GUIDE_STEP_WRAPPER}>
          <span className={IMPORT_STYLES.STEP_NUMBER}>3</span>
          <p className={IMPORT_STYLES.STEP_TEXT}>{dict.step3}</p>
        </div>

        <div className={IMPORT_STYLES.GUIDE_STEP_WRAPPER}>
          <span className={IMPORT_STYLES.STEP_NUMBER}>4</span>
          <p className={IMPORT_STYLES.STEP_TEXT}>
            {dict.step4}
          </p>
        </div>

        <div className={IMPORT_STYLES.TECH_NOTE}>
          <span className={IMPORT_STYLES.TECH_NOTE_TITLE}>{dict.noteTitle}</span>
          <p>{dict.note1}</p>
          <p>{dict.note2}</p>
          <p className={`pt-2 text2`}>{dict.note3}</p>
        </div>
      </div>
  }

  return (
    <DoubleFrame
      icons={[left_col.icon,right_col.icon]}
      titles={[left_col.title,right_col.title]}
      subtitles={[left_col.subtitle,right_col.subtitle]}
      contents={[left_col.content,right_col.content]}
    />
  );
}
