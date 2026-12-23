"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle, BadgeQuestionMark, BookOpen, CalendarDays, ChartBar, ChartNoAxesCombined, ChevronDown, Disc, Eye, GitMerge,
  Globe, Info, LayoutGrid, LogOut, Mic2, Music2, PencilLine, PlusCircle, Settings, Share2, ShieldCheck, Sparkles, Upload, User,
} from "lucide-react";
import { FRONT_ROUTES } from "../constants/routes";
import { useAuth } from "../context/authContext";
import LibrarySearch from "./LibrarySearch";
import { PrimaryButton } from "./Atomic/Buttons";
import { HeaderLogo } from "./Atomic/Nav/Navbar";
import { useSpotify } from "../context/currentlyPlayingContext";
import SpotifyLiveCard from "./small_elements/SpotifyLiveCard";
import { useLanguage } from "../context/languageContext";
import { spotifyHref } from "../services/spotifyLink";

type NavItem = { id: string; title: string; desc?: string; path: string; icon: ReactNode; exact?: boolean };
type NavGroup = { id: string; label: string; icon: ReactNode; items: NavItem[]; columns?: 1 | 2 };

const ICON = 18;
const HEADER_STYLES = {
  CONTAINER: "relative z-50 flex h-16 items-center justify-between gap-4 border-b border-white/10 bg-bg1/70 px-4 backdrop-blur-xl lg:h-20 lg:px-6",
  // Déclencheur d'un menu : même pastille arrondie pour tous, verte quand une de ses pages est ouverte
  TRIGGER: "flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold outline-none transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-vert xl:px-4 xl:text-base",
  ROUND_BUTTON: "grid size-9 shrink-0 place-items-center rounded-full border border-white/10 hover:border-vert/50 focus-visible:outline-2 focus-visible:outline-vert",
  PANEL: "rounded-2xl border border-white/10 bg-bg2 p-2 shadow-2xl",
  ITEM: "flex items-start gap-3 rounded-xl p-3 outline-none transition-colors hover:bg-white/5 focus-visible:bg-white/5 focus-visible:ring-2 focus-visible:ring-vert",
  ITEM_ICON: "grid size-9 shrink-0 place-items-center rounded-lg bg-white/5 text-vert",
  ROW: "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm outline-none transition-colors hover:bg-white/5 hover:text-vert focus-visible:bg-white/5 focus-visible:ring-2 focus-visible:ring-vert",
  LIVE_LINK: "block rounded-2xl border border-white/10 bg-white/5 transition-all duration-300 ease-out active:scale-95",
  AVATAR: "grid size-7 shrink-0 place-items-center rounded-full bg-vert/20 text-[13px] font-bold text-vert object-cover",
  SECTION_LABEL: "px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-gray-500",
};

const isActive = (pathname: string, item: NavItem) =>
  item.exact ? pathname === item.path : pathname === item.path || pathname.startsWith(`${item.path}/`);

/** Ferme le menu ouvert au clic à l'extérieur et avec Échap */
function useDismiss(open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    const onPointer = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) close(); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, ref, close]);
}

