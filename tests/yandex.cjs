'use strict';
// Exercise the public provider choice with an empty jar. No form values,
// callback parameters or QR contents are read or written by this test.
const { app, BrowserWindow } = require('electron');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { mkdtempSync } = require('node:fs');
const { setTimeout: sleep } = require('node:timers/promises');
const folder = mkdtempSync(join(tmpdir(), 'emotify-yatest-'));
app.setPath('userData', folder);
app.setPath('sessionData', folder);
// Run without taking the foreground in the Deck game session.
if (process.platform === 'linux') {
  app.on('browser-window-created', (_e, window) => { window.show = () => {}; });
}
require('../app/main.cjs');
async function waitFor(fn, label, timeout=22000) {
  const end = Date.now()+timeout;
  do {
    if (await fn()) return;
    await sleep(250);
  } while (Date.now()<end);
  throw new Error('Timeout: '+label);
}
async function test(){
  await app.whenReady();
  await waitFor(()=>BrowserWindow.getAllWindows()[0]?.contentView.children.some(v=>v.webContents && v.webContents!==BrowserWindow.getAllWindows()[0].webContents), 'window');
  const win = BrowserWindow.getAllWindows()[0];
  const view = win.contentView.children.find(v=>v.webContents && v.webContents!==win.webContents);
  const web=view.webContents;
  const js=expr=>web.executeJavaScript(expr,true).catch(()=>null);
  const bar=expr=>win.webContents.executeJavaScript(expr,true);
  const page=()=>{try {const u=new URL(web.getURL());return u.hostname+u.pathname;}catch{return ''}};
  web.on('did-navigate',()=>console.log('Opened',page()));
  web.on('did-navigate-in-page',()=>console.log('SPA',page()));
  web.on('will-redirect',e=>{if(e.isMainFrame) console.log('Redirect',new URL(e.url).hostname)});
  web.on('did-fail-load',(_,code,err,url,main)=>{if(main)console.log('Load error',code,err)});
  web.session.webRequest.onErrorOccurred(d=> {
    if (d.url.includes('yandex') && d.error!=='net::ERR_ABORTED')
      console.log('Network',new URL(d.url).hostname,d.resourceType,d.error);
  });
  const button = 'document.querySelector(\'button[aria-label*="Яндекс"]\')';
  await waitFor(()=>js('Boolean('+button+')'),'provider');
  await js(button+'.click()');
  await waitFor(()=>page().startsWith('passport.yandex.'),'Yandex');
  await sleep(2500);
  const labels = () => js('Array.from(document.querySelectorAll("button,[role=button],input,h1,h2")).filter(b=>b.getClientRects().length).map(b=>(b.getAttribute("aria-label")||b.innerText||b.placeholder||b.type).slice(0,55))');
  const control = id => bar('document.getElementById('+JSON.stringify(id)+').click()');
  const qr = async () => {
    await waitFor(async () => page().endsWith('/magic') && (await labels())?.some(s => s.includes('Отсканируйте')), 'QR');
    console.log('QR sign-in page OK');
  };
  await waitFor(()=>bar('!document.querySelector("#ya").hidden'),'QR shortcut');
  await control('ya');
  await qr();
  await control('ya');
  await waitFor(async () => (await labels())?.includes('По лицу или отпечатку'),'other methods',9000);
  await sleep(900);
  const credentialsButton = await js(`(() => {
    const b = Array.from(document.querySelectorAll("button,[role=button],a")).find(el=>el.getClientRects().length && (el.getAttribute("aria-label")||el.innerText||'').includes("По лицу или отпечатку"));
    if (!b) return null;
    b.scrollIntoView({block:'center'});
    const rect = b.getBoundingClientRect();
    return {x:Math.round(rect.x+rect.width/2),y:Math.round(rect.y+rect.height/2)};
  })()`);
  console.log('Passkey choice present',Boolean(credentialsButton));
  if (credentialsButton) {
    if (win.isVisible()) {
      for (const type of ['mouseDown','mouseUp']) web.sendInputEvent({type,button:'left',clickCount:1,...credentialsButton});
    } else {
      // An unmapped X11 window has no mouse focus. Invoke only this provider
      // option directly and still require the real Yandex navigation below.
      await js(`Array.from(document.querySelectorAll("button,[role=button],a"))
        .find(el=>el.getClientRects().length && (el.getAttribute("aria-label")||el.innerText||'').includes("По лицу или отпечатку"))?.click()`);
    }
  }
  await waitFor(()=>bar('!document.querySelector("#confirm").hidden && document.querySelector("#accept").dataset.act==="yandex-qr"'),'passkey fallback',6000);
  console.log('Fallback available');
  await control('accept');
  await qr();
}
setTimeout(()=>app.exit(2),52000);
test().then(()=>app.exit(0)).catch(e=>{console.error(e.message);app.exit(1)});
