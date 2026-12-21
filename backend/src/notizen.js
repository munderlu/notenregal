// backend/src/notizen.js
// Validierung, Koordinaten-Umrechnung und PDF-Export für Freihand-Notizen.

import { PDFDocument, LineCapStyle, rgb } from 'pdf-lib';

const FARBE_REGEX = /^#[0-9a-fA-F]{6}$/;
const MAX_PUNKTE = 5000;

const runden = (n) => Math.round(n * 10) / 10;

// Prüft und bereinigt { typ, daten } einer Freihand-Notiz. Liefert { typ, daten } oder { error }.
export function validiereNotiz(body) {
    const { typ, daten } = body ?? {};
    if (typ !== 'freihand') {
        return { error: 'Nur Freihand-Notizen werden unterstützt.' };
    }
    if (!daten || typeof daten !== 'object') {
        return { error: 'Notizdaten fehlen.' };
    }

    const farbe = typeof daten.farbe === 'string' && FARBE_REGEX.test(daten.farbe)
        ? daten.farbe.toLowerCase()
        : '#1c1f22';

    if (!Array.isArray(daten.punkte) || daten.punkte.length === 0 || daten.punkte.length > MAX_PUNKTE) {
        return { error: 'Ungültige Punktliste.' };
    }
    const punkte = [];
    for (const p of daten.punkte) {
        if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
            return { error: 'Ungültiger Punkt in der Notiz.' };
        }
        punkte.push([runden(p[0]), runden(p[1])]);
    }
    const staerke = Number(daten.staerke);
    if (!Number.isFinite(staerke) || staerke <= 0 || staerke > 40) {
        return { error: 'Ungültige Strichstärke.' };
    }
    return { typ, daten: { punkte, farbe, staerke: runden(staerke) } };
}

// Rechnet Seitenkoordinaten (Ursprung oben links, wie im Viewer) in PDF-Koordinaten
// (Ursprung unten links, ggf. gedrehte Seite / CropBox) um.
export function seiteZuPdf(x, y, box, rotation = 0) {
    const r = ((rotation % 360) + 360) % 360;
    if (r === 90)  return { x: box.x + y, y: box.y + x };
    if (r === 180) return { x: box.x + box.width - x, y: box.y + y };
    if (r === 270) return { x: box.x + box.width - y, y: box.y + box.height - x };
    return { x: box.x + x, y: box.y + box.height - y };
}

function hexZuRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// Brennt alle Freihand-Notizen in eine Kopie des Original-PDFs ein und liefert die Bytes zurück.
export async function exportiereMitNotizen(pdfBytes, notizen) {
    const pdf = await PDFDocument.load(pdfBytes);
    const seitenAnzahl = pdf.getPageCount();

    for (const notiz of notizen) {
        if (notiz.typ !== 'freihand' || notiz.seite < 1 || notiz.seite > seitenAnzahl) continue;
        const page = pdf.getPage(notiz.seite - 1);
        const box = page.getCropBox();
        const rotation = page.getRotation().angle;
        const farbe = hexZuRgb(notiz.daten.farbe || '#1c1f22');
        const { punkte, staerke } = notiz.daten;

        if (punkte.length === 1) {
            const p = seiteZuPdf(punkte[0][0], punkte[0][1], box, rotation);
            page.drawCircle({ x: p.x, y: p.y, size: staerke / 2, color: farbe });
            continue;
        }
        for (let i = 1; i < punkte.length; i++) {
            const a = seiteZuPdf(punkte[i - 1][0], punkte[i - 1][1], box, rotation);
            const b = seiteZuPdf(punkte[i][0], punkte[i][1], box, rotation);
            page.drawLine({
                start: a,
                end: b,
                thickness: staerke,
                color: farbe,
                lineCap: LineCapStyle.Round,
            });
        }
    }

    return await pdf.save();
}
