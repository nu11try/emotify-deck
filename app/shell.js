'use strict';

const $ = selector => document.querySelector(selector);
const send = window.deck.act;
let current = '', test, checkNumber = 0, restarting = false;
const bars = Array.from({ length: 32 }, () => $('.meter').appendChild(document.createElement('i')));
const meterText = $('#meterText');

function meter(level) {
  const count = Math.round(level * bars.length);
  bars.forEach((bar, i) => bar.classList.toggle('lit', i < count));
  $('.meter').setAttribute('aria-valuenow', Math.round(level * 100));
}
function stopTest(text = 'Проверка системного входа') {
  ++checkNumber;
  if (test) {
    clearTimeout(test.timer);
    cancelAnimationFrame(test.frame);
    for (const track of test.stream?.getTracks() || []) track.stop();
    void test.ctx?.close();
    test = null;
  }
  meter(0);
  meterText.textContent = text;
  $('#test').textContent = 'Проверить';
}

async function startTest() {
  if (test) return stopTest();
  const id = ++checkNumber;
  meterText.textContent = 'Доступ к микрофону…';
  test = { peak: 0 };
  $('#test').textContent = 'Остановить';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    if (id !== checkNumber) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    test.stream = stream;
    const ctx = test.ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    meterText.textContent = 'Скажи что-нибудь';
    function sample() {
      if (id !== checkNumber) return;
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const x of samples) energy += x * x;
      const volume = Math.sqrt(energy / samples.length);
      test.peak = Math.max(volume, test.peak);
      meter(Math.max(0, Math.min(1, (20 * Math.log10(volume || 1e-8) + 60) / 60)));
      test.frame = requestAnimationFrame(sample);
    }
    sample();
    test.timer = setTimeout(() => stopTest(test.peak > 0.003 ? 'Сигнал есть' : 'Звук почти не слышен'), 10000);
  } catch (e) {
    if (id === checkNumber) stopTest(e.name === 'NotAllowedError' ? 'Нет доступа к микрофону' : 'Микрофон недоступен');
  }
}

function shortcuts(mac, deckMode) {
  $('#how').textContent = mac
    ? 'Войди в голосовую комнату и переключись в игру. Разговор продолжится, пока приложение открыто.'
    : 'Войди в голосовую комнату. Нажми STEAM и запусти игру из библиотеки. Чтобы вернуться, выбери Emotify Deck в меню STEAM.';
  const keys = mac ? [['⌘ + Tab', 'Сменить окно'], ['⌘ + I', 'Ввести приглашение'], ['F8', 'Звук Emotify'], ['⌘ + / −', 'Изменить масштаб']]
    : [[deckMode ? 'STEAM + X / F9' : 'STEAM + X', 'Клавиатура'], ['STEAM + трекпад', 'Курсор справа'], ['STEAM + R2', 'Левый клик']];
  $('#shortcuts').replaceChildren();
  for (const [label, caption] of keys) {
    const row = document.createElement('div');
    row.className = 'row';
    const key = document.createElement('kbd');
    key.textContent = label;
    row.append(key, document.createTextNode(caption));
    $('#shortcuts').append(row);
  }
}

