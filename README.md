# Desktop Assistant

An always-on-top, transparent desktop "pet" for Windows 11. A 3D **VRM avatar** floats over your other apps: you talk to it (by typing or voice), a **local LLM** via [Ollama](https://ollama.com) answers, and the avatar replies with a synthesized voice, lip movement, facial expressions and body gestures.

Everything runs **locally** — no cloud services — and is designed to work on a normal laptop with **no dedicated GPU** (CPU / integrated graphics only, 16 GB RAM).

## Features

- Transparent, frameless overlay window that stays on top of other apps and is **click-through** everywhere except the avatar and chat bar
- 3D VRM avatar with blinking, facial expressions, lip sync and hand-written body gestures
- Text chat backed by a local Ollama model
- Voice output via **VoiceStudio TTS** with real audio-driven lip sync, falling back to Windows `speechSynthesis` when VoiceStudio is not running
- Voice input (push-to-talk) via **VoiceStudio STT** (faster-whisper): hold the mic button, or toggle with `Alt+Shift+Space` from any app
- LLM chooses an emotion tag and an optional gesture tag (`[wave]`, `[nod]`, `[shake]`, `[think]`, `[bow]`, `[cheer]`) alongside its reply
- Drag the avatar to move the window; scroll on the avatar to resize only the avatar (chat bar stays fixed)

## Requirements

- **Windows 11**
- **[Node.js](https://nodejs.org)** (or [Bun](https://bun.sh); `bun.lock` is included)
- **[Ollama](https://ollama.com)** running locally, with a small model such as `qwen3.5:4b`
- *(Optional, for voice)* **[VoiceStudio](https://github.com/debpalash/VoiceStudio)** desktop app running on port `3900`, with a TTS model and an ASR (speech-to-text) model installed
- A **VRM avatar model** (VRM 0.x or 1.0; developed and tested with a VRM 0.x model)

> Without VoiceStudio the app still works: you get text chat and the Windows built-in voice (no real lip sync, and push-to-talk is unavailable).

## Getting started

1. **Install dependencies**

   ```bash
   npm install
   # or: bun install
   ```

   > If you use Bun: Bun skips install scripts by default, so Electron's binary will not download unless `package.json` contains `"trustedDependencies": ["electron"]`. `npm install` works as-is.

2. **Pull an Ollama model**

   ```bash
   ollama pull qwen3.5:4b
   ```

   To use another model, set the `OLLAMA_MODEL` environment variable or edit `OLLAMA_MODEL` in `main.js`.

3. **Add your VRM model**

   Place your model in this folder as `1973449770481441636.vrm`, or change `MODEL_FILE` in `renderer.js` to the path of your `.vrm` file. The model file is git-ignored.

4. **(Optional) Open the VoiceStudio desktop app**

   VoiceStudio must be open for port `3900` to answer. Pick the **Fast** model pack (fits CPU use), and select a voice profile.

5. **Start the app**

   ```bash
   npm start
   # or: bunx electron .
   ```

   The avatar appears in the bottom-right corner of the screen. Quit with `Ctrl+Shift+Q` or the red `✕` button.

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

Most settings are constants at the top of `main.js` (main process) and `renderer.js` (page). These can be overridden with environment variables:

| Variable | Default | What it does |
|---|---|---|
| `OLLAMA_URL` | `http://localhost:11434` | Ollama server address |
| `OLLAMA_MODEL` | `qwen3.5:4b` | Model used for chat |
| `VOICESTUDIO_URL` | `http://127.0.0.1:3900` | VoiceStudio server address (TTS + STT) |
| `TTS_MODEL` | `tts-1` | `tts-1` = active TTS engine, or an engine ID (`omnivoice`, `kittentts`) |
| `TTS_VOICE` | `d0510de3` | Voice profile name/ID, or `default` for the engine's own voice (change this to your own profile) |
| `TTS_LANGUAGE` | *(empty)* | ISO 639-1 language for TTS, e.g. `en` or `id` (empty = engine decides) |
| `STT_MODEL` | `whisper-1` | `whisper-1` = active speech recognition engine |
| `STT_LANGUAGE` | `en` | Spoken language, e.g. `en` or `id`; `auto` lets the engine guess |

Other useful knobs in `renderer.js`: `MOUTH_GAIN` (lip-sync sensitivity), `MIN_ZOOM`, `ZOOM_SPEED`, `MAX_LISTEN_SECONDS`, `TARGET_FPS`, `SYSTEM_PROMPT` (reply style, emotion/gesture tags) and `GESTURES` (bone rotations for each gesture). In `main.js`: `TALK_SHORTCUT`, `WINDOW_WIDTH`, `WINDOW_HEIGHT`, `TTS_TIMEOUT_MS`, `STT_TIMEOUT_MS`.

## How it works

```
index.html + renderer.js (Electron renderer)
        │  three.js + @pixiv/three-vrm scene, UI, push-to-talk recording
        │  window.overlay bridge (preload.js)
        ▼
main.js (Electron main process)
        ├─ Ollama          POST /api/chat
        └─ VoiceStudio     POST /v1/audio/speech          (TTS → WAV)
                           POST /v1/audio/transcriptions  (STT ← WebM/Opus)
```

- **Message flow:** input text (typed or transcribed) → `sendMessage()` → `window.overlay.chat()` → Ollama returns something like `[happy][wave] Hello there!` → the renderer strips tags, sets the facial expression, shows the text in the bubble, requests WAV speech from VoiceStudio, plays it through an `AnalyserNode` that drives the mouth, and triggers the chosen gesture when the voice starts.
- **Click-through:** the window ignores mouse events by default; the page raycasts the avatar and checks `#ui` to turn interaction on only where needed.
- **Window movement:** dragging the avatar moves the entire transparent window (the main process follows the real cursor with `screen.getCursorScreenPoint()`).
- **Zoom:** only the CSS size of the avatar canvas changes; the camera and render buffer stay fixed at 400×640, so there is no extra render cost. Maximum zoom is bounded by the window size (about 1.31× on a 1920×1200 display at 150% scaling).
- **Networking** happens in the main process (not the page) to avoid CORS, over Electron IPC exposed through `preload.js` with `contextIsolation: true` and `nodeIntegration: false`.
- **Files** are served through a custom `app://local/` protocol (modules and `.vrm` fetch are unreliable from `file://`).

### Project structure

| File | Role |
|---|---|
| `main.js` | Electron main process: window creation, click-through, drag, global shortcuts, permissions, `app://` protocol, Ollama chat, VoiceStudio TTS/STT handlers |
| `preload.js` | Safe bridge exposing `window.overlay` (`setIgnore`, `chat`, `tts`, `transcribe`, `onTalkToggle`, `dragStart`, `dragEnd`, `quit`) |
| `index.html` | Transparent page, chat bar, mic/quit buttons, import map for `three` and `@pixiv/three-vrm` |
| `renderer.js` | three.js scene, VRM loading, blink/expressions/lip sync, gestures, drag and zoom handling, system prompt, chat and push-to-talk flow |
| `1973449770481441636.vrm` | Avatar model (git-ignored; bring your own) |
| `AGENTS.md` | Detailed engineering notes and design decisions (for contributors and AI agents) |

## Model output format

`renderer.js` sends a system prompt asking the model to start every reply with one emotion tag (`[happy]`, `[sad]`, `[angry]`, `[surprised]`, `[neutral]`), optionally followed by one gesture tag (`[wave]`, `[nod]`, `[shake]`, `[think]`, `[bow]`, `[cheer]`), then 1–2 short sentences. All `[word]` tags are stripped before display; unknown tags are ignored.

Note: standard VRM 0.x expressions are Joy/Angry/Sorrow/Fun (`happy`, `angry`, `sad`, `relaxed`), so `[surprised]` currently shows a neutral face.

## Performance notes

- Runs fully on CPU. Recommended models are small (4B class); expect roughly 12 s for the first LLM reply while Ollama loads the model, faster after that (it stays loaded for 30 minutes), plus a few seconds for speech generation.
- Rendering is capped at 30 FPS and pixel ratio 1 to leave CPU for the LLM and TTS.
- Memory budget on a 16 GB machine: Windows ~4–5 GB, Electron ~0.5 GB, 4B LLM ~3–4 GB, VoiceStudio ~1 GB idle (more while generating). Avoid 12B+ models.

## Troubleshooting

- **"Could not reach Ollama"** — make sure Ollama is running and the model named in `OLLAMA_MODEL` has been pulled (`ollama list`).
- **Text appears but there is no VoiceStudio voice / no lip sync** — open the VoiceStudio desktop app and check that port `3900` answers. Without it the app falls back to the Windows `speechSynthesis` voice with an approximate mouth animation.
- **Push-to-talk errors or silence** — push-to-talk requires VoiceStudio. Check Windows Settings → Privacy & security → Microphone → "Let desktop apps access your microphone", and make sure the real microphone is the default recording device.
- **`Alt+Shift+Space` does nothing** — another app may own the shortcut; the app prints a warning in the terminal. Change `TALK_SHORTCUT` in `main.js` and the hint text in `index.html`.
- **Avatar does not load** — verify the `.vrm` file exists at the path in `MODEL_FILE`. The model file is not included in the repository.
- **Bun install has no Electron binary** — use `npm install`, or add `"trustedDependencies": ["electron"]` to `package.json` and reinstall.

## Known limitations

- Voice input was verified with a scripted fake microphone only, not yet with a real voice.
- Drag and zoom were verified in scripted tests, not yet confirmed by hand.
- Long bubbles (over ~3 lines) grow upward and can cover the avatar's feet.
- Gestures are simple keyframed rotations: no finger movement or idle animation, and a new gesture replaces a running one.
- Position and avatar size are not saved between starts; the app always opens in the bottom-right corner at zoom 1.
- Clicking the chat bar takes keyboard focus from the previously active app.
- Some fullscreen apps and games can still cover an always-on-top window.
- VRM 1.0 models are supported in code but were not tested (only a VRM 0.x model was available).

## Roadmap

- Sentence-by-sentence streaming: speak the first sentence while the LLM writes the rest.
- Live transcription over VoiceStudio's WebSocket endpoint.
- Indonesian voice support (`STT_LANGUAGE=id`, `TTS_LANGUAGE=id` and an Indonesian system prompt).
- Remember position and avatar size between starts, idle animations, tray icon, and possibly a Tauri port to reduce RAM use.

## License

MIT (see `package.json`). VoiceStudio is a separate application with its own license (AGPL-3.0); this project only calls its local HTTP API.
