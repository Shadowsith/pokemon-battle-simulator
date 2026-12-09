# Technisches Konzept: lokaler Webserver für Safari-Gäste („Webserver öffnen“)

**Status:** Konzept, abgestimmt (2026-12-07) · **Umsetzung:** Phase 1 implementiert (Electron-Host in `plugins/local-multiplayer/electron/src/web-host.mts` / `static-files.mts` / `web-addresses.mts`, Plugin-Methoden `startWebServer` / `stopWebServer` / `webServerAddresses` / `setWebSession`, `WebHostContext`, `WebSocketTransport`, Freischaltung in `SessionService`, Multiplayer-Seite mit QR-Karte und optionalem Nickname). Phase 2 implementiert (Android-Host: `WebHost` / `HttpConnection` / `StaticFiles` / `WsPeer` / `LanAddresses` in `android/app/src/main/java/com/pkm/battlesim/multiplayer/`, Plugin-Methoden in `LocalMultiplayerPlugin.java`, JUnit-Tests; Safari-Robustheit: längere Gnadenfrist für `wN`-Peers, `visibilitychange`-Reconnect, `clientId` in `sessionStorage`, Auto-Rejoin nach Reload). Offen: Phase 3 (Minispiele-Feinschliff) und Phase 4 (Komfort) wie unten; Nickname-System für native Spieler (5.4 verweist darauf). · **Host-Plattformen:** Electron, Android · **Gast:** jeder Browser im selben Netz, Zielgruppe iOS Safari · **Verbindung:** LAN bzw. Hotspot des Hosts, HTTP + WebSocket (`http://` / `ws://`) · **Baut auf:** [multiplayer-concept.md](multiplayer-concept.md) (Abschnitt D, Transport), [ios-multiplayer-concept.md](ios-multiplayer-concept.md) (Plugin-Vertrag)

## 1. Ziel und Kontext

Der lokale Multiplayer läuft plattformübergreifend über das `LocalMultiplayer`-Plugin (DNS-SD + TCP). Die native iOS-App lässt sich aber ohne Apple-Developer-Account nicht dauerhaft auf iPhones verteilen. iOS-Spieler sollen deshalb **ohne App, nur mit Safari** mitspielen können:

1. Der Host (Electron-Desktop-App oder Android-App) tippt auf der Multiplayer-Seite auf **„Webserver öffnen“**.
2. Die App startet im LAN bzw. im eigenen Hotspot einen **HTTP-Server**, der den Web-Build der App ausliefert, und auf demselben Port einen **WebSocket-Endpunkt** für die Spielverbindung.
3. Die App zeigt **IP + Port als QR-Code** (eine URL wie `http://192.168.52.1:8642/?k=…`).
4. Der iPhone-Nutzer verbindet sich vorher mit dem WLAN bzw. Hotspot des Hosts, scannt den Code mit der Kamera-App, Safari öffnet die App und tritt der Session des Hosts bei.

Danach spielt der Safari-Gast wie jeder andere Gast: PvP 1 vs 1, Koop gegen NPC, Koop-Run, Turnier und **Minispiele** (Abschnitt 5.5). Mehrere Safari-Gäste, native Gäste und der Host lassen sich mischen.

### Bereits geklärte Punkte

- **`ws://` ist in Safari erlaubt**, wenn die Seite selbst über `http://` geladen wurde (kein Mixed Content). ATS (App Transport Security) gilt nur für native Apps, nicht für Safari.
- **Keine mDNS-Erkennung im Browser.** Ein Browser kann `_pbsim._tcp` nicht suchen, deshalb trägt der QR-Code die Adresse.
- **iOS fragt nach der Berechtigung für das lokale Netzwerk.** Der Gast muss sie erlauben, sonst lädt die Seite nicht bzw. die WebSocket-Verbindung scheitert. Die Web-App zeigt dafür einen Hinweis (Abschnitt 6.4).
- **Android bleibt im Vordergrund.** Host und Gäste spielen ohnehin gemeinsam am selben Ort, also braucht es keinen Foreground-Service und keine Hintergrund-Ausführung. Der Server lebt so lange wie die Activity (Abschnitt 4.4).

### Nicht-Ziele

- Kein Hosten aus dem Browser heraus (ein Browser kann keinen Server öffnen). Der Safari-Gast tritt nur bei.
- Kein HTTPS, keine Zertifikate, kein Internet-Betrieb. Dafür gibt es [multiplayer-server-concept.md](multiplayer-server-concept.md).
- Kein Webserver in der iOS-App (ohne Developer-Account nicht verteilbar, siehe oben).

## 2. Wie der bestehende Transport funktioniert

Der Multiplayer ist in Schichten gebaut; nur die unterste kennt das Netz.