const dialogs = {
  passkey: ['Выбери способ входа в Яндекс', 'В этом окне недоступен вход по лицу или отпечатку. Открой QR-код Яндекса и отсканируй его телефоном или выбери другой способ входа.', 'Войти по QR-коду', 'yandex-qr'],
  mic: ['Разрешить микрофон?', 'Сайт emotify.ru запрашивает доступ для голосового общения. Разрешение сохранится на этом устройстве. Его можно сбросить в настройках приложения.', 'Разрешить', 'allow'],
  notifications: ['Включить уведомления?', 'Emotify сможет показывать системные уведомления на этом устройстве.', 'Включить', 'allow'],
  system: ['Доступ отключён в macOS', 'Открой Системные настройки → Конфиденциальность и безопасность → Микрофон. Разреши доступ для Emotify Deck и запусти приложение заново.', 'Понятно', 'cancel'],
  browserError: ['Браузер недоступен', 'Установи браузер в режиме рабочего стола и назначь его браузером по умолчанию.', 'Понятно', 'cancel'],
  navigate: ['Открыть страницу Emotify?', 'Она заменит текущую страницу. Если ты в голосовой комнате, разговор прервётся.', 'Открыть', 'open'],
  external: ['', 'Ссылка откроется в системном браузере. Текущая комната останется открытой.', 'Открыть', 'open']
};
function showDialog(kind, link) {
  const [title, text, label, action] = dialogs[kind];
  $('#confirm h1').textContent = title || 'Перейти на ' + link + '?';
  $('#confirm p').textContent = text;
  $('#accept').textContent = label;
  $('#accept').dataset.act = action;
  $('#decline').hidden = action === 'cancel';
  $('#decline').textContent = kind === 'passkey' ? 'Другой способ' : 'Отмена';
  $('#decline').dataset.act = kind === 'passkey' ? 'yandex-other' : 'cancel';
}

function render(state) {
  const { status, panel, prefs, muted, provider } = state;
  const next = panel || status;
  const changed = current !== next;
  current = next;
  const modal = Boolean(dialogs[panel]);
  for (const section of document.querySelectorAll('main section')) {
    section.hidden = section.id !== (modal ? 'confirm' : next);
  }
  for (const btn of document.querySelectorAll('header button')) {
    const action = btn.dataset.act;
    btn.classList.toggle('on', action === panel);
    btn.disabled = (['mic', 'notifications'].includes(panel) && action !== 'mute') ||
      (['back', 'forward'].includes(action) && !state[action]);
  }
  $('#provider').hidden = !provider;
  $('#provider span').textContent = provider;
  const onQR = state.yandex === 'magic';
  $('#ya').hidden = !state.yandex || state.yandex === 'webauthn-auth';
  $('#ya').dataset.act = onQR ? 'yandex-other' : 'yandex-qr';
  $('#ya').textContent = onQR ? 'Другой способ' : 'Войти по QR-коду';
  $('header [data-act="invite"]').hidden = Boolean(provider);
  $('#reason').textContent = state.errorCode;
  $('#sound').classList.toggle('off', muted);
  $('#sound').setAttribute('aria-pressed', String(muted));
  $('#sound span').textContent = muted ? 'Без звука' : 'Звук';
  $('#sound use').setAttribute('href', muted ? '#silent' : '#speaker');
  if (changed && panel !== 'settings') stopTest();
  if (modal) showDialog(panel, state.link);
  if (panel === 'settings') {
    if (changed) {
      shortcuts(state.mac, state.deckMode);
      restarting = false;
      $('#reset').textContent = 'Сбросить разрешения';
    }
    $('#reset').hidden = !prefs.mic && !prefs.notifications;
    $('[data-zoom="0"]').textContent = Math.round(prefs.zoom * 100) + '%';
    $('[data-zoom="-1"]').disabled = prefs.zoom <= 0.8;
    $('[data-zoom="1"]').disabled = prefs.zoom >= 1.3;
  }
  $('#badUrl').hidden = !state.inviteError;
  if (changed && panel === 'invite') {
    $('#url').value = '';
    $('#url').focus();
  } else if (changed) $('#url').value = '';
}

$('#test').addEventListener('click', startTest);
$('#reset').addEventListener('click', () => {
  if (restarting) return send('revoke');
  restarting = true;
  $('#reset').textContent = 'Сбросить и прервать звонок?';
});
$('form').addEventListener('submit', event => { event.preventDefault(); send('join', $('#url').value); });
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.act) send(button.dataset.act);
  if (button.dataset.zoom) send('zoom', Number(button.dataset.zoom));
});
window.addEventListener('pagehide', () => stopTest());
window.deck.listen(render);
