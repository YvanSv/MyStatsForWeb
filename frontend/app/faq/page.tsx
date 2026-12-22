'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BarChart3, ChevronDown, ListMusic, Rocket, Search, ShieldCheck, UserRound } from 'lucide-react';
import { useLanguage } from '../context/languageContext';
import { FRONT_ROUTES } from '../constants/routes';
import { languages } from '../constants/locales/lang';

type FaqDict = typeof languages.fr.faq;
type Category = keyof FaqDict['categories'];
type ItemId = keyof FaqDict['items'];

/** Questions par catégorie, dans l'ordre d'affichage. */
const FAQ_SECTIONS: { category: Category; icon: ReactNode; items: ItemId[] }[] = [
  { category: 'start', icon: <Rocket size={18}/>, items: ['spotifyData', 'appleData', 'formats', 'reimport', 'skipped', 'enrichment'] },
  { category: 'stats', icon: <BarChart3 size={18}/>, items: ['rating', 'engagement', 'freshness', 'unknown'] },
  { category: 'spotify', icon: <ListMusic size={18}/>, items: ['linkSpotify', 'playlists', 'reconnect'] },
  { category: 'profile', icon: <UserRound size={18}/>, items: ['share', 'privacy', 'slug', 'resume'] },
  { category: 'account', icon: <ShieldCheck size={18}/>, items: ['language', 'security', 'clear', 'deleteAccount'] },
];

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Réponse dont les « [texte](lien) » deviennent des liens : externes dans un nouvel onglet, internes via next/link. */
function RichText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const [whole, label, href] = match;
    parts.push(text.slice(last, match.index));
    const className = "text-vert underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none";
    parts.push(href.startsWith("/")
      ? <Link key={match.index} href={href} className={className}>{label}</Link>
      : <a key={match.index} href={href} target="_blank" rel="noopener noreferrer" className={className}>{label}</a>);
    last = match.index + whole.length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

/** Texte sans la syntaxe des liens, pour la recherche. */
const plainText = (text: string) => text.replace(LINK, "$1");

/** Texte comparable : minuscules, sans accents ni apostrophes typographiques. */
const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").toLowerCase();

const anchor = (id: ItemId) => `faq-${id}`;

export default function FAQPage() {
  const { t } = useLanguage();
  const dict = t.faq;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const [openId, setOpenId] = useState<ItemId | null>(FAQ_SECTIONS[0].items[0]);

  // Lien direct vers une question (/faq#faq-rating) : elle s'ouvre
  useEffect(() => {
    const id = window.location.hash.replace('#faq-', '') as ItemId;
    if (id in languages.fr.faq.items) {
      setOpenId(id); // eslint-disable-line react-hooks/set-state-in-effect -- lecture unique de l'URL au montage
      document.getElementById(anchor(id))?.scrollIntoView({ block: 'center' });
    }
  }, []);

  const sections = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    return FAQ_SECTIONS
      .filter((section) => !category || section.category === category)
      .map((section) => ({
        ...section,
        items: section.items.filter((id) => {
          const text = normalize(`${dict.items[id].q} ${plainText(dict.items[id].a)}`);
          return words.every((word) => text.includes(word));
        }),
      }))
      .filter((section) => section.items.length > 0);
  }, [query, category, dict]);

  const chip = (active: boolean) =>
    `rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-vert ${
      active ? 'border-vert bg-vert/10 text-vert' : 'border-white/10 text3 hover:border-white/20 hover:text-white'}`;

  return (
    <main className="w-full max-w-3xl mx-auto px-6 py-16">
      {/* --- EN-TÊTE --- */}
      <header className="relative mb-12 text-center flex flex-col items-center gap-4">
        <div aria-hidden className="pointer-events-none absolute -top-20 left-1/2 -z-10 h-64 w-64 -translate-x-1/2 rounded-full bg-vert/15 blur-[110px]"/>
        <h1 className="text-5xl md:text-6xl font-black tracking-tight text-white">{dict.title}</h1>
        <p className="text3 max-w-xl">{dict.subtitle}</p>
      </header>

      {/* --- RECHERCHE ET CATÉGORIES --- */}
      <div className="mb-12 flex flex-col gap-5">
        <label className="relative block">
          <span className="sr-only">{dict.searchLabel}</span>
          <Search aria-hidden size={18} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-gray-500"/>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={dict.searchPlaceholder}
            className="w-full rounded-full border border-white/10 bg-transparent py-3.5 pl-12 pr-5 text-white placeholder:text-gray-500 outline-none transition-colors focus:border-vert/60"/>
        </label>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" aria-pressed={category === null} onClick={() => setCategory(null)} className={chip(category === null)}>{dict.all}</button>
          {FAQ_SECTIONS.map(({ category: c }) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(category === c ? null : c)} className={chip(category === c)}>
              {dict.categories[c]}
            </button>
          ))}
        </div>
      </div>

      {/* --- QUESTIONS --- */}
      <div className="flex flex-col gap-14">
        {sections.length === 0 && <p role="status" className="text3 text-center">{dict.noResults}</p>}
        {sections.map(({ category: c, icon, items }) => (
          <section key={c} aria-labelledby={`faq-category-${c}`}>
            <h2 id={`faq-category-${c}`} className="mb-4 flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.25em] text-gray-400">
              <span className="text-vert">{icon}</span>{dict.categories[c]}
            </h2>
            <div className="divide-y divide-white/5 border-y border-white/5">
              {items.map((id) => {
                const open = openId === id;
                return (
                  <div key={id} id={anchor(id)} className="scroll-mt-24">
                    <button type="button" id={`${anchor(id)}-question`} aria-expanded={open} aria-controls={`${anchor(id)}-answer`}
                      onClick={() => setOpenId(open ? null : id)}
                      className="group flex w-full cursor-pointer items-center justify-between gap-6 py-5 text-left focus-visible:outline-2 focus-visible:outline-vert">
                      <span className={`font-bold transition-colors ${open ? 'text-white' : 'text-gray-300 group-hover:text-white'}`}>{dict.items[id].q}</span>
                      <ChevronDown aria-hidden size={18} className={`shrink-0 transition-transform duration-300 ${open ? 'rotate-180 text-vert' : 'text-gray-600 group-hover:text-gray-300'}`}/>
                    </button>
                    <div id={`${anchor(id)}-answer`} role="region" aria-labelledby={`${anchor(id)}-question`} aria-hidden={!open} inert={!open}
                      // Hauteur animée par grid-template-rows (0fr -> 1fr) : elle s'adapte au texte, aucune réponse n'est coupée
                      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                      <div className="overflow-hidden">
                        <p className="text3 pb-6 pr-10 leading-relaxed"><RichText text={dict.items[id].a}/></p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {/* --- PIED --- */}
      <footer className="mt-20 flex flex-col items-center gap-4 text-center">
        <p className="text3">{dict.notFound}</p>
        <Link href={FRONT_ROUTES.ABOUT}
          className="inline-flex items-center justify-center rounded-full border border-white/10 px-8 py-3 font-semibold text1 transition-all hover:border-white/20 hover:bg-white/5 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vert">
          {dict.aboutLink}
        </Link>
      </footer>
    </main>
  );
}
