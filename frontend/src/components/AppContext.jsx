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
    mergeQueuedCollections,
    mergeQueuedSetlists,
    offlineQueueEvent,
    overlayQueuedCollections,
    overlayQueuedSetlists,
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
    const [offlineQueueError, setOfflineQueueError] = useState(null);

    const refreshOfflineOperations = useCallback(async () => {
        try {
            const operations = await listOfflineOperations();
            setOfflineOperations(operations);
            setOfflineQueueError(null);
            setSongs(current => [
                ...current.filter(song => !(typeof song.song_id === 'string' && song.song_id.startsWith('local:'))),
                ...operations
                    .filter(operation => operation.type === 'createSong')
                    .map(operation => {
                        const rename = operations
                            .filter(item => item.type === 'rename' && item.songId === operation.localSongId)
                            .sort((a, b) => b.createdAt - a.createdAt)[0];
                        return {
                            song_id: operation.localSongId,
                            ...operation.values,
                            ...(rename?.values ?? {}),
                            version: 1,
                            sammlungen: [],
                            pendingOffline: true,
                        };
                    }),
            ]);
            setSammlungen(current => mergeQueuedCollections([
                ...current.filter(collection =>
                    !(typeof collection.sammlung_id === 'string' && collection.sammlung_id.startsWith('local:'))
                ),
            ], operations));
            setSetlisten(current => mergeQueuedSetlists([
                ...current.filter(setlist =>
                    !(typeof setlist.setlist_id === 'string' && setlist.setlist_id.startsWith('local:'))
                ),
            ], operations));
        } catch (err) {
            console.error('Offline-Warteschlange konnte nicht gelesen werden:', err);
            setOfflineQueueError('Die Offline-Warteschlange konnte nicht gelesen werden. Gespeicherte Änderungen sind möglicherweise nicht sichtbar.');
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

    const synchronizeAndRefresh = useCallback(async () => {
        await syncOfflineOperations();
        await refreshOfflineOperations();
        try {
            const [serverSongs, serverCollections, serverSetlists] = await Promise.all([
                getAllSongs(),
                getAllSammlungen(),
                getAllSetlisten(),
            ]);
            setSongs(await overlayQueuedSongChanges(serverSongs));
            setSammlungen(await overlayQueuedCollections(serverCollections));
            setSetlisten(await overlayQueuedSetlists(serverSetlists));
        } catch {
            // Offline-Änderungen bleiben lokal sichtbar; reguläre Datenfehler werden separat angezeigt.
        }
    }, [refreshOfflineOperations]);

    useEffect(() => {
        if (angemeldet !== true || !navigator.onLine) return;
        synchronizeAndRefresh();
    }, [angemeldet, synchronizeAndRefresh]);

    useEffect(() => {
        if (angemeldet !== true) return;
        const timer = window.setInterval(() => {
            if (navigator.onLine && offlineOperations.some(operation => operation.status === 'pending')) {
                synchronizeAndRefresh();
            }
        }, 30000);
        return () => window.clearInterval(timer);
    }, [angemeldet, offlineOperations, synchronizeAndRefresh]);

    useEffect(() => {
        if (angemeldet !== true) return;
        const sync = () => synchronizeAndRefresh();
        window.addEventListener('online', sync);
        return () => window.removeEventListener('online', sync);
    }, [angemeldet, synchronizeAndRefresh]);

    useEffect(() => {
        if (angemeldet !== true) return;
        const queued = () => synchronizeAndRefresh();
        window.addEventListener(offlineQueueEvent, queued);
        return () => window.removeEventListener(offlineQueueEvent, queued);
    }, [angemeldet, synchronizeAndRefresh]);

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
                setSammlungen(await overlayQueuedCollections(sammlungenResponse));
                setSetlisten(await overlayQueuedSetlists(setlistenResponse));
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
        offlineQueueError,
        error,
        setError,
    };

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
