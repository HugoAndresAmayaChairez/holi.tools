import { AGENTS, DROP_TURN, LIVE } from "../../flags";
import type { Policy } from "../types";

/** Keep this in step with what the tools really do. */
export const privacy: Policy = {
  title: "Deine Dateien bleiben bei dir",
  lead: LIVE
    ? "Die Werkzeuge arbeiten in deinem Browser. Wir speichern nur, was du online stellen willst: änderbare Codes und Seiten."
    : "Die Werkzeuge arbeiten in deinem Browser. Deine Fotos, Dokumente, Chats und Codes werden nicht zu Holi hochgeladen.",
  parts: [
    ["Was mit deinen Dateien passiert", "Wenn du eine Datei öffnest, liest dein Browser sie im Arbeitsspeicher und dein eigenes Gerät macht die Arbeit. Das Ergebnis geht direkt in deine Downloads. Hintergrund entfernen, Gesichter suchen und Text aus einer Seite lesen funktionieren genauso: Das Werkzeug wird in deinen Browser geladen und die Datei bleibt auf deinem Gerät. Wir erhalten nie die Datei, ihren Namen oder ihren Inhalt." + (LIVE ? " Eine Ausnahme ist das Logo eines änderbaren Codes oder das Foto einer Seite: Dieses Bild wird verkleinert auf unserem Server gespeichert." : "")],
    ["Was in diesem Browser bleibt", "Die Codes, die du speicherst, der letzte Code und die letzte Liste, an denen du gearbeitet hast, deine Aufnahmen von Bildschirm, Kamera und Stimme, bis du sie löschst, die letzten zwölf transkribierten Texte, die Lebensläufe, die du schreibst, mit Foto, bis du sie löschst, deine letzten Listen für Namensschilder und Etiketten mit ihrem Design, deine Einstellungen und, nur wenn du es willst, deine Unterschriften für PDFs. Eine Datei, die du auf der Startseite wählst, wartet hier, bis das Werkzeug sie öffnet, und wird dann gelöscht. Bei einem großen Archiv wartet das Entpackte im privaten Speicher dieses Browsers und wird gelöscht, wenn du ZIP nach dem Schließen dieses Tabs das nächste Mal benutzt. Passwörter deiner Archive werden nie gespeichert. Wenn du ein WLAN-Passwort in einen Code schreibst, bleibt es ebenfalls dort. Lösche an einem gemeinsam genutzten Computer deine Codes, Aufnahmen und Dokumente oder die Websitedaten, bevor du gehst."],
    ["Was der Server sehen kann", "Cloudflare liefert die Seiten aus. Wie bei jeder Website kann es deine IP-Adresse, die Uhrzeit, die aufgerufene Seite und technische Angaben deines Browsers sehen. Es kann auch sehen, welche Teile eines Werkzeugs dein Browser lädt, zum Beispiel das deutsche oder englische Lesewerkzeug von Scannen und Vergleichen, das Werkzeug zum Entfernen des Hintergrunds von Personen oder Objekten in Bild oder das Sprachwerkzeug in Transkribieren. Das gibt eine Vorstellung davon, was du benutzt, enthält aber nie deine Fotos, deine Dokumente oder das Ergebnis."],
    ["Kamera, Mikrofon und Bildschirm", "Sie gehen nur an, wenn du es willst: die Kamera, um einen Code zu lesen, eine Seite zu scannen oder dich aufzunehmen, und das Mikrofon, um deine Stimme aufzunehmen. Beim Lesen von Codes wird nichts gespeichert, und gescannte Seiten bleiben im Arbeitsspeicher, bis du den Tab schließt. Deine Aufnahmen entstehen auf deinem Gerät, werden dort bearbeitet und erreichen uns nie. Die Schaltfläche Foto aufnehmen öffnet die Kamera deines Handys und gibt das Foto nur an diese Seite."],
    ...(LIVE
      ? [
          ["Änderbare Codes und Seiten", "Wenn du einen änderbaren Code speicherst oder eine Seite veröffentlichst, speichert unser Server bei Cloudflare das Ziel oder den Inhalt der Seite, ihr Design, ihren Namen und Ordner, deine Zeitzone und ihre Regeln. Wer den Code oder den Link hat, kann das Ziel und die Seite sehen. Feste Codes bleiben in deinem Browser."],
          ["Dein Schlüssel", "Du bearbeitest deine Codes mit einem geheimen Schlüssel, der in deinem Browser entsteht, ohne Konto und ohne E-Mail. Er wird in diesem Browser gespeichert, und unser Server hat nur seinen Fingerabdruck. Deshalb können wir ihn nicht wiederherstellen. Wenn du ihn änderst oder mit einem anderen zusammenlegst, behalten wir den Fingerabdruck des alten, damit er nicht mehr gilt."],
          ["Wenn jemand einen änderbaren Code öffnet", "Wir erhöhen eine Summe pro Tag, Land und Geräteart um eins. Wir speichern weder die IP-Adresse noch etwas, das den Besuch identifiziert. Gegen Betrug fragen wir den Sicherheitsdienst von Cloudflare, ob die Domain deines Links gefährlich ist. Wenn jemand einen Code meldet, speichern wir, was er schreibt."],
          ["Löschen", "Wenn du einen änderbaren Code oder eine Seite löschst, löschen wir Inhalt und Summen. Wir behalten nur die kurze Adresse, damit sie nie jemand anderes bekommt, und eingegangene Meldungen. Cloudflare kann bis zu 30 Tage eine Sicherung haben."],
        ]
      : []),
    ...(AGENTS
      ? [["Wenn du einen Assistenten verbindest", "Nur wenn du es erlaubst, kann ein Assistent wie Claude oder ChatGPT deine änderbaren Codes, deine Seiten und ihre Aufrufzahlen sehen und sie erstellen oder ändern. Was er liest, geht an das Unternehmen, das ihn betreibt, mit eigenen Datenschutzregeln. Unser Server leitet die Anfragen weiter und speichert das Gespräch nicht. Der Assistent bekommt eine versiegelte Erlaubnis, nicht deinen Schlüssel. Um sie zurückzunehmen, trenne Holi im Assistenten oder ändere deinen Schlüssel in Meine Codes."]]
      : []),
    ["Räume in Holi Drop", "Chat, Dateien, Notizen und geteilte Bildschirme gehen verschlüsselt von einem Gerät zum anderen. Ein Server von Cloudflare bringt die Geräte zusammen: Er sieht den Code des Raums, ihre IP-Adressen und die Uhrzeit, aber nicht Passwort, Namen oder Inhalt. " +
      (DROP_TURN
        ? "Wenn es keinen direkten Weg gibt oder du deine IP verbergen willst, leitet ein Server von Cloudflare die Daten verschlüsselt weiter, ohne sie lesen zu können. Wenn du sie nicht verbirgst, können auch die Personen im Raum deine IP-Adresse sehen. Lade also nur Leute ein, die du kennst."
        : "Auch die Personen im Raum können deine IP-Adresse sehen. Lade also nur Leute ein, die du kennst.") +
      " Wenn du gehst oder die Seite schließt, ist nicht mehr verfügbar, was du geteilt hast."],
    ["Links zu anderen Websites", "Karte, Spenden und Meldungen öffnen sich nur, wenn du darauf tippst. Der Link zur Karte enthält die Koordinaten aus deiner Datei, OpenStreetMap erhält sie also, wenn du ihn öffnest. Wenn du einen Link aus einem Code öffnest, sieht diese Website deinen Besuch."],
    ["Konten, Werbung und Tracking", "Es gibt keine Konten, keine Werbung, keine Analyse und keine Tracking-Cookies."],
  ],
  ask: "Eine Frage, oder passt etwas nicht? ",
  report: "Sag es uns hier",
  note: "Meldungen auf GitHub sind öffentlich, schreib also keine privaten Daten hinein.",
  licenses: "Open-Source-Lizenzen",
};
