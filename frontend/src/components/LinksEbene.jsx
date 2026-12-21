import { useMemo } from 'react';

// Positions-Links als Viewer-Ebene. Koordinaten werden wie die Notizen in PDF-Punkten gespeichert.
export default function LinksEbene({
    seite,
    scale,
    nummer,
    links = [],
    sichtbar,
    vorschau,
    platzieren = false,
    bearbeiten = false,
    radierer = false,
    onPosition,
    onSpringen,
    onLoeschen,
}) {
    const seitenLinks = useMemo(
        () => links.flatMap(link => [
            ...(link.start_seite === nummer ? [{ link, start: true }] : []),
            ...(link.ziel_seite === nummer ? [{ link, start: false }] : []),
        ]),
        [links, nummer],
    );
    if (!sichtbar && !platzieren) return null;

    const groesse = 22 / Math.max(scale, 0.1);
    const punktAusEvent = (e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        return {
            seite: nummer,
            x: Math.max(0, Math.min(seite.breite, ((e.clientX - rect.left) / rect.width) * seite.breite)),
            y: Math.max(0, Math.min(seite.hoehe, ((e.clientY - rect.top) / rect.height) * seite.hoehe)),
        };
    };

    return (
        <svg
            viewBox={`0 0 ${seite.breite} ${seite.hoehe}`}
            className={`viewer__links${platzieren ? ' viewer__links--platzieren' : ''}`}
            aria-label={`Sprung-Links auf Seite ${nummer}`}
            onPointerDown={platzieren ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                onPosition?.(punktAusEvent(e));
            } : undefined}
        >
            {vorschau?.seite === nummer && (
                <g
                    className="viewer__link-marke viewer__link-marke--vorschau"
                    transform={`translate(${vorschau.x} ${vorschau.y})`}
                    style={{ '--link-groesse': groesse }}
                >
                    <circle r={groesse * 0.62} />
                    <text y={groesse * 0.18}>•</text>
                </g>
            )}
            {sichtbar && seitenLinks.map(({ link, start }) => {
                const x = start ? link.start_x : link.ziel_x;
                const y = start ? link.start_y : link.ziel_y;
                const klickbar = start && !platzieren && (!bearbeiten || radierer);
                return (
                    <g
                        key={`${link.link_id}-${start ? 'start' : 'ziel'}`}
                        className={`viewer__link-marke${start ? ' viewer__link-marke--start' : ' viewer__link-marke--ziel'}${klickbar ? ' viewer__link-marke--klickbar' : ''}`}
                        transform={`translate(${x} ${y})`}
                        style={{ '--link-groesse': groesse }}
                        role={klickbar ? 'button' : undefined}
                        tabIndex={klickbar ? 0 : undefined}
                        aria-label={start ? `Sprung zu Seite ${link.ziel_seite}` : `Ziel von Link auf Seite ${link.start_seite}`}
                        onPointerDown={klickbar ? e => {
                            e.stopPropagation();
                            if (radierer) {
                                e.preventDefault();
                                onLoeschen?.(link);
                            }
                        } : undefined}
                        onClick={klickbar && !radierer ? e => {
                            e.preventDefault();
                            e.stopPropagation();
                            onSpringen?.(link);
                        } : undefined}
                        onKeyDown={klickbar && !radierer ? e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSpringen?.(link);
                            }
                        } : undefined}
                    >
                        {start ? (
                            <>
                                <circle r={groesse * 0.62} />
                                <text y={groesse * 0.18}>{link.ziel_seite > link.start_seite ? '→' : '←'}</text>
                                <text className="viewer__link-zielnummer" x={groesse * 0.58} y={-groesse * 0.58}>
                                    {link.ziel_seite}
                                </text>
                            </>
                        ) : <circle className="viewer__link-zielring" r={groesse * 0.6} />}
                    </g>
                );
            })}
        </svg>
    );
}
