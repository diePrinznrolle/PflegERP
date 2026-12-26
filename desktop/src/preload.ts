import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('pflegerp', {
  saveFile: (filename: string, content: string) => ipcRenderer.invoke('pflegerp:save-file', filename, content),
  saveBinary: (filename: string, base64: string) => ipcRenderer.invoke('pflegerp:save-binary', filename, base64),
  printHtml: (filename: string, html: string) => ipcRenderer.invoke('pflegerp:print-html', filename, html),
  selectDirectory: () => ipcRenderer.invoke('pflegerp:select-directory'),
  openExternal: (url: string) => ipcRenderer.invoke('pflegerp:open-external', url),
  checkUpdates: () => ipcRenderer.invoke('pflegerp:check-updates'),
  getVariant: () => ipcRenderer.invoke('pflegerp:get-variant'),
  installUpdate: () => ipcRenderer.invoke('pflegerp:install-update'),
  onUpdateState: (callback: (state: Record<string, unknown>) => void) => {
    ipcRenderer.on('pflegerp:update-state', (_event, state) => callback(state));
  },
  onBackupPrompt: (callback: () => void) => {
    ipcRenderer.on('pflegerp:backup-prompt', () => callback());
  },
  backupPromptResult: (result: string) => ipcRenderer.invoke('pflegerp:backup-prompt-result', result),
});
