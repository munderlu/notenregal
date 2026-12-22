import { useContext } from "react";
import { AppContext } from "./AppContext";
import { addSong, isRetryableRequestFailure } from "../helper/api";
import UpdateDialogue from "./UpdateDialogue";
import { PlusIcon } from "./Icons";
import { songFields } from "./SongList";
import { queueSongCreate } from "../helper/offlineQueue";

// „Neuer Song“-Button mit Dialog. Ein Suchbegriff wird als Titel vorausgefüllt.
export default function AddSong({ initialTitle = '', onCreated }) {
    const { setSongs } = useContext(AppContext);

    const handleAdd = async ({ title, composer }) => {
        const values = { title: title.trim(), composer: composer?.trim() || undefined };
        const requestId = crypto.randomUUID();
        let neuerSong;
        try {
            neuerSong = await addSong(values, requestId);
        } catch (error) {
            if (!isRetryableRequestFailure(error)) throw error;
            neuerSong = await queueSongCreate(values, requestId);
        }
        setSongs(prev => [...prev.filter(song => song.song_id !== neuerSong.song_id), neuerSong]);
        onCreated?.(neuerSong);
    };

    return (
        <UpdateDialogue
            fields={songFields}
            initialValues={{ title: initialTitle, composer: '' }}
            onSave={handleAdd}
            title="Neuer Song"
            submitLabel="Song anlegen"
            trigger="primary"
            triggerLabel="Neuer Song"
            triggerIcon={PlusIcon}
        />
    );
}
