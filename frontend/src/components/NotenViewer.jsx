import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import {
    getSongDetails, getNoten, getNotenUrl, getSetlistDetails, getNotenSeiten, getSeitenBildUrl,
    getNotizen, addNotiz, deleteNotiz, getNotenLinks, addNotenLink, deleteNotenLink,
    isRetryableRequestFailure,
} from "../helper/api";
import {
    overlayQueuedViewerChanges,
    queueViewerCreate,
    queueViewerDelete,
    offlineQueueEvent,
} from "../helper/offlineQueue";
import {
    CloseIcon, DownloadIcon, ChevronLeftIcon, ChevronRightIcon,
    ZoomInIcon, ZoomOutIcon, FitPageIcon, FitWidthIcon,
    ScrollIcon, EinzelseiteIcon, DoppelseiteIcon, HalbseiteIcon,
    VollbildIcon, VollbildVerlassenIcon,
    PencilIcon, EraserIcon, UndoIcon, EyeIcon, EyeOffIcon, LinkIcon,
} from "./Icons";
import NotizenEbene from "./NotizenEbene";
import LinksEbene from "./LinksEbene";

const ZOOM_STUFEN = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const RAND = 16;            // Abstand der Seiten zum Rand des Viewers (px)
const LUECKE = 16;          // Abstand zwischen zwei Seiten (px)

const ANSICHTEN = [
    { id: 'scrollen', label: 'Scrollen', text: 'Alle Seiten untereinander', Icon: ScrollIcon },
    { id: 'einzel', label: 'Einzelseite', text: 'Eine Seite, ganz umblättern', Icon: EinzelseiteIcon },
    { id: 'doppel', label: 'Doppelseite', text: 'Zwei Seiten nebeneinander', Icon: DoppelseiteIcon },
    { id: 'halb', label: 'Halbe Seite', text: 'Oben schon die nächste Seite', Icon: HalbseiteIcon },
];

// Die gewählte Ansicht merkt sich der Browser – fehlt der Speicher, gibt es den Standard
const SPEICHER_ANSICHT = 'notenregal.ansicht';
const SPEICHER_NOTIZEN_SICHTBAR = 'notenregal.notizenSichtbar';

const NOTIZ_FARBEN = [
    { id: '#1c1f22', label: 'Schwarz' },
    { id: '#1f3a5f', label: 'Blau' },
    { id: '#b42318', label: 'Rot' },
];
const NOTIZ_STAERKEN = [
    { wert: 1.5, label: 'Dünn' },
    { wert: 3, label: 'Mittel' },
    { wert: 6, label: 'Dick' },
];

function gespeicherteNotizenSichtbar() {
    try {
        return localStorage.getItem(SPEICHER_NOTIZEN_SICHTBAR) !== '0';
    } catch { /* kein Speicher verfügbar */ }
    return true;
}

function speichereNotizenSichtbar(sichtbar) {
    try {
        localStorage.setItem(SPEICHER_NOTIZEN_SICHTBAR, sichtbar ? '1' : '0');
    } catch { /* kein Speicher verfügbar */ }
}

function gespeicherteAnsicht() {
    try {
        const gespeichert = localStorage.getItem(SPEICHER_ANSICHT);
        if (ANSICHTEN.some(a => a.id === gespeichert)) return gespeichert;
    } catch { /* kein Speicher verfügbar */ }
    return 'scrollen';
}

function speichereAnsicht(ansicht) {
    try {
        localStorage.setItem(SPEICHER_ANSICHT, ansicht);
    } catch { /* kein Speicher verfügbar */ }
}

// Vollbild – Safari auf dem iPad kennt nur die webkit-Variante, das iPhone gar keine
const vollbildMoeglich = typeof document !== 'undefined'
    && (document.fullscreenEnabled || document.webkitFullscreenEnabled);
const vollbildElement = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null;

// Wie lange die eingeblendete Leiste im Vollbild stehen bleibt (ms)
const LEISTE_AUSBLENDEN_NACH = 3000;
// Mauszeiger so nah am oberen Rand blendet die Leiste im Vollbild ein (px)
const LEISTE_MAUSZONE = 48;
// Bedienhinweis nur beim ersten Vollbild seit dem Laden der Seite zeigen
let vollbildHinweisGezeigt = false;

/*
 * Vollbild-Ansicht für ein Noten-PDF.
 * Die Seiten kommen als fertige Bilder vom Server (siehe backend/src/seiten.js) –
 * das ist auch bei großen Scans und auf Tablets schnell.
 * Routen: /songs/:song_id/noten/:noten_id               – einzelne Noten
 *         /setlisten/:setlist_id/spielen/:position      – Setlist von vorne bis hinten
 *
 * In einer Setlist geht es am Ende eines Stücks direkt ins nächste weiter
 * (und am Anfang zurück auf die letzte Seite des vorigen).
 *
 * Ansichten: Scrollen, Einzelseite, Doppelseite und Halbe Seite (halbseitig blättern).
 * In den Blätter-Ansichten: rechts tippen/nach links wischen = weiter, links = zurück.
 * Tastatur (und Blätter-Pedale): →/Bild↓ weiter, ←/Bild↑ zurück, +/− zoomen, Esc schließt.
 *
 * Vollbild (F): Die Leiste verschwindet, die Noten bekommen den ganzen Bildschirm. Wo der
 * Browser es kann, geht zusätzlich das Fenster ins echte Vollbild (ohne Browser- und
 * Systemleisten); auf dem iPhone wird nur die Leiste ausgeblendet.
 * Leiste zurückholen: in die Mitte tippen, mit der Maus an den oberen Rand oder Esc
 * (beendet das Vollbild).
 */
