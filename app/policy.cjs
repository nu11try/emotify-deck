'use strict';

const origin = 'https://emotify.ru';
// The service restores its own session on /login and routes existing users to chat.
const home = origin + '/login';
const zoomLevels = [0.8, 0.9, 1, 1.1, 1.2, 1.3];

function secureURL(value) {
  if (typeof value !== 'string' || value.length > 8192) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

function isService(value) {
  return secureURL(value)?.origin === origin;
}

// Keep the identity provider in the same browser session until the redirect
// back to Emotify. A sign-in page never inherits permissions from the service.
const providers = new Set([
  'oauth.yandex.ru', 'passport.yandex.ru', 'id.yandex.ru', 'oauth.yandex.com',
  'passport.yandex.com', 'id.vk.com', 'oauth.vk.com', 'login.vk.com',
  'id.vk.ru', 'oauth.vk.ru', 'login.vk.ru', 'discord.com'
]);
function isProvider(value) {
  const u = secureURL(value);
  return Boolean(u && !u.port && providers.has(u.host));
}
function allowedNavigation(from, to) {
  if (isService(to)) return true;
  if (!isProvider(to)) return false;
  return isProvider(from) || (isService(from) &&
    /^\/(login|register|auth|discord-login|account-link)(\/|$)/.test(new URL(from).pathname));
}

// Keep Yandex's own login page, return address and OAuth state in the
// provider view. The toolbar receives a screen name only.
function yandexScreen(value) {
  const u = secureURL(value);
  if (!u || !['passport.yandex.ru', 'passport.yandex.com'].includes(u.host)) return '';
  return /^\/pwl-yandex\/auth\/(phone|add|webauthn-auth|magic)\/?$/.exec(u.pathname)?.[1] || '';
}
function invitation(value) {
  if (typeof value !== 'string' || value.length > 512) return null;
  const text = value.trim();
  // Reject ambiguous paths before the URL parser folds dot segments.
  if (/[%\\\s]|\.\./.test(text.split(/[?#]/, 1)[0])) return null;
  const url = secureURL(/^[a-zA-Z0-9_-]{2,150}$/.test(text) ? origin + '/invite/' + text : text);
  if (!url || url.origin !== origin || !/^\/(invite|teammates\/room)\/[a-zA-Z0-9_-]{2,150}\/?$/.test(url.pathname)) {
    return null;
  }
  return origin + url.pathname;
}

function getPrefs(data) {
  return {
    zoom: zoomLevels.includes(data?.zoom) ? data.zoom : 1,
    mic: data?.mic === true,
    notifications: data?.notifications === true
  };
}

function checkPermission(permission, prefs, details) {
  if (permission === 'media') return prefs.mic && details.mediaType !== 'video';
  if (permission === 'notifications') return prefs.notifications;
  return permission === 'fullscreen' || permission === 'clipboard-sanitized-write';
}

function requestKey(permission, details) {
  if (permission === 'notifications') return 'notifications';
  if (permission === 'media' && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio') return 'mic';
  return null;
}

function keyboardShortcut(input, deckMode) {
  return deckMode && input.type === 'keyDown' && input.key === 'F9' && !input.isAutoRepeat
    && !input.control && !input.meta && !input.shift && !input.alt;
}

module.exports = { home, isService, isProvider, allowedNavigation, secureURL, invitation, getPrefs, zoomLevels, requestKey, checkPermission, yandexScreen, keyboardShortcut };
