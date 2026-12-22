import { Router } from "express";
import { getDb } from "../db/index.js";
import crypto from "node:crypto";

export const setlistRouter = Router();

// Datum ist optional, muss aber – wenn gesetzt – ISO-8601 sein (z. B. '2026-10-15')
const ISO_DATUM = /^\d{4}-\d{2}-\d{2}$/;

function pruefeDatum(datum) {
    if (datum === undefined || datum === null || datum === '') return { ok: true, wert: null };
    if (typeof datum !== 'string' || !ISO_DATUM.test(datum) || Number.isNaN(Date.parse(datum))) {
        return { ok: false };
    }
    return { ok: true, wert: datum };
}

// Einträge einer Setlist in Reihenfolge, mit Song und Instrument
function ladeEintraege(db, setlist_id) {
    return db.prepare(`
        SELECT ns.position, n.noten_id, n.instrument, s.song_id, s.title, s.composer
        FROM Noten_Setlist ns
        JOIN Noten n ON n.noten_id = ns.noten_id AND n.upload_state = 'ready'
        JOIN Songs s ON s.song_id = n.song_id
        WHERE ns.setlist_id = ?
        ORDER BY ns.position
    `).all(setlist_id);
}

// ------------------------------ Setlisten -------------------------------

setlistRouter.get("/", (req, res) => {
    try {
        const db = getDb();
        const rows = db.prepare(`
            SELECT sl.*, COUNT(n.noten_id) AS anzahl
            FROM Setlisten sl
            LEFT JOIN Noten_Setlist ns ON ns.setlist_id = sl.setlist_id
            LEFT JOIN Noten n ON n.noten_id = ns.noten_id AND n.upload_state = 'ready'
            GROUP BY sl.setlist_id
            ORDER BY sl.datum IS NULL, sl.datum DESC, sl.name
        `).all();

        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

setlistRouter.post("/", (req, res) => {
    try {
        const { name, datum } = req.body ?? {};
        if (typeof name !== "string" || name.trim() === "") {
            return res.status(400).json({ error: "Name ist erforderlich" });
        }
        const geprueft = pruefeDatum(datum);
        if (!geprueft.ok) {
            return res.status(400).json({ error: "Datum muss im Format JJJJ-MM-TT sein" });
        }
        const requestKey = req.get("Idempotency-Key");
        if (requestKey !== undefined && (requestKey.trim() === "" || requestKey.length > 200)) {
            return res.status(400).json({ error: "Ungültiger Idempotency-Key." });
        }

        const db = getDb();
        const values = { name: name.trim(), datum: geprueft.wert };
        const payloadHash = crypto.createHash("sha256").update(JSON.stringify(values)).digest("hex");
        const create = db.transaction(() => {
            if (requestKey) {
                const existing = db.prepare(`
                    SELECT r.payload_hash, sl.setlist_id
                    FROM Setlist_Create_Requests r
                    JOIN Setlisten sl ON sl.setlist_id = r.setlist_id
                    WHERE r.request_key = ?
                `).get(requestKey);
                if (existing) {
                    if (existing.payload_hash !== payloadHash) return { conflict: true };
                    return {
                        setlist: db.prepare("SELECT *, 0 AS anzahl FROM Setlisten WHERE setlist_id = ?")
                            .get(existing.setlist_id),
                        replay: true,
                    };
                }
            }
            const result = db.prepare("INSERT INTO Setlisten (name, datum) VALUES (?, ?)")
                .run(values.name, values.datum);
            const setlistId = Number(result.lastInsertRowid);
            if (requestKey) {
                db.prepare(`
                    INSERT INTO Setlist_Create_Requests (request_key, payload_hash, setlist_id)
                    VALUES (?, ?, ?)
                `).run(requestKey, payloadHash, setlistId);
            }
            return {
                setlist: db.prepare("SELECT *, 0 AS anzahl FROM Setlisten WHERE setlist_id = ?").get(setlistId),
                replay: false,
            };
        });
        const result = create();
        if (result.conflict) {
            return res.status(409).json({ error: "Idempotency-Key wurde bereits für eine andere Setlist verwendet." });
        }
        res.status(result.replay ? 200 : 201).json(result.setlist);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

setlistRouter.get("/:setlist_id", (req, res) => {
    try {
        const { setlist_id } = req.params;
        const db = getDb();
        const setlist = db.prepare("SELECT * FROM Setlisten WHERE setlist_id = ?").get(setlist_id);

        if (!setlist) {
            return res.status(404).json({ error: "Setlist nicht gefunden" });
        }

        res.status(200).json({ ...setlist, eintraege: ladeEintraege(db, setlist_id) });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

setlistRouter.put("/:setlist_id", (req, res) => {
    try {
        const { setlist_id } = req.params;
        const { name, datum } = req.body ?? {};
        const db = getDb();
        const vorhanden = db.prepare("SELECT * FROM Setlisten WHERE setlist_id = ?").get(setlist_id);
        if (!vorhanden) {
            return res.status(404).json({ error: "Setlist nicht gefunden" });
        }
        if (name !== undefined && (typeof name !== "string" || name.trim() === "")) {
            return res.status(400).json({ error: "Name darf nicht leer sein" });
        }
        const geprueft = pruefeDatum(datum);
        if (!geprueft.ok) {
            return res.status(400).json({ error: "Datum muss im Format JJJJ-MM-TT sein" });
        }

        db.prepare("UPDATE Setlisten SET name = ?, datum = ? WHERE setlist_id = ?").run(
            name?.trim() ?? vorhanden.name,
            datum === undefined ? vorhanden.datum : geprueft.wert,
            setlist_id,
        );

        const aktualisiert = db.prepare("SELECT * FROM Setlisten WHERE setlist_id = ?").get(setlist_id);
        res.status(200).json(aktualisiert);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

setlistRouter.delete("/:setlist_id", (req, res) => {
    try {
        const { setlist_id } = req.params;
        const db = getDb();
        const result = db.prepare("DELETE FROM Setlisten WHERE setlist_id = ?").run(setlist_id);
        if (result.changes === 0) {
            return res.status(404).json({ error: "Setlist nicht gefunden" });
        }
        res.status(204).send();
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});

// ------------------------------ Noten_Setlist -------------------------------

// Ersetzt die komplette Reihenfolge: Body { noten_ids: [3, 7, 3, 12] }.
// So bleiben Hinzufügen, Entfernen und Umsortieren ein einziger, atomarer Schritt.
setlistRouter.put("/:setlist_id/eintraege", (req, res) => {
    try {
        const { setlist_id } = req.params;
        const noten_ids = req.body?.noten_ids;

        if (!Array.isArray(noten_ids) || !noten_ids.every(id => Number.isInteger(id) && id > 0)) {
            return res.status(400).json({ error: "noten_ids muss eine Liste von IDs sein" });
        }

        const db = getDb();
        if (!db.prepare("SELECT 1 FROM Setlisten WHERE setlist_id = ?").get(setlist_id)) {
            return res.status(404).json({ error: "Setlist nicht gefunden" });
        }

        const pruefeNoten = db.prepare("SELECT 1 FROM Noten WHERE noten_id = ? AND upload_state = 'ready'");
        const fehlend = [...new Set(noten_ids)].filter(id => !pruefeNoten.get(id));
        if (fehlend.length > 0) {
            return res.status(400).json({ error: `Noten nicht gefunden: ${fehlend.join(', ')}` });
        }

        const einfuegen = db.prepare(
            "INSERT INTO Noten_Setlist (noten_id, setlist_id, position) VALUES (?, ?, ?)"
        );
        db.transaction(() => {
            db.prepare("DELETE FROM Noten_Setlist WHERE setlist_id = ?").run(setlist_id);
            noten_ids.forEach((id, i) => einfuegen.run(id, setlist_id, i + 1));
        })();

        res.status(200).json(ladeEintraege(db, setlist_id));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Datenbankfehler" });
    }
});