/** Menu déroulant du header : s'ouvre au survol, au clic et au clavier ; chaque page a une icône et une description */
function NavMenu({ group, pathname }: { group: NavGroup; pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Ouvert par le survol : le clic qui suit (souris) ne doit pas le refermer aussitôt
  const openedByHover = useRef(false);
  const close = () => { openedByHover.current = false; setOpen(false); };
  useDismiss(open, ref, close);
  const onEnter = () => { if (!open) openedByHover.current = true; setOpen(true); };
  const onClick = () => {
    if (openedByHover.current) openedByHover.current = false;
    else setOpen((value) => !value);
  };
  const active = group.items.some((item) => isActive(pathname, item));

  return (
    <div ref={ref} className="relative" onMouseEnter={onEnter} onMouseLeave={close}
      onBlur={(event) => { if (!ref.current?.contains(event.relatedTarget as Node)) close(); }}>
      <button type="button" aria-expanded={open} aria-controls={`menu-${group.id}`} onClick={onClick}
        className={`${HEADER_STYLES.TRIGGER} ${active ? "text-vert" : "text-gray-200"}`}>
        {group.icon}{group.label}
        <ChevronDown size={15} aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {/* pt-3 : pont invisible entre le bouton et le panneau, pour ne pas le refermer en descendant la souris */}
      <div id={`menu-${group.id}`} hidden={!open} className="absolute top-full left-1/2 z-50 -translate-x-1/2 pt-3">
        <ul className={`${HEADER_STYLES.PANEL} grid gap-1 ${group.columns === 2 ? "w-[36rem] grid-cols-2" : "w-80"}`}>
          {group.items.map((item) => {
            const current = isActive(pathname, item);
            return (
              <li key={item.id}>
                <Link href={item.path} onClick={close} aria-current={current ? "page" : undefined} className={HEADER_STYLES.ITEM}>
                  <span aria-hidden="true" className={`${HEADER_STYLES.ITEM_ICON} ${current ? "bg-vert/15" : ""}`}>{item.icon}</span>
                  <span className="min-w-0">
                    <span className={`block text-sm font-semibold ${current ? "text-vert" : "text-white"}`}>{item.title}</span>
                    {item.desc && <span className="mt-0.5 block text-xs leading-snug text-gray-400">{item.desc}</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export default function Header() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const { isLoggedIn, user, logout } = useAuth();
  const { t } = useLanguage();
  const dict = t.header;
  const items = dict.items;
  const userName = user?.user_name || t.a11y.defaultUsername;
  const { listening, localProgress } = useSpotify();
  const cover = listening.data?.cover_url;
  const isAdmin = user?.isAdmin === true;
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const closeUserMenu = () => setIsUserMenuOpen(false);
  useDismiss(isUserMenuOpen, userMenuRef, closeUserMenu);

  const item = (id: keyof typeof items, path: string, icon: ReactNode, exact = false): NavItem =>
    ({ id, title: items[id].title, desc: items[id].desc, path, icon, exact });

  // Toutes les pages du site sont accessibles depuis ces menus (les pages de détail s'ouvrent depuis les listes)
  const groups: NavGroup[] = [
    ...(isLoggedIn ? [{
      id: "my-stats", label: dict.myStats, icon: <ChartBar size={ICON} aria-hidden="true" />, columns: 2 as const,
      items: [
        // Rangées ligne par ligne sur 2 colonnes : à droite titres, albums, artistes ; à gauche le reste
        item("overview", FRONT_ROUTES.MY_RANKINGS, <LayoutGrid size={ICON} />, true),
        item("tracks", FRONT_ROUTES.MY_TRACKS, <Music2 size={ICON} />),
        item("journal", FRONT_ROUTES.MY_JOURNAL, <CalendarDays size={ICON} />),
        item("albums", FRONT_ROUTES.MY_ALBUMS, <Disc size={ICON} />),
        item("dashboard", FRONT_ROUTES.DASHBOARD, <ChartBar size={ICON} />),
        item("artists", FRONT_ROUTES.MY_ARTISTS, <Mic2 size={ICON} />),
        item("compare", FRONT_ROUTES.MY_COMPARE, <ChartNoAxesCombined size={ICON} />),
      ],
    }] : []),
    {
      id: "global", label: dict.global, icon: <Globe size={ICON} aria-hidden="true" />,
      items: [
        item("globalTracks", FRONT_ROUTES.GLOBAL_TRACKS, <Music2 size={ICON} />),
        item("globalAlbums", FRONT_ROUTES.GLOBAL_ALBUMS, <Disc size={ICON} />),
        item("globalArtists", FRONT_ROUTES.GLOBAL_ARTISTS, <Mic2 size={ICON} />),
      ],
    },
    ...(isLoggedIn ? [{
      id: "share", label: dict.share, icon: <Share2 size={ICON} aria-hidden="true" />,
      items: [
        item("profile", FRONT_ROUTES.PROFILE, <Eye size={ICON} />),
        item("profileEdit", FRONT_ROUTES.PROFILE_EDIT, <PencilLine size={ICON} />),
        item("resume", FRONT_ROUTES.RESUME, <Sparkles size={ICON} />),
      ],
    }] : []),
    {
      id: "help", label: dict.help, icon: <BadgeQuestionMark size={ICON} aria-hidden="true" />,
      items: [
        item("faq", FRONT_ROUTES.HELP, <BookOpen size={ICON} />),
        item("about", FRONT_ROUTES.ABOUT, <Info size={ICON} />),
      ],
    },
  ];
  // « Mon profil public » ne doit pas s'allumer sur la modification du profil ni sur le dashboard (/profile/…)
  const shareGroup = groups.find((group) => group.id === "share");
  if (shareGroup && (pathname.startsWith(FRONT_ROUTES.PROFILE_EDIT) || pathname.startsWith(FRONT_ROUTES.DASHBOARD))) {
    shareGroup.items[0] = { ...shareGroup.items[0], exact: true };
  }

  const accountItems = [
    { id: "account", label: dict.myAccount, path: FRONT_ROUTES.ACCOUNT, icon: <User size={ICON} aria-hidden="true" /> },
    { id: "import", label: dict.import, path: FRONT_ROUTES.IMPORT, icon: <Upload size={ICON} aria-hidden="true" /> },
    { id: "settings", label: dict.settings, path: FRONT_ROUTES.SETTINGS, icon: <Settings size={ICON} aria-hidden="true" /> },
  ];
  // Visibles uniquement par les administrateurs (les routes /admin restent protégées côté serveur)
  const adminItems = isAdmin ? [
    { id: "admin", label: dict.admin, path: FRONT_ROUTES.ADMIN, icon: <ShieldCheck size={ICON} aria-hidden="true" /> },
    { id: "admin-conflicts", label: t.admin.home.conflicts.title, path: FRONT_ROUTES.ADMIN_CONFLICTS, icon: <AlertTriangle size={ICON} aria-hidden="true" /> },
    { id: "admin-create", label: t.admin.home.createRequests.title, path: FRONT_ROUTES.ADMIN_CREATE_REQUESTS, icon: <PlusCircle size={ICON} aria-hidden="true" /> },
    { id: "admin-merge", label: t.admin.home.mergeRequests.title, path: FRONT_ROUTES.ADMIN_MERGE_REQUESTS, icon: <GitMerge size={ICON} aria-hidden="true" /> },
  ] : [];

  const closeMobileNav = () => setIsMobileNavOpen(false);
  const navigate = (path: string) => {
    router.push(path);
    closeMobileNav();
  };
  const avatar = user?.avatar
    ? <img src={user.avatar} className={HEADER_STYLES.AVATAR} alt={t.a11y.avatarPreview} />
    : <span className={HEADER_STYLES.AVATAR} aria-hidden="true">{userName.charAt(0).toUpperCase()}</span>;

  return (
    <header className={HEADER_STYLES.CONTAINER}>
      <HeaderLogo onClick={() => navigate(FRONT_ROUTES.ACCUEIL)} />

      {/* Navigation grand écran : un menu par grande partie du site */}
      <nav aria-label={dict.menu} className="hidden flex-1 items-center justify-center gap-1 lg:flex xl:gap-2">
        {groups.map((group) => <NavMenu key={group.id} group={group} pathname={pathname} />)}
      </nav>

      <div className="flex items-center justify-end gap-2 lg:gap-3">
        {isLoggedIn && <LibrarySearch />}
        {isLoggedIn && listening.data !== null && (
          <div className="group relative hidden sm:block">
            <a href={spotifyHref(listening.data?.spotify_url)} target="_blank" rel="noopener noreferrer"
              aria-label={t.a11y.openInSpotify} className={HEADER_STYLES.LIVE_LINK}>
              <div className="relative flex-shrink-0">
                {cover ? (
                  <img src={cover} alt={listening.data?.title ?? ""} className="h-10 w-10 rounded-xl" />
                ) : (
                  <div role="img" aria-label={listening.data?.title ?? ""} className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
                    <Music2 size={18} aria-hidden="true" />
                  </div>
                )}
                <div className="absolute -top-1.5 -left-1.5 rounded-full bg-green-500 px-1 py-0.5 text-[8px] font-black uppercase tracking-tighter text-black shadow-xl">
                  {dict.live}
                </div>
              </div>
            </a>
            <div className="invisible absolute top-full left-1/2 z-50 -translate-x-1/2 overflow-hidden whitespace-nowrap rounded-2xl bg-bg1 opacity-0 shadow-2xl transition-all duration-200 group-hover:visible group-hover:opacity-100">
              <SpotifyLiveCard isListening={listening.is_listening} data={listening.data} currentProgress={localProgress} size="xs" />
            </div>
          </div>
        )}

        {isLoggedIn ? (
          <div ref={userMenuRef} className="relative hidden lg:block">
            <button type="button" onClick={() => setIsUserMenuOpen((value) => !value)} aria-expanded={isUserMenuOpen} aria-controls="menu-user"
              className="flex items-center gap-2 rounded-full border border-white/10 py-1 pr-3 pl-1 text-sm font-medium transition-colors hover:border-vert/50 focus-visible:outline-2 focus-visible:outline-vert">
              {avatar}
              <span className="max-w-[8rem] truncate">{userName}</span>
              <ChevronDown size={15} aria-hidden="true" className={`transition-transform ${isUserMenuOpen ? "rotate-180" : ""}`} />
            </button>
            <div id="menu-user" hidden={!isUserMenuOpen} className="absolute top-full right-0 z-50 pt-3">
              <div className={`${HEADER_STYLES.PANEL} w-64`}>
                <Link href={FRONT_ROUTES.PROFILE} onClick={closeUserMenu} className="flex items-center gap-3 rounded-xl p-3 hover:bg-white/5">
                  {avatar}
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{userName}</span>
                    <span className="block text-xs text-gray-400">{dict.viewProfile}</span>
                  </span>
                </Link>
                <hr className="mx-2 my-1 border-0 border-t border-white/10" />
                {accountItems.map((entry) => (
                  <Link key={entry.id} href={entry.path} onClick={closeUserMenu} className={HEADER_STYLES.ROW}>{entry.icon}{entry.label}</Link>
                ))}
                {adminItems.length > 0 && <>
                  <p className={HEADER_STYLES.SECTION_LABEL}>{dict.admin}</p>
                  {adminItems.map((entry) => (
                    <Link key={entry.id} href={entry.path} onClick={closeUserMenu} className={HEADER_STYLES.ROW}>{entry.icon}{entry.label}</Link>
                  ))}
                </>}
                <hr className="mx-2 my-1 border-0 border-t border-white/10" />
                <button type="button" onClick={() => { closeUserMenu(); logout(); }}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-red-400 hover:bg-red-500/10">
                  <LogOut size={ICON} aria-hidden="true" />{dict.logout}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <PrimaryButton onClick={() => navigate(FRONT_ROUTES.AUTH)} additional="text-[13px] font-bold px-5 py-2">
            {dict.login}
          </PrimaryButton>
        )}

        {/* Bouton du menu mobile */}
        <button type="button" className={`${HEADER_STYLES.ROUND_BUTTON} lg:hidden`} onClick={() => setIsMobileNavOpen(!isMobileNavOpen)}
          aria-label={dict.menu} aria-expanded={isMobileNavOpen} aria-controls="menu-mobile">
          <span className="space-y-1" aria-hidden="true">
            <span className={`block h-0.5 w-4 bg-white transition-all ${isMobileNavOpen ? "translate-y-1.5 rotate-45" : ""}`} />
            <span className={`block h-0.5 w-4 bg-white ${isMobileNavOpen ? "opacity-0" : ""}`} />
            <span className={`block h-0.5 w-4 bg-white transition-all ${isMobileNavOpen ? "-translate-y-1.5 -rotate-45" : ""}`} />
          </span>
        </button>
      </div>

      {/* Menu mobile : toutes les pages, rangées par partie */}
      {isMobileNavOpen && (
        <div id="menu-mobile" className="absolute top-full left-0 max-h-[calc(100dvh-4rem)] w-full overflow-y-auto border-b border-white/10 bg-bg1 lg:hidden">
          <nav aria-label={dict.menu} className="mx-auto flex max-w-2xl flex-col gap-2 p-4">
            {groups.map((group) => (
              <section key={group.id} aria-label={group.label}>
                <p className={HEADER_STYLES.SECTION_LABEL}>{group.label}</p>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {group.items.map((entry) => (
                    <li key={entry.id}>
                      <Link href={entry.path} onClick={closeMobileNav} aria-current={isActive(pathname, entry) ? "page" : undefined}
                        className={`${HEADER_STYLES.ROW} ${isActive(pathname, entry) ? "text-vert" : ""}`}>
                        <span aria-hidden="true" className="text-vert">{entry.icon}</span>{entry.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {isLoggedIn ? (
              <section aria-label={dict.myAccount}>
                <p className={HEADER_STYLES.SECTION_LABEL}>{userName}</p>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {[...accountItems, ...adminItems].map((entry) => (
                    <li key={entry.id}>
                      <Link href={entry.path} onClick={closeMobileNav} className={HEADER_STYLES.ROW}>{entry.icon}{entry.label}</Link>
                    </li>
                  ))}
                  <li>
                    <button type="button" onClick={() => { closeMobileNav(); logout(); }}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-red-400 hover:bg-red-500/10">
                      <LogOut size={ICON} aria-hidden="true" />{dict.logout}
                    </button>
                  </li>
                </ul>
              </section>
            ) : (
              <Link href={FRONT_ROUTES.AUTH} onClick={closeMobileNav} className={HEADER_STYLES.ROW}>
                <User size={ICON} aria-hidden="true" />{dict.login}
              </Link>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
