// backend/src/auth.js
import crypto from 'node:crypto';
import { getDb } from './db/index.js';

export const COOKIE_NAME = 'sid';
const SESSION_DAUER_MS = 30 * 24 * 60 * 60 * 1000; // 30 Tage

export const COOKIE_OPTIONEN = {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAUER_MS,
};

// Zum Löschen müssen httpOnly/secure/sameSite/path mit dem Setzen übereinstimmen.
export const COOKIE_LOESCH_OPTIONEN = {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
};

// In der Datenbank speichern wir nur den SHA-256-Hash der Sitzungs-ID.
function hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

export function abgelaufeneSitzungenLoeschen() {
    getDb().prepare('DELETE FROM Sitzungen WHERE laeuft_ab <= ?').run(new Date().toISOString());
}

export function sitzungAnlegen() {
    abgelaufeneSitzungenLoeschen();
    const token = crypto.randomBytes(32).toString('base64url');
    const jetzt = new Date();
    const laeuftAb = new Date(jetzt.getTime() + SESSION_DAUER_MS);

    getDb()
        .prepare('INSERT INTO Sitzungen (token_hash, erstellt, laeuft_ab) VALUES (?, ?, ?)')
        .run(hashToken(token), jetzt.toISOString(), laeuftAb.toISOString());

    return token;
}

export function sitzungGueltig(token) {
    if (!token || typeof token !== 'string') return false;

    const hash = hashToken(token);
    const db = getDb();
    const zeile = db.prepare('SELECT laeuft_ab FROM Sitzungen WHERE token_hash = ?').get(hash);
    if (!zeile) return false;

    if (zeile.laeuft_ab <= new Date().toISOString()) {
        db.prepare('DELETE FROM Sitzungen WHERE token_hash = ?').run(hash);
        return false;
    }

    return true;
}

export function sitzungLoeschen(token) {
    if (!token || typeof token !== 'string') return;
    getDb().prepare('DELETE FROM Sitzungen WHERE token_hash = ?').run(hashToken(token));
}

// Middleware: lässt nur Anfragen mit gültigem Session-Cookie durch.
export function requireAuth(req, res, next) {
    if (!sitzungGueltig(req.cookies?.[COOKIE_NAME])) {
        return res.status(401).json({ error: 'Nicht angemeldet.' });
    }
    next();
}
