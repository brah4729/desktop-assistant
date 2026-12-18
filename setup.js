// setup.js - runs inside setup.html: the first-start wizard

const $ = (id) => document.getElementById(id);

const stepsEl = $("steps");
const backBtn = $("backBtn");
const nextBtn = $("nextBtn");

// LLM step
const detectHint = $("detectHint");
const optOllama = $("optOllama");
const optOpenai = $("optOpenai");
const optSkip = $("optSkip");
const ollamaPanel = $("ollamaPanel");
const openaiPanel = $("openaiPanel");
const ollamaUrlInput = $("ollamaUrl");
const btnCheckOllama = $("btnCheckOllama");
const ollamaStatus = $("ollamaStatus");
const ollamaBadge = $("ollamaBadge");
const ollamaModelsWrap = $("ollamaModelsWrap");
const ollamaModelSelect = $("ollamaModelSelect");
const ollamaPullName = $("ollamaPullName");
const btnPullModel = $("btnPullModel");
const ollamaInstallBox = $("ollamaInstallBox");
const btnAutoSetup = $("btnAutoSetup");
const ollamaProgress = $("ollamaProgress");
const ollamaBar = $("ollamaBar");
const ollamaBarFill = $("ollamaBarFill");
const ollamaProgressText = $("ollamaProgressText");
const ollamaErrorEl = $("ollamaError");
const openaiUrlInput = $("openaiUrl");
const btnTestOpenai = $("btnTestOpenai");
const openaiStatus = $("openaiStatus");
const openaiBadge = $("openaiBadge");
const openaiModelsWrap = $("openaiModelsWrap");
const openaiModel = $("openaiModel");
const openaiModelList = $("openaiModelList");
const llmErrorEl = $("llmError");

// Voice step
const voiceStatus = $("voiceStatus");
const voiceFound = $("voiceFound");
const voiceMissing = $("voiceMissing");
const voiceSelect = $("voiceSelect");
const voiceEnable = $("voiceEnable");
const btnVoiceRetry = $("btnVoiceRetry");
const btnVoiceDownload = $("btnVoiceDownload");

// Avatar step
const avatarStatus = $("avatarStatus");
const btnChooseAvatar = $("btnChooseAvatar");
const avatarCustomHint = $("avatarCustomHint");
const avatarErrorEl = $("avatarError");

// Done step
const summaryEl = $("summary");
const doneStatus = $("doneStatus");
const doneErrorEl = $("doneError");

const ORDER = ["welcome", "llm", "voice", "avatar", "done"];
const NEXT_LABELS = {
  welcome: "Get started",
  llm: "Continue",
  voice: "Continue",
  avatar: "Continue",
  done: "Finish setup",
};

const state = {
  step: "welcome",
  info: null,
  defaultModel: "qwen3.5:4b",
  initialDetect: null,
  llmInitPromise: null,
  ollama: { tested: false, ok: false, baseUrl: "", models: [], error: "" },
  openai: { tested: false, ok: false, baseUrl: "", models: [], error: "" },
  voice: null,
  voicePromise: null,
  voiceEnabled: false,
  ttsVoice: "default",
  avatarChosen: "",
  llm: null,
  navigating: false,
  busy: false,
  finishing: false,
};

// ---------- Small helpers ----------
function setStatus(el, text, kind = "muted") {
  el.textContent = text;
  el.className = "status " + kind;
}

function showError(el, text) {
  el.textContent = text || "";
}

function selectedMode() {
  const checked = document.querySelector('input[name="llmMode"]:checked');
  return checked ? checked.value : "ollama";
}

function applyMode() {
  const mode = selectedMode();
  ollamaPanel.classList.toggle("hidden", mode !== "ollama");
  openaiPanel.classList.toggle("hidden", mode !== "openai");
  optOllama.classList.toggle("selected", mode === "ollama");
  optOpenai.classList.toggle("selected", mode === "openai");
  optSkip.classList.toggle("selected", mode === "skip");
  showError(llmErrorEl, "");
}

