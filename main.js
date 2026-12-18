// main.js - Electron main process
// Creates a transparent, frameless, always-on-top window, runs the first-start setup wizard,
// and talks to the local LLM (Ollama or any OpenAI-compatible server) and VoiceStudio.

const {
  app,
  BrowserWindow,
  screen,
  ipcMain,
  protocol,
  globalShortcut,
  session,
  dialog,
  shell,
} = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");

// ---------- Defaults ----------
const DEFAULT_OLLAMA_URL = "http://localhost:11434";
const DEFAULT_OLLAMA_MODEL = "qwen3.5:4b";
const DEFAULT_VOICE_URL = "http://127.0.0.1:3900";
const DEFAULT_TALK_SHORTCUT = "Alt+Shift+Space";
const TTS_TIMEOUT_MS = Number(process.env.TTS_TIMEOUT_MS) || 120000; // CPU speech can be slow, and the first call loads the model
const STT_TIMEOUT_MS = Number(process.env.STT_TIMEOUT_MS) || 60000;
const LLM_TIMEOUT_MS = 300000; // a big model can take a while to load on first use
const OPENAI_COMPATIBLE_PORTS = [1234, 8080]; // LM Studio, llama.cpp server
// The window is invisible and never changes size. It only has to be big enough for the avatar at its biggest zoom
// (the zoom itself is in renderer.js). The height is cut to the screen when the screen is smaller.
const WINDOW_WIDTH = 540;
const WINDOW_HEIGHT = 820;
const OLLAMA_DOWNLOAD_URL = "https://ollama.com/download/OllamaSetup.exe";
const ALLOWED_EXTERNAL_LINKS = [
  "https://ollama.com/",
  "https://github.com/debpalash/VoiceStudio",
  "https://github.com/ollama/ollama",
];

const DEFAULT_SETTINGS = {
  llmProvider: "ollama", // "ollama" or "openai" (any OpenAI-compatible server)
  llmBaseUrl: DEFAULT_OLLAMA_URL,
  llmModel: DEFAULT_OLLAMA_MODEL,
  voiceEnabled: true,
  voiceStudioUrl: DEFAULT_VOICE_URL,
  ttsModel: "tts-1", // "tts-1" = the engine that is active in VoiceStudio
  ttsVoice: "default", // voice profile name / ID, or "default" = the engine's own voice
  ttsLanguage: "", // e.g. "en" or "id"; empty = let the engine decide
  sttModel: "whisper-1", // "whisper-1" = the speech recognition engine that is active in VoiceStudio
  sttLanguage: "en", // the language you speak; "auto" = let the engine guess
  talkShortcut: DEFAULT_TALK_SHORTCUT,
};

// Optional: keep settings and the avatar somewhere else (handy for development and tests)
if (process.env.DESKTOP_ASSISTANT_USER_DATA) {
  const dir = path.resolve(process.env.DESKTOP_ASSISTANT_USER_DATA);
  fs.mkdirSync(dir, { recursive: true });
  app.setPath("userData", dir);
}

// Let the page play the TTS audio even when no key or click came right before it
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

// Serve our own files (and the user's avatar) through a custom "app://" protocol.
// This avoids problems with loading ES modules and the .vrm file from file:// (and works inside app.asar).
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

let overlayWindow = null;
let setupWindow = null;
let config = {};
let settings = { ...DEFAULT_SETTINGS };
let setupComplete = false;
let finishingSetup = false;
let windowSize = { width: WINDOW_WIDTH, height: WINDOW_HEIGHT }; // set in createWindow()
let dragTimer = null;

// ---------- Config and paths ----------
function configPath() {
  return path.join(app.getPath("userData"), "config.json");
}

function avatarPath() {
  return path.join(app.getPath("userData"), "avatar.vrm");
}

