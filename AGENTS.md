# AGENTS.md

Context file for any AI coding agent (or future me) working on this project.
Read this first. Update it when decisions change.

Last full update: 2026-12-18 (installer, first-start setup wizard, OpenAI-compatible LLM support).
Earlier: 2026-10-10 / 2026-10-11 (camera framing, drag, zoom, push-to-talk).

## What this project is

**desktop-assistant**: an always-on-top, transparent desktop "pet" app for Windows 11.
It shows a 3D **VRM avatar** floating over other apps. You talk to it (typed or voice), a **local LLM**
(Ollama or any OpenAI-compatible server) answers, and the avatar speaks with lip movement and facial expressions.

Goal: everything runs **locally** (no cloud), on a normal laptop with no dedicated GPU, and end users
should be able to install and use it without Node.js, a terminal, or manual setup.

## Current status

| Part | Status |
|---|---|
| Windows installer (`npm run dist` → NSIS, per-user, no admin) | Built on 2026-12-18: `dist/Desktop Assistant Setup 0.1.0.exe` (~128 MB). Unpacked build (`dist/win-unpacked`) was tested; the installer itself was not run on a clean machine |
| First-start setup wizard (`setup.html` + `setup.js`) | Works in dev and in the packaged unpacked app, driven with CDP + mock servers on 2026-12-18 |
| OpenAI-compatible LLM backend (LM Studio / llama.cpp / vLLM / etc.) | Works end to end with a mock server; not tried with real LM Studio/llama.cpp yet |
| Ollama native backend | Same code as before but moved into `callLlm`/`callOllama`; **not retested against a real Ollama** after the refactor |
| Auto-install Ollama + pull `qwen3.5:4b` | Code written (`/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`, streaming `/api/pull` progress); **not run against the real download/installer yet** |
| VoiceStudio detection + optional voice | Detection works with a mock (assumed `/v1/audio/voices` shape); real VoiceStudio was not running during the 2026-12-18 tests |
| Transparent overlay window, click-through | Works |
| VRM avatar, blink, expressions, arms down | Works (packaged app loads three + `@pixiv/three-vrm` + avatar) |
| Text chat + TTS + lip sync + gestures (dev flow) | Works (re-verified with mock LLM + mock TTS returning a silent WAV) |
| Voice output fallback: Windows `speechSynthesis` | Works (unchanged) |
| Voice input (push-to-talk): mic button, `Alt+Shift+Space` | Works in the scripted test with a fake microphone; **not tried with a real voice yet** |
| Camera framing, drag, zoom | Works in scripted tests; not confirmed by hand |

## About the user (how to help)

- Student in software engineering, **beginner**. Explain *why*, not just *what*. Keep steps small.
- Wants answers in **English**.
- Web developer background (Next.js, Laravel, Tailwind). JavaScript is comfortable; Rust/Python less so.
- Prefers that code is written directly into this folder, then told how to run it.
- Be honest about what is untested. An agent with shell access **can** run the app here (see "How to test"),
  so test before claiming something works.
- Licencing: the bundled VRM is for personal use only ("not for redistribution"). Keep it git-ignored and do not
  publish it in public GitHub Releases; if the installer is ever shared publicly, swap in a licensed avatar.
- Voice for now: keep **VoiceStudio optional** (no embedded Piper/whisper yet).

## Environment

- OS: Windows 11 Home. Laptop: Asus Zenbook 14 (UM3406HA).
- CPU: AMD Ryzen 7 8840HS (8 cores / 16 threads). GPU: AMD Radeon 780M, **integrated only, no NVIDIA**.
  So everything AI runs on the **CPU**. Do not assume CUDA.
- RAM: **16 GB** (15.3 GiB usable). It was 94% full during development, so memory is the tight resource.
- Display: 1920x1200 at 150% scaling. The overlay window is 540x800 here (810x1200 real pixels); the avatar picture inside it is 400x640 at normal size.
- Project path: `C:\Users\Asus\Desktop\projects\desktop-assistant`
- Installed: Node 25.6.0, npm 11.17.0, Bun 1.4.3, Ollama (with `qwen3.5:4b`), VoiceStudio 0.5.6 desktop app. `gh` is not installed.
- Packages: `npm install` was used on 2026-12-18; `package-lock.json` exists. Both `package-lock.json` and `bun.lock`
  were updated for `electron-builder`; `package.json` has `"trustedDependencies": ["electron"]`.
