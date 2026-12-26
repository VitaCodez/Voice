const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("voiceDesktop", {
  isElectron: true,
  setTitleBarColors: (colors) => ipcRenderer.invoke("voice:setTitleBarColors", colors),
  loadState: () => ipcRenderer.invoke("voice:loadState"),
  saveState: (state) => ipcRenderer.invoke("voice:saveState", state),
  pickFolder: () => ipcRenderer.invoke("voice:pickFolder"),
  pickAudioFiles: () => ipcRenderer.invoke("voice:pickAudioFiles"),
  scanFolder: (folderPath) => ipcRenderer.invoke("voice:scanFolder", folderPath),
  importDroppedPaths: (paths) => ipcRenderer.invoke("voice:importDroppedPaths", paths),
  getPathForFile: (file) => (webUtils && typeof webUtils.getPathForFile === "function" ? webUtils.getPathForFile(file) : file.path || ""),
  openExternal: (url) => ipcRenderer.invoke("voice:openExternal", url),
  absLogin: (creds) => ipcRenderer.invoke("voice:absLogin", creds),
  absFetchBooks: (conn) => ipcRenderer.invoke("voice:absFetchBooks", conn),
});