function loadSettings() {
  try {
    // Strip a UTF-8 BOM in case the user edited config.json with an older Windows editor
    config = JSON.parse(fs.readFileSync(configPath(), "utf8").replace(/^\uFEFF/, ""));
  } catch {
    config = {};
  }
  settings = { ...DEFAULT_SETTINGS, ...config };
  setupComplete = config.setupDone === true;

  // Environment variables override the saved config (handy for development)
  if (process.env.LLM_PROVIDER) settings.llmProvider = process.env.LLM_PROVIDER;
  if (process.env.OLLAMA_URL) {
    if (!process.env.LLM_PROVIDER) settings.llmProvider = "ollama";
    settings.llmBaseUrl = process.env.OLLAMA_URL;
  }
  if (process.env.LLM_BASE_URL) settings.llmBaseUrl = process.env.LLM_BASE_URL;
  if (process.env.OLLAMA_MODEL) settings.llmModel = process.env.OLLAMA_MODEL;
  if (process.env.LLM_MODEL) settings.llmModel = process.env.LLM_MODEL;
  if (process.env.VOICESTUDIO_URL) settings.voiceStudioUrl = process.env.VOICESTUDIO_URL;
  if (process.env.TTS_MODEL) settings.ttsModel = process.env.TTS_MODEL;
  if (process.env.TTS_VOICE) settings.ttsVoice = process.env.TTS_VOICE;
  if (process.env.TTS_LANGUAGE !== undefined) settings.ttsLanguage = process.env.TTS_LANGUAGE;
  if (process.env.STT_MODEL) settings.sttModel = process.env.STT_MODEL;
  if (process.env.STT_LANGUAGE) settings.sttLanguage = process.env.STT_LANGUAGE;
  if (process.env.TALK_SHORTCUT) settings.talkShortcut = process.env.TALK_SHORTCUT;
}

// Copies the bundled default avatar into app data the first time. Returns the path, or null if no avatar exists.
function ensureAvatar() {
  const target = avatarPath();
  try {
    if (fs.existsSync(target) && fs.statSync(target).size > 0) return target;
  } catch {}

  const sources = [
    path.join(process.resourcesPath, "avatar.vrm"), // packaged (extraResources)
    path.join(__dirname, "1973449770481441636.vrm"), // development
  ];
  for (const src of sources) {
    try {
      if (fs.existsSync(src) && fs.statSync(src).size > 0) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(src, target);
        return target;
      }
    } catch {}
  }
  return null;
}

// ---------- app:// protocol ----------
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".vrm": "model/gltf-binary",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
};

const THREE_ADDONS_PREFIX = "/node_modules/three/examples/jsm/";

function registerAppProtocol() {
  protocol.handle("app", async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== "local") return new Response("Not found", { status: 404 });

      const pathname = decodeURIComponent(url.pathname);
      let filePath;
      if (pathname === "/__avatar__/avatar.vrm") {
        filePath = ensureAvatar();
      } else if (pathname.startsWith(THREE_ADDONS_PREFIX)) {
        // electron-builder leaves the "examples" folder out of node_modules inside app.asar,
        // so three's addons are copied next to it with extraResources ("three-addons").
        const addonRoot = app.isPackaged
          ? path.join(process.resourcesPath, "three-addons")
          : path.join(__dirname, "node_modules", "three", "examples", "jsm");
        filePath = path.normalize(path.join(addonRoot, pathname.slice(THREE_ADDONS_PREFIX.length)));
        const rel = path.relative(addonRoot, filePath);
        if (rel.startsWith("..") || path.isAbsolute(rel)) {
          return new Response("Forbidden", { status: 403 });
        }
      } else {
        filePath = path.normalize(path.join(__dirname, pathname));
        const rel = path.relative(__dirname, filePath);
        if (rel.startsWith("..") || path.isAbsolute(rel)) {
          return new Response("Forbidden", { status: 403 });
        }
      }
      if (!filePath) return new Response("Not found", { status: 404 });

      // fs reads files inside app.asar transparently (net.fetch with file:// does not)
      const data = await fs.promises.readFile(filePath);
      const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
      return new Response(data, { headers: { "content-type": type } });
    } catch (err) {
      return new Response("Not found", { status: 404 });
    }
  });
}

