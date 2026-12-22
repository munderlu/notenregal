// Callback, der bei HTTP 401 (Sitzung abgelaufen) aufgerufen wird.
let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
    unauthorizedHandler = fn;
}

async function apiFetch(url, options) {
    const response = await fetch(url, options);
    if (response.status === 401 && unauthorizedHandler) {
        unauthorizedHandler();
    }
    return response;
}

// ------------------------------ Auth --------------------------------------------------

export async function getAuthStatus() {
    const response = await fetch('/api/auth/ich');
    if (response.status === 401) return false;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return true;
}

export async function login(passwort) {
    const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passwort }),
    });

    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${response.status}`);
    }

    return await response.json();
}

export async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
}

export async function getAllSongs() {
    try {
        const response = await apiFetch(`/api/songs`);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        return await response.json();
    }
    catch (err) {
        console.error('Error fetching songs:', err);
        throw err;
    }
}

export async function getAllSammlungen() {
    try {
        const response = await apiFetch(`/api/sammlungen`);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        return await response.json();
    }
    catch (err) {
        console.error('Error fetching sammlungen:', err);
        throw err;
    }
}

// ---------------------------- Songs -------------------------------------------

export async function getSongDetails(song_id) {
    try {
        const response = await apiFetch(`/api/songs/${song_id}`);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`)
        }

        return await response.json();
    } catch (err) {
        console.error('Error fetching song details');
        throw err;
    }
}

export async function addSong(values, idempotencyKey) {
    try {
        const response = await apiFetch('/api/songs', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            },
            body: JSON.stringify(values)
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error("Error adding song: ", err);
        throw err;
    }
}