| Schicht | Datei(en) | Aufgabe |
|---|---|---|
| Seite | `pages/multiplayer/` | Lobby-UI: Hosten, Liste gefundener Sessions, Beitreten |
| Fassade | `core/multiplayer/session.service.ts` | Eine Session pro Gerät, Signals für die Seite; wählt den Transport in `ensureTransport()` |
| Session | `session.ts` (`HostSession`, `ClientSession`) | Lobby, Sitzplätze, Keepalive (Ping alle paar Sekunden, Gnadenfrist 30 s), Reconnect über `clientId` im `hello` |
| Protokoll | `protocol.ts` | Versionierte JSON-Nachrichten (`v`, `t`), `encodeMessage` / `decodeMessage` |
| Transport | `transport.ts` (`MultiplayerTransport`) | `advertise`, `discover`, `connect`, `send(peer \| 'all')`, `messages()`, `peerEvents()`, `close()`; bewegt rohe Bytes |
| LAN-Transport | `lan-transport.ts` (`LanTransport`) | Rahmt jede Nachricht (`framing.ts`: 4-Byte-Länge big-endian + Payload), base64 über die Capacitor-Bridge, `FrameJoiner` pro Peer |
| Plugin | `local-multiplayer.plugin.ts` + Android `multiplayer/*.java`, iOS `Multiplayer/*.swift`, Electron `plugins/local-multiplayer/electron/` | Reiner Byte-Schieber: DNS-SD, TCP-Server auf dem Host (Peers `c1`, `c2`, …), eine TCP-Verbindung pro Gast (Host heißt dort immer `host`) |

Wichtige Eigenschaften, auf die der Entwurf aufbaut:

- **Der Host sieht nur Peer-IDs und Byte-Ströme.** `HostSession` weiß nicht, ob ein Peer über TCP, `BroadcastChannel` oder etwas anderes kommt. Ein WebSocket-Gast muss also auf dem Host nur als weiterer Peer mit `peer`- und `data`-Events erscheinen.
- **Framing und Protokoll leben in JS.** Das Plugin reicht Chunks durch, `FrameJoiner` setzt Rahmen zusammen. Ein WebSocket-Gast kann dieselben gerahmten Bytes schicken und empfangen.
- **Versionen müssen gleich sein** (`APP_VERSION` im `hello`, `PROTOCOL_VERSION`). Weil der Host seinen **eigenen** Web-Build ausliefert, haben Safari-Gäste automatisch dieselbe Version wie der Host. Das ist ein Vorteil gegenüber nativen Gästen.
- **Reconnect** existiert bereits: `ClientSession.onConnectionDropped` verbindet in der Gnadenfrist neu und schickt `hello` mit derselben `clientId`; der Host gibt den Sitzplatz zurück und schickt den verpassten Stand nach.
- Heute ist der Multiplayer in Produktions-Web-Builds verborgen (`SessionService.available()` = `isDevMode() || Capacitor.isNativePlatform()`); der Web-Gast-Modus muss das gezielt freischalten (Abschnitt 5.2).

## 3. Architektur im Überblick

```
 Host (Electron / Android)                                         Safari-Gast (iPhone)
 ┌──────────────────────────────────────────┐                     ┌──────────────────────────────┐
 │ MultiplayerPage ─ SessionService          │                     │ MultiplayerPage (Web-Gast)   │
 │   HostSession ─ LanTransport              │                     │   ClientSession              │
 │        │ (Peers c1 … TCP, w1 … WebSocket) │                     │   WebSocketTransport (neu)   │
 │ LocalMultiplayer-Plugin                   │                     │        │                     │
 │   LanHost (TCP, DNS-SD)  ◄── native Gäste │                     │        │                     │
 │   WebHost (neu): ein Port                 │  GET /, /assets/…   │        │                     │
 │     ├─ HTTP: Web-Build, /api/session  ◄───┼─────────────────────┤ Safari lädt die App         │
 │     └─ WS:  /ws?k=…                   ◄───┼═════════════════════╡ ws://IP:PORT/ws?k=…         │
 └──────────────────────────────────────────┘                     └──────────────────────────────┘
```

Kernentscheidung: **Der WebSocket-Server ist Teil des nativen Plugins und speist seine Verbindungen in denselben Peer-Strom wie der TCP-Server ein.** Auf dem Host ändert sich oberhalb des Plugins fast nichts: `LanTransport`, `HostSession`, Turnier, `BackgroundBattle` usw. sehen einen Peer `w1` genau wie einen Peer `c1`.

Auf dem Gast kommt ein neuer `WebSocketTransport` hinzu, der `MultiplayerTransport` implementiert und dieselben gerahmten Bytes spricht.

## 4. Host: Plugin-Erweiterung

### 4.1 Neue Plugin-Methoden und Events (`local-multiplayer.plugin.ts`)

```ts
export interface WebServerAddress {
  /** IPv4 des Interfaces, z. B. "192.168.52.1". */
  ip: string;
  /** Interface-Name zur Anzeige / Auswahl: "ap0", "swlan0", "wlan0", "en0", "Wi-Fi" … */
  iface: string;
  /** true für das Hotspot-Interface (Android), sonst false. */
  hotspot: boolean;
}

export interface WebServerInfo {
  port: number;
  /** Zufälliges Zugangstoken; gehört in die QR-URL, der WS-Upgrade prüft es. */
  token: string;
  addresses: WebServerAddress[];
}

export interface LocalMultiplayerPlugin {
  // … bestehende Methoden …
  /** HTTP + WebSocket auf einem Port öffnen (bevorzugt `port`, sonst der nächste freie). */
  startWebServer(opts: { port?: number }): Promise<WebServerInfo>;
  stopWebServer(): Promise<void>;
  /** Adressen neu lesen (Hotspot an/aus, WLAN gewechselt). */
  webServerAddresses(): Promise<{ addresses: WebServerAddress[] }>;
  /** Die Session, die `/api/session` an Browser meldet (null = keine offen). */
  setWebSession(opts: { txt: Record<string, string> | null }): Promise<void>;
  addListener(event: 'webServerState', fn: (ev: { state: 'running' | 'stopped' | 'failed'; reason?: string }) => void): Promise<PluginListenerHandle>;
}
```

