# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

The MVP described in `plan.md` §3–21 is implemented: scaffold, resolvers (RTSP/ONVIF/XMEye), go2rtc bridge, encrypted storage, IPC, preload, renderer (viewer/cameras/layout editor), and the NSIS installer all build and a packaged run was smoke-tested (go2rtc came up on `127.0.0.1:1984`, window loaded, process tree tore down cleanly). `plan.md` remains the source of truth for architecture, contracts, and file layout when extending the app. Not yet verified: end-to-end playback against the real ONVIF/XMEye devices from the example JSON (no hardware access in the environment that built this) — the resolver logic was checked line-by-line against the plan's algorithm and the sample payload, but only a live camera can confirm the RTSP/WebRTC stream itself plays.

## What MyLocalCam is

A Windows 11 desktop app (Electron) for viewing local-network cameras (ONVIF, RTSP, XMEye/DVR-IP) in customizable grid layouts. No recording, no cloud, no telemetry, no external server, no tray icon, no background process after close. Windows autostart is available as an opt-in Settings toggle, off by default.

## Stack (per `plan.md` §3)

Electron + electron-vite + React + TypeScript (strict) + TailwindCSS + `react-grid-layout` + Zod + `electron-store` + Lucide React + `electron-builder` (NSIS installer). Media is handled by an embedded `go2rtc.exe` binary — **do not** attempt to implement RTSP/ONVIF/DVR-IP/WebRTC decoding directly in TypeScript; that is explicitly out of scope for the MVP.

Explicitly excluded: FFmpeg, Docker, Express, NestJS, SQLite, third-party auto-launch libraries (use Electron's built-in `app.setLoginItemSettings` instead), tray libraries, any remote server.

## Versioning

Every code change bumps `version` in `package.json`, sized to the change (semver, pre-1.0 so breaking bumps `minor` not `major`):

- **patch** (`0.1.0` → `0.1.1`) — bug fix, small tweak, internal refactor, no behavior/contract change.
- **minor** (`0.1.0` → `0.2.0`) — new feature, new source type/UI, or any change to the `MyLocalCamApi`/IPC/persisted-data contract.
- **major** (once past `1.0.0`) — breaking change to persisted data or the app's user-facing behavior.

Do this as part of the same change, not a separate follow-up commit.

## Commands (planned `package.json` scripts, §17)

```bash
npm run dev              # electron-vite dev
npm run typecheck        # tsc --noEmit
npm run build             # electron-vite build
npm run dist              # typecheck + build + electron-builder --win nsis --x64
npm run dist:portable     # typecheck + build + electron-builder --win portable --x64
```

`npm run dist` must produce `dist/MyLocalCam-Setup-<version>.exe`. Always run `typecheck` and `build` before considering a change complete.

## Architecture (§4, §15)

Three-process Electron split: `src/main`, `src/preload`, `src/renderer`, plus `src/shared` for types/schemas used across the boundary.

- **Main process** owns camera resolution, the go2rtc lifecycle, encrypted storage, and all IPC handlers (`src/main/cameras`, `src/main/bridge`, `src/main/storage`, `src/main/ipc`, `src/main/settings`).
- **go2rtc.exe** (bundled under `resources/go2rtc/go2rtc.exe`, copied via `extraResources` in `electron-builder.yml`) is spawned by the main process on startup and killed on quit. It is the only component that speaks RTSP/ONVIF/DVR-IP. Its HTTP/WebRTC API **must** listen only on `127.0.0.1:1984` — never expose it on the LAN, since local requests to it are unauthenticated.
- **Renderer** never receives raw stream URLs or credentials — only safe view data such as `{ id, name, fitMode, lowStreamName, highStreamName }`. Video playback uses go2rtc's own client (`VideoRTC`, vendored MIT-licensed at `src/renderer/src/lib/video-rtc.js`) connected directly to `ws://127.0.0.1:1984/api/ws?src=<streamName>`, not an iframe — go2rtc's `stream.html` hardcodes native `<video controls>`, which doesn't fit a camera grid. Don't reimplement the WebRTC/MSE negotiation itself; only wrap `VideoRTC` (see `cleanVideoStream.ts`) if further UI customization is needed.
- **go2rtc config must set `api.origin: "*"`** (`go2rtcConfig.ts`). The renderer is a `file://` page, so Chromium always sends `Origin: null` on the WebSocket handshake; go2rtc's default `CheckOrigin` compares that against the request host and silently rejects it — every stream gets stuck "connecting" forever with no client-visible error if this is missing. Safe here because the API only ever listens on `127.0.0.1`.
- **Preload** exposes a single typed `myLocalCam` API (`cameras`, `layouts`, `bridge`, `settings`, `window` namespaces) via `contextBridge`; `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` are required `BrowserWindow` settings.
- **Window is frameless** (`frame: false`). `TopBar.tsx` is the whole custom titlebar: the `drag-region`/`no-drag` CSS classes (`globals.css`) mark what moves the window vs. what's clickable, and `window.myLocalCam.window.{minimize,toggleMaximize,close,isMaximized,onMaximizedChange}` (backed by `src/main/ipc/windowHandlers.ts`) replace the native min/max/close buttons. Any new full-bleed top-level chrome needs the same drag-region treatment or the window becomes undraggable.

Startup/shutdown sequence (§14) is load-bearing: load config → decrypt cameras → resolve unresolved sources → generate `go2rtc.yaml` (via the `yaml` package, never hand-built strings) into `app.getPath("temp")` → spawn go2rtc → wait for the API to respond → open last layout. On close: stop all players → kill go2rtc (with a Windows `taskkill /pid <pid> /T /F` fallback) → delete the temp YAML → `app.quit()`.

## Camera source resolution (§5–§7)

Input contract (`ImportedCamera`): `{ name, xaddrs, username, password, low_quality_url, high_quality_url }`. This is resolved into internal `Camera` / `ResolvedCamera` types with a `sourceType` of `"rtsp" | "onvif" | "dvrip"`. Resolution logic (`resolveCameraSources`) branches on `xaddrs`:

1. **RTSP given directly** — if `low_quality_url`/`high_quality_url` starts with `rtsp://`, use it as-is; inject `username:password` into the URL only if credentials aren't already present (don't duplicate).
2. **ONVIF, no explicit URLs** — if `xaddrs` starts with `http(s)://` and the quality URLs are empty, connect via the `onvif` package, fetch all profiles, sort by resolution (width × height), lowest → `lowSource`, highest → `highSource`. A single profile maps to both.
3. **XMEye (`xm://host:port/:channel`)** — convert to DVR-IP: `dvrip://user:pass@host:port?channel=<n>&subtype=1` (low/secondary) and `...&subtype=0` (high/main). Values in `low_quality_url`/`high_quality_url` that are just metadata (`Channel title`, `Serial number`) must be ignored, not treated as URLs.

