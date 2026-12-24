import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SERVER_PORT = Number(process.env.PFLEGERP_PORT || 3100);
let serverProcess: ChildProcess | null = null;

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'PflegERP',
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  win.loadFile(path.join(__dirname, '../src/index.html'));
}

async function isServerUp(): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${SERVER_PORT}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

function backendEntry(): string | null {
  const candidates = [
    path.join(process.resourcesPath, 'backend', 'start.js'),
    path.join(__dirname, '..', '..', 'backend', 'start.js'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

async function ensureServer(): Promise<void> {
  if (await isServerUp()) return;
  const entry = backendEntry();
  if (!entry) throw new Error('Backend-Dateien nicht gefunden.');
  const dataDir = path.join(app.getPath('userData'), 'pflegerp-data');
  fs.mkdirSync(dataDir, { recursive: true });
  const logFd = fs.openSync(path.join(app.getPath('userData'), 'pflegerp-server.log'), 'a');
  serverProcess = spawn(process.execPath, [entry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PFLEGERP_PORT: String(SERVER_PORT),
      PFLEGERP_DATA_DIR: dataDir,
    },
    stdio: ['ignore', logFd, logFd],
  });
  for (let i = 0; i < 90; i += 1) {
    if (await isServerUp()) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Der Server startet nicht. Details siehe pflegerp-server.log.');
}

app.whenReady().then(async () => {
  try {
    await ensureServer();
  } catch (error) {
    dialog.showErrorBox(
      'PflegERP',
      `Server konnte nicht gestartet werden.\n${(error as Error).message}`,
    );
    app.quit();
    return;
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  if (serverProcess) serverProcess.kill('SIGTERM');
});

ipcMain.handle('pflegerp:save-file', async (_event, filename: string, content: string) => {
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: filename });
  if (canceled || !filePath) return { saved: false };
  await fs.promises.writeFile(filePath, content, 'utf8');
  return { saved: true, filePath };
});

ipcMain.handle('pflegerp:save-binary', async (_event, filename: string, base64: string) => {
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: filename });
  if (canceled || !filePath) return { saved: false };
  await fs.promises.writeFile(filePath, Buffer.from(base64, 'base64'));
  return { saved: true, filePath };
});

ipcMain.handle('pflegerp:open-external', async (_event, url: string) => {
  await shell.openExternal(url);
  return { ok: true };
});
