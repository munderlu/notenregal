import { createContext, useState, useEffect } from 'react';
import { getAllSammlungen, getAllSongs, getAllSetlisten } from '../helper/api';

export const AppContext = createContext();

export function AppProvider({ children }) {
    const [songs, setSongs] = useState([]);
    const [error, setError] = useState(null);
    const [sammlungen, setSammlungen] = useState([]);
    const [setlisten, setSetlisten] = useState([]);


    useEffect(() => {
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
            } catch (err) {
                setError('Daten konnten nicht geladen werden.');
            }
        };

        loadData();
    }, []);

    const value = { songs, setSongs, sammlungen, setSammlungen, setlisten, setSetlisten, error, setError };

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
