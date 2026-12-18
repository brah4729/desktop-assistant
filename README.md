# Desktop Assistant

An always-on-top, transparent desktop "pet" for Windows 11. A 3D **VRM avatar** floats over your other apps: you talk to it (by typing or voice), a **local LLM** (Ollama or any OpenAI-compatible server) answers, and the avatar replies with a synthesized voice, lip movement, facial expressions and body gestures.

Everything runs **locally** — no cloud services — and is designed to work on a normal laptop with **no dedicated GPU** (CPU / integrated graphics only, 16 GB RAM).

> **Staging status:** The Windows installer, first-run setup wizard and OpenAI-compatible LLM support are currently on the `staging` branch and are not yet merged into `main`. Packaged builds have been verified with mock AI/voice servers; the `.exe` installer itself, real Ollama auto-install and real VoiceStudio detection still need a clean-PC check.

## Features

- **Windows installer + first-start setup wizard** — end users do not need Node.js, a terminal, or manual file setup
- Transparent, frameless overlay window that stays on top of other apps and is **click-through** everywhere except the avatar and chat bar
- **Two LLM backends**: Ollama (native API) or any **OpenAI-compatible server** (LM Studio, llama.cpp server, vLLM, Jan, LocalAI, …)
- **Automatic engine discovery**: finds Ollama on `11434` and OpenAI-compatible servers on `1234` / `8080`, or accepts a custom URL
- **One-click Ollama setup**: downloads and installs Ollama silently into your user account, starts it, and fetches the default `qwen3.5:4b` model with a progress bar
- 3D VRM avatar with blinking, facial expressions, lip sync and body gestures
- Optional **VoiceStudio** integration for voice output and push-to-talk; without it the app still chats and falls back to the built-in Windows voice
- Bundled default VRM avatar (or pick your own `.vrm` during setup)
- Drag the avatar to move the window; scroll on the avatar to resize only the avatar (chat bar stays fixed)

## Install on Windows (end users)