- WebSocket-Gäste erscheinen als **`peer`- und `data`-Events wie TCP-Gäste**, mit der ID `w1`, `w2`, … (eigener Zähler, damit IDs nie mit `cN` kollidieren). `send({ peer: 'all' })` geht an TCP- **und** WS-Peers.
- Ein eingehender WS-Binary-Frame wird als **ein `data`-Chunk** gemeldet (base64), ein `send` an einen WS-Peer als **ein** WS-Binary-Frame geschickt. Die Bytes sind die schon von `LanTransport` gerahmten Daten (4-Byte-Länge + JSON). So bleibt `FrameJoiner` auf beiden Seiten zuständig, und das Plugin muss nichts über das Protokoll wissen.
- `close()` stoppt wie bisher alles, auch den Webserver. `stopWebServer()` trennt nur die WS-Peers (mit `peer … lost`) und schließt den HTTP-Port; das native Hosten läuft weiter.
- Fehler mit deutschen Meldungen wie bisher: `Webserver konnte nicht gestartet werden: …`, `Kein WLAN / Hotspot gefunden.`

### 4.2 HTTP-Teil (gleich auf beiden Plattformen)

| Route | Antwort |
|---|---|
| `GET /api/session` | JSON aus `setWebSession` (`{ id, name, mode, fmt, seats, at }`, dieselben Felder wie die TXT-Records, gelesen mit `sessionFromTxt`) oder `204`, wenn der Host gerade keine Session offen hat. `Cache-Control: no-store`. |
| `GET /ws?k=<token>` mit `Upgrade: websocket` | WebSocket-Handshake (RFC 6455). Falsches oder fehlendes Token → `403`. |
| `GET /<datei>` | Statische Datei aus dem Web-Build. |
| alles andere unter `GET` | **SPA-Fallback:** `index.html` (Angular nutzt Pfad-Routing, ein Reload auf `/multiplayer` muss funktionieren). |
| andere Methoden | `405`. |

Details:

- **`index.html` wird beim Ausliefern um ein Meta-Tag ergänzt:** `<meta name="pbsim-web-host" content="1">`. Daran erkennt die Web-App synchron beim Start, dass sie von einem Host ausgeliefert wurde (Abschnitt 5.2). Kein zusätzlicher Request, keine Race Condition.
- **MIME-Typen** für `html`, `js`, `mjs`, `css`, `json`, `svg`, `png`, `webp`, `gif`, `mp3`, `ogg`, `wav`, `woff2`, `ico`, `webmanifest`. Falscher MIME-Typ bei `.js`-Modulen bricht Safari sofort ab.
- **`Range`-Requests (`206 Partial Content`)** für Audio. Safari spielt `<audio>`/`new Audio()` (Musik in `audio.service.ts`) nur ab, wenn der Server Byte-Ranges unterstützt. Das ist Pflicht, nicht optional.
- **Caching:** Dateien mit Hash im Namen (`main-ABC123.js`) → `Cache-Control: public, max-age=31536000, immutable`; `index.html` → `no-cache`; `assets/**` → `max-age=86400`. Gzip ist optional (Hotspot ist schnell genug, Sprites/MP3 sind schon komprimiert); falls doch, nur für `js`/`css`/`json`.
- **Pfad-Sicherheit:** URL dekodieren, normalisieren, `..` und absolute Pfade ablehnen, nur innerhalb des Web-Roots lesen.
- **Nebenläufigkeit:** ein Gast lädt beim Start viele Dateien parallel (Safari öffnet ~6 Verbindungen); Keep-Alive unterstützen, Antworten streamen statt ganz in den Speicher zu laden (`public/assets` ist ~390 MB groß, wird aber nur bei Bedarf geladen).

### 4.3 Electron (`plugins/local-multiplayer/electron/src/`)

- Neue Datei `web-host.mts`: `node:http`-Server + Paket **`ws`** (`WebSocketServer({ noServer: true })`, Upgrade im `upgrade`-Event des HTTP-Servers nach Pfad- und Token-Prüfung). `ws` kommt als Dependency in `plugins/local-multiplayer/package.json` (neben `bonjour-service`).
- `static-files.mts`: Auslieferung aus dem Web-Root, Range-Support, MIME-Tabelle, SPA-Fallback, Meta-Injektion. Der Web-Root ist das Verzeichnis, aus dem `@capawesome/capacitor-electron` die App lädt (`electron/app/` in der Entwicklung, im Paket innerhalb von `app.asar`; `fs` liest asar-Inhalte transparent). Den genauen Pfad liefert der Plugin-Kontext bzw. `app.getAppPath()`; das wird beim Umsetzen geprüft und in einer Konstante gekapselt.
- Adressen: `os.networkInterfaces()`, nur IPv4, nicht `internal`, keine Link-Local-Adressen (`169.254.*`); bekannte virtuelle Adapter (VirtualBox, WSL, Docker `vEthernet`, `docker0`, `utun`) nach hinten sortieren.
- **Firewall:** Windows fragt beim ersten Lauschen auf `0.0.0.0` nach (wie schon beim TCP-Host). Ist das Netzwerkprofil „Öffentlich“, blockt Windows eingehende Verbindungen; die UI nennt das als häufigste Ursache, wenn der Gast nicht lädt. macOS fragt ebenfalls einmal.
- Tests in `plugins/local-multiplayer/electron/test/`: Server auf Port 0 starten, `index.html` mit Meta-Tag, SPA-Fallback, `..`-Pfad → 404, Range-Antwort, WS mit falschem Token → 403, WS-Peer erscheint als `peer w1 connected`, `data` in beide Richtungen, `send('all')` erreicht TCP- und WS-Peer.

