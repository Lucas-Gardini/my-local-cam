# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

The MVP described in `plan.md` §3–21 is implemented: scaffold, resolvers (RTSP/ONVIF/XMEye), go2rtc bridge, encrypted storage, IPC, preload, renderer (viewer/cameras/layout editor), and the NSIS installer all build and a packaged run was smoke-tested (go2rtc came up on `127.0.0.1:1984`, window loaded, process tree tore down cleanly). `plan.md` was the original specification and is no longer in the repository (last version: `git show 4ba9720^:plan.md`); the § numbers below refer to it. Where they differ, the code and this file win. Not yet verified: end-to-end playback against the real ONVIF/XMEye devices from the example JSON (no hardware access in the environment that built this) — the resolver logic was checked line-by-line against the plan's algorithm and the sample payload, but only a live camera can confirm the RTSP/WebRTC stream itself plays.

## What MyLocalCam is

A Windows 11 and Linux desktop app (Electron) for viewing local-network cameras (ONVIF, RTSP, XMEye/DVR-IP) in customizable grid layouts. It never records by itself (short clips only when the user clicks; see Clips), no cloud, no telemetry, no external server (the opt-in remote access below is the only listener on the LAN), no tray icon, no background process after close. Windows autostart is available as an opt-in Settings toggle, off by default.

## Stack (per `plan.md` §3)

Electron + electron-vite + React + TypeScript (strict) + TailwindCSS + `react-grid-layout` + Zod + `electron-store` + Lucide React + `electron-builder` (NSIS installer). Media is handled by an embedded `go2rtc.exe` binary — **do not** attempt to implement RTSP/ONVIF/DVR-IP/WebRTC decoding directly in TypeScript; that is explicitly out of scope for the MVP.

