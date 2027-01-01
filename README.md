# Workout Tracker (PWA)

Personal workout app for iPhone (UI in English). Läuft im Browser, wird über „Zum Home-Bildschirm" wie eine App installiert und funktioniert offline.

**Funktionen:** Trainingspläne erstellen, Übungen zu Blöcken und Supersätzen gruppieren (in Routinen und im laufenden Training), Trainings mit Gewicht und Wiederholungen tracken, getrennte Sätze für links und rechts mit Assistenz und Notiz pro Satz (One Arm Handstand), Intensität pro Satz im Vergleich zum letzten Training, Notizen pro Übung und Workout, Satzpausen-Timer, Wochenansicht mit Muskel-Übersicht (was trainiert wurde, was fehlt) mit eigenem Wochenziel pro Muskel, Fortschritt pro Übung (geschätztes 1RM, Max. Gewicht, Volumen), Rekorde, Backup als JSON.

**Daten:** werden nur lokal auf dem Gerät gespeichert (IndexedDB). Unter „Mehr → Backup“ regelmäßig exportieren.

**Hosting:** GitHub Pages aus dem `main`-Branch. Kein Build-Schritt, einfache HTML/CSS/JS-Dateien.
Nach Änderungen die `VERSION` in `sw.js` erhöhen, damit das iPhone das Update lädt.