### 4.4 Android (`android/app/src/main/java/com/pkm/battlesim/multiplayer/`)

**Bibliothek oder selbst geschrieben?** Gängige Optionen sind NanoHTTPD (mit `nanohttpd-websocket`), Java-WebSocket (nur WebSocket, kein HTTP) und ein eingebetteter Ktor-Server (Kotlin, schwer für ein Java-Projekt). NanoHTTPD wird seit Jahren nicht mehr gepflegt (letzte Version 2.3.1). Entschieden: **ein kleiner eigener Server auf `ServerSocket`**, im Stil des bestehenden `LanHost` / `LanPeer` (Threads, keine Fremd-Dependency):

| Datei | Klasse | Aufgabe |
|---|---|---|
| `WebHost.java` | `WebHost` | `ServerSocket` (bevorzugter Port, sonst nächster freier), Accept-Loop, ein Thread je offener Verbindung (höchstens 64; **kein** kleiner fester Pool, siehe unten), Start/Stopp |
| `HttpConnection.java` | `HttpConnection` | HTTP/1.1-Request parsen (Request-Zeile, Header, Keep-Alive), an `StaticFiles` oder `/api/session` geben oder zum WebSocket upgraden |
| `StaticFiles.java` | `StaticFiles` | Liest aus `AssetManager` unter `public/` (dorthin kopiert `npx cap sync` den Web-Build), MIME, Range, Cache-Header, SPA-Fallback, Meta-Injektion in `index.html` |
| `WsPeer.java` | `WsPeer` | RFC-6455-Handshake (`Sec-WebSocket-Accept` = Base64(SHA-1(Key + GUID))), Frames lesen (Maskierung, Fragmentierung, Ping/Pong, Close), Binary-Frames schreiben (Single-Thread-Writer wie `LanPeer`); meldet `onPeer("wN")` / `onData` an `LanEvents` |
| `LanAddresses.java` | `LanAddresses` | `NetworkInterface.getNetworkInterfaces()`: IPv4, up, nicht Loopback; Hotspot-Interfaces (`ap*`, `swlan*`, `softap*`, `wlan1`) vorn und `hotspot = true` |

- Range-Anfragen auf Assets: `AssetManager.openFd()` liefert Länge und Offset nur für **unkomprimierte** Assets. Für MP3/PNG/WebP gilt das ohnehin (aapt komprimiert sie nicht); für den Rest reicht `open()` + `skip()`. Optional `noCompress` in `build.gradle` für `mp3`.
- **Hotspot-Subnetz ist zufällig.** Seit Android 11 wechselt das Subnetz des Hotspots (früher fest `192.168.43.1`). Die IP wird deshalb bei jedem Start gelesen und nie gespeichert; `webServerAddresses()` liest neu, wenn der Hotspot erst nach dem Öffnen eingeschaltet wird (UI-Knopf „Adresse aktualisieren“, plus Neu-Lesen bei `onResume`).
- **Lebensdauer:** Der Server hängt am Plugin und damit an der Activity. Verlässt der Host eine Partie (`close()` des Plugins), läuft der Server weiter; nur die WS-Gäste werden getrennt, weil ihre Session weg ist (Wunsch vom 2026-12-08). Gestoppt wird er über „Webserver schließen“, in `handleOnStop` (App im Hintergrund, Bildschirm aus / Gerät schläft) und in `handleOnDestroy` (App geschlossen); der Zustand `stopped` geht als `webServerState` an die Karte. Electron stoppt ihn weiterhin mit `close()`. Kein Foreground-Service (siehe 1, geklärt). Optional `FLAG_KEEP_SCREEN_ON`, solange der Webserver läuft, damit das Host-Gerät nicht in den Ruhezustand geht und die Verbindungen kappt.
- **Verbindungen und Threads (Safari-Fehler vom 2026-12-08):** Jede Keep-Alive-Verbindung belegt einen Thread, solange sie auf die nächste Anfrage wartet. Safari hält pro Seite mehrere davon offen (der Media-Loader für Musik und Rufe öffnet eigene dazu). Mit dem ursprünglichen festen Pool von 8 Threads waren alle belegt, der WebSocket-Upgrade wartete in der Warteschlange, und der Gast brach nach 5 s mit einer Zeitüberschreitung ab: Seite geladen, Beitritt fehlgeschlagen. Deshalb: bis zu 64 Verbindungen mit je eigenem Thread, Leerlauf-Timeout von 15 s für HTTP-Verbindungen, und `WsPeer` schickt nach 30 s Stille einen Ping und schließt nach weiteren 30 s ohne Antwort (halboffene Sockets eingefrorener Safari-Tabs belegen sonst dauerhaft einen der 16 WS-Plätze).
- Berechtigungen: `INTERNET` ist schon da. Fürs Lauschen auf einem Port braucht es nichts weiter; Cleartext-Regeln (`usesCleartextTraffic`) betreffen nur ausgehende Verbindungen der App.
- JUnit-Tests für `WsPeer` (Handshake-Hash mit dem Beispiel aus RFC 6455, Maskierung, fragmentierte Frames, Close) und `StaticFiles` (Pfadprüfung, Range-Header-Parsing) ohne Gerät; den Ende-zu-Ende-Test macht ein Gerät mit Safari (Abschnitt 9).