- `electron` moved from `dependencies` to `devDependencies`; `electron-builder` ^26.18.0 is a devDependency.
  Production dependencies in the app are `three` and `@pixiv/three-vrm`.
- npm 11 warns `electron-winstaller@5.4.0` install script not allowed; it is only for Squirrel targets and does not affect the NSIS build.
- Model file: `1973449770481441636.vrm` in this folder (user's own avatar, git-ignored). It is a **VRM 0.x** model.
  `python`/`rust` not needed.

## Files

| File | Role |
|---|---|
| `package.json` | Scripts (`start`, `dist`), `trustedDependencies`, `electron-builder` NSIS config (`build` field) |
| `main.js` | Electron main process: config load/save, setup wizard backend (engine discovery, Ollama install/pull, VoiceStudio detection, avatar copy, disk space), single-instance lock, overlay window, click-through, drag, global shortcuts, permissions, `app://` protocol, LLM adapters (`callLlm`), TTS/STT IPC |
| `preload.js` | Safe bridge: `window.overlay` (`setIgnore`, `chat`, `tts`, `transcribe`, `onTalkToggle`, `dragStart`, `dragEnd`, `quit`, `uiConfig`) and `window.setup` (wizard APIs + progress events) |
| `index.html` | Transparent overlay page, chat bar (`#ui`), import map for `three` and `@pixiv/three-vrm` |
| `renderer.js` | three.js scene, VRM loading from `app://local/__avatar__/avatar.vrm`, blink / expressions / mouth, gestures, drag/zoom, prompt, chat flow, TTS playback, push-to-talk |
| `setup.html` | First-start wizard markup + inline CSS (dark UI, Welcome → AI chat → Voice → Avatar → Done) |
| `setup.js` | Wizard logic: auto-detection, Ollama auto-setup + progress, OpenAI URL test, voice selection, avatar picker, finish summary |
| `1973449770481441636.vrm` | Default avatar (git-ignored; copied into the installer via `extraResources` as `resources/avatar.vrm`) |
| `README.md` | End-user install/setup guide + developer docs |
| `AGENTS.md` | This file |
| `dist/` | Build output (git-ignored) |

## First-start setup wizard (added 2026-12-18)

- Triggered when `%APPDATA%\desktop-assistant\config.json` is missing or `setupDone !== true`.
  `loadSettings()` strips a UTF-8 BOM before `JSON.parse` (users may edit with older Windows editors).
- Wizard is a normal framed 700x720 window loading `app://local/setup.html` with the same `preload.js`.
  Closing it without finishing quits the app. After `setup:finish` writes config, it waits 300 ms, opens the overlay, then closes.
- **Step 1 — AI chat** (`initLlm()` in `setup.js`):
  - On entry, in parallel: `setup:info`, `setup:detect-engines`, `setup:disk-space`.
  - `detect-engines` probes Ollama (`GET http://localhost:11434/api/tags`), and common OpenAI-compatible ports
    1234 (LM Studio) and 8080 (llama.cpp) via `GET /v1/models`. Results select the initial radio (Ollama if up,
    else first OpenAI-compatible server, else Ollama "not detected" with install box). Warns if free disk < 6 GB.
  - Ollama card: URL field + Check, model `<select>` from `/api/tags`, and a pull input (default `qwen3.5:4b`).
    If not detected: **Set up Ollama automatically** → `setup:install-ollama`.
  - OpenAI-compatible card: URL field + Test connection; normalizes `host:port`, `/v1`, `/v1/chat/completions`.
    Lists models via `/v1/models` into a `<datalist>`; model field accepts a custom name if the server lists none.
  - Skip card: saves provider `ollama` with defaults; overlay shows reachability error until the user configures it.
  - Validation on Continue re-tests the selected engine; errors stay inline under the step.
- **Step 2 — Voice**: probes `GET {voiceStudioUrl}/v1/audio/voices` (falls back to `/v1/models`, then `["default"]`).
  Parses array / `{voices}` / `{data}` items as string or `{id|voice_id|name}`. If found, lists voices
  (preselects `d0510de3`, then `default`, else first) and a checkbox (default on). If not found: Retry button,
  "Open VoiceStudio page" (opens `https://github.com/debpalash/VoiceStudio/releases`), and Continue without voice.
  Saving `voiceEnabled: false` hides `#mic` in the overlay and does not register the talk shortcut.
- **Step 3 — Avatar**: bundled default is already copied to `userData/avatar.vrm` by `ensureAvatar()`.
  "Choose my own .vrm file…" uses `dialog.showOpenDialog` and copies over `avatar.vrm` (no backup of the default;
  deleting `userData/avatar.vrm` restores the bundled default on next start).
- **Done**: summary rows, **Finish setup** → `setup:finish` validates provider/baseUrl/model and writes config.

### Ollama auto-install (`main.js` `setup:install-ollama`)

1. Probe `http://localhost:11434/api/tags`; if up, done.
2. If `ollama.exe` already exists (`%LOCALAPPDATA%\Programs\Ollama\ollama.exe` or `%ProgramFiles%\Ollama\ollama.exe`):
   spawn `ollama.exe serve` detached/hidden and poll up to ~12 s (24 x 500 ms).
3. Otherwise download `https://ollama.com/download/OllamaSetup.exe` to `app.getPath("temp")/OllamaSetup.exe`
   (cached if > 1 MB; `.part` file + rename; progress events `setup:progress` phase `download`), then run it with
   `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART` (Ollama's installer is Inno Setup; per-user into `%LOCALAPPDATA%\Programs\Ollama`).
   Delete the installer after success. Start server with `ollama serve` if still down.
4. Wizard then probes again; if `qwen3.5:4b` is missing it calls `setup:pull-model` (`POST /api/pull`
   `{name, stream:true}`, parses NDJSON, maps statuses in `pullStatusText`, progress bar fills from `completed/total`).
- Events: main sends `setup:progress` `{phase, status, percent, ...}` to the wizard sender only; throttled ~100 ms in main.
- **Not verified against the real network installer yet.** The silent flags came from Ollama's official `install.ps1`
  and winget manifest (`/VERYSILENT /RESTART /SUPPRESSMSGBOXES` family). If a real install fails, fallback is to launch
  the installer visibly and wait for it.

### Config (`%APPDATA%\desktop-assistant\config.json`)

```json
{
  "setupDone": true,
  "llmProvider": "openai",            // "ollama" | "openai"
  "llmBaseUrl": "http://localhost:1234/v1",
  "llmModel": "model-name",
  "voiceEnabled": true,
  "voiceStudioUrl": "http://127.0.0.1:3900",
  "ttsModel": "tts-1",
  "ttsVoice": "default",
  "ttsLanguage": "",
  "sttModel": "whisper-1",
  "sttLanguage": "en",
  "talkShortcut": "Alt+Shift+Space"
}
```

- Env overrides (applied in `loadSettings`): `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, `OLLAMA_URL` (forces provider
  `ollama`), `OLLAMA_MODEL`, `VOICESTUDIO_URL`, `TTS_MODEL`, `TTS_VOICE`, `TTS_LANGUAGE`, `STT_MODEL`, `STT_LANGUAGE`,
  `TALK_SHORTCUT`, `TTS_TIMEOUT_MS`, `STT_TIMEOUT_MS`.
- `DESKTOP_ASSISTANT_USER_DATA` env var redirects `app.setPath("userData", ...)` before app ready (dev/tests).
- Re-run setup: delete `config.json` (+ `avatar.vrm` to restore default). There is no settings UI yet.

### LLM adapters (`main.js`)

- Provider `"ollama"`: `POST {base}/api/chat` (same body as before: `stream:false`, `keep_alive:"30m"`,
  `options.num_ctx:2048`, `think:false` with retry without `think` if the error mentions think). Timeout 300 s.
- Provider `"openai"`: `POST {normalizeOpenAiBase(base)}/chat/completions` body `{model, messages, stream:false}`,
  reads `choices[0].message.content` (string or parts array), strips reasoning tags via RegExp built from pieces
  (`openTag`/`closeTag`; avoids writing the literal tag, which got mangled once), trims. Timeout 300 s.
- `normalizeOpenAiBase`: adds `http://` if missing, strips trailing `/`, strips `/chat/completions`, appends `/v1`
  if missing. `normalizeOllamaBase`: adds `http://`, strips trailing `/` and trailing `/v1`.
- Overlay `chat` IPC error: "Could not reach Ollama / the OpenAI-compatible server (base, model). ..." using `shortError`.
- Renderer does not know which provider is active; it just receives text with tags.

### Voice on/off in the overlay

- `preload.js` exposes `window.overlay.uiConfig()` → `ipcMain.handle("ui-config")` returns `{voiceEnabled}`.
- `renderer.js` hides `#mic`, sets `voiceEnabled = false`, guards `startListening()` and the talk-toggle handler.
- `main.js` only registers `talkShortcut` if `settings.voiceEnabled`; `Ctrl+Shift+Q` always registered.
- If voice is off or VoiceStudio is closed at runtime, `speak()` still tries VoiceStudio then falls back to
  `speechSynthesis` (unchanged); mic is hidden.

## Packaging (electron-builder, added 2026-12-18)

- `package.json` → `"dist": "electron-builder --win nsis"`, output in `dist/` (git-ignored):
  `dist/win-unpacked/`, `dist/Desktop Assistant Setup 0.1.0.exe` (~128 MB), blockmap, `latest.yml`.
- NSIS config: `oneClick: true`, `perMachine: false` (per-user, no admin prompt), desktop + Start menu shortcuts,
  `shortcutName: "Desktop Assistant"`. No icon configured yet → default Electron icon. Not code-signed → SmartScreen warning.
- `files`: `main.js`, `preload.js`, `index.html`, `renderer.js`, `setup.html`, `setup.js`, `package.json`.
  Production `node_modules` (`three`, `@pixiv/three-vrm`) are included automatically by electron-builder.
- `extraResources`:
  - `1973449770481441636.vrm` → `resources/avatar.vrm` (default avatar; requires the file to exist at build time)
  - `node_modules/three/examples/jsm` → `resources/three-addons`
- **Gotcha fixed:** electron-builder excludes `node_modules/three/examples` from `app.asar` (its default node_modules
  prune drops example folders). GLTFLoader then 404s and the avatar never loads in the packaged app. Fix: copy
  `three/examples/jsm` via `extraResources`, and in `app://` handler map paths starting `/node_modules/three/examples/jsm/`
  to `process.resourcesPath/three-addons` when `app.isPackaged` (dev still serves from project `node_modules`).
- **`app://` protocol** now uses `fs.promises.readFile` and a MIME map instead of `net.fetch(fileURL)`: `fs` reads inside
  `app.asar` transparently; `net.fetch` did not. Path traversal checks use `path.relative(root, file)` not `startsWith`.
  Special route `/__avatar__/avatar.vrm` serves `userData/avatar.vrm` (calls `ensureAvatar()`).
- **Avatar path:** `ensureAvatar()` copies bundled default (`process.resourcesPath/avatar.vrm` packaged, or project
  `1973449770481441636.vrm` dev) to `userData/avatar.vrm` if missing. `renderer.js` constant `MODEL_FILE =
  "app://local/__avatar__/avatar.vrm"`. Wizard "choose avatar" copies chosen file over `userData/avatar.vrm`.
- **Single instance:** `app.requestSingleInstanceLock()`; second launch focuses existing overlay/setup window.
- Packaging test results 2026-12-18 (unpacked `dist/win-unpacked/Desktop Assistant.exe` with isolated userData):
  wizard loads from asar, detects mock OpenAI (1234)/VoiceStudio (3900), copies avatar from resources, overlay renders
  avatar 400x640 via `three-addons`, chat round-trip works with mock LLM + silent mock TTS, no console errors.
  The `.exe` installer itself was not run (to avoid installing on the dev machine); signing/uninstall not tested.

## Flow of one message

0. First start: wizard writes `config.json`, copies `avatar.vrm`, then opens the overlay. `ensureAvatar()` runs on every start.
1. Voice input: hold `#mic` (or toggle `Alt+Shift+Space` if `voiceEnabled`). `startListening()` records via `MediaRecorder`;
   on release `handleRecording()` → `window.overlay.transcribe(bytes, mimeType)` → `ipcMain.handle("transcribe")` uploads to
   VoiceStudio → `sendMessage(text, true)` continues below.
2. Typed: `Enter` in `#input` → `sendMessage(text, false)`.
3. `window.overlay.chat(history)` → `ipcMain.handle("chat")` → `callLlm(messages)` → Ollama native or OpenAI-compatible adapter.
4. Reply `[happy][wave] Hello!` → renderer strips every `[word]` tag, uses first emotion and first known gesture, shows text.
5. `speak(reply, onStart)` → `window.overlay.tts(reply)` → VoiceStudio `POST /v1/audio/speech` (WAV) or fallback `speechSynthesis`.
6. WAV plays through `AnalyserNode`; `updateFace()` drives `aa` from RMS volume; `onStart` triggers `playGesture()`.

## How it works (design decisions)

- **Overlay window**: `transparent`, `frame: false`, `alwaysOnTop` at `"screen-saver"`, `skipTaskbar`, fixed 540x820
  cut to screen work area; starts bottom-right; never resizes. Not `focusable:false` (chat input needs focus).
- **Click-through**: starts with `setIgnoreMouseEvents(true, { forward: true })`; `renderer.js` raycasts on mousemove
  and checks `#ui`, turning click-through off only over the avatar or UI.
- **Network calls in main** to avoid CORS (LLM, TTS, STT, setup probes/downloads). IPC via context-isolated preload.
- **Ollama/LLM output format**: system prompt requires one emotion tag `[happy] [sad] [angry] [surprised] [neutral]`,
  optionally one gesture tag `[wave] [nod] [shake] [think] [bow] [cheer]`, then 1–2 short sentences. Renderer removes all
  `[word]` tags (unknown ignored). VRM 0.x expressions: Joy/Angry/Sorrow/Fun renamed `happy`/`angry`/`sad`/`relaxed`;
  no `surprised` (shows neutral). Expression resets after ~6 s.
- **Camera framing**: `camera.position.set(0, 0.68, 4.29)`, `lookAt(0, 0.68, 0)`, FOV 30; STAGE 400x640, `UI_SPACE` 126.
  Hat top 7 px, feet 514 px; 3-line bubble starts 524 px. Longer bubbles cover feet.
- **Performance on CPU**: 30 FPS cap, `setPixelRatio(1)`, chat history trimmed to last few turns.
- **Body pose/gestures**: `REST_POSE` lowers T-pose arms (`left +1.2`, `right -1.2` z). `GESTURES` holds `seconds` and
  `pose(t)`; `updateBody()` blends rest → gesture → rest over `GESTURE_BLEND` 0.35 s, writes normalized humanoid bones
  with order `"ZYX"`. Numbers are for VRM 0.x; `updateBody()` flips x/z when `metaVersion !== "0"` (VRM 1.0 untested).
  To add a gesture: add to `GESTURES` and describe tag in `SYSTEM_PROMPT`. Gesture starts when voice starts.
- **Autoplay**: `main.js` sets `autoplay-policy=no-user-gesture-required`.
- **Zoom**: wheel handler in `renderer.js` changes `zoom` (min 0.5, max bounded by window: `min(innerWidth/400, (innerHeight-126)/514)` ≈1.31 here)
  and `layoutAvatar()` sets CSS size/position; feet stay `UI_SPACE` above window bottom. 400 ms `zoomUntil` grace keeps
  window clickable after a step. Wheel over `#ui` ignored. `updateHover()` converts mouse coords into canvas rect for raycast.
  Avatar buffered at 400x640 always; zoom is CSS-only (slightly softer at max, no extra render cost).
- **Drag**: `pointerdown` on avatar → `drag-start`; main polls `screen.getCursorScreenPoint()` every 16 ms and moves
  the window; `pointerup/cancel/blur`/mousemove with no buttons → `drag-end`. Main always passes stored `windowSize`
  to `setBounds` (150% scaling issue). Page zoom reset on `did-finish-load`. Position/size not saved.
- **Emergency quit**: `Ctrl+Shift+Q` global shortcut and red `✕` button.
- **VoiceStudio** (TTS + STT): optional external desktop app, must be open on port 3900; endpoints `/v1/audio/speech`
  (JSON `{model,input,voice,response_format:"wav"}`, optional `language`) and `/v1/audio/transcriptions` (multipart
  `file`, `model`, `language`). Main passes WAV bytes to renderer; fallback `speechSynthesis` when VoiceStudio errors/times out.
  `TTS_TIMEOUT_MS` 120 s, `STT_TIMEOUT_MS` 60 s. Detail: VoiceStudio is AGPL; we only call its HTTP API, never bundle it.
  `TTS_VOICE` default is now `"default"` (was the user's clone ID `d0510de3`); wizard preselects `d0510de3` when present.
  `TTL`/STT measured timings from 2026-10-10 remain valid (4.7–6.2 s TTS, 1.7–2.6 s STT on CPU).
- **Push-to-talk**: microphone opened per recording via `getUserMedia` + `MediaRecorder` (webm/opus), track stopped after;
  recordings < 400 ms ignored; auto-off after 30 s; `busy` prevents overlap while transcribing/thinking; starting to listen
  stops avatar speech (`speakId++`, `stopSpeaking()`). Shortcut is a toggle because Electron globalShortcut has no keyup.
  Microphone permission handler allows `media` without video and refuses everything else.
- **VoiceStudio setup on this machine** (from 2026-10-10): VoiceStudio 0.5.6, port 3900, Fast pack (OmniVoice),
  voices `default`, `d0510de3` (user's clone), `demo0001`; STT active engine faster-whisper `faster-whisper-base`.
  Not re-verified on 2026-12-18 because the app was not running (requests to 127.0.0.1:3900 timed out).

## Resource budget (16 GB RAM)

Windows ~4–5 GB, Electron overlay ~0.5 GB, 4B LLM ~3–4 GB, VoiceStudio ~1 GB idle if open. Setup wizard adds one small
window only during setup. Packaged installer ~128 MB; model (~3 GB) and VoiceStudio models are not bundled. Avoid 12B+ models.

## Run / build

```bash
npm install
npm start                  # dev; first run opens the setup wizard (no Node/terminal needed for end users after dist)
npm run dist               # Windows NSIS installer into dist/
```

Quit with `Ctrl+Shift+Q` (or `window.overlay.quit()` in tests). Re-run setup: delete `%APPDATA%\desktop-assistant\config.json`.

## How to test (for agents)

Tested recipe from 2026-12-18 (fast, no real LLM/TTS/sound):

1. Start Electron from source with a DevTools port and isolated userData:
   `$env:DESKTOP_ASSISTANT_USER_DATA="C:\...\Temp\da-test"; node_modules\electron\dist\electron.exe . --remote-debugging-port=9333`
   (if Electron's binary is missing after a fresh install: `node -e "require('electron')"` triggers its download in this npm setup).
2. Read `http://127.0.0.1:9333/json`; connect WebSocket; use CDP `Runtime.evaluate` with `awaitPromise:true` to click
   wizard buttons (`document.getElementById('nextBtn').click()`), read `#bubble`, dispatch `keydown` Enter on `#input`,
   and `Page.captureScreenshot` to inspect the UI.
3. Run a mock server (`node` HTTP) on `1234` (`GET /v1/models` → `{data:[{id:"local-test-model"}]}`;
   `POST /v1/chat/completions` → `{choices:[{message:{content:"[happy][wave] Hello from the mock server!"}}]}`) and on `3900`
   (`GET /v1/audio/voices` → `{data:[{id:"default"},{id:"d0510de3"}]}`; `GET /v1/models`; `POST /v1/audio/speech` → 24 kHz
   16-bit mono silent WAV; `POST /v1/audio/transcriptions` → `{text:"..."}`). Ports 1234/3900 must be free. A silent WAV
   avoids sound on the user's speakers; without a mock TTS, chat tests fall back to `speechSynthesis` and WILL be audible.
4. Wizard detection also probes Ollama `11434` and llama.cpp `8080` with timeouts (2.5–4 s), so wait ~5 s after clicking
   "Get started" before asserting. Voice detection timeout 2.5 s.
5. To test config-relaunch behavior, edit `%DESKTOP_ASSISTANT_USER_DATA%\config.json` (`voiceEnabled:false` hides `#mic`;
   `setupDone:true` skips the wizard). Note older PowerShell `Set-Content -Encoding utf8` adds a BOM — app strips it.
6. Packaged test: `npm run dist`, run `dist/win-unpacked/Desktop Assistant.exe` with the same env + port. Confirms
   `app.asar` loading, `resources/avatar.vrm`, and `resources/three-addons` mapping.
7. Stop mock servers/processes afterwards (track PIDs). Single-instance lock is per userData dir.

Other test tips from earlier:
- Fake server `OLLAMA_URL` answers `/api/chat`; fake VoiceStudio answers `/v1/audio/speech` with WAV.
- Push-to-talk fake microphone: `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=C:\path\speech.wav`,
  hold `#mic` with CDP mouse events or send `talk-toggle` from main inspector. Not repeated after wizard changes.
- Main-process inspector: start with `--inspect=9334` before `.`; `BrowserWindow.getAllWindows()[0].getBounds()`.
- Module variables in `renderer.js` are not reachable via `Runtime.evaluate`.

## Known issues / unverified (updated 2026-12-18)

- **Untested real paths:** real Ollama auto-install/download (`OllamaSetup.exe` ~ hundreds of MB, silent flags assumed from
  official installer docs), real model pull progress, real VoiceStudio `/v1/audio/voices` response shape (mock assumed
  `{data:[{id}]}`; parser also accepts arrays/objects), real LM Studio/llama.cpp servers (mock only), installer run on a
  clean Windows account (unpacked tested), uninstall, code signing (SmartScreen warning expected).
- Ollama native chat was not retested against a real Ollama after the `callLlm` refactor (mock covered OpenAI path only).
- `electron-builder` dropped `node_modules/three/examples`; fixed with `extraResources` copy of `three/examples/jsm`
  (8.6 MB) served under `resources/three-addons`. If three imports more addons via the import map, check packaged build.
- Overlay window: some fullscreen apps/games can cover always-on-top; drag can move window partly off-screen; invisible
  window stays 540x800 even when the avatar is small; gestures clip at avatar picture edges; zoom max ~1.31 at 150% scaling.
- Long bubbles (> ~3 lines) cover avatar feet; `[surprised]` shows neutral face; `THREE.Clock` deprecation warning
  (three r183+); Electron CSP dev warning; click bar steals focus; gesture replaces running gesture, no finger/idle animation.
- Setup wizard UX: no Settings screen yet (re-run by deleting `config.json`); custom avatar overwrites `userData/avatar.vrm`
  without backup (delete to restore default); `Choose my own .vrm` dialog not automated/tested; no API key field for
  OpenAI-compatible servers; setup config validation on finish doesn't re-probe (Continue does).
- `index.html` has a local uncommitted change from the user (transparent bubble background + prettier wrapping) — preserve it.
- Installer is ~128 MB; default Electron icon; unsigned.
- VoiceStudio still optional; without it, speech falls back to Windows `speechSynthesis` (voices vary by Windows install;
  Indonesian voice may be missing); push-to-talk proven only with a fake microphone; default recording device issue (VB-Audio).
- Both `bun.lock` and `package-lock.json` are updated; `npm run dist` uses npm/electron-builder. Node 25/npm 11 warning about
  `electron-winstaller` script is harmless for NSIS; electron-builder's "packageManager not detected" log line is harmless.

## Roadmap

Done: text chat, arms/gestures, VoiceStudio TTS + lip sync, push-to-talk, camera framing, drag/zoom, Windows installer +
setup wizard (Ollama auto-setup, OpenAI-compatible server support, optional VoiceStudio, avatar choice).

1. Verify real Ollama download/install + model pull on a clean account/VM; verify real VoiceStudio + real LM Studio.
2. Settings button ("Run setup again") instead of deleting `config.json`.
3. Sentence-by-sentence streaming; live transcription over VoiceStudio WebSocket; Indonesian support.
4. Remember position/avatar size; idle animations; tray icon; app icon; code signing.
5. Optional longer-term: replace VoiceStudio dependency with bundled Piper TTS + whisper.cpp for lighter RAM/zero setup;
   consider Tauri to cut Electron RAM.
