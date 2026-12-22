import { useParams, Link, useNavigate } from "react-router-dom";
import { useState, useEffect, useContext } from "react";
import { AppContext } from "./AppContext";
import {
    getSammlungDetails, updateSammlung, deleteSammlung,
    addSong, addSongToSammlung, deleteSongFromSammlung, isRetryableRequestFailure,
} from "../helper/api";
import { einbandFarbe } from "../helper/einband";
import UpdateDialogue from "./UpdateDialogue";
import { ChevronLeftIcon, CloseIcon } from "./Icons";
import UpdateZuordnung from "./UpdateZuordnung";
import SearchField from "./SearchField";
import { filterSongs } from "./SongList";
import { sammlungFields } from "./SammlungenList";
import {
    listOfflineOperations,
    offlineQueueEvent,
    queueCollectionRename,
    queueSongCollection,
    queueSongCreate,
    resolveOfflineId,
} from "../helper/offlineQueue";

const songTexts = {
    button: 'Songs zuordnen',
    title: 'Songs in dieser Sammlung',
    placeholder: 'Song suchen oder neu anlegen',
    create: (title) => `„${title}“ als neuen Song anlegen`,
    notFound: 'Kein Song gefunden.',
    empty: 'Noch keine Songs vorhanden.',
};

// Ab dieser Anzahl Songs lohnt sich ein Suchfeld
const SUCHE_AB = 8;

