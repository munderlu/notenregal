// backend/src/seiten.test.js
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Eigener, temporärer Cache – muss vor dem Import des Moduls gesetzt sein
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notenregal-seiten-'));
process.env.CACHE_PATH = tmp;
const seiten = await import('./seiten.js');

const werkzeugeDa = (await seiten.pruefeWerkzeuge()).length === 0;

// Kleines PDF mit drei Seiten (A4 hoch, A4 hoch, A4 quer), erzeugt mit Ghostscript
function testPdf() {
    const ps = path.join(tmp, 'test.ps');
    fs.writeFileSync(ps, [
        '%!PS',
        '<< /PageSize [595 842] >> setpagedevice /Helvetica findfont 48 scalefont setfont 100 400 moveto (Seite 1) show showpage',
        '100 400 moveto (Seite 2) show showpage',
        '<< /PageSize [842 595] >> setpagedevice 100 300 moveto (Seite 3) show showpage',
    ].join('\n'));
    const pdf = path.join(tmp, 'test.pdf');
    execFileSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pdfwrite', `-sOutputFile=${pdf}`, ps]);
    return fs.readFileSync(pdf);
}

describe.skipIf(!werkzeugeDa)('Seitenbilder', () => {
    beforeAll(async () => {
        await seiten.speichereLokal(42, testPdf());
    });

    it('liest Seitenzahl, Größen und wählt ein Format', async () => {
        const info = await seiten.seitenInfo(42);
        expect(info.seiten).toHaveLength(3);
        expect(info.seiten[0]).toEqual({ breite: 595, hoehe: 842 });
        expect(info.seiten[2]).toEqual({ breite: 842, hoehe: 595 });
        expect(info.format).toBe('png16m');      // keine Bilder im PDF → Farb-PNG
        expect(info.aufloesung).toBe(205);       // 2400 px auf 842 pt
    });

    it('erzeugt das Bild einer Seite in der richtigen Größe', async () => {
        expect(await seiten.seiteFertig(42, 2)).toBe(false);
        const datei = await seiten.seitenBild(42, 2);

        expect(await seiten.seiteFertig(42, 2)).toBe(true);
        const png = fs.readFileSync(datei);
        expect(png.subarray(1, 4).toString()).toBe('PNG');
        // Breite/Höhe stehen im IHDR-Block
        const breite = png.readUInt32BE(16);
        const hoehe = png.readUInt32BE(20);
        expect(Math.abs(hoehe - 2400)).toBeLessThanOrEqual(3);
        expect(Math.abs(breite - 595 * 205 / 72)).toBeLessThanOrEqual(3);
    });

    it('löscht den Cache einer Note', async () => {
        await seiten.entferneSeiten(42);
        expect(fs.existsSync(path.join(tmp, '42'))).toBe(false);
    });
});

describe('Cache aufräumen', () => {
    it('löscht Ordner unbekannter Noten und halbfertige Dateien', async () => {
        fs.mkdirSync(path.join(tmp, '7'), { recursive: true });
        fs.writeFileSync(path.join(tmp, '7', 'seite-1.png'), 'x');
        fs.writeFileSync(path.join(tmp, '7', 'seite-2.png.123.tmp'), 'x');
        fs.mkdirSync(path.join(tmp, '8'), { recursive: true });

        await seiten.aufraeumen([7]);

        expect(fs.readdirSync(path.join(tmp, '7'))).toEqual(['seite-1.png']);
        expect(fs.existsSync(path.join(tmp, '8'))).toBe(false);
    });
});

afterAll(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
});
