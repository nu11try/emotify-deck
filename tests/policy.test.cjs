'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { home, isService, allowedNavigation, secureURL, invitation, getPrefs, checkPermission, requestKey, yandexScreen } = require('../app/policy.cjs');

test('Выбор способа входа Яндекс ID появляется только на официальных страницах выбора', () => {
  const url = 'https://passport.yandex.ru/pwl-yandex/auth/';
  for (const screen of ['phone', 'add', 'webauthn-auth', 'magic']) {
    assert.equal(yandexScreen(url + screen + '?origin=oauth'), screen);
  }
  for (const invalid of [url + 'password', url + 'magic/unrelated',
    'https://passport.yandex.ru.example.com/pwl-yandex/auth/magic',
    'http://passport.yandex.ru/pwl-yandex/auth/add', home]) {
    assert.equal(yandexScreen(invalid), '');
  }
});

test('Переходы по ссылкам проверяют домен и протокол', () => {
  assert(isService(home));
  for (const url of ['https://emotify.ru.example', 'https://x@emotify.ru', 'https://emotify.ru@bad.example',
    'https://emotify.ru:8443/', 'http://emotify.ru', 'javascript:1', 'steam://run/1', 'file:///tmp/x', null]) {
    assert.equal(isService(url), false);
  }
  assert.equal(secureURL('data:,abc'), null);
});
test('Код и оба вида ссылок-приглашений', () => {
  assert.equal(invitation(' Ab_c-10 '), 'https://emotify.ru/invite/Ab_c-10');
  assert.equal(invitation('https://emotify.ru/invite/test?ref=x'), 'https://emotify.ru/invite/test');
  assert.equal(invitation('https://emotify.ru/teammates/room/abc/'), 'https://emotify.ru/teammates/room/abc/');
  for (const url of ['https://bad.example/invite/xx', 'https://emotify.ru/invite/%2f..', 'file:///tmp',
    'https://emotify.ru/invite/xxx/../app', 'https://emotify.ru/login', 'x'.repeat(160), '']) {
    assert.equal(invitation(url), null);
  }
});
test('Поставщик входа разрешён только при авторизации', () => {
  const ya = 'https://passport.yandex.ru/auth';
  assert(allowedNavigation(home, ya));
  assert(allowedNavigation(ya, 'https://emotify.ru/login/callback'));
  assert(!allowedNavigation('https://emotify.ru/app', ya));
  assert(!allowedNavigation(home, 'https://id.vk.com.invalid/'));
  assert(!isService(ya));
});
test('Разрешение микрофона не включает камеру, захват экрана и чтение буфера', () => {
  assert.equal(requestKey('media',{ mediaTypes:['audio'] }), 'mic');
  assert.equal(requestKey('media',{ mediaTypes:['video', 'audio'] }), null);
  assert.equal(requestKey('media',{}), null);
  assert.equal(requestKey('display-capture',{ mediaTypes:['audio'] }), null);
  const prefs = getPrefs({mic:true});
  assert(checkPermission('media', prefs, {mediaType:'audio'}));
  assert(!checkPermission('media', prefs, {mediaType:'video'}));
  for (const permission of ['display-capture', 'clipboard-read', 'notifications','openExternal', 'geolocation']) {
    assert(!checkPermission(permission, prefs, {}));
  }
});
test('Повреждённые или неизвестные настройки безопасно сбрасываются', () => {
  assert.deepEqual(getPrefs({mic:1, notifications:'true', zoom:0.1}), getPrefs(null));
  assert.equal(getPrefs({zoom:1.1}).zoom, 1.1);
});
