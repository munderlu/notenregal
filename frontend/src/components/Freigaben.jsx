import { useCallback, useEffect, useState } from 'react';
import { getAlleNoten, getAllSammlungen, getAllSetlisten, getAllSongs } from '../helper/api';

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
    const [erstellt, setErstellt] = useState(null);
    const [erneuert, setErneuert] = useState(null);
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
        setErstellt(null);
        setErneuert(null);
        setFehler('');
        try {
            const neu = await request('/api/freigaben', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title, passwort: passwort || undefined, ...auswahl }),
            });
            setErstellt(`${window.location.origin}${neu.link}`);
            setErneuert(null);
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
        setErstellt(null);
        setErneuert(null);
        try {
            const result = await request(`/api/freigaben/${id}/link`, { method: 'POST' });
            setErneuert(`${window.location.origin}${result.link}`);
            setErstellt(null);
        } catch {
            setFehler('Link konnte nicht erneuert werden.');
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
    const gruppen = [
        { field: 'noten_ids', key: 'noten', id: 'noten_id', label: 'Einzelne Noten', text: note => `${note.title} — ${note.instrument}` },
        { field: 'song_ids', key: 'songs', id: 'song_id', label: 'Songs (alle verfügbaren Noten)', text: song => song.title },
        { field: 'sammlung_ids', key: 'sammlungen', id: 'sammlung_id', label: 'Sammlungen', text: collection => collection.name },
        { field: 'setlist_ids', key: 'setlisten', id: 'setlist_id', label: 'Setlisten', text: setlist => setlist.name },
    ];

    return (
        <div className="page-stack share-management">
            <div className="page-head">
                <h1 className="page-title">Freigaben</h1>
                <p className="page-count">Nur ansehen und herunterladen</p>
            </div>
            {fehler && <p className="alert" role="alert">{fehler}</p>}
            {(erstellt || erneuert) && (
                <div className="alert share-created" role="status">
                    <span>Neuer Freigabelink: <a href={erstellt || erneuert}>{erstellt || erneuert}</a></span>
                    <button type="button" className="btn btn--ghost" onClick={() => navigator.clipboard?.writeText(erstellt || erneuert)}>
                        Link kopieren
                    </button>
                </div>
            )}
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
                    <fieldset className="share-notes">
                        <legend>Freizugebende Inhalte ({auswahlAnzahl} ausgewählt)</legend>
                        {gruppen.map(group => (
                            <fieldset className="share-notes__group" key={group.key}>
                                <legend>{group.label}</legend>
                                {quellen[group.key].length ? quellen[group.key].map(item => (
                                    <label key={item[group.id]} className="share-note">
                                        <input type="checkbox"
                                            checked={auswahl[group.field].includes(item[group.id])}
                                            onChange={() => toggle(group.field, item[group.id])} />
                                        <span>{group.text(item)}</span>
                                    </label>
                                )) : <p className="leer">Keine vorhanden.</p>}
                            </fieldset>
                        ))}
                    </fieldset>
                    <button className="btn btn--primary" disabled={!title.trim() || !auswahlAnzahl}>Freigabe erstellen</button>
                </form>
            </section>
            <section className="detail__section">
                <h2 className="section-title">Bestehende Freigaben</h2>
                {ladend ? <p className="leer">Lädt …</p> : freigaben.length ? (
                    <ul className="share-list">
                        {freigaben.map(item => (
                            <li key={item.freigabe_id} className="share-list__item">
                                <span><strong>{item.title}</strong><small>{item.anzahl} Noten · {item.passwort_geschuetzt ? 'Passwort geschützt' : 'Ohne Passwort'}</small></span>
                                <span>
                                    <button className="btn btn--ghost" type="button" onClick={() => linkErneuern(item.freigabe_id)}>Link erneuern</button>
                                    <button className="btn btn--ghost" type="button" onClick={() => entfernen(item.freigabe_id)}>Widerrufen</button>
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : <p className="leer">Noch keine Freigaben.</p>}
            </section>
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
                    {share.noten.length ? share.noten.map(note => (
                        <PublicSheet key={note.noten_id} link={link} note={note}
                            active={active === note.noten_id}
                            onToggle={() => setActive(current => current === note.noten_id ? null : note.noten_id)} />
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
                <div className="public-sheet__actions">
                    <a className="btn btn--ghost" href={download(false)}>PDF ohne Notizen</a>
                    <a className="btn btn--ghost" href={download(true)}>PDF mit Notizen</a>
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