export default function SammlungDetails() {
    const { sammlung_id } = useParams();
    const [sammlung, setSammlung] = useState({});
    const [error, setError] = useState(null);
    const [searchTerm, setSearchTerm] = useState('');
    const navigate = useNavigate();

    const { songs, setSongs, sammlungen, setSammlungen } = useContext(AppContext);

    const loadSammlungData = async () => {
        try {
            const operations = await listOfflineOperations();
            const local = String(sammlung_id).startsWith('local:');
            if (local) {
                const remoteId = await resolveOfflineId(sammlung_id);
                if (remoteId !== sammlung_id) {
                    navigate(`/sammlungen/${remoteId}`, { replace: true });
                    return;
                }
            }
            const create = operations.find(item =>
                item.type === 'createCollection' && item.localCollectionId === sammlung_id
            );
            const base = local
                ? (sammlungen.find(item => item.sammlung_id === sammlung_id) ?? create)
                : await getSammlungDetails(sammlung_id).catch(() =>
                    sammlungen.find(item => item.sammlung_id === sammlung_id)
                );
            if (!base) throw new Error('Sammlung nicht verfügbar');
            const rename = operations
                .filter(item => item.type === 'renameCollection' && item.collectionId === sammlung_id)
                .sort((a, b) => b.createdAt - a.createdAt)[0];
            const membership = new Map((base.songs ?? []).map(song => [song.song_id, song]));
            for (const operation of operations
                .filter(item =>
                    (item.type === 'addSongCollection' || item.type === 'removeSongCollection') &&
                    item.collectionId === sammlung_id
                )
                .sort((a, b) => a.createdAt - b.createdAt)) {
                if (operation.type === 'removeSongCollection') {
                    membership.delete(operation.songId);
                } else {
                    const song = songs.find(item => item.song_id === operation.songId);
                    if (song) membership.set(song.song_id, song);
                }
            }
            setSammlung({
                ...(create ? { sammlung_id, ...create.values } : base),
                ...(rename?.values ?? {}),
                songs: [...membership.values()],
                pendingOffline: Boolean(create || rename),
            });
            setError(null);
        } catch {
            setError('Diese Sammlung gibt es nicht (mehr) oder sie ist offline nicht verfügbar.');
        }
    };

    useEffect(() => {
        loadSammlungData();
        window.addEventListener(offlineQueueEvent, loadSammlungData);
        return () => window.removeEventListener(offlineQueueEvent, loadSammlungData);
    }, [sammlung_id, sammlungen, songs]);

    const handleUpdateSammlung = async (values) => {
        let updatedSammlung;
        try {
            if (String(sammlung.sammlung_id).startsWith('local:')) {
                throw new TypeError('Lokale Sammlung');
            }
            updatedSammlung = await updateSammlung(sammlung.sammlung_id, values);
        } catch (error) {
            if (!isRetryableRequestFailure(error)) throw error;
            await queueCollectionRename(sammlung.sammlung_id, values);
            updatedSammlung = { ...sammlung, ...values, pendingOffline: true };
        }

        setSammlung(prev => ({ ...prev, ...updatedSammlung }));
        setSammlungen(prev => prev.map(
            s => s.sammlung_id === updatedSammlung.sammlung_id ? updatedSammlung : s
        ));
    };

    const handleDeleteSammlung = async () => {
        await deleteSammlung(sammlung.sammlung_id);

        setSammlungen(prev => prev.filter(s => s.sammlung_id !== sammlung.sammlung_id));
        navigate('/sammlungen');
    };

    const handleCreateSong = async (title) => {
        const values = { title };
        const requestId = crypto.randomUUID();
        let neuerSong;
        try {
            neuerSong = await addSong(values, requestId);
        } catch (error) {
            if (!isRetryableRequestFailure(error)) throw error;
            neuerSong = await queueSongCreate(values, requestId);
        }

        setSongs(prev => [...prev.filter(song => song.song_id !== neuerSong.song_id), neuerSong]);
        return neuerSong.song_id;
    };

    const handleSaveSongs = async (toAdd, toDelete) => {
        await Promise.all([
            ...toAdd.map(async id => {
                try {
                    if (String(sammlung.sammlung_id).startsWith('local:') || String(id).startsWith('local:')) {
                        throw new TypeError('Lokale Zuordnung');
                    }
                    await addSongToSammlung(id, sammlung.sammlung_id);
                } catch (error) {
                    if (!isRetryableRequestFailure(error)) throw error;
                    await queueSongCollection(id, sammlung.sammlung_id, 'add');
                }
            }),
            ...toDelete.map(async id => {
                try {
                    if (String(sammlung.sammlung_id).startsWith('local:') || String(id).startsWith('local:')) {
                        throw new TypeError('Lokale Zuordnung');
                    }
                    await deleteSongFromSammlung(id, sammlung.sammlung_id);
                } catch (error) {
                    if (!isRetryableRequestFailure(error)) throw error;
                    await queueSongCollection(id, sammlung.sammlung_id, 'remove');
                }
            }),
        ]);
        await loadSammlungData();
    };

    const handleRemoveSong = async (song_id) => {
        try {
            try {
                if (String(sammlung.sammlung_id).startsWith('local:') || String(song_id).startsWith('local:')) {
                    throw new TypeError('Lokale Zuordnung');
                }
                await deleteSongFromSammlung(song_id, sammlung.sammlung_id);
            } catch (error) {
                if (!isRetryableRequestFailure(error)) throw error;
                await queueSongCollection(song_id, sammlung.sammlung_id, 'remove');
            }

            setSammlung(prev => ({ ...prev, songs: prev.songs.filter(song => song.song_id !== song_id) }));
            setError(null);
        } catch (err) {
            setError('Song konnte nicht aus der Sammlung genommen werden.');
        }
    };

    const songCount = sammlung.songs?.length ?? 0;
    const filteredSongs = filterSongs(sammlung.songs || [], searchTerm);

    return (
        <article className="detail">
            <Link to="/sammlungen" className="back-link"><ChevronLeftIcon size={16} />Sammlungen</Link>
            {error && <p className="alert" role="alert">{error}</p>}
            {sammlung.name && (
                <>
                    <header
                        className="detail__header detail__header--einband"
                        style={{ '--einband': einbandFarbe(sammlung.sammlung_id) }}
                    >
                        <div className="detail__header-text">
                            <h1 className="detail__title">{sammlung.name}</h1>
                            <p className="detail__subtitle">
                                {songCount === 1 ? '1 Song' : `${songCount} Songs`}
                            </p>
                        </div>
                        <UpdateDialogue
                            fields={sammlungFields}
                            initialValues={{ name: sammlung.name }}
                            onSave={handleUpdateSammlung}
                            title="Sammlung bearbeiten"
                            onDelete={String(sammlung.sammlung_id).startsWith('local:') ? undefined : handleDeleteSammlung}
                            deleteText={{
                                button: 'Sammlung löschen',
                                confirm: 'Sammlung löschen? Die Songs und ihre Noten bleiben erhalten.',
                            }}
                        />
                    </header>

                    <section className="detail__section">
                        <div className="section-head">
                            <h2 className="section-title">Inhalt</h2>
                            <UpdateZuordnung
                                items={songs.map(s => ({ id: s.song_id, label: s.title, meta: s.composer }))}
                                initialIds={sammlung.songs.map(s => s.song_id)}
                                onCreate={handleCreateSong}
                                onSave={handleSaveSongs}
                                texts={songTexts}
                            />
                        </div>

                        {songCount >= SUCHE_AB && (
                            <SearchField
                                value={searchTerm}
                                onChange={setSearchTerm}
                                placeholder="In dieser Sammlung suchen"
                                label="In dieser Sammlung suchen"
                            />
                        )}

                        {songCount > 0 ? (
                            <ul className="inhalt">
                                {filteredSongs.map(song => (
                                    <li key={song.song_id} className="inhalt__zeile">
                                        <Link to={`/songs/${song.song_id}`} className="inhalt__link">
                                            <span className="inhalt__titel">{song.title}</span>
                                            <span className="inhalt__punkte" aria-hidden="true" />
                                            {song.composer && <span className="inhalt__komponist">{song.composer}</span>}
                                        </Link>
                                        <button
                                            type="button"
                                            className="btn btn--ghost btn--icon inhalt__entfernen"
                                            onClick={() => handleRemoveSong(song.song_id)}
                                            aria-label={`„${song.title}“ aus der Sammlung nehmen`}
                                            title="Aus der Sammlung nehmen (der Song bleibt erhalten)"
                                        >
                                            <CloseIcon size={16} />
                                        </button>
                                    </li>
                                ))}
                                {filteredSongs.length === 0 && (
                                    <li className="leer">Kein Song passt zu „{searchTerm.trim()}“.</li>
                                )}
                            </ul>
                        ) : (
                            <p className="leer">Diese Sammlung ist noch leer. Über „Songs zuordnen“ fügst du Songs hinzu.</p>
                        )}
                    </section>
                </>
            )}
        </article>
    );
}
