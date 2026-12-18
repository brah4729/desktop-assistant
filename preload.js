// preload.js - the safe bridge between the page and Electron
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("overlay", {
  setIgnore: (ignore) => ipcRenderer.send("set-ignore", ignore),
  chat: (messages) => ipcRenderer.invoke("chat", messages),
  tts: (text) => ipcRenderer.invoke("tts", text),
  transcribe: (audio, mimeType) => ipcRenderer.invoke("transcribe", audio, mimeType),
  onTalkToggle: (callback) => ipcRenderer.on("talk-toggle", () => callback()),
  dragStart: () => ipcRenderer.send("drag-start"),
  dragEnd: () => ipcRenderer.send("drag-end"),
  quit: () => ipcRenderer.send("quit"),
  uiConfig: () => ipcRenderer.invoke("ui-config"),
});

// Used only by setup.html during the first-start wizard
contextBridge.exposeInMainWorld("setup", {
  info: () => ipcRenderer.invoke("setup:info"),
  detectEngines: () => ipcRenderer.invoke("setup:detect-engines"),
  probeOllama: (url) => ipcRenderer.invoke("setup:probe-ollama", url),
  probeOpenai: (url) => ipcRenderer.invoke("setup:probe-openai", url),
  installOllama: () => ipcRenderer.invoke("setup:install-ollama"),
  pullModel: (model, baseUrl) => ipcRenderer.invoke("setup:pull-model", model, baseUrl),
  detectVoice: () => ipcRenderer.invoke("setup:detect-voice"),
  chooseAvatar: () => ipcRenderer.invoke("setup:choose-avatar"),
  openExternal: (url) => ipcRenderer.invoke("setup:open-external", url),
  diskSpace: () => ipcRenderer.invoke("setup:disk-space"),
  finish: (payload) => ipcRenderer.invoke("setup:finish", payload),
  onProgress: (callback) => ipcRenderer.on("setup:progress", (_event, data) => callback(data)),
});