### 4.5 JS auf dem Host

- **`LanTransport`** bekommt dünne Wrapper: `startWebServer()`, `stopWebServer()`, `webServerAddresses()`, `webServerState()` (Observable). In `advertise()` ruft er zusätzlich `setWebSession({ txt: sessionToTxt(session) })`, in `close()` `setWebSession({ txt: null })`. Die Peer-Verwaltung bleibt unverändert, weil `wN`-Peers wie `cN`-Peers ankommen.
- **`SessionService`** bekommt `readonly webServer = signal<WebServerInfo | null>(null)` und `selectedAddress`, Methoden `openWebServer()` / `closeWebServer()`, und `static webServerAvailable()` (= Electron oder Android; nicht iOS, nicht Web).
- **QR-Code:** wird in JS erzeugt, damit Electron und Android dieselbe Lösung nutzen. Eine kleine MIT-lizenzierte Bibliothek (z. B. `qrcode-generator` oder `qrcode`) als SVG gerendert; neue Shared-Komponente `shared/qr-code` (`@Input() text`). Fehlerkorrektur `M`, die URL ist kurz.
- **QR-Inhalt:** `http://<ip>:<port>/multiplayer?k=<token>`. Kein Session-Teil in der URL: welche Session offen ist, liest der Gast über `/api/session`. So bleibt der Code gültig, auch über Neustarts von Server und App (das Token ist pro Installation fest, Abschnitt 7), und auch wenn der Host nacheinander mehrere Sessions eröffnet (Revanche, neuer Modus).
- **Port:** bevorzugt der feste Port `8642` (entschieden), damit die Origin `http://ip:port` zwischen zwei Abenden gleich bleibt, solange die IP gleich ist (siehe 6.2, Speicher). Ist er belegt, der nächste freie.

## 5. Gast: `WebSocketTransport` und Web-Gast-Modus

### 5.1 `core/multiplayer/websocket-transport.ts` (neu)

```ts
export class WebSocketTransport implements MultiplayerTransport {
  readonly kind = 'lan' as const;
  constructor(private readonly base: { host: string; token: string }) {}

  advertise(): Promise<void>;            // wirft: "Hosten ist im Browser nicht möglich."
  discover(): Observable<SessionInfo[]>; // pollt GET /api/session alle 2 s → [info] oder []
  connect(sessionId: string): Promise<PeerId>; // öffnet ws://host/ws?k=token, resolved 'host'
  send(peer: PeerId | 'all', msg: Uint8Array): void; // ws.send(encodeFrame(msg))
  messages(): Observable<PeerMessage>;   // onmessage → FrameJoiner → { peer: 'host', msg }
  peerEvents(): Observable<PeerEvent>;   // open → connected, close/error → lost
  close(): Promise<void>;
}
```

- `binaryType = 'arraybuffer'`. Jede WS-Nachricht ist ein Rahmen, trotzdem läuft sie durch `FrameJoiner` (gleicher Code wie auf dem Host, robust falls das Plugin mal zusammenfasst).
- `connect` prüft vorher, ob `sessionId` noch die gemeldete Session ist (sonst `Session nicht gefunden (kein Host aktiv).`, die bekannte Meldung mit vorhandener Übersetzung). Timeout 5 s wie beim TCP-Connect. Reihenfolge wie beim Plugin-Vertrag: `peer host connected` **vor** dem Resolve.
- Mehrfaches `connect` (Reconnect aus `ClientSession`) schließt einen alten Socket und öffnet einen neuen.
- Unit-Tests mit einem Fake-`WebSocket` (Framing in beide Richtungen, Reihenfolge der Events, Reconnect, `discover` mit `204` → leere Liste).

### 5.2 Erkennung und Freischaltung

- `core/multiplayer/web-host.ts` (neu, klein): `WebHostContext.detect()` liest beim Start das Meta-Tag `pbsim-web-host` und `?k=` aus der URL. Das Token wird in `sessionStorage` gemerkt, damit ein Reload oder ein Wechsel zwischen Seiten es nicht verliert.
- `SessionService.available()` wird zu `isDevMode() || Capacitor.isNativePlatform() || WebHostContext.active`.
- `ensureTransport()`: `usesLan()` → `LanTransport`; sonst `WebHostContext.active` → `WebSocketTransport`; sonst `BroadcastChannelTransport` (Dev).
- Der Start-Screen kann bei aktivem Web-Host-Kontext direkt auf `/multiplayer` springen (der QR-Link zeigt ohnehin dorthin).

### 5.3 Multiplayer-Seite im Web-Gast-Modus

- Kein „Hosten“-Bereich, kein „Webserver öffnen“; nur die Beitreten-Liste mit genau der Session des Hosts (oder „Der Host hat noch keine Session eröffnet …“, solange `/api/session` `204` liefert).
- Ein Tipp auf die Session ruft wie bisher `SessionService.join(info)`. Danach Lobby, Team wählen, Bereit, Kampf: alles bestehender Code.
- Teams: Der Gast braucht ein gültiges Team. Er kann es im Teambuilder der Web-App bauen (läuft im Browser) oder per Datei importieren (`team-file.service`; in Safari über die Web-Fallbacks von Capacitor Filesystem/Share, beim Umsetzen prüfen). Siehe 6.2 zum Speicher.

### 5.4 Optionaler Nickname für Web-Gäste

