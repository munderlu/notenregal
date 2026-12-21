// backend/src/routes/links_routes.js
// Route zum Löschen einzelner Sprung-Links (/api/links/:link_id).

import { Router } from 'express';
import { getDb } from '../db/index.js';

export const linksRouter = Router();

const runden = (n) => Math.round(n * 10) / 10;

// Prüft und bereinigt einen Sprung-Link (Position auf Start- und Zielseite).
export function validiereLink(body) {
    const start_seite = Number(body?.start_seite);
    const ziel_seite = Number(body?.ziel_seite);
    const start_x = Number(body?.start_x);
    const start_y = Number(body?.start_y);
    const ziel_x = Number(body?.ziel_x);
    const ziel_y = Number(body?.ziel_y);

    if (!Number.isInteger(start_seite) || start_seite < 1 || start_seite > 2000) {
        return { error: 'Ungültige Startseite.' };
    }
    if (!Number.isInteger(ziel_seite) || ziel_seite < 1 || ziel_seite > 2000) {
        return { error: 'Ungültige Zielseite.' };
    }
    if (![start_x, start_y, ziel_x, ziel_y].every(Number.isFinite)) {
        return { error: 'Ungültige Link-Position.' };
    }

    return {
        start_seite,
        start_x: runden(start_x),
        start_y: runden(start_y),
        ziel_seite,
        ziel_x: runden(ziel_x),
        ziel_y: runden(ziel_y),
    };
}

linksRouter.delete('/:link_id', (req, res) => {
    const link_id = Number(req.params.link_id);
    try {
        const result = getDb().prepare('DELETE FROM Links WHERE link_id = ?').run(link_id);
        if (result.changes === 0) {
            return res.status(404).json({ error: 'Link nicht gefunden.' });
        }
        res.status(204).end();
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Datenbankfehler' });
    }
});
