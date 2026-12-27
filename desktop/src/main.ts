import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { spawn, ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { displayVersion, isNewerVersion } from './version';

const SERVER_PORT = Number(process.env.PFLEGERP_PORT || 3100);
let serverProcess: ChildProcess | null = null;
let serverShutdownToken: string | null = null;
let serverStopRequested = false;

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

function programRoot(): string {
  if (process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'backend'))) {
    return path.dirname(process.resourcesPath);
  }
  return path.join(__dirname, '..', '..');
}

async function ensureServer(): Promise<void> {
  if (await isServerUp()) return;
  const entry = backendEntry();
  if (!entry) throw new Error('Backend-Dateien nicht gefunden.');
  const dataDir = path.join(app.getPath('userData'), 'pflegerp-data');
  fs.mkdirSync(dataDir, { recursive: true });
  const logFd = fs.openSync(path.join(app.getPath('userData'), 'pflegerp-server.log'), 'a');
  serverShutdownToken = randomUUID();
  serverProcess = spawn(process.execPath, [entry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PFLEGERP_PORT: String(SERVER_PORT),
      PFLEGERP_DATA_DIR: dataDir,
      PFLEGERP_PROGRAM_DIR: programRoot(),
      PFLEGERP_SHUTDOWN_TOKEN: serverShutdownToken,
    },
    stdio: ['ignore', logFd, logFd],
    detached: process.platform !== 'win32',
  });
  for (let i = 0; i < 90; i += 1) {
    if (await isServerUp()) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Der Server startet nicht. Details siehe pflegerp-server.log.');
}

const RELEASES_URL = 'https://api.github.com/repos/diePrinznrolle/PflegERP/releases?per_page=5';
const UPDATE_HEADERS = { 'User-Agent': 'PflegERP-UpdateChecker', Accept: 'application/vnd.github+json' };
let pendingInstallPath: string | null = null;
let updateCheckRunning = false;
let backupPromptPending = false;
let skipBackupPrompt = false;
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface ReleaseInfo {
  tag: string;
  installerUrl: string | null;
  installerName: string | null;
  releaseUrl: string;
}

function sendUpdateState(payload: Record<string, unknown>): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('pflegerp:update-state', payload);
  }
}

function isInstalledVariant(): boolean {
  if (process.platform !== 'win32' || process.env.PORTABLE_EXECUTABLE_DIR) return false;
  return /\\(Program Files|Programs)\\/i.test(process.execPath);
}

function updateFilePath(tag: string, fileName: string): string {
  const safeTag = tag.replace(/^v/i, '').replace(/[^0-9.]/g, '');
  const ext = fileName.toLowerCase().endsWith('.zip') ? 'zip' : 'exe';
  return path.join(app.getPath('temp'), `pflegerp-update-${safeTag}.${ext}`);
}

async function fetchLatestRelease(): Promise<ReleaseInfo | null> {
  const res = await fetch(RELEASES_URL, { headers: UPDATE_HEADERS });
  if (!res.ok) throw new Error(`Update-Server antwortet mit Status ${res.status}.`);
  const releases = (await res.json()) as Array<{
    draft: boolean;
    tag_name: string;
    html_url: string;
    assets: Array<{ name: string; browser_download_url: string }>;
  }>;
  const release = releases.find((entry) => !entry.draft);
  if (!release) return null;
  const installer =
    release.assets.find((asset) => /windows-installer.*\.zip$/i.test(asset.name)) ??
    release.assets.find((asset) => asset.name.endsWith('.exe'));
  return {
    tag: release.tag_name,
    installerUrl: installer?.browser_download_url ?? null,
    installerName: installer?.name ?? null,
    releaseUrl: release.html_url,
  };
}

async function downloadUpdate(url: string, target: string, onProgress: (percent: number) => void): Promise<void> {
  const res = await fetch(url, { headers: UPDATE_HEADERS });
  if (!res.ok || !res.body) throw new Error('Update-Download fehlgeschlagen.');
  const total = Number(res.headers.get('content-length') || 0);
  const file = fs.createWriteStream(target);
  const reader = res.body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    file.write(Buffer.from(value));
    if (total > 0) onProgress(Math.min(99, Math.round((received / total) * 100)));
  }
  file.end();
  await new Promise<void>((resolve, reject) => {
    file.on('finish', () => resolve());
    file.on('error', reject);
  });
  onProgress(100);
}

