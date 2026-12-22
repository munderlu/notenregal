import { useCallback, useEffect, useState } from 'react';
import { getAlleNoten, getAllSammlungen, getAllSetlisten, getAllSongs } from '../helper/api';
import { DownloadIcon, SearchIcon, TrashIcon } from './Icons';

async function request(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const error = new Error(body.error || `HTTP ${response.status}`);
        error.status = response.status;
        error.passwordRequired = body.passwort_erforderlich;
        throw error;
    }
    return response.status === 204 ? null : response.json();
}

export default function Freigaben() {
    const [quellen, setQuellen] = useState({ noten: [], songs: [], sammlungen: [], setlisten: [] });
    const [freigaben, setFreigaben] = useState([]);
    const [auswahl, setAuswahl] = useState({ noten_ids: [], song_ids: [], sammlung_ids: [], setlist_ids: [] });
    const [title, setTitle] = useState('');
    const [passwort, setPasswort] = useState('');
    const [suchbegriff, setSuchbegriff] = useState('');
    const [aktiverBereich, setAktiverBereich] = useState('songs');
    const [listenTyp, setListenTyp] = useState('sammlungen');
    const [linkDialog, setLinkDialog] = useState(null);
    const [kopiert, setKopiert] = useState(false);
    const [fehler, setFehler] = useState('');
    const [ladend, setLadend] = useState(true);

    const laden = useCallback(async () => {
        setLadend(true);
        try {
            const [noten, sammlungen, setlisten, songs, owned] = await Promise.all([
                getAlleNoten(), getAllSammlungen(), getAllSetlisten(), getAllSongs(),
                request('/api/freigaben'),
            ]);
            setQuellen({ noten, sammlungen, setlisten, songs });
            setFreigaben(owned);
            setFehler('');
        } catch {
            setFehler('Freigaben oder Noten konnten nicht geladen werden.');
        } finally {
            setLadend(false);
        }
    }, []);

    useEffect(() => { void Promise.resolve().then(laden); }, [laden]);

    async function erstellen(event) {
        event.preventDefault();
        setLinkDialog(null);
        setFehler('');
        try {
            const neu = await request('/api/freigaben', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title, passwort: passwort || undefined, ...auswahl }),
            });
            setLinkDialog({ url: `${window.location.origin}${neu.link}`, titel: title });
            setTitle('');
            setPasswort('');
            setAuswahl({ noten_ids: [], song_ids: [], sammlung_ids: [], setlist_ids: [] });
            await laden();
        } catch (error) {
            setFehler(error.message || 'Freigabe konnte nicht erstellt werden.');
        }
    }

    async function entfernen(id) {
        if (!window.confirm('Diese Freigabe und ihr Link werden unwiderruflich gelöscht.')) return;
        try {
            await request(`/api/freigaben/${id}`, { method: 'DELETE' });
            setFreigaben(current => current.filter(item => item.freigabe_id !== id));
        } catch {
            setFehler('Freigabe konnte nicht gelöscht werden.');
        }
    }

    async function linkErneuern(id) {
        if (!window.confirm('Der bisherige Link wird sofort ungültig. Möchtest du einen neuen Link erstellen?')) return;
        setLinkDialog(null);
        try {
            const result = await request(`/api/freigaben/${id}/link`, { method: 'POST' });
            const freigabe = freigaben.find(item => item.freigabe_id === id);
            setLinkDialog({ url: `${window.location.origin}${result.link}`, titel: freigabe?.title || 'Freigabe' });
        } catch {
            setFehler('Link konnte nicht erneuert werden.');
        }
    }

    async function linkKopieren() {
        try {
            await navigator.clipboard.writeText(linkDialog.url);
            setKopiert(true);
        } catch {
            setFehler('Link konnte nicht in die Zwischenablage kopiert werden.');
        }
    }

    function toggle(field, id) {
        setAuswahl(current => ({
            ...current,
            [field]: current[field].includes(id)
                ? current[field].filter(selectedId => selectedId !== id)
                : [...current[field], id],
        }));
    }

    const auswahlAnzahl = Object.values(auswahl).reduce((total, ids) => total + ids.length, 0);
    const query = suchbegriff.trim().toLocaleLowerCase('de');
    const visibleSongs = quellen.songs.filter(song =>
        `${song.title} ${song.composer || ''}`.toLocaleLowerCase('de').includes(query));
    const visibleCollections = quellen.sammlungen.filter(item =>
        item.name.toLocaleLowerCase('de').includes(query));
    const visibleSetlists = quellen.setlisten.filter(item =>
        item.name.toLocaleLowerCase('de').includes(query));
    const visibleNotes = quellen.noten.filter(note =>
        `${note.title} ${note.instrument} ${note.composer || ''}`.toLocaleLowerCase('de').includes(query));
    const notesBySong = visibleNotes.reduce((groups, note) => {
        const key = note.song_id;
        if (!groups[key]) groups[key] = { song_id: key, title: note.title, composer: note.composer, noten: [] };
        groups[key].noten.push(note);
        return groups;
    }, {});
    const selectedSummary = [
        ...auswahl.song_ids.map(id => ({ key: `song-${id}`, label: quellen.songs.find(item => item.song_id === id)?.title, remove: () => toggle('song_ids', id) })),
        ...auswahl.noten_ids.map(id => ({ key: `note-${id}`, label: (() => { const note = quellen.noten.find(item => item.noten_id === id); return note ? `${note.title} · ${note.instrument}` : ''; })(), remove: () => toggle('noten_ids', id) })),
        ...auswahl.sammlung_ids.map(id => ({ key: `collection-${id}`, label: quellen.sammlungen.find(item => item.sammlung_id === id)?.name, remove: () => toggle('sammlung_ids', id) })),
        ...auswahl.setlist_ids.map(id => ({ key: `setlist-${id}`, label: quellen.setlisten.find(item => item.setlist_id === id)?.name, remove: () => toggle('setlist_ids', id) })),
    ].filter(item => item.label);
    const bereiche = [
        { id: 'songs', label: 'Songs', count: auswahl.song_ids.length },
        { id: 'noten', label: 'Einzelne Noten', count: auswahl.noten_ids.length },
        { id: 'sammlungen', label: 'Sammlungen & Setlisten', count: auswahl.sammlung_ids.length + auswahl.setlist_ids.length },
    ];

    function toggleAllSongs() {
        const visibleIds = visibleSongs.map(song => song.song_id);
        const allSelected = visibleIds.length > 0 && visibleIds.every(id => auswahl.song_ids.includes(id));
        setAuswahl(current => ({
            ...current,
            song_ids: allSelected
                ? current.song_ids.filter(id => !visibleIds.includes(id))
                : [...new Set([...current.song_ids, ...visibleIds])],
        }));
    }

    function toggleAllNotesForSong(notes) {
        const ids = notes.map(note => note.noten_id);
        const allSelected = ids.length > 0 && ids.every(id => auswahl.noten_ids.includes(id));
        setAuswahl(current => ({
            ...current,
            noten_ids: allSelected
                ? current.noten_ids.filter(id => !ids.includes(id))
                : [...new Set([...current.noten_ids, ...ids])],
        }));
    }

    return (
        <div className="page-stack share-management">
            <div className="page-head">
                <h1 className="page-title">Freigaben</h1>
                <p className="page-count">Nur ansehen und herunterladen</p>
            </div>
            {fehler && <p className="alert" role="alert">{fehler}</p>}
            <section className="detail__section">
                <h2 className="section-title">Neue Freigabe</h2>
                <form className="share-form" onSubmit={erstellen}>
                    <label className="field">
                        <span>Titel</span>
                        <input value={title} onChange={event => setTitle(event.target.value)} required maxLength={160} />
                    </label>
                    <label className="field">
                        <span>Passwort (optional, mindestens 8 Zeichen)</span>
                        <input type="password" autoComplete="new-password" minLength={8} maxLength={200}
                            value={passwort} onChange={event => setPasswort(event.target.value)} />
                    </label>
                    <div className="share-picker">
                        <div className="share-picker__heading">
                            <div>
                                <h3>Was möchtest du teilen?</h3>
                                <p>Wähle Songs, einzelne Noten oder ganze Sammlungen.</p>
                            </div>
                            <span className="share-picker__total">{auswahlAnzahl} ausgewählt</span>
                        </div>
                        <label className="share-search">
                            <SearchIcon size={18} />
                            <span className="sr-only">Inhalte suchen</span>
                            <input type="search" placeholder="Songs, Noten oder Sammlungen suchen"
                                value={suchbegriff} onChange={event => setSuchbegriff(event.target.value)} />
                        </label>
                        <div className="share-picker__tabs" role="tablist" aria-label="Inhalt auswählen">
                            {bereiche.map(bereich => (
                                <button key={bereich.id} type="button" role="tab"
                                    aria-selected={aktiverBereich === bereich.id}
                                    className={aktiverBereich === bereich.id ? 'share-picker__tab is-active' : 'share-picker__tab'}
                                    onClick={() => setAktiverBereich(bereich.id)}>
                                    {bereich.label}<span>{bereich.count}</span>
                                </button>
                            ))}
                        </div>
                        <div className="share-picker__panel" role="tabpanel">
                            {aktiverBereich === 'songs' && (
                                <>
                                    <div className="share-picker__list-head">
                                        <span>{visibleSongs.length} {visibleSongs.length === 1 ? 'Song' : 'Songs'}</span>
                                        <button type="button" className="share-picker__select-all" onClick={toggleAllSongs}
                                            disabled={!visibleSongs.length}>
                                            {visibleSongs.length && visibleSongs.every(song => auswahl.song_ids.includes(song.song_id))
                                                ? 'Auswahl aufheben' : 'Alle sichtbaren auswählen'}
                                        </button>
                                    </div>
                                    {visibleSongs.length ? (
                                        <div className="share-picker__items">
                                            {visibleSongs.map(song => (
                                                <label key={song.song_id} className="share-choice">
                                                    <input type="checkbox" checked={auswahl.song_ids.includes(song.song_id)}
                                                        onChange={() => toggle('song_ids', song.song_id)} />
                                                    <span className="share-choice__text"><strong>{song.title}</strong>
                                                        {song.composer && <small>{song.composer}</small>}
                                                    </span>
                                                    <span className="share-choice__hint">Alle Noten</span>
                                                </label>
                                            ))}
                                        </div>
                                    ) : <p className="share-picker__empty">{query ? 'Keine passenden Songs gefunden.' : 'Noch keine Songs vorhanden.'}</p>}
                                </>
                            )}
                            {aktiverBereich === 'noten' && (
                                visibleNotes.length ? (
                                    <div className="share-picker__song-groups">
                                        {Object.values(notesBySong).map(group => {
                                            const ids = group.noten.map(note => note.noten_id);
                                            const allSelected = ids.every(id => auswahl.noten_ids.includes(id));
                                            return (
                                                <section className="share-picker__song-group" key={group.song_id}>
                                                    <header>
                                                        <div><h4>{group.title}</h4>{group.composer && <small>{group.composer}</small>}</div>
                                                        <button type="button" className="share-picker__select-all"
                                                            onClick={() => toggleAllNotesForSong(group.noten)}>
                                                            {allSelected ? 'Alle abwählen' : 'Alle auswählen'}
                                                        </button>
                                                    </header>
                                                    {group.noten.map(note => (
                                                        <label key={note.noten_id} className="share-choice share-choice--note">
                                                            <input type="checkbox" checked={auswahl.noten_ids.includes(note.noten_id)}
                                                                onChange={() => toggle('noten_ids', note.noten_id)} />
                                                            <span className="share-choice__text"><strong>{note.instrument}</strong></span>
                                                        </label>
                                                    ))}
                                                </section>
                                            );
                                        })}
                                    </div>
                                ) : <p className="share-picker__empty">{query ? 'Keine passenden Noten gefunden.' : 'Noch keine Noten vorhanden.'}</p>
                            )}
                            {aktiverBereich === 'sammlungen' && (
                                <>
                                    <div className="share-picker__subtabs" role="tablist" aria-label="Sammlungen oder Setlisten">
                                        <button type="button" role="tab" aria-selected={listenTyp === 'sammlungen'}
                                            className={listenTyp === 'sammlungen' ? 'is-active' : ''}
                                            onClick={() => setListenTyp('sammlungen')}>Sammlungen <span>{auswahl.sammlung_ids.length}</span></button>
                                        <button type="button" role="tab" aria-selected={listenTyp === 'setlisten'}
                                            className={listenTyp === 'setlisten' ? 'is-active' : ''}
                                            onClick={() => setListenTyp('setlisten')}>Setlisten <span>{auswahl.setlist_ids.length}</span></button>
                                    </div>
                                    {listenTyp === 'sammlungen' ? (
                                        visibleCollections.length ? <div className="share-picker__items">
                                            {visibleCollections.map(item => (
                                                <label key={item.sammlung_id} className="share-choice">
                                                    <input type="checkbox" checked={auswahl.sammlung_ids.includes(item.sammlung_id)}
                                                        onChange={() => toggle('sammlung_ids', item.sammlung_id)} />
                                                    <span className="share-choice__text"><strong>{item.name}</strong></span>
                                                    <span className="share-choice__hint">Alle enthaltenen Noten</span>
                                                </label>
                                            ))}
                                        </div> : <p className="share-picker__empty">{query ? 'Keine passenden Sammlungen gefunden.' : 'Noch keine Sammlungen vorhanden.'}</p>
                                    ) : visibleSetlists.length ? <div className="share-picker__items">
                                        {visibleSetlists.map(item => (
                                            <label key={item.setlist_id} className="share-choice">
                                                <input type="checkbox" checked={auswahl.setlist_ids.includes(item.setlist_id)}
                                                    onChange={() => toggle('setlist_ids', item.setlist_id)} />
                                                <span className="share-choice__text"><strong>{item.name}</strong>
                                                    {item.datum && <small>{item.datum}</small>}
                                                </span>
                                                <span className="share-choice__hint">Alle Einträge</span>
                                            </label>
                                        ))}
                                    </div> : <p className="share-picker__empty">{query ? 'Keine passenden Setlisten gefunden.' : 'Noch keine Setlisten vorhanden.'}</p>}
                                </>
                            )}
                        </div>
                        <div className="share-picker__selected">
                            <div><strong>Ausgewählt</strong><span>{auswahlAnzahl}</span></div>
                            {selectedSummary.length ? (
                                <div className="share-picker__chips">
                                    {selectedSummary.map(item => (
                                        <button key={item.key} type="button" className="share-picker__chip"
                                            onClick={item.remove} title="Aus Auswahl entfernen">
                                            {item.label}<TrashIcon size={14} />
                                        </button>
                                    ))}
                                    <button type="button" className="share-picker__clear"
                                        onClick={() => setAuswahl({ noten_ids: [], song_ids: [], sammlung_ids: [], setlist_ids: [] })}>
                                        Alles leeren
                                    </button>
                                </div>
                            ) : <p>Noch keine Inhalte ausgewählt.</p>}
                        </div>
                    </div>
                    <button className="btn btn--primary" disabled={!title.trim() || !auswahlAnzahl}>Freigabe erstellen</button>
                </form>
            </section>
            <section className="detail__section">
                <h2 className="section-title">Bestehende Freigaben</h2>
                <p className="share-expiry-note">Freigabelinks laufen nicht automatisch ab. „Link ersetzen“ macht den bisherigen Link sofort ungültig.</p>
                {ladend ? <p className="leer">Lädt …</p> : freigaben.length ? (
                    <ul className="share-list">
                        {freigaben.map(item => (
                            <li key={item.freigabe_id} className="share-list__item">
                                <span><strong>{item.title}</strong><small>{item.anzahl} Noten · {item.passwort_geschuetzt ? 'Passwort geschützt' : 'Ohne Passwort'}</small></span>
                                <span>
                                    <button className="btn btn--ghost" type="button" onClick={() => linkErneuern(item.freigabe_id)}>Link ersetzen</button>
                                    <button className="btn btn--ghost" type="button" onClick={() => entfernen(item.freigabe_id)}>Widerrufen</button>
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : <p className="leer">Noch keine Freigaben.</p>}
            </section>
            {linkDialog && (
                <div className="share-dialog__backdrop">
                    <section className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-dialog-title">
                        <button className="share-dialog__close" type="button" aria-label="Schließen"
                            onClick={() => { setLinkDialog(null); setKopiert(false); }}>×</button>
                        <p className="share-dialog__eyebrow">Freigabe bereit</p>
                        <h2 id="share-dialog-title">{linkDialog.titel}</h2>
                        <p>Wer diesen Link hat, kann die freigegebenen Noten ansehen und herunterladen.
                            Der Link läuft nicht automatisch ab. Du kannst ihn jederzeit widerrufen oder ersetzen.</p>
                        <a className="share-dialog__url" href={linkDialog.url}>{linkDialog.url}</a>
                        <div className="share-dialog__actions">
                            <button type="button" className="btn btn--primary" onClick={linkKopieren}>
                                {kopiert ? 'Kopiert' : 'Link kopieren'}
                            </button>
                            <button type="button" className="btn btn--ghost"
                                onClick={() => { setLinkDialog(null); setKopiert(false); }}>Fertig</button>
                        </div>
                    </section>
                </div>
            )}
        </div>
    );
}

export function PublicFreigabe({ link }) {
    const [share, setShare] = useState(null);
    const [password, setPassword] = useState('');
    const [locked, setLocked] = useState(false);
    const [error, setError] = useState('');
    const [active, setActive] = useState(null);

    useEffect(() => {
        const robots = document.createElement('meta');
        robots.name = 'robots';
        robots.content = 'noindex, nofollow';
        const referrer = document.createElement('meta');
        referrer.name = 'referrer';
        referrer.content = 'no-referrer';
        document.head.append(robots, referrer);
        return () => {
            robots.remove();
            referrer.remove();
        };
    }, []);

    const loadShare = useCallback(async () => {
        try {
            const data = await request(`/api/freigaben/${encodeURIComponent(link)}`);
            setShare(data);
            setLocked(false);
            setError('');
        } catch (err) {
            setShare(null);
            setLocked(Boolean(err.passwordRequired));
            setError(err.passwordRequired ? '' : 'Diese Freigabe ist ungültig oder wurde widerrufen.');
        }
    }, [link]);

    useEffect(() => { void Promise.resolve().then(loadShare); }, [loadShare]);

    async function unlock(event) {
        event.preventDefault();
        setError('');
        try {
            await request(`/api/freigaben/${encodeURIComponent(link)}/zugang`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ passwort: password }),
            });
            setPassword('');
            await loadShare();
        } catch (err) {
            setError(err.message || 'Passwort ist falsch.');
        }
    }

    return (
        <main className="public-share">
            <header className="public-share__header"><span aria-hidden="true">𝄞</span> Notenregal</header>
            {locked ? (
                <form className="share-unlock" onSubmit={unlock}>
                    <h1>Passwortgeschützte Freigabe</h1>
                    <label className="field"><span>Passwort</span>
                        <input type="password" autoComplete="current-password" value={password}
                            onChange={event => setPassword(event.target.value)} required />
                    </label>
                    {error && <p className="alert" role="alert">{error}</p>}
                    <button className="btn btn--primary">Freigabe öffnen</button>
                </form>
            ) : error ? <p className="alert" role="alert">{error}</p> : share ? (
                <div className="page-stack">
                    <div className="page-head"><h1 className="page-title">{share.title}</h1>
                        <p className="page-count">Geteilte Noten · schreibgeschützt</p></div>
                    {share.noten.length ? Object.values(share.noten.reduce((groups, note) => {
                        const key = note.song_id;
                        if (!groups[key]) groups[key] = { song_id: key, title: note.title, composer: note.composer, noten: [] };
                        groups[key].noten.push(note);
                        return groups;
                    }, {})).map(group => (
                        <section className="public-song" key={group.song_id}>
                            <header className="public-song__header">
                                <h2>{group.title}</h2>
                                {group.composer && <span>{group.composer}</span>}
                                <small>{group.noten.length} {group.noten.length === 1 ? 'Note' : 'Noten'}</small>
                            </header>
                            <div className="public-song__sheets">
                                {group.noten.map(note => (
                                    <PublicSheet key={note.noten_id} link={link} note={note}
                                        active={active === note.noten_id}
                                        onToggle={() => setActive(current => current === note.noten_id ? null : note.noten_id)} />
                                ))}
                            </div>
                        </section>
                    )) : <p className="leer">Diese Freigabe enthält keine verfügbaren Noten.</p>}
                </div>
            ) : <p className="leer">Freigabe wird geladen …</p>}
        </main>
    );
}

