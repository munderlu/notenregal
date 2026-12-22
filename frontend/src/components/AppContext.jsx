import { createContext, useState, useEffect, useCallback } from 'react';
import {
    getAllSammlungen,
    getAllSongs,
    getAllSetlisten,
    getAuthStatus,
    setUnauthorizedHandler,
} from '../helper/api';
import {
    listOfflineOperations,
    offlineQueueEvent,
    overlayQueuedSongChanges,
    syncOfflineOperations,
} from '../helper/offlineQueue';

export const AppContext = createContext();

export function AppProvider({ children }) {
    // null = wird gerade geprüft, true = angemeldet, false = abgemeldet
    const [angemeldet, setAngemeldet] = useState(null);
    const [songs, setSongs] = useState([]);
    const [error, setError] = useState(null);
    const [sammlungen, setSammlungen] = useState([]);
    const [setlisten, setSetlisten] = useState([]);
    const [offlineOperations, setOfflineOperations] = useState([]);

    const refreshOfflineOperations = useCallback(async () => {
        try {
            setOfflineOperations(await listOfflineOperations());
        } catch (err) {
            console.error('Offline-Warteschlange konnte nicht gelesen werden:', err);
        }
    }, []);

    // Zentrale 401-Reaktion: wenn eine Anfrage "nicht angemeldet" zurückgibt, abmelden.
    useEffect(() => {
        const abmelden = () => {
            localStorage.removeItem('notenregal:offline-authorized');
            setAngemeldet(false);
        };
        const statusPruefen = async () => {
            try {
                const gueltig = await getAuthStatus();
                if (gueltig) localStorage.setItem('notenregal:offline-authorized', '1');
                else localStorage.removeItem('notenregal:offline-authorized');
                setAngemeldet(gueltig);
            } catch {
                setAngemeldet(localStorage.getItem('notenregal:offline-authorized') === '1');
            }
        };
        setUnauthorizedHandler(abmelden);
        window.addEventListener('notenregal:unauthorized', abmelden);
        window.addEventListener('online', statusPruefen);
        window.addEventListener(offlineQueueEvent, refreshOfflineOperations);
        refreshOfflineOperations();
        statusPruefen();
        return () => {
            setUnauthorizedHandler(null);
            window.removeEventListener('notenregal:unauthorized', abmelden);
            window.removeEventListener('online', statusPruefen);
            window.removeEventListener(offlineQueueEvent, refreshOfflineOperations);
        };
    }, [refreshOfflineOperations]);

    useEffect(() => {
        if (angemeldet !== true || !navigator.onLine) return;
        syncOfflineOperations().then(refreshOfflineOperations);
    }, [angemeldet, refreshOfflineOperations]);

    useEffect(() => {
        if (angemeldet !== true) return;
        const timer = window.setInterval(() => {
            if (navigator.onLine && offlineOperations.some(operation => operation.status === 'pending')) {
                syncOfflineOperations().then(refreshOfflineOperations);
            }
        }, 30000);
        return () => window.clearInterval(timer);
    }, [angemeldet, offlineOperations, refreshOfflineOperations]);

    useEffect(() => {
        if (angemeldet !== true) return;
        const sync = () => syncOfflineOperations().then(refreshOfflineOperations);
        window.addEventListener('online', sync);
        return () => window.removeEventListener('online', sync);
    }, [angemeldet, refreshOfflineOperations]);

    useEffect(() => {
        if (angemeldet !== true) return;
        const queued = () => syncOfflineOperations().then(refreshOfflineOperations);
        window.addEventListener(offlineQueueEvent, queued);
        return () => window.removeEventListener(offlineQueueEvent, queued);
    }, [angemeldet, refreshOfflineOperations]);

    // Daten erst laden, wenn man angemeldet ist.
    useEffect(() => {
        if (angemeldet !== true) {
            setSongs([]);
            setSammlungen([]);
            setSetlisten([]);
            setError(null);
            return;
        }

        const loadData = async () => {
            try {
                const [songsResponse, sammlungenResponse, setlistenResponse] = await Promise.all([
                    getAllSongs(),
                    getAllSammlungen(),
                    getAllSetlisten(),
                ]);

                setSongs(await overlayQueuedSongChanges(songsResponse));
                setSammlungen(sammlungenResponse);
                setSetlisten(setlistenResponse);
                setError(null);
            } catch (err) {
                setError('Daten konnten nicht geladen werden.');
            }
        };

        loadData();
    }, [angemeldet]);

    const value = {
        angemeldet,
        setAngemeldet,
        songs,
        setSongs,
        sammlungen,
        setSammlungen,
        setlisten,
        setSetlisten,
        offlineOperations,
        refreshOfflineOperations,
        error,
        setError,
    };

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
