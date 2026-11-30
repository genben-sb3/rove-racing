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

## Einrichtung (einmalig) - der einfache Weg

1. Repo klonen **oder** nur den kleinen Unreal-Download aus den GitHub-Releases holen (`RoveRacing-Unreal.zip`) und entpacken.
2. Doppelklick auf **`Setup-RoveRacing.bat`** (in diesem Ordner). Das Script
   - findet Unreal 5.6/5.7 automatisch,
   - bereitet das Automodell vor, falls Modell-ZIP (in *Downloads*) und Blender vorhanden sind,
   - kompiliert das C++-Projekt,
   - legt Materialien, Auto und die Strecken-Map an (`setup_project.py`, headless),
   - startet das Spiel.
3. Danach: **`Play-RoveRacing.bat`** zum Spielen, **`Editor-RoveRacing.bat`** fuer den Editor.

Alles wird in `RoveRacing/Saved/RoveSetup.log` protokolliert - bei Problemen diese Datei schicken.
Details fuer Nicht-Entwickler: [ANLEITUNG.txt](ANLEITUNG.txt).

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
