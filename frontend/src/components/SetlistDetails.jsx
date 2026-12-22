import { useParams, Link, useNavigate } from "react-router-dom";
import { useState, useEffect, useContext, useRef } from "react";
import { AppContext } from "./AppContext";
import {
    getSetlistDetails, updateSetlist, deleteSetlist, saveSetlistEintraege,
    getAlleNoten, isRetryableRequestFailure,
} from "../helper/api";
import { formatDatum } from "../helper/datum";
import UpdateDialogue from "./UpdateDialogue";
import NotenAuswahl from "./NotenAuswahl";
import { setlistFields } from "./Setlisten";
import { ChevronLeftIcon, CloseIcon, GripIcon, PlayIcon } from "./Icons";
import {
    listOfflineOperations,
    offlineQueueEvent,
    queueSetlistEntries,
    queueSetlistUpdate,
    resolveOfflineId,
} from "../helper/offlineQueue";

// Einträge können dieselben Noten mehrfach enthalten – daher ein eigener Schlüssel pro Zeile
let naechsterSchluessel = 0;
const mitSchluessel = (eintraege) => eintraege.map(e => ({ ...e, schluessel: ++naechsterSchluessel }));

export default function SetlistDetails() {
    const { setlist_id } = useParams();
    const navigate = useNavigate();
    const { setlisten, songs, setSetlisten } = useContext(AppContext);

    const [setlist, setSetlist] = useState(null);
    const [eintraege, setEintraege] = useState([]);
    const [error, setError] = useState(null);

    useEffect(() => {
        let aktiv = true;
        const laden = async () => {
            try {
                const local = String(setlist_id).startsWith('local:');
                if (local) {
                    const remoteId = await resolveOfflineId(setlist_id);
                    if (remoteId !== setlist_id) {
                        navigate(`/setlisten/${remoteId}`, { replace: true });
                        return;
                    }
                }
                const [operations, allNotes, remote] = await Promise.all([
                    listOfflineOperations(),
                    getAlleNoten().catch(() => []),
                    local ? Promise.resolve(null) : getSetlistDetails(setlist_id).catch(() => null),
                ]);
                const localBase = setlisten.find(item => item.setlist_id === setlist_id);
                const create = operations.find(item =>
                    item.type === 'createSetlist' && item.localSetlistId === setlist_id
                );
                const base = remote ?? localBase ?? (create
                    ? { setlist_id, ...create.values, anzahl: 0 }
                    : null);
                if (!base) throw new Error('Setlist nicht gefunden');

                const queuedEntries = operations
                    .filter(item => item.type === 'setlistEntries' && item.setlistId === setlist_id)
                    .sort((a, b) => b.createdAt - a.createdAt)[0]?.noteIds;
                let entries = remote?.eintraege ?? base.eintraege ?? [];
                if (queuedEntries) {
                    const uploads = operations.filter(item => item.type === 'upload');
                    entries = queuedEntries.map(noteId => {
                        const localUpload = uploads.find(item => `local:${item.id}` === noteId);
                        if (localUpload) {
                            const song = songs.find(item =>
                                item.song_id === localUpload.songId || item.song_id === localUpload.localSongId
                            );
                            return {
                                noten_id: noteId,
                                song_id: localUpload.songId,
                                title: song?.title ?? 'Offline-Song',
                                composer: song?.composer ?? null,
                                instrument: localUpload.instrument,
                                pendingOffline: true,
                            };
                        }
                        return allNotes.find(note => note.noten_id === noteId)
                            ?? entries.find(entry => entry.noten_id === noteId);
                    }).filter(Boolean);
                }
                if (!aktiv) return;
                const geladen = { ...base, eintraege: entries };
                setSetlist(geladen);
                setEintraege(mitSchluessel(geladen.eintraege));
                setError(null);
            } catch {
                if (aktiv) setError('Diese Setlist gibt es nicht (mehr) oder sie ist offline nicht verfügbar.');
            }
        };
        laden();
        window.addEventListener(offlineQueueEvent, laden);
        return () => {
            aktiv = false;
            window.removeEventListener(offlineQueueEvent, laden);
        };
    }, [setlist_id, setlisten, songs]);

    // Speichervorgänge nacheinander abschicken, damit sich schnelle Klicks nicht überholen
    const speicherKette = useRef(Promise.resolve());

    // Reihenfolge sofort anzeigen und im Hintergrund speichern; bei Fehler zurückrollen
    const speichereEintraege = async (neu) => {
        const vorher = eintraege;
        setEintraege(neu);
        const ids = neu.map(e => e.noten_id);
        const vorgang = speicherKette.current.then(async () => {
            if (String(setlist.setlist_id).startsWith('local:')) {
                await queueSetlistEntries(setlist.setlist_id, ids);
                return;
            }
            if (ids.some(id => String(id).startsWith('local:'))) {
                await queueSetlistEntries(setlist.setlist_id, ids);
                return;
            }
            try {
                await saveSetlistEintraege(setlist.setlist_id, ids);
            } catch (error) {
                if (!isRetryableRequestFailure(error)) throw error;
                await queueSetlistEntries(setlist.setlist_id, ids);
            }
        });
        speicherKette.current = vorgang.catch(() => {});
        try {
            await vorgang;
            setSetlisten(prev => prev.map(s =>
                s.setlist_id === setlist.setlist_id ? { ...s, anzahl: neu.length } : s
            ));
            setError(null);
        } catch {
            setEintraege(vorher);
            setError('Änderung konnte nicht gespeichert werden.');
        }
    };

    const handleHinzufuegen = (noten) => speichereEintraege([...eintraege, ...mitSchluessel([noten])]);

    const handleEntfernen = (index) => speichereEintraege(eintraege.filter((_, i) => i !== index));

    const handleVerschieben = (von, nach) => {
        if (von === nach) return;
        const neu = [...eintraege];
        const [eintrag] = neu.splice(von, 1);
        neu.splice(nach, 0, eintrag);
        speichereEintraege(neu);
    };

    const handleUpdateSetlist = async ({ name, datum }) => {
        const values = { name, datum: datum || null };
        let aktualisiert;
        try {
            if (String(setlist.setlist_id).startsWith('local:')) throw new TypeError('Lokale Setlist');
            aktualisiert = await updateSetlist(setlist.setlist_id, values);
        } catch (error) {
            if (!isRetryableRequestFailure(error)) throw error;
            await queueSetlistUpdate(setlist.setlist_id, values);
            aktualisiert = { ...setlist, ...values, pendingOffline: true };
        }

        setSetlist(prev => ({ ...prev, ...aktualisiert }));
        setSetlisten(prev => prev.map(s =>
            s.setlist_id === aktualisiert.setlist_id ? { ...s, ...aktualisiert } : s
        ));
    };

    const handleDeleteSetlist = async () => {
        await deleteSetlist(setlist.setlist_id);

        setSetlisten(prev => prev.filter(s => s.setlist_id !== setlist.setlist_id));
        navigate('/setlisten');
    };

    const anzahl = eintraege.length;
    const spielenUrl = (position) => `/setlisten/${setlist_id}/spielen/${position}`;

    return (
        <article className="detail">
            <Link to="/setlisten" className="back-link"><ChevronLeftIcon size={16} />Setlisten</Link>
            {error && <p className="alert" role="alert">{error}</p>}
            {setlist && (
                <>
                    <header className="detail__header">
                        <div className="detail__header-text">
                            <h1 className="detail__title">{setlist.name}</h1>
                            <p className="detail__subtitle">
                                {[formatDatum(setlist.datum), anzahl === 1 ? '1 Stück' : `${anzahl} Stücke`]
                                    .filter(Boolean).join(' · ')}
                            </p>
                        </div>
                        <div className="detail__header-aktionen">
                            <UpdateDialogue
                                fields={setlistFields}
                                initialValues={{ name: setlist.name, datum: setlist.datum ?? '' }}
                                onSave={handleUpdateSetlist}
                                title="Setlist bearbeiten"
                                onDelete={handleDeleteSetlist}
                                deleteText={{
                                    button: 'Setlist löschen',
                                    confirm: 'Setlist löschen? Die Songs und ihre Noten bleiben erhalten.',
                                }}
                            />
                            {anzahl > 0 && eintraege.every(entry =>
                                !(typeof entry.noten_id === 'string' && entry.noten_id.startsWith('local:'))
                            ) && (
                                <Link to={spielenUrl(1)} className="btn btn--primary btn--with-icon">
                                    <PlayIcon size={16} />
                                    <span>Spielen</span>
                                </Link>
                            )}
                        </div>
                    </header>

                    <section className="detail__section">
                        <div className="section-head">
                            <h2 className="section-title">Ablauf</h2>
                            <NotenAuswahl onHinzufuegen={handleHinzufuegen} />
                        </div>

                        {anzahl > 0 ? (
                            <SortierbareListe
                                eintraege={eintraege}
                                onVerschieben={handleVerschieben}
                                onEntfernen={handleEntfernen}
                                spielenUrl={spielenUrl}
                            />
                        ) : (
                            <p className="leer">
                                Noch leer. Über „Noten hinzufügen“ stellst du den Ablauf zusammen –
                                danach kannst du die Reihenfolge per Ziehen ändern.
                            </p>
                        )}
                    </section>
                </>
            )}
        </article>
    );
}