function selectMode(mode) {
  const radio = document.querySelector(`input[name="llmMode"][value="${mode}"]`);
  if (radio) radio.checked = true;
  applyMode();
}

function setProgress(visible, text = "", percent = null) {
  ollamaProgress.classList.toggle("hidden", !visible);
  if (!visible) {
    ollamaBar.classList.remove("indeterminate");
    ollamaBarFill.style.width = "0%";
    ollamaProgressText.textContent = "";
    return;
  }
  ollamaProgressText.textContent = text;
  if (percent == null) {
    ollamaBar.classList.add("indeterminate");
    ollamaBarFill.style.width = "0%";
  } else {
    ollamaBar.classList.remove("indeterminate");
    ollamaBarFill.style.width = Math.max(0, Math.min(100, percent)) + "%";
  }
}

function pullStatusText(status) {
  const s = String(status || "");
  if (/^pulling manifest/i.test(s)) return "Preparing model download…";
  if (/^pulling /i.test(s)) return "Downloading model…";
  if (/^verifying/i.test(s)) return "Verifying model…";
  if (/^writing manifest/i.test(s)) return "Finishing the download…";
  if (/^success/i.test(s)) return "Model ready.";
  return s || "Downloading model…";
}

window.setup.onProgress((p) => {
  if (!p) return;
  let text = p.status || "";
  if (p.phase === "download") {
    const pct = p.percent != null ? `${p.percent}%` : null;
    text = p.status || `Downloading the Ollama installer…${pct ? ` ${pct}` : ""}`;
  } else if (p.phase === "pull") {
    const pct = p.percent != null ? ` ${p.percent}%` : "";
    text = `${p.model}: ${pullStatusText(p.status)}${pct}`;
  }
  setProgress(true, text, p.percent != null ? p.percent : null);
});

// Disables the wizard controls while a long action (install, pull) is running
function setBusy(busy) {
  state.busy = busy;
  const controls = document.querySelectorAll(
    "#ollamaPanel button, #ollamaPanel input, #ollamaPanel select, #openaiPanel button, #openaiPanel input, #voiceFound button, #voiceFound input, #voiceFound select, #voiceMissing button, #avatarStatus ~ .row button, input[name='llmMode'], #nextBtn, #backBtn"
  );
  for (const el of controls) {
    if (el.id === "btnAutoSetup" || el.id === "btnPullModel") {
      // handled below like the rest
    }
    if (busy) {
      el.dataset.wasDisabled = el.disabled ? "1" : "";
      el.disabled = true;
    } else {
      el.disabled = el.dataset.wasDisabled === "1";
      delete el.dataset.wasDisabled;
    }
  }
  if (!busy) updateFooter();
}

// ---------- Step navigation ----------
function updateSteps(name) {
  const showBar = name === "llm" || name === "voice" || name === "avatar";
  stepsEl.classList.toggle("hidden", !showBar);
  const cur = ORDER.indexOf(name);
  for (const dot of stepsEl.querySelectorAll(".stepdot")) {
    const idx = ORDER.indexOf(dot.dataset.for);
    dot.classList.toggle("active", idx === cur);
    dot.classList.toggle("done", idx < cur);
  }
}

function updateFooter() {
  backBtn.style.visibility = state.step === "welcome" ? "hidden" : "visible";
  const locked = state.busy || state.finishing || state.navigating;
  backBtn.disabled = locked;
  nextBtn.disabled = locked;
  nextBtn.textContent = state.finishing ? "Opening…" : NEXT_LABELS[state.step];
}

function showStep(name) {
  state.step = name;
  for (const section of document.querySelectorAll(".step")) {
    section.classList.toggle("active", section.dataset.step === name);
  }
  updateSteps(name);
  updateFooter();
  document.getElementById("main").scrollTop = 0;

  if (name === "llm") enterLlm();
  else if (name === "voice") enterVoice();
  else if (name === "avatar") enterAvatar();
  else if (name === "done") renderSummary();
}

