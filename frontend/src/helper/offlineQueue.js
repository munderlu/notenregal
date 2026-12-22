const DB_NAME = 'notenregal-offline';
const STORE = 'operations';
const QUEUE_EVENT = 'notenregal:queue-changed';

function openQueue() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(STORE, { keyPath: 'id' });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function transact(mode, action) {
    const db = await openQueue();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const result = action(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
            db.close();
            resolve(result?.result);
        };
        transaction.onerror = () => {
            db.close();
            reject(transaction.error);
        };
        transaction.onabort = () => {
            db.close();
            reject(transaction.error);
        };
    });
}

function signalQueueChanged() {
    window.dispatchEvent(new Event(QUEUE_EVENT));
}

export async function listOfflineOperations() {
    return transact('readonly', store => store.getAll());
}

export async function queueSongRename(song, values) {
    const operations = await listOfflineOperations();
    const existing = operations.find(operation =>
        operation.type === 'rename' && operation.songId === song.song_id && operation.status === 'pending'
    );
    const operation = {
        id: existing?.id ?? crypto.randomUUID(),
        type: 'rename',
        songId: song.song_id,
        expectedVersion: existing?.expectedVersion ?? song.version ?? 1,
        values: { title: values.title, composer: song.composer ?? null },
        status: 'pending',
        createdAt: existing?.createdAt ?? Date.now(),
    };
    await transact('readwrite', store => store.put(operation));
    signalQueueChanged();
    return operation;
}

export async function queuePdfUpload(songId, instrument, file, id = crypto.randomUUID()) {
    const operation = {
        id,
        type: 'upload',
        songId,
        instrument,
        file,
        fileName: file.name,
        status: 'pending',
        createdAt: Date.now(),
    };
    await transact('readwrite', store => store.put(operation));
    signalQueueChanged();
    return operation;
}

export async function discardOfflineOperation(id) {
    await transact('readwrite', store => store.delete(id));
    signalQueueChanged();
}

export async function retryOfflineRename(operation) {
    await transact('readwrite', store => store.put({
        ...operation,
        expectedVersion: operation.remoteSong.version,
        status: 'pending',
        remoteSong: undefined,
        error: undefined,
    }));
    signalQueueChanged();
}

let activeSync = null;

async function runSync() {
    if (!navigator.onLine) return;
    const operations = (await listOfflineOperations())
        .filter(operation => operation.status === 'pending')
        .sort((a, b) => a.createdAt - b.createdAt);

    for (const operation of operations) {
        let response;
        try {
            if (operation.type === 'rename') {
                response = await fetch(`/api/songs/${operation.songId}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'same-origin',
                    body: JSON.stringify({
                        ...operation.values,
                        expected_version: operation.expectedVersion,
                    }),
                });
            } else {
                const formData = new FormData();
                formData.append('instrument', operation.instrument);
                formData.append('pdfFile', operation.file, operation.fileName);
                response = await fetch(`/api/noten/upload/${operation.songId}`, {
                    method: 'POST',
                    headers: { 'Idempotency-Key': operation.id },
                    credentials: 'same-origin',
                    body: formData,
                });
            }
        } catch {
            break;
        }

        if (response.status === 401) {
            window.dispatchEvent(new Event('notenregal:unauthorized'));
            break;
        }
        if (response.status === 409 && operation.type === 'rename') {
            const body = await response.json().catch(() => ({}));
            await transact('readwrite', store => store.put({
                ...operation,
                status: 'conflict',
                remoteSong: body.currentSong,
            }));
            signalQueueChanged();
            continue;
        }
        if (response.status >= 500 || response.status === 408 || response.status === 429) break;
        if (!response.ok) {
            await transact('readwrite', store => store.put({
                ...operation,
                status: 'failed',
                error: `HTTP ${response.status}`,
            }));
            signalQueueChanged();
            continue;
        }

        await transact('readwrite', store => store.delete(operation.id));
        signalQueueChanged();
    }
}

export function syncOfflineOperations() {
    if (activeSync) return activeSync;
    activeSync = runSync()
        .catch(error => console.error('Offline-Synchronisierung fehlgeschlagen:', error))
        .finally(() => { activeSync = null; });
    return activeSync;
}

export const offlineQueueEvent = QUEUE_EVENT;

export async function applyQueuedSongChanges(song) {
    const pending = (await listOfflineOperations())
        .filter(operation => operation.type === 'rename' && operation.songId === song.song_id)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
    return pending ? { ...song, ...pending.values, pendingOffline: true } : song;
}

export async function overlayQueuedSongChanges(songs) {
    return Promise.all(songs.map(applyQueuedSongChanges));
}
