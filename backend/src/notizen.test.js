// backend/src/notizen.test.js
import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { validiereNotiz, seiteZuPdf, exportiereMitNotizen } from './notizen.js';

describe('Notizen-Helfer', () => {
    it('rechnet Seitenkoordinaten für alle Drehungen korrekt in PDF-Koordinaten um', () => {
        const box = { x: 0, y: 0, width: 100, height: 200 };
        expect(seiteZuPdf(10, 20, box, 0)).toEqual({ x: 10, y: 180 });
        expect(seiteZuPdf(10, 20, box, 90)).toEqual({ x: 20, y: 10 });
        expect(seiteZuPdf(10, 20, box, 180)).toEqual({ x: 90, y: 20 });
        expect(seiteZuPdf(10, 20, box, 270)).toEqual({ x: 80, y: 190 });
    });

    it('validiert Freihand-Notizen und lehnt Text oder Unsinn ab', () => {
        expect(validiereNotiz({
            typ: 'freihand',
            daten: { punkte: [[1.26, 2.34]], farbe: '#FF0000', staerke: 2.5 },
        })).toEqual({
            typ: 'freihand',
            daten: { punkte: [[1.3, 2.3]], farbe: '#ff0000', staerke: 2.5 },
        });

        expect(validiereNotiz({
            typ: 'text',
            daten: { x: 10, y: 20, text: 'forte', farbe: '#1c1f22', groesse: 14 },
        }).error).toBeDefined();

        expect(validiereNotiz({ typ: 'freihand', daten: { punkte: [], staerke: 2 } }).error).toBeDefined();
        expect(validiereNotiz({ typ: 'freihand', daten: { punkte: [[NaN, 1]], staerke: 2 } }).error).toBeDefined();
    });

    it('brennt Freihand-Notizen fehlerfrei ins PDF', async () => {
        const doc = await PDFDocument.create();
        doc.addPage([400, 600]);
        const original = await doc.save();

        const exportiert = await exportiereMitNotizen(original, [
            { seite: 1, typ: 'freihand', daten: { punkte: [[10, 20], [50, 80]], farbe: '#1f3a5f', staerke: 3 } },
            { seite: 1, typ: 'freihand', daten: { punkte: [[100, 100]], farbe: '#b42318', staerke: 4 } },
        ]);

        const neu = await PDFDocument.load(exportiert);
        expect(neu.getPageCount()).toBe(1);
        expect(exportiert.length).toBeGreaterThan(original.length);
    });
});
