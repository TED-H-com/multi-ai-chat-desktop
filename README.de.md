# Multi-AI Chat Desktop

[English](./README.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · **Deutsch**

Stelle deine Frage einmal, und vier KI-Dienste – jeweils mit deinem eigenen Konto angemeldet – antworten, prüfen, hinterfragen und verfeinern die Ergebnisse der anderen. **ChatGPT, Claude, Gemini und Grok bilden die Standardauswahl; Meta AI ist eine experimentelle fünfte Option, die du in den „Einstellungen“ einwechseln kannst.** Multi-AI Chat Desktop ist eine Workflow-App auf Basis von Tauri 2, nicht einfach vier nebeneinander gelegte Chatfenster.

[**Offizielle Website besuchen →**](https://ted-h-com.github.io/multi-ai-chat-desktop/?lang=de) · [v1.9.9 herunterladen](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) · [Alle Versionen](https://github.com/TED-H-com/multi-ai-chat-desktop/releases) · MIT · keine API-Schlüssel · keine Nutzungsanalyse

> Die App automatisiert Anbieter-Webseiten, die du ohnehin nutzt. Ändert ein Anbieter seine Seite, kann die Automatisierung ausfallen, bis ein Adapter-Update oder eine neue App-Version erscheint; zudem kann die automatisierte Nutzung den Bedingungen des jeweiligen Anbieters unterliegen. Verwende nur Konten und Inhalte, zu deren Nutzung du berechtigt bist. Die App umgeht niemals Anmelde-, Abonnement-, Alters-, Ratenlimit- oder Sicherheitsprüfungen.

> **Projektstatus:** Der Funktionsumfang ist eingefroren: sechs Presets, fünf Workflow-Modi, Snapshot- und Wiederholungswerkzeuge sowie das optionale Design „AI-Sister Gedenkausgabe“. v1.9.9 aktualisiert die Antworterfassung für aktuelle Seiten von ChatGPT und Claude (auf simulierten Seiten getestet, noch nicht mit angemeldeten Konten), korrigiert „Stopp“ und Zeitüberschreitungen, schützt den gespeicherten Verlauf und verschärft Adapter-Updates. **Unter Linux legt v1.9.9 Anbieterseiten über das App-Fenster; siehe [Linux](#linux).**

## Installation

Lade die aktuelle Version von der [**Release-Seite für v1.9.9**](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) herunter.

| Plattform | Datei | Hinweise |
|---|---|---|
| **Windows 10/11 x64** | `Multi-AI.Chat.Desktop_1.9.9_x64-setup.exe` (Installationsprogramm) oder `Multi-AI-Chat-Desktop-1.9.9-windows-portable.zip` | Die Dateien sind nicht code-signiert, daher kann SmartScreen warnen. Das Installationsprogramm lädt WebView2 nach, falls es fehlt. Das portable ZIP setzt ein bereits installiertes WebView2 voraus; entpacke das gesamte Archiv und behalte die Datei `PORTABLE` neben dem Programm. |
| **macOS Apple Silicon** | `Multi-AI.Chat.Desktop_1.9.9_aarch64.dmg` | Ad-hoc-signiert, nicht von Apple notarisiert. Es gibt keinen Intel-Build. Siehe [macOS](#macos). |
| **Linux x86_64** | `Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage` | Erfordert Ubuntu 24.04, Debian 13 oder neuer (glibc 2.38 oder höher); Debian 12 und Ubuntu 22.04 sind zu alt. Siehe [Linux](#linux). |

Öffne jeden Anbieterbereich einmal und melde dich direkt auf der Seite des Anbieters an. Multi-AI Chat Desktop fragt niemals nach deinem Passwort. Schließe für das experimentelle Meta AI die Anmeldung innerhalb des Meta-Bereichs mit einer der von Meta angebotenen Methoden ab; eine Anmeldung in einem anderen Browser wird nicht in die App übernommen.

### macOS

1. Entferne eine eventuell vorhandene alte Kopie von `v1.0.0`. Öffne das DMG und ziehe die App nach **Programme**.
2. Versuche einmal, die App zu öffnen. macOS blockiert sie.
3. Öffne innerhalb von etwa einer Stunde **Systemeinstellungen → Datenschutz & Sicherheit**, scrolle zu **Sicherheit**, wähle **Dennoch öffnen** und bestätige.

Dank der Ad-hoc-Signatur kann macOS prüfen, dass die App nicht verändert wurde; das verhindert die falsche Meldung „App ist beschädigt“, die in `v1.0.0` auftrat. Nur eine Developer-ID-Signatur samt Apple-Notarisierung würde diesen Schritt überflüssig machen. Verwaltete Macs lassen dies möglicherweise nicht zu.

### Linux

1. Mache die Datei ausführbar und starte sie:

   ```sh
   chmod +x Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ```

2. Schließt sich die App sofort wieder oder bleibt ihr Fenster leer (beobachtet unter Ubuntu 26.04), starte sie mit vorab geladener Wayland-Client-Bibliothek deines Systems (das gilt auch dann, wenn deine Desktop-Umgebung kein Wayland nutzt). Das AppImage bringt eine ältere Kopie dieser Bibliothek mit, als neuere Mesa-Grafiktreiber benötigen.

   ```sh
   LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ```

   Der obige Pfad gilt für Ubuntu und Debian. Fedora verwendet `/usr/lib64/libwayland-client.so.0` und Arch verwendet `/usr/lib/libwayland-client.so.0`; `ldconfig -p | grep libwayland-client` zeigt den Pfad auf deinem System.

**Bekanntes Problem in v1.9.9 und v1.9.8:** Anbieterseiten werden nicht innerhalb ihrer Bereiche platziert. Jede Seite füllt als Streifen die gesamte Fensterbreite aus, und zusammen verdecken sie den Großteil der App einschließlich des Eingabefelds, sodass die App unter Linux nicht normal genutzt werden kann, sobald ein Anbieter geöffnet ist. Die Korrektur ist in [#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159) zusammengeführt und erscheint in der nächsten Version. Windows und macOS sind nicht betroffen.

### Updates

- **App-Updates erfolgen manuell.** Installierte Versionen können über **Einstellungen → Nach Updates suchen** bei GitHub nachsehen und die Downloadseite öffnen. Der portable Windows-Build blendet diese Prüfung aus; lade neue Versionen über [GitHub Releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/latest) herunter. Die App lädt oder installiert niemals selbstständig eine neue Version.
- **Adapter-Updates erfolgen automatisch.** Adapter sind kleine JSON-Dateien, die der App mitteilen, wie sie mit der Seite des jeweiligen Anbieters arbeiten soll. Die App sucht beim Start und alle sechs Stunden nach neueren Versionen; siehe [Datenschutz und Sicherheit](#datenschutz-und-sicherheit).
- Wenn du eine neue Version über eine ältere installierst, sollten deine Einstellungen, Anmeldungen und gespeicherten Unterhaltungen erhalten bleiben, weil sie in deinem Benutzerprofil liegen und nicht neben dem Programm. Für v1.9.9 wurde nach einem Upgrade nur die Einstellungsdatei geprüft (unter Linux). Fordert ein Anbieter eine erneute Anmeldung, melde dich in seinem Bereich an.

## Neuerungen in v1.9.9

- **Antworten von aktuellen ChatGPT- und Claude-Seiten.** Die App liest Antworten nun im aktuellen Seitenlayout von ChatGPT, und Claude-Adapter v6 liest Claudes Transkript-Layout. Die zusätzliche Sicherheitsprüfung von ChatGPT während der Anmeldung bleibt jetzt im Bereich. Diese Änderungen wurden mit simulierten Seiten und automatisierten Tests geprüft, noch nicht mit angemeldeten Konten.
- **Teilantworten bleiben erhalten.** Nach „Stopp“ oder einer Zeitüberschreitung behält das Transkript die Teilantwort und kennzeichnet sie. Noch wartende Antworten dieser Runde werden verworfen, bevor die nächste Runde beginnt.
- **Gespeicherter Verlauf wird geschützt.** Ist der lokale Speicher der App voll, werden zuerst die ältesten gespeicherten Unterhaltungen entfernt. Die Unterhaltung, an der du gerade arbeitest, wird niemals entfernt; passt sie dennoch nicht hinein, werden ihre neuesten Änderungen nicht gespeichert und die App fordert dich zum Exportieren auf. Unlesbarer gespeicherter Verlauf wird bei ausreichendem Platz zuerst beiseite kopiert, und eine unlesbare Einstellungsdatei bleibt vor dem Ersetzen in der Regel als `settings.json.unreadable-1` erhalten.
- **Strengere Adapter-Updates.** Adapter-Updates werden ausschließlich von der in den „Einstellungen“ hinterlegten HTTPS-Quelle geladen, sind auf je 64 KiB begrenzt und können einer Anbieterseite nicht erlauben, Websites zu öffnen, die die App nicht ohnehin zulässt. Ein Wechsel zu einer anderen Quelle verwirft die von der alten Quelle zwischengespeicherten Adapter.
- **Schneller bei langen Unterhaltungen.** Zeichnet eine Anbieterseite viele frühere Antworten auf einmal neu, prüft die App sie deutlich schneller auf eine neue Antwort: etwa 20-mal schneller als v1.9.8 nach dem Neuzeichnen von 100 Antworten und etwa 80-mal schneller bei einer Claude-Seite, die 200 Antworten neu zeichnet (Headless-Chromium auf einem ausgelasteten Rechner, Median aus neun Durchläufen: 29,9 → 1,4 ms und 168,7 → 2,0 ms). Die Antwortzeit des Anbieters ist darin nicht enthalten.

Installiere v1.9.9, um diese Korrekturen zu erhalten. Frühere installierte Versionen, die die Standard-Adapterquelle nutzen, können Claude-Adapter v6 ebenfalls über ihre automatische Adapter-Aktualisierung herunterladen (bestätigt nur mit dem Linux-AppImage von v1.9.8), doch einige Claude-Layouts werden nur von der App in Version v1.9.9 vollständig gelesen. Für v1.9.9 wurde auf keiner Plattform eine angemeldete Anbietersitzung getestet, und unter Windows sowie auf Apple Silicon liefen keine manuellen Tests.

[Release Notes zu v1.9.9](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)

## Frühere Versionen

- **v1.9.8** behält eine gültige ChatGPT-Antwort, wenn die zugehörige Nutzernachricht nicht gefunden wird, ergänzt Claude-Adapter v5 und verhindert, dass verspätete Bestätigungen aus einer älteren Runde die nächste beeinflussen. [Release Notes](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8)
- **v1.9.6** erkennt das Chat/Work-Layout von ChatGPT sowie dessen neueres Eingabefeld und zeigt bei abgemeldetem Grok „Anmelden“ an. [Release Notes](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.6)

Alle Versionen sind auf der [Releases-Seite](https://github.com/TED-H-com/multi-ai-chat-desktop/releases) aufgeführt.

## Desktop oder Browser-Erweiterung?

| | **Desktop (dieses Repository)** | [**Browser-Erweiterung**](https://ted-h-com.github.io/multi-ai-chat/?lang=de) |
|---|---|---|
| Am besten für | Vollständige geführte Workflows, eine fokussierte Live-Ansicht der Anbieter, lokale Sitzungen, Snapshots und Wiederholung sowie lokale Textdateien | Schlanke Nutzung direkt in Chrome mit deinen vorhandenen Anbieter-Tabs |
| Laufzeit | Tauri-App; jeder Anbieter hat unter Windows und Linux ein eigenes lokales WebView-Profil (ein gemeinsamer App-Datenspeicher unter macOS) | Chrome-Seitenleiste plus normale Browser-Tabs |
| Installation | Release für Windows, Apple-Silicon-macOS oder Linux | [Chrome Web Store](https://chromewebstore.google.com/detail/multi-ai-chat/nomhpmmhkmolkmpkjfeainjoifkipdah) |
| Gemeinsamer Kern | Keine API-Schlüssel, echte angemeldete Anbieterseiten und Zusammenarbeit mehrerer Anbieter | Keine API-Schlüssel, echte angemeldete Anbieterseiten und Zusammenarbeit mehrerer Anbieter |

Wähle Desktop, wenn du einen eigenen Arbeitsbereich und den vollständigen lokalen Workflow-Werkzeugsatz möchtest. Wähle die Erweiterung, wenn du lieber vollständig in Chrome bleibst.

## Was die Desktop-Ausgabe enthält

- **Eine Frage, abgestimmte Antworten.** Sende parallel an ausgewählte Anbieter oder lasse einen strukturierten Workflow Ergebnisse zwischen zugewiesenen Rollen weitergeben.
- **Hintergrundautomatisierung.** Anbieterbereiche arbeiten weiter, auch wenn sie nicht sichtbar sind. In strukturierten Workflows wird ein Senden, das eine Anbieterseite nicht angenommen hat, einmal wiederholt; dauerhafte Fehler werden klar angezeigt.
- **Unterhaltungszentrierter Arbeitsbereich.** Das Transkript lässt sich über das gesamte Fenster ausklappen. Beim Scrollen markiert ein kleiner blauer Punkt den passenden Anbieter-Chip (sein Tooltip enthält **Wird gerade gelesen**), und die Auswahl eines Chips zeigt die Live-Seite dieses Anbieters.
- **Sechs Presets, fünf Modi.** Parallele Antworten (Frei), Debatte, Beratung, Programmieren, Diskussionsrunde sowie das auf derselben Workflow-Laufzeit aufbauende Preset Brainstorming.
- **Konfigurierbare Rollen.** Standardmäßig übernimmt jeder der Dienste ChatGPT, Claude, Gemini und Grok eine von vier Rollen. Nacheinander laufende Rollen dürfen einen Anbieter wiederverwenden; parallel laufende Rollen müssen unterschiedliche Anbieter nutzen.
- **Optionales Meta AI.** In den „Einstellungen“ lässt sich Meta AI gegen einen Standardanbieter einwechseln. Gespeicherte Anmeldungen bleiben erhalten, und Workflow-Rollen sowie Ziele im Modus Frei werden an die vier aktiven Anbieter angepasst.
- **Lokale Unterhaltungen.** Beginne eine neue Unterhaltung oder öffne eine von bis zu 30 gespeicherten erneut. Sind 30 gespeichert, entfernt eine neue Unterhaltung die älteste. Eine Anschlussfrage in einer wieder geöffneten Unterhaltung enthält nur eine begrenzte Menge an Kontext aus genau dieser Unterhaltung.
- **Gut lesbare Ausgabe.** Die Markdown-Darstellung unterstützt Überschriften, verschachtelte Listen, Links, Zitate, Codeblöcke und scrollbare Tabellen und behält den TeX-Quelltext von Formeln bei, sofern die Anbieterseite ihn bereitstellt. Auch reine Bildantworten von ChatGPT werden regulär abgeschlossen.
- **Laufprotokolle und Wiederholung.** Der letzte Lauf lässt sich wiederholen, bis du die App schließt. Aktiviere unter **Einstellungen → Datenschutz und Verlauf** die Option **Dauerhafte Snapshots**, um Läufe auf einer von vier Datenschutzstufen (**Schwärzungsstufe für Snapshots**) auf der Festplatte zu sichern und später erneut auszuführen. Markdown-Export, Anbieterdiagnose und ein Ereignisprotokoll im Arbeitsspeicher für bis zu 2.000 Ereignisse stehen ebenfalls bereit.
- **Getrennte Oberflächen- und Antwortsprache.** Die Oberfläche unterstützt Englisch, Traditionelles Chinesisch, Japanisch und Deutsch. Auf „Automatisch“ bittet die App die Anbieter, in der von dir gewünschten Sprache zu antworten, andernfalls in der Sprache deiner Frage und Unterhaltung, mit der Oberflächensprache als Rückfalloption.
- **AI-Sister Gedenkausgabe.** Das optionale Charakter-Design (vier Standardporträts plus Meta AI) gestaltet ausschließlich die Oberflächen der App selbst und verändert niemals Anbieterseiten.
- **Agentenfähiger Start aus dem Quellcode.** Repository-Skills für Codex und Claude Code können Voraussetzungen prüfen und die App direkt aus dem Quellcode starten, ohne ein Installationsprogramm zu bauen.

## Workflows

| Preset | Ablauf | Geeignet für |
|---|---|---|
| **Parallele Antworten** (**Frei**) | Ausgewählte Anbieter antworten parallel | Schnelle Vergleiche und Bild-Prompts |
| **Debatte** | Pro-Argument → Gegenargument → Beurteilung → Synthese | Entscheidungen oder Argumente einem Stresstest unterziehen |
| **Beratung** | Zwei unabhängige Antworten → Prüfung → Endantwort | Recherche und Zweitmeinungen |
| **Programmieren** | Spezifikation schreiben → Spezifikation prüfen → v1 erstellen → Code-Review → Testanalyse → Auf v2 überarbeiten → Abnahmeprüfung → Letzte Überarbeitung | Strukturierte Softwareplanung und -prüfung |
| **Diskussionsrunde** | 5 Runden × 4 Sitze = 20 Beiträge | Langsame, kontroverse Annäherung bei schwierigen Fragen |
| **Brainstorming** | 12 Runden × 4 wechselnde Sitze = 48 Beiträge über fünf Phasen | Ideenfindung mit vollem Kontext, ein ausgewogenes Portfolio und konkrete Experimente |

Bevor ein strukturierter Workflow startet, prüft die App jeden benötigten Anbieter. Ist einer nicht verfügbar, nennt die App ihn beim Namen und bietet an, ihn zum Anmelden zu öffnen (oder die „Einstellungen“, falls eine Rolle auf den Anbieter in Reserve verweist) oder in den Modus Frei zu wechseln. Sie setzt niemals stillschweigend einen anderen Anbieter ein. Überschreitet ein Schritt das Zeitlimit, pausiert jeder strukturierte Workflow und fragt dich, ob du „Erneut versuchen“, „Überspringen“ oder „Abbrechen“ möchtest. Meldet eine Anbieterseite einen Fehler, halten Standard-Workflows an, während Brainstorming mit denselben drei Auswahlmöglichkeiten pausiert.

Brainstorming dauert lange. Mit den Standardrollen müssen alle vier Anbieter angemeldet sein, und die App veranschlagt **45 bis 90 Minuten** pro Durchlauf.

Wenn ein Workflow beendet ist, tippe einfach unten im Eingabefeld weiter, um dieselbe Unterhaltung fortzusetzen. **Neue Unterhaltung** speichert die aktuelle Unterhaltung in der Liste, startet eine leere Unterhaltung im Modus Frei und öffnet auf jeder geöffneten Anbieterseite einen neuen Chat, sobald du diesem Anbieter das nächste Mal etwas sendest. Auf der Website des Anbieters wird dabei nichts gelöscht und du wirst auch nicht abgemeldet.

## Datenschutz und Sicherheit

- Keine API-Schlüssel, kein Multi-AI-Chat-Konto, keine Telemetrie, keine Nutzungsanalyse und kein Backend-Server für Unterhaltungen.
- Deine Prompts gehen an die Anbieterseiten, die du auswählst, und diese Dienste verarbeiten sie gemäß ihren eigenen Richtlinien. Neben deiner Frage kann ein Prompt Text aus von dir eingefügten Dateien, frühere Antworten anderer Anbieter im Workflow, die Workflow- und Antwortsprach-Anweisungen der App sowie – nach dem erneuten Öffnen einer gespeicherten Unterhaltung – bis zu 16 ihrer letzten Nachrichten (höchstens 12.000 Zeichen) enthalten.
- Entfernte Anbieterseiten gelten als nicht vertrauenswürdig und erhalten **null Tauri-Berechtigungen**. Nur der mitgelieferte Steuerbereich der App kann App-Befehle aufrufen.
- **Adapter-Updates erfolgen automatisch.** Beim Start und alle sechs Stunden prüft die App die in den „Einstellungen“ festgelegte HTTPS-Quelle (standardmäßig den Ordner `adapters/` im Branch `main` dieses Repositorys). Adapter bestehen aus reinem Daten-JSON, das die App vor der Verwendung prüft. Jede Datei ist auf 64 KiB begrenzt, Weiterleitungen werden abgelehnt, und ein Adapter kann die mit der App ausgelieferten Anbieter-, Login- oder Anmeldeadressen nicht erweitern. Bei den regelmäßigen Prüfungen ersetzt nur eine höhere Adapterversion die aktuelle; wenn du die Quelle in den „Einstellungen“ änderst, kann auch dieselbe oder eine ältere Version übernommen werden.
- Unterhaltungen werden automatisch im lokalen Speicher der App gesichert. Workflow-Snapshots werden nur dann auf die Festplatte geschrieben, wenn du sie einschaltest, und zwar auf einer von vier Datenschutzstufen: `metadata-only`, `hashes`, `prompt-text` oder `full-local`. `prompt-text` speichert deine Prompts in lesbarer Form, und `full-local` speichert zusätzlich die Antworten. Eine kleine Wiederherstellungsdatei speichert den Fortschritt des Workflows und einen Hash-Wert der Frage, nicht deren Text. Nichts wird automatisch hochgeladen oder geteilt.
- Debug-Pakete, Kopien des Ereignisprotokolls, Markdown-Exporte und Problemberichte werden nur erstellt, wenn du sie ausdrücklich auswählst. Adapterdiagnosen lassen Seitentext, Eingabewerte, Cookies, Speicherinhalte, URL-Abfrageparameter und -Fragmente weg.

### Wo Daten gespeichert werden

| | Windows | macOS | Linux |
|---|---|---|---|
| App-Datenordner | `%APPDATA%\com.tedh.multiaichat\` | `~/Library/Application Support/com.tedh.multiaichat/` | `~/.local/share/com.tedh.multiaichat/` |
| Anbieter-Anmeldungen und Cookies | Ein eigenes WebView-Profil pro Anbieter unter `webviews\<provider>\` im App-Datenordner | Ein gemeinsamer WebKit-Datenspeicher für alle Anbieterbereiche, getrennt von Safari | Ein eigenes WebView-Profil pro Anbieter unter `webviews/<provider>/` im App-Datenordner |

Der App-Datenordner enthält `settings.json`, den Adapter-Cache, die Wiederherstellungsdatei und gespeicherte Snapshots. Gespeicherte Unterhaltungen liegen im eigenen Webspeicher der App: unter Windows in `%LOCALAPPDATA%\com.tedh.multiaichat\`, unter Linux im App-Datenordner und unter macOS im WebKit-Datenspeicher der App. Der portable Windows-Build nutzt dieselben Speicherorte und schreibt nichts in den von dir entpackten Ordner.

Melde Sicherheitslücken vertraulich über [SECURITY.md](./SECURITY.md); stelle niemals Cookies, Tokens, Kontodaten, Unterhaltungen, Anbieter-HTML oder lokale Profildateien in ein öffentliches Issue. Funktioniert eine Anbieterseite nicht mehr mit der App, nutze **Melden** im Menü **⋯** (Weitere Anbieteraktionen) des Bereichs, prüfe die Vorschau und reiche den Bericht ein, oder verwende das Issue-Formular **Adapter broken**. In v1.9.9 verdeckt die Seite dieses Menü in der Ansicht **Originalseite**; klicke unter Windows und macOS daher zuerst auf **Text**. Unter Linux hilft das nicht, weil Anbieterseiten dort die App verdecken (siehe [Linux](#linux)). Die nächste Version behebt beides.

## Bekannte Einschränkungen und Prüfstatus

- Anbieterseiten können sich ohne Vorankündigung ändern. Eine Änderung an einer Seite oder ihrem Anmeldeablauf kann die automatische Eingabe, das Senden oder die Antworterkennung unterbrechen, bis ein Adapter-Update oder eine neue App-Version erscheint.
- Anbieterkonten, Abonnements, Nutzungslimits, regionale Verfügbarkeit, Nutzungsbedingungen und Sicherheitsprüfungen gelten weiterhin; die App automatisiert oder umgeht sie nicht. Claude erfordert ein angemeldetes Konto. Zeigt Google im Gemini-Bereich seine `/sorry`-Seite an, bietet die App an, Gemini in deinem Browser zu öffnen – dadurch wird die App jedoch nicht angemeldet. Schließe Sicherheitsprüfungen von Grok selbst in dessen Bereich ab.
- **Linux x86_64:** In v1.9.8 und v1.9.9 verdecken Anbieterseiten das App-Fenster (siehe [Linux](#linux)). Starts des v1.9.9-AppImage wurden auf einem virtuellen Bildschirm (Xvfb) ohne Desktop-Umgebung und ohne Grafikkarte unter Ubuntu 24.04, Debian 13, Ubuntu 25.10 und Ubuntu 26.04 (mit Preload) geprüft. Einen Bericht von einem echten Linux-Desktop gibt es nicht.
- **Windows x64:** Frühere Versionen wurden auf echten Windows-Geräten gestartet; v1.9.9 wurde nicht von Hand getestet. Die Dateien sind unsigniert und können SmartScreen auslösen.
- **macOS Apple Silicon:** Ein Bericht zu v1.0.1 meldete erfolgreiche Anmeldungen bei ChatGPT, Claude und Gemini, während Grok bei seiner Cloudflare-Prüfung stehen blieb. Ein Bericht zu v1.9.8 ([#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)) stellte fest, dass die ChatGPT-Anmeldung die App verließ und hängen blieb; v1.9.9 hält diesen Schritt im Bereich, wurde aber nicht von Hand getestet. Es gibt keinen Intel-Build.
- **Noch nicht mit angemeldeten Konten bestätigt:** Antworterfassung bei ChatGPT ([#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132)) und Claude ([#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154)); ChatGPT-Anmeldung unter macOS ([#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)); „Stopp“, das Zurücksetzen für neue Unterhaltungen und das Angemeldetbleiben bei Meta AI; sowie Grok Heavy.
- Jeder Versuch eines Schritts wartet höchstens 10 Minuten ohne Anbieteraktivität und insgesamt höchstens 60 Minuten. Friert eine Anbieterseite ohne Neuladen ein, kann sie einen Schritt bis zu einer dieser Grenzen festhalten.
- Snapshots, Wiederholung und Wiederherstellungs-Checkpoints werden in ihrer jetzigen Form gepflegt. Über die experimentelle Option Meta AI hinaus sind für diese funktionsgefrorene Ausgabe kein Marktplatz, kein Graph-Editor, keine weiteren Anbieter, kein neues Speicherformat, kein eingebetteter Terminal-Agent, keine Telemetrie, keine Developer-ID-Signatur oder Notarisierung und kein automatischer Updater geplant.

Siehe die evidenzbasierte [Kompatibilitätsmatrix](./docs/COMPATIBILITY.md). CI und automatisierte Tests werden niemals als Nachweis dafür dargestellt, dass ein echtes Anbieterkonto oder ein reales Desktop-Gerät getestet wurde.

## Aus dem Quellcode mit Codex oder Claude Code starten

Durch bloßes Öffnen oder Klonen dieses Repositorys wird sein Code nie ausgeführt. Ein Start aus dem Quellcode führt jedoch den ausgecheckten Code, Lifecycle-Skripte der JavaScript-Abhängigkeiten sowie Rust-Build-Skripte und prozedurale Makros aus – prüfe das Repository daher zuerst.

Das Repository enthält zwei ausdrücklich aufzurufende lokale Skills:

- Codex: [`.agents/skills/launch-multi-ai-chat/SKILL.md`](./.agents/skills/launch-multi-ai-chat/SKILL.md): rufe `$launch-multi-ai-chat` in einer lokalen Codex-App-, CLI- oder IDE-Aufgabe auf.
- Claude Code: [`.claude/skills/launch-multi-ai-chat/SKILL.md`](./.claude/skills/launch-multi-ai-chat/SKILL.md): rufe `/launch-multi-ai-chat` in einer lokalen grafischen Claude-Code-Sitzung auf.

Die Skills können fehlende Projektabhängigkeiten anhand des Lockfiles installieren, generierten Code bauen und `tauri dev` starten. Sie installieren oder entfernen niemals Host-Toolchains oder globale Pakete, ändern weder `PATH` noch Sicherheitseinstellungen, bauen kein Release-Installationsprogramm, lesen keine Anbieter-Zugangsdaten, laden keine Prüfbelege hoch und machen keine Host-Änderungen rückgängig. Entfernte oder Cloud-Agenten können das App-Fenster nicht auf deinem Computer anzeigen. Eine Docker-Variante gibt es bewusst nicht.

Gemeinsame Voraussetzungen sind **Node.js ^22.13.0 || >=24.0.0**, pnpm oder Corepack, stabiles Rust sowie die [Plattformvoraussetzungen für Tauri 2](https://v2.tauri.app/start/prerequisites/). Der erste Rust-Build kann mehrere Minuten dauern. Der versionierte Vertrag steht in [`agent-release.json`](./agent-release.json) und [`docs/AGENT-READY-SOURCE-RELEASE.md`](./docs/AGENT-READY-SOURCE-RELEASE.md).

## Entwicklung

Der Steuerbereich gliedert sich in drei Hauptmodule. Typen, Parameter und Beispiele findest du in der [API-Referenz](./docs/API_REFERENCE.md); deren Beispiele gehen von einem Modul direkt unterhalb von `src/` aus.

### 1. Host-API (`src/host`)
Das Modul `host` ist die typisierte Brücke vom React-Frontend zum Tauri-Backend und das **einzige** Modul, das `invoke` und `listen` aufruft.
- Öffnet, schließt, zeigt, verbirgt, parkt und positioniert Anbieter-Webviews.
- Fordert den Rust-Host auf, geschützte Befehle in einer Anbieterseite auszuführen (zum Beispiel `host.provider.send`, `host.provider.fill`) oder sie zu einem neuen Chat zu navigieren (`host.provider.newSession`).
- Liest und speichert `settings.json` über Rust-Befehle, die die Werte normalisieren.

### 2. Automatisierungs-Bridge (`src/bridge`)
Das Modul `bridge` betreibt den lokalen Nachrichtenbus und kommuniziert mit den isolierten Anbieter-Webviews.
- Empfängt Statusberichte, die Anbieterseiten über `document.title` senden (`STATUS_REPORT`), nachdem der Rust-Host sie geprüft hat.
- Holt Antwortdaten (`RESPONSE_CHUNK` und `RESPONSE_DONE`) von ausstehenden Anbietern ab (`startBridgePull`).
- Entfernt wiederholte Antwortsprach-Anweisungen aus Antworten, bevor sie die App erreichen. Aller übrige Anbietertext bleibt nicht vertrauenswürdig.

### 3. Workflow-Engine (`src/workflow`)
Das Modul `workflow` führt Aufgaben über mehrere Anbieter hinweg auf einem graphbasierten Executor aus. Normale Sendevorgänge laufen über `runWorkflow`; die Snapshot-Wiederholung nutzt denselben Executor.
- Führt die Graphen für Parallele Antworten (Frei), Debatte, Beratung, Programmieren, Diskussionsrunde und Brainstorming in ihrer festgelegten seriellen oder parallelen Reihenfolge aus.
- Unterstützt optionale Entwurfs-Checkpoints bei seriellen Schritten (bestätigen, im Anbieterbereich bearbeiten oder überspringen). Die eigenen Sendevorgänge der App schalten diese nicht ein.
- Zeichnet `ExecutionSnapshot`-Läufe für die Wiederholung auf und schreibt sie nur bei aktivierter Snapshot-Speicherung auf der gewählten Datenschutzstufe auf die Festplatte.

```sh
corepack enable # only if pnpm is unavailable
pnpm install --frozen-lockfile
pnpm verify
pnpm tauri dev
```

Nützliche Lifecycle-Prüfungen:

```sh
node scripts/agent/doctor.mjs --json
node scripts/agent/launch.mjs --dry-run --json
node scripts/agent/launch.mjs --wait --timeout-ms 600000 --json
node scripts/agent/status.mjs --json --lines 80
node scripts/agent/stop.mjs --json
```

Nur die für den aktuellen Lauf identitätsgeprüfte Markierung `[MAC_AGENT] READY control-pane` bedeutet, dass die Quellcode-App bereit ist. Laufzeitstatus sowie Vorher-/Nachher-Prüfbelege bleiben im ignorierten Ordner `.agent-runtime/` und werden nicht hochgeladen. `pnpm tauri build` erstellt Pakete für die aktuelle Plattform.

Lies vor Verhaltensänderungen die [Spezifikation](./docs/SPEC.md), die [Architektur](./docs/ARCHITECTURE.md), den [Release-Leitfaden](./docs/RELEASE.md), den [Quellcode-Startvertrag](./docs/AGENT-READY-SOURCE-RELEASE.md) und den [Beitragsleitfaden](./CONTRIBUTING.md). Änderungen an Adaptern müssen das Schema und die URL-Grenzen einhalten.

## Projekt und Danksagung

Multi-AI Chat Desktop ist unter der MIT-Lizenz veröffentlichte Software von **Ted Huang / TED-H** ([TED@TED-H.com](mailto:TED@TED-H.com), [ted-h.com](https://ted-h.com)) und wird von [AI-Sister.com](https://ai-sister.com) gesponsert. Die Grafiken der Gedenkausgabe sind mit projektspezifischer Genehmigung enthalten und stehen nicht unter der MIT-Softwarelizenz; siehe den zugehörigen [Grafik-Hinweis](./src/assets/themes/ai-sister/NOTICE.md).

Dank an Mitwirkende:

- [Rumi-3653](https://github.com/Rumi-3653) trug in [#78](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/78) die Korrektur der Abmeldeerkennung im ChatGPT-Adapter v7 bei.
- [George Ku (`@ufgeorge`)](https://github.com/ufgeorge) meldete in [#80](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/80) die durch Anbieterlimits ausgelöste Brainstorming-Unterbrechung, was zum Wiederherstellungsablauf in v1.8.6 führte.
- [Dave Tseng (`@DaveTseng2019`)](https://github.com/DaveTseng2019) trug die Korrektur der Overlay-Zuverlässigkeit in `v1.3.1` bei; detaillierte Reproduktionen und Vorschläge in [#10](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/10), [#11](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/11) und [#12](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/12); Serializer-Regressionstests in [#14](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/14); Verbesserungen bei Grok-Sicherheitsprüfungen und der erweiterten Fokusansicht in [#39](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/39) und [#40](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/40); sowie das Transkript in voller Breite mit scrollgekoppeltem Anbieterfokus in [#51](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/51).
- [CE Lin (`@ChingEnLin`)](https://github.com/ChingEnLin) lieferte in [#41](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/41) den Bericht zum Anbieterstatus und trug in [#42](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/42) Adapter-Korrekturen für ChatGPT, Gemini und Grok bei.
- Nutzerinnen und Nutzer unter Windows und macOS teilten reproduzierbare Berichte und bereinigte Debug-Protokolle, die Paketierung für den Erststart, Anbieterautomatisierung, Sitzungskontinuität und Release-Prüfung verbessert haben.

Issues und Pull Requests sind im Rahmen des eingefrorenen Wartungsumfangs willkommen. Bitte nutze [GitHub Issues](https://github.com/TED-H-com/multi-ai-chat-desktop/issues) für reproduzierbare Fehler ohne Sicherheitsbezug und für Wartungsfragen.