// ---------- LLM step ----------
function enterLlm() {
  if (!state.llmInitPromise) {
    state.llmInitPromise = initLlm().catch((err) => {
      detectHint.textContent = `Could not check this PC: ${err.message || err}`;
    });
  }
  return state.llmInitPromise;
}

async function initLlm() {
  detectHint.textContent = "Looking for local AI engines on this PC…";
  const [info, det, disk] = await Promise.all([
    window.setup.info(),
    window.setup.detectEngines(),
    window.setup.diskSpace(),
  ]);
  state.info = info;
  state.defaultModel = info.defaultModel || "qwen3.5:4b";
  state.initialDetect = det;

  ollamaUrlInput.value = info.ollamaUrl;
  openaiUrlInput.value = info.openaiUrl;
  ollamaPullName.value = state.defaultModel;

  const found = [];
  if (det.ollama && det.ollama.ok) {
    const n = det.ollama.models.length;
    found.push(`Ollama (${n} model${n === 1 ? "" : "s"})`);
    ollamaBadge.classList.remove("hidden");
  } else {
    ollamaBadge.classList.add("hidden");
  }
  if (det.openai && det.openai.length) {
    openaiBadge.classList.remove("hidden");
    for (const o of det.openai) {
      const n = o.models.length;
      found.push(`OpenAI-compatible on ${o.baseUrl} (${n} model${n === 1 ? "" : "s"})`);
    }
  } else {
    openaiBadge.classList.add("hidden");
  }

  let hint = found.length
    ? `Found on this PC: ${found.join(" · ")}.`
    : "No local AI engine detected yet. You can install Ollama below, or point to a running OpenAI-compatible server.";
  if (disk.ok && typeof disk.freeBytes === "number") {
    const freeGb = disk.freeBytes / 1073741824;
    if (freeGb < 6) {
      hint += ` Heads up: only ${freeGb.toFixed(1)} GB of disk space is free — a model needs about 3 GB.`;
    }
  }
  detectHint.textContent = hint;

  if (det.ollama && det.ollama.ok) {
    state.ollama = {
      tested: true,
      ok: true,
      baseUrl: det.ollama.baseUrl,
      models: det.ollama.models || [],
      error: "",
    };
    renderOllama();
    selectMode("ollama");
  } else if (det.openai && det.openai.length) {
    // Ollama was not found, but another OpenAI-compatible server is running
    state.ollama = {
      tested: true,
      ok: false,
      baseUrl: info.ollamaUrl,
      models: [],
      error: (det.ollama && det.ollama.error) || "not running",
    };
    renderOllama();
    const first = det.openai[0];
    state.openai = {
      tested: true,
      ok: true,
      baseUrl: first.baseUrl,
      models: first.models || [],
      error: "",
    };
    openaiUrlInput.value = first.baseUrl;
    if (first.models && first.models.length) openaiModel.value = first.models[0];
    renderOpenai();
    selectMode("openai");
  } else {
    state.ollama = {
      tested: true,
      ok: false,
      baseUrl: info.ollamaUrl,
      models: [],
      error: (det.ollama && det.ollama.error) || "not running",
    };
    state.openai = { tested: false, ok: false, baseUrl: "", models: [], error: "" };
    renderOllama();
    renderOpenai();
    selectMode("ollama");
  }
}

function renderOllama() {
  const o = state.ollama;
  ollamaModelsWrap.classList.toggle("hidden", !o.ok);
  ollamaInstallBox.classList.toggle("hidden", o.ok);

  if (!o.tested) {
    setStatus(ollamaStatus, "Checking…", "muted");
    return;
  }
  if (!o.ok) {
    setStatus(ollamaStatus, `Not detected (${o.error || "no answer"}).`, "err");
    return;
  }

  const count = o.models.length;
  setStatus(
    ollamaStatus,
    count
      ? `Connected — ${count} model${count === 1 ? "" : "s"} installed`
      : "Connected — no models installed yet",
    count ? "ok" : "warn"
  );

  const previous = ollamaModelSelect.value;
  ollamaModelSelect.innerHTML = "";
  for (const model of o.models) {
    const opt = document.createElement("option");
    opt.value = model;
    opt.textContent = model;
    ollamaModelSelect.append(opt);
  }
  if (count) {
    let pick = previous && o.models.includes(previous) ? previous : null;
    if (!pick) pick = o.models.includes(state.defaultModel) ? state.defaultModel : o.models[0];
    ollamaModelSelect.value = pick;
  }
  if (!ollamaPullName.value.trim()) ollamaPullName.value = state.defaultModel;
}

