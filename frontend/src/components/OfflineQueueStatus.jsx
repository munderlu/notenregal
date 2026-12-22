import { useContext, useEffect, useState } from 'react';
import { AppContext } from './AppContext';
import {
    discardOfflineOperation,
    retryOfflineOperation,
    syncOfflineOperations,
} from '../helper/offlineQueue';
import OfflineLibraryCache from './OfflineLibraryCache';

const operationTitle = operation => {
    if (operation.type === 'createSong') return `Song anlegen: ${operation.values.title}`;
    if (operation.type === 'deleteSong') return 'Song löschen';
    if (operation.type === 'rename') return `Song bearbeiten: ${operation.values.title}`;
    if (operation.type === 'createCollection') return `Sammlung anlegen: ${operation.values.name}`;
    if (operation.type === 'renameCollection') return `Sammlung umbenennen: ${operation.values.name}`;
    if (operation.type === 'addSongCollection') return 'Song einer Sammlung hinzufügen';
    if (operation.type === 'removeSongCollection') return 'Song aus einer Sammlung entfernen';
    if (operation.type === 'createSetlist') return `Setlist anlegen: ${operation.values.name}`;
    if (operation.type === 'updateSetlist') return `Setlist bearbeiten: ${operation.values.name}`;
    if (operation.type === 'setlistEntries') return `Setlist-Einträge speichern (${operation.noteIds.length})`;
    if (operation.type === 'upload') return `PDF hochladen: ${operation.fileName}`;
    if (operation.type === 'createNote') return 'Notiz im Viewer anlegen';
    if (operation.type === 'deleteNote') return 'Viewer-Notiz löschen';
    if (operation.type === 'createLink') return 'Sprung-Link anlegen';
    if (operation.type === 'deleteLink') return 'Sprung-Link löschen';
    return 'Änderung';
};

const statusText = operation => ({
    pending: 'Wartet auf Synchronisierung',
    failed: 'Fehlgeschlagen',
    conflict: 'Konflikt',
}[operation.status] ?? operation.status);

export default function OfflineQueueStatus() {
    const {
        offlineOperations,
        offlineQueueError,
        refreshOfflineOperations,
        setSongs,
    } = useContext(AppContext);
    const [online, setOnline] = useState(navigator.onLine);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const visibleOperations = offlineOperations.filter(operation => operation.type !== 'mapping');

    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);

    const withBusy = async action => {
        setBusy(true);
        setError(null);
        try {
            await action();
            await refreshOfflineOperations();
        } catch (reason) {
            setError(`Die Warteschlange konnte nicht aktualisiert werden: ${reason.message}`);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="offline-page page-stack">
            <header className="page-head">
                <h1 className="page-title">Offline</h1>
                <p className="page-count" role="status">{online ? 'Verbunden' : 'Offline'}</p>
            </header>

            <section className="detail__section">
                <h2 className="section-title">Offline-Bibliothek</h2>
                <p>Speichere Noten, Sammlungen und Setlisten auf diesem Gerät.</p>
                <OfflineLibraryCache online={online} />
            </section>

            <section className="detail__section" aria-labelledby="offline-queue-title">
                <div className="section-head">
                    <h2 id="offline-queue-title" className="section-title">
                        Warteschlange <span className="section-count">{visibleOperations.length}</span>
                    </h2>
                    <button
                        type="button"
                        className="btn btn--secondary"
                        disabled={!online || busy || !visibleOperations.some(operation => operation.status === 'pending')}
                        onClick={() => withBusy(async () => {
                            await syncOfflineOperations();
                        })}
                    >
                        {busy ? 'Synchronisiert…' : 'Jetzt synchronisieren'}
                    </button>
                </div>
                {!online && <p>Änderungen werden synchronisiert, sobald du wieder online bist.</p>}
                {offlineQueueError && <p className="alert" role="alert">{offlineQueueError}</p>}
                {error && <p className="alert" role="alert">{error}</p>}

                {visibleOperations.length === 0 ? (
                    <p className="leer">Keine ausstehenden Änderungen.</p>
                ) : (
                    <ul className="offline-queue">
                        {visibleOperations.map(operation => (
                            <li key={operation.id} className="offline-queue__item">
                                <div>
                                    <strong>{operationTitle(operation)}</strong>
                                    <p>{statusText(operation)}</p>
                                    {operation.error && <p className="offline-queue__error">{operation.error}</p>}
                                    {operation.status === 'conflict' && operation.remoteSong && (
                                        <p>Server-Version: „{operation.remoteSong.title}“</p>
                                    )}
                                </div>
                                <div className="offline-queue__actions">
                                    {operation.status === 'conflict' ? (
                                        <>
                                            <button
                                                type="button"
                                                className="btn btn--secondary"
                                                disabled={busy}
                                                onClick={() => withBusy(async () => {
                                                    await discardOfflineOperation(operation.id);
                                                    if (operation.remoteSong) {
                                                        setSongs(songs => songs.map(song =>
                                                            song.song_id === operation.remoteSong.song_id
                                                                ? operation.remoteSong
                                                                : song
                                                        ));
                                                    }
                                                })}
                                            >
                                                Server-Version verwenden
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn--secondary"
                                                disabled={!online || busy}
                                                onClick={() => withBusy(async () => {
                                                    await retryOfflineOperation(operation);
                                                    await syncOfflineOperations();
                                                })}
                                            >
                                                Meine Änderung verwenden
                                            </button>
                                        </>
                                    ) : operation.status === 'failed' ? (
                                        <button
                                            type="button"
                                            className="btn btn--secondary"
                                            disabled={!online || busy}
                                            onClick={() => withBusy(async () => {
                                                await retryOfflineOperation(operation);
                                                await syncOfflineOperations();
                                            })}
                                        >
                                            Erneut versuchen
                                        </button>
                                    ) : null}
                                    <button
                                        type="button"
                                        className="btn btn--danger"
                                        disabled={busy}
                                        onClick={() => withBusy(() => discardOfflineOperation(operation.id))}
                                    >
                                        Verwerfen
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}
