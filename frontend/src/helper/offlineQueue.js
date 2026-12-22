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

export async function getOfflineOperation(id) {
    return transact(OPERATIONS, 'readonly', transaction => transaction.objectStore(OPERATIONS).get(id));
}

export async function resolveOfflineId(id) {
    if (!lokaleId(id)) return id;
    const mapping = await transact(MAPPINGS, 'readonly', transaction =>
        transaction.objectStore(MAPPINGS).get(id)
    );
    return mapping?.remoteId ?? id;
}

export async function getOfflineMapping(localId) {
    if (!lokaleId(localId)) return null;
    return transact(MAPPINGS, 'readonly', transaction => transaction.objectStore(MAPPINGS).get(localId));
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

export async function queueCollectionCreate(values, id = neueId()) {
    const localCollectionId = `local:${id}`;
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put({
        id,
        type: 'createCollection',
        localCollectionId,
        values: { name: values.name },
        status: 'pending',
        createdAt: Date.now(),
    }));
    signalQueueChanged();
    return { sammlung_id: localCollectionId, name: values.name, songs: [], pendingOffline: true };
}

export async function queueCollectionRename(collectionId, values) {
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put({
        id: neueId(),
        type: 'renameCollection',
        collectionId,
        values: { name: values.name },
        status: 'pending',
        createdAt: Date.now(),
    }));
    signalQueueChanged();
}

export async function queueSongCollection(songId, collectionId, action = 'add') {
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put({
        id: neueId(),
        type: action === 'add' ? 'addSongCollection' : 'removeSongCollection',
        songId,
        collectionId,
        status: 'pending',
        createdAt: Date.now(),
    }));
    signalQueueChanged();
}

export async function queueSetlistCreate(values, id = neueId()) {
    const localSetlistId = `local:${id}`;
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put({
        id,
        type: 'createSetlist',
        localSetlistId,
        values: { name: values.name, datum: values.datum ?? null },
        status: 'pending',
        createdAt: Date.now(),
    }));
    signalQueueChanged();
    return {
        setlist_id: localSetlistId,
        ...values,
        anzahl: 0,
        eintraege: [],
        pendingOffline: true,
    };
}

export async function queueSetlistUpdate(setlistId, values) {
    const operations = await listOfflineOperations();
    const existing = operations.find(operation =>
        operation.type === 'updateSetlist' && operation.setlistId === setlistId && operation.status === 'pending'
    );
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put({
        id: existing?.id ?? neueId(),
        type: 'updateSetlist',
        setlistId,
        values,
        status: 'pending',
        createdAt: existing?.createdAt ?? Date.now(),
    }));
    signalQueueChanged();
}

