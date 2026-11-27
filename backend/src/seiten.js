// backend/src/seiten.js
//
// Seitenbilder für den Noten-Viewer.
//
// Statt das PDF im Browser zu rendern (bei großen Scans mehrere Sekunden pro Seite,
// auf Tablets noch länger), wandelt der Server jede Seite einmal in ein Bild um und
// legt es im Cache ab. Der Browser lädt dann nur noch fertige Bilder.
//
// Benötigte Programme auf dem Server:
//   ghostscript   (gs)                  – rendert die Seiten
//   poppler-utils (pdfinfo, pdfimages)  – Seitengrößen und Art der Bilder im PDF
//
// Cache-Aufbau: <CACHE_PATH>/<noten_id>/
//   original.pdf   – lokale Kopie aus dem WebDAV (spart den Download bei jedem Aufruf)
//   seiten.json    – Seitengrößen, Format, Auflösung
//   seite-<n>.png|jpg

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { webdavClient, notenPfad } from './webdav.js';

const CACHE_DIR = path.resolve(
    process.env.CACHE_PATH || path.join(import.meta.dirname, '..', 'data', 'cache')
);

// Längere Seitenkante der Bilder in Pixeln – scharf auf Tablets mit hoher Pixeldichte
const LANGE_KANTE = 2400;
// Gleichzeitige Ghostscript-Prozesse
const PARALLEL = Math.max(1, Math.min(4, os.cpus().length - 1));

const ordner = (id) => path.join(CACHE_DIR, String(id));
const pdfDatei = (id) => path.join(ordner(id), 'original.pdf');
const metaDatei = (id) => path.join(ordner(id), 'seiten.json');
const bildDatei = (id, nr, format) =>
    path.join(ordner(id), `seite-${nr}.${format === 'jpeg' ? 'jpg' : 'png'}`);

function ausfuehren(befehl, args) {
    return new Promise((resolve, reject) => {
        execFile(befehl, args, { maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) {
                err.message += stderr ? `\n${stderr}` : '';
                reject(err);
            } else {
                resolve(stdout);
            }
        });
    });
}

async function existiert(datei) {
    try {
        await fs.access(datei);
        return true;
    } catch {
        return false;
    }
}

