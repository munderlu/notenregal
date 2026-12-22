import { useContext, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AppContext } from "./AppContext";
import { addSetlist, isRetryableRequestFailure } from "../helper/api";
import { kalenderblatt, heuteIso, formatDatum } from "../helper/datum";
import UpdateDialogue from "./UpdateDialogue";
import SearchField from "./SearchField";
import { PlusIcon } from "./Icons";
import { queueSetlistCreate } from "../helper/offlineQueue";

export const setlistFields = [
    { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'z. B. Sommerkonzert' },
    { name: 'datum', label: 'Datum', type: 'datum', required: false },
];

// Übersicht: kommende Auftritte zuerst (nächster oben), dann ohne Datum, dann vergangene
export default function Setlisten() {
    const { setlisten, setSetlisten, error } = useContext(AppContext);
    const [searchTerm, setSearchTerm] = useState('');
    const navigate = useNavigate();

    const search = searchTerm.trim().toLowerCase();
    const gefiltert = setlisten.filter(s => s.name.toLowerCase().includes(search));
    const heute = heuteIso();

    const gruppen = [
        {
            titel: 'Kommende',
            liste: gefiltert.filter(s => s.datum && s.datum >= heute)
                .sort((a, b) => a.datum.localeCompare(b.datum)),
        },
        {
            titel: 'Ohne Datum',
            liste: gefiltert.filter(s => !s.datum)
                .sort((a, b) => a.name.localeCompare(b.name, 'de')),
        },
        {
            titel: 'Vergangene',
            liste: gefiltert.filter(s => s.datum && s.datum < heute)
                .sort((a, b) => b.datum.localeCompare(a.datum)),
        },
    ].filter(g => g.liste.length > 0);

    const handleAdd = async ({ name, datum }) => {
        const values = { name: name.trim(), datum: datum || null };
        const requestId = crypto.randomUUID();
        let neu;
        try {
            neu = await addSetlist(values, requestId);
        } catch (error) {
            if (!isRetryableRequestFailure(error)) throw error;
            neu = await queueSetlistCreate(values, requestId);
        }

        setSetlisten(prev => [...prev.filter(item => item.setlist_id !== neu.setlist_id), neu]);
        navigate(`/setlisten/${neu.setlist_id}`);
    };

    return (
        <div className="Setlisten page-stack">
            <div className="page-head">
                <h1 className="page-title">Setlisten</h1>
                <p className="page-count">{setlisten.length === 1 ? '1 Setlist' : `${setlisten.length} Setlisten`}</p>
            </div>

            <div className="toolbar">
                <SearchField
                    value={searchTerm}
                    onChange={setSearchTerm}
                    placeholder="Setlist suchen"
                    label="Setlisten durchsuchen"
                />
                <UpdateDialogue
                    fields={setlistFields}
                    initialValues={{ name: searchTerm.trim(), datum: '' }}
                    onSave={handleAdd}
                    title="Neue Setlist"
                    submitLabel="Setlist anlegen"
                    trigger="primary"
                    triggerLabel="Neue Setlist"
                    triggerIcon={PlusIcon}
                />
            </div>

            {error && <p className="alert" role="alert">{error}</p>}

            {gruppen.map(gruppe => (
                <section key={gruppe.titel} className="setlisten__gruppe">
                    <h2 className="section-title">{gruppe.titel}</h2>
                    <ul className="setlisten">
                        {gruppe.liste.map(s => (
                            <li key={s.setlist_id}>
                                <SetlistZeile setlist={s} vergangen={gruppe.titel === 'Vergangene'} />
                            </li>
                        ))}
                    </ul>
                </section>
            ))}

            {gruppen.length === 0 && (
                <p className="leer">
                    {search
                        ? `Keine Setlist heißt „${searchTerm.trim()}“.`
                        : 'Noch keine Setlisten. Lege mit „Neue Setlist“ die erste an, z. B. für die nächste Probe.'}
                </p>
            )}
        </div>
    );
}

function SetlistZeile({ setlist, vergangen }) {
    const blatt = setlist.datum && kalenderblatt(setlist.datum);
    const anzahl = setlist.anzahl ?? 0;

    return (
        <Link
            to={`/setlisten/${setlist.setlist_id}`}
            className={`setlisten__eintrag${vergangen ? ' setlisten__eintrag--vergangen' : ''}`}
        >
            <span className={`kalender${blatt ? '' : ' kalender--leer'}`} aria-hidden="true">
                {blatt ? (
                    <>
                        <span className="kalender__monat">{blatt.monat}</span>
                        <span className="kalender__tag">{blatt.tag}</span>
                    </>
                ) : '–'}
            </span>
            <span className="setlisten__text">
                <span className="setlisten__name">{setlist.name}</span>
                <span className="setlisten__meta">
                    {blatt && `${formatDatum(setlist.datum)} · `}
                    {anzahl === 1 ? '1 Stück' : `${anzahl} Stücke`}
                </span>
            </span>
        </Link>
    );
}
