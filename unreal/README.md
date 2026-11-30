# Rove Racing – Unreal Engine 5.6

Realistische Version auf Basis des C++-Simulationskerns (`Source/RoveSim`, identisch mit der Web-Version getestet).

## Was drin ist

| Teil | Datei(en) |
|---|---|
| Simulation (Physik, Reifen, KI, Boxenstopps, Rennen) – reines C++ | `Source/RoveSim/` |
| Game Mode: fester 120-Hz-Simulationstakt, Start-Ampel, Rennablauf | `RoveGameMode` |
| Auto: lädt die Modellteile, Teamlackierung, drehende/lenkende Räder, Kameras | `RoveCarPawn` |
| Strecke: Asphalt, Curbs, Linien, Kiesbetten, Leitplanken, Boxengasse, Garagen, Tribüne, Bäume | `RoveTrackActor` |
| Licht: Sonne, Sky Atmosphere, Volumetric Clouds, Sky Light (Lumen), Nebel, Post-Process | `RoveEnvironment` |
| HUD: Position, Zeiten, Tempo, Reifen, Boxen-Plan, Fahrhilfen, Zeitenturm, Ergebnis | `RoveHUD` |
| Steuerung Tastatur + Gamepad | `RovePlayerController` |

## Einrichtung (einmalig)

1. **Repo klonen** (z. B. nach `C:\Dev\rove-racing`).
2. **Automodell vorbereiten** (optional – ohne Modell fährt ein Platzhalter-Auto):
   - Modell herunterladen: <https://www.thepixellab.net/free-3d-model-f1-2022-monopost-car> und entpacken
     (Lizenz CC BY-NC-SA: nur privat, nicht weitergeben – es kommt **nicht** ins Repo).
   - [Blender 4.2+](https://www.blender.org/download/) installieren.
   - In einer Eingabeaufforderung im Repo-Ordner:
     ```
     "C:\Program Files\Blender Foundation\Blender 4.2\blender.exe" -b "PFAD\F1-2022-Monopost-3D-Model\Blender.blend" --python tools\blender\rove_prepare_car.py -- --out unreal\RoveRacing\ThirdParty\rove_car_export --preview
     ```
     Das dauert ein paar Minuten (die Datei ist 560 MB). Danach liegen dort 12 FBX-Dateien + Vorschaubilder.
3. **Projekt öffnen:** Doppelklick auf `unreal/RoveRacing/RoveRacing.uproject`.
   - Frage „Module fehlen, jetzt bauen?“ → **Ja** (kompiliert den C++-Code, dauert beim ersten Mal ein paar Minuten).
   - Bei UE 5.7 statt 5.6: Rechtsklick auf die `.uproject` → *Switch Unreal Engine version…* → 5.7.
   - Falls das Bauen fehlschlägt: Rechtsklick auf die `.uproject` → *Generate Visual Studio project files*, die `.sln` öffnen,
     Konfiguration **Development Editor** bauen und mir die **erste Fehlermeldung** aus dem Ausgabefenster schicken.
4. **Einrichtungs-Script ausführen:** im Editor *Tools → Execute Python Script…* → `Scripts/setup_project.py`.
   Es legt Materialien an, importiert das Auto (mit Nanite) und erstellt die Strecke-Map `/Game/Rove/Maps/Race`.
   Im *Output Log* stehen Zeilen mit `[Rove]` – bei Warnungen bitte mitschicken.
5. **Play** drücken (Alt+P). Die Strecke, das Licht und die Autos werden beim Start aufgebaut
   (im Editor-Viewport ohne Play ist die Map deshalb leer).

## Steuerung

| Taste | Gamepad | Aktion |
|---|---|---|
| W / ↑ | RT | Gas |
| S / ↓ | LT | Bremse / rückwärts |
| A D / ← → | linker Stick | Lenken |
| Leertaste | A | Handbremse |
| C | Y | Kamera: Verfolger → T-Cam → Cockpit |
| B | B | Reifen für den nächsten Boxenstopp |
| R | X | Zurück auf die Strecke · im Ergebnis: neues Rennen |
| P | Start | Pause |

Boxenstopp: einfach rechts in die Boxengasse vor Start/Ziel fahren – das Auto hält automatisch in der eigenen Box.

## Einstellungen

`Config/DefaultGame.ini`, Abschnitt `[/Script/RoveRacing.RoveGameMode]`:
Runden, Gegner (`easy`/`normal`/`hard`), Team, Physik (`sim`/`arcade`), Verschleiß (`off`/`real`/`race`),
Startreifen, Fahrhilfen (TC/ABS/Stabilität), Schaden, Tageszeit (`day`/`sunset`).

## Bekannte Grenzen dieser ersten Version

- Noch kein Hauptmenü (Einstellungen über die INI), kein Sound.
- Streckenoberflächen sind einfache Materialien mit Struktur-Rauschen; für Foto-Realismus kommen als Nächstes
  Megascans-Materialien (Asphalt, Gras, Kies) und bessere Randbebauung.
- Ich (Claude) habe dieses Unreal-Projekt **ohne Unreal** geschrieben – der Simulationskern ist getestet,
  der Unreal-Teil noch nicht. Rechne beim ersten Bauen mit ein paar Fehlermeldungen; schick sie mir, ich behebe sie.
