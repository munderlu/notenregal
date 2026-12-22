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

async function fetchOrReuse(url) {
    const request = new Request(url, { credentials: 'same-origin' });
    const cache = await caches.open(CONTENT_CACHE);
    const cached = await cache.match(request);
    if (cached) return { response: cached, reused: true };
    return { response: await fetchAndCache(url), reused: false };
}

async function cacheNote(note) {
    const failures = [];
    let reusedAssets = 0;
    let totalAssets = 0;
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
            totalAssets += 1;
            const result = await fetchOrReuse(url);
            if (result.reused) reusedAssets += 1;
        } catch (error) {
            failures.push({ message: error.message, status: error.status });
        }
    }));

    if (failures.some(error => error.status === 401)) {
        return { failures, alreadyCached: false };
    }

    try {
        totalAssets += 1;
        const info = await fetchOrReuse(`/api/noten/${note.noten_id}/seiten`);
        if (info.reused) reusedAssets += 1;
        const response = info.response;
        const { seiten } = await response.json();
        await Promise.all(seiten.map(async page => {
            try {
                totalAssets += 1;
                const result = await fetchOrReuse(`/api/noten/${note.noten_id}/seiten/${page.nr}`);
                if (result.reused) reusedAssets += 1;
            } catch (error) {
                failures.push({ message: error.message, status: error.status });
            }
        }));
    } catch (error) {
        failures.push({ message: error.message, status: error.status });
    }

    return {
        failures,
        alreadyCached: failures.length === 0 && reusedAssets === totalAssets,
    };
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
    let alreadyCached = 0;
    let next = 0;
    let authExpired = false;

    onProgress({ stage: 'notes', total: notes.length, completed, alreadyCached, failed });
    async function worker() {
        while (next < notes.length && !authExpired) {
            const note = notes[next++];
            const result = await cacheNote(note);
            if (result.failures.length) {
                failed.push({
                    title: `${note.title} — ${note.instrument}`,
                    errors: result.failures,
                });
            }
            if (result.alreadyCached) alreadyCached += 1;
            if (result.failures.some(error => error.status === 401)) authExpired = true;
            completed += 1;
            onProgress({
                stage: 'notes',
                total: notes.length,
                completed,
                alreadyCached,
                failed: [...failed],
            });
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
                await fetchOrReuse(item.url);
            } catch (error) {
                failed.push({ title: item.title, errors: [{ message: error.message, status: error.status }] });
                if (error.status === 401) authExpired = true;
            }
            relatedCompleted += 1;
            onProgress({
                stage: 'related',
                total: related.length,
                completed: relatedCompleted,
                alreadyCached,
                failed: [...failed],
            });
        }
    }

    await Promise.all(Array.from({ length: Math.min(related.length, 2) }, relatedWorker));
    return { total: notes.length, completed, alreadyCached, failed };
}
