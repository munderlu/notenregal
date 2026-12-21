// backend/src/routes/notizen_routes.js
// Route zum Löschen einzelner Notizen (/api/notizen/:notiz_id).

import { Router } from 'express';
import { getDb } from '../db/index.js';

export const notizenRouter = Router();

export function zeileZuNotiz(row) {
    return {
        notiz_id: row.notiz_id,
        noten_id: row.noten_id,
        seite: row.seite,
        typ: row.typ,
        daten: JSON.parse(row.daten),
    };
}

notizenRouter.delete('/:notiz_id', (req, res) => {
    const notiz_id = Number(req.params.notiz_id);
    try {
        const result = getDb().prepare('DELETE FROM Notizen WHERE notiz_id = ?').run(notiz_id);
        if (result.changes === 0) {
            return res.status(404).json({ error: 'Notiz nicht gefunden.' });
        }
        res.status(204).end();
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Datenbankfehler' });
    }
});
