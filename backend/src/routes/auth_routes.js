// backend/src/routes/auth_routes.js
import { Router } from 'express';
import bcrypt from 'bcrypt';
import {
    COOKIE_NAME,
    COOKIE_OPTIONEN,
    COOKIE_LOESCH_OPTIONEN,
    sitzungAnlegen,
    sitzungGueltig,
    sitzungLoeschen,
} from '../auth.js';

export const authRouter = Router();

authRouter.post('/login', async (req, res) => {
    const hash = process.env.ADMIN_PASSWORT_HASH;
    if (!hash) {
        return res.status(500).json({ error: 'ADMIN_PASSWORT_HASH ist nicht gesetzt.' });
    }

    const passwort = req.body?.passwort;
    if (typeof passwort !== 'string' || passwort.length === 0) {
        return res.status(401).json({ error: 'Falsches Passwort.' });
    }

    const ok = await bcrypt.compare(passwort, hash);
    if (!ok) {
        return res.status(401).json({ error: 'Falsches Passwort.' });
    }

    const token = sitzungAnlegen();
    res.cookie(COOKIE_NAME, token, COOKIE_OPTIONEN);
    res.json({ angemeldet: true });
});

authRouter.post('/logout', (req, res) => {
    sitzungLoeschen(req.cookies?.[COOKIE_NAME]);
    res.clearCookie(COOKIE_NAME, COOKIE_LOESCH_OPTIONEN);
    res.status(204).end();
});

authRouter.get('/ich', (req, res) => {
    if (!sitzungGueltig(req.cookies?.[COOKIE_NAME])) {
        return res.status(401).json({ error: 'Nicht angemeldet.' });
    }
    res.json({ angemeldet: true });
});
