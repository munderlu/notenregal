import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../webdav.js', () => ({
    webdavClient: { putFileContents: vi.fn() },
    notenPfad: id => `Notenfiles/${id}.pdf`,
    deleteNotenFile: vi.fn(),
}));
vi.mock('../seiten.js', () => ({
    lokalesPdf: vi.fn(),
    speichereLokal: vi.fn(() => Promise.resolve()),
    seitenInfo: vi.fn(),
    seiteFertig: vi.fn(),
    seitenBild: vi.fn(),
    vorbereiten: vi.fn(() => Promise.resolve()),
    entferneSeiten: vi.fn(),
}));

import { app } from '../app.js';
import { getDb } from '../db/index.js';
import { COOKIE_NAME, sitzungAnlegen } from '../auth.js';
import { webdavClient } from '../webdav.js';

getDb(':memory:');

describe('idempotente Noten-Uploads', () => {
    let cookie;
    let songId;

    beforeEach(() => {
        const db = getDb();
        db.prepare('DELETE FROM Songs').run();
        db.prepare('DELETE FROM Sitzungen').run();
        songId = Number(db.prepare('INSERT INTO Songs (title) VALUES (?)').run('Testlied').lastInsertRowid);
        cookie = `${COOKIE_NAME}=${sitzungAnlegen()}`;
        webdavClient.putFileContents.mockReset().mockResolvedValue();
    });

    const upload = (key, pdf = Buffer.from('%PDF-1.4 Test')) => request(app)
        .post(`/api/noten/upload/${songId}`)
        .set('Cookie', cookie)
        .set('Idempotency-Key', key)
        .field('instrument', 'Klavier')
        .attach('pdfFile', pdf, { filename: 'noten.pdf', contentType: 'application/pdf' });

    it('reuses the same note when a successful POST is retried', async () => {
        const first = await upload('upload-success');
        const retry = await upload('upload-success');

        expect(first.status).toBe(201);
        expect(retry.status).toBe(200);
        expect(retry.body.noten_id).toBe(first.body.noten_id);
        expect(getDb().prepare('SELECT COUNT(*) AS count FROM Noten').get().count).toBe(1);
        expect(webdavClient.putFileContents).toHaveBeenCalledTimes(1);
    });

    it('keeps an incomplete reservation hidden and resumes it on retry', async () => {
        webdavClient.putFileContents.mockRejectedValueOnce(new Error('WebDAV temporarily unavailable'));

        const first = await upload('upload-retry');
        expect(first.status).toBe(500);
        expect((await request(app).get('/api/noten').set('Cookie', cookie)).body).toEqual([]);

        const retry = await upload('upload-retry');
        expect(retry.status).toBe(200);
        expect(getDb().prepare('SELECT COUNT(*) AS count FROM Noten').get().count).toBe(1);
        expect(getDb().prepare("SELECT upload_state FROM Noten").get().upload_state).toBe('ready');
        expect(webdavClient.putFileContents).toHaveBeenCalledTimes(2);
    });

    it('rejects reusing a key for different PDF content', async () => {
        await upload('upload-content');
        const mismatched = await upload('upload-content', Buffer.from('%PDF-1.4 Different'));

        expect(mismatched.status).toBe(409);
        expect(getDb().prepare('SELECT COUNT(*) AS count FROM Noten').get().count).toBe(1);
        expect(webdavClient.putFileContents).toHaveBeenCalledTimes(1);
    });
});