Explicitly excluded: FFmpeg, Docker, Express, NestJS, SQLite, third-party auto-launch libraries (use Electron's built-in `app.setLoginItemSettings` instead), tray libraries, any remote server.

## Versioning

Every code change bumps `version` in `package.json`, sized to the change (semver, pre-1.0 so breaking bumps `minor` not `major`):

- **patch** (`0.1.0` → `0.1.1`) — bug fix, small tweak, internal refactor, no behavior/contract change.
- **minor** (`0.1.0` → `0.2.0`) — new feature, new source type/UI, or any change to the `MyLocalCamApi`/IPC/persisted-data contract.
- **major** (once past `1.0.0`) — breaking change to persisted data or the app's user-facing behavior.

Do this as part of the same change, not a separate follow-up commit.

## Commands (`package.json` scripts)

```bash
npm run dev              # electron-vite dev
npm run typecheck        # tsc --noEmit
npm run lint             # biome
npm test                 # vitest
npm run smoke            # real Electron with a private profile and ports; needs a fresh `build`. Six parts, three at a time: `telas`, `bloqueio`, `cameras`, `cadastro`, `endereco`, `gravacoes`. Network search is answered by fake devices inside the process
npm run test:installed    # CI only: drives the installed app (it would rewrite this PC's autostart entry)
npm run build             # electron-vite build
npm run dist              # typecheck + build + electron-builder --win nsis --x64
npm run dist:portable     # typecheck + build + electron-builder --win portable --x64
npm run dist:linux        # AppImage + deb + rpm, x64 and arm64 (run on Linux)
```

`scripts/journey.cjs` holds the steps a person takes on screen, shared by `smoke.cjs` (build) and `installed.cjs` (installed package, through the DevTools port). `scripts/camera.cjs` is the test camera and `scripts/dvr.cjs` the test DVR (DVR-IP, live and recorded). In CI, `ci.yml` builds, installs and opens the installer, and `release.yml` publishes that same file.

`npm run dist` must produce `dist/MyLocalCam-Setup-<version>.exe`. Always run `typecheck` and `build` before considering a change complete.

## Architecture (§4, §15)

Three-process Electron split: `src/main`, `src/preload`, `src/renderer`, plus `src/shared` for types/schemas used across the boundary.

- **Main process** owns camera resolution, the go2rtc lifecycle, encrypted storage, and all IPC handlers (`src/main/cameras`, `src/main/bridge`, `src/main/storage`, `src/main/ipc`, `src/main/settings`).
- **go2rtc.exe** (bundled under `resources/go2rtc/go2rtc.exe`, copied via `extraResources` in `electron-builder.yml`) is spawned by the main process on startup and killed on quit. It is the only component that speaks RTSP/ONVIF/DVR-IP. Its HTTP/WebRTC API **must** listen only on `127.0.0.1:1984` — never expose it on the LAN, since local requests to it are unauthenticated.
- **Renderer** never receives raw stream URLs or credentials — only safe view data such as `{ id, name, fitMode, lowStreamName, highStreamName }`. Video playback uses go2rtc's own client (`VideoRTC`, vendored MIT-licensed at `src/renderer/src/lib/video-rtc.js`) connected directly to `ws://127.0.0.1:1984/api/ws?src=<streamName>`, not an iframe — go2rtc's `stream.html` hardcodes native `<video controls>`, which doesn't fit a camera grid. Don't reimplement the WebRTC/MSE negotiation itself; only wrap `VideoRTC` (see `cleanVideoStream.ts`) if further UI customization is needed.
- **Never set `api.origin` in the go2rtc config.** The renderer is a `file://` page, so Chromium sends an opaque `Origin` on the WebSocket handshake and go2rtc rejects it: every stream stays "connecting" with no visible error. Instead of opening go2rtc to any origin, `src/main/index.ts` (`onBeforeSendHeaders`) sets `Origin: http://127.0.0.1:1984` only for `/api/ws` sockets of the app's own trusted windows, and cancels every other WebSocket to that port, including all of them while locked. `api.origin: "*"` would let any web page open on the computer reach the cameras.
- **go2rtc hides credentials** (`://***@`) in every address its API returns. `reconcile` in `go2rtcService.ts` compares the masked address and trusts the answer to the `PUT` for the rest, so a change of password alone is still confirmed. When updating go2rtc, update the three binaries, `NOTICE.md`, the digests in `tests/bridgeIntegration.test.ts` and `video-rtc.js` together.
- **Failure causes**: `classifyFailure` (`src/shared/streamFailure.ts`) is the only place that reads go2rtc's error text; it may contain addresses, so only the cause goes further. `watchNegotiation` (`lib/streamFailure.ts`) also reads the successful answers, because an H.265 camera with audio opens with sound only and no error. After a refused password `passwordGuard.ts` allows one attempt per 30 minutes per camera, shared by all windows through `localStorage`: each attempt costs four wrong passwords at the camera. Any new way of opening a stream must respect it.
- **Recovery**: `recovery.ts` holds the rules for reloading a page that fell or hung (every window, through `loadRenderer`), with a limit of falls. The lock lives in the main process, so a reloaded page is still locked. `resume.ts` handles the return from sleep: lock if idle, restart go2rtc (its connections are dead), then the `"resume"` event makes each page call `reconnectAll()`, which respects the password guard.
- **Preload** exposes a single typed `myLocalCam` API (`cameras`, `layouts`, `bridge`, `settings`, `floating`, `remote`, `session`, `window` namespaces) via `contextBridge`; `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` are required `BrowserWindow` settings.
- **Window is frameless** (`frame: false`). `TopBar.tsx` is the whole custom titlebar: the `drag-region`/`no-drag` CSS classes (`globals.css`) mark what moves the window vs. what's clickable, and `window.myLocalCam.window.{minimize,toggleMaximize,close,isMaximized,onMaximizedChange}` (backed by `src/main/ipc/windowHandlers.ts`) replace the native min/max/close buttons. Any new full-bleed top-level chrome needs the same drag-region treatment or the window becomes undraggable.
- **Window position**: `src/main/windowPlacement.ts` holds the rules for monitors that are gone, shared by the main window and the floating camera. Windows does not bring back a window created off-screen.
- **Locking**: every lock goes through `sessionLock.ts` (`lockNow`/`systemLocked`), which does nothing without a password. The system lock comes from `powerMonitor`'s `lock-screen` on Windows and, on Linux, where Electron never emits it, from a `dbus-monitor` process that exists only while the option is on (`linuxScreenLock.ts`). Every password check goes through `unlockAttempts` (`settingsService.ts`): one at a time, with a growing wait saved in the machine-local `settings.failedUnlocks`. Keep `scrypt` asynchronous, and call `assertUnlocked()` after awaiting it.
- **Offline alerts** (`src/main/alerts`, opt-in per camera, machine-local): every 30 s a bare TCP connection to each device, one per address. Never open a stream or log in for this: it would cost bandwidth and wrong-password attempts. `offlineAlerts.ts` holds the rules with no Electron dependency (tolerance, one notice for falls together, sleep, no names while locked).
- **Picture position** (`src/shared/orientation.ts`): turned clockwise, then mirrored as seen on screen, saved per camera. CSS, zoom, photos, the floating camera, the remote page and the PTZ directions all follow it; anything new that draws a camera must too.
- **Panel and monitors** (`monitors.ts`, `stayAwake.ts`, `windowHandlers.ts`): machine-local `settings.panel`, `settings.monitors` and `settings.reopenMonitors`. Full screen is the page's own (`requestFullscreen`), the same as F11, never `setFullScreen`. Holding the screen on never suspends the idle lock, and ends when the app locks. Layout rotation in an extra window is not remembered as its layout.
- **Photos** (`src/main/photos`, `lib/photos.ts`): with `settings.photoFolder` (machine-local) the main process writes the PNG, never replacing a file. The page never sends a path: the folder comes only from the system dialog. Without a folder, a photo goes through the browser download and its save dialog.
- **Clips** (`src/main/clips`): the user decided that recording exists only by hand, from the expanded camera, one at a time, up to 5 minutes. Do not add schedules, motion recording or retention. The main process copies go2rtc's `stream.mp4` of the stream already on screen (no second login) to `photoFolder`. `mp4.ts` never touches the video: at the end it appends one ordinary index and hides the fragment headers, so an unfinished file still plays. The clip ends on lock, quit, page loss or leaving the camera; `shutdown` waits for its index before stopping go2rtc.
- **Recordings of the DVR** (`src/main/recordings`, XMEye only): `dvr.ts` speaks the part of DVR-IP that go2rtc lacks (file list 1440, playback 1424/1420/1426) and only separates frames, never decodes. `playback.ts` sets the pace and skips ahead when a DVR ignores the start time. `relay.ts` hands it to go2rtc as a `dvrip://` camera on loopback, with a random key per session. The DVR is connected only while someone watches, and one refused password goes to `passwordGuard`. Times are the DVR's own clock, never converted. File names and addresses stay in the main process. Go2rtc cannot ask ONVIF Profile G for a start time, so ONVIF has no recordings yet.
- **Update notice** (`src/main/updates`) is the app's only internet request: the redirect of GitHub's `releases/latest` page, with a fixed `User-Agent`. Do not use the API: it allows 60 requests an hour per IP. On by default, but `settings.updateCheck` stays absent until the user answers `UpdateQuestion`, and nothing is requested before that. Only the version number is read from the answer; the link is built by the app. It never downloads or installs. Automatic failures stay silent.
- **Floating camera** (`src/main/floating`, opt-in, off by default) is an always-on-top, click-through, non-focusable window running `FloatingCamera.tsx` (`index.html#flutuante`). `floatingCamera.ts` holds the rules with no Electron dependency; `index.ts` wires windows and `globalShortcut`. The window exists only while visible. Never call `destroy()` on it directly: the page must unmount the player first (`"closing"` event), or go2rtc keeps the WebRTC consumer until it times out. It must close, and release the shortcuts, on lock/disable/main window close. While it is visible, the idle lock is suspended (`idleLock.ts`). Its state lives in the machine-local `floating` store key, outside backups.
- **Remote access** (`src/main/remote`, opt-in, off by default) is the single exception to loopback-only. `server.ts` is a separate HTTP/WebSocket server (port 8377+) that serves a fixed page and relays video of the shared cameras; go2rtc stays on `127.0.0.1`. Keep it view-only: never add a route that changes anything, never forward client messages to go2rtc other than the two in `requestSchema`, never send stream names, sources or credentials. Every request needs a paired device (`access.ts`: one-time code, hashed token, 30 days since last use), a private address and, for POST/WebSocket, the same origin. Locking, unsharing, revoking or disabling must end active streams through `sweep()`/`close()`. The page (`remote/page`) is plain JS with no build step, for TV browsers.
- **Automatic adaptive quality** (`src/main/gpuMonitor.ts`, Windows only): `settings.adaptive` is `boolean | "auto"`. In `"auto"`, every 5 s the main process reads Windows' per-process GPU counters in-process (`gpuCounter.ts`, PDH through `koffi`, under 1 ms) and `gpuLoad.ts` holds the thresholds. Never spawn a tool to poll this. `koffi` is loaded only when the mode is chosen, and a read failure hides the option. The state reaches the renderer through `AppPreferences` (`gpuReadable`, `gpuBusy`); `adaptiveNow` decides.
- **Linux**: go2rtc is picked by platform/arch (`go2rtcPath.ts`); without a password vault, `vault.ts` falls back to Electron's fixed key and the UI warns; autostart is a `.desktop` file (`linuxAutostart.ts`). On Wayland the app starts itself once more with `--ozone-platform=x11` (`x11Relaunch.ts`): native Wayland ignores window positions and always-on-top, and `app.commandLine` is read too late to choose it.

Startup/shutdown sequence (§14) is load-bearing: delete any legacy temp YAML → decrypt and atomically migrate every camera connection → spawn go2rtc with a non-sensitive inline `-c` configuration → wait for the loopback API → register all streams through that API from memory → open the last layout. If any stored camera cannot be decrypted, leave the store untouched, do not start go2rtc, show a sanitized error, and exit. On close: stop all players → kill go2rtc (with a Windows `taskkill /pid <pid> /T /F` fallback) → remove any legacy temp YAML → `app.quit()`.

## Camera source resolution (§5–§7)

Input contract (`ImportedCamera`): `{ name, xaddrs, username, password, low_quality_url, high_quality_url }`. This is resolved into internal `Camera` / `ResolvedCamera` types with a `sourceType` of `"rtsp" | "onvif" | "dvrip"`. Resolution logic (`resolveCameraSources`) branches on `xaddrs`:

1. **RTSP given directly** — if `low_quality_url`/`high_quality_url` starts with `rtsp://`, use it as-is; inject `username:password` into the URL only if credentials aren't already present (don't duplicate).
2. **ONVIF, no explicit URLs** — if `xaddrs` starts with `http(s)://` and the quality URLs are empty, connect via the `onvif` package, fetch all profiles, sort by resolution (width × height), lowest → `lowSource`, highest → `highSource`. A single profile maps to both. A DVR/NVR lists the profiles of every channel: `channelProfiles` keeps only those of one video source, for SD, HD and PTZ alike. The channel is 1-based and travels in the address itself (`#channel=N`, absent for the first; `src/shared/dvr.ts`).
3. **XMEye (`xm://host:port/:channel`)** — convert to DVR-IP: `dvrip://user:pass@host:port?channel=<n>&subtype=1` (low/secondary) and `...&subtype=0` (high/main). Values in `low_quality_url`/`high_quality_url` that are just metadata (`Channel title`, `Serial number`) must be ignored, not treated as URLs.