1. Run **`Desktop Assistant Setup <version>.exe`** (built with `npm run dist`, see [Development](#development)).
   It installs per-user without an administrator prompt and creates Desktop / Start-menu shortcuts.
   - The installer is not code-signed, so Windows SmartScreen may warn you: choose **More info → Run anyway**.
2. Open **Desktop Assistant** from the Start menu or the Desktop shortcut.
3. On first launch a **Setup** window appears:
   - **AI chat** — the wizard looks for local engines on this PC:
     - **Ollama** — use an installed Ollama/model, or click **Set up Ollama automatically** to install Ollama + download `qwen3.5:4b` (~3 GB) with progress.
     - **OpenAI-compatible server** — enter the server URL (for example `http://localhost:1234/v1`), press **Test connection**, then pick or type the model name.
     - **Skip AI setup for now** — open the avatar without chat; configure later in `config.json`.
   - **Voice** — the wizard checks for VoiceStudio on port `3900`. If found, choose a voice and keep voice + microphone enabled. If not, you can continue without it (built-in Windows voice fallback, mic button hidden), or open VoiceStudio, then **Check again**.
   - **Avatar** — a default VRM avatar is already included. Optionally choose your own `.vrm` file.
4. Click **Finish setup**. The setup window closes and the avatar appears in the bottom-right corner.

Settings are saved in `%APPDATA%\desktop-assistant\config.json`; the active avatar is `%APPDATA%\desktop-assistant\avatar.vrm`. Later launches go straight to the overlay.

> **VoiceStudio is optional.** Chat and the avatar work without it. Voice output, real lip sync and push-to-talk need the [VoiceStudio](https://github.com/debpalash/VoiceStudio/releases) desktop app open on port `3900` with a TTS model and (for the microphone) an ASR model installed.

### Re-running setup / resetting the avatar

- Close the app, delete `%APPDATA%\desktop-assistant\config.json`, then start the app again to see the setup wizard.
- Delete `%APPDATA%\desktop-assistant\avatar.vrm` as well to restore the bundled default avatar.

## Using an OpenAI-compatible server

In the wizard choose **OpenAI-compatible server** and enter its base URL. The app calls `POST {base}/v1/chat/completions` and lists models with `GET {base}/v1/models`.

| Engine | URL to enter |
|---|---|
| LM Studio | `http://localhost:1234/v1` |
| llama.cpp server | `http://localhost:8080/v1` |
| Ollama (OpenAI-compatible mode) | `http://localhost:11434/v1` |
| vLLM / Jan / LocalAI | the server's `/v1` base URL |

The URL does not need `/v1` or a trailing slash — it is added/normalized automatically. Only local/self-hosted engines are assumed; no API key field is needed for the servers above. The server must be started by you (the wizard can auto-install Ollama only).

## Controls

| Action | How |
|---|---|
| Send a typed message | Type in the chat box and press `Enter` |
| Talk (hold-to-talk) | Hold the microphone button, speak, then release |
| Talk from any app (toggle) | Press `Alt+Shift+Space` to start listening, press again to stop |
| Move the window | Drag the avatar with the left mouse button |
| Resize the avatar | Scroll the mouse wheel while hovering over the avatar (wheel up = bigger) |
| Quit | `Ctrl+Shift+Q` or the `✕` button in the chat bar |

The chat bubble shows status while listening: `Listening...`, `Transcribing...`, `Heard: "..." Thinking...`, then the reply.

## Configuration

Settings live in `%APPDATA%\desktop-assistant\config.json` and are written by the setup wizard:

```json
{
  "setupDone": true,
  "llmProvider": "openai",
  "llmBaseUrl": "http://localhost:1234/v1",
  "llmModel": "local-model",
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

`llmProvider` is `"ollama"` or `"openai"`. For Ollama, `llmBaseUrl` is `http://localhost:11434` (its native `/api/chat` endpoint is used, keeping the model in RAM for 30 minutes). For OpenAI-compatible servers, `llmBaseUrl` ends with `/v1`.

Environment variables override the saved config (useful during development):

| Variable | Default | What it does |
|---|---|---|
| `LLM_PROVIDER` | `ollama` | `ollama` or `openai` |
| `LLM_BASE_URL` | `http://localhost:11434` | Server base URL |
| `LLM_MODEL` | `qwen3.5:4b` | Model used for chat |
| `OLLAMA_URL` | `http://localhost:11434` | Shorthand: forces provider `ollama` and this URL |
| `OLLAMA_MODEL` | `qwen3.5:4b` | Shorthand for `LLM_MODEL` |
| `VOICESTUDIO_URL` | `http://127.0.0.1:3900` | VoiceStudio server address (TTS + STT) |
| `TTS_MODEL` | `tts-1` | `tts-1` = active TTS engine, or an engine ID (`omnivoice`, `kittentts`) |
| `TTS_VOICE` | `default` | Voice profile name/ID, or `default` for the engine's own voice |
| `TTS_LANGUAGE` | *(empty)* | ISO 639-1 language for TTS, e.g. `en` or `id` (empty = engine decides) |
| `STT_MODEL` | `whisper-1` | `whisper-1` = active speech recognition engine |
| `STT_LANGUAGE` | `en` | Spoken language, e.g. `en` or `id`; `auto` lets the engine guess |
| `TALK_SHORTCUT` | `Alt+Shift+Space` | Global toggle shortcut for push-to-talk |
| `DESKTOP_ASSISTANT_USER_DATA` | `%APPDATA%\desktop-assistant` | Alternate folder for config + avatar (development/tests) |

Other useful knobs in `renderer.js`: `MOUTH_GAIN` (lip-sync sensitivity), `MIN_ZOOM`, `ZOOM_SPEED`, `MAX_LISTEN_SECONDS`, `TARGET_FPS`, `SYSTEM_PROMPT` (reply style, emotion/gesture tags) and `GESTURES` (bone rotations for each gesture).

## Development

Requirements: Windows 11, [Node.js](https://nodejs.org) 20+ (or Bun), and a local VRM model file named `1973449770481441636.vrm` in this folder (git-ignored).

```bash
npm install               # installs Electron (dev), three, @pixiv/three-vrm, electron-builder
npm start                 # runs Electron in development; first run shows the setup wizard
npm run dist              # builds the per-user Windows installer into dist/
```

`bun install` also works (`trustedDependencies` includes `electron` so its binary downloads). The build copies `1973449770481441636.vrm` into the installer as the default avatar — keep that file out of git and out of any public release if you are not allowed to redistribute it. `npm start` with an empty `%APPDATA%\desktop-assistant` also starts at the setup wizard; point `DESKTOP_ASSISTANT_USER_DATA` at a temp folder to test setup without touching your real settings.

## How it works

```
setup.html + setup.js (first-run wizard)
        │  window.setup bridge
        ▼
main.js (Electron main process) ── config.json + avatar.vrm in userData
        ├─ Ollama          POST /api/chat                  (provider "ollama")
        ├─ OpenAI-compatible POST {base}/v1/chat/completions (provider "openai")
        └─ VoiceStudio     POST /v1/audio/speech           (TTS → WAV)
                           POST /v1/audio/transcriptions   (STT ← WebM/Opus)
        │  window.overlay bridge (preload.js)
        ▼
index.html + renderer.js (Electron renderer)
        three.js + @pixiv/three-vrm scene, UI, push-to-talk recording
```

- **Message flow:** input text (typed or transcribed) → `sendMessage()` → `window.overlay.chat()` → `callLlm()` in main picks the Ollama or OpenAI-compatible adapter → the model returns something like `[happy][wave] Hello there!` → the renderer strips tags, sets the facial expression, shows the text in the bubble, requests WAV speech from VoiceStudio, plays it through an `AnalyserNode` that drives the mouth, and triggers the chosen gesture when the voice starts. If voice is disabled or VoiceStudio is unreachable, speech falls back to Windows `speechSynthesis` with an approximate mouth animation.
- **Setup wizard:** on first launch (`config.json` missing or `setupDone !== true`) a small framed window opens instead of the overlay. It probes Ollama (`GET /api/tags`), OpenAI-compatible servers (`GET /v1/models` on ports 1234/8080) and VoiceStudio (`GET /v1/audio/voices`), can download/install/start Ollama, stream model pulls (`POST /api/pull`), and copy the chosen avatar. When finished it writes `config.json` and opens the overlay.
- **Avatar storage:** the bundled avatar (`extraResources` → `resources/avatar.vrm`) is copied to `userData/avatar.vrm`; the renderer loads it via `app://local/__avatar__/avatar.vrm`. Choosing your own VRM copies it over that file.
- **Custom `app://local/` protocol:** serves project files (including `node_modules` and the avatar) with `fs.readFile` from the main process, which works inside `app.asar`; ES modules and `.vrm` fetch are unreliable from `file://`. Path traversal outside the app folder is blocked.
- **Click-through:** the window ignores mouse events by default; the page raycasts the avatar and checks `#ui` to turn interaction on only where needed.
- **Drag / zoom:** dragging the avatar moves the entire transparent window (the main process follows the real cursor with `screen.getCursorScreenPoint()`). Zoom changes only the CSS size of the 400×640 avatar canvas; the camera and render buffer never change, so there is no extra render cost. Maximum zoom is bounded by the window size (about 1.31× on a 1920×1200 display at 150% scaling).
- **VoiceStudio optional:** if the wizard finishes without VoiceStudio (`voiceEnabled: false`), the mic button is hidden and the `Alt+Shift+Space` shortcut is not registered; speech still tries VoiceStudio and falls back to the Windows voice. `voiceStudioUrl`, the token (`tts-1`/`whisper-1`) and the chosen voice are stored in `config.json`.
- **Single instance:** a second launch focuses the existing window instead of creating a second avatar.
- **Networking** happens in the main process (not the page) to avoid CORS, over Electron IPC with `contextIsolation: true` and `nodeIntegration: false`.

### Project structure

| File | Role |
|---|---|
| `main.js` | Electron main process: config load/save, setup wizard backend (engine discovery, Ollama install/pull, VoiceStudio detection, avatar copy), overlay window creation, click-through, drag, global shortcuts, permissions, `app://` protocol, LLM adapters (Ollama + OpenAI-compatible), VoiceStudio TTS/STT handlers |
| `preload.js` | Safe bridge exposing `window.overlay` (overlay) and `window.setup` (wizard) |
| `index.html` | Transparent overlay page: chat bar, mic/quit buttons, import map for `three` and `@pixiv/three-vrm` |
| `renderer.js` | three.js scene, VRM loading, blink/expressions/lip sync, gestures, drag and zoom handling, system prompt, chat and push-to-talk flow |
| `setup.html` + `setup.js` | First-start setup wizard UI and logic (AI chat, voice, avatar, finish) |
| `1973449770481441636.vrm` | Default avatar model (git-ignored; bundled into the installer via `extraResources`) |
| `package.json` | Scripts (`start`, `dist`) and `electron-builder` NSIS config (per-user, no admin) |
| `AGENTS.md` | Detailed engineering notes, test recipes and design decisions (for contributors and AI agents) |

## Model output format

`renderer.js` sends a system prompt asking the model to start every reply with one emotion tag (`[happy]`, `[sad]`, `[angry]`, `[surprised]`, `[neutral]`), optionally followed by one gesture tag (`[wave]`, `[nod]`, `[shake]`, `[think]`, `[bow]`, `[cheer]`), then 1–2 short sentences. All `[word]` tags are stripped before display; unknown tags are ignored. For OpenAI-compatible reasoning models, `thinking` blocks are stripped before display.

Note: standard VRM 0.x expressions are Joy/Angry/Sorrow/Fun (`happy`, `angry`, `sad`, `relaxed`), so `[surprised]` currently shows a neutral face.

## Performance notes

- Runs fully on CPU. Recommended models are small (4B class); expect roughly 12 s for the first LLM reply while Ollama loads the model, faster after that (it stays loaded for 30 minutes), plus a few seconds for speech generation.
- Rendering is capped at 30 FPS and pixel ratio 1 to leave CPU for the LLM and TTS.
- Memory budget on a 16 GB machine: Windows ~4–5 GB, Electron ~0.5 GB, 4B LLM ~3–4 GB, VoiceStudio ~1 GB idle when open (more while generating). Avoid 12B+ models.
- The installer stays small: the model is downloaded on first run, and VoiceStudio is a separate optional app. Nothing extra runs unless you use it.

## Troubleshooting

- **"Could not reach Ollama / the OpenAI-compatible server"** — check that the engine is running and the model name matches. For Ollama run `ollama list`; for an OpenAI-compatible server open its URL + `/v1/models` in a browser (or press **Test connection** in setup).
- **Text appears but there is no VoiceStudio voice / no lip sync** — open the VoiceStudio desktop app and check that port `3900` answers. Without it the app falls back to the Windows `speechSynthesis` voice with an approximate mouth animation.
- **The microphone button is missing** — setup finished with VoiceStudio disabled. Open VoiceStudio, delete `config.json`, and run setup again (or set `"voiceEnabled": true` in `config.json`).
- **Push-to-talk errors or silence** — push-to-talk requires VoiceStudio. Check Windows Settings → Privacy & security → Microphone → "Let desktop apps access your microphone", and make sure the real microphone is the default recording device.
- **`Alt+Shift+Space` does nothing** — another app may own the shortcut; the app prints a warning in the terminal. Change `talkShortcut` in `config.json` (and rebuild if you want a different default).
- **Avatar does not load** — verify `%APPDATA%\desktop-assistant\avatar.vrm` exists; delete it and restart to restore the bundled default.
- **SmartScreen warning during install** — the installer is unsigned; choose **More info → Run anyway**.

## Known limitations

- Voice input was verified with a scripted fake microphone only, not yet with a real voice.
- Drag and zoom were verified in scripted tests.
- Long bubbles (over ~3 lines) grow upward and can cover the avatar's feet.
- Gestures are simple keyframed rotations: no finger movement or idle animation, and a new gesture replaces a running one.
- Position and avatar size are not saved between starts; the app always opens in the bottom-right corner at zoom 1.
- Clicking the chat bar takes keyboard focus from the previously active app.
- Some fullscreen apps and games can still cover an always-on-top window.
- There is no settings screen yet: re-run setup by deleting `config.json` as described above.
- VRM 1.0 models are supported in code but were not tested (only a VRM 0.x model was available).

## Roadmap

- Settings button in the chat bar to re-run parts of setup without deleting config files.
- Sentence-by-sentence streaming: speak the first sentence while the LLM writes the rest.
- Live transcription over VoiceStudio's WebSocket endpoint.
- Indonesian voice support (`STT_LANGUAGE=id`, `TTS_LANGUAGE=id` and an Indonesian system prompt).
- Remember position and avatar size between starts, idle animations, tray icon.
- Code-sign the installer; optional replacement of VoiceStudio with bundled lightweight Piper TTS + whisper.cpp to save RAM and setup steps.

## License

MIT (see `package.json`). VoiceStudio is a separate application with its own license (AGPL-3.0); this project only calls its local HTTP API. The bundled VRM avatar is included for personal use only — check its license before redistributing the installer. Ollama is a separate application under its own license; the app downloads its official installer only after the user asks for it.