// ---------- Windows ----------
function createOverlayWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  windowSize = { width: WINDOW_WIDTH, height: Math.min(WINDOW_HEIGHT, area.height) };

  // Bottom right corner of the screen
  const win = new BrowserWindow({
    width: windowSize.width,
    height: windowSize.height,
    x: area.x + area.width - windowSize.width,
    y: area.y + area.height - windowSize.height,
    transparent: true, // see-through background
    frame: false, // no title bar or border
    alwaysOnTop: true, // float above other windows
    skipTaskbar: true, // no taskbar button
    hasShadow: false,
    resizable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // "screen-saver" level keeps it above most other windows
  win.setAlwaysOnTop(true, "screen-saver");

  // Start click-through; the page turns this off while the mouse is over the avatar or the UI
  win.setIgnoreMouseEvents(true, { forward: true });

  // Chromium can remember a page zoom from an earlier run. The page must always be at 100%
  win.webContents.on("did-finish-load", () => win.webContents.setZoomFactor(1));

  win.loadURL("app://local/index.html");
  win.on("closed", () => {
    overlayWindow = null;
  });
  return win;
}

function registerShortcuts(win) {
  // Emergency exit, because this window has no title bar:  Ctrl + Shift + Q
  globalShortcut.register("CommandOrControl+Shift+Q", () => app.quit());

  // Talk without clicking the window first. A global shortcut only reports the key press, not the release,
  // so it cannot be "hold to talk": the page starts on the first press and stops on the second.
  if (settings.voiceEnabled) {
    const shortcut = settings.talkShortcut || DEFAULT_TALK_SHORTCUT;
    const registered = globalShortcut.register(shortcut, () => {
      if (!win.isDestroyed()) win.webContents.send("talk-toggle");
    });
    if (!registered) console.warn(`Could not register the talk shortcut ${shortcut} (another app uses it).`);
  }
}

function startOverlay() {
  ensureAvatar();
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.show();
    return;
  }
  const win = createOverlayWindow();
  overlayWindow = win;
  registerShortcuts(win);

  // If Ollama is configured locally, try to wake it up in the background (no-op when it is not installed)
  if (settings.llmProvider === "ollama") {
    ensureLocalOllamaRunning(settings.llmBaseUrl).catch(() => {});
  }
}

