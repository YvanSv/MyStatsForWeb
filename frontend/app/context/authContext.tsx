"use client";
import React, { createContext, useState, useEffect, useCallback, useContext, useRef } from 'react';
import toast from 'react-hot-toast';
import { setUnauthorizedHandler } from '@/app/services/api';
import { useApi } from '@/app/hooks/useApi';
import { API_ENDPOINTS, FRONT_ROUTES } from '@/app/constants/routes';
import { useRouter } from 'next/navigation';
import { useLanguage } from './languageContext';
import { clearCache } from "@/app/services/cache";

// Structure exacte de ce que renvoie /me
interface ProviderInfo {
  has: boolean;
  email: string | null;
}

interface AuthResponse {
  id: number;
  user_name: string;
  slug: string;
  email: string;
  avatar: string;
  is_logged_in: boolean;
  isAdmin: boolean;
  // Clés = valeurs de MusicProvider côté backend
  providers: {
    SPOTIFY: ProviderInfo;
    APPLE_MUSIC: ProviderInfo;
    MUSICBRAINZ: ProviderInfo;
  };
}

interface AuthContextType {
  user: AuthResponse | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  updateUserProfile: (data: Record<string, unknown>) => Promise<void>;
  loginSpotify: () => void;
  deleteAccount: () => Promise<void>;
  clearAccount: () => Promise<void>;
  isLoggedIn: boolean;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const { request } = useApi();
  const router = useRouter();
  const { t } = useLanguage();
  const userRef = useRef<AuthResponse | null>(null);
  useEffect(() => { userRef.current = user }, [user]);

  // Gestion globale du 401 : si une requête d'un utilisateur connecté est refusée, la session a expiré.
  // On le déconnecte ici ; les pages protégées (ProtectedRoute) le renvoient alors vers /auth.
  useEffect(() => setUnauthorizedHandler((endpoint) => {
    // Ces appels renvoient 401 en fonctionnement normal (mauvais identifiants, pas encore de session)
    const expected = [API_ENDPOINTS.LOGIN, API_ENDPOINTS.REGISTER, API_ENDPOINTS.ME, API_ENDPOINTS.LOGOUT];
    if (expected.some(e => endpoint.startsWith(e))) return;
    if (!userRef.current) return;
    userRef.current = null;
    clearCache();
    setUser(null);
    toast.error(t.api.redirect);
  }), [t]);

  // Fonction pour récupérer les infos de l'utilisateur
  const refreshUser = useCallback(async () => {
    try {
      setLoading(true);
      setUser(await request<AuthResponse>(API_ENDPOINTS.ME));
    } catch {setUser(null)}
    finally {setLoading(false)}
  }, [request]);

  // Vérification au chargement initial de l'application
  useEffect(() => {refreshUser()}, [refreshUser]);

  const login = async (email: string, password: string) => {
    const response = await request<{ user?: AuthResponse }>(API_ENDPOINTS.LOGIN, {
      method: 'POST',
      body: { email, password },
    });
    if (response?.user) setUser(response.user)
    else await refreshUser()
  };

  const register = async (username: string, email: string, password: string) => {
    await request(API_ENDPOINTS.REGISTER, {
      method: 'POST',
      body: { username, email, password },
    });
    // Auto-login après inscription
    await login(email, password);
  };

  // Fonction de déconnexion
  const logout = async () => {
    try {await request(API_ENDPOINTS.LOGOUT, {method: 'POST'})}
    catch (error) {console.error("Logout error:", error)}
    // Les stats gardées dans le navigateur ne doivent pas survivre à la session
    finally {clearCache(); setUser(null); router.push(FRONT_ROUTES.ACCUEIL);}
  };

  const updateUserProfile = async (data: Record<string, unknown>) => {
    await request(API_ENDPOINTS.EDIT_INFOS, {
      method: 'PATCH',
      body: data,
    });
    await refreshUser();
  };

  const loginSpotify = () => {window.location.href = API_ENDPOINTS.SPOTIFY_LOGIN};

  const deleteAccount = async () => {
    try {
      await request(API_ENDPOINTS.DELETE_ACCOUNT, {method: 'DELETE'});
      clearCache();
      setUser(null);
      router.push(FRONT_ROUTES.ACCUEIL);
    } catch (err: unknown) {
      // Si l'erreur est une 401, le compte est probablement déjà supprimé ou la session expirée
      if ((err as { status?: number } | null)?.status === 401) {
        clearCache();
        setUser(null);
        router.push(FRONT_ROUTES.ACCUEIL);
      }
      console.error("Erreur suppression compte:", err);
      throw err;
    }
  };

  const clearAccount = async () => {
    try {
      await request(API_ENDPOINTS.CLEAR_ACCOUNT, {method: 'DELETE'});
      await refreshUser();
    }
    catch (err: unknown) {
      console.error("Erreur nettoyage compte:", err);
      throw err;
    }
  };

  return (
    <AuthContext.Provider value={{ 
      user,
      loading,
      refreshUser,
      login,
      register,
      logout,
      updateUserProfile,
      loginSpotify,
      deleteAccount,
      clearAccount,
      isLoggedIn: !!user
    }}>
      {children}
    </AuthContext.Provider>
  );
}

/** Id de l'utilisateur connecté, ou null (sans lever d'erreur hors du AuthProvider) : sert à ranger le cache par compte */
export const useCurrentUserId = (): number | null => useContext(AuthContext)?.user?.id ?? null;

export const useAuth = () => {
  const { t } = useLanguage();
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error(`useAuth ${t.context.template} AuthProvider`);
  return context;
};