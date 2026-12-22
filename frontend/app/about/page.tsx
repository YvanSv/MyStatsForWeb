"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { BarChart3, Download, Globe2, ListMusic, Medal, Search, Share2, ShieldCheck, Sparkles, Telescope } from "lucide-react";
import { useLanguage } from "../context/languageContext";
import { useAuth } from "../context/authContext";
import { FRONT_ROUTES } from "../constants/routes";
import { TECHNOS } from "../constants/technos";

const ABOUT_STYLES = {
  MAIN: "w-full max-w-5xl mx-auto px-6 py-16 flex flex-col gap-24",
  SECTION_TITLE: "text-sm font-semibold uppercase tracking-[0.25em] text-gray-400 mb-8",
  PRIMARY_LINK: "inline-flex items-center justify-center rounded-full bg-vert px-8 py-3 font-semibold text4 transition-all hover:bg-vert/90 hover:shadow-[0_0_30px_rgba(30,215,96,0.3)] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vert",
  SECONDARY_LINK: "inline-flex items-center justify-center rounded-full border border-white/10 px-8 py-3 font-semibold text1 transition-all hover:border-white/20 hover:bg-white/5 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vert",
  ICON: "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vert/10 text-vert",
};

const STEP_ICONS = { import: <Download size={20}/>, enrich: <Sparkles size={20}/>, explore: <Telescope size={20}/> };

