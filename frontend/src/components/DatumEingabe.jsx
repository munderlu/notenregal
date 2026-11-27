import { useState, useRef, useEffect } from 'react';
import { CalendarIcon } from './Icons';
import { isoZuDeutsch, deutschZuIso } from '../helper/datum';

/*
 * Datumsfeld im deutschen Format (TT.MM.JJJJ) – unabhängig von der Browsersprache.
 * Das native <input type="date"> zeigt sonst z. B. MM/DD/YYYY an.
 * Der Kalender-Knopf öffnet trotzdem die Kalenderauswahl des Browsers.
 *
 * value/onChange arbeiten mit ISO-Strings ('2026-12-05') bzw. '' für „kein Datum“.
 */
export default function DatumEingabe({ id, value, onChange, required }) {
    const [text, setText] = useState(isoZuDeutsch(value));
    const [letzterWert, setLetzterWert] = useState(value);
    const textRef = useRef(null);
    const pickerRef = useRef(null);

    // Gültigkeit immer aus dem aktuellen Text ableiten – egal ob getippt oder im Kalender gewählt
    useEffect(() => {
        const gueltig = text.trim() === '' || deutschZuIso(text) !== null;
        textRef.current.setCustomValidity(
            gueltig ? '' : 'Bitte das Datum als TT.MM.JJJJ eingeben, z. B. 05.12.2026.'
        );
    }, [text]);

    // Wert von außen geändert (z. B. Dialog neu geöffnet) → Text übernehmen
    if (value !== letzterWert) {
        setLetzterWert(value);
        setText(isoZuDeutsch(value));
    }

    const melde = (iso) => {
        setLetzterWert(iso);
        onChange(iso);
    };

    const handleText = (e) => {
        const neu = e.target.value;
        setText(neu);
        const iso = deutschZuIso(neu);
        if (neu.trim() === '') melde('');
        else if (iso) melde(iso);
    };

    // Beim Verlassen schön formatieren: „5.12.26“ → „05.12.2026“
    const handleBlur = () => {
        const iso = deutschZuIso(text);
        if (iso) setText(isoZuDeutsch(iso));
    };

    const oeffneKalender = () => {
        const picker = pickerRef.current;
        try {
            picker.showPicker();
        } catch {
            picker.focus();
            picker.click();
        }
    };

    return (
        <div className="datum-eingabe">
            <input
                ref={textRef}
                type="text"
                id={id}
                inputMode="numeric"
                autoComplete="off"
                placeholder="TT.MM.JJJJ"
                required={required}
                value={text}
                onChange={handleText}
                onBlur={handleBlur}
            />
            <button
                type="button"
                className="btn btn--ghost btn--icon datum-eingabe__knopf"
                onClick={oeffneKalender}
                aria-label="Datum im Kalender wählen"
                title="Kalender"
            >
                <CalendarIcon />
            </button>
            {/* Unsichtbares natives Feld nur für die Kalenderauswahl. Über `form` gehört es
                zu keinem Formular – so prüft der Browser beim Absenden nur das sichtbare Feld. */}
            <input
                ref={pickerRef}
                type="date"
                form="datum-eingabe-ohne-formular"
                className="datum-eingabe__picker"
                tabIndex={-1}
                aria-hidden="true"
                value={deutschZuIso(text) ?? ''}
                onChange={(e) => {
                    setText(isoZuDeutsch(e.target.value));
                    melde(e.target.value);
                }}
            />
        </div>
    );
}
