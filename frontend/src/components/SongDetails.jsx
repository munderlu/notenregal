import { useParams, Link, useNavigate } from "react-router-dom";
import { useState, useEffect, useContext, useCallback } from "react";
import { AppContext } from "./AppContext";
import { getSongDetails, updateSong, deleteSong, isRetryableRequestFailure } from "../helper/api";
import UpdateDialogue from "./UpdateDialogue";
import { songFields } from "./SongList";
import SongSammlungen from "./SongSammlungen";
import SongNoten from "./SongNoten";
import { ChevronLeftIcon } from "./Icons";
import {
    applyQueuedSongChanges,
    listOfflineOperations,
    queueSongRename,
    resolveOfflineId,
} from "../helper/offlineQueue";

async function overlaySongCollections(song, collections) {
    const operations = await listOfflineOperations();
    const memberships = new Set((song.sammlungen ?? []).map(collection => collection.sammlung_id));
    for (const operation of operations
        .filter(item =>
            (item.type === 'addSongCollection' || item.type === 'removeSongCollection') &&
            item.songId === song.song_id
        )
        .sort((a, b) => a.createdAt - b.createdAt)) {
        if (operation.type === 'addSongCollection') memberships.add(operation.collectionId);
        else memberships.delete(operation.collectionId);
    }
    return {
        ...song,
        sammlungen: collections
            .filter(collection => memberships.has(collection.sammlung_id))
            .map(({ sammlung_id, name }) => ({ sammlung_id, name })),
    };
}

export default function SongDetails() {
    const { song_id } = useParams();
    const [song, setSong] = useState({});
    const [error, setError] = useState(null);
    const navigate = useNavigate();

    const { songs, sammlungen, setSongs, offlineOperations } = useContext(AppContext);
    const localSong = typeof song.song_id === 'string' && song.song_id.startsWith('local:');

    const loadSongData = useCallback(async () => {
        if (typeof song_id === 'string' && song_id.startsWith('local:')) {
            try {
                const remoteId = await resolveOfflineId(song_id);
                if (remoteId !== song_id) {
                    navigate(`/songs/${remoteId}`, { replace: true });
                    return;
                }
                const queuedSong = songs.find(item => item.song_id === song_id);
                if (queuedSong) {
                    const updated = await applyQueuedSongChanges(queuedSong);
                    setSong(await overlaySongCollections(updated, sammlungen));
                    setError(null);
                } else {
                    setError('Dieser offline angelegte Song ist nicht mehr verfügbar.');
                }
            } catch {
                setError('Der offline angelegte Song konnte nicht geladen werden.');
            }
            return;
        }
        try {
            const loaded = await applyQueuedSongChanges(await getSongDetails(song_id));
            const loadedSong = await overlaySongCollections(loaded, sammlungen);

            setSong(loadedSong);
            setError(null);
        } catch {
            setError('Diesen Song gibt es nicht (mehr).');
        }
    }, [song_id, songs, sammlungen, navigate]);

    useEffect(() => {
        loadSongData();
    }, [loadSongData, offlineOperations]);

    // Titel/Komponist des aktuellen Songs bearbeiten
    const handleUpdateSong = async (values) => {
        let updatedSong;
        try {
            if (typeof song.song_id === 'string' && song.song_id.startsWith('local:')) {
                throw new TypeError('Song wartet noch auf Synchronisierung.');
            }
            updatedSong = await updateSong(song.song_id, {
                ...values,
                expected_version: song.version ?? 1,
            });
        } catch (err) {
            if (err.status === 409 && err.body?.currentSong) {
                setSong(err.body.currentSong);
                setSongs(prev => prev.map(
                    s => s.song_id === err.body.currentSong.song_id ? err.body.currentSong : s
                ));
            }
            if (!isRetryableRequestFailure(err)) throw err;
            const operation = await queueSongRename(song, values);
            updatedSong = { ...song, ...operation.values, pendingOffline: true };
        }

        setSong(prev => ({ ...prev, ...updatedSong }));
        setSongs(prev => prev.map(
            s => s.song_id === updatedSong.song_id ? updatedSong : s
        ));
    };

    const handleDeleteSong = async () => {
        await deleteSong(song.song_id);

        setSongs(prev => prev.filter(s => s.song_id !== song.song_id));
        navigate('/songs');
    };

    return (
        <article className="detail">
            <Link to="/songs" className="back-link"><ChevronLeftIcon size={16} />Songs</Link>
            {error && <p className="alert" role="alert">{error}</p>}
            {song.title && (
                <>
                    <header className="detail__header">
                        <div className="detail__header-text">
                            <h1 className="detail__title">{song.title}</h1>
                            {song.composer && <p className="detail__subtitle">{song.composer}</p>}
                        </div>
                        <UpdateDialogue
                            fields={songFields}
                            initialValues={{ title: song.title, composer: song.composer }}
                            onSave={handleUpdateSong}
                            title="Song bearbeiten"
                            onDelete={localSong ? undefined : handleDeleteSong}
                            deleteText={{
                                button: 'Song löschen',
                                confirm: 'Song mit allen Noten löschen? Er verschwindet auch aus allen Sammlungen.',
                            }}
                        />
                    </header>

                    <SongNoten song_id={song.song_id} />
                    <SongSammlungen song={song} onChanged={loadSongData} />
                </>
            )}
        </article>
    );
}
