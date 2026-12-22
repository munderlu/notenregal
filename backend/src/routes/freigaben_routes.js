import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import fs from 'node:fs/promises';
import { getDb } from '../db/index.js';
import { lokalesPdf, seitenInfo, seiteFertig, seitenBild, vorbereiten } from '../seiten.js';
import { exportiereMitNotizen } from '../notizen.js';
import { zeileZuNotiz } from './notizen_routes.js';

export const freigabenRouter = Router();
export const publicFreigabenRouter = Router();

const SESSION_COOKIE = 'freigabe_zugang';
const SESSION_DAUER_MS = 30 * 60 * 1000;
const tokenHash = token => crypto.createHash('sha256').update(token).digest('hex');
const idList = value => Array.isArray(value) && value.length <= 500 &&
    value.every(id => Number.isSafeInteger(id) && id > 0) && new Set(value).size === value.length;

function sheetsForShare(db, freigabeId) {
    return db.prepare(`
        SELECT DISTINCT n.noten_id, n.instrument, s.song_id, s.title, s.composer
        FROM Noten n
        JOIN Songs s ON s.song_id = n.song_id
        WHERE n.upload_state = 'ready' AND (
            n.noten_id IN (SELECT noten_id FROM Freigabe_Noten WHERE freigabe_id = ?)
            OR s.song_id IN (SELECT song_id FROM Freigabe_Song WHERE freigabe_id = ?)
            OR s.song_id IN (
                SELECT ss.song_id FROM Freigabe_Sammlung fs
                JOIN Song_Sammlung ss ON ss.sammlung_id = fs.sammlung_id
                WHERE fs.freigabe_id = ?
            )
            OR n.noten_id IN (
                SELECT ns.noten_id FROM Freigabe_Setlist fs
                JOIN Noten_Setlist ns ON ns.setlist_id = fs.setlist_id
                WHERE fs.freigabe_id = ?
            )
        )
        ORDER BY s.title, n.instrument
    `).all(freigabeId, freigabeId, freigabeId, freigabeId);
}

function findShare(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
    return getDb().prepare('SELECT * FROM Freigaben WHERE link = ?').get(tokenHash(token)) ?? null;
}

function sharePasswordRequired(req, res, share) {
    if (!share.passwort) return false;
    const raw = req.cookies?.[SESSION_COOKIE];
    if (typeof raw !== 'string') {
        res.status(401).json({ error: 'Passwort erforderlich.', passwort_erforderlich: true });
        return true;
    }
    const session = getDb().prepare(`
        SELECT token_hash FROM Freigabe_Sitzungen
        WHERE freigabe_id = ? AND token_hash = ? AND laeuft_ab > ?
    `).get(share.freigabe_id, tokenHash(raw), new Date().toISOString());
    if (!session) {
        res.status(401).json({ error: 'Passwort erforderlich.', passwort_erforderlich: true });
        return true;
    }
    return false;
}

function publicHeaders(res) {
    res.set({
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
    });
}

function permitNote(req, res) {
    const share = findShare(req.params.link);
    if (!share) {
        res.status(404).json({ error: 'Freigabe nicht gefunden.' });
        return null;
    }
    publicHeaders(res);
    if (sharePasswordRequired(req, res, share)) return null;
    const noteId = Number(req.params.noten_id);
    const note = sheetsForShare(getDb(), share.freigabe_id).find(item => item.noten_id === noteId);
    if (!note) {
        res.status(404).json({ error: 'Noten nicht gefunden.' });
        return null;
    }
    return { share, note };
}

freigabenRouter.get('/', (req, res) => {
    try {
        const db = getDb();
        const shares = db.prepare(`
            SELECT freigabe_id, title, passwort IS NOT NULL AS passwort_geschuetzt
            FROM Freigaben ORDER BY freigabe_id DESC
        `).all().map(row => ({
            ...row,
            anzahl: sheetsForShare(db, row.freigabe_id).length,
        }));
        res.json(shares);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Datenbankfehler' });
    }
});

