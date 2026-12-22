-- Datenbankschema Notenregal (SQLite)
-- Grundlage: docs/Relationen.md und docs/ERM.drawio.html

PRAGMA foreign_keys = ON;

-- ============================================================
-- Entitäten
-- ============================================================

CREATE TABLE IF NOT EXISTS Songs (
    song_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    title     TEXT NOT NULL,
    composer  TEXT,
    version   INTEGER NOT NULL DEFAULT 1
);

-- Eine Note (PDF für ein Instrument) gehört zu genau einem Song.
CREATE TABLE IF NOT EXISTS Noten (
    noten_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    instrument    TEXT NOT NULL,
    song_id       INTEGER NOT NULL
                  REFERENCES Songs (song_id) ON DELETE CASCADE,
    upload_key    TEXT,
    upload_hash   TEXT,
    upload_state  TEXT NOT NULL DEFAULT 'ready'
);

CREATE TABLE IF NOT EXISTS Sammlungen (
    sammlung_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Sammlung_Create_Requests (
    request_key TEXT PRIMARY KEY,
    payload_hash TEXT NOT NULL,
    sammlung_id INTEGER NOT NULL REFERENCES Sammlungen (sammlung_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Setlisten (
    setlist_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    datum       TEXT  -- ISO-8601, z. B. '2026-10-15'
);

CREATE TABLE IF NOT EXISTS Setlist_Create_Requests (
    request_key TEXT PRIMARY KEY,
    payload_hash TEXT NOT NULL,
    setlist_id INTEGER NOT NULL REFERENCES Setlisten (setlist_id) ON DELETE CASCADE
);

-- Öffentliche Freigabe über einen Link, optional mit Passwort.
CREATE TABLE IF NOT EXISTS Freigaben (
    freigabe_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT NOT NULL,
    passwort     TEXT,                  -- nur Hash speichern (z. B. bcrypt), NULL = ohne Passwort
    link         TEXT NOT NULL UNIQUE   -- SHA-256-Hash des zufälligen URL-Tokens
);

-- Angemeldete Sitzungen (gespeichert wird nur der SHA-256-Hash des Session-Cookies).
CREATE TABLE IF NOT EXISTS Sitzungen (
    token_hash  TEXT PRIMARY KEY,
    erstellt    TEXT NOT NULL,  -- ISO-8601
    laeuft_ab   TEXT NOT NULL   -- ISO-8601
);

-- Notizen über einer Noten-PDF (nicht-destruktiv, eine Zeile pro Freihand-Strich).
-- Koordinaten in daten sind Seitenkoordinaten in PDF-Punkten, Ursprung oben links.
CREATE TABLE IF NOT EXISTS Notizen (
    notiz_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    noten_id  INTEGER NOT NULL REFERENCES Noten (noten_id) ON DELETE CASCADE,
    seite     INTEGER NOT NULL CHECK (seite >= 1),
    typ       TEXT    NOT NULL CHECK (typ = 'freihand'),
    daten     TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS Notiz_Create_Requests (
    request_key TEXT PRIMARY KEY,
    payload_hash TEXT NOT NULL,
    notiz_id    INTEGER NOT NULL REFERENCES Notizen (notiz_id) ON DELETE CASCADE
);

-- Interaktive Sprung-Links im Viewer (nicht im PDF-Export).
-- Koordinaten sind Seitenkoordinaten in PDF-Punkten, Ursprung oben links.
CREATE TABLE IF NOT EXISTS Links (
    link_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    noten_id     INTEGER NOT NULL REFERENCES Noten (noten_id) ON DELETE CASCADE,
    start_seite  INTEGER NOT NULL CHECK (start_seite >= 1),
    start_x      REAL    NOT NULL,
    start_y      REAL    NOT NULL,
    ziel_seite   INTEGER NOT NULL CHECK (ziel_seite >= 1),
    ziel_x       REAL    NOT NULL,
    ziel_y       REAL    NOT NULL
);

CREATE TABLE IF NOT EXISTS Link_Create_Requests (
    request_key TEXT PRIMARY KEY,
    payload_hash TEXT NOT NULL,
    link_id     INTEGER NOT NULL REFERENCES Links (link_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Song_Create_Requests (
    request_key TEXT PRIMARY KEY,
    payload_hash TEXT NOT NULL,
    song_id     INTEGER NOT NULL REFERENCES Songs (song_id) ON DELETE CASCADE
);

-- ============================================================
-- Beziehungstabellen (n:m)
-- ============================================================

CREATE TABLE IF NOT EXISTS Song_Sammlung (
    song_id      INTEGER NOT NULL REFERENCES Songs (song_id) ON DELETE CASCADE,
    sammlung_id  INTEGER NOT NULL REFERENCES Sammlungen (sammlung_id) ON DELETE CASCADE,
    PRIMARY KEY (song_id, sammlung_id)
);

-- position bestimmt die Reihenfolge in der Setliste.
-- Dieselbe Note darf mehrfach (an verschiedenen Positionen) vorkommen.
CREATE TABLE IF NOT EXISTS Noten_Setlist (
    noten_id    INTEGER NOT NULL REFERENCES Noten (noten_id) ON DELETE CASCADE,
    setlist_id  INTEGER NOT NULL REFERENCES Setlisten (setlist_id) ON DELETE CASCADE,
    position    INTEGER NOT NULL CHECK (position >= 1),
    PRIMARY KEY (noten_id, setlist_id, position),
    UNIQUE (setlist_id, position)
);

CREATE TABLE IF NOT EXISTS Freigabe_Song (
    freigabe_id  INTEGER NOT NULL REFERENCES Freigaben (freigabe_id) ON DELETE CASCADE,
    song_id      INTEGER NOT NULL REFERENCES Songs (song_id) ON DELETE CASCADE,
    PRIMARY KEY (freigabe_id, song_id)
);

CREATE TABLE IF NOT EXISTS Freigabe_Noten (
    freigabe_id  INTEGER NOT NULL REFERENCES Freigaben (freigabe_id) ON DELETE CASCADE,
    noten_id     INTEGER NOT NULL REFERENCES Noten (noten_id) ON DELETE CASCADE,
    PRIMARY KEY (freigabe_id, noten_id)
);

CREATE TABLE IF NOT EXISTS Freigabe_Sammlung (
    freigabe_id  INTEGER NOT NULL REFERENCES Freigaben (freigabe_id) ON DELETE CASCADE,
    sammlung_id  INTEGER NOT NULL REFERENCES Sammlungen (sammlung_id) ON DELETE CASCADE,
    PRIMARY KEY (freigabe_id, sammlung_id)
);

CREATE TABLE IF NOT EXISTS Freigabe_Setlist (
    freigabe_id  INTEGER NOT NULL REFERENCES Freigaben (freigabe_id) ON DELETE CASCADE,
    setlist_id   INTEGER NOT NULL REFERENCES Setlisten (setlist_id) ON DELETE CASCADE,
    PRIMARY KEY (freigabe_id, setlist_id)
);

-- Kurzlebiger, auf eine passwortgeschützte Freigabe beschränkter Zugang.
-- Es wird nur der Hash des zusätzlichen Zugangstokens gespeichert.
CREATE TABLE IF NOT EXISTS Freigabe_Sitzungen (
    freigabe_id INTEGER NOT NULL REFERENCES Freigaben (freigabe_id) ON DELETE CASCADE,
    token_hash  TEXT NOT NULL PRIMARY KEY,
    laeuft_ab   TEXT NOT NULL
);

-- ============================================================
-- Indizes für Fremdschlüssel / Suche (F01, F02)
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_noten_song            ON Noten (song_id);
CREATE INDEX IF NOT EXISTS idx_noten_instrument      ON Noten (instrument);
CREATE INDEX IF NOT EXISTS idx_songs_title           ON Songs (title);
CREATE INDEX IF NOT EXISTS idx_songs_composer        ON Songs (composer);
CREATE INDEX IF NOT EXISTS idx_song_sammlung_samml   ON Song_Sammlung (sammlung_id);
CREATE INDEX IF NOT EXISTS idx_noten_setlist_noten   ON Noten_Setlist (noten_id);
CREATE INDEX IF NOT EXISTS idx_freigabe_song_song    ON Freigabe_Song (song_id);
CREATE INDEX IF NOT EXISTS idx_freigabe_noten_noten  ON Freigabe_Noten (noten_id);
CREATE INDEX IF NOT EXISTS idx_freigabe_samml_samml  ON Freigabe_Sammlung (sammlung_id);
CREATE INDEX IF NOT EXISTS idx_freigabe_setl_setl    ON Freigabe_Setlist (setlist_id);
CREATE INDEX IF NOT EXISTS idx_notizen_noten         ON Notizen (noten_id, seite);
CREATE INDEX IF NOT EXISTS idx_links_noten           ON Links (noten_id, start_seite);
