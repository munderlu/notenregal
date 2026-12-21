// backend/src/routes/auth_routes.test.js
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { app } from '../app.js';
import { getDb } from '../db/index.js';

getDb(':memory:');

const PASSWORT = 'test-passwort';

beforeAll(async () => {
    process.env.ADMIN_PASSWORT_HASH = await bcrypt.hash(PASSWORT, 4);
});

beforeEach(() => {
    getDb().prepare('DELETE FROM Sitzungen').run();
});

describe('Auth-Routen', () => {
    it('blockiert /api/songs ohne Cookie und lässt /api/health durch', async () => {
        expect((await request(app).get('/api/health')).status).toBe(200);
        expect((await request(app).get('/api/songs')).status).toBe(401);
        expect((await request(app).get('/api/auth/ich')).status).toBe(401);
    });

    it('lehnt ein falsches Passwort ohne Cookie ab', async () => {
        const res = await request(app).post('/api/auth/login').send({ passwort: 'falsch' });
        expect(res.status).toBe(401);
        expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('erlaubt Login, Zugriff auf geschützte Routen und Logout', async () => {
        const loginRes = await request(app).post('/api/auth/login').send({ passwort: PASSWORT });
        expect(loginRes.status).toBe(200);

        const cookie = loginRes.headers['set-cookie'][0];
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('Secure');
        expect(cookie).toContain('SameSite=Lax');

        expect((await request(app).get('/api/auth/ich').set('Cookie', cookie)).status).toBe(200);
        expect((await request(app).get('/api/songs').set('Cookie', cookie)).status).toBe(200);

        const logoutRes = await request(app).post('/api/auth/logout').set('Cookie', cookie);
        expect(logoutRes.status).toBe(204);

        expect((await request(app).get('/api/songs').set('Cookie', cookie)).status).toBe(401);
    });

    it('weist eine abgelaufene Sitzung ab', async () => {
        const loginRes = await request(app).post('/api/auth/login').send({ passwort: PASSWORT });
        const cookie = loginRes.headers['set-cookie'][0];

        getDb().prepare('UPDATE Sitzungen SET laeuft_ab = ?').run('2000-01-01T00:00:00.000Z');

        expect((await request(app).get('/api/songs').set('Cookie', cookie)).status).toBe(401);
    });
});