export default function AboutPage() {
  const { t } = useLanguage();
  const { isLoggedIn } = useAuth();
  const dict = t.about;

  // Fonctionnalités, avec la page qui les montre quand elle existe sans paramètre
  const features: { key: keyof typeof dict.features; icon: ReactNode; href?: string }[] = [
    { key: "rankings", icon: <Medal size={20}/>, href: FRONT_ROUTES.MY_RANKINGS },
    { key: "global", icon: <Globe2 size={20}/>, href: FRONT_ROUTES.GLOBAL_TRACKS },
    { key: "dashboard", icon: <BarChart3 size={20}/> },
    { key: "detail", icon: <Search size={20}/> },
    { key: "playlists", icon: <ListMusic size={20}/>, href: FRONT_ROUTES.ACCUEIL },
    { key: "share", icon: <Share2 size={20}/>, href: FRONT_ROUTES.RESUME },
  ];

  return (
    <main className={ABOUT_STYLES.MAIN}>
      {/* --- ACCROCHE --- */}
      <header className="relative text-center flex flex-col items-center gap-6">
        <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 -z-10 h-72 w-72 -translate-x-1/2 rounded-full bg-vert/20 blur-[120px]"/>
        <p className="text-xs font-semibold uppercase tracking-[0.4em] text-vert">{dict.title}</p>
        <h1 className="text-5xl md:text-7xl font-black tracking-tight text-white">{dict.subtitle}</h1>
        <p className="text1 max-w-2xl text-lg leading-relaxed">{dict.intro1}</p>
        <p className="text3 max-w-2xl leading-relaxed">{dict.intro2}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-4">
          {isLoggedIn ? <>
            <Link href={FRONT_ROUTES.MY_RANKINGS} className={ABOUT_STYLES.PRIMARY_LINK}>{dict.ctaRankings}</Link>
            <Link href={FRONT_ROUTES.IMPORT} className={ABOUT_STYLES.SECONDARY_LINK}>{dict.ctaImport}</Link>
          </> : <>
            <Link href={FRONT_ROUTES.AUTH} className={ABOUT_STYLES.PRIMARY_LINK}>{dict.ctaStart}</Link>
            <Link href={FRONT_ROUTES.GLOBAL_TRACKS} className={ABOUT_STYLES.SECONDARY_LINK}>{dict.ctaGlobal}</Link>
          </>}
        </div>
      </header>

      {/* --- COMMENT ÇA MARCHE --- */}
      <section aria-labelledby="about-steps">
        <h2 id="about-steps" className={ABOUT_STYLES.SECTION_TITLE}>{dict.stepsTitle}</h2>
        <ol className="grid gap-10 md:grid-cols-3">
          {(Object.keys(STEP_ICONS) as (keyof typeof STEP_ICONS)[]).map((key, index) => (
            <li key={key} className="relative flex flex-col gap-3">
              <div className="flex items-center gap-4">
                <span className={ABOUT_STYLES.ICON}>{STEP_ICONS[key]}</span>
                <span aria-hidden className="text-5xl font-black tabular-nums text-white/10">{String(index + 1).padStart(2, "0")}</span>
              </div>
              <h3 className="text-xl font-bold text-white">{dict.steps[key].title}</h3>
              <p className="text3 leading-relaxed">{dict.steps[key].text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* --- FONCTIONNALITÉS --- */}
      <section aria-labelledby="about-features">
        <h2 id="about-features" className={ABOUT_STYLES.SECTION_TITLE}>{dict.featuresTitle}</h2>
        <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ key, icon, href }) => {
            const content = <>
              <span className={ABOUT_STYLES.ICON}>{icon}</span>
              <span className="flex flex-col gap-1">
                <span className="font-bold text-white transition-colors group-hover:text-vert">{dict.features[key].title}</span>
                <span className="text3 text-sm leading-relaxed">{dict.features[key].text}</span>
              </span>
            </>;
            return (
              <li key={key}>
                {href
                  ? <Link href={href} className="group flex gap-4 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-vert">{content}</Link>
                  : <div className="flex gap-4">{content}</div>}
              </li>
            );
          })}
        </ul>
      </section>

      {/* --- LA NOTE --- */}
      <section aria-labelledby="about-rating" className="grid gap-10 md:grid-cols-2 md:items-center">
        <div>
          <h2 id="about-rating" className={ABOUT_STYLES.SECTION_TITLE}>{dict.ratingTitle}</h2>
          <p className="text1 text-lg leading-relaxed mb-4">{dict.ratingIntro}</p>
          <p className="text3 leading-relaxed">{dict.ratingText}</p>
        </div>
        <figure aria-label={dict.ratingTitle} className="flex flex-wrap items-center justify-center gap-x-3 gap-y-4 border-l-2 border-vert/40 py-6 pl-6 font-mono text-lg md:text-xl">
          <span className="text-white/40">(</span>
          <span className="text-blue-400">log <span className="text-sm text3 font-sans">{dict.ratingMinutes}</span></span>
          <span className="text-white/40">+</span>
          <span className="text-purple-400">log <span className="text-sm text3 font-sans">{dict.ratingStreams}</span></span>
          <span className="text-white/40">)</span>
          <span className="text-white/40">×</span>
          <span className="text-vert">{dict.ratingEngagement}</span>
        </figure>
      </section>

      {/* --- CONFIDENTIALITÉ --- */}
      <section aria-labelledby="about-privacy" className="flex flex-col gap-6 md:flex-row md:items-start md:gap-10">
        <span className={`${ABOUT_STYLES.ICON} h-14 w-14`}><ShieldCheck size={26}/></span>
        <div className="flex flex-col gap-5">
          <h2 id="about-privacy" className="text-2xl font-black text-white">{dict.privacyTitle}</h2>
          <p className="text3 max-w-2xl leading-relaxed">{dict.privacyText}</p>
          <ul className="flex flex-wrap gap-2">
            {Object.values(dict.privacyPerms).map((perm) => (
              <li key={perm} className="rounded-full border border-vert/30 px-4 py-1 text-xs font-semibold text-vert">{perm}</li>
            ))}
          </ul>
          {isLoggedIn && (
            <Link href={FRONT_ROUTES.PROFILE_EDIT} className="w-fit text-sm font-semibold text-vert underline-offset-4 hover:underline">{dict.privacyLink}</Link>
          )}
        </div>
      </section>

      {/* --- LE PROJET --- */}
      <section aria-labelledby="about-stack" className="flex flex-col items-center text-center gap-4">
        <h2 id="about-stack" className={`${ABOUT_STYLES.SECTION_TITLE} mb-0`}>{dict.stackTitle}</h2>
        <p className="text3">{dict.stackText}</p>
        <ul className="flex flex-wrap justify-center gap-2">
          {TECHNOS.map((tech) => (
            <li key={tech} className="text3 text-xs border border-white/10 rounded-full px-4 py-1">{tech}</li>
          ))}
        </ul>
      </section>

      <footer className="flex flex-wrap items-center justify-center gap-6">
        <Link href={FRONT_ROUTES.HELP} className={ABOUT_STYLES.PRIMARY_LINK}>{dict.faqLink}</Link>
        <Link href={FRONT_ROUTES.ACCUEIL} className="text3 hover:underline">{dict.backHome}</Link>
      </footer>
    </main>
  );
}
