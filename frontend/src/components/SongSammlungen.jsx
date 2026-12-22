import { Link } from "react-router-dom";
import { useContext } from "react";
import { AppContext } from "./AppContext";
import {
    addSammlung, addSongToSammlung, deleteSongFromSammlung, isRetryableRequestFailure,
} from "../helper/api";
import { einbandFarbe } from "../helper/einband";
import UpdateZuordnung from "./UpdateZuordnung";
import {
    queueCollectionCreate,
    queueSongCollection,
} from "../helper/offlineQueue";

const sammlungTexts = {
    button: 'Zuordnen',
    title: 'Sammlungen für diesen Song',
    placeholder: 'Sammlung suchen oder neu anlegen',
    create: (name) => `„${name}“ als neue Sammlung anlegen`,
    notFound: 'Keine Sammlung gefunden.',
    empty: 'Noch keine Sammlungen vorhanden.',
};

// Abschnitt „Sammlungen“ der Song-Detailseite.
// onChanged wird nach dem Speichern aufgerufen, damit die Seite den Song neu lädt.
export default function SongSammlungen({ song, onChanged }) {
    const { sammlungen, setSammlungen } = useContext(AppContext);

    const handleCreateSammlung = async (name) => {
        const values = { name };
        const requestId = crypto.randomUUID();
        let neueSammlung;
        try {
            neueSammlung = await addSammlung(values, requestId);
        } catch (error) {
            if (!isRetryableRequestFailure(error)) throw error;
            neueSammlung = await queueCollectionCreate(values, requestId);
        }

        setSammlungen(prev => [...prev.filter(item => item.sammlung_id !== neueSammlung.sammlung_id), neueSammlung]
            .sort((a, b) => a.name.localeCompare(b.name, 'de')));
        return neueSammlung.sammlung_id;
    };

    const handleSaveSammlungen = async (toAdd, toDelete) => {
        await Promise.all([
            ...toAdd.map(async id => {
                try {
                    if (String(song.song_id).startsWith('local:') || String(id).startsWith('local:')) {
                        throw new TypeError('Lokale Zuordnung');
                    }
                    await addSongToSammlung(song.song_id, id);
                } catch (error) {
                    if (!isRetryableRequestFailure(error)) throw error;
                    await queueSongCollection(song.song_id, id, 'add');
                }
            }),
            ...toDelete.map(async id => {
                try {
                    if (String(song.song_id).startsWith('local:') || String(id).startsWith('local:')) {
                        throw new TypeError('Lokale Zuordnung');
                    }
                    await deleteSongFromSammlung(song.song_id, id);
                } catch (error) {
                    if (!isRetryableRequestFailure(error)) throw error;
                    await queueSongCollection(song.song_id, id, 'remove');
                }
            }),
        ]);
        await onChanged();
    };

    return (
        <section className="detail__section">
            <div className="section-head">
                <h2 className="section-title">Steht in</h2>
                <UpdateZuordnung
                    items={sammlungen.map(s => ({ id: s.sammlung_id, label: s.name }))}
                    initialIds={song.sammlungen.map(s => s.sammlung_id)}
                    onCreate={handleCreateSammlung}
                    onSave={handleSaveSammlungen}
                    texts={sammlungTexts}
                />
            </div>
            {song.sammlungen.length > 0 ? (
                <ul className="chip-list">
                    {song.sammlungen.map(sammlung => (
                        <li key={sammlung.sammlung_id}>
                            <Link
                                to={`/sammlungen/${sammlung.sammlung_id}`}
                                className="chip"
                                style={{ '--einband': einbandFarbe(sammlung.sammlung_id) }}
                            >
                                {sammlung.name}
                            </Link>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="leer">Dieser Song steht noch in keiner Sammlung.</p>
            )}
        </section>
    );
}
