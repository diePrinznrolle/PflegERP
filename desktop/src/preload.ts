import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('pflegerp', {
  saveFile: (filename: string, content: string) => ipcRenderer.invoke('pflegerp:save-file', filename, content),
  saveBinary: (filename: string, base64: string) => ipcRenderer.invoke('pflegerp:save-binary', filename, base64),
});
