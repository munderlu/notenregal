import { useState } from 'react';
import { cacheEntireLibrary } from '../helper/offlineLibrary';

const STATE_KEY = 'notenregal:offline-library-cache';

function gespeicherterStand() {
    try {
        return JSON.parse(localStorage.getItem(STATE_KEY));
    } catch {
        return null;
    }
}

function speichereStand(stand) {
    try {
        localStorage.setItem(STATE_KEY, JSON.stringify(stand));
    } catch {
        // Browser storage may be full even while in-memory progress remains available.
    }
}

export default function OfflineLibraryCache({ online }) {
    const [stand, setStand] = useState(gespeicherterStand);
    const [laeuft, setLaeuft] = useState(false);
    const [fehler, setFehler] = useState(null);

    const cacheAll = async () => {
        setLaeuft(true);
        setFehler(null);
        setStand(null);
        try {
            const result = await cacheEntireLibrary(progress => {
                const aktualisiert = { ...progress, finished: false };
                setStand(aktualisiert);
                speichereStand(aktualisiert);
            });
            const fertig = { ...result, finished: result.failed.length === 0 };
            setStand(fertig);
            speichereStand(fertig);
        } catch (error) {
            setFehler(error.status === 401
                ? 'Sitzung abgelaufen. Melde dich erneut an und starte den Download noch einmal.'
                : `Die Bibliotheksübersicht konnte nicht geladen werden: ${error.message}`);
        } finally {
            setLaeuft(false);
        }
    };

    return (
        <section aria-label="Offline-Noten">
            <button type="button" className="btn btn--secondary" onClick={cacheAll} disabled={!online || laeuft}>
                {laeuft ? 'Noten werden gespeichert…' : 'Alle Noten offline speichern'}
            </button>
            {!online && <p>Zum Herunterladen aller Noten bitte wieder verbinden.</p>}
            {stand && (
                <div aria-live="polite">
                    <p>
                        {stand.finished
                            ? `${stand.alreadyCached ?? 0} von ${stand.total} Noten waren bereits offline verfügbar. Fehlende Inhalte wurden ergänzt.`
                            : stand.stage === 'related'
                                ? `Offline-Download — Sammlungen/Setlisten: ${stand.completed}/${stand.total}.`
                                : `Offline-Download — Noten: ${stand.completed}/${stand.total} verarbeitet (${stand.alreadyCached ?? 0} bereits vollständig gespeichert).`}
                    </p>
                    {stand.total > 0 && (
                        <progress value={stand.completed} max={stand.total}>
                            {stand.completed}/{stand.total}
                        </progress>
                    )}
                    {stand.failed?.length > 0 && (
                        <div role="alert">
                            <p>{stand.failed.length} Noten, Sammlungen oder Setlisten konnten nicht vollständig gespeichert werden:</p>
                            <ul>
                                {stand.failed.map(item => (
                                    <li key={item.title}>
                                        {item.title}: {item.errors.map(error => error.message).join('; ')}
                                    </li>
                                ))}
                            </ul>
                            {stand.failed.some(item => item.errors.some(error => error.status === 401)) &&
                                <p>Sitzung abgelaufen. Melde dich erneut an und starte den Download erneut.</p>}
                        </div>
                    )}
                </div>
            )}
            {fehler && <p role="alert">{fehler}</p>}
        </section>
    );
}
