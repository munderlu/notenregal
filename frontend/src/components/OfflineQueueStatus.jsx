import { useContext, useEffect, useState } from 'react';
import { AppContext } from './AppContext';
import {
    discardOfflineOperation,
    retryOfflineRename,
    syncOfflineOperations,
} from '../helper/offlineQueue';
import OfflineLibraryCache from './OfflineLibraryCache';

export default function OfflineQueueStatus() {
    const { offlineOperations, refreshOfflineOperations, setSongs } = useContext(AppContext);
    const [online, setOnline] = useState(navigator.onLine);
    const conflicts = offlineOperations.filter(operation => operation.status === 'conflict');

    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);

    const pending = offlineOperations.filter(operation => operation.status === 'pending').length;
    return (
        <aside className="alert" role="status" aria-live="polite">
            <OfflineLibraryCache online={online} />
            {!online && <p>Offline: bereits geladene Noten und Viewer-Inhalte bleiben verfügbar.</p>}
            {pending > 0 && <p>{pending} Änderung{pending === 1 ? '' : 'en'} wartet auf Synchronisierung.</p>}
            {offlineOperations.filter(operation => operation.status === 'failed').map(operation => (
                <p key={operation.id}>Synchronisierung fehlgeschlagen ({operation.error}). Die Änderung bleibt gespeichert.</p>
            ))}
            {conflicts.map(operation => (
                <div key={operation.id}>
                    <p>
                        „{operation.values.title}“ wurde auch auf dem Server geändert.
                        Server-Version: „{operation.remoteSong?.title}“
                    </p>
                    <button
                        type="button"
                        className="btn btn--secondary"
                        onClick={async () => {
                            await discardOfflineOperation(operation.id);
                            if (operation.remoteSong) {
                                setSongs(songs => songs.map(song =>
                                    song.song_id === operation.remoteSong.song_id
                                        ? operation.remoteSong
                                        : song
                                ));
                            }
                            await refreshOfflineOperations();
                        }}
                    >
                        Server-Version verwenden
                    </button>
                    <button
                        type="button"
                        className="btn btn--secondary"
                        onClick={async () => {
                            await retryOfflineRename(operation);
                            await syncOfflineOperations();
                            await refreshOfflineOperations();
                        }}
                    >
                        Meine Änderung verwenden
                    </button>
                </div>
            ))}
        </aside>
    );
}