export async function deleteSong(song_id) {
    try {
        const response = await apiFetch(`/api/songs/${song_id}`, {
            method: 'DELETE',
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return 1;
    } catch (err) {
        console.error("Error deleting song: ", err);
        throw err;
    }
}
export async function updateSong(song_id, values) {
    try {
        const response = await apiFetch(`/api/songs/${song_id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(values),
        });
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            const error = new Error(body.error || `HTTP ${response.status}`);
            error.status = response.status;
            error.body = body;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error("Error updating songs: ", err);
        throw err;
    }
}

export function isNetworkFailure(error) {
    return !navigator.onLine || error instanceof TypeError;
}

export function isRetryableUploadFailure(error) {
    return isNetworkFailure(error) || error.status >= 500 || error.status === 408 || error.status === 429;
}

export function isRetryableRequestFailure(error) {
    return isRetryableUploadFailure(error);
}

// ---------------------------- Sammlungen -------------------------------------------

export async function getSammlungDetails(sammlung_id) {
    try {
        const response = await apiFetch(`/api/sammlungen/${sammlung_id}`);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`)
        }

        return await response.json();
    } catch (err) {
        console.error('Error fetching sammlung details');
        throw err;
    }
}

export async function addSammlung(values, idempotencyKey) {
    try {
        const response = await apiFetch('/api/sammlungen', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            },
            body: JSON.stringify(values),
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error('Error adding Sammlung: ', err);
        throw (err);
    }
}

export async function deleteSammlung(sammlung_id) {
    try {
        const response = await apiFetch(`/api/sammlungen/${sammlung_id}`, {
            method: 'DELETE',
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return 1;
    } catch (err) {
        console.error("Error deleting sammlung: ", err);
        throw err;
    }
}
export async function updateSammlung(sammlung_id, values) {
    try {
        const response = await apiFetch(`/api/sammlungen/${sammlung_id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(values),
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error("Error updating sammlung: ", err);
        throw err;
    }
}

// --------------------------- Song - Sammlung ------------------------------------------

export async function addSongToSammlung(song_id, sammlung_id) {
    try {
        const response = await apiFetch(`/api/sammlungen/${sammlung_id}/songs/${song_id}`, {
            method: 'PUT',
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }
    } catch (err) {
        console.error("Error adding song to sammlung: ", err);
        throw err;
    }
}

export async function deleteSongFromSammlung(song_id, sammlung_id) {
    try {
        const response = await apiFetch(`/api/sammlungen/${sammlung_id}/songs/${song_id}`, {
            method: 'DELETE',
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }
    } catch (err) {
        console.error("Error removing song from sammlung: ", err);
        throw err;
    }
}

// ------------------------------ Noten ---------------------------------------------

export async function uploadNoten(song_id, formData, idempotencyKey) {
    try {
        const response = await apiFetch(`/api/noten/upload/${song_id}`, {
            method: 'POST',
            headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
            body: formData // Kein Header für Content-Type manuell setzen!
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error('Upload fehlgeschlagen:', err);
        throw err;
    }
}

export async function getNoten(song_id) {
    try {
        const response = await apiFetch(`/api/noten/${song_id}`);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`)
        }

        return await response.json();
    } catch (err) {
        console.error('Error fetching noten');
        throw err;
    }
}

// URL zum Anzeigen (inline) bzw. Herunterladen (download = true) einer PDF
export function getNotenUrl(noten_id, download = false, mitNotizen = false) {
    const params = new URLSearchParams();
    if (download) params.set('download', '');
    if (mitNotizen) params.set('notizen', '1');
    const query = params.toString();
    return `/api/noten/download/${noten_id}${query ? `?${query}` : ''}`;
}

export async function updateNoten(noten_id, values) {
    try {
        const response = await apiFetch(`/api/noten/${noten_id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(values),
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error("Error updating noten: ", err);
        throw err;
    }
}

export async function deleteNoten(noten_id) {
    try {
        const response = await apiFetch(`/api/noten/${noten_id}`, {
            method: 'DELETE',
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return 1;
    } catch (err) {
        console.error("Error deleting noten: ", err);
        throw err;
    }
}

export async function getAlleNoten() {
    try {
        const response = await apiFetch('/api/noten');
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        return await response.json();
    } catch (err) {
        console.error('Error fetching alle noten:', err);
        throw err;
    }
}

// ------------------------------ Setlisten ---------------------------------------------

export async function getAllSetlisten() {
    try {
        const response = await apiFetch('/api/setlisten');
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        return await response.json();
    } catch (err) {
        console.error('Error fetching setlisten:', err);
        throw err;
    }
}

export async function getSetlistDetails(setlist_id) {
    try {
        const response = await apiFetch(`/api/setlisten/${setlist_id}`);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        return await response.json();
    } catch (err) {
        console.error('Error fetching setlist details:', err);
        throw err;
    }
}

export async function addSetlist(values, idempotencyKey) {
    try {
        const response = await apiFetch('/api/setlisten', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            },
            body: JSON.stringify(values),
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error('Error adding setlist:', err);
        throw err;
    }
}

export async function updateSetlist(setlist_id, values) {
    try {
        const response = await apiFetch(`/api/setlisten/${setlist_id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(values),
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error('Error updating setlist:', err);
        throw err;
    }
}

export async function deleteSetlist(setlist_id) {
    try {
        const response = await apiFetch(`/api/setlisten/${setlist_id}`, {
            method: 'DELETE',
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        return 1;
    } catch (err) {
        console.error('Error deleting setlist:', err);
        throw err;
    }
}

// Speichert die komplette Reihenfolge einer Setlist und liefert die Einträge zurück
export async function saveSetlistEintraege(setlist_id, noten_ids) {
    try {
        const response = await apiFetch(`/api/setlisten/${setlist_id}/eintraege`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ noten_ids }),
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}`);
            error.status = response.status;
            throw error;
        }

        return await response.json();
    } catch (err) {
        console.error('Error saving setlist eintraege:', err);
        throw err;
    }
}

// Seiten einer Note für den Viewer: [{ nr, breite, hoehe, fertig }] (Größe in PDF-Punkten)
export async function getNotenSeiten(noten_id) {
    try {
        const response = await apiFetch(`/api/noten/${noten_id}/seiten`);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        return (await response.json()).seiten;
    } catch (err) {
        console.error('Error fetching noten seiten:', err);
        throw err;
    }
}

// Bild einer Seite (wird bei Bedarf auf dem Server erzeugt)
export function getSeitenBildUrl(noten_id, nr) {
    return `/api/noten/${noten_id}/seiten/${nr}`;
}

// ------------------------------ Notizen -----------------------------------------------

export async function getNotizen(noten_id) {
    const response = await apiFetch(`/api/noten/${noten_id}/notizen`);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
}

export async function addNotiz(noten_id, notiz, idempotencyKey) {
    const response = await apiFetch(`/api/noten/${noten_id}/notizen`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: JSON.stringify(notiz),
    });
    if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return await response.json();
}

export async function deleteNotiz(notiz_id) {
    const response = await apiFetch(`/api/notizen/${notiz_id}`, {
        method: 'DELETE',
    });
    if (response.status === 404) return;
    if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
    }
}

// Positions-Links zwischen zwei Stellen in einer Note
export async function getNotenLinks(noten_id) {
    const response = await apiFetch(`/api/noten/${noten_id}/links`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
}

export async function addNotenLink(noten_id, link, idempotencyKey) {
    const response = await apiFetch(`/api/noten/${noten_id}/links`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: JSON.stringify(link),
    });
    if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return await response.json();
}

export async function deleteNotenLink(link_id) {
    const response = await apiFetch(`/api/links/${link_id}`, { method: 'DELETE' });
    if (response.status === 404) return;
    if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
    }
}
