// frontend/src/components/NotizenEbene.jsx
// SVG-Ebene für Freihand-Notizen über genau einer PDF-Seite.
// Alle Koordinaten werden in PDF-Punkten (Ursprung oben links) gespeichert.

import { useEffect, useLayoutEffect, useRef } from 'react';

const runden = (n) => Math.round(n * 10) / 10;

// Erzeugt den SVG-Pfad-String für einen Freihand-Strich.
function pfadAusPunkten(punkte) {
    if (punkte.length === 0) return '';
    return punkte.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
}

// Abstand eines Punktes p zur Strecke [a, b] (für Vereinfachung und Radierer).
function abstandZurStrecke(p, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const laenge2 = dx * dx + dy * dy;
    if (laenge2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / laenge2));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// Vereinfacht einen Strich (Ramer-Douglas-Peucker), damit er klein bleibt.
function vereinfachen(punkte, toleranz = 0.6) {
    if (punkte.length <= 2) return punkte;
    let maxAbstand = 0;
    let index = 0;
    const start = punkte[0];
    const ende = punkte[punkte.length - 1];

    for (let i = 1; i < punkte.length - 1; i++) {
        const d = abstandZurStrecke(punkte[i], start, ende);
        if (d > maxAbstand) {
            maxAbstand = d;
            index = i;
        }
    }

    if (maxAbstand > toleranz) {
        const links = vereinfachen(punkte.slice(0, index + 1), toleranz);
        const rechts = vereinfachen(punkte.slice(index), toleranz);
        return [...links.slice(0, -1), ...rechts];
    }
    return [start, ende];
}

// Prüft, ob der Punkt (x, y) nahe genug an einem Strich liegt (Radierer).
function trifftNotiz(notiz, x, y) {
    if (notiz.typ !== 'freihand') return false;
    const { punkte, staerke } = notiz.daten;
    const toleranz = Math.max(10, staerke * 1.5);
    if (punkte.length === 1) {
        return Math.hypot(x - punkte[0][0], y - punkte[0][1]) <= toleranz;
    }
    for (let i = 1; i < punkte.length; i++) {
        if (abstandZurStrecke([x, y], punkte[i - 1], punkte[i]) <= toleranz) {
            return true;
        }
    }
    return false;
}

