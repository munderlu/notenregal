import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { getNoten, getNotenUrl, updateNoten, deleteNoten } from "../helper/api";
import UpdateDialogue from "./UpdateDialogue";
import UploadNoten from "./UploadNoten";
import { DownloadIcon } from "./Icons";
import { listOfflineOperations, offlineQueueEvent } from "../helper/offlineQueue";

const notenFields = [
    { name: 'instrument', label: 'Instrument', type: 'text', required: true },
];

const sortNoten = (noten) => [...noten].sort((a, b) => a.instrument.localeCompare(b.instrument, 'de'));

// Abschnitt „Noten“ der Song-Detailseite: ein PDF pro Instrument
export default function SongNoten({ song_id }) {
    const [noten, setNoten] = useState([]);
    const [error, setError] = useState(null);

    const loadNoten = useCallback(async () => {
        const localSong = typeof song_id === 'string' && song_id.startsWith('local:');
        let remoteNoten = [];
        let remoteError = null;
        try {
            const operations = await listOfflineOperations();
            if (!localSong) {
                try {
                    remoteNoten = await getNoten(song_id);
                } catch (err) {
                    remoteError = err;
                }
            }
            const pendingUploads = operations
                .filter(operation => operation.type === 'upload' &&
                    (operation.songId === song_id || operation.localSongId === song_id))
                .map(operation => ({
                    local_id: operation.id,
                    song_id: song_id,
                    instrument: operation.instrument,
                    pendingOffline: true,
                }));
            setNoten(sortNoten([...remoteNoten, ...pendingUploads]));
            setError(remoteError
                ? 'Bestehende Noten konnten nicht geladen werden; ausstehende Uploads sind unten aufgeführt.'
                : null);
        } catch {
            setError('Noten konnten nicht geladen werden.');
        }
    }, [song_id]);

    useEffect(() => {
        loadNoten();
        window.addEventListener(offlineQueueEvent, loadNoten);
        return () => window.removeEventListener(offlineQueueEvent, loadNoten);
    }, [loadNoten]);

    const handleUploaded = (neueNoten) => {
        setNoten(prev => sortNoten([
            ...prev.filter(note =>
                note.noten_id !== neueNoten.noten_id &&
                note.local_id !== neueNoten.local_id
            ),
            neueNoten,
        ]));
        setError(null);
    };

    const handleUpdateNoten = async (noten_id, values) => {
        const updated = await updateNoten(noten_id, values);

        setNoten(prev => sortNoten(prev.map(n => n.noten_id === noten_id ? { ...n, ...updated } : n)));
    };

    const handleDeleteNoten = async (noten_id) => {
        await deleteNoten(noten_id);

        setNoten(prev => prev.filter(n => n.noten_id !== noten_id));
    };

    return (
        <section className="detail__section">
            <div className="section-head">
                <h2 className="section-title">
                    Noten {noten.length > 0 && <span className="section-count">{noten.length}</span>}
                </h2>
                <UploadNoten song_id={song_id} onUploaded={handleUploaded} />
            </div>
            {error && <p className="alert" role="alert">{error}</p>}
            {noten.length > 0 ? (
                <ul className="noten">
                    {noten.map(n => (
                    <li key={n.noten_id ?? n.local_id} className="noten__zeile">
                        {n.pendingOffline ? (
                            <Link
                                to={`/offline/pdf/${n.local_id}`}
                                className="noten__link"
                                aria-label={`${n.instrument}: PDF offline ansehen`}
                            >
                                <span className="noten__blatt" aria-hidden="true" />
                                <span className="noten__instrument">{n.instrument} (offline ansehen, wartet auf Upload)</span>
                            </Link>
                        ) : (
                            <Link
                                to={`/songs/${song_id}/noten/${n.noten_id}`}
                                className="noten__link"
                                title={`Noten für ${n.instrument} ansehen`}
                            >
                                <span className="noten__blatt" aria-hidden="true" />
                                <span className="noten__instrument">{n.instrument}</span>
                            </Link>
                        )}
                            {!n.pendingOffline && <div className="noten__aktionen">
                                {n.notizen_anzahl > 0 && (
                                    <a
                                        href={getNotenUrl(n.noten_id, true, true)}
                                        className="btn btn--ghost btn--with-icon noten__download-notizen"
                                        aria-label={`Noten für ${n.instrument} mit Notizen herunterladen`}
                                        title="Mit Notizen herunterladen"
                                    >
                                        <DownloadIcon />
                                        <span>Mit Notizen</span>
                                    </a>
                                )}
                                <a
                                    href={getNotenUrl(n.noten_id, true)}
                                    className="btn btn--ghost btn--icon"
                                    aria-label={`Noten für ${n.instrument} herunterladen`}
                                    title={n.notizen_anzahl > 0 ? 'Ohne Notizen herunterladen' : 'Herunterladen'}
                                >
                                    <DownloadIcon />
                                </a>
                                <UpdateDialogue
                                    fields={notenFields}
                                    initialValues={{ instrument: n.instrument }}
                                    onSave={(values) => handleUpdateNoten(n.noten_id, values)}
                                    title="Noten bearbeiten"
                                    trigger="icon"
                                    label={`Noten für ${n.instrument} bearbeiten`}
                                    onDelete={() => handleDeleteNoten(n.noten_id)}
                                    deleteText={{
                                        button: 'Noten löschen',
                                        confirm: `Das PDF für ${n.instrument} wird endgültig gelöscht.`,
                                    }}
                                />
                            </div>}
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="leer">Noch keine Noten. Lade ein PDF pro Instrument hoch.</p>
            )}
        </section>
    );
}
