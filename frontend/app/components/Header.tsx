"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FRONT_ROUTES } from "../constants/routes";
import { BASE_UI } from "../styles/general";
import { useAuth } from "../context/authContext";
import { BadgeQuestionMark, CalendarDays, ChartBar, Disc, Eye, Medal, Mic2, Music2, Settings, ShieldCheck, User } from "lucide-react";
import LibrarySearch from "./LibrarySearch";
import { PrimaryButton, TertiaryButton } from "./Atomic/Buttons";
import { HeaderLogo, MenuButton, MenuButtonDanger, NavButton, PopoverMenu } from "./Atomic/Nav/Navbar";
import { useSpotify } from "../context/currentlyPlayingContext";
import SpotifyLiveCard from "./small_elements/SpotifyLiveCard";
import { useLanguage } from "../context/languageContext";
import { spotifyHref } from "../services/spotifyLink";

// --- ICONS (SVG) ---
const LogoutIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>;
const UploadIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
const EyeIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>

const HEADER_STYLES = {
  // Pastille « live » : lien vers la page Spotify du titre en cours (mêmes classes que TertiaryButton)
  LIVE_LINK: 'block border border-white/10 bg-white/5 rounded-2xl transition-all duration-300 ease-out active:scale-95 cursor-pointer',
  CONTAINER: 'flex justify-between items-center z-50 bg-bg1/60 backdrop-blur-xl px-4 lg:px-6 border-b border-white/10',
  
  NAV_PC: 'hidden md:flex justify-between h-fit font-semibold gap-6 lg:gap-10 2xl:gap-24 3xl:gap-32',  
  NAV_ITEM_WRAPPER: "relative group flex",

  RIGHT_SECTION: `flex justify-end items-center gap-2 lg:gap-4`,
  USER_AVATAR: `text2 ${BASE_UI.common.flexCenter} text-[13px] font-bold w-6 h-6 ${BASE_UI.rounded.badge} bg-vert/20`,
  RIGHT_WRAPPER: "relative group",
  
  MOBILE_OVERLAY: `absolute top-full left-0 w-full bg-bg1 backdrop-blur-xl border-b border-white/10 md:hidden animate-in slide-in-from-top-2`,
  MOBILE_NAV: `flex flex-col p-4 space-y-1 text-center`,
  MOBILE_ITEM: `flex gap-4 justify-center text-[16px] py-4 hover:bg-white/5 transition-colors font-medium text-white font-semibold`,
  MOBILE_ITEM_DANGER: `flex gap-4 justify-center text-[16px] py-4 hover:bg-red-500/10 transition-colors font-semibold text-red-400`
};

