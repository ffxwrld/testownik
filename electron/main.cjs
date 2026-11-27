const { app, BrowserWindow, Menu, shell, session } = require('electron');
const path = require('path');
const { fileURLToPath } = require('url');
const { autoUpdater } = require('electron-updater');

/** @type {BrowserWindow | null} */
let mainWindow = null;

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

function isAllowedAppUrl(rawUrl, isDev, startUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (isDev) {
      return parsed.origin === new URL(startUrl).origin;
    }
    if (parsed.protocol !== 'file:') return false;
    const expectedPath = path.resolve(path.join(__dirname, '../dist/index.html'));
    const actualPath = path.resolve(fileURLToPath(parsed));
    return actualPath === expectedPath;
  } catch {
    return false;
  }
}

function createWindow() {
  const isMac = process.platform === 'darwin';

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#09090b', // zinc-950 — prevents black flash on zoom-out
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 18, y: 18 },
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Check if running from packaged app or dev server
  const isDev = !app.isPackaged;
  const startUrl = isDev
    ? 'http://localhost:5173'
    : `file://${path.join(__dirname, '../dist/index.html')}`;

  mainWindow.loadURL(startUrl);

  if (isDev) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Block unauthorized popup windows; only forward safe external schemes
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Prevent navigation/redirects to external or local non-app URLs inside the app window
  const handleNavigation = (event, url) => {
    if (!isAllowedAppUrl(url, isDev, startUrl)) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) {
        shell.openExternal(url);
      }
    }
  };
  mainWindow.webContents.on('will-navigate', handleNavigation);
  mainWindow.webContents.on('will-redirect', handleNavigation);

  mainWindow.webContents.on('will-prevent-unload', (event) => {
    const { dialog } = require('electron');
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Zamknij i odrzuć', 'Anuluj'],
      title: 'Odrzucić niezapisane zmiany?',
      message: 'Wszystkie niezapisane postępy w kreatorze przepadną po wyjściu.',
      defaultId: 1,
      cancelId: 1
    });
    
    if (choice === 0) {
      event.preventDefault(); // Allow the window to close
    }
  });

  createMenu();
}

function createMenu() {
  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'zoomIn', accelerator: 'CmdOrCtrl+=' },
        { role: 'zoomOut', accelerator: 'CmdOrCtrl+-' },
        { role: 'resetZoom', accelerator: 'CmdOrCtrl+0' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

let downloadedUpdatePath = null;

app.on('ready', () => {
  // Deny browser permissions by default (camera, mic, geolocation, notifications, etc.)
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  session.defaultSession.setPermissionCheckHandler(() => false);

  createWindow();
  
  autoUpdater.autoInstallOnAppQuit = false;
  // Disable automatic binary download/execution on all platforms until builds are code-signed (NV-02)
  autoUpdater.autoDownload = false;
  
  autoUpdater.on('update-downloaded', (info) => {
    downloadedUpdatePath = info.downloadedFile;
    if (mainWindow) {
      mainWindow.webContents.send('update-downloaded', { version: info?.version });
    }
  });

  autoUpdater.on('update-available', (info) => {
    if (mainWindow) {
      const safeInfo = { version: info?.version };
      // Notify user with a manual download link instead of silently downloading unsigned binaries
      mainWindow.webContents.send('update-available-mac', safeInfo);
    }
  });

  const { ipcMain } = require('electron');
  
  function installUpdateAndQuit() {
    if (!downloadedUpdatePath) return app.quit();
    autoUpdater.quitAndInstall(false, true);
  }

  ipcMain.on('restart-app', () => {
    installUpdateAndQuit();
  });

  ipcMain.on('zoom-set', (event, factor) => {
    if (mainWindow && typeof factor === 'number' && factor >= 0.5 && factor <= 3.0) {
      mainWindow.webContents.setZoomFactor(factor);
    }
  });

  // W razie błędu, wypisz do konsoli zamiast pokazywać okienko
  autoUpdater.on('error', (err) => {
    console.error('Błąd auto-updatera:', err);
  });

  // Uruchomienie sprawdzania (bez domyślnego powiadomienia systemowego)
  autoUpdater.checkForUpdates();
});

// Quit when all windows are closed, except on macOS.
app.on('window-all-closed', () => {
  if (downloadedUpdatePath) {
    installUpdateAndQuit();
  } else if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