async function testOllama() {
  const raw = ollamaUrlInput.value.trim();
  if (!raw) {
    state.ollama = { tested: true, ok: false, baseUrl: "", models: [], error: "Enter the Ollama address" };
    renderOllama();
    return state.ollama;
  }
  setStatus(ollamaStatus, "Checking…", "muted");
  const r = await window.setup.probeOllama(raw);
  state.ollama = {
    tested: true,
    ok: r.ok,
    baseUrl: r.baseUrl || raw,
    models: r.models || [],
    error: r.error || "",
  };
  if (r.ok) ollamaUrlInput.value = r.baseUrl;
  renderOllama();
  return state.ollama;
}

async function autoSetupOllama() {
  if (state.busy) return;
  showError(ollamaErrorEl, "");
  setBusy(true);
  try {
    ollamaUrlInput.value = state.info.ollamaUrl;
    ollamaUrlInput.dataset.touched = "";
    setProgress(true, "Checking for Ollama…", null);
    const install = await window.setup.installOllama();
    if (!install.ok) throw new Error(install.error || "Could not install Ollama.");

    let r = await window.setup.probeOllama(state.info.ollamaUrl);
    if (!r.ok) throw new Error(`Ollama did not start: ${r.error}`);
    state.ollama = { tested: true, ok: true, baseUrl: r.baseUrl, models: r.models || [], error: "" };
    renderOllama();

    if (!state.ollama.models.includes(state.defaultModel)) {
      setProgress(true, `${state.defaultModel}: Starting model download…`, null);
      const pull = await window.setup.pullModel(state.defaultModel, state.info.ollamaUrl);
      if (!pull.ok) throw new Error(pull.error || "Could not download the model.");
      r = await window.setup.probeOllama(state.info.ollamaUrl);
      state.ollama = { tested: true, ok: r.ok, baseUrl: r.baseUrl, models: r.models || [], error: r.error || "" };
      renderOllama();
      if (!state.ollama.models.includes(state.defaultModel)) {
        throw new Error("The model download finished but Ollama does not list it.");
      }
    }
    ollamaModelSelect.value = state.defaultModel;
    const count = state.ollama.models.length;
    setStatus(ollamaStatus, `Connected — ${count} model${count === 1 ? "" : "s"} installed`, "ok");
    setProgress(true, "Ollama and the model are ready.", 100);
  } catch (err) {
    setProgress(false);
    showError(ollamaErrorEl, err.message || String(err));
  } finally {
    setBusy(false);
  }
}

async function pullCustomModel() {
  if (state.busy) return;
  const name = ollamaPullName.value.trim();
  if (!name) {
    showError(ollamaErrorEl, "Enter a model name to download.");
    return;
  }
  showError(ollamaErrorEl, "");
  setBusy(true);
  try {
    setProgress(true, `${name}: Starting model download…`, null);
    const pull = await window.setup.pullModel(name, state.ollama.baseUrl || ollamaUrlInput.value.trim());
    if (!pull.ok) throw new Error(pull.error || "Could not download the model.");
    const r = await window.setup.probeOllama(state.ollama.baseUrl || ollamaUrlInput.value.trim());
    state.ollama = { tested: true, ok: r.ok, baseUrl: r.baseUrl, models: r.models || [], error: r.error || "" };
    renderOllama();
    ollamaModelSelect.value = name;
    setProgress(true, `${name} is ready.`, 100);
  } catch (err) {
    setProgress(false);
    showError(ollamaErrorEl, err.message || String(err));
  } finally {
    setBusy(false);
  }
}

