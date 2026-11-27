// Datumswerte kommen als ISO-String ('2026-07-04') aus der Datenbank.
// Als lokales Datum lesen, sonst rutscht es je nach Zeitzone auf den Vortag.
function lokal(iso) {
    return new Date(`${iso}T00:00:00`);
}

// „Sa., 04.07.2026“
export function formatDatum(iso) {
    if (!iso) return '';
    const d = lokal(iso);
    const wochentag = d.toLocaleDateString('de-DE', { weekday: 'short' });
    // „Sa“ → „Sa.“ (je nach Browser mit oder ohne Punkt)
    const kurz = wochentag.endsWith('.') ? wochentag : `${wochentag}.`;
    return `${kurz}, ${isoZuDeutsch(iso)}`;
}

// '2026-07-04' → '04.07.2026'
export function isoZuDeutsch(iso) {
    const teile = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
    return teile ? `${teile[3]}.${teile[2]}.${teile[1]}` : '';
}

// '4.7.2026', '04.07.26' → '2026-07-04'; ungültig → null
export function deutschZuIso(text) {
    const teile = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\s*$/.exec(text ?? '');
    if (!teile) return null;
    const tag = Number(teile[1]);
    const monat = Number(teile[2]);
    const jahr = teile[3].length === 2 ? 2000 + Number(teile[3]) : Number(teile[3]);
    const d = new Date(jahr, monat - 1, tag);
    if (d.getFullYear() !== jahr || d.getMonth() !== monat - 1 || d.getDate() !== tag) return null;
    return `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}

// Teile für ein Kalenderblatt: { tag: '4', monat: 'Juli', jahr: '2026' }
export function kalenderblatt(iso) {
    const d = lokal(iso);
    return {
        tag: String(d.getDate()),
        monat: d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', ''),
        jahr: String(d.getFullYear()),
    };
}

// Heute als ISO-String in lokaler Zeit
export function heuteIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