/*
 * Nummerierte Liste, sortierbar per Ziehen am Griff (Maus, Finger, Stift)
 * oder per Tastatur: Griff fokussieren und mit ↑/↓ verschieben.
 */
function SortierbareListe({ eintraege, onVerschieben, onEntfernen, spielenUrl }) {
    const listeRef = useRef(null);
    const griffRefs = useRef([]);
    const [zug, setZug] = useState(null);       // { index, startY, dy, rects, ziel }
    const [fokus, setFokus] = useState(null);   // Griff, der nach Tastatur-Verschieben Fokus bekommt

    useEffect(() => {
        if (fokus === null) return;
        griffRefs.current[fokus]?.focus();
        setFokus(null);
    }, [fokus, eintraege]);

    const handlePointerDown = (e, index) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const rects = [...listeRef.current.children].map(el => el.getBoundingClientRect());
        setZug({ index, startY: e.clientY, dy: 0, rects, ziel: index });
    };

    const handlePointerMove = (e) => {
        if (!zug) return;
        const dy = e.clientY - zug.startY;
        const eigene = zug.rects[zug.index];
        const mitte = eigene.top + eigene.height / 2 + dy;

        // Ziel ist die Position, deren Mitte die gezogene Zeile überschritten hat
        let ziel = zug.index;
        zug.rects.forEach((r, i) => {
            const rMitte = r.top + r.height / 2;
            if (i < zug.index && mitte < rMitte) ziel = Math.min(ziel, i);
            if (i > zug.index && mitte > rMitte) ziel = Math.max(ziel, i);
        });
        setZug({ ...zug, dy, ziel });
    };

    const handlePointerUp = () => {
        if (!zug) return;
        onVerschieben(zug.index, zug.ziel);
        setZug(null);
    };

    const handleKeyDown = (e, index) => {
        const nach = e.key === 'ArrowUp' ? index - 1 : e.key === 'ArrowDown' ? index + 1 : null;
        if (nach === null || nach < 0 || nach >= eintraege.length) return;
        e.preventDefault();
        onVerschieben(index, nach);
        setFokus(nach);
    };

    // Verschiebung der anderen Zeilen während des Ziehens
    const versatz = (i) => {
        if (!zug) return 0;
        if (i === zug.index) return zug.dy;
        const hoehe = zug.rects[zug.index].height;
        if (zug.index < zug.ziel && i > zug.index && i <= zug.ziel) return -hoehe;
        if (zug.ziel < zug.index && i >= zug.ziel && i < zug.index) return hoehe;
        return 0;
    };

    // Nummer, die eine Zeile nach dem Loslassen hätte
    const nummer = (i) => {
        if (!zug) return i + 1;
        if (i === zug.index) return zug.ziel + 1;
        return i + 1 + Math.sign(versatz(i));
    };

    return (
        <ol className={`ablauf${zug ? ' ablauf--ziehen' : ''}`} ref={listeRef}>
            {eintraege.map((e, i) => (
                <li
                    key={e.schluessel}
                    className={`ablauf__zeile${zug?.index === i ? ' ablauf__zeile--gezogen' : ''}`}
                    style={{ transform: versatz(i) ? `translateY(${versatz(i)}px)` : undefined }}
                >
                    <button
                        type="button"
                        ref={el => { griffRefs.current[i] = el; }}
                        className="btn btn--ghost btn--icon ablauf__griff"
                        onPointerDown={ev => handlePointerDown(ev, i)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={() => setZug(null)}
                        onKeyDown={ev => handleKeyDown(ev, i)}
                        aria-label={`„${e.title}“ verschieben (Position ${i + 1} von ${eintraege.length}, mit Pfeiltasten)`}
                        title="Ziehen zum Sortieren"
                    >
                        <GripIcon size={16} />
                    </button>
                    <Link
                        to={typeof e.noten_id === 'string' && e.noten_id.startsWith('local:')
                            ? `/offline/pdf/${e.noten_id.slice('local:'.length)}`
                            : spielenUrl(i + 1)}
                        className="ablauf__link"
                        title={typeof e.noten_id === 'string' && e.noten_id.startsWith('local:')
                            ? 'Offline-PDF ansehen'
                            : 'Ab hier spielen'}
                    >
                        <span className="ablauf__nummer">{nummer(i)}</span>
                        <span className="ablauf__text">
                            <span className="ablauf__titel">{e.title}</span>
                            {e.composer && <span className="ablauf__komponist">{e.composer}</span>}
                        </span>
                        <span className="ablauf__instrument">{e.instrument}</span>
                    </Link>
                    <button
                        type="button"
                        className="btn btn--ghost btn--icon"
                        onClick={() => onEntfernen(i)}
                        aria-label={`„${e.title}“ (${e.instrument}) aus der Setlist nehmen`}
                        title="Aus der Setlist nehmen"
                    >
                        <CloseIcon size={16} />
                    </button>
                </li>
            ))}
        </ol>
    );
}