export default function NotenViewer() {
    const params = useParams();
    const { song_id, setlist_id } = params;
    const position = Number(params.position) || 1;
    const navigate = useNavigate();
    const location = useLocation();

    const [song, setSong] = useState(null);
    const [setlist, setSetlist] = useState(null);
    const [alleNoten, setAlleNoten] = useState([]);
    const [seiten, setSeiten] = useState([]);
    const [error, setError] = useState(null);
    const [ansicht, setAnsicht] = useState(gespeicherteAnsicht);
    const [zoom, setZoom] = useState('seite');      // nur beim Scrollen: 'seite' | 'breite' | Zahl
    const [platz, setPlatz] = useState({ breite: 0, hoehe: 0 });
    const [seite, setSeite] = useState(0);           // aktuelle Seite (0-basiert)
    const [halb, setHalb] = useState(false);         // halbseitig: oben schon die nächste Seite
    const [vollbild, setVollbild] = useState(false);         // Leiste ausgeblendet, Noten bildschirmfüllend
    const [leisteOffen, setLeisteOffen] = useState(false);   // im Vollbild: Leiste kurz eingeblendet
    const [leisteKontakt, setLeisteKontakt] = useState(0);   // startet die Ausblende-Zeit neu
    const [hinweis, setHinweis] = useState(false);

    // Notizen über der PDF
    const [notizen, setNotizen] = useState([]);
    const [links, setLinks] = useState([]);
    const [linkStart, setLinkStart] = useState(null);
    const [linkHinweis, setLinkHinweis] = useState(null);
    const [notizenSichtbar, setNotizenSichtbar] = useState(gespeicherteNotizenSichtbar);
    const [bearbeiten, setBearbeiten] = useState(false);
    const [werkzeug, setWerkzeug] = useState('stift');       // 'stift' | 'radierer' | 'link'
    const [notizFarbe, setNotizFarbe] = useState(NOTIZ_FARBEN[0].id);
    const [notizStaerke, setNotizStaerke] = useState(NOTIZ_STAERKEN[1].wert);
    const [undoStapel, setUndoStapel] = useState([]);
    const [notizFehler, setNotizFehler] = useState(null);
    const [zielPositionVersion, setZielPositionVersion] = useState(0);
    const linkVerbrauchtRef = useRef(new Set());
    const navigationsVerlaufRef = useRef([]);
    const zielPositionRef = useRef(null);

    const viewerRef = useRef(null);
    const leisteRef = useRef(null);
    const scrollRef = useRef(null);
    const seitenRefs = useRef([]);
    const seiteRef = useRef(0);
    useLayoutEffect(() => { seiteRef.current = seite; });

    const n = seiten.length;
    const geblaettert = ansicht !== 'scrollen';

    // Setlist-Modus: welche Noten gerade dran sind, ergibt sich aus der Position
    const eintraege = setlist?.eintraege ?? [];
    const eintrag = setlist_id ? eintraege[position - 1] : null;
    const noten_id = setlist_id ? eintrag?.noten_id : params.noten_id;
    const noten = alleNoten.find(x => x.noten_id === Number(noten_id));
    const hatVorheriges = Boolean(setlist_id) && position > 1;
    const hatNaechstes = Boolean(setlist_id) && position < eintraege.length;
    const spielUrl = (pos) => `/setlisten/${setlist_id}/spielen/${pos}`;
    // Eigener Schlüssel je Stück – dieselben Noten können in einer Setlist zweimal hintereinander stehen
    const ladeSchluessel = setlist_id ? `${position}-${noten_id}` : noten_id;

    const schliessen = useCallback(
        () => navigate(setlist_id ? `/setlisten/${setlist_id}` : `/songs/${song_id}`),
        [navigate, setlist_id, song_id]
    );

    // Für das Laden des PDFs: Beim Zurückblättern ins vorige Stück auf dessen letzter Seite starten
    const vonHintenRef = useRef(false);
    const ansichtRef = useRef(ansicht);
    useLayoutEffect(() => {
        vonHintenRef.current = Boolean(location.state?.vonHinten);
        ansichtRef.current = ansicht;
    });

    // Setlist laden
    useEffect(() => {
        if (!setlist_id) return;
        let aktiv = true;
        getSetlistDetails(setlist_id)
            .then(s => aktiv && setSetlist(s))
            .catch(() => aktiv && setError('Diese Setlist gibt es nicht (mehr).'));
        return () => { aktiv = false; };
    }, [setlist_id]);

    // Song und alle Noten laden (für Titel und Instrument-Wechsel)
    useEffect(() => {
        if (!song_id) return;
        let aktiv = true;
        Promise.all([getSongDetails(song_id), getNoten(song_id)])
            .then(([s, liste]) => {
                if (!aktiv) return;
                setSong(s);
                setAlleNoten([...liste].sort((a, b) => a.instrument.localeCompare(b.instrument, 'de')));
            })
            .catch(() => aktiv && setError('Diese Noten gibt es nicht (mehr).'));
        return () => { aktiv = false; };
    }, [song_id]);

    // Seitenliste der Noten laden
    useEffect(() => {
        let aktiv = true;
        setSeiten([]);
        setError(null);
        setSeite(0);
        setHalb(false);
        scrollRef.current?.scrollTo(0, 0);
        if (!noten_id) return;

        getNotenSeiten(noten_id)
            .then(liste => {
                if (!aktiv) return;
                setSeiten(liste.map(x => ({ ...x, url: getSeitenBildUrl(noten_id, x.nr) })));
                if (vonHintenRef.current) {
                    setSeite(ansichtRef.current === 'doppel' ? Math.max(liste.length - 2, 0) : liste.length - 1);
                }
            })
            .catch(() => aktiv && setError('Die Noten konnten nicht geladen werden.'));

        return () => { aktiv = false; };
    }, [noten_id, position]);

    // Notizen und Sprung-Links dieser PDF laden
    useEffect(() => {
        let aktiv = true;
        setNotizen([]);
        setLinks([]);
        setUndoStapel([]);
        setNotizFehler(null);
        setLinkStart(null);
        setLinkHinweis(null);
        linkVerbrauchtRef.current.clear();
        navigationsVerlaufRef.current = [];
        if (!noten_id) return;

        const laden = () => Promise.all([getNotizen(noten_id), getNotenLinks(noten_id)])
            .then(async ([notes, noteLinks]) => {
                const overlay = await overlayQueuedViewerChanges(noten_id, notes, noteLinks);
                if (!aktiv) return;
                setNotizen(overlay.notes);
                setLinks(overlay.links);
            })
            .catch(() => { if (aktiv) setNotizFehler('Sprung-Links konnten nicht geladen werden.'); });
        laden();
        window.addEventListener(offlineQueueEvent, laden);

        return () => {
            aktiv = false;
            window.removeEventListener(offlineQueueEvent, laden);
        };
    }, [noten_id, position]);

    const notizenSichtbarUmschalten = () => {
        setNotizenSichtbar(s => {
            const neu = !s;
            speichereNotizenSichtbar(neu);
            return neu;
        });
    };

    const notizHinzufuegen = useCallback(async (seitenNr, typ, daten) => {
        if (!noten_id) return;
        setNotizFehler(null);
        const requestId = crypto.randomUUID();
        const tempId = `local:${requestId}`;
        const values = { seite: seitenNr, typ, daten };
        const vorlaeufig = {
            notiz_id: tempId,
            localOperationId: requestId,
            noten_id: Number(noten_id),
            ...values,
            pendingOffline: true,
        };
        setNotizen(liste => [...liste, vorlaeufig]);

        try {
            const gespeichert = await addNotiz(noten_id, values, requestId);
            setNotizen(liste => liste.map(x => x.notiz_id === tempId ? gespeichert : x));
            setUndoStapel(s => [...s, { art: 'hinzugefuegt', notiz: gespeichert }]);
        } catch (error) {
            if (isRetryableRequestFailure(error)) {
                try {
                    await queueViewerCreate('note', noten_id, values, requestId);
                    setUndoStapel(s => [...s, { art: 'hinzugefuegt', notiz: vorlaeufig }]);
                    setNotizFehler('Offline gespeichert. Die Notiz wird später synchronisiert.');
                    return;
                } catch {
                    setNotizFehler('Offline-Speichern fehlgeschlagen. Die Notiz wurde nicht gespeichert.');
                }
            } else {
                setNotizFehler(error.status === 401
                    ? 'Sitzung abgelaufen. Die Notiz wurde nicht gespeichert.'
                    : 'Notiz konnte nicht gespeichert werden.');
            }
            setNotizen(liste => liste.filter(x => x.notiz_id !== tempId));
        }
    }, [noten_id]);

    const linkPositionSetzen = useCallback(async (punkt) => {
        if (!linkStart) {
            setLinkStart(punkt);
            setLinkHinweis('Startpunkt gesetzt – blättere zum Ziel und tippe auf die Zielposition.');
            return;
        }

        setLinkHinweis('Sprung-Link wird gespeichert …');
        setNotizFehler(null);
        const values = {
            start_seite: linkStart.seite,
            start_x: linkStart.x,
            start_y: linkStart.y,
            ziel_seite: punkt.seite,
            ziel_x: punkt.x,
            ziel_y: punkt.y,
        };
        const requestId = crypto.randomUUID();
        try {
            const neu = await addNotenLink(noten_id, values, requestId);
            setLinks(liste => [...liste, neu]);
            setUndoStapel(stapel => [...stapel, { art: 'link-hinzugefuegt', link: neu }]);
            setLinkStart(null);
            setLinkHinweis('Sprung-Link gespeichert.');
        } catch (error) {
            if (isRetryableRequestFailure(error)) {
                try {
                    await queueViewerCreate('link', noten_id, values, requestId);
                    const neu = {
                        link_id: `local:${requestId}`,
                        localOperationId: requestId,
                        noten_id: Number(noten_id),
                        ...values,
                        pendingOffline: true,
                    };
                    setLinks(liste => [...liste, neu]);
                    setUndoStapel(stapel => [...stapel, { art: 'link-hinzugefuegt', link: neu }]);
                    setLinkStart(null);
                    setLinkHinweis('Offline gespeichert. Der Sprung-Link wird später synchronisiert.');
                } catch {
                    setNotizFehler('Offline-Speichern fehlgeschlagen. Der Sprung-Link wurde nicht gespeichert.');
                    setLinkHinweis('Speichern fehlgeschlagen – tippe erneut auf die Zielposition.');
                }
            } else {
                setNotizFehler(error.status === 401
                    ? 'Sitzung abgelaufen. Der Sprung-Link wurde nicht gespeichert.'
                    : 'Sprung-Link konnte nicht gespeichert werden.');
                setLinkHinweis('Speichern fehlgeschlagen – tippe erneut auf die Zielposition.');
            }
        }
    }, [linkStart, noten_id]);

    const linkLoeschen = useCallback(async (link) => {
        setLinks(liste => liste.filter(x => x.link_id !== link.link_id));
        try {
            if (typeof link.link_id === 'string' && link.link_id.startsWith('local:')) {
                await queueViewerDelete('link', link.link_id, noten_id);
            } else {
                await deleteNotenLink(link.link_id);
            }
            setUndoStapel(stapel => [...stapel, { art: 'link-geloescht', link }]);
        } catch (error) {
            if (isRetryableRequestFailure(error)) {
                try {
                    await queueViewerDelete('link', link.link_id, noten_id);
                    setUndoStapel(stapel => [...stapel, { art: 'link-geloescht', link }]);
                    setNotizFehler('Offline gespeichert. Das Löschen des Sprung-Links wird später synchronisiert.');
                    return;
                } catch { /* restore the visible link below */ }
            }
            setLinks(liste => [...liste, link]);
            setNotizFehler(error.status === 401
                ? 'Sitzung abgelaufen. Der Sprung-Link wurde nicht gelöscht.'
                : 'Sprung-Link konnte nicht gelöscht werden.');
        }
    }, [noten_id]);

    const notizLoeschen = useCallback(async (notiz) => {
        setNotizFehler(null);
        setNotizen(liste => liste.filter(x => x.notiz_id !== notiz.notiz_id));

        try {
            if (typeof notiz.notiz_id === 'string' && notiz.notiz_id.startsWith('local:')) {
                await queueViewerDelete('note', notiz.notiz_id, noten_id);
            } else {
                await deleteNotiz(notiz.notiz_id);
            }
            setUndoStapel(s => [...s, { art: 'geloescht', notiz }]);
        } catch (error) {
            if (isRetryableRequestFailure(error)) {
                try {
                    await queueViewerDelete('note', notiz.notiz_id, noten_id);
                    setUndoStapel(s => [...s, { art: 'geloescht', notiz }]);
                    setNotizFehler('Offline gespeichert. Das Löschen der Notiz wird später synchronisiert.');
                    return;
                } catch { /* restore the visible note below */ }
            }
            setNotizen(liste => [...liste, notiz]);
            setNotizFehler(error.status === 401
                ? 'Sitzung abgelaufen. Die Notiz wurde nicht gelöscht.'
                : 'Notiz konnte nicht gelöscht werden.');
        }
    }, [noten_id]);

    const rueckgaengig = async () => {
        const aktion = undoStapel.at(-1);
        if (!aktion || !noten_id) return;
        setUndoStapel(s => s.slice(0, -1));
        setNotizFehler(null);

        if (aktion.art === 'hinzugefuegt') {
            setNotizen(liste => liste.filter(x => x.notiz_id !== aktion.notiz.notiz_id));
            try {
                if (typeof aktion.notiz.notiz_id === 'string' && aktion.notiz.notiz_id.startsWith('local:')) {
                    await queueViewerDelete('note', aktion.notiz.notiz_id, noten_id);
                } else {
                    await deleteNotiz(aktion.notiz.notiz_id);
                }
            } catch (error) {
                if (isRetryableRequestFailure(error)) {
                    try {
                        await queueViewerDelete('note', aktion.notiz.notiz_id, noten_id);
                        return;
                    } catch { /* restore the note below */ }
                }
                setNotizen(liste => [...liste, aktion.notiz]);
                setNotizFehler('Rückgängig fehlgeschlagen.');
            }
        } else if (aktion.art === 'geloescht') {
            const { seite: sNr, typ, daten } = aktion.notiz;
            const requestId = crypto.randomUUID();
            try {
                const neu = await addNotiz(noten_id, { seite: sNr, typ, daten }, requestId);
                setNotizen(liste => [...liste, neu]);
            } catch (error) {
                if (isRetryableRequestFailure(error)) {
                    try {
                        await queueViewerCreate('note', noten_id, { seite: sNr, typ, daten }, requestId);
                        setNotizen(liste => [...liste, {
                            notiz_id: `local:${requestId}`,
                            localOperationId: requestId,
                            noten_id: Number(noten_id),
                            seite: sNr,
                            typ,
                            daten,
                            pendingOffline: true,
                        }]);
                        return;
                    } catch { /* report the failed local write below */ }
                }
                setNotizFehler(error.status === 401
                    ? 'Sitzung abgelaufen. Die Notiz wurde nicht wiederhergestellt.'
                    : 'Wiederherstellen fehlgeschlagen.');
            }
        } else if (aktion.art === 'link-hinzugefuegt') {
            setLinks(liste => liste.filter(x => x.link_id !== aktion.link.link_id));
            linkVerbrauchtRef.current.delete(aktion.link.link_id);
            try {
                if (typeof aktion.link.link_id === 'string' && aktion.link.link_id.startsWith('local:')) {
                    await queueViewerDelete('link', aktion.link.link_id, noten_id);
                } else {
                    await deleteNotenLink(aktion.link.link_id);
                }
            } catch (error) {
                if (isRetryableRequestFailure(error)) {
                    try {
                        await queueViewerDelete('link', aktion.link.link_id, noten_id);
                        return;
                    } catch { /* restore the link below */ }
                }
                setLinks(liste => [...liste, aktion.link]);
                setNotizFehler('Rückgängig fehlgeschlagen.');
            }
        } else if (aktion.art === 'link-geloescht') {
            const { link } = aktion;
            const values = {
                start_seite: link.start_seite,
                start_x: link.start_x,
                start_y: link.start_y,
                ziel_seite: link.ziel_seite,
                ziel_x: link.ziel_x,
                ziel_y: link.ziel_y,
            };
            const requestId = crypto.randomUUID();
            try {
                const neu = await addNotenLink(noten_id, values, requestId);
                setLinks(liste => [...liste, neu]);
            } catch (error) {
                if (isRetryableRequestFailure(error)) {
                    try {
                        await queueViewerCreate('link', noten_id, values, requestId);
                        setLinks(liste => [...liste, {
                            link_id: `local:${requestId}`,
                            localOperationId: requestId,
                            noten_id: Number(noten_id),
                            ...values,
                            pendingOffline: true,
                        }]);
                        return;
                    } catch { /* report the failed local write below */ }
                }
                setNotizFehler(error.status === 401
                    ? 'Sitzung abgelaufen. Der Sprung-Link wurde nicht wiederhergestellt.'
                    : 'Wiederherstellen fehlgeschlagen.');
            }
        }
    };

    const notizenProSeite = (nr) => notizen.filter(x => x.seite === nr);

    // Leere Setlist oder Position außerhalb
    const setlistFehler = setlist && !eintrag
        ? (eintraege.length === 0 ? 'Diese Setlist ist noch leer.' : 'Diese Position gibt es in der Setlist nicht.')
        : null;

    // Verfügbaren Platz beobachten, damit die Seiten beim Größe-Ändern mitgehen
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            setPlatz({ breite: width, hoehe: height });
        });
        observer.observe(scrollRef.current);
        return () => observer.disconnect();
    }, []);

    // Seite hinter dem Viewer nicht mitscrollen lassen und Fokus für die Tastatur setzen
    useEffect(() => {
        const vorher = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        scrollRef.current?.focus();
        return () => { document.body.style.overflow = vorher; };
    }, []);

    // Beendet der Browser sein Vollbild selbst (Esc, Wischgeste, Zurück-Taste),
    // endet auch unser Vollbild. Beim Schließen des Viewers das Browser-Vollbild verlassen.
    useEffect(() => {
        const aktualisieren = () => { if (!vollbildElement()) setVollbild(false); };
        document.addEventListener('fullscreenchange', aktualisieren);
        document.addEventListener('webkitfullscreenchange', aktualisieren);
        return () => {
            document.removeEventListener('fullscreenchange', aktualisieren);
            document.removeEventListener('webkitfullscreenchange', aktualisieren);
            if (vollbildElement()) (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document);
        };
    }, []);

    const vollbildBetreten = () => {
        setVollbild(true);
        setLeisteOffen(false);
        if (!vollbildHinweisGezeigt) {
            vollbildHinweisGezeigt = true;
            setHinweis(true);
        }
        const el = viewerRef.current;
        if (vollbildMoeglich && !vollbildElement()) {
            // Lehnt der Browser ab, bleibt es beim Ausblenden der Leiste
            (el.requestFullscreen ?? el.webkitRequestFullscreen).call(el)?.catch?.(() => {});
        }
        scrollRef.current?.focus();
    };

    const vollbildVerlassen = () => {
        setVollbild(false);
        setHinweis(false);
        if (vollbildElement()) (document.exitFullscreen ?? document.webkitExitFullscreen).call(document);
    };

    const vollbildUmschalten = () => {
        if (vollbild) vollbildVerlassen(); else vollbildBetreten();
    };

    const leisteZeigen = () => {
        setLeisteOffen(true);
        setLeisteKontakt(k => k + 1);
    };

    // Eingeblendete Leiste nach kurzer Zeit wieder ausblenden –
    // aber nicht, solange sie benutzt wird (Maus darüber, Menü oder Auswahl offen)
    useEffect(() => {
        if (!vollbild || !leisteOffen) return;
        const timer = setTimeout(() => {
            const leiste = leisteRef.current;
            const aktiv = document.activeElement;
            const inBenutzung = leiste && (
                (matchMedia('(hover: hover)').matches && leiste.matches(':hover'))
                || leiste.querySelector('[aria-expanded="true"]')
                || (aktiv?.tagName === 'SELECT' && leiste.contains(aktiv))
            );
            if (inBenutzung) {
                setLeisteKontakt(k => k + 1);
            } else {
                setLeisteOffen(false);
                if (leiste?.contains(document.activeElement)) scrollRef.current?.focus();
            }
        }, LEISTE_AUSBLENDEN_NACH);
        return () => clearTimeout(timer);
    }, [vollbild, leisteOffen, leisteKontakt]);

    // Bedienhinweis nach ein paar Sekunden ausblenden
    useEffect(() => {
        if (!hinweis) return;
        const timer = setTimeout(() => setHinweis(false), 3500);
        return () => clearTimeout(timer);
    }, [hinweis]);

    // Maus an den oberen Rand → Leiste einblenden
    const handleMausBewegung = (e) => {
        if (vollbild && !leisteOffen && e.pointerType === 'mouse' && e.clientY < LEISTE_MAUSZONE) {
            leisteZeigen();
        }
    };

    // ---------- Maßstab ----------
    const basis = seiten[0] && { width: seiten[0].breite, height: seiten[0].hoehe };
    let scale = typeof zoom === 'number' && !geblaettert ? zoom : 1;
    if (basis && platz.breite > 0 && !(typeof zoom === 'number' && !geblaettert)) {
        const breite = platz.breite - 2 * RAND;
        const hoehe = platz.hoehe - 2 * RAND;
        const spalten = ansicht === 'doppel' ? 2 : 1;
        const nachBreite = (breite - (spalten - 1) * LUECKE) / (spalten * basis.width);
        const nachHoehe = hoehe / basis.height;
        scale = !geblaettert && zoom === 'breite' ? nachBreite : Math.min(nachBreite, nachHoehe);
        scale = Math.max(scale, 0.1);
    }

    // Beim Scrollen: nach Zoom oder Ansichtswechsel auf der aktuellen Seite bleiben
    useLayoutEffect(() => {
        if (ansicht !== 'scrollen') return;
        seitenRefs.current[seiteRef.current]?.scrollIntoView({ block: 'start' });
    }, [scale, ansicht, seiten]);

    const handleScroll = () => {
        if (geblaettert) return;
        const c = scrollRef.current;
        const marke = c.scrollTop + c.clientHeight / 3;
        let aktuell = 0;
        seitenRefs.current.forEach((el, i) => {
            if (el && i < n && el.offsetTop <= marke) aktuell = i;
        });
        setSeite(aktuell);
    };

    const positionAnsteuern = (ziel) => {
        zielPositionRef.current = {
            seite: ziel.ziel_seite - 1,
            x: ziel.ziel_x,
            y: ziel.ziel_y,
        };
        setHalb(false);
        setSeite(ziel.ziel_seite - 1);
        setZielPositionVersion(v => v + 1);
    };

    useLayoutEffect(() => {
        const ziel = zielPositionRef.current;
        if (!ziel) return;
        if (ansicht !== 'scrollen') {
            zielPositionRef.current = null;
            return;
        }
        const container = scrollRef.current;
        const el = seitenRefs.current[ziel.seite];
        if (!container || !el) return;

        const containerRect = container.getBoundingClientRect();
        const seiteRect = el.getBoundingClientRect();
        container.scrollTo({
            top: container.scrollTop + seiteRect.top - containerRect.top + ziel.y * scale - container.clientHeight * 0.35,
            left: container.scrollLeft + seiteRect.left - containerRect.left + ziel.x * scale - container.clientWidth * 0.35,
            behavior: 'smooth',
        });
        zielPositionRef.current = null;
    }, [zielPositionVersion, ansicht, scale]);

    const springeZumLink = (link) => {
        linkVerbrauchtRef.current.add(link.link_id);
        navigationsVerlaufRef.current.push({
            von: seiteRef.current,
            zu: link.ziel_seite - 1,
            vonHalb: halb,
            rueckZiel: {
                ziel_seite: link.start_seite,
                ziel_x: link.start_x,
                ziel_y: link.start_y,
            },
        });
        positionAnsteuern(link);
    };

    // ---------- Blättern ----------
    const amAnfang = seite === 0 && !halb;
    // Doppelseite blättert auch nur um eine Seite, zeigt aber am Ende immer zwei
    const amEnde = ansicht === 'doppel' ? seite >= n - 2 : seite >= n - 1;

    const weiter = () => {
        if (n === 0) return;
        const link = bearbeiten && werkzeug === 'link' ? null : links
            .filter(x => x.start_seite === seite + 1 && !linkVerbrauchtRef.current.has(x.link_id))
            .sort((a, b) => a.start_y - b.start_y || a.start_x - b.start_x)[0];
        if (link) {
            springeZumLink(link);
            return;
        }
        if (amEnde) {
            if (hatNaechstes) navigate(spielUrl(position + 1), { replace: true });
            return;
        }
        if (ansicht === 'halb' && !halb) {
            setHalb(true);
            return;
        }
        const naechste = seite + 1;
        navigationsVerlaufRef.current.push({ von: seite, zu: naechste, vonHalb: halb });
        if (ansicht === 'scrollen') {
            seitenRefs.current[naechste]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
            setSeite(naechste);
            setHalb(false);
        }
    };

    const zurueck = () => {
        if (n === 0) return;
        if (ansicht === 'halb' && halb) {
            setHalb(false);
            return;
        }
        const letzterWechsel = bearbeiten && werkzeug === 'link'
            ? null
            : navigationsVerlaufRef.current.at(-1);
        if (letzterWechsel?.zu === seite) {
            navigationsVerlaufRef.current.pop();
            if (letzterWechsel.rueckZiel) {
                positionAnsteuern(letzterWechsel.rueckZiel);
            } else {
                setSeite(letzterWechsel.von);
                if (ansicht === 'scrollen') {
                    seitenRefs.current[letzterWechsel.von]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            }
            setHalb(Boolean(letzterWechsel.vonHalb));
            return;
        }
        navigationsVerlaufRef.current = [];
        if (amAnfang) {
            if (hatVorheriges) navigate(spielUrl(position - 1), { replace: true, state: { vonHinten: true } });
            return;
        }
        if (ansicht === 'scrollen') {
            seitenRefs.current[seite - 1]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (ansicht === 'halb' && halb) {
            setHalb(false);
        } else if (ansicht === 'halb') {
            setSeite(seite - 1);
            setHalb(true);
        } else {
            setSeite(seite - 1);
        }
    };

    const waehleAnsicht = (neu) => {
        setAnsicht(neu);
        setHalb(false);
        speichereAnsicht(neu);
    };

    const zoomen = (richtung) => {
        if (geblaettert) return;
        const naechste = richtung > 0
            ? ZOOM_STUFEN.find(z => z > scale + 0.01) ?? ZOOM_STUFEN.at(-1)
            : ZOOM_STUFEN.findLast(z => z < scale - 0.01) ?? ZOOM_STUFEN[0];
        setZoom(naechste);
    };

    // Tastatur – auch Blätter-Pedale senden Pfeil- bzw. Bild-Tasten
    const handleTaste = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = e.target.tagName;
        if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
        const aufBedienelement = tag === 'BUTTON' || tag === 'A';

        const vor = ['ArrowRight', 'PageDown'];
        const rueck = ['ArrowLeft', 'PageUp'];
        if (geblaettert) {
            vor.push('ArrowDown');
            rueck.push('ArrowUp');
            if (!aufBedienelement) (e.shiftKey ? rueck : vor).push(' ');
        }

        // Esc beendet erst Bearbeiten / Vollbild, ein zweites Mal schließt es den Viewer
        if (e.key === 'Escape') {
            if (bearbeiten) setBearbeiten(false);
            else if (vollbild) vollbildVerlassen();
            else schliessen();
        } else if (vor.includes(e.key)) { e.preventDefault(); weiter(); }
        else if (rueck.includes(e.key)) { e.preventDefault(); zurueck(); }
        else if (e.key === '+' || e.key === '=') zoomen(1);
        else if (e.key === '-') zoomen(-1);
        else if (e.key === 'f' || e.key === 'F') vollbildUmschalten();
        else if (e.key === 'n' || e.key === 'N') notizenSichtbarUmschalten();
    };

    const tastenRef = useRef(handleTaste);
    useLayoutEffect(() => { tastenRef.current = handleTaste; });

    useEffect(() => {
        const handleKey = (e) => tastenRef.current(e);
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, []);

    // Tippen und Wischen in den Blätter-Ansichten
    const geste = useRef(null);
    const finger = useRef(new Set());

    const handlePointerDown = (e) => {
        finger.current.add(e.pointerId);
        if (e.button !== 0) return;
        // Zweiter Finger (z. B. Zoomen mit zwei Fingern) – dann kein Blättern
        geste.current = finger.current.size > 1 ? null : { x: e.clientX, y: e.clientY, t: Date.now() };
    };

    const handlePointerUp = (e) => {
        finger.current.delete(e.pointerId);
        const g = geste.current;
        geste.current = null;
        if (!g) return;

        const dx = e.clientX - g.x;
        const dy = e.clientY - g.y;
        if (geblaettert && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
            if (dx < 0) weiter(); else zurueck();
        } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && Date.now() - g.t < 500) {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - rect.left) / rect.width;
            // Im Vollbild holt ein Tipp in die Mitte (beim Scrollen: überallhin) die Leiste
            if (vollbild && (!geblaettert || (x > 1 / 3 && x < 2 / 3))) {
                if (leisteOffen) setLeisteOffen(false); else leisteZeigen();
            } else if (geblaettert) {
                if (x < 0.5) zurueck(); else weiter();
            }
        }
    };

    const handlePointerCancel = (e) => {
        finger.current.delete(e.pointerId);
        geste.current = null;
    };

    // ---------- Anzeige ----------
    const titel = setlist_id
        ? [setlist?.name, eintrag && `${position}. ${eintrag.title}`].filter(Boolean).join(' – ')
        : [song?.title, noten?.instrument].filter(Boolean).join(' – ');
    const naechstesStueck = hatNaechstes ? eintraege[position] : null;
    const vorigesStueck = hatVorheriges ? eintraege[position - 2] : null;

    // Setlist: erste Seite des nächsten Stücks schon vorladen, damit der Wechsel sofort geht
    const naechsteNotenId = naechstesStueck?.noten_id;
    useEffect(() => {
        if (!naechsteNotenId || n === 0) return;
        const timer = setTimeout(() => {
            new Image().src = getSeitenBildUrl(naechsteNotenId, 1);
        }, 1000);
        return () => clearTimeout(timer);
    }, [naechsteNotenId, n]);
    const zweiSeiten = (ansicht === 'doppel' || (ansicht === 'halb' && halb)) && seite + 1 < n;
    const seitenAnzeige = zweiSeiten ? `${seite + 1}–${seite + 2}` : `${seite + 1}`;

    return (
        <div
            ref={viewerRef}
            className={[
                'viewer',
                vollbild && 'viewer--vollbild',
                vollbild && leisteOffen && 'viewer--leiste-offen',
            ].filter(Boolean).join(' ')}
            role="region"
            aria-label={titel ? `Noten: ${titel}` : 'Noten'}
            onPointerMove={vollbild ? handleMausBewegung : undefined}
        >
            <header
                ref={leisteRef}
                className="viewer__leiste"
                onPointerDown={vollbild ? leisteZeigen : undefined}
            >
                <button
                    type="button"
                    className="btn btn--ghost btn--icon"
                    onClick={schliessen}
                    aria-label="Schließen"
                    title="Schließen (Esc)"
                >
                    <CloseIcon />
                </button>

                <div className="viewer__titel">
                    {setlist_id ? (
                        <>
                            {setlist && <span className="viewer__song">{setlist.name}</span>}
                            {eintraege.length > 0 && (
                                <select
                                    className="viewer__instrument"
                                    value={position}
                                    onChange={e => navigate(spielUrl(e.target.value), { replace: true })}
                                    aria-label="Stück wählen"
                                >
                                    {eintraege.map((x, i) => (
                                        <option key={i} value={i + 1}>{i + 1}. {x.title} – {x.instrument}</option>
                                    ))}
                                </select>
                            )}
                        </>
                    ) : song && <span className="viewer__song">{song.title}</span>}
                    {setlist_id ? null : alleNoten.length > 1 ? (
                        <select
                            className="viewer__instrument"
                            value={noten_id}
                            onChange={e => navigate(`/songs/${song_id}/noten/${e.target.value}`, { replace: true })}
                            aria-label="Instrument wählen"
                        >
                            {alleNoten.map(x => (
                                <option key={x.noten_id} value={x.noten_id}>{x.instrument}</option>
                            ))}
                        </select>
                    ) : (
                        noten && <span className="viewer__instrument">{noten.instrument}</span>
                    )}
                </div>

                {(n > 1 || setlist_id) && (
                    <nav className="viewer__blaettern" aria-label="Seiten">
                        <button
                            type="button"
                            className="btn btn--ghost btn--icon"
                            onClick={zurueck}
                            disabled={amAnfang && !hatVorheriges}
                            aria-label={amAnfang && vorigesStueck ? `Zurück zu ${vorigesStueck.title}` : 'Zurück'}
                            title={amAnfang && vorigesStueck ? `Zurück zu „${vorigesStueck.title}“ (←)` : 'Zurück (←)'}
                        >
                            <ChevronLeftIcon />
                        </button>
                        <span className="viewer__seitenzahl" aria-live="polite">
                            {n > 0 ? seitenAnzeige : '–'}<span className="viewer__seitenzahl-gesamt"> / {n || '–'}</span>
                        </span>
                        <button
                            type="button"
                            className="btn btn--ghost btn--icon"
                            onClick={weiter}
                            disabled={amEnde && !hatNaechstes}
                            aria-label={amEnde && naechstesStueck ? `Weiter zu ${naechstesStueck.title}` : 'Weiter'}
                            title={amEnde && naechstesStueck ? `Weiter zu „${naechstesStueck.title}“ (→)` : 'Weiter (→)'}
                        >
                            <ChevronRightIcon />
                        </button>
                    </nav>
                )}

                <div className="viewer__werkzeuge">
                    {!geblaettert && (
                        <div className="viewer__zoomgruppe">
                            <button
                                type="button"
                                className="btn btn--ghost btn--icon"
                                onClick={() => zoomen(-1)}
                                aria-label="Verkleinern"
                                title="Verkleinern (−)"
                            >
                                <ZoomOutIcon />
                            </button>
                            <span className="viewer__zoom">{Math.round(scale * 100)} %</span>
                            <button
                                type="button"
                                className="btn btn--ghost btn--icon"
                                onClick={() => zoomen(1)}
                                aria-label="Vergrößern"
                                title="Vergrößern (+)"
                            >
                                <ZoomInIcon />
                            </button>
                            {zoom === 'breite' ? (
                                <button
                                    type="button"
                                    className="btn btn--ghost btn--icon"
                                    onClick={() => setZoom('seite')}
                                    aria-label="Ganze Seite anzeigen"
                                    title="Ganze Seite anzeigen"
                                >
                                    <FitPageIcon />
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="btn btn--ghost btn--icon"
                                    onClick={() => setZoom('breite')}
                                    aria-label="An Seitenbreite anpassen"
                                    title="An Seitenbreite anpassen"
                                >
                                    <FitWidthIcon />
                                </button>
                            )}
                        </div>
                    )}
                    <button
                        type="button"
                        className="btn btn--ghost btn--icon"
                        onClick={notizenSichtbarUmschalten}
                        aria-pressed={notizenSichtbar}
                        aria-label={notizenSichtbar ? 'Notizen ausblenden' : 'Notizen einblenden'}
                        title={notizenSichtbar ? 'Notizen ausblenden (N)' : 'Notizen einblenden (N)'}
                    >
                        {notizenSichtbar ? <EyeIcon /> : <EyeOffIcon />}
                    </button>
                    <button
                        type="button"
                        className={`btn btn--ghost btn--icon${bearbeiten ? ' viewer__btn--aktiv' : ''}`}
                        onClick={() => {
                            const neu = !bearbeiten;
                            setBearbeiten(neu);
                            setWerkzeug('stift');
                            setLinkStart(null);
                            setLinkHinweis(null);
                            if (neu && !notizenSichtbar) {
                                setNotizenSichtbar(true);
                                speichereNotizenSichtbar(true);
                            }
                        }}
                        aria-pressed={bearbeiten}
                        aria-label={bearbeiten ? 'Notizen bearbeiten beenden' : 'Notizen bearbeiten'}
                        title={bearbeiten ? 'Bearbeiten beenden (Esc)' : 'Notizen bearbeiten'}
                    >
                        <PencilIcon />
                    </button>
                    <button
                        type="button"
                        className="btn btn--ghost btn--icon"
                        onClick={vollbildUmschalten}
                        aria-label={vollbild ? 'Vollbild beenden' : 'Vollbild'}
                        title={vollbild ? 'Vollbild beenden (F)' : 'Vollbild (F)'}
                    >
                        {vollbild ? <VollbildVerlassenIcon /> : <VollbildIcon />}
                    </button>
                    <AnsichtMenue
                        ansicht={ansicht}
                        onWaehle={waehleAnsicht}
                        downloadUrl={noten_id ? getNotenUrl(noten_id, true) : undefined}
                        downloadMitNotizenUrl={noten_id && notizen.length > 0 ? getNotenUrl(noten_id, true, true) : undefined}
                    />
                </div>
            </header>

            {bearbeiten && (
                <div className="viewer__notizleiste" role="toolbar" aria-label="Noten-Bearbeitungswerkzeuge">
                    <button
                        type="button"
                        className={`btn btn--ghost btn--icon${werkzeug === 'stift' ? ' viewer__btn--aktiv' : ''}`}
                        onClick={() => { setWerkzeug('stift'); setLinkStart(null); setLinkHinweis(null); }}
                        aria-pressed={werkzeug === 'stift'}
                        aria-label="Stift"
                        title="Freihand zeichnen"
                    >
                        <PencilIcon />
                    </button>
                    <button
                        type="button"
                        className={`btn btn--ghost btn--icon${werkzeug === 'radierer' ? ' viewer__btn--aktiv' : ''}`}
                        onClick={() => { setWerkzeug('radierer'); setLinkStart(null); setLinkHinweis(null); }}
                        aria-pressed={werkzeug === 'radierer'}
                        aria-label="Radierer"
                        title="Notiz oder Link löschen"
                    >
                        <EraserIcon />
                    </button>
                    <button
                        type="button"
                        className={`btn btn--ghost btn--icon${werkzeug === 'link' ? ' viewer__btn--aktiv' : ''}`}
                        onClick={() => {
                            setWerkzeug(werkzeug === 'link' ? 'stift' : 'link');
                            if (werkzeug !== 'link') navigationsVerlaufRef.current = [];
                            setLinkStart(null);
                            setLinkHinweis(werkzeug === 'link' ? null : 'Tippe auf die Startposition des Sprungs.');
                        }}
                        aria-pressed={werkzeug === 'link'}
                        aria-label="Sprung-Link setzen"
                        title="Sprung-Link: Start und Ziel auf dem Blatt antippen"
                    >
                        <LinkIcon />
                    </button>

                    <span className="viewer__notiz-trenner" aria-hidden="true" />

                    <div className="viewer__farben" role="group" aria-label="Farbe">
                        {NOTIZ_FARBEN.map(f => (
                            <button
                                key={f.id}
                                type="button"
                                className={`viewer__farbe${notizFarbe === f.id ? ' viewer__farbe--aktiv' : ''}`}
                                style={{ backgroundColor: f.id }}
                                onClick={() => setNotizFarbe(f.id)}
                                aria-label={f.label}
                                aria-pressed={notizFarbe === f.id}
                                title={f.label}
                            />
                        ))}
                    </div>

                    {werkzeug === 'stift' && (
                        <>
                            <span className="viewer__notiz-trenner" aria-hidden="true" />
                            <div className="viewer__staerken" role="group" aria-label="Strichstärke">
                                {NOTIZ_STAERKEN.map(st => (
                                    <button
                                        key={st.wert}
                                        type="button"
                                        className={`viewer__staerke${notizStaerke === st.wert ? ' viewer__staerke--aktiv' : ''}`}
                                        onClick={() => setNotizStaerke(st.wert)}
                                        aria-label={st.label}
                                        aria-pressed={notizStaerke === st.wert}
                                        title={st.label}
                                    >
                                        <span style={{ width: st.wert * 2 + 4, height: st.wert * 2 + 4 }} />
                                    </button>
                                ))}
                            </div>
                        </>
                    )}

                    <span className="viewer__notiz-trenner" aria-hidden="true" />

                    <button
                        type="button"
                        className="btn btn--ghost btn--icon"
                        onClick={rueckgaengig}
                        disabled={undoStapel.length === 0}
                        aria-label="Rückgängig"
                        title="Rückgängig"
                    >
                        <UndoIcon />
                    </button>
                    {werkzeug === 'link' && linkHinweis && (
                        <span className="viewer__link-hinweis" role="status">{linkHinweis}</span>
                    )}
                </div>
            )}

            <div
                ref={scrollRef}
                className={`viewer__flaeche${geblaettert ? ' viewer__flaeche--geblaettert' : ''}`}
                onScroll={handleScroll}
                onPointerDown={geblaettert || vollbild ? handlePointerDown : undefined}
                onPointerUp={geblaettert || vollbild ? handlePointerUp : undefined}
                onPointerCancel={geblaettert || vollbild ? handlePointerCancel : undefined}
                tabIndex={0}
            >
                {(error || setlistFehler || notizFehler) && (
                    <p className="alert viewer__meldung" role="alert">{error || setlistFehler || notizFehler}</p>
                )}
                {!error && !setlistFehler && n === 0 && <p className="viewer__meldung viewer__laden">PDF wird geladen …</p>}

                {n > 0 && !geblaettert && (
                    <div className="viewer__seiten" key={ladeSchluessel}>
                        {seiten.map((page, i) => (
                            <Seite
                                key={i}
                                seite={page}
                                scale={scale}
                                nummer={i + 1}
                                seiteRef={el => { seitenRefs.current[i] = el; }}
                                notizen={notizenProSeite(i + 1)}
                                notizenSichtbar={notizenSichtbar}
                                bearbeiten={bearbeiten}
                                werkzeug={werkzeug}
                                farbe={notizFarbe}
                                staerke={notizStaerke}
                                onNotizHinzufuegen={notizHinzufuegen}
                                onNotizLoeschen={notizLoeschen}
                                links={links}
                                linksSichtbar={notizenSichtbar}
                                linkStart={linkStart}
                                onLinkPosition={linkPositionSetzen}
                                onLinkSpringen={springeZumLink}
                                onLinkLoeschen={linkLoeschen}
                            />
                        ))}
                    </div>
                )}

                {n > 0 && geblaettert && (
                    <Buehne
                        key={ladeSchluessel}
                        seiten={seiten}
                        scale={scale}
                        ansicht={ansicht}
                        seite={Math.min(seite, n - 1)}
                        halb={halb}
                        notizen={notizen}
                        notizenSichtbar={notizenSichtbar}
                        bearbeiten={bearbeiten}
                        werkzeug={werkzeug}
                        farbe={notizFarbe}
                        staerke={notizStaerke}
                        onNotizHinzufuegen={notizHinzufuegen}
                        onNotizLoeschen={notizLoeschen}
                        links={links}
                        linksSichtbar={notizenSichtbar}
                        linkStart={linkStart}
                        onLinkPosition={linkPositionSetzen}
                        onLinkSpringen={springeZumLink}
                        onLinkLoeschen={linkLoeschen}
                    />
                )}
            </div>

            {vollbild && n > 1 && !leisteOffen && (
                <span className="viewer__vollbild-seite" aria-hidden="true">
                    {seitenAnzeige} / {n}
                </span>
            )}
            {hinweis && (
                <p className="viewer__hinweis" role="status">
                    Leiste einblenden: in die Mitte tippen oder mit der Maus nach oben · Esc beendet
                </p>
            )}
        </div>
    );
}

