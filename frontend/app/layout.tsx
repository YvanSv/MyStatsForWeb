import { SITE_URL } from "./constants/app";
import type { Metadata } from "next";
import { languages } from "./constants/locales/lang";
import { getServerLanguage } from "./services/serverLanguage";
import { Jost } from "next/font/google";
import "./globals.css";
import { ViewModeProvider } from "./context/viewModeContext";
import { ShowFiltersProvider } from "./context/showFiltersContext";
import { AuthProvider } from "./context/authContext";
import Header from "./components/Header";
import Footer from "./components/Footer";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Toaster } from "react-hot-toast";
import { SpotifyProvider } from "./context/currentlyPlayingContext";
import { LanguageProvider } from "./context/languageContext";
import PageViewTracker from "./components/analytics/PageViewTracker";

const jost = Jost({ 
  subsets: ["latin"],
  weight: ["400", "600", "700", "900"],
  variable: "--font-jost",
});

export async function generateMetadata(): Promise<Metadata> {
  // La langue choisie dans l'application est côté navigateur : le serveur se fie à Accept-Language
  const m = languages[await getServerLanguage()].meta;
  return {
    title: m.siteTitle,
    description: m.siteDescription,
    openGraph: {
      title: m.siteTitle,
      description: m.siteDescription,
      url: `${SITE_URL}/`,
      siteName: "MyStats",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
    },
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <LanguageProvider>  
          <ViewModeProvider>
            <ShowFiltersProvider>
              <AuthProvider>
                <SpotifyProvider>
                  <div className={`${jost.variable} app-shell flex flex-col overflow-hidden text1`}>
                    <Header/>

                    {/* relative : les éléments en position absolue (dont les textes sr-only) restent dans la zone qui défile,
                        sinon ils rallongent la page entière et une seconde barre de défilement apparaît */}
                    <div className="relative flex-1 overflow-y-auto">
                      <div className="flex flex-col min-h-full">
                        {/* Chaque page fournit son propre <main> : pas de landmark imbriqué */}
                        <div className="flex-1 flex flex-col">
                          {children}
                        </div>
                        <Footer />
                      </div>
                    </div>
                  </div>
                  <Toaster position="bottom-right" reverseOrder={false}/>
                  <SpeedInsights/>
                  <PageViewTracker/>
                </SpotifyProvider>
              </AuthProvider>
            </ShowFiltersProvider>
          </ViewModeProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}