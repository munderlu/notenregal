const DB_NAME = 'notenregal-offline';
const DB_VERSION = 2;
const OPERATIONS = 'operations';
const MAPPINGS = 'mappings';
const QUEUE_EVENT = 'notenregal:queue-changed';

function openQueue() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(OPERATIONS)) {
                db.createObjectStore(OPERATIONS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(MAPPINGS)) {
                db.createObjectStore(MAPPINGS, { keyPath: 'localId' });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Die Offline-Warteschlange ist in einem anderen Tab geöffnet.'));
    });
}

async function transact(storeNames, mode, action) {
    const db = await openQueue();
    return new Promise((resolve, reject) => {
        let result;
        let settled = false;
        const transaction = db.transaction(storeNames, mode);
        try {
            result = action(transaction);
        } catch (error) {
            transaction.abort();
            db.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => {
            db.close();
            if (settled) return;
            settled = true;
            resolve(result instanceof IDBRequest ? result.result : result);
        };
        transaction.onerror = () => {
            db.close();
            if (!settled) {
                settled = true;
                reject(transaction.error ?? new Error('Offline-Speichern fehlgeschlagen.'));
            }
        };
        transaction.onabort = () => {
            db.close();
            if (!settled) {
                settled = true;
                reject(transaction.error ?? new Error('Offline-Speichern wurde abgebrochen.'));
            }
        };
    });
}

function signalQueueChanged() {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(QUEUE_EVENT));
}

function neueId() {
    return crypto.randomUUID();
}

function lokaleId(id) {
    return typeof id === 'string' && id.startsWith('local:');
}

export async function listOfflineOperations() {
    return transact(OPERATIONS, 'readonly', transaction => transaction.objectStore(OPERATIONS).getAll());
}

export async function resolveOfflineId(id) {
    if (!lokaleId(id)) return id;
    const mapping = await transact(MAPPINGS, 'readonly', transaction =>
        transaction.objectStore(MAPPINGS).get(id)
    );
    return mapping?.remoteId ?? id;
}

export async function queueSongCreate(values, id = neueId()) {
    const localSongId = `local:${id}`;
    const operation = {
        id,
        type: 'createSong',
        localSongId,
        values: { title: values.title, composer: values.composer ?? null },
        status: 'pending',
        createdAt: Date.now(),
    };
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put(operation));
    signalQueueChanged();
    return {
        song_id: localSongId,
        title: operation.values.title,
        composer: operation.values.composer,
        version: 1,
        sammlungen: [],
        pendingOffline: true,
    };
}

export async function queueSongRename(song, values) {
    const operations = await listOfflineOperations();
    const songId = await resolveOfflineId(song.song_id);
    const existing = operations.find(operation =>
        operation.type === 'rename' &&
        (operation.songId === song.song_id || operation.songId === songId) &&
        operation.status === 'pending'
    );
    const operation = {
        id: existing?.id ?? neueId(),
        type: 'rename',
        songId,
        expectedVersion: existing?.expectedVersion ?? song.version ?? 1,
        values: { title: values.title, composer: song.composer ?? null },
        status: 'pending',
        createdAt: existing?.createdAt ?? Date.now(),
    };
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put(operation));
    signalQueueChanged();
    return operation;
}

export async function queuePdfUpload(songId, instrument, file, id = neueId()) {
    const operation = {
        id,
        type: 'upload',
        songId,
        localSongId: lokaleId(songId) ? songId : undefined,
        instrument,
        file,
        fileName: file.name,
        status: 'pending',
        createdAt: Date.now(),
    };
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put(operation));
    signalQueueChanged();
    return operation;
}

export async function queueViewerCreate(kind, noteId, values, id = neueId()) {
    const localId = `local:${id}`;
    const operation = {
        id,
        type: kind === 'note' ? 'createNote' : 'createLink',
        noteId: Number(noteId),
        localId,
        values,
        status: 'pending',
        createdAt: Date.now(),
    };
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put(operation));
    signalQueueChanged();
    return operation;
}

export async function queueViewerDelete(kind, entityId, noteId) {
    const operations = await listOfflineOperations();
    const createType = kind === 'note' ? 'createNote' : 'createLink';
    const create = operations.find(operation => operation.type === createType && operation.localId === entityId);
    if (create && create.status !== 'conflict') {
        await discardOfflineOperation(create.id);
        return { cancelledCreate: true };
    }

    const resolvedId = await resolveOfflineId(entityId);
    const operation = {
        id: neueId(),
        type: kind === 'note' ? 'deleteNote' : 'deleteLink',
        entityId: resolvedId,
        noteId: Number(noteId),
        localId: lokaleId(entityId) ? entityId : undefined,
        status: 'pending',
        createdAt: Date.now(),
    };
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put(operation));
    signalQueueChanged();
    return operation;
}

