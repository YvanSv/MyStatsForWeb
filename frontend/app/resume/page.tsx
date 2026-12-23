"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import { LoadingSpinner } from '../components/small_elements/CustomSpinner';
import { WidgetsView } from './WidgetsView';
import { PropertiesView } from './PropertiesView';
import { DataFormat, PlacedWidget, RangeOption, SelectedWidget, SortOption } from './interfaces';
import { useApiMyDatas } from '../hooks/useApiMyDatas';
import * as htmlToImage from 'html-to-image';
import { useLanguage } from '../context/languageContext';
import { Download, Share2 } from 'lucide-react';
import { PrimaryButton, SecondaryButton } from '../components/Atomic/Buttons';
import ResumeCanvas from './ResumeCanvas';
import { HeaderComponent } from './HeaderComponent';
import toast from 'react-hot-toast';
import { seasonOfMonth, seasonStart } from '../services/seasons';
import { exportFileName, loadLayout, saveLayout } from './gridLayout';
import { track } from '../services/analytics';

export default function ResumePage() {
  const { t } = useLanguage();
  const { getResumeStats } = useApiMyDatas();
  const [resumeData, setResumeData] = useState<DataFormat | null>(null);
  const [widgets, setWidgets] = useState<PlacedWidget[]>([]);
  const [selectedWidget, setSelectedWidget] = useState<SelectedWidget | null>(null);
  // États pour les sélecteurs
  const [range, setRange] = useState<RangeOption>("year");
  const [offset, setOffset] = useState(0);
  const [sortBy] = useState<SortOption>("streams");
  // Échec du chargement : sans ça, le spinner tournait indéfiniment quand l'API échouait
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Vrai pendant chaque chargement : les anciennes données restent affichées mais marquées « occupé »
  const [loading, setLoading] = useState(true);
  // Évite d'écrire l'état vide initial avant d'avoir restauré la mise en page enregistrée
  const [layoutRestored, setLayoutRestored] = useState(false);
  // Hauteur disponible : le layout laisse la page grandir (zone défilante contenant la page PUIS le pied de site),
  // donc on la borne ici à « fenêtre - ce qui est au-dessus (en-tête) - pied de site » : le pied reste visible
  // sous la page, sans barre de défilement, et seuls les contenus internes défilent
  const rootRef = useRef<HTMLDivElement>(null);
  const [reserved, setReserved] = useState(0);
  const ready = resumeData !== null;
  useEffect(() => {
    const footer = document.querySelector('footer');
    const measure = () => {
      const node = rootRef.current;
      if (!node) return;
      setReserved(Math.max(0, Math.round(node.getBoundingClientRect().top + (footer?.getBoundingClientRect().height ?? 0))));
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver !== 'undefined' && footer ? new ResizeObserver(measure) : null;
    if (footer) observer?.observe(footer);
    return () => { window.removeEventListener('resize', measure); observer?.disconnect(); };
  }, [ready]);

  // Restauration côté client uniquement (après l'hydratation)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage n'existe pas au rendu serveur : lecture obligatoirement après l'hydratation
    setWidgets(loadLayout());
    setLayoutRestored(true);
  }, []);

  useEffect(() => {
    if (layoutRestored) saveLayout(widgets);
  }, [widgets, layoutRestored]);

  // Calcul du libellé affiché (ex: "2025" ou "Mars 2026")
  const displayLabel = useMemo(() => {
    const now = new Date();
    const seasonNames = [t.common.seasonWinter, t.common.seasonSpring, t.common.seasonSummer, t.common.seasonAutumn];
    if (range === 'lifetime') return t.dashboard.lifetime;
    if (range === 'year') return now.getFullYear() - offset;
    if (range === 'month') {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      return d.toLocaleDateString(t.common.locale, { month: 'long', year: 'numeric' });
    }
    if (range === 'day') {
      const d = new Date();
      d.setDate(d.getDate() - offset);
      return d.toLocaleDateString(t.common.locale, { day: 'numeric', month: 'short', year: 'numeric' });
    }
    if (range === 'season') {
      // Saisons météo partagées avec le dashboard et le backend ; l'année est celle du début de saison
      const start = seasonStart(now, -offset);
      return `${seasonNames[seasonOfMonth(start.getMonth())]} ${start.getFullYear()}`;
    }
    
    return range;
  }, [range, offset, t]);

  // Données du canvas : réponse de l'API + libellé de la période affichée (widget « Période »)
  const canvasData = useMemo(() => (resumeData ? { ...resumeData, periodLabel: displayLabel } : null), [resumeData, displayLabel]);

  // Toujours la dernière version de getResumeStats sans relancer le chargement si son identité change
  const getResumeStatsRef = useRef(getResumeStats);
  useEffect(() => { getResumeStatsRef.current = getResumeStats; });

  useEffect(() => {
    // Une réponse arrivée après un changement de filtre (ou un démontage) ne doit pas écraser la plus récente
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- l'état de chargement doit passer à « occupé » dès que le filtre change, avant la réponse de l'API
    setLoadFailed(false);
    setLoading(true);

    const fetchResume = async () => {
      try {
        const data = await getResumeStatsRef.current({"range":range,"sort":sortBy,"offset":offset});
        if (cancelled) return;
        setResumeData(data);
        setLoading(false);
      } catch (error) {
        if (cancelled) return;
        console.error("Erreur lors de la récupération du résumé:", error);
        setLoadFailed(true);
        setLoading(false);
      }
    };

    fetchResume();
    return () => { cancelled = true };
  }, [range, offset, sortBy, reloadKey]); // Se déclenche dès qu'un filtre change ou qu'on relance le chargement

  const exportImage = async () => {
    const node = document.getElementById('capture-canvas');
    if (!node) return;

    try {
      // 1. On génère l'URL de l'image (PNG)
      // On peut ajouter des options pour améliorer la qualité
      const dataUrl = await htmlToImage.toPng(node, {
        quality: 1,
        pixelRatio: 2, // Double la résolution pour un rendu net (Retina)
        backgroundColor: '#000000', // Force le fond noir
        // Ni anneau de sélection, ni grille vide, ni poignées/boutons de suppression dans l'image
        filter: (n: Node) => !(n instanceof HTMLElement && n.dataset.exportIgnore === "true"),
      });

      // 2. Création d'un lien invisible pour déclencher le téléchargement
      const link = document.createElement('a');
      link.download = exportFileName(range, resumeData?.user?.display_name, Date.now());
      link.href = dataUrl;
      link.click();
      track("resume_export", { range });
    } catch (error) {
      console.error("Erreur lors de l'export :", error);
      toast.error(t.resume.exportError);
    }
  };

  if (!resumeData || !canvasData) {
    if (!loadFailed) return <LoadingSpinner />;
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-lg font-bold">{t.resume.loadError}</p>
        <PrimaryButton onClick={() => setReloadKey(k => k + 1)} additional="px-6 py-2">
          {t.resume.retry}
        </PrimaryButton>
      </div>
    );
  }

  return (
    <div ref={rootRef} data-testid="resume-root" className="relative flex min-h-0 overflow-hidden" aria-busy={loading}
      style={{ height: `calc(100dvh - ${reserved}px)` }}
    >
      {loading && (
        <div data-testid="resume-reloading" className="absolute top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none rounded-full bg-black/70 p-2">
          <LoadingSpinner size="sm" />
        </div>
      )}
      <div className={`flex flex-1 h-full min-h-0 overflow-hidden w-full transition-opacity duration-200 ${loading ? 'opacity-60' : 'opacity-100'}`}>
      <div className="flex flex-col flex-5 border-r border-white/10 min-h-0">
        {/* HEADER FIXE */}
        <p className="pt-4 px-4 pb-3 text-4xl font-black tracking-tighter uppercase italic shrink-0">
          {t.resume.title}
        </p>

        {/* ZONE SCROLLABLE */}
        <WidgetsView resumeData={resumeData}/>

        {/* FOOTER */}
        <div className="p-4 bg-vert/10 border-t border-vert/20 text-[10px] text-vert font-bold uppercase leading-tight shrink-0">
          {t.resume.dropHint}
        </div>
      </div>

      <div data-testid="resume-canvas-column" className='flex flex-col flex-13 items-center min-h-0 overflow-y-auto'>
        {/* BARRE DE FILTRES */}
        <HeaderComponent range={range} setRange={setRange} offset={offset}
          setOffset={setOffset} displayLabel={displayLabel}
        />

        <ResumeCanvas range={displayLabel} widgets={widgets} setWidgets={setWidgets} onSelectWidget={setSelectedWidget} selectedId={selectedWidget?.id ?? null} resumeData={canvasData}/>
      </div>

      <div className="flex flex-col flex-5 border-r border-white/10 min-h-0">
        {/* HEADER FIXE */}
        <div className="flex shrink-0 px-3 pt-4 pb-3 border-l border-white/10 justify-between">
          <SecondaryButton onClick={exportImage} additional='px-4 py-2 gap-2'>
            <Download size={20}/> {t.resume.download}
          </SecondaryButton>
          <PrimaryButton additional='px-5 py-2 gap-2 font-bold'>
            <Share2 size={18}/> {t.resume.share}
          </PrimaryButton>
        </div>

        {/* ZONE SCROLLABLE */}
        <PropertiesView widgets={widgets} selectedWidget={selectedWidget} setSelectedWidget={setSelectedWidget} setWidgets={setWidgets} exportImage={exportImage}/>

        {/* FOOTER */}
        <p className="shrink-0 p-4 bg-vert/10 border-t border-vert/20 text-[10px] text-vert font-bold uppercase leading-tight">
          {t.resume.selectHint}
        </p>
      </div>
      </div>
    </div>
  );
}