**Network search** (`discovery.ts`): only when the user asks. ONVIF goes out through one socket per local network; XMEye is a DVR-IP message 1530 broadcast to UDP 34569, answered with 1531 plus JSON (checked against a real 4-channel DVR). Everything received is untrusted: the address always comes from the sender. `identify()` is the only query sent without a click: a password-free ONVIF probe straight to registered cameras that still have no `deviceId`.

**A camera that changed IP** (`relocation.ts`, `findAgain`/`confirmMove`): `deviceId` is stored inside `connectionEncrypted` and never reaches the renderer, which only gets `findable`. Any device can copy it, so nothing moves before the user sees both addresses and agrees, and `confirmMove` accepts only the address just suggested. Moving swaps the host in the text of the addresses, for every camera of that host.

**Connection test**: `go2rtcService.probe(source, true)` also brings one frame through go2rtc's `frame.mp4`, by the name already registered, so there is no second login. Do not use `frame.jpeg`: it needs FFmpeg.

**DVR registration** (`DvrChannels.tsx`, `lib/dvrScan.ts`): `listDvrChannels` gives the addresses, the renderer tests one channel at a time in SD and stops at the first refused password, since DVRs lock the user. Saving goes through `importJson`. `updateDevice` (`cameraRepository.ts`) also passes a new username or password on to the cameras of the same device that had the old one.