async function checkForUpdates(): Promise<{ updateAvailable: boolean; version?: string; error?: string }> {
  if (updateCheckRunning) return { updateAvailable: false };
  updateCheckRunning = true;
  try {
    const release = await fetchLatestRelease();
    if (!release || !isNewerVersion(release.tag, app.getVersion())) {
      sendUpdateState({ status: 'up-to-date' });
      return { updateAvailable: false };
    }
    const version = displayVersion(release.tag);
    if (!isInstalledVariant() || !release.installerUrl || !release.installerName) {
      sendUpdateState({
        status: 'available',
        version,
        downloadUrl: release.releaseUrl,
        variant: isInstalledVariant() ? 'installer' : 'folder',
      });
      return { updateAvailable: true, version };
    }
    const target = updateFilePath(release.tag, release.installerName);
    if (fs.existsSync(target)) {
      pendingInstallPath = target;
      sendUpdateState({ status: 'downloaded', version });
      return { updateAvailable: true, version };
    }
    sendUpdateState({ status: 'downloading', version, percent: 0 });
    await downloadUpdate(release.installerUrl, target, (percent) => {
      sendUpdateState({ status: 'downloading', version, percent });
    });
    pendingInstallPath = target;
    sendUpdateState({ status: 'downloaded', version });
    return { updateAvailable: true, version };
  } catch (error) {
    sendUpdateState({ status: 'error', message: (error as Error).message });
    return { updateAvailable: false, error: (error as Error).message };
  } finally {
    updateCheckRunning = false;
  }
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
  checkForUpdates();
  setInterval(() => {
    checkForUpdates();
  }, UPDATE_CHECK_INTERVAL_MS);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function forceKillServerTree(): void {
  const pid = serverProcess?.pid;
  if (!pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { detached: true, stdio: 'ignore' }).unref();
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Prozess bereits beendet
    }
  }
}

async function shutdownServer(): Promise<void> {
  const child = serverProcess;
  if (!child) return;
  if (serverShutdownToken) {
    try {
      await fetch(`http://127.0.0.1:${SERVER_PORT}/shutdown`, {
        method: 'POST',
        headers: { 'x-pflegerp-shutdown': serverShutdownToken },
      });
    } catch {
      // Server nicht erreichbar – erzwungener Abbruch folgt
    }
  }
  await new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
    setTimeout(resolve, 8000);
  });
  if (child.exitCode === null && child.signalCode === null) {
    forceKillServerTree();
  }
  serverProcess = null;
  serverShutdownToken = null;
}

app.on('before-quit', (event) => {
  const windows = BrowserWindow.getAllWindows();
  if (isInstalledVariant() && !skipBackupPrompt && !backupPromptPending && windows.length > 0) {
    event.preventDefault();
    backupPromptPending = true;
    for (const win of windows) {
      win.webContents.send('pflegerp:backup-prompt');
    }
    return;
  }
  if (!serverProcess || serverStopRequested) return;
  serverStopRequested = true;
  event.preventDefault();
  shutdownServer().finally(() => {
    app.quit();
  });
});

ipcMain.handle('pflegerp:backup-prompt-result', async (_event, result: string) => {
  backupPromptPending = false;
  if (result === 'continue') {
    skipBackupPrompt = true;
    app.quit();
  }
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

ipcMain.handle('pflegerp:print-html', async (_event, filename: string, html: string) => {
  const printWindow = new BrowserWindow({ show: false });
  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const pdf = await printWindow.webContents.printToPDF({ printBackground: true });
    const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: filename });
    if (canceled || !filePath) return { saved: false };
    await fs.promises.writeFile(filePath, pdf);
    return { saved: true, filePath };
  } finally {
    printWindow.destroy();
  }
});

ipcMain.handle('pflegerp:select-directory', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  if (canceled || !filePaths.length) return { canceled: true };
  const selected = filePaths[0];
  const root = programRoot();
  const relative = path.relative(path.resolve(root), path.resolve(selected));
  if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
    return { canceled: false, error: 'Der Backup-Ordner darf nicht im Programmordner liegen.' };
  }
  return { canceled: false, filePath: selected };
});

