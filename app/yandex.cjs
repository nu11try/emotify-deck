'use strict';

const { setTimeout: delay } = require('node:timers/promises');
const { yandexScreen } = require('./policy.cjs');

// Passport uses an SPA. Direct navigation to /magic starts a fresh flow.
// Use only the visible choice buttons on its first screen, in an isolated
// world. Do not query inputs, QR data, cookies or the contents of the form.
function selectChoice() {
  if (!['https://passport.yandex.ru','https://passport.yandex.com'].includes(location.origin)) return false;
  const labels = {
    '/pwl-yandex/auth/phone': ['Другой способ входа','Other login methods','Other ways to log in'],
    '/pwl-yandex/auth/add': ['QR-код','QR code'],
    '/pwl-yandex/auth/magic': ['Войти другим способом','Log in another way']
  }[location.pathname.replace(/\/$/, '')];
  if (!labels) return false;
  const target = Array.from(document.querySelectorAll('button,[role="button"],a')).find(el =>
    el.getClientRects().length && labels.includes(el.innerText?.trim().replace(/[‑–]/g, '-')));
  if (!target || target.disabled) return false;
  target.click();
  return true;
}

async function chooseYandexMethod(web, qr) {
  const end = Date.now() + 5500;
  let previous = '';
  while (!web.isDestroyed() && Date.now() < end) {
    const current = web.getURL();
    const screen = yandexScreen(current);
    if (!screen || screen === (qr ? 'magic' : 'add')) return;
    if (previous !== screen) {
      if (screen === 'webauthn-auth') {
        const h = web.navigationHistory;
        const before = h.getEntryAtIndex(h.getActiveIndex() - 1);
        if (before && ['add','phone'].includes(yandexScreen(before.url))) {
          h.goBack();
        } else {
          // A reload on the same origin lets Passport restore its first step.
          const entry = new URL(current);
          entry.pathname = '/auth';
          await web.loadURL(entry.href);
        }
        previous = screen;
      } else {
        const clicked = await web.executeJavaScriptInIsolatedWorld(1002, [
          { code: '(' + selectChoice.toString() + ')()' }
        ], true);
        if (clicked) previous = screen;
      }
    }
    await delay(120);
  }
}

module.exports = { chooseYandexMethod };
