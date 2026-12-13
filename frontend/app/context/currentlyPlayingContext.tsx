"use client";
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useApi } from '../hooks/useApi';
import { API_ENDPOINTS } from '../constants/routes';
import { CURRENTLY_PLAYING_POLL_MS, PLAYBACK_TICK_MS, REFRESH_AFTER_ACTION_MS, SPOTIFY_ERROR_TOAST_MS } from '../constants/timing';
import toast from 'react-hot-toast';
import { useLanguage } from './languageContext';
import { useAuth } from './authContext';

export interface SpotifyListeningData {
    title: string;
    progress_ms: number;
    duration_ms: number;
    album_name: string;
    artist_name: string;
    cover_url: string;
    spotify_url?: string;
}

interface SpotifyContextType {
    listening: { is_listening: boolean; data: SpotifyListeningData | null };
    localProgress: number;
    isPaused: boolean;
    fetchCurrent: () => Promise<void>;
    pause: () => Promise<void>;
    resume: () => Promise<void>;
    next: () => Promise<void>;
    previous: () => Promise<void>;
}

const SpotifyContext = createContext<SpotifyContextType | undefined>(undefined);

export const SpotifyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { request } = useApi();
    const { isLoggedIn } = useAuth();
    const { t } = useLanguage();
    const [paused, setPaused] = useState(true);
    const [listening, setListening] = useState<{ is_listening: boolean; data: SpotifyListeningData | null }>({
        is_listening: false,
        data: null
    });
    const [localProgress, setLocalProgress] = useState(0);
    const activeRequest = useRef<AbortController | null>(null);
    const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const cancelCurrent = useCallback(() => {
        activeRequest.current?.abort();
        activeRequest.current = null;
    }, []);

    const fetchCurrent = useCallback(async () => {
        if (!isLoggedIn || document.hidden || activeRequest.current) return;
        const controller = new AbortController();
        activeRequest.current = controller;
        try {
            const res = await request<{ is_listening: boolean; data: SpotifyListeningData | null } | null>(
                API_ENDPOINTS.CURRENTLY_PLAYING, { signal: controller.signal },
            );
            if (controller.signal.aborted) return;
            // SI ON REÇOIT DE LA DATA (Lecture ou Pause)
            if (res && res.data) {
                setListening(res);
                setPaused(!res.is_listening);
                setLocalProgress(res.data.progress_ms);
            } 
            // SI SPOTIFY RENVOIE VIDE (Session terminée)
            else if (!res || res.is_listening === false) {
                setListening(prev => ({ ...prev, is_listening: false }));
                setPaused(true);
            }
            // On NE met PAS data à null ici pour garder l'affichage de la dernière track
        } catch (e) {
            if (!controller.signal.aborted) console.error(e);
        } finally {
            if (activeRequest.current === controller) activeRequest.current = null;
        }
    }, [request, isLoggedIn]);

    // Polling API toutes les 15 secondes
    useEffect(() => {
        if (!isLoggedIn) return;
        let apiInterval: ReturnType<typeof setInterval> | undefined;
        const onVisibilityChange = () => {
            clearInterval(apiInterval);
            if (document.hidden) {
                cancelCurrent();
                return;
            }
            void fetchCurrent();
            apiInterval = setInterval(fetchCurrent, CURRENTLY_PLAYING_POLL_MS);
        };
        onVisibilityChange();
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            document.removeEventListener("visibilitychange", onVisibilityChange);
            clearInterval(apiInterval);
            clearTimeout(refreshTimer.current);
            cancelCurrent();
        };
    }, [cancelCurrent, fetchCurrent, isLoggedIn]);

    // Progression fluide (Toutes les secondes)
    const duration = listening.data?.duration_ms ?? 0;
    useEffect(() => {
        if (!listening.is_listening || paused) return;

        const timer = setInterval(() => {
            if (!document.hidden) setLocalProgress(prev => Math.min(prev + PLAYBACK_TICK_MS, duration || Infinity));
        }, PLAYBACK_TICK_MS);

        return () => clearInterval(timer);
    }, [listening.is_listening, listening.data, paused, duration]);

    useEffect(() => {
        if (listening.is_listening && !paused && duration > 0 && localProgress >= duration) {
            void fetchCurrent();
        }
    }, [duration, fetchCurrent, listening.is_listening, localProgress, paused]);

    // Fonction utilitaire pour rafraîchir après une action
    const refreshAfterAction = useCallback(() => {
        cancelCurrent();
        clearTimeout(refreshTimer.current);
        refreshTimer.current = setTimeout(fetchCurrent, REFRESH_AFTER_ACTION_MS);
    }, [cancelCurrent, fetchCurrent]);

    const handleSpotifyError = useCallback((error: unknown) => {
        const { status, response } = (error ?? {}) as { status?: number; response?: { status?: number } };
        const code = status || response?.status;
        if (code === 403) toast.error(t.api.spotifyPremiumRequired, {duration: SPOTIFY_ERROR_TOAST_MS});
        else if (code === 404) toast.error(t.api.spotifyNoDevice);
        else toast.error(t.api.spotifyError);
    }, [t]);

    const pause = useCallback(async () => {
        try {
            await request(API_ENDPOINTS.PAUSE, { method: 'PUT' });
            setListening(prev => ({ ...prev, is_listening: false }));
            setPaused(true);
            refreshAfterAction();
        } catch(e) {handleSpotifyError(e)}
    }, [request, refreshAfterAction, handleSpotifyError]);

    const resume = useCallback(async () => {
        try {
            await request(API_ENDPOINTS.RESUME, { method: 'PUT' });
            setListening(prev => ({ ...prev, is_listening: true }));
            setPaused(false);
            refreshAfterAction();
        } catch(e) {handleSpotifyError(e)}
    }, [request, refreshAfterAction, handleSpotifyError]);

    const next = useCallback(async () => {
        try {
            await request(API_ENDPOINTS.NEXT, { method: 'POST' });
            refreshAfterAction();
        } catch(e) {handleSpotifyError(e)}
    }, [request, refreshAfterAction, handleSpotifyError]);

    const previous = useCallback(async () => {
        try {
            await request(API_ENDPOINTS.PREVIOUS, { method: 'POST' });
            refreshAfterAction();
        } catch(e) {handleSpotifyError(e)}
    }, [request, refreshAfterAction, handleSpotifyError]);

    return (
        <SpotifyContext.Provider value={{
            listening,
            localProgress,
            isPaused:paused,
            fetchCurrent,
            pause,
            resume,
            next,
            previous
        }}>{children}</SpotifyContext.Provider>
    );
};

export const useSpotify = () => {
  const { t } = useLanguage();
    const context = useContext(SpotifyContext);
    if (!context) throw new Error(`useSpotify ${t.context.template} SpotifyProvider`);
    return context;
};
