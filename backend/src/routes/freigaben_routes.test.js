import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { app } from '../app.js';
import { getDb } from '../db/index.js';
import { COOKIE_NAME, sitzungAnlegen } from '../auth.js';

vi.mock('../seiten.js', () => {
    const pdfPath = new URL('./freigaben_routes.test.js', import.meta.url).pathname;
    return {
        lokalesPdf: vi.fn(async () => pdfPath),
        speichereLokal: vi.fn(),
        seitenInfo: vi.fn(async () => ({ seiten: [{ breite: 612, hoehe: 792 }] })),
        seiteFertig: vi.fn(async () => true),
        seitenBild: vi.fn(async () => pdfPath),
        vorbereiten: vi.fn(async () => {}),
        entferneSeiten: vi.fn(async () => {}),
    };
});

vi.mock('../notizen.js', () => ({
    exportiereMitNotizen: vi.fn(async () => Buffer.from('annotated-pdf')),
    validiereNotiz: vi.fn(() => ({ daten: [], typ: 'freihand' })),
}));

getDb(':memory:');

describe('Freigaben', () => {
    let cookie;
    let songId;
    let noteId;
    let otherNoteId;

    beforeEach(() => {
        const db = getDb();
        db.prepare('DELETE FROM Songs').run();
        db.prepare('DELETE FROM Freigaben').run();
        db.prepare('DELETE FROM Sitzungen').run();
        songId = Number(db.prepare('INSERT INTO Songs (title, composer) VALUES (?, ?)')
            .run('Teststück', 'Komponistin').lastInsertRowid);
        noteId = Number(db.prepare('INSERT INTO Noten (song_id, instrument) VALUES (?, ?)')
            .run(songId, 'Klavier').lastInsertRowid);
        otherNoteId = Number(db.prepare('INSERT INTO Songs (title) VALUES (?)')
            .run('Nicht geteilt').lastInsertRowid);
        otherNoteId = Number(db.prepare('INSERT INTO Noten (song_id, instrument) VALUES (?, ?)')
            .run(otherNoteId, 'Flöte').lastInsertRowid);
        cookie = `${COOKIE_NAME}=${sitzungAnlegen()}`;
    });

    it('erstellt ein nicht erratbares capability link und gibt nur ausgewählte Noten frei', async () => {
        const created = await request(app)
            .post('/api/freigaben')
            .set('Cookie', cookie)
            .send({ title: 'Probe', noten_ids: [noteId] });

        expect(created.status).toBe(201);
        const link = created.body.link.split('/').at(-1);
        expect(link).toMatch(/^[A-Za-z0-9_-]{40,64}$/);
        expect(getDb().prepare('SELECT link FROM Freigaben').get().link).not.toBe(link);
        expect(getDb().prepare('SELECT link FROM Freigaben').get().link).toHaveLength(64);

        const publicView = await request(app).get(`/api/freigaben/${link}`);
        expect(publicView.status).toBe(200);
        expect(publicView.body.noten).toEqual([
            expect.objectContaining({ noten_id: noteId, title: 'Teststück', instrument: 'Klavier' }),
        ]);
        expect(publicView.headers['cache-control']).toBe('no-store');
        expect(publicView.headers['referrer-policy']).toBe('no-referrer');

        expect((await request(app).get(`/api/freigaben/${link}/noten/${otherNoteId}/notizen`)).status).toBe(404);
        expect((await request(app).post(`/api/freigaben/${link}/noten/${noteId}/notizen`).send({})).status).toBe(401);
    });

    it('löst Song-, Sammlungs- und Setlist-Referenzen in freigegebene Noten auf', async () => {
        const db = getDb();
        const collectionId = Number(db.prepare('INSERT INTO Sammlungen (name) VALUES (?)')
            .run('Sammlung').lastInsertRowid);
        db.prepare('INSERT INTO Song_Sammlung (song_id, sammlung_id) VALUES (?, ?)')
            .run(songId, collectionId);
        const setlistId = Number(db.prepare('INSERT INTO Setlisten (name) VALUES (?)')
            .run('Setlist').lastInsertRowid);
        db.prepare('INSERT INTO Noten_Setlist (noten_id, setlist_id, position) VALUES (?, ?, ?)')
            .run(otherNoteId, setlistId, 1);

        const created = await request(app).post('/api/freigaben').set('Cookie', cookie).send({
            title: 'Auswahl',
            song_ids: [songId],
            sammlung_ids: [collectionId],
            setlist_ids: [setlistId],
        });
        expect(created.status).toBe(201);
        const link = created.body.link.split('/').at(-1);
        const result = await request(app).get(`/api/freigaben/${link}`);
        expect(result.body.noten.map(note => note.noten_id).sort()).toEqual([noteId, otherNoteId].sort());
    });

    it('schützt passwortgeschützte Links und stellt nur einen kurzlebigen Lesezugang aus', async () => {
        const created = await request(app).post('/api/freigaben').set('Cookie', cookie).send({
            title: 'Geschützt',
            passwort: 'sicheres-passwort',
            noten_ids: [noteId],
        });
        expect(created.status).toBe(201);
        const link = created.body.link.split('/').at(-1);

        expect((await request(app).get(`/api/freigaben/${link}`)).status).toBe(401);
        const agent = request.agent(app);
        expect((await agent.post(`/api/freigaben/${link}/zugang`).send({ passwort: 'falsch' })).status).toBe(401);
        expect((await agent.post(`/api/freigaben/${link}/zugang`).send({ passwort: 'sicheres-passwort' })).status).toBe(204);
        expect((await agent.get(`/api/freigaben/${link}`)).status).toBe(200);
        expect((await request(app).get('/api/freigaben')).status).toBe(401);
    });

    it('validiert Eingaben und widerruft Freigaben nur im angemeldeten Bereich', async () => {
        expect((await request(app).post('/api/freigaben').set('Cookie', cookie)
            .send({ title: 'Leer', noten_ids: [] })).status).toBe(400);
        const created = await request(app).post('/api/freigaben').set('Cookie', cookie)
            .send({ title: 'Probe', noten_ids: [noteId] });
        expect((await request(app).delete(`/api/freigaben/${created.body.freigabe_id}`)).status).toBe(401);
        expect((await request(app).delete(`/api/freigaben/${created.body.freigabe_id}`).set('Cookie', cookie)).status).toBe(204);
        const link = created.body.link.split('/').at(-1);
        expect((await request(app).get(`/api/freigaben/${link}`)).status).toBe(404);
    });

    it('erneuert Links ohne Offenlegung gespeicherter Capability-Tokens', async () => {
        const created = await request(app).post('/api/freigaben').set('Cookie', cookie)
            .send({ title: 'Probe', noten_ids: [noteId] });
        const oldLink = created.body.link.split('/').at(-1);
        const renewed = await request(app).post(`/api/freigaben/${created.body.freigabe_id}/link`)
            .set('Cookie', cookie);
        expect(renewed.status).toBe(200);
        const newLink = renewed.body.link.split('/').at(-1);
        expect(newLink).not.toBe(oldLink);
        expect((await request(app).get(`/api/freigaben/${oldLink}`)).status).toBe(404);
        expect((await request(app).get(`/api/freigaben/${newLink}`)).status).toBe(200);
    });

    it('liefert für freigegebene Noten PDFs mit und ohne Annotationen', async () => {
        const created = await request(app).post('/api/freigaben').set('Cookie', cookie)
            .send({ title: 'Probe', noten_ids: [noteId] });
        const link = created.body.link.split('/').at(-1);
        getDb().prepare('INSERT INTO Notizen (noten_id, seite, typ, daten) VALUES (?, ?, ?, ?)')
            .run(noteId, 1, 'freihand', JSON.stringify({ punkte: [[1, 2]], farbe: '#000', staerke: 2 }));

        const original = await request(app).get(`/api/freigaben/${link}/noten/${noteId}/download`);
        expect(original.status).toBe(200);
        expect(original.headers['content-type']).toContain('application/pdf');
        expect(original.headers['content-disposition']).toContain('inline');
        expect(original.headers['cache-control']).toBe('no-store');

        const annotated = await request(app)
            .get(`/api/freigaben/${link}/noten/${noteId}/download?download=1&notizen=1`);
        expect(annotated.status).toBe(200);
        expect(annotated.headers['content-disposition']).toContain('attachment');
        expect(annotated.body.toString()).toBe('annotated-pdf');

        const pageInfo = await request(app).get(`/api/freigaben/${link}/noten/${noteId}/seiten`);
        expect(pageInfo.status).toBe(200);
        expect(pageInfo.body.seiten).toEqual([
            expect.objectContaining({ nr: 1, fertig: true }),
        ]);
        const image = await request(app).get(`/api/freigaben/${link}/noten/${noteId}/seiten/1`);
        expect(image.status).toBe(200);
        expect(image.headers['cache-control']).toBe('no-store');
    });
});