function openSetupWindow() {
  setupWindow = new BrowserWindow({
    width: 700,
    height: 720,
    center: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: "Desktop Assistant — Setup",
    backgroundColor: "#0f1117",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  setupWindow.setMenuBarVisibility(false);
  setupWindow.loadURL("app://local/setup.html");
  setupWindow.on("closed", () => {
    setupWindow = null;
    if (!overlayWindow && !finishingSetup) app.quit();
  });
}

// ---------- Helper requests ----------
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shortError(err) {
  if (!err) return "Unknown error";
  const name = err.name || "";
  if (name === "TimeoutError" || name === "AbortError") return "Connection timed out";
  const code = err.cause && err.cause.code ? err.cause.code : err.code;
  if (code === "ECONNREFUSED") return "Nothing is listening on that address";
  if (code === "ENOTFOUND") return "Host not found";
  return err.message || String(err);
}

async function fetchJson(url, timeoutMs = 2500, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    let body = "";
    try {
      body = await res.text();
    } catch {}
    throw new Error(`HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
  }
  return res.json();
}

function normalizeOllamaBase(raw) {
  let url = String(raw || DEFAULT_OLLAMA_URL).trim();
  if (!/^https?:\/\//i.test(url)) url = "http://" + url;
  url = url.replace(/\/+$/g, "");
  url = url.replace(/\/v1$/i, "");
  return url;
}

function normalizeOpenAiBase(raw) {
  let url = String(raw || "").trim();
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = "http://" + url;
  url = url.replace(/\/+$/g, "");
  url = url.replace(/\/chat\/completions$/i, "");
  url = url.replace(/\/+$/g, "");
  if (!/\/v1$/i.test(url)) url += "/v1";
  return url;
}

function findOllamaExe() {
  const candidates = [];
  if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, "Programs", "Ollama", "ollama.exe"));
  if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, "Ollama", "ollama.exe"));
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return file;
    } catch {}
  }
  return null;
}

async function probeOllama(rawUrl, timeoutMs = 2500) {
  const baseUrl = normalizeOllamaBase(rawUrl);
  try {
    const data = await fetchJson(`${baseUrl}/api/tags`, timeoutMs);
    const models = (data.models || []).map((m) => m.name || m.model).filter(Boolean);
    return { ok: true, baseUrl, models };
  } catch (err) {
    return { ok: false, baseUrl, error: shortError(err) };
  }
}

async function probeOpenAi(rawUrl, timeoutMs = 4000) {
  const baseUrl = normalizeOpenAiBase(rawUrl);
  if (!baseUrl) return { ok: false, baseUrl, error: "Enter a server URL" };
  try {
    const data = await fetchJson(`${baseUrl}/models`, timeoutMs);
    const list = Array.isArray(data) ? data : data.data || data.models || [];
    const models = list
      .map((m) => (typeof m === "string" ? m : m.id || m.name || m.model))
      .filter(Boolean);
    return { ok: true, baseUrl, models };
  } catch (err) {
    return { ok: false, baseUrl, error: shortError(err) };
  }
}

async function ensureLocalOllamaRunning(baseUrl) {
  const base = normalizeOllamaBase(baseUrl);
  if ((await probeOllama(base, 1500)).ok) return true;

  let host;
  try {
    host = new URL(base).hostname;
  } catch {
    return false;
  }
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) return false;

  const exe = findOllamaExe();
  if (!exe) return false;

  try {
    const child = spawn(exe, ["serve"], { detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
  } catch {}

  for (let i = 0; i < 24; i++) {
    await delay(500);
    if ((await probeOllama(base, 1000)).ok) return true;
  }
  return false;
}

async function probeVoice() {
  const base = String(settings.voiceStudioUrl || DEFAULT_VOICE_URL).replace(/\/+$/g, "");
  try {
    const data = await fetchJson(`${base}/v1/audio/voices`, 2500);
    const list = Array.isArray(data) ? data : data.voices || data.data || [];
    const voices = list
      .map((v) => (typeof v === "string" ? v : v.id || v.voice_id || v.name))
      .filter(Boolean);
    return { ok: true, baseUrl: base, voices: voices.length ? voices : ["default"] };
  } catch (err) {
    // Some versions may not expose the voices list; check that the server answers at all
    try {
      await fetchJson(`${base}/v1/models`, 2000);
      return { ok: true, baseUrl: base, voices: ["default"] };
    } catch {
      return { ok: false, baseUrl: base, error: shortError(err) };
    }
  }
}

async function downloadFile(url, dest, onProgress) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`);

  const total = Number(res.headers.get("content-length")) || 0;
  let received = 0;
  let lastSent = 0;
  const part = dest + ".part";
  try {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(part);
      out.on("error", reject);
      (async () => {
        try {
          for await (const chunk of res.body) {
            received += chunk.length;
            if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
            const now = Date.now();
            if (now - lastSent > 120) {
              lastSent = now;
              onProgress({ percent: total ? Math.min(99, Math.round((received / total) * 100)) : null, received, total });
            }
          }
          out.end(() => resolve());
        } catch (err) {
          out.destroy();
          reject(err);
        }
      })();
    });
    try {
      fs.unlinkSync(dest);
    } catch {}
    fs.renameSync(part, dest);
    onProgress({ percent: 100, received, total });
  } catch (err) {
    try {
      fs.unlinkSync(part);
    } catch {}
    throw err;
  }
}

function runInstaller(installer) {
  return new Promise((resolve, reject) => {
    // Ollama uses Inno Setup: /VERYSILENT is its unattended switch
    const child = spawn(installer, ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], {
      windowsHide: true,
    });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code));
  });
}

async function pullOllamaModel(baseUrl, model, send) {
  const base = normalizeOllamaBase(baseUrl);
  const res = await fetch(`${base}/api/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: model, stream: true }),
  });
  if (!res.ok || !res.body) {
    let body = "";
    try {
      body = await res.text();
    } catch {}
    throw new Error(`Ollama refused the download (HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ""})`);
  }

  let lastSent = 0;
  const handleLine = (line) => {
    if (!line) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.error) throw new Error(msg.error);
    const percent = msg.total
      ? Math.min(100, Math.round((msg.completed / msg.total) * 100))
      : msg.status === "success"
        ? 100
        : null;
    const now = Date.now();
    if (percent === 100 || now - lastSent > 100) {
      lastSent = now;
      send({
        phase: "pull",
        model,
        status: msg.status || "Downloading model…",
        percent,
        completed: msg.completed || 0,
        total: msg.total || 0,
      });
    }
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      handleLine(line);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) handleLine(buffer.trim());
}

// ---------- LLM calls (main process, avoids CORS) ----------
async function callOllama(messages, withThinkFlag) {
  const body = {
    model: settings.llmModel,
    messages,
    stream: false,
    keep_alive: "30m", // keep the model in RAM between messages
    options: { num_ctx: 2048 }, // small context = less RAM, faster on CPU
  };
  if (withThinkFlag) body.think = false; // skip "thinking" mode for speed

  const res = await fetch(`${normalizeOllamaBase(settings.llmBaseUrl)}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Ollama error ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  return data.message.content;
}