Nicknames gibt es künftig für alle Spieler im lokalen Multiplayer; Regeln, Speicherung und Host-Prüfung stehen in [multiplayer-concept.md](multiplayer-concept.md), Abschnitt „Nicknames“ (3–16 Zeichen, eine Klasse `PlayerName` für alle). Für Web-Gäste gilt: **Der Nickname ist optional.** (Ursprünglich Pflicht; seit 2026-12-09 optional.)

- **Ersatzname:** Ohne Nickname erscheint ein Web-Gast überall, wo sonst der Nickname steht (Lobby-Sitzliste, Kampf, Turnier, Minispiele), mit dem Label seines Trainer-Sprites (`trainerLabel(avatarId)`, `playerDisplayName()` in `web-host.ts`), genau wie native Spieler. Der Avatar ist auch im Browser wählbar (Einstellungen).
- **Eingabe:** Im Web-Gast-Modus zeigt die Multiplayer-Seite über der Session ein optionales Feld „Nickname“; der Platzhalter und der Hilfetext zeigen den Ersatznamen. „Beitreten“ ist aktiv, wenn das Feld leer ist oder einen gültigen Namen enthält.
- **Speichern:** wie bei nativen Spielern in `localStorage`, beim nächsten Mal vorbelegt. Weil der Speicher pro Origin gilt (6.2), kann er nach einem IP-Wechsel leer sein; dann gilt wieder der Ersatzname.
- **Host-seitige Prüfung:** Der Host verlässt sich nicht auf den Browser. Schickt ein `wN`-Peer ein `hello` mit leerem Namen, setzt `HostSession` das Label des mitgeschickten Avatars ein. Ein nicht leerer Name muss ein gültiger Nickname oder genau dieses Label sein (Labels wie „N“ sind kürzer als 3 Zeichen), sonst lehnt der Host ab („Bitte einen gültigen Nickname eingeben.“). Ein Reconnect mit derselben `clientId` zählt nicht als Kollision.
- **Tests:** `HostSession` nimmt ein `hello` eines `wN`-Peers ohne Nickname unter dem Trainer-Label an und lehnt ungültige Namen ab; `playerDisplayName` / `isAcceptableNickname` in `web-host.spec.ts`.

### 5.5 Minispiele

Die Minispiele (`core/minigames/`, [minigames-concept.md](minigames-concept.md)) gibt es im lokalen Multiplayer als eigenen Session-Modus **„Minispiel“**, für native Gäste und Web-Gäste gleich. Auch der [Online-Server](multiplayer-server-concept.md) bietet sie an (Abschnitt „G. Minigames online“); lokal und online nutzen dieselben Bausteine, nur der Host ist einmal ein Gerät, einmal der Server.

- **Host-autoritativ wie beim Kampf:** Der Host führt die einzige `MinigameSession` (60 Hz, gesäter `MinigameRng`). Die Eingaben eines Gastes kommen über einen neuen `RemoteSeat` an (mit dem Schritt gestempelt, an dem sie passiert sind); ein sendender Sink (wie `FanOutPresenter`: Host-Bildschirm + Broadcast) schickt die Events an alle, der Gast spielt sie mit einem `MinigameEventPlayer` über denselben `DomMinigameSink` ab. Die Spiele selbst bleiben unverändert.
- **Protokoll:** dieselben neuen Nachrichten wie online (`mgStart`, `mgInput`, `mgEvents`, `mgSnapshot`, `mgResult`), als neue Nachrichtenarten in `protocol.ts` (`PROTOCOL_VERSION` steigt). Für Web-Gäste ändert sich am Transport nichts: es sind gerahmte Bytes über den WebSocket wie bei jeder anderen Nachricht.
- **Sitze:** 2–4 Spieler, freie Bahnen füllt der Host mit `NpcSeat`s (Schwierigkeit wählt der Host). **Kein Team nötig**, jeder wählt nur das Pokémon seiner Bahn. Damit sind Minispiele für Safari-Gäste der einfachste Einstieg: der leere Speicher nach einem IP-Wechsel (6.2) stört nicht.
- **Latenz:** Im WLAN / Hotspot liegt die Laufzeit bei wenigen Millisekunden, deutlich weniger als online. Trotzdem zeigt der Gast seine eigene Eingabe sofort an (Knopf gedrückt, eigene Bahn reagiert); Treffer und Punkte kommen nur vom Host. Der Host übernimmt das 150-ms-Fenster für verspätete Eingaben aus dem Server-Konzept, damit lokal und online gleich gewertet wird.
- **Safari-Eingabe:** Touch-Knopf mit `pointerdown` / `pointerup` (nicht `click`, das kommt zu spät), `touch-action: none` und kein Doppeltipp-Zoom auf der Spielfläche; `pointercancel` und `visibilitychange` zählen als Loslassen, damit ein Halte-Spiel (Steinschlag) nicht hängen bleibt. Die erste Nutzergeste („Bereit“) gibt den `AudioContext` frei (6.4).
- **Verbindungsabbruch:** Die Bahn bleibt für die Runde erhalten, ein gehaltener Knopf gilt als losgelassen. Ein Reconnect innerhalb der Runde bekommt `mgSnapshot` und spielt weiter; wer nicht zurückkommt, wird mit seinem bisherigen Punktestand gewertet. Keine NPC-Übernahme mitten in der Runde.
- **Highscores** bleiben lokal auf jedem Gerät (`minigame-score.service`); im Multiplayer zählt nur die Platzierung der Runde.
- **Tests:** `RemoteSeat` gibt Eingaben am gestempelten Schritt frei; eine Runde mit gleichem Seed und gleichen Eingaben ergibt auf Host und Gast dieselbe Rangliste; Gast-Eingaben für fremde Bahnen werden verworfen; `pointercancel` löst ein `up` aus.