freigabenRouter.post('/', async (req, res) => {
    const { title, passwort, song_ids = [], noten_ids = [], sammlung_ids = [], setlist_ids = [] } = req.body ?? {};
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 160) {
        return res.status(400).json({ error: 'Titel ist erforderlich (maximal 160 Zeichen).' });
    }
    if (![song_ids, noten_ids, sammlung_ids, setlist_ids].every(idList)) {
        return res.status(400).json({ error: 'Ungültige Auswahl.' });
    }
    if (typeof passwort !== 'undefined' && passwort !== '' &&
        (typeof passwort !== 'string' || passwort.length < 8 || passwort.length > 200)) {
        return res.status(400).json({ error: 'Das optionale Passwort muss 8 bis 200 Zeichen lang sein.' });
    }
    const selections = [
        ['Songs', 'song_id', song_ids],
        ['Noten', 'noten_id', noten_ids],
        ['Sammlungen', 'sammlung_id', sammlung_ids],
        ['Setlisten', 'setlist_id', setlist_ids],
    ].filter(([, , ids]) => ids.length);
    if (!selections.length) return res.status(400).json({ error: 'Mindestens eine Note, ein Song, eine Sammlung oder Setlist auswählen.' });

    try {
        const db = getDb();
        for (const [table, column, ids] of selections) {
            const placeholders = ids.map(() => '?').join(',');
            const count = db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${column} IN (${placeholders})`).get(...ids).count;
            if (count !== new Set(ids).size) return res.status(400).json({ error: `Ungültige Auswahl für ${table}.` });
        }
        for (const id of noten_ids) {
            if (!db.prepare("SELECT 1 FROM Noten WHERE noten_id = ? AND upload_state = 'ready'").get(id)) {
                return res.status(400).json({ error: 'Es können nur verfügbare Noten freigegeben werden.' });
            }
        }

        const link = crypto.randomBytes(32).toString('base64url');
        const passwordHash = passwort ? await bcrypt.hash(passwort, 12) : null;
        const create = db.transaction(() => {
            const { lastInsertRowid } = db.prepare(
                'INSERT INTO Freigaben (title, passwort, link) VALUES (?, ?, ?)',
            ).run(title.trim(), passwordHash, tokenHash(link));
            const id = Number(lastInsertRowid);
            for (const songId of song_ids) db.prepare('INSERT INTO Freigabe_Song VALUES (?, ?)').run(id, songId);
            for (const noteId of noten_ids) db.prepare('INSERT INTO Freigabe_Noten VALUES (?, ?)').run(id, noteId);
            for (const collectionId of sammlung_ids) db.prepare('INSERT INTO Freigabe_Sammlung VALUES (?, ?)').run(id, collectionId);
            for (const setlistId of setlist_ids) db.prepare('INSERT INTO Freigabe_Setlist VALUES (?, ?)').run(id, setlistId);
            if (!sheetsForShare(db, id).length) {
                db.prepare('DELETE FROM Freigaben WHERE freigabe_id = ?').run(id);
                return null;
            }
            return id;
        });
        const id = create();
        if (!id) return res.status(400).json({ error: 'Die Auswahl enthält keine verfügbaren Noten.' });
        res.status(201).json({
            freigabe_id: id,
            title: title.trim(),
            passwort_geschuetzt: Boolean(passwordHash),
            link: `/freigabe/${link}`,
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Freigabe konnte nicht erstellt werden.' });
    }
});

freigabenRouter.delete('/:freigabe_id', (req, res) => {
    const id = Number(req.params.freigabe_id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(404).json({ error: 'Freigabe nicht gefunden.' });
    const result = getDb().prepare('DELETE FROM Freigaben WHERE freigabe_id = ?').run(id);
    if (!result.changes) return res.status(404).json({ error: 'Freigabe nicht gefunden.' });
    res.status(204).end();
});

freigabenRouter.post('/:freigabe_id/link', (req, res) => {
    const id = Number(req.params.freigabe_id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(404).json({ error: 'Freigabe nicht gefunden.' });
    const link = crypto.randomBytes(32).toString('base64url');
    const renew = getDb().transaction(() => {
        const result = getDb().prepare('UPDATE Freigaben SET link = ? WHERE freigabe_id = ?')
            .run(tokenHash(link), id);
        if (!result.changes) return false;
        getDb().prepare('DELETE FROM Freigabe_Sitzungen WHERE freigabe_id = ?').run(id);
        return true;
    });
    if (!renew()) return res.status(404).json({ error: 'Freigabe nicht gefunden.' });
    res.json({ link: `/freigabe/${link}` });
});

// Public capability routes are registered before requireAuth; only explicit read routes exist.
publicFreigabenRouter.post('/:link/zugang', async (req, res) => {
    const share = findShare(req.params.link);
    publicHeaders(res);
    if (!share) return res.status(404).json({ error: 'Freigabe nicht gefunden.' });
    if (!share.passwort) return res.status(204).end();
    const passwort = req.body?.passwort;
    if (typeof passwort !== 'string' || passwort.length > 200 ||
        !(await bcrypt.compare(passwort, share.passwort))) {
        return res.status(401).json({ error: 'Passwort ist falsch.' });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + SESSION_DAUER_MS).toISOString();
    getDb().prepare('DELETE FROM Freigabe_Sitzungen WHERE laeuft_ab <= ?').run(new Date().toISOString());
    getDb().prepare(`
        INSERT INTO Freigabe_Sitzungen (freigabe_id, token_hash, laeuft_ab) VALUES (?, ?, ?)
    `).run(share.freigabe_id, tokenHash(token), expires);
    res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: `/api/freigaben/${req.params.link}`,
        maxAge: SESSION_DAUER_MS,
    });
    res.status(204).end();
});

publicFreigabenRouter.get('/:link', (req, res) => {
    const share = findShare(req.params.link);
    publicHeaders(res);
    if (!share) return res.status(404).json({ error: 'Freigabe nicht gefunden.' });
    if (sharePasswordRequired(req, res, share)) return;
    res.json({
        title: share.title,
        noten: sheetsForShare(getDb(), share.freigabe_id),
    });
});

publicFreigabenRouter.get('/:link/noten/:noten_id/seiten', async (req, res) => {
    const access = permitNote(req, res);
    if (!access) return;
    try {
        const info = await seitenInfo(access.note.noten_id);
        vorbereiten(access.note.noten_id).catch(error => console.error(error));
        const seiten = await Promise.all(info.seiten.map(async (page, index) => ({
            nr: index + 1,
            breite: page.breite,
            hoehe: page.hoehe,
            fertig: await seiteFertig(access.note.noten_id, index + 1),
        })));
        res.json({ noten_id: access.note.noten_id, seiten });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Seiten konnten nicht vorbereitet werden.' });
    }
});

publicFreigabenRouter.get('/:link/noten/:noten_id/notizen', (req, res) => {
    const access = permitNote(req, res);
    if (!access) return;
    const rows = getDb().prepare('SELECT * FROM Notizen WHERE noten_id = ? ORDER BY seite, notiz_id')
        .all(access.note.noten_id);
    res.json(rows.map(zeileZuNotiz));
});

publicFreigabenRouter.get('/:link/noten/:noten_id/seiten/:nr', async (req, res) => {
    const access = permitNote(req, res);
    if (!access) return;
    try {
        const nr = Number(req.params.nr);
        const info = await seitenInfo(access.note.noten_id);
        if (!Number.isInteger(nr) || nr < 1 || nr > info.seiten.length) {
            return res.status(404).json({ error: 'Seite nicht gefunden.' });
        }
        const file = await seitenBild(access.note.noten_id, nr);
        res.sendFile(file, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Seite konnte nicht geladen werden.' });
    }
});

publicFreigabenRouter.get('/:link/noten/:noten_id/download', async (req, res) => {
    const access = permitNote(req, res);
    if (!access) return;
    try {
        const file = await lokalesPdf(access.note.noten_id);
        const mitNotizen = req.query.notizen === '1';
        const title = `${access.note.title} - ${access.note.instrument}${mitNotizen ? ' (mit Notizen)' : ''}.pdf`
            .replace(/[\\/:*?"<>|]/g, '_');
        const asciiName = title.replace(/[^\x20-\x7E]/g, '_');
        res.set({
            'Content-Type': 'application/pdf',
            'Content-Disposition': `${req.query.download !== undefined ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(title)}`,
        });
        if (mitNotizen) {
            const rows = getDb().prepare('SELECT * FROM Notizen WHERE noten_id = ? ORDER BY seite, notiz_id')
                .all(access.note.noten_id);
            const original = await fs.readFile(file);
            return res.send(Buffer.from(await exportiereMitNotizen(original, rows.map(zeileZuNotiz))));
        }
        res.sendFile(file);
    } catch (error) {
        console.error(error);
        res.status(error?.status === 404 ? 404 : 500).json({ error: 'PDF konnte nicht geladen werden.' });
    }
});
