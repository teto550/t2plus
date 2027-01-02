// T2+ desktop shell: runs the cashier page offline, prints straight to the
// receipt printer, opens the cash drawer and keeps daily backups.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { autoUpdater } = require('electron-updater');

let win = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

const backupDir = () => path.join(app.getPath('documents'), 'T2plus', 'backups');
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function createWindow() {
  win = new BrowserWindow({
    width: 1366, height: 768, minWidth: 1000, minHeight: 640,
    backgroundColor: '#e7e4df', title: 'T2+',
    icon: path.join(__dirname, 'app', 'icon.png'),
    autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  // Links open in the normal browser; the cashier page never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('will-attach-webview', e => e.preventDefault());
  // The cashier never needs the camera, microphone, location or notifications.
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (i.key === 'F12' && i.control && i.shift) win.webContents.openDevTools({ mode: 'detach' });
  });

  win.on('close', e => {
    if (quitting) return;
    e.preventDefault();
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['اقفل البرنامج', 'رجوع'], defaultId: 1, cancelId: 1, title: 'T2+', message: 'تقفل برنامج الكاشير؟' });
    if (r === 0) {
      quitting = true;
      win.webContents.send('t2:before-quit');
      setTimeout(() => app.quit(), 800);
    }
  });
}

app.whenReady().then(() => {
  createWindow();
  if (app.isPackaged) {
    // Updates come from the GitHub releases of teto550/t2plus; they download in the
    // background and install when the program is closed. Saved data stays in place.
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-downloaded', info => { if (win && !win.isDestroyed()) win.webContents.send('t2:update', { version: info.version }); });
    autoUpdater.on('error', () => {});
    const check = () => autoUpdater.checkForUpdates().catch(() => {});
    setTimeout(check, 8000);
    setInterval(check, 4 * 60 * 60 * 1000);
  }
});

ipcMain.handle('t2:installupdate', () => {
  quitting = true;
  setTimeout(() => autoUpdater.quitAndInstall(false, true), 300);
  return true;
});
app.on('window-all-closed', () => app.quit());

ipcMain.handle('t2:printers', async () => {
  const list = await win.webContents.getPrintersAsync();
  return list.map(p => ({ name: p.name, def: !!p.isDefault }));
});

ipcMain.handle('t2:print', async (_e, o) => {
  const paper = Number(o && o.paper) === 58 ? 58 : 80;
  const html = String((o && o.html) || '');
  const pw = new BrowserWindow({ show: false, width: paper === 58 ? 220 : 302, height: 600, webPreferences: { sandbox: true, contextIsolation: true } });
  try {
    await pw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const h = await pw.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)', true);
    const height = Math.max(60000, Math.ceil((Number(h) || 400) * 264.6) + 8000);
    const opts = {
      silent: !!(o && o.silent && o.printer), printBackground: true,
      copies: Math.max(1, Math.min(5, Number(o && o.copies) || 1)),
      margins: { marginType: 'none' },
      pageSize: { width: paper * 1000, height }
    };
    if (o && o.printer) opts.deviceName = String(o.printer);
    return await new Promise(res => pw.webContents.print(opts, (ok, err) => res({ ok, err: ok ? '' : String(err || '') })));
  } catch (err) {
    return { ok: false, err: String(err && err.message || err) };
  } finally {
    setTimeout(() => { if (!pw.isDestroyed()) pw.destroy(); }, 1500);
  }
});

// Cash drawer: send the ESC/POS "open drawer" bytes to the receipt printer as raw data.
ipcMain.handle('t2:drawer', async (_e, printer) => {
  const list = await win.webContents.getPrintersAsync();
  if (!list.some(p => p.name === printer)) return { ok: false, err: 'printer not found' };
  const script = app.isPackaged ? path.join(process.resourcesPath, 'drawer.ps1') : path.join(__dirname, 'drawer.ps1');
  return new Promise(res => execFile('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Printer', printer, '-Hex', '1B,70,00,19,FA,1B,70,01,19,FA'],
    { windowsHide: true, timeout: 15000 },
    err => res({ ok: !err, err: err ? String(err.message) : '' })));
});

ipcMain.handle('t2:backup', async (_e, json) => {
  try {
    const dir = backupDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `T2plus-${today()}.json`), String(json), 'utf8');
    const files = fs.readdirSync(dir).filter(f => /^T2plus-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    for (const f of files.slice(0, Math.max(0, files.length - 60))) fs.unlinkSync(path.join(dir, f));
    return { ok: true };
  } catch (err) { return { ok: false, err: String(err.message) }; }
});

ipcMain.handle('t2:saveas', async (_e, name, text) => {
  const safe = String(name || 'T2plus.txt').replace(/[\\/:*?"<>|]/g, '_');
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), safe) });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, String(text), 'utf8');
  return { ok: true };
});

ipcMain.handle('t2:openbackups', async () => {
  fs.mkdirSync(backupDir(), { recursive: true });
  return shell.openPath(backupDir());
});

ipcMain.handle('t2:version', () => app.getVersion());