Each camera becomes two named go2rtc streams (`<slug>_low`, `<slug>_high`). `CameraCard` defaults every tile to `high` (best quality) and owns its own SD/HD toggle button — quality is no longer tied to grid-vs-expanded; the double-click-to-expand modal is a separate, independent affordance.

## Layouts (§10)

Grid layouts are free-form (`react-grid-layout`), not fixed presets — no artificial limit on camera count or layout count. A camera not present in the currently-selected layout must not open a stream or consume decoding resources. Layout CRUD (create/rename/delete/duplicate/restore default) autosaves on every change.

## Persistence & security (§13, §21 acceptance criteria)

`electron-store` for app data (`cameras`, `layouts`, `selectedLayoutId`, `windowBounds`, `settings`). Credentials are encrypted with Electron's `safeStorage`, never stored or transmitted in plaintext, and never sent to the renderer or written to logs. Acceptance requires: no password ever appears in logs, and no port is ever exposed to other devices on the network (go2rtc bound to loopback only). `applicationStore.getCameras()` skips (doesn't throw on) any camera whose credentials fail to decrypt, so one bad entry can't take down the whole list — this matters now that settings can be imported from another machine/Windows account. The `settings` key (autostart, defaultQuality, unlockPasswordHash) is managed by `src/main/settings` (`passwordService.ts`, `settingsService.ts`).

**Settings export/import** (`settingsHandlers.ts`) dumps/restores `cameras` + `layouts` + `selectedLayoutId` as JSON via native save/open dialogs. Camera credentials stay `safeStorage`-encrypted inside the exported file (never decrypted for export) — which also means an imported backup only resolves cameras correctly on the same Windows user account that created it; on a different machine those specific cameras silently drop out of the list rather than crashing the app. The `settings` key is deliberately excluded from this backup — it's machine-local (autostart preference and password hash shouldn't travel to another machine), and the unlock password hash in particular must never leave via a backup file; don't accidentally start including it in a future change.

## Agent division of labor (§19, project-specific convention)

The plan designates Codex for scaffold/main-process/go2rtc/resolvers/IPC/build, and Claude for architecture review, type review, UI, UX, security review. If working alongside another agent on this repo, avoid editing the same files concurrently — review diffs rather than racing implementation.
