import { Router } from "express";
import { getDb } from "../db/index.js";
import { deleteNotenFile } from "../webdav.js";
import { entferneSeiten } from "../seiten.js";
import crypto from "node:crypto";

export const songsRouter = Router();

// ---------------------------------- Songs ---------------------------------------------

songsRouter.get("/", (req, res) => {
    try {
        const db = getDb();
        const rows = db.prepare("SELECT * FROM Songs ORDER BY title").all();

        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

songsRouter.post("/", (req, res) => {
    try {
        const { title, composer } = req.body ?? {};
        if (typeof title !== "string" || title.trim() === "") {
            return res.status(400).json({ error: "Titel ist erforderlich" });
        }
        const requestKey = req.get("Idempotency-Key");
        if (requestKey !== undefined && (requestKey.trim() === "" || requestKey.length > 200)) {
            return res.status(400).json({ error: "Ungültiger Idempotency-Key." });
        }

        const db = getDb();
        const values = { title: title.trim(), composer: composer?.trim() || null };
        const payloadHash = crypto.createHash("sha256").update(JSON.stringify(values)).digest("hex");
        const createSong = db.transaction(() => {
            if (requestKey) {
                const existing = db.prepare(`
                    SELECT r.payload_hash AS request_payload_hash, s.*
                    FROM Song_Create_Requests r
                    JOIN Songs s ON s.song_id = r.song_id
                    WHERE r.request_key = ?
                `).get(requestKey);
                if (existing) {
                    if (existing.request_payload_hash !== payloadHash) return { conflict: true };
                    return {
                        song: db.prepare("SELECT * FROM Songs WHERE song_id = ?").get(existing.song_id),
                        replay: true,
                    };
                }
            }

            const result = db
                .prepare("INSERT INTO Songs (title, composer) VALUES (?, ?)")
                .run(values.title, values.composer);
            const songId = Number(result.lastInsertRowid);
            if (requestKey) {
                db.prepare(`
                    INSERT INTO Song_Create_Requests (request_key, payload_hash, song_id)
                    VALUES (?, ?, ?)
                `).run(requestKey, payloadHash, songId);
            }
            return {
                song: db.prepare("SELECT * FROM Songs WHERE song_id = ?").get(songId),
                replay: false,
            };
        });
        const result = createSong();
        if (result.conflict) {
            return res.status(409).json({ error: "Idempotency-Key wurde bereits für einen anderen Song verwendet." });
        }
        res.status(result.replay ? 200 : 201).json(result.song);
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

songsRouter.put("/:song_id", (req, res) => {
    try {
        const { song_id } = req.params;
        const { title, composer } = req.body ?? {};
        const db = getDb();
        const existingSong = db.prepare("SELECT * FROM Songs WHERE song_id = ?").get(song_id);
        if (!existingSong) {
            return res.status(404).json({ error: "Song nicht gefunden" });
        }
        const expectedVersion = req.body?.expected_version;
        if (expectedVersion !== undefined && expectedVersion !== existingSong.version) {
            return res.status(409).json({
                error: "Der Song wurde zwischenzeitlich geändert.",
                currentSong: existingSong,
            });
        }
        const updateQuery = db.prepare(
            "UPDATE Songs SET title = ?, composer = ?, version = version + 1 WHERE song_id = ? AND version = ?"
        );
        const result = updateQuery.run(
            title ?? existingSong.title,
            composer ?? existingSong.composer,
            song_id,
            existingSong.version,
        );
        if (result.changes === 0) {
            const currentSong = db.prepare("SELECT * FROM Songs WHERE song_id = ?").get(song_id);
            return res.status(409).json({
                error: "Der Song wurde zwischenzeitlich geändert.",
                currentSong,
            });
        }

        const updatedSong = db.prepare("SELECT * FROM Songs WHERE song_id = ?").get(song_id);
        res.status(200).json(updatedSong);
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

songsRouter.delete("/:song_id", async (req, res) => {
    try {
        const { song_id } = req.params;
        const db = getDb();
        const existingSong = db.prepare("SELECT * FROM Songs WHERE song_id = ?").get(song_id);
        if (!existingSong) {
            return res.status(404).json({ error: "Song nicht gefunden" });
        }
        // IDs merken, bevor die Noten per ON DELETE CASCADE mitgelöscht werden
        const notenIds = db
            .prepare("SELECT noten_id FROM Noten WHERE song_id = ?")
            .all(song_id)
            .map(n => n.noten_id);

        db.prepare("DELETE FROM Songs WHERE song_id = ?").run(song_id);

        // PDFs im WebDAV entfernen. Der Song ist dann schon gelöscht –
        // schlägt eine Datei fehl, wird das nur protokolliert.
        // Cache unabhängig davon leeren – die Noten gibt es in der Datenbank ja nicht mehr
        await Promise.allSettled(notenIds.map(entferneSeiten));
        const results = await Promise.allSettled(notenIds.map(deleteNotenFile));
        results.forEach((r, i) => {
            if (r.status === 'rejected') {
                console.error(`PDF für Noten ${notenIds[i]} konnte nicht gelöscht werden:`, r.reason);
            }
        });

        res.status(204).send();
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

songsRouter.get("/:song_id", (req, res) => {
    try {
        const { song_id: identifier } = req.params;
        const db = getDb();

        if (!/^\d+$/.test(identifier)) {
            const songs = db.prepare(`
                SELECT s.song_id, s.title, s.composer
                FROM Songs s
                JOIN Song_Sammlung ss ON ss.song_id = s.song_id
                JOIN Sammlungen sa ON sa.sammlung_id = ss.sammlung_id
                WHERE sa.name = ?
                ORDER BY s.title;
            `).all(identifier);

            return res.status(200).json(songs);
        }

        const song_id = identifier;
        const loadedSong = db.prepare("SELECT * FROM Songs WHERE song_id = ?").get(song_id);

        if (!loadedSong) {
            return res.status(404).json({ error: "Song nicht gefunden" });
        }

        const sammlungen = db.prepare(`
            SELECT sa.sammlung_id, sa.name
            FROM Song_Sammlung ss
            JOIN Sammlungen sa ON ss.sammlung_id = sa.sammlung_id
            WHERE ss.song_id = ?
            ORDER BY sa.name;
        `).all(song_id);

        res.status(200).json({
            ...loadedSong,
            sammlungen
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