function PublicSheet({ link, note, active, onToggle }) {
    const [pages, setPages] = useState([]);
    const [notes, setNotes] = useState([]);
    const [showNotes, setShowNotes] = useState(true);
    const [error, setError] = useState('');
    const base = `/api/freigaben/${encodeURIComponent(link)}/noten/${note.noten_id}`;
    useEffect(() => {
        if (!active) return;
        let current = true;
        Promise.all([
            request(`${base}/seiten`),
            request(`${base}/notizen`),
        ]).then(([pageData, noteData]) => {
            if (current) {
                setPages(pageData.seiten);
                setNotes(noteData);
                setError('');
            }
        }).catch(() => current && setError('Noten konnten nicht geladen werden.'));
        return () => { current = false; };
    }, [active, base]);

    const download = (withNotes) => `${base}/download?download=1${withNotes ? '&notizen=1' : ''}`;
    return (
        <section className="public-sheet">
            <div className="public-sheet__head">
                <button type="button" className="public-sheet__toggle" onClick={onToggle} aria-expanded={active}>
                    <strong>{note.title}</strong><span>{note.instrument}</span>
                </button>
                <div className="public-sheet__download-group">
                    <span className="public-sheet__download-label">PDF herunterladen</span>
                    <div className="public-sheet__actions">
                        <a className="btn btn--ghost" href={download(false)}>
                            <DownloadIcon size={16} /> Ohne Notizen
                        </a>
                        <a className="btn btn--ghost" href={download(true)}>
                            <DownloadIcon size={16} /> Mit Notizen
                        </a>
                    </div>
                </div>
            </div>
            {active && <div className="public-sheet__pages">
                <label className="public-sheet__notes-toggle">
                    <input type="checkbox" checked={showNotes} onChange={event => setShowNotes(event.target.checked)} />
                    Notizen einblenden
                </label>
                {error && <p className="alert">{error}</p>}
                {pages.map(page => (
                    <div className="public-sheet__page" key={page.nr} style={{ aspectRatio: `${page.breite} / ${page.hoehe}` }}>
                        <img src={`${base}/seiten/${page.nr}`} alt={`${note.title}, ${note.instrument}, Seite ${page.nr}`} />
                        {showNotes && (
                            <svg viewBox={`0 0 ${page.breite} ${page.hoehe}`} preserveAspectRatio="none" aria-hidden="true">
                                {notes.filter(item => item.seite === page.nr && item.typ === 'freihand').map(item => (
                                    <path key={item.notiz_id}
                                        d={(item.daten.punkte || []).map(([x, y], i) => `${i ? 'L' : 'M'} ${x} ${y}`).join(' ')}
                                        fill="none" stroke={item.daten.farbe || '#1c1f22'}
                                        strokeWidth={item.daten.staerke || 3} strokeLinecap="round" strokeLinejoin="round" />
                                ))}
                            </svg>
                        )}
                    </div>
                ))}
            </div>}
        </section>
    );
}
