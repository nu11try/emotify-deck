'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { copyFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { keyboardShortcut } = require('../app/policy.cjs');

test('Клавиатуру вызывает только одиночное нажатие F9 в режиме Деки', () => {
  const f9 = { key: 'F9', type: 'keyDown' };
  assert.equal(keyboardShortcut(f9, true), true);
  assert.equal(keyboardShortcut(f9, false), false);
  for (const modifier of ['alt', 'meta', 'shift', 'control', 'isAutoRepeat']) {
    assert.equal(keyboardShortcut({ ...f9, [modifier]: true }, true), false);
  }
  for (const input of [{ type: 'keyUp' }, { type: 'focus' }, { key: 'x' }, { key: 'F8' }, { key: 'F10' }]) {
    assert.equal(keyboardShortcut({ ...f9, ...input }, true), false);
  }
});

test('Только процесс Emotify в игровом режиме получает простой метод ввода GTK', t => {
  const dir = mkdtempSync(join(tmpdir(), 'emotify keyboard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const launcher = join(dir, 'run.sh');
  copyFileSync(join(__dirname, '../packaging/run.sh'), launcher);
  mkdirSync(join(dir, 'runtime'));
  writeFileSync(join(dir, 'runtime/emotify-deck'),
    '#!/bin/sh\nprintf "%s\\n" "$GTK_IM_MODULE" "$@"\n', { mode: 0o755 });
  const run = (env, args = []) => execFileSync('bash', [launcher, ...args], {
    env: { PATH: process.env.PATH, GTK_IM_MODULE: 'Steam', ...env }, encoding: 'utf8',
  }).trim().split('\n');
  for (const env of [{ XDG_CURRENT_DESKTOP: 'gamescope' }, { GAMESCOPE_WAYLAND_DISPLAY: 'gamescope-0' },
    { SteamDeck: '1' }, {}]) {
    assert.deepEqual(run(env, Object.keys(env).length ? [] : ['--deck']),
      ['gtk-im-context-simple', '--class=emotify-deck', '--deck']);
  }
  assert.deepEqual(run({ XDG_CURRENT_DESKTOP: 'KDE', GTK_IM_MODULE: 'ibus' }), ['ibus', '--class=emotify-deck']);
});
