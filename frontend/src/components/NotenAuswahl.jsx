import { useState, useEffect, useRef } from "react";
import { getAlleNoten } from "../helper/api";
import SearchField from "./SearchField";
import { PlusIcon, CheckIcon } from "./Icons";
import { useContext } from "react";
import { AppContext } from "./AppContext";
import { listOfflineOperations } from "../helper/offlineQueue";

/*
 * Dialog „Noten hinzufügen“ für Setlisten.
 * Zeigt alle Songs mit Noten; ein Klick auf ein Instrument hängt diese Noten
 * hinten an. Der Dialog bleibt offen, damit man mehrere nacheinander hinzufügen kann.
 *
 * Props:
 *   onHinzufuegen – async (noten) => void; noten = { noten_id, instrument, song_id, title, composer }
 */
export default function NotenAuswahl({ onHinzufuegen }) {
    const { songs: contextSongs } = useContext(AppContext);
    const [isOpen, setIsOpen] = useState(false);
    const [noten, setNoten] = useState([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [hinzugefuegt, setHinzugefuegt] = useState([]);   // noten_ids aus dieser Sitzung
    const [error, setError] = useState(null);
    const dialogRef = useRef(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!isOpen) {
            dialog.close();
            return;
        }

        setSearchTerm('');
        setHinzugefuegt([]);
        setError(null);
        dialog.showModal();

        Promise.all([getAlleNoten().catch(() => []), listOfflineOperations()])
            .then(([remoteNotes, operations]) => {
                const pending = operations
                    .filter(operation => operation.type === 'upload')
                    .map(operation => {
                        const song = contextSongs.find(item =>
                            item.song_id === operation.songId || item.song_id === operation.localSongId
                        );
                        return {
                            noten_id: `local:${operation.id}`,
                            song_id: operation.songId,
                            title: song?.title ?? 'Offline-Song',
                            composer: song?.composer ?? null,
                            instrument: operation.instrument,
                            pendingOffline: true,
                        };
                    });
                setNoten([...remoteNotes, ...pending]);
            })
            .catch(() => setError('Noten konnten nicht geladen werden.'));
    }, [isOpen, contextSongs]);

    // Noten nach Song gruppieren und filtern
    const search = searchTerm.trim().toLowerCase();
    const songs = [];
    for (const n of noten) {
        const passt = !search
            || n.title.toLowerCase().includes(search)
            || n.composer?.toLowerCase().includes(search)
            || n.instrument.toLowerCase().includes(search);
        if (!passt) continue;
        const letzter = songs.at(-1);
        if (letzter?.song_id === n.song_id) letzter.noten.push(n);
        else songs.push({ song_id: n.song_id, title: n.title, composer: n.composer, noten: [n] });
    }

    const handleKlick = async (n) => {
        try {
            await onHinzufuegen(n);
            setHinzugefuegt(prev => [...prev, n.noten_id]);
        } catch {
            setError('Hinzufügen hat nicht geklappt.');
        }
    };

    const anzahl = hinzugefuegt.length;

    return (
        <div className="UpdateDialogue">
            <button type="button" className="btn btn--secondary btn--with-icon" onClick={() => setIsOpen(true)}>
                <PlusIcon />
                <span>Noten hinzufügen</span>
            </button>
            <dialog ref={dialogRef} className="dialog dialog--breit" onClose={() => setIsOpen(false)}>
                <h2 className="dialog__title">Noten hinzufügen</h2>
                {error && <p className="alert" role="alert">{error}</p>}

                <SearchField
                    value={searchTerm}
                    onChange={setSearchTerm}
                    placeholder="Titel, Komponist oder Instrument"
                    label="Noten suchen"
                    autoFocus
                />

                <ul className="auswahl">
                    {songs.map(song => (
                        <li key={song.song_id} className="auswahl__song">
                            <div className="auswahl__text">
                                <span className="auswahl__titel">{song.title}</span>
                                {song.composer && <span className="auswahl__komponist">{song.composer}</span>}
                            </div>
                            <div className="auswahl__instrumente">
                                {song.noten.map(n => {
                                    const mal = hinzugefuegt.filter(id => id === n.noten_id).length;
                                    return (
                                        <button
                                            key={n.noten_id}
                                            type="button"
                                            className={`auswahl__instrument${mal ? ' auswahl__instrument--drin' : ''}`}
                                            onClick={() => handleKlick(n)}
                                            aria-label={`${song.title} – ${n.instrument} hinzufügen`}
                                        >
                                            {mal ? <CheckIcon size={14} /> : <PlusIcon size={14} />}
                                            {n.instrument}
                                            {mal > 1 && <span className="auswahl__mal">×{mal}</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        </li>
                    ))}
                    {songs.length === 0 && noten.length > 0 && (
                        <li className="leer">Nichts gefunden.</li>
                    )}
                    {noten.length === 0 && !error && (
                        <li className="leer">Noch keine Noten hochgeladen. Noten lädst du auf der Seite eines Songs hoch.</li>
                    )}
                </ul>

                <div className="dialog__actions">
                    <span className="dialog__status" aria-live="polite">
                        {anzahl > 0 && (anzahl === 1 ? '1 Stück hinzugefügt' : `${anzahl} Stücke hinzugefügt`)}
                    </span>
                    <button type="button" className="btn btn--primary" onClick={() => setIsOpen(false)}>Fertig</button>
                </div>
            </dialog>
        </div>
    );
}
