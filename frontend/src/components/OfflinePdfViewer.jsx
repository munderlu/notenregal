import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getOfflineMapping, getOfflineOperation, offlineQueueEvent } from '../helper/offlineQueue';

export default function OfflinePdfViewer() {
    const { operationId } = useParams();
    const navigate = useNavigate();
    const [pdfUrl, setPdfUrl] = useState(null);
    const [fileName, setFileName] = useState('');
    const [error, setError] = useState(null);

    useEffect(() => {
        let disposed = false;
        let currentUrl = null;
        const load = async () => {
            try {
                const operation = await getOfflineOperation(operationId);
                if (operation?.type === 'upload' && operation.file) {
                    currentUrl = URL.createObjectURL(operation.file);
                    if (!disposed) {
                        setPdfUrl(currentUrl);
                        setFileName(operation.fileName);
                        setError(null);
                    } else {
                        URL.revokeObjectURL(currentUrl);
                    }
                    return;
                }

                const mapping = await getOfflineMapping(`local:${operationId}`);
                if (mapping?.songId && mapping.remoteId && !disposed) {
                    navigate(`/songs/${mapping.songId}/noten/${mapping.remoteId}`, { replace: true });
                    return;
                }
                if (!disposed) setError('Diese offline gespeicherte PDF ist nicht mehr verfügbar.');
            } catch {
                if (!disposed) setError('Die lokale PDF konnte nicht geöffnet werden.');
            }
        };
        load();
        window.addEventListener(offlineQueueEvent, load);
        return () => {
            disposed = true;
            window.removeEventListener(offlineQueueEvent, load);
            if (currentUrl) URL.revokeObjectURL(currentUrl);
        };
    }, [operationId, navigate]);

    return (
        <section className="offline-pdf page-stack">
            <header className="page-head">
                <h1 className="page-title">{fileName || 'Offline-Noten'}</h1>
                <Link to="/songs" className="textlink">Zurück zu Songs</Link>
            </header>
            {error && <p className="alert" role="alert">{error}</p>}
            {pdfUrl && (
                <>
                    <div className="offline-pdf__actions">
                        <a className="btn btn--secondary" href={pdfUrl} target="_blank" rel="noreferrer">
                            PDF im Browser öffnen
                        </a>
                        <a className="btn btn--secondary" href={pdfUrl} download={fileName}>
                            PDF herunterladen
                        </a>
                    </div>
                    <iframe className="offline-pdf__frame" src={pdfUrl} title={fileName || 'Offline-Noten'} />
                </>
            )}
        </section>
    );
}