function renderOpenai() {
  const o = state.openai;
  openaiModelsWrap.classList.toggle("hidden", !(o && o.ok));
  if (!o || !o.tested) {
    setStatus(openaiStatus, "Enter the address of your server and test the connection.", "muted");
    return;
  }
  if (!o.ok) {
    setStatus(openaiStatus, `Could not connect: ${o.error || "no answer"}`, "err");
    return;
  }
  openaiModelList.innerHTML = "";
  for (const model of o.models) {
    const opt = document.createElement("option");
    opt.value = model;
    openaiModelList.append(opt);
  }
  setStatus(
    openaiStatus,
    o.models.length
      ? `Connected — found ${o.models.length} model${o.models.length === 1 ? "" : "s"}`
      : "Connected — the server did not list models; type the model name below.",
    "ok"
  );
  if (!openaiModel.value.trim()) openaiModel.value = o.models[0] || "";
}

async function testOpenai() {
  const raw = openaiUrlInput.value.trim();
  if (!raw) {
    state.openai = { tested: true, ok: false, baseUrl: "", models: [], error: "Enter a server URL" };
    renderOpenai();
    return state.openai;
  }
  setStatus(openaiStatus, "Testing connection…", "muted");
  const r = await window.setup.probeOpenai(raw);
  state.openai = {
    tested: true,
    ok: r.ok,
    baseUrl: r.baseUrl || raw,
    models: r.models || [],
    error: r.error || "",
  };
  if (r.ok) openaiUrlInput.value = r.baseUrl;
  renderOpenai();
  return state.openai;
}

async function validateLlm() {
  showError(llmErrorEl, "");
  await enterLlm();
  const mode = selectedMode();

  if (mode === "skip") {
    state.llm = {
      llmProvider: "ollama",
      llmBaseUrl: (state.info && state.info.ollamaUrl) || "http://localhost:11434",
      llmModel: state.defaultModel || "qwen3.5:4b",
      skipped: true,
    };
    return true;
  }

  if (mode === "ollama") {
    const r = await testOllama();
    if (!r.ok) {
      showError(
        llmErrorEl,
        `Ollama is not reachable at ${ollamaUrlInput.value.trim() || "that address"} (${r.error || "no answer"}). ` +
          "Use “Set up Ollama automatically”, or fix the address and press Check."
      );
      return false;
    }
    if (!r.models.length) {
      showError(
        llmErrorEl,
        "Ollama is running but has no models yet. Download a model above (for example " +
          `${state.defaultModel}) and try again.`
      );
      return false;
    }
    const model = ollamaModelSelect.value;
    if (!model) {
      showError(llmErrorEl, "Choose a model to chat with.");
      return false;
    }
    state.llm = { llmProvider: "ollama", llmBaseUrl: r.baseUrl, llmModel: model };
    return true;
  }

  // OpenAI-compatible mode
  const url = openaiUrlInput.value.trim();
  if (!url) {
    showError(llmErrorEl, "Enter the URL of your OpenAI-compatible server.");
    return false;
  }
  const r = await testOpenai();
  if (!r.ok) {
    showError(
      llmErrorEl,
      `Could not connect to ${r.baseUrl || url} (${r.error || "no answer"}). Check that the server is running and the URL ends with /v1.`
    );
    return false;
  }
  const model = openaiModel.value.trim();
  if (!model) {
    showError(llmErrorEl, "Enter the name of the model to use on that server.");
    return false;
  }
  state.llm = { llmProvider: "openai", llmBaseUrl: r.baseUrl, llmModel: model };
  return true;
}

// ---------- Voice step ----------
function enterVoice() {
  if (!state.voicePromise) {
    state.voicePromise = detectVoice().catch((err) => {
      state.voice = { tested: true, ok: false, baseUrl: "", voices: [], error: err.message || String(err) };
      renderVoice();
    });
  }
  return state.voicePromise;
}

