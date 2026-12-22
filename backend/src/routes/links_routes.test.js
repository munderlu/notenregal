import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../app.js';
import { getDb } from '../db/index.js';
import { COOKIE_NAME, sitzungAnlegen } from '../auth.js';

getDb(':memory:');

describe('Sprung-Link-Routen', () => {
    let cookie;
    let notenId;

    beforeEach(() => {
        const db = getDb();
        db.prepare('DELETE FROM Songs').run();
        db.prepare('DELETE FROM Sitzungen').run();
        const songId = db.prepare('INSERT INTO Songs (title) VALUES (?)').run('Testlied').lastInsertRowid;
        notenId = Number(db.prepare('INSERT INTO Noten (song_id, instrument) VALUES (?, ?)')
            .run(songId, 'Klavier').lastInsertRowid);
        cookie = `${COOKIE_NAME}=${sitzungAnlegen()}`;
    });

    it('legt einen Link beim Replay desselben Idempotency-Keys nicht doppelt an', async () => {
        const payload = {
            start_seite: 1,
            start_x: 10,
            start_y: 20,
            ziel_seite: 2,
            ziel_x: 30,
            ziel_y: 40,
        };
        const first = await request(app)
            .post(`/api/noten/${notenId}/links`)
            .set('Cookie', cookie)
            .set('Idempotency-Key', 'offline-link-1')
            .send(payload);
        const retry = await request(app)
            .post(`/api/noten/${notenId}/links`)
            .set('Cookie', cookie)
            .set('Idempotency-Key', 'offline-link-1')
            .send(payload);

        expect(first.status).toBe(201);
        expect(retry.status).toBe(200);
        expect(retry.body.link_id).toBe(first.body.link_id);
        expect(getDb().prepare('SELECT COUNT(*) AS count FROM Links').get().count).toBe(1);
    });
});