export default function NotizenEbene({
    seite,
    scale,
    nummer,
    notizen,
    sichtbar,
    bearbeiten,
    werkzeug,
    farbe,
    staerke,
    onHinzufuegen,
    onLoeschen,
}) {
    const svgRef = useRef(null);
    const livePfadRef = useRef(null);
    const aktuellRef = useRef(null);       // laufender Freihand-Strich
    const aktivPointerRef = useRef(null);  // Pointer-ID des aktiven Zugs
    const radierStartRef = useRef(false);
    const geloeschtRef = useRef(new Set());

    const punktAusEvent = (e) => {
        const rect = svgRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(seite.breite, (e.clientX - rect.left) / scale));
        const y = Math.max(0, Math.min(seite.hoehe, (e.clientY - rect.top) / scale));
        return [runden(x), runden(y)];
    };

    const radierenBei = (x, y) => {
        for (const notiz of notizen) {
            if (geloeschtRef.current.has(notiz.notiz_id)) continue;
            if (trifftNotiz(notiz, x, y)) {
                geloeschtRef.current.add(notiz.notiz_id);
                onLoeschen(notiz);
            }
        }
    };

    const handlePointerDown = (e) => {
        if (e.button !== 0) return;

        // Ein Stift zeichnet auch dann, wenn der Bearbeiten-Modus nicht aktiv ist.
        const stift = e.pointerType === 'pen';
        if (!bearbeiten && !stift) return;

        // Handballen-Erkennung: läuft schon ein Stiftstrich, Touch ignorieren.
        if (aktivPointerRef.current !== null && e.pointerType === 'touch') return;

        // Verhindert, dass der Viewer den Klick als Blättern deutet.
        e.stopPropagation();

        const [x, y] = punktAusEvent(e);
        const effektivesWerkzeug = stift && !bearbeiten ? 'stift' : werkzeug;

        e.currentTarget.setPointerCapture?.(e.pointerId);
        aktivPointerRef.current = e.pointerId;

        if (effektivesWerkzeug === 'radierer') {
            radierStartRef.current = true;
            geloeschtRef.current.clear();
            radierenBei(x, y);
            return;
        }

        aktuellRef.current = [[x, y]];
        livePfadRef.current?.setAttribute('d', pfadAusPunkten(aktuellRef.current));
    };

    const handlePointerMove = (e) => {
        if (aktivPointerRef.current !== e.pointerId) return;
        e.stopPropagation();

        if (radierStartRef.current) {
            const [x, y] = punktAusEvent(e);
            radierenBei(x, y);
            return;
        }

        const punkte = aktuellRef.current;
        if (!punkte) return;

        const events = e.getCoalescedEvents?.() ?? [e];
        for (const ev of events) {
            const [x, y] = punktAusEvent(ev);
            const letzter = punkte[punkte.length - 1];
            if (!letzter || Math.hypot(x - letzter[0], y - letzter[1]) >= 0.4) {
                punkte.push([x, y]);
            }
        }
        livePfadRef.current?.setAttribute('d', pfadAusPunkten(punkte));
    };

    const abschliessen = (e, speichern) => {
        if (aktivPointerRef.current !== e.pointerId) return;
        e.stopPropagation();
        aktivPointerRef.current = null;

        if (radierStartRef.current) {
            radierStartRef.current = false;
            geloeschtRef.current.clear();
            return;
        }

        const roh = aktuellRef.current;
        aktuellRef.current = null;
        livePfadRef.current?.setAttribute('d', '');

        if (speichern && roh && roh.length > 0) {
            const punkte = vereinfachen(roh);
            onHinzufuegen(nummer, 'freihand', { punkte, farbe, staerke });
        }
    };

    // Stift (pointerType === 'pen') darf auch außerhalb des Bearbeiten-Modus zeichnen,
    // obwohl das SVG selbst dann pointer-events: none hat (Finger/Maus blättern weiter).
    const handlerRef = useRef(null);
    useLayoutEffect(() => {
        handlerRef.current = { handlePointerDown, handlePointerMove, abschliessen };
    });
    useEffect(() => {
        if (bearbeiten) return;
        const seiteEl = svgRef.current?.parentElement;
        if (!seiteEl) return;

        const down = (e) => { if (e.pointerType === 'pen') handlerRef.current.handlePointerDown(e); };
        const move = (e) => { if (e.pointerType === 'pen') handlerRef.current.handlePointerMove(e); };
        const up = (e) => { if (e.pointerType === 'pen') handlerRef.current.abschliessen(e, true); };
        const cancel = (e) => { if (e.pointerType === 'pen') handlerRef.current.abschliessen(e, false); };

        seiteEl.addEventListener('pointerdown', down);
        seiteEl.addEventListener('pointermove', move);
        seiteEl.addEventListener('pointerup', up);
        seiteEl.addEventListener('pointercancel', cancel);
        return () => {
            seiteEl.removeEventListener('pointerdown', down);
            seiteEl.removeEventListener('pointermove', move);
            seiteEl.removeEventListener('pointerup', up);
            seiteEl.removeEventListener('pointercancel', cancel);
        };
    }, [bearbeiten]);

    const zeigen = sichtbar || bearbeiten;
    const svgKlassen = [
        'viewer__notizen',
        bearbeiten && 'viewer__notizen--bearbeiten',
        bearbeiten && werkzeug === 'radierer' && 'viewer__notizen--radierer',
        !zeigen && 'viewer__notizen--versteckt',
    ].filter(Boolean).join(' ');

    return (
        <svg
            ref={svgRef}
            viewBox={`0 0 ${seite.breite} ${seite.hoehe}`}
            className={svgKlassen}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => abschliessen(e, true)}
            onPointerCancel={(e) => abschliessen(e, false)}
            aria-hidden={!zeigen || undefined}
        >
            {notizen.map((notiz) => {
                if (notiz.typ !== 'freihand') return null;
                const { punkte, farbe: strichFarbe, staerke: strichStaerke } = notiz.daten;
                if (punkte.length === 1) {
                    return (
                        <circle
                            key={notiz.notiz_id}
                            cx={punkte[0][0]}
                            cy={punkte[0][1]}
                            r={strichStaerke / 2}
                            fill={strichFarbe}
                        />
                    );
                }
                return (
                    <path
                        key={notiz.notiz_id}
                        d={pfadAusPunkten(punkte)}
                        fill="none"
                        stroke={strichFarbe}
                        strokeWidth={strichStaerke}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                );
            })}
            {/* Vorschau des gerade gezeichneten Strichs (ohne React-Re-Render) */}
            <path
                ref={livePfadRef}
                fill="none"
                stroke={farbe}
                strokeWidth={staerke}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}