async function detectVoice() {
  setStatus(voiceStatus, "Checking for VoiceStudio…", "muted");
  voiceFound.classList.add("hidden");
  voiceMissing.classList.add("hidden");
  const r = await window.setup.detectVoice();
  state.voice = { tested: true, ok: r.ok, baseUrl: r.baseUrl || "", voices: r.voices || [], error: r.error || "" };
  state.voicePromise = null; // allow Retry to check again
  renderVoice();
  return state.voice;
}

function renderVoice() {
  const v = state.voice;
  if (!v) return;
  if (v.ok) {
    setStatus(voiceStatus, `VoiceStudio is running (${v.baseUrl}).`, "ok");
    voiceFound.classList.remove("hidden");
    voiceMissing.classList.add("hidden");

    const previous = voiceSelect.value;
    voiceSelect.innerHTML = "";
    for (const name of v.voices) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name === "default" ? "default (engine voice)" : name;
      voiceSelect.append(opt);
    }
    let pick = previous && v.voices.includes(previous) ? previous : null;
    if (!pick) {
      if (v.voices.includes("d0510de3")) pick = "d0510de3";
      else if (v.voices.includes("default")) pick = "default";
      else pick = v.voices[0];
    }
    if (pick) voiceSelect.value = pick;
  } else {
    const reason = v.error ? ` (${v.error})` : "";
    setStatus(voiceStatus, `VoiceStudio is not answering${v.baseUrl ? ` at ${v.baseUrl}` : ""}${reason}.`, "warn");
    voiceFound.classList.add("hidden");
    voiceMissing.classList.remove("hidden");
  }
}

function collectVoice() {
  const v = state.voice;
  if (v && v.ok && voiceEnable.checked) {
    state.voiceEnabled = true;
    state.ttsVoice = voiceSelect.value || "default";
  } else {
    state.voiceEnabled = false;
    state.ttsVoice = "default";
  }
}

// ---------- Avatar step ----------
function enterAvatar() {
  showError(avatarErrorEl, "");
  if (state.avatarChosen) {
    avatarStatus.className = "status ok";
    avatarStatus.textContent = `Using your avatar: ${state.avatarChosen}`;
  } else if (state.info && state.info.avatarReady) {
    avatarStatus.className = "status ok";
    avatarStatus.textContent = "Default avatar is ready.";
  } else {
    avatarStatus.className = "status warn";
    avatarStatus.textContent = "No default avatar was found. Choose a .vrm file to continue.";
  }
}

// ---------- Done step ----------
function addSummaryRow(key, value) {
  const row = document.createElement("div");
  row.className = "summary-row";
  const k = document.createElement("span");
  k.className = "k";
  k.textContent = key;
  const v = document.createElement("span");
  v.className = "v";
  v.textContent = value;
  row.append(k, v);
  summaryEl.append(row);
}

function renderSummary() {
  summaryEl.innerHTML = "";
  if (state.llm) {
    if (state.llm.skipped) {
      addSummaryRow("AI chat", "Skipped — edit config.json later to change it");
    } else {
      const provider = state.llm.llmProvider === "openai" ? "OpenAI-compatible" : "Ollama";
      addSummaryRow("AI chat", `${provider} · ${state.llm.llmModel} · ${state.llm.llmBaseUrl}`);
    }
  }
  addSummaryRow(
    "Voice",
    state.voiceEnabled
      ? `VoiceStudio · voice "${state.ttsVoice}"`
      : "Off — Windows built-in voice, microphone button hidden"
  );
  addSummaryRow("Avatar", state.avatarChosen ? state.avatarChosen : "Default avatar");
  doneStatus.textContent = "";
  showError(doneErrorEl, "");
}

async function finishSetup() {
  if (state.finishing) return;
  state.finishing = true;
  showError(doneErrorEl, "");
  updateFooter();
  doneStatus.textContent = "Saving settings…";

  const payload = {
    llmProvider: state.llm.llmProvider,
    llmBaseUrl: state.llm.llmBaseUrl,
    llmModel: state.llm.llmModel,
    voiceEnabled: !!state.voiceEnabled,
    ttsVoice: state.ttsVoice || "default",
  };

  let result;
  try {
    result = await window.setup.finish(payload);
  } catch (err) {
    result = { ok: false, error: err.message || String(err) };
  }
  if (!result || !result.ok) {
    state.finishing = false;
    doneStatus.textContent = "";
    showError(doneErrorEl, (result && result.error) || "Could not save the settings.");
    updateFooter();
    return;
  }
  doneStatus.textContent = "All set! Opening Desktop Assistant…";
}