## 6. Safari-Besonderheiten

### 6.1 Kein sicherer Kontext

Eine Seite über `http://<LAN-IP>` ist **kein Secure Context**. Damit fehlen in Safari:

| API | Folge | Umgang |
|---|---|---|
| `crypto.randomUUID()` | nicht vorhanden | Der Code hat schon Fallbacks (`team.service`, `custom-battle.service`, `rng.ts`). Bei neuem Code darauf achten. |
| Screen Wake Lock (`navigator.wakeLock`) | nicht vorhanden | Gast-Bildschirm kann ausgehen → siehe 6.3. Hinweis in der Lobby: „Automatische Sperre während des Spiels ausschalten“. |
| Service Worker / PWA-Installation | nicht vorhanden | Kein Offline-Cache; normaler HTTP-Cache reicht. „Zum Home-Bildschirm“ geht trotzdem als Lesezeichen. |
| `navigator.clipboard.writeText` | nicht vorhanden | Kopier-Knöpfe ausblenden oder Fallback. |

### 6.2 Speicher und Origin

- `localStorage` (Teams, Einstellungen) gilt pro Origin `http://ip:port`. Ändert sich die IP (zufälliges Hotspot-Subnetz unter Android 11+, anderes WLAN), ist der Speicher des Gastes **leer**. Teams vom letzten Mal sind dann scheinbar weg.
- Safari löscht per Skript geschriebenen Speicher außerdem nach 7 Tagen ohne Besuch (ITP).
- Folgen für das Design: (1) fester Port, damit wenigstens bei gleicher IP alles bleibt; (2) Team-Export/-Import als Datei muss im Browser funktionieren; (3) **Phase 3:** der Host bietet in der Lobby seine eigenen gespeicherten Teams zum Übernehmen an („Team vom Host leihen“), dafür eine neue Lobby-Nachricht. Ohne das kann ein Gast immer noch schnell ein Team im Teambuilder bauen.

### 6.3 Hintergrund, Sperrbildschirm, Reload

- Wechselt der Gast die App oder geht der Bildschirm aus, friert Safari die Seite ein und schließt den WebSocket. Kommt er zurück, greift der bestehende Reconnect (`ClientSession.reconnect`, gleiche `clientId`) innerhalb der Gnadenfrist von 30 s.
- Verbesserungen für Web-Gäste:
  - `visibilitychange` → sofort neu verbinden statt auf den nächsten Retry-Timer zu warten.
  - Längere Gnadenfrist für WS-Peers (z. B. 120 s). Das `hello` bekommt dafür kein neues Feld: der Host erkennt WS-Peers an der ID `wN`.
  - **Reload / verworfener Tab:** Die `clientId` ist heute pro `ClientSession` zufällig und nur im Speicher. Für Web-Gäste wird sie in `sessionStorage` gehalten, und `SessionService` tritt nach einem Reload automatisch wieder bei (Session-ID ebenfalls in `sessionStorage`). Der Host gibt den Sitzplatz anhand der `clientId` zurück und schickt den Kampfstand nach (vorhandener Mechanismus für Reconnects). Das ist Phase 2.

### 6.4 Lokales Netzwerk, Hotspot, Audio

- **Lokales-Netzwerk-Berechtigung:** Lädt die Seite nicht oder bricht die Verbindung sofort ab, ist die häufigste Ursache eine abgelehnte Berechtigung. Der Host zeigt neben dem QR-Code eine kurze Hilfe (Gast muss im selben WLAN / Hotspot sein, Berechtigung erlauben, unter Windows Netzwerkprofil „Privat“).
- **Hotspot ohne Internet:** iOS bleibt mit dem Android-Hotspot verbunden, auch wenn dieser kein Internet hat, und zeigt nur einen Hinweis. Die lokale Verbindung läuft über das WLAN-Subnetz; mobile Daten stören nicht. Bei Problemen hilft „Automatisch verbinden“ für diesen Hotspot.
- **Audio:** WebAudio und `<audio>` brauchen in Safari eine erste Nutzergeste. Der Tipp auf „Beitreten“ reicht, um den `AudioContext` freizugeben; falls `audio.service` das noch nicht tut, dort `resume()` beim ersten Tipp ergänzen. Range-Support siehe 4.2.

## 7. Sicherheit

Der Server ist nur im lokalen Netz erreichbar, aber im Café-WLAN sieht ihn jeder.

- **Zugangstoken** (zufällig, 128 Bit, einmal pro App-Installation beim ersten `startWebServer` erzeugt und gespeichert: Android als Datei im No-Backup-Verzeichnis der App, Electron als Datei `web-server-token` im `userData`-Verzeichnis; bleibt bis zur Deinstallation gleich, gespeicherte Links und QR-Codes funktionieren also nach einem Neustart weiter) in der QR-URL; der WS-Upgrade verlangt es. Die statischen Dateien sind ohne Token abrufbar (es ist nur die App, keine Nutzerdaten); `/api/session` verrät nur Hostname, Modus und Format.
- WS-Upgrade prüft zusätzlich den `Origin`-Header (muss `http://<eine eigene Adresse>:<port>` sein), damit keine fremde Webseite im selben Netz eine Verbindung aufbaut.
- Höchstens 16 WS-Peers (Turniergröße) und eine Frame-Grenze von 1 MiB (wie `MAX_FRAME_BYTES`); nur `GET`; Pfadprüfung siehe 4.2.
- Der Host validiert wie bisher alles, was ein Gast schickt (`team-validation.ts`, Befehlsprüfung in den Controllern); ein Browser-Gast ist nicht vertrauenswürdiger als ein nativer.
- Der Server läuft nur, solange der Host ihn offen hat; „Webserver schließen“ und das Verlassen der Multiplayer-Session schließen ihn.

