import { Router } from "express";
import { getDb } from "../db/index.js";
import multer from 'multer';
import { webdavClient, notenPfad, deleteNotenFile } from "../webdav.js";
import { lokalesPdf, speichereLokal, seitenInfo, seiteFertig, seitenBild, vorbereiten, entferneSeiten } from "../seiten.js";
import fs from 'node:fs/promises';
import { validiereNotiz, exportiereMitNotizen } from "../notizen.js";
import { zeileZuNotiz } from "./notizen_routes.js";
import { validiereLink } from "./links_routes.js";
import crypto from 'node:crypto';

export const notenRouter = Router();

const upload = multer({ storage: multer.memoryStorage() });

// ---------------------------------- Noten ---------------------------------------------

// Alle Noten mit Song – z. B. für die Auswahl beim Zusammenstellen einer Setlist
notenRouter.get("/", (req, res) => {
    try {
        const db = getDb();
        const noten = db.prepare(`
            SELECT n.noten_id, n.instrument, s.song_id, s.title, s.composer
            FROM Noten n
            JOIN Songs s ON s.song_id = n.song_id
            WHERE n.upload_state = 'ready'
            ORDER BY s.title, n.instrument
        `).all();

        res.status(200).json(noten);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

notenRouter.get("/:song_id", (req, res) => {
    try {
        const db = getDb();

        const { song_id } = req.params;

        const noten = db
            .prepare(`
                SELECT n.noten_id, n.instrument, n.song_id,
                    (SELECT COUNT(*) FROM Notizen z WHERE z.noten_id = n.noten_id) AS notizen_anzahl
                FROM Noten n
                WHERE n.song_id = ? AND n.upload_state = 'ready'
                ORDER BY n.instrument
            `)
            .all(song_id);

        res.status(200).json(noten);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

notenRouter.post('/upload/:song_id', upload.single('pdfFile'), async (req, res) => {
    const { song_id } = req.params;
    const instrument = req.body?.instrument?.trim();

    if (!req.file || req.file.mimetype !== 'application/pdf') {
        return res.status(400).json({ error: 'Keine Datei hochgeladen oder falsches Format.' });
    }
    if (!instrument) {
        return res.status(400).json({ error: 'Instrument ist nicht gesetzt.' });
    }
    const uploadKey = req.get('Idempotency-Key');
    if (uploadKey !== undefined && (uploadKey.trim() === '' || uploadKey.length > 200)) {
        return res.status(400).json({ error: 'Ungültiger Idempotency-Key.' });
    }

    const db = getDb();
    let noten_id;
    let neuerEintrag = false;
    const dateiHash = uploadKey
        ? crypto.createHash('sha256').update(req.file.buffer).digest('hex')
        : null;
    try {
        const song = db.prepare("SELECT song_id FROM Songs WHERE song_id = ?").get(song_id);
        if (!song) {
            return res.status(404).json({ error: 'Song nicht gefunden' });
        }

        if (uploadKey) {
            const existing = db.prepare('SELECT * FROM Noten WHERE upload_key = ?').get(uploadKey);
            if (existing) {
                if (
                    existing.song_id !== Number(song_id) ||
                    existing.instrument !== instrument ||
                    existing.upload_hash !== dateiHash
                ) {
                    return res.status(409).json({ error: 'Idempotency-Key wurde bereits für einen anderen Upload verwendet.' });
                }
                noten_id = existing.noten_id;
                if (existing.upload_state === 'ready') {
                    return res.status(200).json({
                        noten_id,
                        song_id: existing.song_id,
                        instrument: existing.instrument,
                    });
                }
            } else {
                const result = db
                    .prepare(`
                        INSERT INTO Noten (song_id, instrument, upload_key, upload_hash, upload_state)
                        VALUES (?, ?, ?, ?, 'uploading')
                    `)
                    .run(song_id, instrument, uploadKey, dateiHash);
                noten_id = Number(result.lastInsertRowid);
                neuerEintrag = true;
            }
        } else {
            const result = db
                .prepare("INSERT INTO Noten (song_id, instrument) VALUES (?, ?)")
                .run(song_id, instrument);
            noten_id = Number(result.lastInsertRowid);
            neuerEintrag = true;
        }

        // Datei-Buffer direkt zu WebDAV senden
        await webdavClient.putFileContents(notenPfad(noten_id), req.file.buffer);
        if (uploadKey) {
            db.prepare("UPDATE Noten SET upload_state = 'ready' WHERE noten_id = ?").run(noten_id);
        }

        // Seitenbilder für den Viewer gleich im Hintergrund vorbereiten
        speichereLokal(noten_id, req.file.buffer)
            .then(() => vorbereiten(noten_id))
            .catch(err => console.error(`Seitenbilder für Noten ${noten_id} fehlgeschlagen:`, err.message));

        res.status(neuerEintrag ? 201 : 200).json({
            noten_id,
            song_id: Number(song_id),
            instrument,
        });
    } catch (error) {
        console.error('Upload-Fehler:', error);
        // Für idempotente Uploads bleibt die ID reserviert, damit derselbe Auftrag wiederholbar ist.
        if (noten_id && !uploadKey) {
            db.prepare("DELETE FROM Noten WHERE noten_id = ?").run(noten_id);
        }
        res.status(500).json({ error: 'Fehler beim WebDAV-Upload' });
    }
});

notenRouter.get('/download/:noten_id', async (req, res) => {
    const { noten_id } = req.params;

    try {
        const db = getDb();
        const noten = db.prepare(`
            SELECT n.noten_id, n.instrument, s.title
            FROM Noten n
            JOIN Songs s ON s.song_id = n.song_id
            WHERE n.noten_id = ? AND n.upload_state = 'ready'
        `).get(noten_id);

        if (!noten) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }

        // Aus dem lokalen Cache – beim ersten Mal wird das PDF aus dem WebDAV geholt
        const datei = await lokalesPdf(noten.noten_id);
        const mitNotizen = req.query.notizen === '1';

        // Dateiname z. B. „Für Elise - Klavier.pdf“ (Sonderzeichen über filename* nach RFC 5987)
        const zusatz = mitNotizen ? ' (mit Notizen)' : '';
        const dateiname = `${noten.title} - ${noten.instrument}${zusatz}.pdf`.replace(/[\\/:*?"<>|]/g, '_');
        const asciiName = dateiname.replace(/[^\x20-\x7E]/g, '_');
        const art = req.query.download !== undefined ? 'attachment' : 'inline';
        const headers = {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `${art}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(dateiname)}`,
        };

        if (mitNotizen) {
            const zeilen = db
                .prepare('SELECT * FROM Notizen WHERE noten_id = ? ORDER BY seite, notiz_id')
                .all(noten.noten_id);
            const original = await fs.readFile(datei);
            const exportiert = await exportiereMitNotizen(original, zeilen.map(zeileZuNotiz));
            res.set(headers);
            return res.send(Buffer.from(exportiert));
        }

        res.sendFile(datei, { headers });
    } catch (error) {
        console.error('Download-Fehler:', error);
        if (error?.status === 404) {
            return res.status(404).json({ error: 'PDF-Datei nicht gefunden' });
        }
        res.status(500).json({ error: 'Fehler beim WebDAV-Download' });
    }
});

notenRouter.put('/:noten_id', (req, res) => {
    const { noten_id } = req.params;
    const instrument = req.body?.instrument;

    if (typeof instrument !== 'string' || instrument.trim() === '') {
        return res.status(400).json({ error: 'Instrument ist erforderlich' });
    }

    try {
        const db = getDb();
        const result = db
            .prepare("UPDATE Noten SET instrument = ? WHERE noten_id = ? AND upload_state = 'ready'")
            .run(instrument.trim(), noten_id);

        if (result.changes === 0) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }

        const updated = db.prepare(`
            SELECT noten_id, instrument, song_id
            FROM Noten
            WHERE noten_id = ? AND upload_state = 'ready'
        `).get(noten_id);
        res.status(200).json(updated);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

notenRouter.delete('/:noten_id', async (req, res) => {
    const { noten_id } = req.params;

    try {
        const db = getDb();
        const noten = db.prepare("SELECT * FROM Noten WHERE noten_id = ? AND upload_state = 'ready'").get(noten_id);

        if (!noten) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }

        // Erst die Datei löschen – schlägt das fehl, bleibt der Eintrag erhalten.
        await deleteNotenFile(noten.noten_id);
        await entferneSeiten(noten.noten_id);

        db.prepare("DELETE FROM Noten WHERE noten_id = ?").run(noten.noten_id);
        res.status(204).send();
    } catch (error) {
        console.error('Lösch-Fehler:', error);
        res.status(500).json({ error: 'Fehler beim Löschen der Noten' });
    }
});

// ---------------------------------- Seitenbilder für den Viewer ----------------------------------

function findeNoten(noten_id) {
    return getDb().prepare("SELECT noten_id FROM Noten WHERE noten_id = ? AND upload_state = 'ready'").get(noten_id);
}

// Seiten einer Note: Größe in PDF-Punkten und ob das Bild schon fertig ist.
// Stößt nebenbei das Vorbereiten aller Seiten an.
notenRouter.get('/:noten_id/seiten', async (req, res) => {
    const noten_id = Number(req.params.noten_id);
    try {
        if (!findeNoten(noten_id)) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }
        const info = await seitenInfo(noten_id);
        vorbereiten(noten_id).catch(err => console.error(err));

        const seiten = await Promise.all(info.seiten.map(async (s, i) => ({
            nr: i + 1,
            breite: s.breite,
            hoehe: s.hoehe,
            fertig: await seiteFertig(noten_id, i + 1),
        })));
        res.status(200).json({ noten_id, seiten });
    } catch (error) {
        console.error('Seiten-Fehler:', error);
        res.status(500).json({ error: 'Seiten konnten nicht vorbereitet werden' });
    }
});

// ---------------------------------- Notizen über einer PDF -------------------------------------

notenRouter.get('/:noten_id/notizen', (req, res) => {
    const noten_id = Number(req.params.noten_id);
    try {
        if (!findeNoten(noten_id)) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }

        const seiteParam = req.query.seite !== undefined ? Number(req.query.seite) : null;
        if (seiteParam !== null && (!Number.isInteger(seiteParam) || seiteParam < 1)) {
            return res.status(400).json({ error: 'Ungültige Seitenzahl.' });
        }

        const db = getDb();
        const rows = seiteParam !== null
            ? db.prepare('SELECT * FROM Notizen WHERE noten_id = ? AND seite = ? ORDER BY notiz_id').all(noten_id, seiteParam)
            : db.prepare('SELECT * FROM Notizen WHERE noten_id = ? ORDER BY seite, notiz_id').all(noten_id);

        res.status(200).json(rows.map(zeileZuNotiz));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Datenbankfehler' });
    }
});

notenRouter.post('/:noten_id/notizen', (req, res) => {
    const noten_id = Number(req.params.noten_id);
    try {
        if (!findeNoten(noten_id)) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }

        const seite = Number(req.body?.seite);
        if (!Number.isInteger(seite) || seite < 1 || seite > 2000) {
            return res.status(400).json({ error: 'Ungültige Seitenzahl.' });
        }

        const ergebnis = validiereNotiz(req.body);
        if (ergebnis.error) {
            return res.status(400).json({ error: ergebnis.error });
        }
        const requestKey = req.get('Idempotency-Key');
        if (requestKey !== undefined && (requestKey.trim() === '' || requestKey.length > 200)) {
            return res.status(400).json({ error: 'Ungültiger Idempotency-Key.' });
        }

        const db = getDb();
        const daten = JSON.stringify(ergebnis.daten);
        const payloadHash = crypto.createHash('sha256')
            .update(JSON.stringify({ noten_id, seite, typ: ergebnis.typ, daten }))
            .digest('hex');
        const createNotiz = db.transaction(() => {
            if (requestKey) {
                const existing = db.prepare(`
                    SELECT r.payload_hash, r.notiz_id
                    FROM Notiz_Create_Requests r
                    WHERE r.request_key = ?
                `).get(requestKey);
                if (existing) {
                    if (existing.payload_hash !== payloadHash) return { conflict: true };
                    return {
                        notiz: db.prepare('SELECT * FROM Notizen WHERE notiz_id = ?').get(existing.notiz_id),
                        replay: true,
                    };
                }
            }

            const info = db
                .prepare('INSERT INTO Notizen (noten_id, seite, typ, daten) VALUES (?, ?, ?, ?)')
                .run(noten_id, seite, ergebnis.typ, daten);
            const notiz_id = Number(info.lastInsertRowid);
            if (requestKey) {
                db.prepare(`
                    INSERT INTO Notiz_Create_Requests (request_key, payload_hash, notiz_id)
                    VALUES (?, ?, ?)
                `).run(requestKey, payloadHash, notiz_id);
            }
            return { notiz: db.prepare('SELECT * FROM Notizen WHERE notiz_id = ?').get(notiz_id), replay: false };
        });
        const result = createNotiz();
        if (result.conflict) {
            return res.status(409).json({ error: 'Idempotency-Key wurde bereits für eine andere Notiz verwendet.' });
        }
        res.status(result.replay ? 200 : 201).json(zeileZuNotiz(result.notiz));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Datenbankfehler' });
    }
});

// ---------------------------------- Sprung-Links im Viewer -------------------------------------

notenRouter.get('/:noten_id/links', (req, res) => {
    const noten_id = Number(req.params.noten_id);
    try {
        if (!findeNoten(noten_id)) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }

        const rows = getDb()
            .prepare('SELECT * FROM Links WHERE noten_id = ? ORDER BY start_seite, start_y, start_x, link_id')
            .all(noten_id);

        res.status(200).json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Datenbankfehler' });
    }
});

notenRouter.post('/:noten_id/links', (req, res) => {
    const noten_id = Number(req.params.noten_id);
    try {
        if (!findeNoten(noten_id)) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }

        const link = validiereLink(req.body);
        if (link.error) {
            return res.status(400).json({ error: link.error });
        }
        const requestKey = req.get('Idempotency-Key');
        if (requestKey !== undefined && (requestKey.trim() === '' || requestKey.length > 200)) {
            return res.status(400).json({ error: 'Ungültiger Idempotency-Key.' });
        }

        const db = getDb();
        const payloadHash = crypto.createHash('sha256')
            .update(JSON.stringify({ noten_id, ...link }))
            .digest('hex');
        const createLink = db.transaction(() => {
            if (requestKey) {
                const existing = db.prepare(`
                    SELECT payload_hash, link_id
                    FROM Link_Create_Requests
                    WHERE request_key = ?
                `).get(requestKey);
                if (existing) {
                    if (existing.payload_hash !== payloadHash) return { conflict: true };
                    return {
                        link: db.prepare('SELECT * FROM Links WHERE link_id = ?').get(existing.link_id),
                        replay: true,
                    };
                }
            }

            const info = db
                .prepare(`
                    INSERT INTO Links (noten_id, start_seite, start_x, start_y, ziel_seite, ziel_x, ziel_y)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `)
                .run(
                    noten_id,
                    link.start_seite, link.start_x, link.start_y,
                    link.ziel_seite, link.ziel_x, link.ziel_y,
                );
            const link_id = Number(info.lastInsertRowid);
            if (requestKey) {
                db.prepare(`
                    INSERT INTO Link_Create_Requests (request_key, payload_hash, link_id)
                    VALUES (?, ?, ?)
                `).run(requestKey, payloadHash, link_id);
            }
            return { link: db.prepare('SELECT * FROM Links WHERE link_id = ?').get(link_id), replay: false };
        });
        const result = createLink();
        if (result.conflict) {
            return res.status(409).json({ error: 'Idempotency-Key wurde bereits für einen anderen Link verwendet.' });
        }
        res.status(result.replay ? 200 : 201).json(result.link);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Datenbankfehler' });
    }
});

// Bild einer Seite. Ist es noch nicht fertig, wird es sofort (vor allen anderen) erzeugt
// und die Antwort wartet so lange. Die Bilder ändern sich nie – Noten bekommen beim
// Hochladen immer eine neue ID –, deshalb darf der Browser sie dauerhaft cachen.
notenRouter.get('/:noten_id/seiten/:nr', async (req, res) => {
    const noten_id = Number(req.params.noten_id);
    const nr = Number(req.params.nr);
    try {
        if (!findeNoten(noten_id)) {
            return res.status(404).json({ error: 'Noten nicht gefunden' });
        }
        const info = await seitenInfo(noten_id);
        if (!Number.isInteger(nr) || nr < 1 || nr > info.seiten.length) {
            return res.status(404).json({ error: 'Seite nicht gefunden' });
        }
        const datei = await seitenBild(noten_id, nr);
        res.sendFile(datei, {
            headers: { 'Cache-Control': 'private, max-age=31536000, immutable' },
        });
    } catch (error) {
        console.error('Seitenbild-Fehler:', error);
        res.status(500).json({ error: 'Seite konnte nicht erzeugt werden' });
    }
});
