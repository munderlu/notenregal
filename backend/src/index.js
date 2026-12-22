// backend/src/index.js
import 'dotenv/config';
import { app } from "./app.js";
import { getDb } from "./db/index.js";
import { abgelaufeneSitzungenLoeschen } from "./auth.js";
import { pruefeWerkzeuge, vorbereiten, aufraeumen } from "./seiten.js";

const port = process.env.PORT || 3000;

abgelaufeneSitzungenLoeschen();

app.listen(port, () => {
    console.log(`Notenregal-Backend läuft auf http://localhost:${port}`);
    seitenbilderVorbereiten();
});

// Seitenbilder für alle vorhandenen Noten im Hintergrund erzeugen, damit der Viewer
// sofort fertige Bilder bekommt. Bereits vorhandene Bilder werden übersprungen.
async function seitenbilderVorbereiten() {
    const ids = getDb().prepare("SELECT noten_id FROM Noten WHERE upload_state = 'ready'").all().map(n => n.noten_id);
    await aufraeumen(ids);
    const fehlend = await pruefeWerkzeuge();
    if (fehlend.length > 0) {
        console.warn(
            `⚠ Für die Notenanzeige fehlen: ${fehlend.join(', ')}. ` +
            'Bitte ghostscript und poppler-utils installieren.'
        );
        return;
    }
    // Erst die ersten Seiten aller Noten, damit jedes Stück schnell startet – dann den Rest
    for (const bis of [2, Infinity]) {
        for (const id of ids) {
            await vorbereiten(id, bis).catch(err =>
                console.error(`Seitenbilder für Noten ${id} fehlgeschlagen:`, err.message)
            );
        }
    }
}