async function callOpenAiCompatible(messages) {
  const base = normalizeOpenAiBase(settings.llmBaseUrl);
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: settings.llmModel, messages, stream: false }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`LLM error ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  let content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (Array.isArray(content)) {
    content = content.map((part) => (typeof part === "string" ? part : part.text || "")).join("");
  }
  if (typeof content !== "string") {
    throw new Error("The server did not return a chat completion message");
  }
  // Some reasoning models wrap their thinking in reasoning tags; keep only the spoken reply
  const openTag = "<" + "think" + ">";
  const closeTag = "<" + "/" + "think" + ">";
  const reasoningTag = new RegExp(openTag + "[\\s\\S]*?" + closeTag, "gi");
  return content.replace(reasoningTag, "").trim();
}

async function callLlm(messages) {
  if (settings.llmProvider === "openai") return callOpenAiCompatible(messages);
  try {
    return await callOllama(messages, true);
  } catch (err) {
    // Some models reject the "think" option, so retry without it
    if (String(err.message).toLowerCase().includes("think")) {
      return callOllama(messages, false);
    }
    throw err;
  }
}

// ---------- IPC: overlay ----------
// The renderer asks us to toggle click-through
ipcMain.on("set-ignore", (event, ignore) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.setIgnoreMouseEvents(ignore, { forward: true });
});

ipcMain.on("quit", () => app.quit());

ipcMain.handle("ui-config", () => ({ voiceEnabled: !!settings.voiceEnabled }));

// ---------- IPC: drag ----------
// The avatar never moves inside the page. To move it, we move the whole window.
function stopDrag() {
  clearInterval(dragTimer);
  dragTimer = null;
}

// While the mouse button is held down on the avatar, the window follows the mouse.
// We ask the system where the mouse is, instead of using the mouse events of the page,
// because the page itself moves under the mouse.
ipcMain.on("drag-start", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || dragTimer) return;
  const mouseStart = screen.getCursorScreenPoint();
  const winStart = win.getBounds();

  dragTimer = setInterval(() => {
    if (win.isDestroyed()) return stopDrag();
    const mouse = screen.getCursorScreenPoint();
    // setBounds with our own size every time: moving alone can slowly change the size on a scaled display
    win.setBounds({
      x: winStart.x + mouse.x - mouseStart.x,
      y: winStart.y + mouse.y - mouseStart.y,
      width: windowSize.width,
      height: windowSize.height,
    });
  }, 16); // about 60 times per second
});

ipcMain.on("drag-end", stopDrag);

// ---------- IPC: chat / voice ----------
ipcMain.handle("chat", async (_event, messages) => {
  try {
    return { ok: true, text: await callLlm(messages) };
  } catch (err) {
    const label = settings.llmProvider === "openai" ? "the OpenAI-compatible server" : "Ollama";
    return {
      ok: false,
      error: `Could not reach ${label} (${settings.llmBaseUrl}, model "${settings.llmModel}"). ${shortError(err)}`,
    };
  }
});

// Text to speech with VoiceStudio (OpenAI-compatible endpoint), also from the main process.
// We ask for WAV because VoiceStudio can make it without ffmpeg and the page can decode it.
ipcMain.handle("tts", async (_event, text) => {
  const base = String(settings.voiceStudioUrl || DEFAULT_VOICE_URL).replace(/\/+$/g, "");
  try {
    const body = {
      model: settings.ttsModel,
      input: text,
      voice: settings.ttsVoice,
      response_format: "wav",
    };
    if (settings.ttsLanguage) body.language = settings.ttsLanguage;

    const res = await fetch(`${base}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`VoiceStudio error ${res.status}: ${await res.text()}`);
    }
    return { ok: true, audio: await res.arrayBuffer() };
  } catch (err) {
    return { ok: false, error: `VoiceStudio TTS failed (${base}). ${shortError(err)}` };
  }
});

