'use strict';

const { app, Menu, BrowserWindow, WebContentsView, ipcMain, session, shell, systemPreferences } = require('electron');
const { readFileSync, writeFileSync, renameSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { home, isService, isProvider, allowedNavigation, secureURL, invitation, getPrefs, zoomLevels, requestKey, checkPermission, yandexScreen, keyboardShortcut } = require('./policy.cjs');
const { chooseYandexMethod } = require('./yandex.cjs');

const name = 'Emotify Deck';
const toolbarHeight = 54;
const mac = process.platform === 'darwin';
const deckMode = process.platform === 'linux' && (process.argv.includes('--deck') || process.env.XDG_CURRENT_DESKTOP === 'gamescope');
const localPage = pathToFileURL(join(__dirname, 'shell.html')).href;
const hardened = { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false };

app.setName(name);
app.enableSandbox();
if (deckMode) app.commandLine.appendSwitch('ozone-platform', 'x11');
app.commandLine.appendSwitch('lang', 'ru');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
let windowRef;

function restore() {
  if (!windowRef || windowRef.isDestroyed()) return;
  if (windowRef.isMinimized()) windowRef.restore();
  windowRef.show();
  windowRef.focus();
}

async function start() {
  // Match macOS's address selection on dual-stack networks (including VPNs).
  if (mac) app.configureHostResolver({ enableBuiltInResolver: false });
  const file = join(app.getPath('userData'), 'controls.json');
  let prefs = getPrefs();
  try { prefs = getPrefs(JSON.parse(readFileSync(file, 'utf8'))); } catch { /* First start */ }
  function save() {
    try {
      writeFileSync(file + '.tmp', JSON.stringify(prefs), { mode: 0o600 });
      renameSync(file + '.tmp', file);
    } catch { console.warn('Не удалось сохранить настройки приложения'); }
  }

  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([
    { label: name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'quit' }] },
    { label: 'Правка', submenu: ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].map(role => ({ role })) },
    { label: 'Окно', submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }, { role: 'close' }] }
  ]) : null);

  const local = session.fromPartition('controls');
  const service = session.fromPartition('persist:emotify');
  const win = windowRef = new BrowserWindow({
    title: name, width: 1280, height: 800, minWidth: 760, minHeight: 540, useContentSize: true,
    show: false, fullscreen: deckMode, autoHideMenuBar: true,
    backgroundColor: '#0c111e', icon: join(__dirname, 'icon.png'),
    webPreferences: { ...hardened, session: local, preload: join(__dirname, 'preload.cjs') }
  });
  const bar = win.webContents;
  const view = new WebContentsView({
    webPreferences: { ...hardened, session: service, backgroundThrottling: false }
  });
  const web = view.webContents;
  const history = web.navigationHistory;
  view.setBackgroundColor('#0c111e');
  view.setVisible(false);
  win.contentView.addChildView(view);

  let panel = '', status = 'loading', ready = false, pending = null, muted = false;
  let external = null, nextLocation = home, lastVisible = false, errorCode = '', timeout;
  let inviteError = false, hideBar = false, retry, attemptUrl = home, tries = 0, failedDocument = false;
  const fit = () => {
    const [width, height] = win.getContentSize();
    const y = hideBar && !panel ? 0 : toolbarHeight;
    view.setBounds({ x: 0, y, width, height: Math.max(1, height - y) });
  };
  function render() {
    if (!ready || win.isDestroyed() || web.isDestroyed() || bar.isDestroyed()) return;
    const yandex = status === 'ready' ? yandexScreen(web.getURL()) : '';
    const shownPanel = panel || (yandex === 'webauthn-auth' ? 'passkey' : '');
    const visible = status === 'ready' && !shownPanel;
    if (visible !== lastVisible) {
      view.setVisible(visible);
      if (visible) web.focus();
      else bar.focus();
      lastVisible = visible;
    }
    fit();
    bar.send('deck:state', {
      prefs, status, panel: shownPanel, yandex, errorCode, muted, inviteError, mac, deckMode,
      provider: isProvider(web.getURL()) ? new URL(web.getURL()).hostname : '',
      link: external?.hostname || '', back: history.canGoBack(), forward: history.canGoForward()
    });
  }

  function cancelPermission() {
    const entry = pending;
    pending = null;
    if (entry) {
      clearTimeout(entry.timer);
      for (const resolve of entry.callbacks) resolve(false);
    }
  }
  function openPanel(id = '') {
    if (pending) cancelPermission();
    panel = id;
    inviteError = false;
    if (id !== 'external') external = null;
    render();
  }

  function leaveSite(value) {
    const url = secureURL(value);
    if (!url || panel || !win.isFocused()) return;
    if (isService(value)) {
      nextLocation = url.href;
      openPanel('navigate');
    } else {
      external = url;
      openPanel('external');
    }
  }
  const prevent = event => event.preventDefault();
  bar.on('will-navigate', prevent);
  bar.setWindowOpenHandler(() => ({ action: 'deny' }));
  web.setWindowOpenHandler(({ url }) => {
    leaveSite(url);
    return { action: 'deny' };
  });
  const restrict = (event) => {
    if (!event.isMainFrame || allowedNavigation(web.getURL(), event.url)) return;
    event.preventDefault();
    if (status === 'loading') failed('REDIRECT');
    leaveSite(event.url);
  };
  web.on('will-navigate', restrict);
  web.on('will-redirect', restrict);
  service.on('will-download', prevent);

  // The bundled panel can sample local audio only during a user-initiated test.
  const localMic = (wc, permission) => wc === bar && bar.getURL() === localPage &&
    panel === 'settings' && permission === 'media';
  local.setPermissionCheckHandler((wc, p, _origin, details) => localMic(wc, p) && details.mediaType !== 'video');
  local.setPermissionRequestHandler((wc, p, done, details) =>
    done(localMic(wc, p) && requestKey(p, details) === 'mic'));

  function trusted(wc, url, details) {
    return wc === web && !web.isDestroyed() && isService(web.getURL()) && isService(url)
      && details.isMainFrame !== false && (!details.requestingUrl || isService(details.requestingUrl));
  }
  service.setPermissionCheckHandler((wc, p, origin, details) => {
    if (!wc && p === 'notifications') return prefs.notifications && isService(origin);
    return trusted(wc, origin, details) && checkPermission(p, prefs, details);
  });
  service.setPermissionRequestHandler((wc, p, done, details) => {
    if (!trusted(wc, details.requestingUrl, details)) return done(false);
    const key = requestKey(p, details);
    if (!key) return done(p !== 'media' && checkPermission(p, prefs, details));
    if (prefs[key]) return done(true);
    if (pending?.key === key) return void pending.callbacks.push(done);
    if (panel) return done(false);
    panel = key;
    pending = { key, callbacks: [done], timer: setTimeout(() => openPanel(), 60000) };
    render();
  });

  async function allow() {
    const entry = pending;
    if (!entry || entry.busy) return;
    entry.busy = true;
    let ok = true;
    if (entry.key === 'mic' && mac) {
      try { ok = await systemPreferences.askForMediaAccess('microphone'); } catch { ok = false; }
    }
    if (pending !== entry) return;
    clearTimeout(entry.timer);
    pending = null;
    prefs[entry.key] = ok;
    save();
    openPanel(ok ? '' : 'system');
    for (const done of entry.callbacks) done(ok);
  }

  function failed(code) {
    clearTimeout(timeout);
    errorCode = code;
    status = 'error';
    if (pending) openPanel();
    render();
  }
  function loading() {
    clearTimeout(timeout);
    status = 'loading';
    errorCode = '';
    timeout = setTimeout(() => {
      if (status === 'loading') failed('TIMEOUT');
    }, 30000);
    render();
  }
  function navigate(url, retrying = false) {
    if (!isService(url)) return;
    clearTimeout(retry);
    if (!retrying) tries = 0;
    attemptUrl = url;
    loading();
    openPanel();
    // Load failures are handled once in did-fail-load, also for user navigation.
    web.loadURL(url).catch(() => {});
  }
  web.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) {
      failedDocument = false;
      if (pending) openPanel();
      loading();
    }
  });
  web.on('did-fail-load', (_ev, code, detail, url, main) => {
    if (!main || code === -3) return;
    failedDocument = true;
    // Retry only an explicit GET issued by this shell. Never replay a form.
    if (attemptUrl && url === attemptUrl && tries < 2 && [-15,-21,-101,-102,-118].includes(code)) {
      tries++;
      retry = setTimeout(() => navigate(url, true), 400 * tries);
      return;
    }
    failed(detail);
  });
  web.on('render-process-gone', () => failed('RENDERER'));
  web.on('dom-ready', () => {
    if (failedDocument || (!isService(web.getURL()) && !isProvider(web.getURL()))) return;
    if (status === 'error') return;
    attemptUrl = null;
    clearTimeout(timeout);
    web.setZoomFactor(prefs.zoom);
    web.setAudioMuted(muted);
    status = 'ready';
    render();
  });
  web.on('did-navigate-in-page', render);
  web.on('did-finish-load', render);
  web.on('enter-html-full-screen', () => { hideBar = true; fit(); });
  web.on('leave-html-full-screen', () => { hideBar = false; fit(); });
  win.on('resize', fit);
  win.on('page-title-updated', prevent);
  win.on('closed', () => {
    clearTimeout(timeout);
    clearTimeout(retry);
    cancelPermission();
    if (!web.isDestroyed()) web.close();
    windowRef = null;
    app.quit();
  });

  let choosing = false;
  function act(action, value) {
    if (web.isDestroyed() || win.isDestroyed()) return;
    if (pending && !['allow', 'cancel', 'mute'].includes(action)) return;
    switch (action) {
      case 'back': if (history.canGoBack()) { openPanel(); history.goBack(); } break;
      case 'forward': if (history.canGoForward()) { openPanel(); history.goForward(); } break;
      case 'cancel': openPanel(); break;
      case 'invite': case 'settings': openPanel(panel === action ? '' : action); break;
      case 'allow': void allow(); break;
      case 'revoke':
        if (panel !== 'settings') break;
        prefs.mic = prefs.notifications = false;
        save();
        // A live capture track only stops when its document is closed.
        navigate(home);
        break;
      case 'join': {
        if (panel !== 'invite') break;
        const url = invitation(value);
        if (url) navigate(url);
        else inviteError = true;
        break;
      }
      case 'open':
        if (panel === 'external' && external) {
          const url = external.href;
          openPanel();
          shell.openExternal(url).catch(() => openPanel('browserError'));
        } else if (panel === 'navigate') navigate(nextLocation);
        break;
      case 'home': navigate(home); break;
      case 'yandex-qr': case 'yandex-other': {
        if (choosing || !yandexScreen(web.getURL()) || status !== 'ready') return;
        choosing = true;
        openPanel();
        chooseYandexMethod(web, action === 'yandex-qr')
          .catch(() => {})
          .finally(() => { choosing = false; render(); });
        break;
      }
      case 'reload':
        if (status === 'ready' && isService(web.getURL())) {
          openPanel();
          web.reload();
        } else navigate(home);
        break;
      case 'mute': muted = !muted; web.setAudioMuted(muted); break;
      case 'zoom': {
        const pos = zoomLevels.indexOf(prefs.zoom);
        prefs.zoom = value === 0 ? 1 : zoomLevels[pos + Math.sign(value)] ?? prefs.zoom;
        web.setZoomFactor(prefs.zoom);
        save();
        break;
      }
      default: return;
    }
    render();
  }

  ipcMain.on('deck:act', (event, action, value) => {
    if (event.sender === bar && event.senderFrame === bar.mainFrame && event.senderFrame.url === localPage) {
      act(action, value);
    }
  });
  function keyboard(event, input) {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    if (keyboardShortcut(input, deckMode) && win.isFocused()) {
      event.preventDefault();
      // Only a local keypress can request the keyboard. No URL comes from the site.
      void shell.openExternal('steam://open/keyboard').catch(() => {
        console.warn('Не удалось вызвать клавиатуру Steam по F9');
      });
      return;
    }
    const key = input.key;
    const mod = mac ? input.meta : input.control;
    let action, value;
    if (key === 'Escape' && panel) action = 'cancel';
    else if (key === 'F8') action = 'mute';
    else if (key === 'F10') action = 'settings';
    else if (mod && key.toLowerCase() === 'i') action = 'invite';
    else if (mod && ['+', '=', '-', '0'].includes(key)) {
      action = 'zoom';
      value = key === '-' ? -1 : key === '0' ? 0 : 1;
    } else if (input.alt && key === 'ArrowLeft') action = 'back';
    else if (input.alt && key === 'ArrowRight') action = 'forward';
    if (action) { event.preventDefault(); act(action, value); }
  }
  web.on('before-input-event', keyboard);
  bar.on('before-input-event', keyboard);
  await bar.loadURL(localPage);
  ready = true;
  fit();
  win.show();
  navigate(home);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', restore);
  app.on('activate', restore);
  app.whenReady().then(start).catch(error => {
    console.error(error.message);
    app.exit(1);
  });
}
