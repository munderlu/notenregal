# Anleitungen zum Selberbauen

Diese Anleitungen erklären die **Theorie** hinter zwei Features und geben dir einen Fahrplan.
Sie enthalten bewusst keine fertige Lösung – nur kleine Skizzen dort, wo ein Konzept ohne
Code schwer zu verstehen ist. Programmieren sollst du selbst. 🙂

| Nr. | Feature | Anforderung | Datei |
| --- | --- | --- | --- |
| 1 | Notizen über PDFs (ein-/ausblenden, Export mit/ohne) | F08 | [01-notizen.md](01-notizen.md) |
| 2 | Sicherheit: Login, nur authentifizierte Nutzer | F05, NFA Sicherheit | [02-sicherheit.md](02-sicherheit.md) |
| 3 | Walk-through: Viewer, Seitenbilder, Setlisten, Vollbild (Commits `3a6ef8c`, `6a5d311`) | – | [03-walkthrough-viewer-und-setlisten.md](03-walkthrough-viewer-und-setlisten.md) |

**Empfohlene Reihenfolge:** erst Sicherheit, dann Notizen. Sobald es einen Login gibt,
müssen alle neuen Routen (also auch die Notiz-Routen) ohnehin geschützt sein – dann baust
du sie gleich richtig, statt sie später nachzurüsten.

Jede Anleitung endet mit einer Checkliste und typischen Stolpersteinen.
Hake die Punkte ab, wenn du sie erledigt hast.
