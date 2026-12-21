// backend/src/routes/setlist_routes.test.js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../app.js';
import { getDb } from '../db/index.js';
import { COOKIE_NAME, sitzungAnlegen } from '../auth.js';

getDb(':memory:');

// Legt einen Song mit Noten direkt in der Datenbank an (ohne WebDAV-Upload)
function noten(title, instrument) {
    const db = getDb();
    const song = db.prepare('INSERT INTO Songs (title) VALUES (?)').run(title);
    return Number(db.prepare('INSERT INTO Noten (song_id, instrument) VALUES (?, ?)')
        .run(song.lastInsertRowid, instrument).lastInsertRowid);
}

describe('Setlisten-Routen', () => {
    let cookie;

    beforeEach(() => {
        const db = getDb();
        db.prepare('DELETE FROM Setlisten').run();
        db.prepare('DELETE FROM Songs').run();
        db.prepare('DELETE FROM Sitzungen').run();
        cookie = `${COOKIE_NAME}=${sitzungAnlegen()}`;
    });

    it('legt eine Setlist an und listet sie mit Anzahl', async () => {
        const res = await request(app).post('/api/setlisten').set('Cookie', cookie).send({ name: ' Sommerkonzert ', datum: '2026-07-04' });
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ name: 'Sommerkonzert', datum: '2026-07-04', anzahl: 0 });

        const liste = await request(app).get('/api/setlisten').set('Cookie', cookie);
        expect(liste.body).toHaveLength(1);
        expect(liste.body[0].anzahl).toBe(0);
    });

    it('lehnt fehlenden Namen und kaputtes Datum ab', async () => {
        expect((await request(app).post('/api/setlisten').set('Cookie', cookie).send({ datum: '2026-07-04' })).status).toBe(400);
        expect((await request(app).post('/api/setlisten').set('Cookie', cookie).send({ name: 'X', datum: '4.7.2026' })).status).toBe(400);
    });

    it('speichert Einträge in Reihenfolge, auch doppelte', async () => {
        const a = noten('Halleluja', 'Klavier');
        const b = noten('Amazing Grace', 'Gitarre');
        const { body: setlist } = await request(app).post('/api/setlisten').set('Cookie', cookie).send({ name: 'Gottesdienst' });

        const res = await request(app)
            .put(`/api/setlisten/${setlist.setlist_id}/eintraege`)
            .set('Cookie', cookie)
            .send({ noten_ids: [b, a, b] });
        expect(res.status).toBe(200);
        expect(res.body.map(e => [e.position, e.title])).toEqual([
            [1, 'Amazing Grace'], [2, 'Halleluja'], [3, 'Amazing Grace'],
        ]);

        // Umsortieren ersetzt die alte Reihenfolge komplett
        await request(app).put(`/api/setlisten/${setlist.setlist_id}/eintraege`).set('Cookie', cookie).send({ noten_ids: [a] });
        const detail = await request(app).get(`/api/setlisten/${setlist.setlist_id}`).set('Cookie', cookie);
        expect(detail.body.eintraege).toHaveLength(1);
        expect(detail.body.eintraege[0]).toMatchObject({ position: 1, instrument: 'Klavier' });
    });

    it('lehnt unbekannte Noten ab und lässt die Setlist unverändert', async () => {
        const a = noten('Halleluja', 'Klavier');
        const { body: setlist } = await request(app).post('/api/setlisten').set('Cookie', cookie).send({ name: 'Probe' });
        await request(app).put(`/api/setlisten/${setlist.setlist_id}/eintraege`).set('Cookie', cookie).send({ noten_ids: [a] });

        const res = await request(app).put(`/api/setlisten/${setlist.setlist_id}/eintraege`).set('Cookie', cookie).send({ noten_ids: [a, 9999] });
        expect(res.status).toBe(400);
        const detail = await request(app).get(`/api/setlisten/${setlist.setlist_id}`).set('Cookie', cookie);
        expect(detail.body.eintraege).toHaveLength(1);
    });

    it('bearbeitet und löscht eine Setlist; Löschen der Noten entfernt den Eintrag', async () => {
        const a = noten('Halleluja', 'Klavier');
        const { body: setlist } = await request(app).post('/api/setlisten').set('Cookie', cookie).send({ name: 'Probe', datum: '2026-01-01' });
        await request(app).put(`/api/setlisten/${setlist.setlist_id}/eintraege`).set('Cookie', cookie).send({ noten_ids: [a] });

        const geaendert = await request(app).put(`/api/setlisten/${setlist.setlist_id}`).set('Cookie', cookie).send({ name: 'Generalprobe', datum: '' });
        expect(geaendert.body).toMatchObject({ name: 'Generalprobe', datum: null });

        getDb().prepare('DELETE FROM Noten WHERE noten_id = ?').run(a);
        const detail = await request(app).get(`/api/setlisten/${setlist.setlist_id}`).set('Cookie', cookie);
        expect(detail.body.eintraege).toEqual([]);

        expect((await request(app).delete(`/api/setlisten/${setlist.setlist_id}`).set('Cookie', cookie)).status).toBe(204);
        expect((await request(app).get(`/api/setlisten/${setlist.setlist_id}`).set('Cookie', cookie)).status).toBe(404);
    });

    it('GET /api/noten liefert alle Noten mit Songtitel', async () => {
        noten('Halleluja', 'Klavier');
        const res = await request(app).get('/api/noten').set('Cookie', cookie);
        expect(res.status).toBe(200);
        expect(res.body[0]).toMatchObject({ title: 'Halleluja', instrument: 'Klavier' });
    });
});