ipcMain.handle('pflegerp:open-external', async (_event, url: string) => {
  await shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle('pflegerp:check-updates', async () => checkForUpdates());

ipcMain.handle('pflegerp:get-variant', async () => ({
  variant: isInstalledVariant() ? 'installer' : 'folder',
  programRoot: programRoot(),
}));

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function updateInstallScript(target: string): string {
  const archive = psQuote(target);
  const currentExe = psQuote(process.execPath);
  const logFile = psQuote(path.join(app.getPath('temp'), 'pflegerp-update-install.log'));
  const programFilesX86 = '${env:ProgramFiles(x86)}';
  return `$ErrorActionPreference = 'Stop'
$archive = ${archive}
$currentExe = ${currentExe}
$logFile = ${logFile}
try {
  Add-Content -Path $logFile -Value "Update-Installation gestartet: $archive"
  Start-Sleep -Seconds 2
  $installerPath = $archive
  if ($archive.ToLower().EndsWith('.zip')) {
    $workDir = $archive + '.dir'
    if (Test-Path $workDir) { Remove-Item -Recurse -Force $workDir }
    Expand-Archive -LiteralPath $archive -DestinationPath $workDir -Force
    $installer = Get-ChildItem -LiteralPath $workDir -Filter '*.exe' -Recurse | Select-Object -First 1
    if ($null -eq $installer) { throw 'Setup-Datei im Update-Archiv nicht gefunden.' }
    $installerPath = $installer.FullName
  }
  Add-Content -Path $logFile -Value "Starte Installer: $installerPath"
  $process = Start-Process -FilePath $installerPath -ArgumentList '/S' -Wait -PassThru
  Add-Content -Path $logFile -Value "Installer-Exitcode: $($process.ExitCode)"
  if ($process.ExitCode -ne 0) {
    Add-Content -Path $logFile -Value 'Erneuter Versuch mit Administratorrechten.'
    $process = Start-Process -FilePath $installerPath -ArgumentList '/S' -Verb RunAs -Wait -PassThru
    Add-Content -Path $logFile -Value "Zweiter Installer-Exitcode: $($process.ExitCode)"
    if ($process.ExitCode -ne 0) { throw "Installer fehlgeschlagen (Exitcode $($process.ExitCode))." }
  }
  Start-Sleep -Seconds 3
  $candidates = @()
  foreach ($base in @($env:ProgramFiles, ${programFilesX86}, (Join-Path $env:LOCALAPPDATA 'Programs'))) {
    if ($base) {
      $directory = Join-Path $base 'PflegERP'
      $executable = Join-Path $directory 'PflegERP.exe'
      if (Test-Path $executable) { $candidates += $executable }
    }
  }
  $uninstallPaths = @(
    'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
    'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
  )
  foreach ($path in $uninstallPaths) {
    $entries = Get-ItemProperty $path -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'PflegERP' }
    foreach ($entry in $entries) {
      if ($entry.InstallLocation) {
        $executable = Join-Path $entry.InstallLocation 'PflegERP.exe'
        if (Test-Path $executable) { $candidates += $executable }
      }
    }
  }
  $appPath = $candidates | Select-Object -First 1
  if (-not $appPath) { throw 'PflegERP.exe nach der Installation nicht gefunden.' }
  if (-not (Get-Process -Name 'PflegERP' -ErrorAction SilentlyContinue)) {
    Add-Content -Path $logFile -Value "Starte PflegERP: $appPath"
    Start-Process -FilePath $appPath
  }
} catch {
  $_ | Out-File -FilePath $logFile -Append
  if (Test-Path $currentExe -and -not (Get-Process -Name 'PflegERP' -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath $currentExe
  }
}
`;
}

ipcMain.handle('pflegerp:install-update', async () => {
  const target = pendingInstallPath;
  if (!target || !fs.existsSync(target)) return { ok: false };
  try {
    const scriptPath = path.join(app.getPath('temp'), `pflegerp-install-${Date.now()}.ps1`);
    fs.writeFileSync(scriptPath, updateInstallScript(target), 'utf8');
    await shutdownServer();
    spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'hidden', '-File', scriptPath], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    skipBackupPrompt = true;
    app.quit();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
});