export async function discardOfflineOperation(id) {
    await transact(OPERATIONS, 'readwrite', transaction => {
        const store = transaction.objectStore(OPERATIONS);
        const request = store.get(id);
        request.onsuccess = () => {
            const operation = request.result;
            if (operation?.type === 'createSong') {
                const dependents = store.getAll();
                dependents.onsuccess = () => {
                    for (const dependent of dependents.result) {
                        if (dependent.localSongId === operation.localSongId || dependent.songId === operation.localSongId) {
                            store.put({
                                ...dependent,
                                status: 'failed',
                                error: 'Der offline angelegte Song wurde verworfen. Bitte verwerfe auch diesen Folgeauftrag.',
                            });
                        }
                    }
                };
            }
            store.delete(id);
        };
    });
    signalQueueChanged();
}

export async function retryOfflineOperation(operation) {
    const retry = {
        ...operation,
        status: 'pending',
        error: undefined,
    };
    if (retry.type === 'rename' && retry.remoteSong) {
        retry.expectedVersion = retry.remoteSong.version;
        retry.remoteSong = undefined;
    }
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put(retry));
    signalQueueChanged();
}

export async function retryOfflineRename(operation) {
    return retryOfflineOperation(operation);
}

async function completeCreate(operation, remoteId) {
    await transact([OPERATIONS, MAPPINGS], 'readwrite', transaction => {
        const operationsStore = transaction.objectStore(OPERATIONS);
        const mappingsStore = transaction.objectStore(MAPPINGS);
        const getOperation = operationsStore.get(operation.id);
        getOperation.onsuccess = () => {
            mappingsStore.put({ localId: operation.localSongId ?? operation.localId, remoteId });
            if (!getOperation.result) {
                const cancelType = operation.type === 'createSong'
                    ? 'deleteSong'
                    : operation.type === 'createNote' ? 'deleteNote' : 'deleteLink';
                operationsStore.put({
                    id: neueId(),
                    type: cancelType,
                    entityId: remoteId,
                    noteId: operation.noteId,
                    status: 'pending',
                    createdAt: Date.now(),
                });
                return;
            }

            operationsStore.delete(operation.id);
            const localId = operation.localSongId ?? operation.localId;
            const all = operationsStore.getAll();
            all.onsuccess = () => {
                for (const queued of all.result) {
                    if (queued.songId === localId) {
                        operationsStore.put({
                            ...queued,
                            songId: remoteId,
                            localSongId: localId,
                            ...(queued.error?.startsWith('Zugehöriger Song konnte nicht erstellt werden')
                                ? { status: 'pending', error: undefined }
                                : {}),
                        });
                    }
                    if (queued.localId === localId && queued.type.startsWith('delete')) {
                        operationsStore.put({ ...queued, entityId: remoteId });
                    }
                }
            };
        };
    });
    signalQueueChanged();
}

async function markFailed(operation, error) {
    await transact(OPERATIONS, 'readwrite', transaction => {
        const store = transaction.objectStore(OPERATIONS);
        const existing = store.get(operation.id);
        existing.onsuccess = () => {
            if (!existing.result) return;
            store.put({ ...operation, status: 'failed', error });
            if (operation.type === 'createSong') {
                const dependents = store.getAll();
                dependents.onsuccess = () => {
                    for (const dependent of dependents.result) {
                        if (dependent.localSongId === operation.localSongId || dependent.songId === operation.localSongId) {
                            store.put({
                                ...dependent,
                                status: 'failed',
                                error: `Zugehöriger Song konnte nicht erstellt werden (${error}).`,
                            });
                        }
                    }
                };
            }
        };
    });
    signalQueueChanged();
}