Each camera becomes two named go2rtc streams (`<slug>_low`, `<slug>_high`). The quality of each tile comes from `chooseQuality` (`lib/player.ts`): the manual SD/HD choice (saved as `quality` in the layout tile, always wins), the adaptive mode, `smallTiles` (`lib/tileSize.ts`: SD below 480 real pixels, on by default through `smallTilesInSd`) and the `defaultQuality` setting (`high` unless changed). The grid mounts only after being measured, or every small tile would open HD first. `CameraCard` only shows the toggle; a change made on the expanded camera is temporary and lives in `ViewerPage`.

## Layouts (§10)

The layout rotation (`lib/rotation.ts`) is saved in the `localStorage` of the main window only.

Grid layouts are free-form (`react-grid-layout`), not fixed presets — no artificial limit on camera count or layout count. A camera not present in the currently-selected layout must not open a stream or consume decoding resources. Layout changes (create, delete, duplicate, tiles, columns) are saved at once; the name is saved on `Enter` or when the field loses focus. Removing a layout or a camera can be undone for a few seconds: `src/main/storage/removals.ts` holds it in main-process memory only (never the renderer) and is cleared on lock and backup restore.

## Persistence & security (§13, §21 acceptance criteria)

`electron-store` holds app data (`cameras`, `layouts`, `selectedLayoutId`, `windowBounds`, `settings`, `floating`, `remote`). Each persisted camera exposes only non-sensitive metadata and one `connectionEncrypted` blob; `xaddrs`, username, password, and both resolved sources are encrypted together with Electron `safeStorage`/Windows DPAPI. Cameras are decrypted only into main-process memory and never sent to the renderer or logs. A boot migration converts the v0.5 `credentialsEncrypted` plus plaintext connection fields as one atomic list replacement; any failure is fatal and leaves the old file unchanged. Acceptance requires that neither the store nor the go2rtc command line/temp files contain connection data, and that go2rtc remains loopback-only. The `settings` key (autostart, defaultQuality, unlockPasswordHash) is managed by `src/main/settings` (`passwordService.ts`, `settingsService.ts`).

**Settings export/import** (`settingsBackupService.ts` + `settingsHandlers.ts`) uses a versioned `{ format: "mylocalcam-backup", version: 1 }` JSON containing plaintext camera connections, layouts, the selected layout, and the visual preferences. With a password (10+ characters), `portable.ts` seals it as `mylocalcam-protected` (scrypt + AES-256-GCM). Without one, the file is plaintext, deliberate for portability, and requires a native warning confirmation before choosing a save path. Import validates/decrypts the complete candidate before the atomic store replacement; v0.5 encrypted backups remain supported when opened under the originating Windows account. The rest of the machine-local `settings` key (including the unlock password hash) remains excluded.

## Agent division of labor (§19, project-specific convention)

The plan designates Codex for scaffold/main-process/go2rtc/resolvers/IPC/build, and Claude for architecture review, type review, UI, UX, security review. If working alongside another agent on this repo, avoid editing the same files concurrently — review diffs rather than racing implementation.