export default function Header() {
  const router = useRouter();
  // --- ÉTATS STATIQUES ---
  const { isLoggedIn, user, logout } = useAuth();
  const { t } = useLanguage();
  const dict = t.header;
  const userName = user?.user_name || t.a11y.defaultUsername;
  const { listening, localProgress } = useSpotify();
  const cover = listening.data?.cover_url;
  // --- ÉTATS UI ---
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

  const navigation_menu = [
    { id: 'rankings', label: dict.rankings, path: `${FRONT_ROUTES.MY_RANKINGS}`, icon: <Medal className="w-4 h-4 lg:w-6 lg:h-6"/> },
    { id: 'dashboard', label: dict.dashboard, path: `${FRONT_ROUTES.DASHBOARD}`, icon: <ChartBar className="w-4 h-4 lg:w-6 lg:h-6"/> },
    { id: 'public-profile', label: dict.publicProfile, path: `${FRONT_ROUTES.PROFILE}`, icon: <Eye className="w-4 h-4 lg:w-6 lg:h-6"/> },
    { id: 'help', label: dict.help, path: `${FRONT_ROUTES.HELP}`, icon: <BadgeQuestionMark className="w-4 h-4 lg:w-6 lg:h-6"/> },
  ];

  const sous_menu_ranking = [
    { id: 'tracks', label: dict.tracks, path: `${FRONT_ROUTES.MY_RANKINGS}/tracks`, icon: <Music2 size={18} /> },
    { id: 'albums', label: dict.albums, path: `${FRONT_ROUTES.MY_RANKINGS}/albums`, icon: <Disc size={18} /> },
    { id: 'artists', label: dict.artists, path: `${FRONT_ROUTES.MY_RANKINGS}/artists`, icon: <Mic2 size={18} /> },
  ];

  const sous_menu_compte = [
    { id: 'public-profile', label: dict.publicProfile, path: `${FRONT_ROUTES.PROFILE}`, icon: <EyeIcon /> },
    { id: 'import', label: dict.import, path: `${FRONT_ROUTES.IMPORT}`, icon: <UploadIcon /> },
    { id: 'account', label: dict.myAccount, path: `${FRONT_ROUTES.ACCOUNT}`, icon: <User size={18} /> },
  ];

  const dropdown_menu = [
    { id: 'public-profile', label: dict.publicProfile, icon: <EyeIcon/>, path: `${FRONT_ROUTES.PROFILE}` },
    { id: 'dashboard', label: dict.dashboard, icon: <ChartBar size={18}/>, path: `${FRONT_ROUTES.DASHBOARD}` },
    { id: 'import', label: dict.import, icon: <UploadIcon/>, path: FRONT_ROUTES.IMPORT },
    { id: 'account', label: dict.myAccount, icon: <User size={18}/>, path: FRONT_ROUTES.ACCOUNT },
    { id: 'settings', label: dict.settings, icon:<Settings size={18}/>, path: FRONT_ROUTES.SETTINGS},
    { id: 'help', label: dict.help, icon: <BadgeQuestionMark size={18}/>, path: FRONT_ROUTES.HELP},
    // Visible uniquement par les administrateurs (les routes /admin restent protégées côté serveur)
    ...(user?.isAdmin === true ? [{ id: 'admin', label: dict.admin, icon: <ShieldCheck size={18}/>, path: FRONT_ROUTES.ADMIN }] : []),
  ];

  const navigate = (path: string) => {
    router.push(path);
    setIsMobileNavOpen(false);
  };
  const closeMobileNav = () => setIsMobileNavOpen(false);

  return (
    <header className={HEADER_STYLES.CONTAINER}>
      <HeaderLogo onClick={() => navigate(FRONT_ROUTES.ACCUEIL)}/>
      {/* Navigation PC */}
      <nav className={HEADER_STYLES.NAV_PC}>
        {navigation_menu.map((item) => {
          const isRankings = item.id === "rankings";
          const isProfile = item.id === "public-profile";

          if (isRankings || isProfile) {
            const subMenu = isRankings ? sous_menu_ranking : sous_menu_compte;
            return (
              <div key={item.id} className={HEADER_STYLES.NAV_ITEM_WRAPPER}>
                <NavButton href={item.path} onClick={closeMobileNav}>
                  {item.icon} {item.label}
                </NavButton>

                <PopoverMenu>
                  {subMenu.map(v => (
                    <MenuButton key={v.id} href={v.path} onClick={closeMobileNav} additional="text3">
                      {v.icon} {v.label}
                    </MenuButton>
                  ))}
                </PopoverMenu>
              </div>
            );
          }

          return (
            <NavButton key={item.id} href={item.path} onClick={closeMobileNav}>
              {item.icon} {item.label}
            </NavButton>
          );
        })}
      </nav>

      {/* DROITE : Toggles + Profil + Burger */}
      <div className={HEADER_STYLES.RIGHT_SECTION}>
        {isLoggedIn && <>
          <Link href={FRONT_ROUTES.MY_JOURNAL} title={t.explore.journal} aria-label={t.explore.journal}
            className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 hover:border-vert/50 focus-visible:outline-2 focus-visible:outline-vert">
            <CalendarDays size={17} aria-hidden="true" />
          </Link>
          <LibrarySearch />
        </>}
        {isLoggedIn && listening.data !== null && (
          <div className={`${HEADER_STYLES.RIGHT_WRAPPER} pt-2`}>
            <a
              href={spotifyHref(listening.data?.spotify_url)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t.a11y.openInSpotify}
              className={HEADER_STYLES.LIVE_LINK}
            >
              <div className="relative flex-shrink-0">
                {cover ? (
                  <img src={cover} alt={listening.data?.title ?? ""} className="w-10 h-10 rounded-xl"/>
                ) : (
                  <div role="img" aria-label={listening.data?.title ?? ""} className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center">
                    <Music2 size={18} aria-hidden="true"/>
                  </div>
                )}
                <div className={`shadow-lg object-cover absolute -top-1.5 -left-1.5 bg-green-500 text-[8px] px-1 font-black py-0.5 rounded-full text-black uppercase tracking-tighter shadow-xl`}>
                  {dict.live}
                </div>
              </div>
            </a>

            <div className="transition-all rounded-2xl shadow-2xl opacity-0 duration-200 absolute top-full left-1/2 -translate-x-1/2 z-50 overflow-hidden whitespace-nowrap invisible group-hover:opacity-100 group-hover:visible bg-bg1">
              <SpotifyLiveCard isListening={listening.is_listening} data={listening.data} currentProgress={localProgress} size='xs'/>
            </div>
          </div>
        )}

        {/* Profil Section */}
        {isLoggedIn ? (
          <div className={HEADER_STYLES.RIGHT_WRAPPER}>
            <TertiaryButton onClick={() => navigate(FRONT_ROUTES.ACCOUNT)} additional="text1 flex items-center gap-2 md:gap-3 bg-bg2/10 px-2 lg:px-3 py-1.5 text-sm font-medium md:hover:border-vert">
              {user?.avatar ? (
                <img src={user.avatar} className={HEADER_STYLES.USER_AVATAR} alt={t.a11y.avatarPreview}/>
              ) : (
                <span className={HEADER_STYLES.USER_AVATAR} aria-hidden="true">{userName.charAt(0).toUpperCase()}</span>
              )}
              <span className="hidden lg:block max-w-[80px] truncate">{userName}</span>
            </TertiaryButton>

            <PopoverMenu additional="-ml-4">
              {dropdown_menu.map(v => (
                <Fragment key={v.id}>
                  {(v.id === "account" || v.id === "admin") && <hr className="mx-2 border-0 border-t border-white/10" />}
                  <MenuButton href={v.path} onClick={closeMobileNav}
                    additional={`transition-all duration-300 ease-out text1`}
                  >{v.icon}{v.label}</MenuButton>
                </Fragment>
              ))}
              <div className="h-[1px] bg-white/5 mx-2"/>
              <MenuButtonDanger onClick={() => logout()}
                additional={`transition-all duration-300 ease-out`}
              ><LogoutIcon/> {dict.logout}</MenuButtonDanger>
            </PopoverMenu>
          </div>
        ) : (
          <PrimaryButton onClick={() => navigate(FRONT_ROUTES.AUTH)} additional="text-[13px] font-bold px-5 py-2">
            {dict.login}
          </PrimaryButton>
        )}

        {/* BURGER BUTTON MOBILE */}
        <button className="md:hidden p-1" onClick={() => setIsMobileNavOpen(!isMobileNavOpen)}
          aria-label={dict.menu} aria-expanded={isMobileNavOpen}
        >
          <div className="space-y-1.5">
            <div className={`w-6 h-0.5 bg-white transition-all ${isMobileNavOpen ? 'rotate-45 translate-y-2' : ''}`} />
            <div className={`w-6 h-0.5 bg-white ${isMobileNavOpen ? 'opacity-0' : ''}`} />
            <div className={`w-6 h-0.5 bg-white transition-all ${isMobileNavOpen ? '-rotate-45 -translate-y-2' : ''}`} />
          </div>
        </button>
      </div>

      {/* MOBILE NAV OVERLAY */}
      {isMobileNavOpen && (
        <div className={HEADER_STYLES.MOBILE_OVERLAY}>
          <nav className={HEADER_STYLES.MOBILE_NAV}>
            {navigation_menu.map(item => 
              <Link key={item.id} href={item.path} className={HEADER_STYLES.MOBILE_ITEM} onClick={closeMobileNav}>
                {item.icon} {item.label}
              </Link>
            )}
            {isLoggedIn ? (
              <>
                <Link href={FRONT_ROUTES.ACCOUNT} className={HEADER_STYLES.MOBILE_ITEM} onClick={closeMobileNav}>
                  <User className="w-4 h-4 lg:w-6 lg:h-6"/> {dict.myAccount}
                </Link>
                {user?.isAdmin === true && (
                  <Link href={FRONT_ROUTES.ADMIN} className={HEADER_STYLES.MOBILE_ITEM} onClick={closeMobileNav}>
                    <ShieldCheck className="w-4 h-4 lg:w-6 lg:h-6"/> {dict.admin}
                  </Link>
                )}
                <button className={HEADER_STYLES.MOBILE_ITEM_DANGER} onClick={() => { closeMobileNav(); logout(); }}>
                  <LogoutIcon/> {dict.logout}
                </button>
              </>
            ) : (
              <Link href={FRONT_ROUTES.AUTH} className={HEADER_STYLES.MOBILE_ITEM} onClick={closeMobileNav}>
                {dict.login}
              </Link>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