// Schreibt erst in eine temporäre Datei und benennt dann um – so liest nie jemand halbe Dateien
async function schreibeAtomar(ziel, daten) {
    const tmp = `${ziel}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, daten);
    await fs.rename(tmp, ziel);
}

// Läuft für jede ID höchstens einmal gleichzeitig; bei Fehler darf es erneut versucht werden
function einmalig(cache, id, fn) {
    if (!cache.has(id)) {
        const p = fn();
        cache.set(id, p);
        p.catch(() => cache.delete(id));
    }
    return cache.get(id);
}

// ---------------------------------- Original-PDF ----------------------------------

const pdfLaeufe = new Map();

/** Lokaler Pfad des PDFs; lädt es beim ersten Mal aus dem WebDAV. */
export function lokalesPdf(id) {
    return einmalig(pdfLaeufe, id, async () => {
        if (await existiert(pdfDatei(id))) return pdfDatei(id);
        const daten = await webdavClient.getFileContents(notenPfad(id));
        await fs.mkdir(ordner(id), { recursive: true });
        await schreibeAtomar(pdfDatei(id), Buffer.from(daten));
        return pdfDatei(id);
    });
}

/** Legt ein gerade hochgeladenes PDF direkt im Cache ab (spart den Umweg über das WebDAV). */
export async function speichereLokal(id, buffer) {
    await fs.mkdir(ordner(id), { recursive: true });
    await schreibeAtomar(pdfDatei(id), buffer);
}

// ---------------------------------- Seiteninfos -----------------------------------

const metaLaeufe = new Map();

/*
 * Bildformat je nach Inhalt:
 *   Foto-Scans (JPEG im PDF)        → JPEG, Fotos werden als PNG riesig
 *   reine Graustufen-/1-Bit-Scans   → PNG in Graustufen, klein und scharf
 *   sonst (z. B. Notensatz-Export)  → PNG in Farbe
 */
function waehleFormat(bilderListe) {
    const zeilen = bilderListe.split('\n').slice(2)
        .map(z => z.trim().split(/\s+/))
        .filter(spalten => spalten[2] === 'image');
    if (zeilen.some(s => s[8] === 'jpeg' || s[8] === 'jpx')) return 'jpeg';
    if (zeilen.length > 0 && zeilen.every(s => s[5] === 'gray')) return 'pnggray';
    return 'png16m';
}

/**
 * Seitengrößen (in PDF-Punkten), Format und Auflösung eines PDFs.
 * @returns {{ format: string, aufloesung: number, seiten: {breite: number, hoehe: number}[] }}
 */
export function seitenInfo(id) {
    return einmalig(metaLaeufe, id, async () => {
        try {
            return JSON.parse(await fs.readFile(metaDatei(id), 'utf8'));
        } catch {
            // noch nicht vorhanden – erzeugen
        }

        const pdf = await lokalesPdf(id);
        const [info, bilder] = await Promise.all([
            ausfuehren('pdfinfo', ['-f', '1', '-l', '100000', pdf]),
            ausfuehren('pdfimages', ['-list', pdf]),
        ]);

        const seiten = [];
        for (const zeile of info.split('\n')) {
            const groesse = zeile.match(/^Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+)/);
            if (groesse) {
                seiten[groesse[1] - 1] = { breite: Number(groesse[2]), hoehe: Number(groesse[3]) };
            }
            // Gedrehte Seiten: Breite und Höhe tauschen
            const drehung = zeile.match(/^Page\s+(\d+) rot:\s+(\d+)/);
            if (drehung && Number(drehung[2]) % 180 === 90) {
                const s = seiten[drehung[1] - 1];
                if (s) [s.breite, s.hoehe] = [s.hoehe, s.breite];
            }
        }
        if (seiten.length === 0) throw new Error('PDF hat keine Seiten');

        // Auflösung so wählen, dass die längere Kante der ersten Seite LANGE_KANTE Pixel hat
        const erste = seiten[0];
        const aufloesung = Math.round(LANGE_KANTE * 72 / Math.max(erste.breite, erste.hoehe));

        const meta = { format: waehleFormat(bilder), aufloesung, seiten };
        await schreibeAtomar(metaDatei(id), JSON.stringify(meta));
        return meta;
    });
}

// ---------------------------------- Rendern ---------------------------------------

// Warteschlange: angefragte Seiten (z. B. die gerade angezeigte) werden vorgezogen
const auftraege = new Map();   // "id:nr" -> { id, nr, promise, resolve, reject, gestartet }
const schlange = [];           // Schlüssel in Reihenfolge
let laufend = 0;

async function rendere(id, nr) {
    const meta = await seitenInfo(id);
    const ziel = bildDatei(id, nr, meta.format);
    if (await existiert(ziel)) return ziel;

    const pdf = await lokalesPdf(id);
    // In 2- bzw. 3-facher Auflösung rendern und herunterrechnen: glättet Linien,
    // sonst brechen dünne Notenlinien bei Scans weg
    const faktor = meta.format === 'jpeg' ? 2 : 3;
    const tmp = `${ziel}.${process.pid}.tmp`;
    await ausfuehren('gs', [
        '-q', '-dNOPAUSE', '-dBATCH', '-dSAFER',
        `-sDEVICE=${meta.format}`,
        `-r${meta.aufloesung * faktor}`,
        `-dDownScaleFactor=${faktor}`,
        ...(meta.format === 'jpeg' ? ['-dJPEGQ=85'] : []),
        `-dFirstPage=${nr}`, `-dLastPage=${nr}`,
        `-sOutputFile=${tmp}`,
        pdf,
    ]);
    await fs.rename(tmp, ziel);
    return ziel;
}

function starteNaechste() {
    while (laufend < PARALLEL && schlange.length > 0) {
        const schluessel = schlange.shift();
        const auftrag = auftraege.get(schluessel);
        auftrag.gestartet = true;
        laufend++;
        rendere(auftrag.id, auftrag.nr)
            .then(auftrag.resolve, auftrag.reject)
            .finally(() => {
                laufend--;
                auftraege.delete(schluessel);
                starteNaechste();
            });
    }
}

function einreihen(id, nr, vorne) {
    const schluessel = `${id}:${nr}`;
    let auftrag = auftraege.get(schluessel);
    if (!auftrag) {
        auftrag = { id, nr, gestartet: false };
        auftrag.promise = new Promise((resolve, reject) => {
            auftrag.resolve = resolve;
            auftrag.reject = reject;
        });
        auftrag.promise.catch(() => {});   // Fehler bekommt, wer wartet
        auftraege.set(schluessel, auftrag);
        schlange.push(schluessel);
    }
    if (vorne && !auftrag.gestartet) {
        schlange.splice(schlange.indexOf(schluessel), 1);
        schlange.unshift(schluessel);
    }
    starteNaechste();
    return auftrag.promise;
}

/** Ist das Bild der Seite schon fertig? */
export async function seiteFertig(id, nr) {
    const meta = await seitenInfo(id);
    return existiert(bildDatei(id, nr, meta.format));
}

/** Pfad zum Bild einer Seite; rendert sie bei Bedarf sofort (vor allen anderen). */
export async function seitenBild(id, nr) {
    const meta = await seitenInfo(id);
    const ziel = bildDatei(id, nr, meta.format);
    if (await existiert(ziel)) return ziel;
    return einreihen(id, nr, true);
}

/** Seiten im Hintergrund vorbereiten (hinten anstellen) – alle oder nur die ersten `bis`. */
export async function vorbereiten(id, bis = Infinity) {
    const meta = await seitenInfo(id);
    for (let nr = 1; nr <= Math.min(bis, meta.seiten.length); nr++) {
        if (!(await existiert(bildDatei(id, nr, meta.format)))) {
            einreihen(id, nr, false).catch(err => {
                console.error(`Seite ${nr} von Noten ${id} konnte nicht erzeugt werden:`, err.message);
            });
        }
    }
}

/** Cache einer Note löschen (beim Löschen der Noten). */
export async function entferneSeiten(id) {
    for (let i = schlange.length - 1; i >= 0; i--) {
        if (schlange[i].startsWith(`${id}:`)) {
            const auftrag = auftraege.get(schlange[i]);
            auftraege.delete(schlange[i]);
            schlange.splice(i, 1);
            auftrag.reject(new Error('Noten gelöscht'));
        }
    }
    pdfLaeufe.delete(id);
    metaLaeufe.delete(id);
    await fs.rm(ordner(id), { recursive: true, force: true });
}

/**
 * Räumt den Cache beim Start auf:
 *  - Ordner von Noten, die es nicht mehr gibt (gueltigeIds), werden gelöscht
 *  - halbfertige Dateien (z. B. wenn der Server mitten im Rendern beendet wurde) ebenso
 */
export async function aufraeumen(gueltigeIds) {
    const gueltig = new Set(gueltigeIds.map(String));
    let ordnerListe;
    try {
        ordnerListe = await fs.readdir(CACHE_DIR);
    } catch {
        return;   // noch kein Cache
    }
    for (const name of ordnerListe) {
        if (!gueltig.has(name)) {
            await fs.rm(path.join(CACHE_DIR, name), { recursive: true, force: true });
            continue;
        }
        const dateien = await fs.readdir(path.join(CACHE_DIR, name)).catch(() => []);
        await Promise.all(dateien
            .filter(d => d.endsWith('.tmp'))
            .map(d => fs.rm(path.join(CACHE_DIR, name, d), { force: true })));
    }
}

/** Prüft beim Start, ob die benötigten Programme installiert sind. */
export async function pruefeWerkzeuge() {
    const fehlend = [];
    for (const [befehl, args] of [['gs', ['--version']], ['pdfinfo', ['-v']], ['pdfimages', ['-v']]]) {
        try {
            await ausfuehren(befehl, args);
        } catch {
            fehlend.push(befehl);
        }
    }
    return fehlend;
}
