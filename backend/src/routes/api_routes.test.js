// backend/src/routes/api_routes.test.js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../app.js';
import { getDb } from '../db/index.js';
import { COOKIE_NAME, sitzungAnlegen } from '../auth.js';

// Eigene, leere In-Memory-Datenbank für diesen Test (nur beim ersten Aufruf relevant).
getDb(':memory:');

describe('Songs-Routen', () => {
    let cookie;

    beforeEach(() => {
        getDb().prepare('DELETE FROM Songs').run();
        getDb().prepare('DELETE FROM Song_Sammlung').run();
        getDb().prepare('DELETE FROM Sammlungen').run();
        getDb().prepare('DELETE FROM Sitzungen').run();
        cookie = `${COOKIE_NAME}=${sitzungAnlegen()}`;
    });

    describe('Idempotente offlinefähige Stammdaten', () => {
        let cookie;

        beforeEach(() => {
            getDb().prepare('DELETE FROM Songs').run();
            getDb().prepare('DELETE FROM Song_Sammlung').run();
            getDb().prepare('DELETE FROM Sammlungen').run();
            getDb().prepare('DELETE FROM Setlisten').run();
            getDb().prepare('DELETE FROM Sitzungen').run();
            cookie = `${COOKIE_NAME}=${sitzungAnlegen()}`;
        });

        it('legt eine Sammlung bei erneutem Request-Key nur einmal an', async () => {
            const first = await request(app)
                .post('/api/sammlungen')
                .set('Cookie', cookie)
                .set('Idempotency-Key', 'collection-request-1')
                .send({ name: 'Probe' });
            const replay = await request(app)
                .post('/api/sammlungen')
                .set('Cookie', cookie)
                .set('Idempotency-Key', 'collection-request-1')
                .send({ name: 'Probe' });

            expect(first.status).toBe(201);
            expect(replay.status).toBe(200);
            expect(replay.body.sammlung_id).toBe(first.body.sammlung_id);
        });

        it('legt eine Setlist bei erneutem Request-Key nur einmal an', async () => {
            const values = { name: 'Sommerprobe', datum: '2026-07-01' };
            const first = await request(app)
                .post('/api/setlisten')
                .set('Cookie', cookie)
                .set('Idempotency-Key', 'setlist-request-1')
                .send(values);
            const replay = await request(app)
                .post('/api/setlisten')
                .set('Cookie', cookie)
                .set('Idempotency-Key', 'setlist-request-1')
                .send(values);

            expect(first.status).toBe(201);
            expect(replay.status).toBe(200);
            expect(replay.body.setlist_id).toBe(first.body.setlist_id);
        });
    });

    it('GET /api/songs liefert eine leere Liste', async () => {
        const res = await request(app).get('/api/songs').set('Cookie', cookie);
        expect(res.status).toBe(200);
        expect(res.body).toEqual([]);
    });

    it('POST /api/songs legt einen Song an und liefert ihn zurück', async () => {
        const res = await request(app)
            .post('/api/songs')
            .set('Cookie', cookie)
            .send({ title: 'Für Elise', composer: 'Beethoven' });

        expect(res.status).toBe(201);
        expect(res.body.song_id).toBeGreaterThan(0);
        expect(res.body.title).toBe('Für Elise');
        expect(res.body.composer).toBe('Beethoven');
    });

    it('POST /api/songs speichert fehlenden Composer als NULL', async () => {
        const res = await request(app).post('/api/songs').set('Cookie', cookie).send({ title: 'Ohne Komponist' });

        expect(res.status).toBe(201);
        expect(res.body.composer).toBeNull();
    });

    it('POST /api/songs legt bei Wiederholung desselben Idempotency-Keys keinen doppelten Song an', async () => {
        const values = { title: 'Wiederholung', composer: 'Test' };
        const first = await request(app)
            .post('/api/songs')
            .set('Cookie', cookie)
            .set('Idempotency-Key', 'offline-song-1')
            .send(values);
        const retry = await request(app)
            .post('/api/songs')
            .set('Cookie', cookie)
            .set('Idempotency-Key', 'offline-song-1')
            .send(values);

        expect(first.status).toBe(201);
        expect(retry.status).toBe(200);
        expect(retry.body.song_id).toBe(first.body.song_id);
        expect(getDb().prepare('SELECT COUNT(*) AS count FROM Songs').get().count).toBe(1);
    });

    it('lehnt einen Idempotency-Key für einen anderen Song-Inhalt ab', async () => {
        await request(app)
            .post('/api/songs')
            .set('Cookie', cookie)
            .set('Idempotency-Key', 'offline-song-mismatch')
            .send({ title: 'Erster Titel' });
        const retry = await request(app)
            .post('/api/songs')
            .set('Cookie', cookie)
            .set('Idempotency-Key', 'offline-song-mismatch')
            .send({ title: 'Anderer Titel' });

        expect(retry.status).toBe(409);
        expect(getDb().prepare('SELECT COUNT(*) AS count FROM Songs').get().count).toBe(1);
    });

    it('POST /api/songs antwortet mit 400, wenn der Titel fehlt', async () => {
        const res = await request(app).post('/api/songs').set('Cookie', cookie).send({ composer: 'Niemand' });

        expect(res.status).toBe(400);
        expect(res.body.error).toBeDefined();
    });

    it('PUT /api/songs/:id verweigert veraltete Offline-Änderungen und liefert den aktuellen Stand', async () => {
        const created = await request(app)
            .post('/api/songs')
            .set('Cookie', cookie)
            .send({ title: 'Ursprünglicher Titel', composer: 'Komponist' });

        const remoteEdit = await request(app)
            .put(`/api/songs/${created.body.song_id}`)
            .set('Cookie', cookie)
            .send({ title: 'Remote-Titel', expected_version: created.body.version });
        expect(remoteEdit.status).toBe(200);
        expect(remoteEdit.body.version).toBe(created.body.version + 1);

        const staleEdit = await request(app)
            .put(`/api/songs/${created.body.song_id}`)
            .set('Cookie', cookie)
            .send({ title: 'Offline-Titel', expected_version: created.body.version });
        expect(staleEdit.status).toBe(409);
        expect(staleEdit.body.currentSong.title).toBe('Remote-Titel');
        expect(staleEdit.body.currentSong.version).toBe(remoteEdit.body.version);
    });

    it('GET /api/songs/:sammlung filtert nach Sammlung', async () => {
        const db = getDb();
        const song = await request(app).post('/api/songs').set('Cookie', cookie).send({ title: 'Chorlied' });
        const sammlung = db.prepare('INSERT INTO Sammlungen (name) VALUES (?)').run('Weihnachtschor');
        db.prepare('INSERT INTO Song_Sammlung (song_id, sammlung_id) VALUES (?, ?)')
            .run(song.body.song_id, sammlung.lastInsertRowid);

        const songDetails = await request(app)
            .get(`/api/songs/${song.body.song_id}`)
            .set('Cookie', cookie);
        expect(songDetails.status).toBe(200);
        expect(songDetails.body.title).toBe('Chorlied');

        const inSammlung = await request(app).get('/api/songs/Weihnachtschor').set('Cookie', cookie);
        expect(inSammlung.status).toBe(200);
        expect(inSammlung.body).toHaveLength(1);
        expect(inSammlung.body[0].title).toBe('Chorlied');

        const ohneSammlung = await request(app).get('/api/songs/Gesangsverein').set('Cookie', cookie);
        expect(ohneSammlung.status).toBe(200);
        expect(ohneSammlung.body).toEqual([]);
    });
});