// Speech to text with VoiceStudio (OpenAI-compatible endpoint), also from the main process.
// The page records the microphone; we upload the recording as a file and get the text back.
ipcMain.handle("transcribe", async (_event, audio, mimeType) => {
  const base = String(settings.voiceStudioUrl || DEFAULT_VOICE_URL).replace(/\/+$/g, "");
  try {
    const form = new FormData();
    form.append("file", new Blob([audio], { type: mimeType }), "speech.webm");
    form.append("model", settings.sttModel);
    if (settings.sttLanguage !== "auto") form.append("language", settings.sttLanguage);

    const res = await fetch(`${base}/v1/audio/transcriptions`, {
      method: "POST",
      body: form, // fetch sets the multipart Content-Type by itself
      signal: AbortSignal.timeout(STT_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`VoiceStudio error ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    return { ok: true, text: data.text || "" };
  } catch (err) {
    return {
      ok: false,
      error: `Could not turn your speech into text. Is the VoiceStudio app open? (${base}) ${shortError(err)}`,
    };
  }
});

// ---------- IPC: first-start setup wizard ----------
function sendToSetup(sender, data) {
  if (sender && !sender.isDestroyed()) sender.send("setup:progress", data);
}

ipcMain.handle("setup:info", () => ({
  ollamaUrl: DEFAULT_OLLAMA_URL,
  defaultModel: DEFAULT_OLLAMA_MODEL,
  openaiUrl: "http://localhost:1234/v1",
  voiceStudioUrl: settings.voiceStudioUrl || DEFAULT_VOICE_URL,
  avatarReady: !!ensureAvatar(),
}));

ipcMain.handle("setup:detect-engines", async () => {
  const [ollama, ...openaiResults] = await Promise.all([
    probeOllama(DEFAULT_OLLAMA_URL),
    ...OPENAI_COMPATIBLE_PORTS.map((port) => probeOpenAi(`http://localhost:${port}/v1`)),
  ]);
  return { ollama, openai: openaiResults.filter((r) => r.ok) };
});

ipcMain.handle("setup:probe-ollama", async (_event, url) => probeOllama(url));

ipcMain.handle("setup:probe-openai", async (_event, url) => probeOpenAi(url));

ipcMain.handle("setup:install-ollama", async (event) => {
  const send = (data) => sendToSetup(event.sender, data);
  try {
    send({ phase: "check", status: "Checking for Ollama…" });
    if ((await probeOllama(DEFAULT_OLLAMA_URL)).ok) return { ok: true, baseUrl: DEFAULT_OLLAMA_URL };

    const hadExe = !!findOllamaExe();
    if (hadExe) {
      send({ phase: "start", status: "Starting Ollama…" });
      if (await ensureLocalOllamaRunning(DEFAULT_OLLAMA_URL)) return { ok: true, baseUrl: DEFAULT_OLLAMA_URL };
      throw new Error("Ollama is installed but did not start. Open Ollama from the Start menu and click Check again.");
    }

    const installer = path.join(app.getPath("temp"), "OllamaSetup.exe");
    let haveInstaller = false;
    try {
      haveInstaller = fs.statSync(installer).size > 1024 * 1024;
    } catch {}
    if (!haveInstaller) {
      send({ phase: "download", status: "Downloading the Ollama installer… 0%", percent: 0, received: 0, total: 0 });
      await downloadFile(OLLAMA_DOWNLOAD_URL, installer, (p) => {
        const amount = p.percent != null ? `${p.percent}%` : `${Math.round(p.received / 1048576)} MB`;
        send({ phase: "download", status: `Downloading the Ollama installer… ${amount}`, ...p });
      });
    } else {
      send({ phase: "download", status: "Using the already downloaded Ollama installer…", percent: 100 });
    }

    send({ phase: "install", status: "Installing Ollama (this can take a minute)…" });
    const code = await runInstaller(installer);
    if (code !== 0) throw new Error(`The Ollama installer exited with code ${code}.`);

    send({ phase: "start", status: "Starting Ollama…" });
    if (!(await ensureLocalOllamaRunning(DEFAULT_OLLAMA_URL))) {
      throw new Error("Ollama was installed but the server did not start. Open Ollama from the Start menu and click Check again.");
    }
    try {
      fs.unlinkSync(installer);
    } catch {}
    return { ok: true, baseUrl: DEFAULT_OLLAMA_URL };
  } catch (err) {
    return { ok: false, error: shortError(err) };
  }
});

ipcMain.handle("setup:pull-model", async (event, model, baseUrl) => {
  const name = String(model || "").trim();
  if (!name) return { ok: false, error: "Enter a model name." };
  try {
    await pullOllamaModel(baseUrl || DEFAULT_OLLAMA_URL, name, (data) => sendToSetup(event.sender, data));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: shortError(err) };
  }
});

ipcMain.handle("setup:detect-voice", async () => probeVoice());

ipcMain.handle("setup:choose-avatar", async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: "Choose a VRM avatar",
    filters: [{ name: "VRM avatar", extensions: ["vrm"] }],
    properties: ["openFile"],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
  try {
    fs.mkdirSync(path.dirname(avatarPath()), { recursive: true });
    fs.copyFileSync(result.filePaths[0], avatarPath());
    return { ok: true, name: path.basename(result.filePaths[0]) };
  } catch (err) {
    return { ok: false, error: shortError(err) };
  }
});