/*
 * Bühne für die Blätter-Ansichten. Alle Seiten liegen absolut übereinander;
 * welche zu sehen ist, steuern Position, clip-path und visibility.
 * Die Nachbarseiten werden versteckt vorgerendert – so blättert es ohne Verzögerung.
 *
 * Reihenfolge: erst die sichtbaren Seiten, dann die nächsten (vorwärts), zuletzt die vorige –
 * und zwar nacheinander. Große Scans brauchen pro Seite mehrere Sekunden; würden alle
 * gleichzeitig angestoßen, käme die gerade gebrauchte Seite erst nach den anderen dran.
 */
function Buehne({
    seiten, scale, ansicht, seite, halb,
    notizen, notizenSichtbar, bearbeiten, werkzeug, farbe, staerke,
    onNotizHinzufuegen, onNotizLoeschen,
    links, linksSichtbar, linkStart, onLinkPosition, onLinkSpringen, onLinkLoeschen,
}) {
    const n = seiten.length;
    const [fertig, setFertig] = useState({});   // Seitenindex -> Bild geladen
    const istFertig = (i) => Boolean(fertig[i]);
    const meldeFertig = useCallback((i) => setFertig(f => ({ ...f, [i]: true })), []);
    const breite = i => Math.floor(seiten[i].breite * scale);
    const hoehe = i => Math.floor(seiten[i].hoehe * scale);

    const sichtbar = [];
    if (ansicht === 'doppel') {
        sichtbar.push({ i: seite, left: 0 });
        if (seite + 1 < n) sichtbar.push({ i: seite + 1, left: breite(seite) + LUECKE });
    } else if (ansicht === 'halb' && halb && seite + 1 < n) {
        // Oben schon die obere Hälfte der nächsten Seite, unten noch die untere der aktuellen
        sichtbar.push({ i: seite + 1, left: 0, clip: 'inset(0 0 50% 0)' });
        sichtbar.push({ i: seite, left: 0, clip: 'inset(50% 0 0 0)' });
    } else {
        sichtbar.push({ i: seite, left: 0 });
    }

    const vorladen = (ansicht === 'doppel'
        ? [seite + 2, seite + 3, seite - 1]
        : [seite + 1, seite + 2, seite - 1]
    ).filter(i => i >= 0 && i < n && !sichtbar.some(s => s.i === i));

    // Vorladen erst, wenn alles Sichtbare steht – und jede Seite erst nach der davor
    let freigabe = sichtbar.every(s => istFertig(s.i));
    const vorladenFreigabe = {};
    for (const i of vorladen) {
        vorladenFreigabe[i] = freigabe;
        if (!istFertig(i)) freigabe = false;
    }

    const buehnenBreite = Math.max(...sichtbar.map(s => s.left + breite(s.i)));
    const buehnenHoehe = Math.max(...sichtbar.map(s => hoehe(s.i)));

    const alle = [
        ...sichtbar,
        ...vorladen.map(i => ({ i, left: 0, versteckt: true })),
    ].sort((a, b) => a.i - b.i);

    return (
        <div className="viewer__buehne" style={{ width: buehnenBreite, height: buehnenHoehe }}>
            {alle.map(s => (
                <Seite
                    key={s.i}
                    seite={seiten[s.i]}
                    scale={scale}
                    nummer={s.i + 1}
                    modus={!s.versteckt || vorladenFreigabe[s.i] ? 'jetzt' : 'warten'}
                    onFertig={meldeFertig}
                    index={s.i}
                    versteckt={s.versteckt}
                    notizen={notizen.filter(x => x.seite === s.i + 1)}
                    notizenSichtbar={notizenSichtbar}
                    bearbeiten={bearbeiten}
                    werkzeug={werkzeug}
                    farbe={farbe}
                    staerke={staerke}
                    onNotizHinzufuegen={onNotizHinzufuegen}
                    onNotizLoeschen={onNotizLoeschen}
                    links={links}
                    linksSichtbar={linksSichtbar}
                    linkStart={linkStart}
                    onLinkPosition={onLinkPosition}
                    onLinkSpringen={onLinkSpringen}
                    onLinkLoeschen={onLinkLoeschen}
                    style={{
                        position: 'absolute',
                        top: 0,
                        left: s.left,
                        clipPath: s.clip,
                        visibility: s.versteckt ? 'hidden' : undefined,
                    }}
                />
            ))}
            {ansicht === 'halb' && halb && <div className="viewer__trenner" aria-hidden="true" />}
        </div>
    );
}