async function sendOperation(operation) {
    if (operation.type === 'createSong') {
        return fetch('/api/songs', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': operation.id,
            },
            credentials: 'same-origin',
            body: JSON.stringify(operation.values),
        });
    }
    if (operation.type === 'rename') {
        return fetch(`/api/songs/${operation.songId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                ...operation.values,
                expected_version: operation.expectedVersion,
            }),
        });
    }
    if (operation.type === 'upload') {
        const songId = await resolveOfflineId(operation.songId);
        if (lokaleId(songId)) return null;
        const formData = new FormData();
        formData.append('instrument', operation.instrument);
        formData.append('pdfFile', operation.file, operation.fileName);
        return fetch(`/api/noten/upload/${songId}`, {
            method: 'POST',
            headers: { 'Idempotency-Key': operation.id },
            credentials: 'same-origin',
            body: formData,
        });
    }
    if (operation.type === 'createNote') {
        return fetch(`/api/noten/${operation.noteId}/notizen`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': operation.id,
            },
            credentials: 'same-origin',
            body: JSON.stringify(operation.values),
        });
    }
    if (operation.type === 'createLink') {
        return fetch(`/api/noten/${operation.noteId}/links`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': operation.id,
            },
            credentials: 'same-origin',
            body: JSON.stringify(operation.values),
        });
    }
    const url = operation.type === 'deleteNote' ? `/api/notizen/${operation.entityId}`
        : operation.type === 'deleteSong' ? `/api/songs/${operation.entityId}`
            : `/api/links/${operation.entityId}`;
    return fetch(url, { method: 'DELETE', credentials: 'same-origin' });
}

async function runSync() {
    if (!navigator.onLine) return;

    while (navigator.onLine) {
        const operations = (await listOfflineOperations())
            .filter(operation => operation.status === 'pending')
            .sort((a, b) => a.createdAt - b.createdAt);
        let operation;
        for (const candidate of operations) {
            if (candidate.type === 'upload' || candidate.type === 'rename') {
                if (lokaleId(candidate.songId)) {
                    const createSong = operations.find(item =>
                        item.type === 'createSong' && item.localSongId === candidate.songId
                    );
                    if (createSong) {
                        operation = createSong;
                        break;
                    }
                    const mappedId = await resolveOfflineId(candidate.songId);
                    if (lokaleId(mappedId)) continue;
                    operation = { ...candidate, songId: mappedId };
                    await transact(OPERATIONS, 'readwrite', transaction =>
                        transaction.objectStore(OPERATIONS).put(operation)
                    );
                    break;
                }
            }
            operation = candidate;
            break;
        }
        if (!operation) return;

        let response;
        try {
            response = await sendOperation(operation);
        } catch {
            return;
        }
        if (!response) return;

        if (response.status === 401) {
            window.dispatchEvent(new Event('notenregal:unauthorized'));
            return;
        }
        if (response.status === 409 && operation.type === 'rename') {
            const body = await response.json().catch(() => ({}));
            await transact(OPERATIONS, 'readwrite', transaction => {
                const store = transaction.objectStore(OPERATIONS);
                const existing = store.get(operation.id);
                existing.onsuccess = () => {
                    if (existing.result) {
                        store.put({
                            ...operation,
                            status: 'conflict',
                            remoteSong: body.currentSong,
                        });
                    }
                };
            });
            signalQueueChanged();
            continue;
        }
        if (response.status >= 500 || response.status === 408 || response.status === 429) return;

        const isDelete = operation.type === 'deleteNote' || operation.type === 'deleteLink' || operation.type === 'deleteSong';
        if (isDelete && response.status === 404) {
            await discardOfflineOperation(operation.id);
            continue;
        }
        if (!response.ok) {
            await markFailed(operation, `HTTP ${response.status}`);
            continue;
        }

        if (operation.type === 'createSong' || operation.type === 'createNote' || operation.type === 'createLink') {
            let result;
            try {
                result = await response.json();
            } catch {
                return;
            }
            const remoteId = operation.type === 'createSong' ? result.song_id
                : operation.type === 'createNote' ? result.notiz_id : result.link_id;
            if (!Number.isSafeInteger(Number(remoteId)) || Number(remoteId) < 1) return;
            await completeCreate(operation, remoteId);
            continue;
        }

        await discardOfflineOperation(operation.id);
    }
}

let activeSync = null;

export function syncOfflineOperations() {
    if (activeSync) return activeSync;
    activeSync = runSync()
        .catch(error => console.error('Offline-Synchronisierung fehlgeschlagen:', error))
        .finally(() => { activeSync = null; });
    return activeSync;
}

export async function applyQueuedSongChanges(song) {
    const operations = await listOfflineOperations();
    const pending = operations
        .filter(operation => operation.type === 'rename' && operation.songId === song.song_id)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
    return pending ? { ...song, ...pending.values, pendingOffline: true } : song;
}

export async function overlayQueuedSongChanges(songs) {
    const operations = await listOfflineOperations();
    const updatedSongs = await Promise.all(songs.map(async song => {
        const pending = operations
            .filter(operation => operation.type === 'rename' && operation.songId === song.song_id)
            .sort((a, b) => b.createdAt - a.createdAt)[0];
        return pending ? { ...song, ...pending.values, pendingOffline: true } : song;
    }));
    const localSongs = operations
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
        });
    return [...updatedSongs, ...localSongs];
}

export async function overlayQueuedViewerChanges(noteId, notes, links) {
    const operations = await listOfflineOperations();
    const noteOperations = operations.filter(operation => operation.noteId === Number(noteId));
    const updatedNotes = notes.filter(note =>
        !noteOperations.some(operation => operation.type === 'deleteNote' && operation.entityId === note.notiz_id)
    );
    const updatedLinks = links.filter(link =>
        !noteOperations.some(operation => operation.type === 'deleteLink' && operation.entityId === link.link_id)
    );
    for (const operation of noteOperations) {
        if (operation.type === 'createNote') {
            updatedNotes.push({
                notiz_id: operation.localId,
                localOperationId: operation.id,
                noten_id: Number(noteId),
                ...operation.values,
                pendingOffline: true,
            });
        } else if (operation.type === 'createLink') {
            updatedLinks.push({
                link_id: operation.localId,
                localOperationId: operation.id,
                noten_id: Number(noteId),
                ...operation.values,
                pendingOffline: true,
            });
        }
    }
    return { notes: updatedNotes, links: updatedLinks };
}

export const offlineQueueEvent = QUEUE_EVENT;
