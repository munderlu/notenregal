import { createContext, useState, useEffect } from 'react';
import {
    getAllSammlungen,
    getAllSongs,
    getAllSetlisten,
    getAuthStatus,
    setUnauthorizedHandler,
} from '../helper/api';

export const AppContext = createContext();

export function AppProvider({ children }) {
    // null = wird gerade geprüft, true = angemeldet, false = abgemeldet
    const [angemeldet, setAngemeldet] = useState(null);
    const [songs, setSongs] = useState([]);
    const [error, setError] = useState(null);
    const [sammlungen, setSammlungen] = useState([]);
    const [setlisten, setSetlisten] = useState([]);

    // Zentrale 401-Reaktion: wenn eine Anfrage "nicht angemeldet" zurückgibt, abmelden.
    useEffect(() => {
        setUnauthorizedHandler(() => setAngemeldet(false));
        return () => setUnauthorizedHandler(null);
    }, []);

    // Beim Start einmal beim Backend nachfragen, ob ein gültiges Session-Cookie vorliegt.
    useEffect(() => {
        getAuthStatus()
            .then(setAngemeldet)
            .catch(() => setAngemeldet(false));
    }, []);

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

                setSongs(songsResponse);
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
        error,
        setError,
    };

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