## 8. UI auf der Multiplayer-Seite (Host)

- Im Bereich „Hosten“ (Electron und Android) eine neue Karte **„Für Safari / Browser öffnen“** mit dem Knopf **„Webserver öffnen“**. Er ist schon vor dem Hosten nutzbar; Gäste sehen dann „Warte auf Session …“, bis der Host einen Modus eröffnet.
- Läuft der Server: QR-Code groß, darunter die URL als Text (zum Abtippen), eine Auswahl der Adresse, wenn es mehrere gibt (Hotspot zuerst), „Adresse aktualisieren“, Zähler der verbundenen Browser-Gäste, „Webserver schließen“.
- In der Lobby kann der Host den QR-Code jederzeit wieder einblenden (Knopf mit QR-Icon), damit Nachzügler beitreten können.
- Gäste aus dem Browser bekommen in der Sitzliste ein kleines Browser-Symbol (über das Peer-Präfix `w` in `LobbySeat.peer`).
- Texte deutsch über die i18n-Dateien (`multiplayer.webServer.*`), z. B. „Webserver öffnen“, „Mit dem WLAN oder Hotspot dieses Geräts verbinden und den Code mit der Kamera scannen.“, „Kein WLAN oder Hotspot gefunden.“

## 9. Umsetzungsphasen

1. **Electron-Host + `WebSocketTransport` (Kern).** `web-host.mts`, `static-files.mts`, Plugin-Methoden, `LanTransport`-Wrapper, `WebHostContext`, `WebSocketTransport`, Freischaltung in `SessionService`, Multiplayer-Seite (Host-Karte mit QR, Web-Gast-Ansicht mit optionalem Nickname, Abschnitt 5.4), i18n. Testbar ganz ohne Telefon: Electron hosten, Desktop-Browser auf `http://localhost:8642/multiplayer?k=…` als Gast.
2. **Android-Host.** `WebHost`, `HttpConnection`, `StaticFiles`, `WsPeer`, `LanAddresses`, Lebensdauer, Bildschirm an. Safari-Robustheit: `visibilitychange`-Reconnect, längere Gnadenfrist für `wN`, `clientId` in `sessionStorage`, Auto-Rejoin nach Reload.
3. **Minispiele.** `RemoteSeat`, sendender Sink, `MinigameEventPlayer`, `mg*`-Nachrichten, Modus „Minispiel“ in der Lobby, Touch-Eingabe für Safari (Abschnitt 5.5); dieselben Bausteine nutzt später der Online-Server.
4. **Komfort.** „Team vom Host leihen“, Browser-Symbol in der Sitzliste, Hilfe-Texte, optional Gzip.

## 10. Tests und Verifikation

- **Unit (Karma):** `WebSocketTransport` mit Fake-Socket; `WebHostContext.detect()`; `SessionService` wählt den richtigen Transport; `LanTransport` ruft `setWebSession` bei `advertise` / `close`.
- **Electron-Plugin (`npm run test:electron-plugins`):** siehe 4.3.
- **Android (JUnit):** siehe 4.4.
- **E2E (Playwright):** neue Spec, die den Electron-Webserver-Teil (`web-host.mjs`) in Node auf einem freien Port mit dem gebauten `www/` startet, einen Host über einen Test-Hook simuliert oder zwei Browser-Kontexte nutzt, und prüft: Seite lädt über den Server, Gast sieht die Session, Beitritt, Kampf bis zum Ende. Zusätzlich WebKit als Browser (`playwright` bringt WebKit mit), um Safari-Verhalten (MIME, Range, kein Secure Context) nahe am Original zu testen.
- **Geräte-Matrix (manuell):** Android-Hotspot + iPhone Safari (PvP, Koop, Turnier mit zwei Safari-Gästen, Minispiel mit zwei Safari-Gästen + nativem Gast: Tipp- und Halte-Spiel); Electron im Heim-WLAN + iPhone Safari; gemischt mit nativen Android-Gästen; Bildschirm sperren während des Kampfes und nach 20 s / 90 s zurückkehren; Seite neu laden mitten im Kampf; Hotspot erst nach „Webserver öffnen“ einschalten.

## 11. Offene Punkte / Entscheidungen

- **Entschieden (2026-12-07): Der Android-Server wird selbst geschrieben** (siehe 4.4), ohne NanoHTTPD oder eine andere Fremd-Dependency.
- **Entschieden (2026-12-07): Fester Port 8642**, mit Fallback auf den nächsten freien Port.
- **Exakter Web-Root-Pfad im gepackten Electron-Build** beim Umsetzen prüfen (asar).
- **Datei-Import von Teams in Safari** (Capacitor-Web-Fallbacks von Filesystem / Share) beim Umsetzen prüfen.
- **Größe des Web-Builds:** Nur der Start-Bundle wird sofort geladen; Sprites, Sounds und Musik kommen bei Bedarf. Bei schwachem Hotspot kann das erste Laden eines Kampfes trotzdem kurz dauern; [assets-compression.md](assets-compression.md) hilft hier mit.
