// backend/src/routes/notizen_routes.test.js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../app.js';
import { getDb } from '../db/index.js';
import { COOKIE_NAME, sitzungAnlegen } from '../auth.js';

getDb(':memory:');

function erstelleNoten() {
    const db = getDb();
    const song = db.prepare('INSERT INTO Songs (title) VALUES (?)').run('Testlied');
    const noten_id = Number(db.prepare('INSERT INTO Noten (song_id, instrument) VALUES (?, ?)')
        .run(song.lastInsertRowid, 'Klavier').lastInsertRowid);
    return { song_id: Number(song.lastInsertRowid), noten_id };
}

describe('Notizen-Routen', () => {
    let cookie;

    beforeEach(() => {
        const db = getDb();
        db.prepare('DELETE FROM Songs').run();
        db.prepare('DELETE FROM Sitzungen').run();
        cookie = `${COOKIE_NAME}=${sitzungAnlegen()}`;
    });

    it('erlaubt Anlegen, Lesen (auch nach Seite), Löschen und liefert notizen_anzahl', async () => {
        const { song_id, noten_id } = erstelleNoten();

        const p1 = await request(app)
            .post(`/api/noten/${noten_id}/notizen`)
            .set('Cookie', cookie)
            .send({ seite: 1, typ: 'freihand', daten: { punkte: [[10, 20], [30, 40]], farbe: '#1c1f22', staerke: 3 } });
        expect(p1.status).toBe(201);

        const p2 = await request(app)
            .post(`/api/noten/${noten_id}/notizen`)
            .set('Cookie', cookie)
            .send({ seite: 2, typ: 'freihand', daten: { punkte: [[5, 15]], farbe: '#b42318', staerke: 4 } });
        expect(p2.status).toBe(201);

        const notenListe = await request(app).get(`/api/noten/${song_id}`).set('Cookie', cookie);
        expect(notenListe.status).toBe(200);
        expect(notenListe.body[0].notizen_anzahl).toBe(2);

        const alle = await request(app).get(`/api/noten/${noten_id}/notizen`).set('Cookie', cookie);
        expect(alle.status).toBe(200);
        expect(alle.body).toHaveLength(2);

        const seite2 = await request(app).get(`/api/noten/${noten_id}/notizen?seite=2`).set('Cookie', cookie);
        expect(seite2.body).toHaveLength(1);
        expect(seite2.body[0].daten.farbe).toBe('#b42318');

        expect((await request(app).delete(`/api/notizen/${p1.body.notiz_id}`).set('Cookie', cookie)).status).toBe(204);
        expect((await request(app).get(`/api/noten/${noten_id}/notizen`).set('Cookie', cookie)).body).toHaveLength(1);
    });

    it('ist ohne Cookie geschützt und löscht Notizen per Cascade mit der Note', async () => {
        const { noten_id } = erstelleNoten();
        expect((await request(app).get(`/api/noten/${noten_id}/notizen`)).status).toBe(401);

        await request(app)
            .post(`/api/noten/${noten_id}/notizen`)
            .set('Cookie', cookie)
            .send({ seite: 1, typ: 'freihand', daten: { punkte: [[1, 2], [3, 4]], farbe: '#1c1f22', staerke: 2 } });

        getDb().prepare('DELETE FROM Noten WHERE noten_id = ?').run(noten_id);
        expect(getDb().prepare('SELECT * FROM Notizen').all()).toEqual([]);
    });

    it('lehnt Textnotizen, ungültige Eingaben und unbekannte Noten ab', async () => {
        const { noten_id } = erstelleNoten();
        expect((await request(app).get('/api/noten/9999/notizen').set('Cookie', cookie)).status).toBe(404);
        expect((await request(app).post(`/api/noten/${noten_id}/notizen`).set('Cookie', cookie)
            .send({ seite: 1, typ: 'text', daten: { x: 1, y: 2, text: 'Hi' } })).status).toBe(400);
        expect((await request(app).post(`/api/noten/${noten_id}/notizen`).set('Cookie', cookie)
            .send({ seite: 0, typ: 'freihand', daten: { punkte: [[1, 2]], staerke: 2 } })).status).toBe(400);
        expect((await request(app).post(`/api/noten/${noten_id}/notizen`).set('Cookie', cookie)
            .send({ seite: 1, typ: 'freihand', daten: { punkte: [], staerke: 2 } })).status).toBe(400);
    });

    it('legt eine Notiz bei erneutem POST mit demselben Idempotency-Key nur einmal an', async () => {
        const { noten_id } = erstelleNoten();
        const payload = {
            seite: 1,
            typ: 'freihand',
            daten: { punkte: [[10, 20]], farbe: '#1c1f22', staerke: 3 },
        };
        const first = await request(app)
            .post(`/api/noten/${noten_id}/notizen`)
            .set('Cookie', cookie)
            .set('Idempotency-Key', 'offline-note-1')
            .send(payload);
        const retry = await request(app)
            .post(`/api/noten/${noten_id}/notizen`)
            .set('Cookie', cookie)
            .set('Idempotency-Key', 'offline-note-1')
            .send(payload);

        expect(first.status).toBe(201);
        expect(retry.status).toBe(200);
        expect(retry.body.notiz_id).toBe(first.body.notiz_id);
        expect(getDb().prepare('SELECT COUNT(*) AS count FROM Notizen').get().count).toBe(1);
    });
});
