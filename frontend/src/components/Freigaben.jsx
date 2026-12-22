import { useCallback, useEffect, useState } from 'react';
import { getAlleNoten, getAllSammlungen, getAllSetlisten, getAllSongs } from '../helper/api';
import { DownloadIcon } from './Icons';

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
    const gruppen = [
        { field: 'song_ids', key: 'songs', id: 'song_id', label: 'Songs', text: song => [song.title, song.composer].filter(Boolean).join(' — ') },
        { field: 'noten_ids', key: 'noten', id: 'noten_id', label: 'Einzelne Noten', text: note => `${note.title} — ${note.instrument}` },
        { field: 'sammlung_ids', key: 'sammlungen', id: 'sammlung_id', label: 'Sammlungen & Setlisten' },
    ];
    const suchtreffer = (key, item) => {
        if (!query) return true;
        const searchable = key === 'noten'
            ? `${item.title} ${item.instrument} ${item.composer || ''}`
            : key === 'songs'
                ? `${item.title} ${item.composer || ''}`
                : item.name;
        return searchable.toLocaleLowerCase('de').includes(query);
    };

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
                            <h3>Freizugebende Inhalte</h3>
                            <span>{auswahlAnzahl} ausgewählt</span>
                        </div>
                        <label className="field share-search">
                            <span className="sr-only">Inhalte suchen</span>
                            <input type="search" placeholder="Songs, Noten oder Sammlungen suchen"
                                value={suchbegriff} onChange={event => setSuchbegriff(event.target.value)} />
                        </label>
                        {gruppen.map(group => (
                            <details className="share-picker__section" key={group.key} open>
                                <summary>{group.label}<span>{
                                    group.key === 'sammlungen'
                                        ? auswahl.sammlung_ids.length + auswahl.setlist_ids.length
                                        : auswahl[group.field].length
                                } ausgewählt</span></summary>
                                <div className="share-picker__items">
                                    {quellen[group.key].filter(item => suchtreffer(group.key, item)).length
                                        ? quellen[group.key].filter(item => suchtreffer(group.key, item)).map(item => (
                                            <label key={item[group.id]} className="share-note">
                                                <input type="checkbox"
                                                    checked={auswahl[group.field].includes(item[group.id])}
                                                    onChange={() => toggle(group.field, item[group.id])} />
                                                <span>{group.text?.(item) || item.name}</span>
                                            </label>
                                        ))
                                        : <p className="leer">{query ? 'Keine Treffer.' : 'Keine vorhanden.'}</p>}
                                </div>
                                {group.key === 'sammlungen' && (
                                    <div className="share-picker__setlists">
                                        <h4>Setlisten <span>{auswahl.setlist_ids.length} ausgewählt</span></h4>
                                        {quellen.setlisten.filter(item => suchtreffer('setlisten', item)).length
                                            ? quellen.setlisten.filter(item => suchtreffer('setlisten', item)).map(item => (
                                                <label key={item.setlist_id} className="share-note">
                                                    <input type="checkbox" checked={auswahl.setlist_ids.includes(item.setlist_id)}
                                                        onChange={() => toggle('setlist_ids', item.setlist_id)} />
                                                    <span>{item.name}</span>
                                                </label>
                                            ))
                                            : <p className="leer">{query ? 'Keine Treffer.' : 'Keine vorhanden.'}</p>}
                                    </div>
                                )}
                            </details>
                        ))}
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
