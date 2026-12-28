'use strict';
// Run with the unmodified Electron binary. All browser data lives in a temporary
// profile. No remote debugger, test endpoint or IPC channel ships in the app.
const { app, BrowserWindow, session, systemPreferences } = require('electron');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const profile = fs.mkdtempSync(join(tmpdir(), 'emotify-smoke-'));
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
const out = process.env.SMOKE_OUT || join(process.cwd(), '.build');
fs.mkdirSync(out, { recursive: true });
if (process.platform === 'darwin') {
  // The fake permission result applies only to this unbundled test process.
  systemPreferences.askForMediaAccess = async () => true;
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, label, timeout = 12000) {
  const end = Date.now() + timeout;
  do {
    if (await fn()) return;
    await pause(125);
  } while (Date.now() < end);
  throw new Error('Timeout: ' + label);
}
const finish = (code) => {
  console.log(code === 0 ? 'SMOKE OK' : 'SMOKE FAILED');
  app.exit(code);
};
const watchdog = setTimeout(() => finish(1), 90000);
require('../app/main.cjs');
async function smoke() {
  await app.whenReady();
  await waitFor(() => BrowserWindow.getAllWindows()[0]?.isVisible(), 'window visible');
  const win = BrowserWindow.getAllWindows()[0];
  const view = win.contentView.children.find(v => v.webContents && v.webContents !== win.webContents);
  const bar = win.webContents;
  const web = view.webContents;
  const js = (wc, src) => wc.executeJavaScript(src, true);
  const ui = src => js(bar, src);
  const site = src => js(web, src);
  const click = selector => ui('document.querySelector('+ JSON.stringify(selector) +').click()');
  const showing = id => ui('!document.querySelector("#'+ id +'").hidden');
  const capture = async (label, wc) => {
    await pause(300);
    const file = (await wc.capturePage()).resize({width:1280});
    fs.writeFileSync(join(out, label + '.png'),file.toPNG());
  };
  bar.on('console-message', details => {
    if (details.level === 'error') console.error('Panel error', details.message);
  });
  const context = session.fromPartition('persist:emotify');
  context.webRequest.onErrorOccurred(details => {
    if (details.url.startsWith('https:')) console.log('Load diagnostic', new URL(details.url).hostname, details.resourceType, details.error);
  });
  if (process.env.OFFLINE_TEST !== '1') {
    await waitFor(async () => view.getVisible() && await site('!!document.querySelector("input[type=password]")').catch(() => false),
      'Emotify login', 33000).catch(async e => {
        console.log('login error', web.getURL().split('?')[0], await ui('document.querySelector("#reason").innerText'));
        await capture('error-controls',bar);
        await capture('error-page',web);
        throw e;
      });
    assert.equal(new URL(web.getURL()).origin, 'https://emotify.ru');
    assert(await site('typeof require === "undefined" && typeof process === "undefined" && !window.deck && isSecureContext'));
    // Verify the ordinary sign-in path without credentials or form submission.
    const form = await site(`(() => {
      const email = document.querySelector('input[type=email], input[autocomplete=username], input[placeholder*="@"]');
      const password = document.querySelector('input[type=password]');
      const visible = el => !!el?.getClientRects().length;
      const fields = [email, password].map(el => {
        if (!visible(el) || el.disabled || el.readOnly) return false;
        el.focus();
        return document.activeElement === el;
      });
      password?.blur();
      const login = [...document.querySelectorAll('button')].some(b => visible(b) && b.innerText.trim() === 'Войти');
      return { fields, login };
    })()`);
    assert.deepEqual(form, { fields: [true, true], login: true });
    console.log('Email and password fields accept focus, sign-in button present');
    console.log('Emotify login OK',view.getBounds(),await site('!!window.RTCPeerConnection && !!navigator.mediaDevices'));
    await capture('site',web);
    await capture('bar',bar);
  }
  await click('[data-act=invite]');
  await waitFor(() => showing('invite'), 'invite form');
  await ui('document.querySelector("#url").value="https://invalid.example";document.querySelector("form").requestSubmit()');
  await waitFor(() => showing('badUrl'), 'link denied');
  await click('[data-act=settings]');
  await waitFor(() => showing('settings'), 'settings');
  await capture('settings',bar);
  assert(!await ui('document.querySelector("main").scrollHeight > document.querySelector("main").clientHeight + 1'));
  await click('[data-zoom="1"]');
  await waitFor(() => Math.abs(web.getZoomFactor() - 1.1) < 0.001, 'zoom');
  await click('[data-zoom="0"]');
  await click('#sound');
  await waitFor(() => web.isAudioMuted(), 'speaker mute');
  await click('#sound');
  await waitFor(() => !web.isAudioMuted(), 'speaker unmute');
  await click('#test');
  await pause(1300);
  console.log('Microphone check', await ui('document.querySelector("#meterText").innerText'));
  await capture('checking',bar);
  assert.equal(await ui('document.querySelector("#test").textContent'), 'Остановить');
  await click('#settings [data-act=cancel]');
  await waitFor(() => ui('!test'), 'local test stopped');
  console.log('Controls OK');
  if (!fs.existsSync(join(__dirname,'loopback.html'))) return;
  // Intercept the fixture in this isolated session only, with no network service.
  const fixture = fs.readFileSync(join(__dirname,'loopback.html'), 'utf8');
  context.protocol.handle('https', () => new Response(fixture,{ headers:{'Content-Type':'text/html;charset=utf-8'} }));
  await web.loadURL('https://emotify.ru/test');
  await waitFor(() => view.getVisible(), 'test document');
  await site('start()');
  await waitFor(() => showing('confirm'), 'permission gate');
  await capture('permission',bar);
  await click('#accept');
  await waitFor(() => site('result.ready || result.error'), 'loopback active');
  console.log('WebRTC',await site('result'));
  assert(await site('result.ready'));
  const before = await site('snapshot()');
  win.hide();
  await pause(2700);
  const after = await site('snapshot()');
  console.log('Loopback while hidden',before,after);
  assert(after.bytes > before.bytes && after.audible > before.audible && after.messages > before.messages);
  assert.equal(after.visibility, 'visible');
  win.show();
  assert.equal(await site('videoDenied()'),true);
  await web.loadURL('https://id.vk.com/test');
  assert.equal(await site('audioDenied()'),true);
  console.log('Camera and cross-origin permissions denied');
}
smoke().then(() => { clearTimeout(watchdog); finish(0); }).catch(e => { console.error(e); finish(1); });
