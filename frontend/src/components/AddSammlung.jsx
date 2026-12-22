import { useContext } from "react";
import { AppContext } from "./AppContext";
import { addSammlung, isRetryableRequestFailure } from "../helper/api";
import UpdateDialogue from "./UpdateDialogue";
import { PlusIcon } from "./Icons";
import { sammlungFields } from "./SammlungenList";
import { queueCollectionCreate } from "../helper/offlineQueue";

// „Neue Sammlung“-Button mit Dialog. Ein Suchbegriff wird als Name vorausgefüllt.
export default function AddSammlung({ initialName = '', onCreated }) {
    const { setSammlungen } = useContext(AppContext);

    const handleAdd = async ({ name }) => {
        const values = { name: name.trim() };
        const requestId = crypto.randomUUID();
        let neueSammlung;
        try {
            neueSammlung = await addSammlung(values, requestId);
        } catch (error) {
            if (!isRetryableRequestFailure(error)) throw error;
            neueSammlung = await queueCollectionCreate(values, requestId);
        }

        setSammlungen(prev => [...prev.filter(item => item.sammlung_id !== neueSammlung.sammlung_id), neueSammlung]);
        onCreated?.(neueSammlung);
    };

    return (
        <UpdateDialogue
            fields={sammlungFields}
            initialValues={{ name: initialName }}
            onSave={handleAdd}
            title="Neue Sammlung"
            submitLabel="Sammlung anlegen"
            trigger="primary"
            triggerLabel="Neue Sammlung"
            triggerIcon={PlusIcon}
        />
    );
}
