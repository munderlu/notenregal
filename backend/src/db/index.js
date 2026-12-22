// backend/src/db/index.js
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const SCHEMA_PATH = path.join(import.meta.dirname, 'schema.sql');
const DEFAULT_DB_PATH = path.join(import.meta.dirname, '..', '..', 'data', 'notenregal.db');

/**
 * Öffnet die SQLite-Datenbank und legt fehlende Tabellen an.
 * @param {string} [dbPath] Dateipfad oder ':memory:' (z. B. für Tests)
 */
export function openDatabase(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
    if (dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.pragma('journal_mode = WAL');
    db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));
    const songColumns = db.prepare('PRAGMA table_info(Songs)').all();
    if (!songColumns.some(column => column.name === 'version')) {
        db.exec('ALTER TABLE Songs ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
    }
    const notenColumns = db.prepare('PRAGMA table_info(Noten)').all();
    if (!notenColumns.some(column => column.name === 'upload_key')) {
        db.exec('ALTER TABLE Noten ADD COLUMN upload_key TEXT');
    }
    if (!notenColumns.some(column => column.name === 'upload_hash')) {
        db.exec('ALTER TABLE Noten ADD COLUMN upload_hash TEXT');
    }
    if (!notenColumns.some(column => column.name === 'upload_state')) {
        db.exec("ALTER TABLE Noten ADD COLUMN upload_state TEXT NOT NULL DEFAULT 'ready'");
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_noten_upload_key ON Noten (upload_key)');

    return db;
}

let instance = null;

/**
 * Gibt die (einzige) geöffnete Datenbank zurück.
 * @param {string} [dbPath] Nur beim ersten Aufruf relevant.
 */
export function getDb(dbPath) {
    if (instance === null) {
        instance = openDatabase(dbPath);
    }
    return instance;
}