// Menü für Ansicht und Download
function AnsichtMenue({ ansicht, onWaehle, downloadUrl, downloadMitNotizenUrl }) {
    const [offen, setOffen] = useState(false);
    const ref = useRef(null);
    const Aktuell = ANSICHTEN.find(a => a.id === ansicht).Icon;

    useEffect(() => {
        if (!offen) return;
        const aussen = (e) => {
            if (!ref.current.contains(e.target)) setOffen(false);
        };
        // Esc schließt nur das Menü, nicht den ganzen Viewer
        const esc = (e) => {
            if (e.key !== 'Escape') return;
            e.stopImmediatePropagation();
            setOffen(false);
        };
        document.addEventListener('pointerdown', aussen);
        window.addEventListener('keydown', esc, true);
        return () => {
            document.removeEventListener('pointerdown', aussen);
            window.removeEventListener('keydown', esc, true);
        };
    }, [offen]);

    return (
        <div className="viewer__menue" ref={ref}>
            <button
                type="button"
                className="btn btn--ghost btn--icon"
                onClick={() => setOffen(o => !o)}
                aria-haspopup="menu"
                aria-expanded={offen}
                aria-label="Ansicht"
                title="Ansicht"
            >
                <Aktuell />
            </button>
            {offen && (
                <div className="viewer__menue-liste" role="menu">
                    {ANSICHTEN.map(({ id, label, text, Icon }) => (
                        <button
                            key={id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={ansicht === id}
                            className="viewer__menue-eintrag"
                            onClick={() => { onWaehle(id); setOffen(false); }}
                        >
                            <Icon />
                            <span>
                                <span className="viewer__menue-label">{label}</span>
                                <span className="viewer__menue-text">{text}</span>
                            </span>
                        </button>
                    ))}
                    <hr className="viewer__menue-linie" />
                    <a
                        role="menuitem"
                        href={downloadUrl}
                        className="viewer__menue-eintrag"
                        onClick={() => setOffen(false)}
                    >
                        <DownloadIcon />
                        <span className="viewer__menue-label">
                            {downloadMitNotizenUrl ? 'Ohne Notizen herunterladen' : 'Herunterladen'}
                        </span>
                    </a>
                    {downloadMitNotizenUrl && (
                        <a
                            role="menuitem"
                            href={downloadMitNotizenUrl}
                            className="viewer__menue-eintrag"
                            onClick={() => setOffen(false)}
                        >
                            <DownloadIcon />
                            <span className="viewer__menue-label">Mit Notizen herunterladen</span>
                        </a>
                    )}
                </div>
            )}
        </div>
    );
}

/*
 * Eine Seite als Bild.
 * modus: 'beobachten' – laden, sobald sie in die Nähe des sichtbaren Bereichs kommt (Scrollen)
 *        'jetzt'      – sofort laden
 *        'warten'     – noch nicht laden (wartet auf andere Seiten)
 * Einmal angefordert, bleibt das Bild stehen – auch wenn die Seite wieder wegscrollt.
 */
function Seite({
    seite, scale, nummer, index, seiteRef, modus = 'beobachten', onFertig, versteckt = false, style,
    notizen = [], notizenSichtbar = true, bearbeiten = false, werkzeug = 'stift',
    farbe = '#1c1f22', staerke = 3, onNotizHinzufuegen, onNotizLoeschen,
    links = [], linksSichtbar = true, linkStart, onLinkPosition, onLinkSpringen, onLinkLoeschen,
}) {
    const wrapRef = useRef(null);
    const [inSicht, setInSicht] = useState(false);
    const [angefordert, setAngefordert] = useState(false);
    const [status, setStatus] = useState('laedt');   // 'laedt' | 'fertig' | 'fehler'

    const laden = modus === 'jetzt' || (modus === 'beobachten' && inSicht);
    if (laden && !angefordert) setAngefordert(true);

    useEffect(() => {
        if (modus !== 'beobachten') return;
        const observer = new IntersectionObserver(
            ([entry]) => entry.isIntersecting && setInSicht(true),
            { rootMargin: '150% 0px' }
        );
        observer.observe(wrapRef.current);
        return () => observer.disconnect();
    }, [modus]);

    return (
        <div
            ref={el => { wrapRef.current = el; seiteRef?.(el); }}
            className="viewer__seite"
            style={{ width: Math.floor(seite.breite * scale), height: Math.floor(seite.hoehe * scale), ...style }}
            aria-label={`Seite ${nummer}`}
            aria-hidden={versteckt || undefined}
        >
            {angefordert && (
                <img
                    src={seite.url}
                    alt=""
                    decoding="async"
                    draggable={false}
                    className={status === 'fertig' ? 'viewer__bild viewer__bild--fertig' : 'viewer__bild'}
                    onLoad={() => { setStatus('fertig'); onFertig?.(index); }}
                    onError={() => { setStatus('fehler'); onFertig?.(index); }}
                />
            )}
            {status !== 'fertig' && (
                <span className={`viewer__seitenstatus${status === 'fehler' ? ' viewer__seitenstatus--fehler' : ''}`}>
                    {status === 'fehler' ? `Seite ${nummer} konnte nicht geladen werden.` : `Seite ${nummer} wird vorbereitet …`}
                </span>
            )}
            <NotizenEbene
                seite={seite}
                scale={scale}
                nummer={nummer}
                notizen={notizen}
                sichtbar={notizenSichtbar}
                bearbeiten={bearbeiten && werkzeug !== 'link'}
                werkzeug={werkzeug}
                farbe={farbe}
                staerke={staerke}
                onHinzufuegen={onNotizHinzufuegen}
                onLoeschen={onNotizLoeschen}
            />
            <LinksEbene
                seite={seite}
                scale={scale}
                nummer={nummer}
                links={links}
                sichtbar={linksSichtbar}
                vorschau={linkStart}
                platzieren={bearbeiten && werkzeug === 'link'}
                bearbeiten={bearbeiten}
                radierer={bearbeiten && werkzeug === 'radierer'}
                onPosition={onLinkPosition}
                onSpringen={onLinkSpringen}
                onLoeschen={onLinkLoeschen}
            />
        </div>
    );
}
