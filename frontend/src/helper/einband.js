// Jede Sammlung bekommt eine feste Einbandfarbe und Rückenhöhe,
// abgeleitet aus ihrer ID – so sieht das Regal bei jedem Besuch gleich aus.

const FARBEN = 6;

function idWert(id) {
    const zahl = Number(id);
    if (Number.isFinite(zahl)) return zahl;
    return [...String(id)].reduce((wert, zeichen) => (wert * 31 + zeichen.codePointAt(0)) >>> 0, 0);
}

export function einbandFarbe(sammlung_id) {
    return `var(--spine-${(idWert(sammlung_id) % FARBEN) + 1})`;
}

// Höhe in Prozent der maximalen Rückenhöhe (zwischen 82 % und 100 %)
export function einbandHoehe(sammlung_id) {
    const pseudoZufall = (idWert(sammlung_id) * 37) % 7;
    return 82 + pseudoZufall * 3;
}

// Breite des Buchrückens in rem (dünne, normale und dicke Bände)
export function einbandBreite(sammlung_id) {
    return [3.25, 2.75, 3.75, 3.25, 3][(idWert(sammlung_id) * 13) % 5];
}