// ---------- Event listeners ----------
for (const radio of document.querySelectorAll('input[name="llmMode"]')) {
  radio.addEventListener("change", applyMode);
}

btnCheckOllama.addEventListener("click", async () => {
  btnCheckOllama.disabled = true;
  showError(ollamaErrorEl, "");
  try {
    await testOllama();
  } finally {
    btnCheckOllama.disabled = false;
  }
});

btnAutoSetup.addEventListener("click", autoSetupOllama);
btnPullModel.addEventListener("click", pullCustomModel);

btnTestOpenai.addEventListener("click", async () => {
  btnTestOpenai.disabled = true;
  try {
    await testOpenai();
  } finally {
    btnTestOpenai.disabled = false;
  }
});

openaiUrlInput.addEventListener("input", () => {
  state.openai = { tested: false, ok: false, baseUrl: "", models: [], error: "" };
  renderOpenai();
});

btnVoiceRetry.addEventListener("click", async () => {
  btnVoiceRetry.disabled = true;
  try {
    await detectVoice();
  } finally {
    btnVoiceRetry.disabled = false;
  }
});

btnVoiceDownload.addEventListener("click", () => {
  window.setup.openExternal("https://github.com/debpalash/VoiceStudio/releases");
});

btnChooseAvatar.addEventListener("click", async () => {
  showError(avatarErrorEl, "");
  btnChooseAvatar.disabled = true;
  try {
    const r = await window.setup.chooseAvatar();
    if (r.canceled) return;
    if (!r.ok) {
      showError(avatarErrorEl, r.error || "Could not use that file.");
      return;
    }
    state.avatarChosen = r.name;
    enterAvatar();
    avatarCustomHint.textContent =
      "Your file was copied into this app's data folder and replaced the default avatar.";
  } catch (err) {
    showError(avatarErrorEl, err.message || String(err));
  } finally {
    btnChooseAvatar.disabled = false;
  }
});

nextBtn.addEventListener("click", async () => {
  if (state.navigating || state.busy || state.finishing) return;
  state.navigating = true;
  updateFooter();
  try {
    if (state.step === "welcome") {
      showStep("llm");
    } else if (state.step === "llm") {
      const ok = await validateLlm();
      if (ok) showStep("voice");
    } else if (state.step === "voice") {
      await enterVoice();
      collectVoice();
      showStep("avatar");
    } else if (state.step === "avatar") {
      if (!(state.info && state.info.avatarReady) && !state.avatarChosen) {
        showError(avatarErrorEl, "Choose a .vrm file to continue.");
      } else {
        showStep("done");
      }
    } else if (state.step === "done") {
      await finishSetup();
    }
  } catch (err) {
    if (state.step === "llm") showError(llmErrorEl, err.message || String(err));
    else if (state.step === "avatar") showError(avatarErrorEl, err.message || String(err));
    else if (state.step === "done") showError(doneErrorEl, err.message || String(err));
    else showError(llmErrorEl, err.message || String(err));
  } finally {
    state.navigating = false;
    updateFooter();
  }
});

backBtn.addEventListener("click", () => {
  if (state.busy || state.finishing || state.navigating) return;
  const idx = ORDER.indexOf(state.step);
  if (idx > 0) showStep(ORDER[idx - 1]);
});

// Keyboard: Enter on text fields moves to the next step (unless typing in the model download field)
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.target && e.target.tagName === "INPUT" && e.target.type === "text" && e.target.id !== "ollamaPullName") {
    e.preventDefault();
    nextBtn.click();
  }
});

// Start
applyMode();
showStep("welcome");