export async function queueSetlistEntries(setlistId, noteIds) {
    const operations = await listOfflineOperations();
    const existing = operations.find(operation =>
        operation.type === 'setlistEntries' && operation.setlistId === setlistId && operation.status === 'pending'
    );
    await transact(OPERATIONS, 'readwrite', transaction => transaction.objectStore(OPERATIONS).put({
        id: existing?.id ?? neueId(),
        type: 'setlistEntries',
        setlistId,
        noteIds,
        status: 'pending',
        createdAt: existing?.createdAt ?? Date.now(),
    }));
    signalQueueChanged();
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
        localId: `local:${id}`,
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

async function completeCreate(operation, remoteId, remoteSongId) {
    await transact([OPERATIONS, MAPPINGS], 'readwrite', transaction => {
        const operationsStore = transaction.objectStore(OPERATIONS);
        const mappingsStore = transaction.objectStore(MAPPINGS);
        const getOperation = operationsStore.get(operation.id);
        getOperation.onsuccess = () => {
            const localId = operation.localSongId
                ?? operation.localCollectionId
                ?? operation.localSetlistId
                ?? operation.localId;
            if (localId) {
                mappingsStore.put({
                    localId,
                    remoteId,
                    ...(remoteSongId ? { songId: remoteSongId } : {}),
                });
            }
            if (!getOperation.result) {
                const cancelType = operation.type === 'createSong'
                    ? 'deleteSong'
                    : operation.type === 'createNote' ? 'deleteNote'
                        : operation.type === 'createLink' ? 'deleteLink' : null;
                if (!cancelType) return;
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
            if (!localId) return;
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
    if (operation.type === 'createCollection') {
        return fetch('/api/sammlungen', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': operation.id,
            },
            credentials: 'same-origin',
            body: JSON.stringify(operation.values),
        });
    }
    if (operation.type === 'renameCollection') {
        const collectionId = await resolveOfflineId(operation.collectionId);
        if (lokaleId(collectionId)) return null;
        return fetch(`/api/sammlungen/${collectionId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify(operation.values),
        });
    }
    if (operation.type === 'addSongCollection' || operation.type === 'removeSongCollection') {
        const songId = await resolveOfflineId(operation.songId);
        const collectionId = await resolveOfflineId(operation.collectionId);
        if (lokaleId(songId) || lokaleId(collectionId)) return null;
        return fetch(`/api/sammlungen/${collectionId}/songs/${songId}`, {
            method: operation.type === 'addSongCollection' ? 'PUT' : 'DELETE',
            credentials: 'same-origin',
        });
    }
    if (operation.type === 'createSetlist') {
        return fetch('/api/setlisten', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': operation.id,
            },
            credentials: 'same-origin',
            body: JSON.stringify(operation.values),
        });
    }
    if (operation.type === 'updateSetlist') {
        const setlistId = await resolveOfflineId(operation.setlistId);
        if (lokaleId(setlistId)) return null;
        return fetch(`/api/setlisten/${setlistId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify(operation.values),
        });
    }
    if (operation.type === 'setlistEntries') {
        const setlistId = await resolveOfflineId(operation.setlistId);
        const noteIds = await Promise.all(operation.noteIds.map(resolveOfflineId));
        if (lokaleId(setlistId) || noteIds.some(lokaleId)) return null;
        return fetch(`/api/setlisten/${setlistId}/eintraege`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ noten_ids: noteIds.map(Number) }),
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
            const dependencies = candidate.type === 'upload' || candidate.type === 'rename'
                ? [candidate.songId]
                : candidate.type === 'renameCollection'
                    ? [candidate.collectionId]
                    : candidate.type === 'addSongCollection' || candidate.type === 'removeSongCollection'
                        ? [candidate.songId, candidate.collectionId]
                        : candidate.type === 'updateSetlist'
                            ? [candidate.setlistId]
                            : candidate.type === 'setlistEntries'
                                ? [candidate.setlistId, ...candidate.noteIds]
                                : [];
            let blockedDependency = null;
            for (const dependency of dependencies) {
                const resolved = await resolveOfflineId(dependency);
                if (!lokaleId(resolved)) continue;
                const create = operations.find(item =>
                    (item.localSongId === dependency ||
                        item.localCollectionId === dependency ||
                        item.localSetlistId === dependency ||
                        item.localId === dependency) &&
                    item.status === 'pending'
                );
                if (create) {
                    operation = create;
                    break;
                }
                blockedDependency = dependency;
            }
            if (operation) break;
            if (blockedDependency) {
                await markFailed(candidate, `Abhängiger Offline-Eintrag ${blockedDependency} konnte nicht aufgelöst werden.`);
                continue;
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

        if (['createSong', 'createCollection', 'createSetlist', 'createNote', 'createLink', 'upload']
            .includes(operation.type)) {
            let result;
            try {
                result = await response.json();
            } catch {
                return;
            }
            const remoteId = operation.type === 'createSong' ? result.song_id
                : operation.type === 'createCollection' ? result.sammlung_id
                    : operation.type === 'createSetlist' ? result.setlist_id
                        : operation.type === 'createNote' ? result.notiz_id
                            : operation.type === 'createLink' ? result.link_id : result.noten_id;
            if (!Number.isSafeInteger(Number(remoteId)) || Number(remoteId) < 1) return;
            await completeCreate(operation, Number(remoteId), result.song_id);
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

export async function overlayQueuedCollections(collections) {
    return mergeQueuedCollections(collections, await listOfflineOperations());
}

export function mergeQueuedCollections(collections, operations) {
    const updated = collections.map(collection => {
        const rename = operations
            .filter(operation => operation.type === 'renameCollection' &&
                operation.collectionId === collection.sammlung_id)
            .sort((a, b) => b.createdAt - a.createdAt)[0];
        return rename
            ? { ...collection, ...rename.values, pendingOffline: true }
            : collection;
    });
    const local = operations
        .filter(operation => operation.type === 'createCollection')
        .map(operation => {
            const rename = operations
                .filter(item => item.type === 'renameCollection' &&
                    item.collectionId === operation.localCollectionId)
                .sort((a, b) => b.createdAt - a.createdAt)[0];
            return {
                sammlung_id: operation.localCollectionId,
                ...operation.values,
                ...(rename?.values ?? {}),
                pendingOffline: true,
            };
        });
    return [...updated, ...local];
}

export async function overlayQueuedSetlists(setlists) {
    return mergeQueuedSetlists(setlists, await listOfflineOperations());
}

export function mergeQueuedSetlists(setlists, operations) {
    const updated = setlists.map(setlist => {
        const rename = operations
            .filter(operation => operation.type === 'updateSetlist' &&
                operation.setlistId === setlist.setlist_id)
            .sort((a, b) => b.createdAt - a.createdAt)[0];
        return rename
            ? { ...setlist, ...rename.values, pendingOffline: true }
            : setlist;
    });
    const local = operations
        .filter(operation => operation.type === 'createSetlist')
        .map(operation => {
            const update = operations
                .filter(item => item.type === 'updateSetlist' &&
                    item.setlistId === operation.localSetlistId)
                .sort((a, b) => b.createdAt - a.createdAt)[0];
            const entries = operations
                .filter(item => item.type === 'setlistEntries' &&
                    item.setlistId === operation.localSetlistId)
                .sort((a, b) => b.createdAt - a.createdAt)[0]?.noteIds ?? [];
            return {
                setlist_id: operation.localSetlistId,
                ...operation.values,
                ...(update?.values ?? {}),
                eintraege: entries.map(noten_id => ({ noten_id, pendingOffline: true })),
                anzahl: entries.length,
                pendingOffline: true,
            };
        });
    return [...updated, ...local];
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
