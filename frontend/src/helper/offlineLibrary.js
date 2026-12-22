const CONTENT_CACHE = 'notenregal-content-v1';

async function fetchAndCache(url) {
    const request = new Request(url, { credentials: 'same-origin' });
    const response = await fetch(request);
    if (!response.ok) {
        const error = new Error(`HTTP ${response.status}: ${url}`);
        error.status = response.status;
        throw error;
    }

    const cache = await caches.open(CONTENT_CACHE);
    await cache.put(request, response.clone());
    return response;
}

async function cacheNote(note) {
    const failures = [];
    const assets = [
        `/api/songs/${note.song_id}`,
        `/api/noten/${note.song_id}`,
        `/api/noten/${note.noten_id}/notizen`,
        `/api/noten/${note.noten_id}/links`,
        `/api/noten/download/${note.noten_id}`,
        `/api/noten/download/${note.noten_id}?notizen=1`,
    ];

    await Promise.all(assets.map(async url => {
        try {
            await fetchAndCache(url);
        } catch (error) {
            failures.push({ message: error.message, status: error.status });
        }
    }));

    if (failures.some(error => error.status === 401)) return failures;

    try {
        const response = await fetchAndCache(`/api/noten/${note.noten_id}/seiten`);
        const { seiten } = await response.json();
        for (const page of seiten) {
            try {
                await fetchAndCache(`/api/noten/${note.noten_id}/seiten/${page.nr}`);
            } catch (error) {
                failures.push({ message: error.message, status: error.status });
            }
        }
    } catch (error) {
        failures.push({ message: error.message, status: error.status });
    }

    return failures;
}

export async function cacheEntireLibrary(onProgress) {
    const [notesResponse, songsResponse, collectionsResponse, setlistsResponse] = await Promise.all([
        fetchAndCache('/api/noten'),
        fetchAndCache('/api/songs'),
        fetchAndCache('/api/sammlungen'),
        fetchAndCache('/api/setlisten'),
    ]);
    const [notes, collections, setlists] = await Promise.all([
        notesResponse.json(),
        collectionsResponse.json(),
        setlistsResponse.json(),
    ]);
    await songsResponse.json();
    const related = [
        ...collections.map(item => ({
            url: `/api/sammlungen/${item.sammlung_id}`,
            title: `Sammlung: ${item.name}`,
        })),
        ...setlists.map(item => ({
            url: `/api/setlisten/${item.setlist_id}`,
            title: `Setliste: ${item.name}`,
        })),
    ];
    const failed = [];
    let completed = 0;
    let next = 0;
    let authExpired = false;

    onProgress({ stage: 'notes', total: notes.length, completed, failed });
    async function worker() {
        while (next < notes.length && !authExpired) {
            const note = notes[next++];
            const errors = await cacheNote(note);
            if (errors.length) {
                failed.push({
                    title: `${note.title} — ${note.instrument}`,
                    errors,
                });
            }
            if (errors.some(error => error.status === 401)) authExpired = true;
            completed += 1;
            onProgress({ stage: 'notes', total: notes.length, completed, failed: [...failed] });
        }
    }

    await Promise.all(Array.from({ length: Math.min(notes.length, 2) }, worker));

    let relatedCompleted = 0;
    onProgress({
        stage: 'related',
        total: related.length,
        completed: relatedCompleted,
        failed: [...failed],
    });
    next = 0;
    async function relatedWorker() {
        while (next < related.length && !authExpired) {
            const item = related[next++];
            try {
                await fetchAndCache(item.url);
            } catch (error) {
                failed.push({ title: item.title, errors: [{ message: error.message, status: error.status }] });
                if (error.status === 401) authExpired = true;
            }
            relatedCompleted += 1;
            onProgress({
                stage: 'related',
                total: related.length,
                completed: relatedCompleted,
                failed: [...failed],
            });
        }
    }

    await Promise.all(Array.from({ length: Math.min(related.length, 2) }, relatedWorker));
    return { total: notes.length, completed, failed };
}