ipcMain.handle("setup:open-external", async (_event, url) => {
  const value = String(url || "");
  if (!ALLOWED_EXTERNAL_LINKS.some((allowed) => value === allowed || value.startsWith(allowed))) {
    return { ok: false, error: "That link is not allowed." };
  }
  await shell.openExternal(value);
  return { ok: true };
});

ipcMain.handle("setup:disk-space", async () => {
  try {
    const stats = await fs.promises.statfs(app.getPath("userData"));
    return { ok: true, freeBytes: Number(stats.bavail) * Number(stats.bsize) };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle("setup:finish", async (_event, payload) => {
  if (finishingSetup) return { ok: false, error: "Setup is already finishing." };
  try {
    const p = payload || {};
    const provider = p.llmProvider === "openai" ? "openai" : "ollama";
    const baseUrl =
      provider === "openai"
        ? normalizeOpenAiBase(p.llmBaseUrl)
        : normalizeOllamaBase(p.llmBaseUrl || DEFAULT_OLLAMA_URL);
    const model = String(p.llmModel || "").trim();
    if (!baseUrl) return { ok: false, error: "Enter the server URL." };
    if (!model) return { ok: false, error: "Choose or enter a model first." };

    const next = {
      setupDone: true,
      llmProvider: provider,
      llmBaseUrl: baseUrl,
      llmModel: model,
      voiceEnabled: !!p.voiceEnabled,
      voiceStudioUrl: settings.voiceStudioUrl || DEFAULT_VOICE_URL,
      ttsModel: settings.ttsModel,
      ttsVoice: String(p.ttsVoice || settings.ttsVoice || "default"),
      ttsLanguage: settings.ttsLanguage,
      sttModel: settings.sttModel,
      sttLanguage: settings.sttLanguage,
      talkShortcut: settings.talkShortcut,
    };
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(next, null, 2));

    finishingSetup = true;
    loadSettings();
    setTimeout(() => {
      finishingSetup = false;
      startOverlay();
      if (setupWindow && !setupWindow.isDestroyed()) setupWindow.close();
    }, 300);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: shortError(err) };
  }
});

// ---------- App lifecycle ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = overlayWindow || setupWindow;
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    loadSettings();
    ensureAvatar();
    registerAppProtocol();

    // The page may use the microphone (push-to-talk). Every other permission request is refused
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
      const wantsVideo = (details.mediaTypes || []).includes("video");
      callback(permission === "media" && !wantsVideo);
    });

    if (setupComplete) startOverlay();
    else openSetupWindow();
  });
}

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  stopDrag();
});
app.on("window-all-closed", () => app.quit());
