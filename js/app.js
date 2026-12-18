/* Оболочка приложения: разделы, меню, язык, вход.
   Сами экраны живут в js/views/, общее состояние — в js/store.js. */

import { clearAll, getMeta, setMeta } from './db.js';
import { initSync, syncNow, deleteAccount } from './sync.js';
import { requestAccess, createFirstAdmin, login as doLogin, redeem, hasSession, logout, fetchMe, cachedMe, changeOwnPassword, saveAvatar } from './auth.js';
import { shrinkPhoto, shrinkLarge, paintAvatar, watchInstall } from './profile.js';
import { pushSupported, needsHomeScreen, pushStatus, enablePush, disablePush } from './core/push.js';
import { API_BASE, serverAlive } from './config.js';
import {
  state, t, save, reload, onChange, changed, $, h, svgIcon, ICONS,
  activeSectors, sectorName, seedSectors, round
} from './store.js';
import { LANGUAGES, pickLanguage, isLanguage } from './core/i18n.js';
import { watchErrors } from './errors.js';
import { initUpdate } from './update.js';
import { initPasswordEyes } from './password-eye.js';
import { initWheel, renderWheelView, openAssess } from './views/wheel.js';
import { initDay, renderDay } from './views/day.js';
import { initQuantum, renderQuantum, loadQuantum, quietChanged, openMomentLive } from './views/quantum.js';
import { observerClock, countdownText } from './core/observer-clock.js';
import { CONFIG as SPACE_CONFIG } from './views/space/config.js';
import { initSpace, syncSpace, openPart as openQuantumPart } from './views/space/index.js';
import { initSlit } from './views/quantum-slit.js';
// Свиток «Мудрость дня» под арканом: весь модуль в views/scroll/
import { initScroll, syncScroll } from './views/scroll/index.js';
import { initSport, syncSport, openSport } from './views/sport/index.js';
import { initWoman, syncWoman } from './views/woman/index.js';
import { initTerms, syncTerms, openTerms } from './views/terms/index.js';
import { initWidgets, openWidgets } from './widgets-ui.js';
import { initSupport } from './support.js';
import { AccessController } from './core/access-controller.js';
import {
  cancelAll as cancelAllReminders, isNative, openAlarmSettings, testAlarm,
  takeAlarmTarget, moveToBack, pendingAlarms, askBatteryFreedom, openOverlaySettings,
  forgetAlarmTrace, openAppSettings, openAutostart, onOpenTarget, shareText
} from './core/reminders.js';
import {
  initReminders, planReminders, loadQuiet, saveQuiet, normalizeQuiet,
  loadAlarm, saveAlarm, alarmState, syncPrefs, observerQuiet, observerNamedHour, observerNamedSetAt, observerNamedManual,
  observerArchitect
} from './reminder-plan.js';
import { minutesOfDay, normalizeAlarm, isWindowKey, atNext, momentIdOfKey } from './core/reminder-rules.js';
import { formatJournal, formatPending, standbyName, androidVersion } from './core/alarm-journal.js';
import { logEvent, readJournal } from './core/web-journal.js';
import { shouldSeed, dedupeSectors } from './core/sectors.js';
import { markStartedOk, checkForUpdate } from './core/live-update.js';
import { startPhotoBackup } from './photo-backup/index.js';
import { renderMoney, saveEntry, fillCategorySelect } from './views/money.js';
import { weekWheel } from './core/calc.js';
import { mondayOf, todayKey } from './core/dates.js';

/* Порядок разделов — порядок дня, а не порядок разработки.

   Квант стоит первым и открывается при запуске: это то, ради чего человек
   берёт телефон девять раз в день, и ждать отклика он должен сразу. Колесо
   ушло в конец: это итог недели, его смотрят раз, а не между делом. */
const SECTIONS = [
  { id: 'quantum', icon: ICONS.quantum, title: 'quantum.title', label: 'nav.quantum' },
  { id: 'day', icon: ICONS.day, title: 'day.title', label: 'nav.day' },
  { id: 'money', icon: ICONS.money, title: 'money.title', label: 'nav.money' },
  { id: 'wheel', icon: ICONS.wheel, title: 'wheel.title', label: 'nav.wheel' }
];

const STATUS_KEY = {
  local: 'sync.local', syncing: 'sync.syncing', synced: 'sync.synced',
  offline: 'sync.offline', error: 'sync.error', idle: null
};

/* ---------- Язык ---------- */

// Подписи, вшитые в разметку: меняются целиком при смене языка
//
// РАЗДЕЛ «ПРОСТРАНСТВО ВАРИАНТОВ» ОБХОДИМ СТОРОНОЙ.
//
// У него свой словарь (js/views/space/config.js) и свои ключи. Этот обход
// шёл по всему документу, включая поддерево раздела, а здешний t() таких
// ключей не знает и по правилу возвращает сам ключ. Поэтому после любой
// смены языка — и после каждого входа, где applyLanguage() зовётся по
// умолчанию, — на экранах раздела вместо текста проступали METAVERSETITLE,
// title1, btnStart, btnSettings, setupTitle, doorsCount, btnSave,
// screen2Instruction. Подписи дверей оставались целыми только потому, что
// они живут в placeholder, а не в textContent.
//
// Поддерево раздела переводит его собственный applyLang(); syncSpace()
// зовёт его следом за сменой языка, так что ни одна подпись не теряется.
function applyLanguage() {
  document.documentElement.lang = state.language;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    if (el.closest('.qm-root')) return;
    el.textContent = t(el.dataset.i18n);
  });

  /* Подсказка на кнопке — тоже подпись, и переводиться обязана. Кнопка
     крестика у разделов будильника несёт на себе один знак «×», и всё
     объяснение к ней живёт в title: без перевода человек на другом языке
     увидел бы русскую строку. */
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    if (el.closest('.qm-root')) return;
    el.title = t(el.dataset.i18nTitle);
  });
  const current = LANGUAGES.find(l => l.code === state.language);
  $('langLabel').textContent = `${current.flag} ${current.label}`;
  renderLangMenu();
  renderNav();
  render();
}

function renderLangMenu() {
  $('langMenu').replaceChildren(...LANGUAGES.map(l => h('button', {
    type: 'button',
    'aria-pressed': String(l.code === state.language),
    onclick: () => setLanguage(l.code)
  }, h('span', { text: `${l.flag} ${l.name}` }), h('span', { class: 'code', text: l.label }))));
}

function setLanguage(code) {
  if (!isLanguage(code)) return;
  state.language = code;
  closeLangMenu();
  applyLanguage();
  // Запоминаем в фоне: экран не должен ждать записи в базу — она может
  // задержаться за идущей синхронизацией, и язык переключался бы с паузой
  setMeta('language', code).catch(() => {});
}

const closeLangMenu = () => {
  $('langMenu').hidden = true;
  $('langBtn').setAttribute('aria-expanded', 'false');
};

/* ---------- Разделы и меню ---------- */

async function go(section) {
  state.view = section;
  closeDrawer();
  render();
  // День квантового модуля тянем, только когда в него зашли и его ещё нет
  if (section === 'quantum' && !state.quantum) {
    await loadQuantum();
    render();
    renderNav();            // счётчик непрожитых моментов
  }
}

function render() {
  // До первой загрузки данных рисовать нечего: applyLanguage() зовёт render()
  // ещё на экране входа, когда index пуст
  if (!state.index) return;
  const current = SECTIONS.find(s => s.id === state.view) || SECTIONS[0];
  $('screenTitle').textContent = t(current.title);
  for (const section of SECTIONS) {
    $(`view${section.id[0].toUpperCase()}${section.id.slice(1)}`).hidden = section.id !== state.view;
  }
  document.querySelectorAll('#bottomNav button').forEach(b => {
    if (b.dataset.section === state.view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  $('drawerMain').querySelectorAll('button').forEach(b => {
    if (b.dataset.section === state.view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });

  if (state.view === 'wheel') renderWheelView();
  if (state.view === 'day') renderDay();
  if (state.view === 'quantum') renderQuantum();
  syncScroll();                // свиток «Мудрость дня»: рисуется только на «Кванте»
  syncSport();                 // плитка GoldenFit: перерисовывается при смене языка
  syncWoman();                 // плитка GSL Woman рядом — так же
  syncTerms();                 // строка «Условия доступа» в меню — на языке «Кванта»
  syncSpace();                 // вторая вкладка «Кванта»: гаснет вне раздела
  if (state.view === 'money') renderMoney();
  renderDrawerSpheres();
}

/* Счётчик у раздела — то, что ждёт человека: непрожитые моменты,
   невыполненные задачи. Ноль не показываем: пустая метка только шумит. */
function sectionBadge(id) {
  if (!state.index) return null;
  if (id === 'day') {
    const left = state.data.tasks.filter(x => !x.deletedAt && x.date === state.day && !x.done).length;
    return left || null;
  }
  // Выключенные моменты не ждут человека — их нет и в счётчике
  if (id === 'quantum') return state.quantum ? state.quantum.moments.filter(m => !m.doneAt && !m.offAt).length || null : null;
  return null;
}

function navButton(section, iconSize) {
  const badge = sectionBadge(section.id);
  return h('button', {
    type: 'button', dataset: { section: section.id }, onclick: () => go(section.id)
  },
    svgIcon(section.icon, iconSize),
    h('span', { text: t(section.label) }),
    badge ? h('span', { class: 'count', text: String(badge) }) : null);
}

/* Кнопка «Профиль» в нижнем меню — вместо гамбургера в шапке.

   Гамбургер стоял в левом верхнем углу и открывал меню, в котором
   половина пунктов и так лежит в нижнем ряду: разделы. Остальное —
   кабинет человека, настройки, выход — и есть профиль, поэтому кнопка
   названа по тому, что за ней на самом деле.

   Пятой в ряду, а не первой: четыре раздела идут в своём порядке дня,
   и профиль к ним не относится. На широком экране нижнее меню скрыто
   целиком, а меню и так стоит слева постоянно — кнопка там не нужна и
   не появляется. */
function drawerButton() {
  return h('button', {
    type: 'button', dataset: { section: 'profile' }, onclick: openDrawer
  }, svgIcon(ICONS.profile, 22), h('span', { text: t('nav.profile') }));
}

function renderNav() {
  $('bottomNav').replaceChildren(...SECTIONS.map(s => navButton(s, 22)), drawerButton());
  $('drawerMain').replaceChildren(...SECTIONS.map(s => navButton(s, 19)));

  // Служебное прижато вниз за разделителем — приём из того же меню.
  // Кабинет администратора виден только тому, у кого есть на это право:
  // это не отдельное приложение, а лишние вкладки в том же кабинете
  const service = [
    h('button', {
      type: 'button',
      onclick: () => { closeDrawer(); openSettings(); $('settingsDialog').showModal(); }
    }, svgIcon(ICONS.settings, 19), h('span', { text: t('nav.settings') }))
  ];
  if (state.me?.role === 'admin') {
    service.push(h('a', { href: 'admin.html' }, svgIcon(ICONS.admin, 19), h('span', { text: t('nav.admin') })));
  }
  $('drawerService').replaceChildren(...service);
}

function renderDrawerSpheres() {
  if (!state.index || $('spheresToggle').getAttribute('aria-expanded') === 'false') {
    if (state.index) $('drawerSpheres').replaceChildren();
    return;
  }
  const rows = weekWheel(state.index, mondayOf(todayKey()), todayKey());
  $('drawerSpheres').replaceChildren(...rows.map(row => h('button', {
    type: 'button', onclick: () => go('wheel')
  },
    h('span', { class: `dot s${row.sector.slot}` }),
    h('span', { text: sectorName(row.sector) }),
    h('span', { class: 'trailing', text: row.pct === null ? '—' : `${round(row.pct)}%` }))));
}

/* Порог «широкого экрана» один на весь проект и совпадает с медиазапросом
   в app.css. Когда он жил в двух местах, они разошлись: вёрстка считала
   экран широким, а код — узким, и панель оставалась спрятанной. */
const WIDE = '(min-width: 768px)';
const isWide = () => window.matchMedia(WIDE).matches;

const openDrawer = () => { $('drawer').hidden = false; $('drawerBack').hidden = false; };
const closeDrawer = () => {
  if (isWide()) return;              // на широком экране панель всегда видна
  $('drawer').hidden = true;
  $('drawerBack').hidden = true;
};

/* Раздел «Деньги» живёт в views/money.js — там же правила счёта и голос */

/* ---------- Настройки ---------- */

function openSettings() {
  const count = activeSectors().length;
  $('countButtons').querySelectorAll('button').forEach(b =>
    b.setAttribute('aria-pressed', String(Number(b.dataset.count) === count)));
  $('sectorEditList').replaceChildren(...activeSectors().map(s => h('li', { class: 'edit-row' },
    h('span', { class: `dot s${s.slot}` }),
    h('input', {
      value: s.name, maxLength: 40, placeholder: t('common.sectorN', { n: s.slot }),
      'aria-label': sectorName(s),
      onchange: e => save('sectors', [{ ...s, name: e.target.value.trim().slice(0, 40) }])
    }),
    h('label', {}, h('input', {
      type: 'checkbox', checked: s.paused,
      onchange: e => save('sectors', [{ ...s, paused: e.target.checked }])
    }), t('settings.notNow')))));

  // Свой пароль можно сменить только когда есть сервер и вход выполнен
  if (!API_BASE) {
    $('accountInfo').textContent = t('settings.serverOff');
    $('changePassword').hidden = true;
  } else if (state.me) {
    $('accountInfo').textContent = t('settings.loggedIn', { name: state.me.displayName, email: state.me.email });
    $('changePassword').hidden = false;
  } else {
    $('accountInfo').textContent = t('settings.noLink');
    $('changePassword').hidden = true;
  }
}

/* ---------- Вход ---------- */

const LOGIN_ERRORS = {
  invalid_credentials: 'auth.wrongCredentials',
  pending_approval: 'auth.pending',
  blocked: 'auth.blocked',
  access_expired: 'access.expired'
};

function showGate() {
  $('appRoot').hidden = true;
  $('authGate').hidden = false;
  // Не ждём ответа: экран входа должен появиться сразу, а настройка —
  // переключить его, когда сервер скажет, что администраторов ещё нет
  setupMode();
}
function hideGate() {
  $('authGate').hidden = true;
  $('appRoot').hidden = false;
  if (isWide()) { $('drawer').hidden = false; $('drawerBack').hidden = true; }
}

function gateTab(which) {
  const loginActive = which === 'login';
  $('gateTabLogin').setAttribute('aria-selected', String(loginActive));
  $('gateTabRequest').setAttribute('aria-selected', String(!loginActive));
  $('loginForm').hidden = !loginActive;
  $('requestForm').hidden = loginActive;
}

/* Система ещё не настроена — показываем не вход, а заведение первого кабинета.
   Вход и заявка в этот момент бессмысленны: входить некому, а заявку
   рассматривать некому. Как только администратор появился, сервер отвечает
   «не нужно», и экран навсегда становится обычным. */
async function setupMode() {
  if (!API_BASE) return false;
  let needed = false;
  try {
    const res = await fetch(`${API_BASE}/api/setup`, { cache: 'no-store' });
    if (res.ok) needed = (await res.json()).needed === true;
  } catch {
    // Сервер промолчал — показываем обычный вход, а не экран настройки:
    // предлагать завести администратора там, где некому ответить, незачем
    return false;
  }
  $('gateTabs').hidden = needed;
  $('setupForm').hidden = !needed;
  if (needed) { $('loginForm').hidden = true; $('requestForm').hidden = true; }
  return needed;
}

/* ---------- Запуск ---------- */

/* Кто вошёл — в шапке панели. Заполняется после start() на обоих путях:
   и когда сессия уже была, и когда человек только что ввёл пароль. */
function renderUser() {
  if (!state.me) return;
  const account = String(state.me.accountNo ?? 0).padStart(9, '0');
  paintAvatar($('userInitial'), state.me.avatar, state.me.displayName);
  $('userName').textContent = state.me.displayName;
  // Номер кабинета девятью цифрами — его можно продиктовать администратору
  $('userAccount').textContent = account;

  paintAvatar($('profilePhoto'), state.me.avatar, state.me.displayName);
  $('profileName').textContent = state.me.displayName;
  $('profileAccount').textContent = account;
  $('changePassword').hidden = false;
  $('photoClear').hidden = !state.me.avatar;
}

function showPasswordError(text) {
  const msg = $('passwordMsg');
  msg.textContent = text;
  msg.className = 'gate-msg is-error';
  $('passwordDialog').returnValue = '';
  $('passwordDialog').showModal();
}

/* ---------- Тихий час ---------- */

/** Что сейчас стоит в полях окна. */
function quietFromForm() {
  return {
    on: $('quietOn').checked,
    from: $('quietFrom').value,
    until: $('quietUntil').value
  };
}

/* Итог человеческими словами, под полями.

   Нужен не для красоты. Промежуток через полночь читается неочевидно: «с
   21:00 до 6:00» — это девять часов тишины, и в них попадает завтрашнее
   утро, а не сегодняшнее. Строка сразу показывает, сколько именно часов
   человек себе выключил, и ошибку видно до сохранения, а не через сутки
   по пропущенному напоминанию. */
function showQuietSummary(quiet) {
  const box = $('quietSummary');
  const value = normalizeQuiet(quiet);

  if (!value.on) { box.textContent = t('quiet.offNote'); return; }

  const from = minutesOfDay(value.from);
  const until = minutesOfDay(value.until);

  if (from === until) { box.textContent = t('quiet.sameNote'); return; }

  const длина = from > until ? (24 * 60 - from + until) : (until - from);
  box.textContent = t('quiet.lasts', {
    hours: Math.floor(длина / 60),
    minutes: длина % 60
  });
}

/* ---------- Режим будильника ---------- */

/** Что сейчас стоит в галочках окна. */
function alarmFromForm() {
  return {
    on: $('alarmOn').checked,
    guardOn: $('alarmGuard').checked,
    windowMode: $('alarmWindowMode').value,
    momentsMode: $('alarmMomentsMode').value,
    windowAt: $('alarmWindowAt').value,
    momentsAt: $('alarmMomentsAt').value
  };
}

/* СОСТОЯНИЕ КАЖДОГО НАЗНАЧЕННОГО ЧАСА — ЦВЕТОМ И СЛОВОМ.

   По одному полю времени нельзя понять главного: ждать звонка сегодня
   или он уже прошёл. Человек спрашивал об этом каждый раз, а строка
   внизу говорила обо всех сразу и терялась.

   Значок будильника перед словами «сегодня в…» / «завтра в…»: зелёный — звонок
   стоит и прозвонит, серый — нет (подробно — у звонокСтоит ниже). Слова стоят
   рядом с цветом, а не вместо него: цвет не прочитать вслух и не разглядеть
   дальтонику. */
/* КАК БУДИЛЬНИК (выкладки 160–161). Владелец 18.10.2026: «время, на которое наведён будильник, —
   значком будильника и зелёным, пока оно ещё должно прозвонить; прозвонило — серым». Зелёное —
   «сегодня в…»: звонок сегодня впереди и (на телефоне) стоит в системе; сегодня прошло — серое
   «завтра в…» (19.10.2026 владелец увидел зелёное «назначено 12:00» в 16:26 и счёл ошибкой). На
   телефоне сверяется со списком того, что реально стоит (стоящиеЗвонки, из showAlarmPending):
   час изменён и не сохранён — тоже серый. В браузере звонков нет — по настройке. */
let стоящиеЗвонки = null;

function звонокСтоит(поле, at) {
  if (!Array.isArray(стоящиеЗвонки)) return true;
  return стоящиеЗвонки.some(з => String(з.key).startsWith(`alarm-next-${поле}`)
    && Math.abs(Number(з.at) - at.getTime()) < 60 * 1000);
}

function showAlarmStates(alarm) {
  const value = normalizeAlarm(alarm);

  const показать = (полеId, hhmm, включено, поле) => {
    const строка = $(полеId);
    строка.className = 'alarm-state';

    if (!включено || !value.on) { строка.textContent = ''; return; }
    if (!hhmm) { строка.textContent = t('alarm.notSet'); return; }

    const at = atNext(hhmm);
    const сегодня = at && at.getDate() === new Date().getDate();

    строка.classList.add(сегодня && звонокСтоит(поле, at) ? 'is-ahead' : 'is-passed');
    строка.textContent = сегодня
      ? t('alarm.setFor', { at: hhmm })
      : t('alarm.passed', { at: hhmm });
  };

  показать('alarmWindowState', value.windowAt, value.windowMode !== 'off', 'window');
  показать('alarmMomentsState', value.momentsAt, value.momentsMode !== 'off', 'moments');

  /* Что стоит у направления, видно глазом: выключенное приглушается, а
     «только напоминание» и «выключено» подписываются словами — чтобы
     человек не гадал, придёт ли что-нибудь. */
  for (const [раздел, режим] of [
    ['alarmWindowSection', value.windowMode],
    ['alarmMomentsSection', value.momentsMode]
  ]) {
    $(раздел).classList.toggle('is-off', режим === 'off');

    const заметка = $(раздел).querySelector('.alarm-mode-note');
    заметка.hidden = режим === 'alarm';
    заметка.textContent = t(режим === 'off' ? 'alarm.modeOffNote' : 'alarm.modeRemindNote');
  }
}

/* ЧТО СЕЙЧАС СТОИТ В СИСТЕМЕ.

   Будильник, который промолчал, следов не оставляет: встал он вообще,
   был снят телефоном или прозвонил в тишину — со стороны неотличимо.
   Из-за этого правки шли вслепую: чинили код там, где виновата могла
   быть экономия батареи.

   Поэтому спрашиваем у телефона напрямую и говорим словами. Это не
   отладка для разработчика: это единственный способ человеку увидеть
   разницу между «приложение не поставило» и «телефон снял», а она
   решает, куда идти — в код или в настройки телефона. */
async function showAlarmPending() {
  const поле = $('alarmPending');
  const батарея = $('alarmBattery');
  const кнопка = $('alarmBatteryFix');

  поле.textContent = '';
  батарея.hidden = true;
  кнопка.hidden = true;
  $('alarmTrace').hidden = true;
  $('alarmTraceFix').hidden = true;
  $('alarmJournalShare').hidden = true;
  $('alarmStep').hidden = true;
  $('alarmDevice').hidden = true;
  $('alarmJournalBox').hidden = true;
  $('alarmListBox').hidden = true;
  $('alarmAutostart').hidden = true;
  $('alarmAutostartNote').hidden = true;
  if (!isNative()) { показатьЖурналКомпьютера(); return; }

  const { alarms, systemNext, batteryUnrestricted, missed, missedAt, fired, firedAt,
    step, stepAt, maker, model, sdk, guardOn, plashkaUp, autostartKnown, bucket, bgRestricted,
    apk, journal } = await pendingAlarms();
  стоящиеЗвонки = alarms;

  const час = at => new Intl.DateTimeFormat('ru', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  }).format(new Date(at));

  /* ЧТО ПОМНИТ СИСТЕМА, А НЕ МЫ.

     Своя запись говорит, что мы поставили; система говорит, что она
     держит. Разошлись — значит будильники сняли со стороны, и это
     единственный способ такое увидеть. */
  if (!alarms.length) {
    поле.textContent = t('alarm.pendingNone');
  } else if (!systemNext) {
    поле.textContent = t('alarm.pendingDropped', { n: alarms.length });
  } else {
    поле.textContent = t('alarm.pendingNext', { at: час(systemNext), n: alarms.length });
  }

  /* ГЛАВНАЯ ПРИЧИНА НОЧНОГО МОЛЧАНИЯ.

     Телефон усыпляет приложение ради батареи, и поставленный будильник
     не срабатывает — звонит, только пока телефон бодрствует. Ровно это
     и наблюдалось. Снять ограничение может только человек, и попросить
     его должно само приложение, иначе он никогда не узнает, где искать:
     путей по чужим настройкам мы не называем, у каждого телефона они
     свои, а это окно системное и одинаковое у всех. */
  if (!batteryUnrestricted) {
    батарея.hidden = false;
    батарея.className = 'gate-msg is-error';
    батарея.textContent = t('alarm.batteryNote');
    кнопка.hidden = false;
  }

  /* СЛЕДЫ: СРАБОТАЛ ХОТЬ ОДИН ЗВОНОК ИЛИ ВСЕ ПРОМОЛЧАЛИ.

     Строка выше говорит, что поставлено СЕЙЧАС, и выглядит здоровой
     всегда — приложение переставляет расписание при каждом открытии.
     Поэтому по ней нельзя было понять главного: сработало ли что-нибудь,
     пока человек в приложение не смотрел. Ровно этот вопрос и оставался
     без ответа всю неделю, и из-за него правили код там, где виноват был
     телефон.

     Теперь ответ есть, и он точный: сработавший будильник удаляет себя из
     списка, несработавший остаётся (разбор в AlarmStore.java). */
  const след = $('alarmTrace');
  const кнопкаСледа = $('alarmTraceFix');

  /* ОБА СЧЁТЧИКА СРАЗУ. Прежде при пропуске показывался только он, и
     сработавшие звонки оставались невидимы: нельзя было понять, молчит
     всё или только часть. Красной строка остаётся, пока есть пропуски. */
  const части = [];
  if (fired > 0) части.push(t('alarm.traceFired', { n: fired, at: час(firedAt) }));
  if (missed > 0) части.push(t('alarm.traceMissed', { n: missed, at: час(missedAt) }));

  if (части.length) {
    след.textContent = части.join(' ');
    след.className = missed > 0 ? 'gate-msg is-error' : 'gate-msg is-ok';
    след.hidden = false;
    кнопкаСледа.hidden = missed === 0;
  } else if (alarms.length) {
    след.textContent = t('alarm.traceNone');
    след.className = 'gate-msg';
    след.hidden = false;
  }

  /* «АВТОЗАПУСК» — только когда звонок промолчал и производитель
     известен: у чужих телефонов такого раздела нет, и кнопка вела бы в
     пустоту. Говорится прямо, что именно нажать и что включить. */
  if (missed > 0 && autostartKnown) {
    $('alarmAutostartNote').textContent = t('alarm.autostartNote', { maker });
    $('alarmAutostartNote').className = 'gate-msg';
    $('alarmAutostartNote').hidden = false;
    $('alarmAutostart').hidden = false;
  } else if (missed > 0) {
    /* ПРОИЗВОДИТЕЛЬ НЕ ИЗВЕСТЕН — А СОВЕТ ВСЁ РАВНО НУЖЕН.
       17.10.2026 на телефоне, которого нет в списке «Автозапуска»
       (OBLUE TANK 3), после «закрыть всё» плашка стража пропала, а
       закреплённая рядом осталась. Это признак того, что телефон останавливает
       смахнутое приложение вместе с его звонками. Названия раздела у такого
       телефона мы не знаем, поэтому ведём в общие настройки приложения (их
       открывает кнопка «считать заново» выше) и говорим словами, что искать:
       замок на карточке в недавних, «Автозапуск», батарея без ограничений. */
    $('alarmAutostartNote').textContent = t('alarm.lockNote');
    $('alarmAutostartNote').className = 'gate-msg';
    $('alarmAutostartNote').hidden = false;
  }

  /* ДОКУДА ДОШЛО СРАБАТЫВАНИЕ.

     Строка выше говорит «сработало или нет». Эта — где именно оборвалось,
     если не сработало: разбудили приёмник или нет, дошло ли до плашки, до
     службы, до звука, до окна. Две разные беды чинятся в разных местах, и
     без этой строки их не различить. */
  /* Страж пишет в то же поле своё («страж на посту», «приложение
     смахнули, страж ставит звонки заново»), и это не про срабатывание
     звонка: под строкой «Последнее срабатывание» оно вводило бы в
     заблуждение. О плашке говорят строка о телефоне и журнал. */
  if (step && !/страж/.test(step)) {
    $('alarmStep').textContent = t('alarm.step', { step, at: час(stepAt) });
    $('alarmStep').hidden = false;
  }

  /* КАКОЙ ЭТО ТЕЛЕФОН И СТОИТ ЛИ ПЛАШКА.

     Стоит ли плашка в шторке, отвечает сама система (getActiveNotifications),
     а не наша отметка: службы-стража больше нет (раздел 9.18), и «подавал
     голос» говорить некому. */
  if (maker || model) {
    const охрана = !guardOn ? t('alarm.guardOff')
      : !alarms.length ? t('alarm.guardIdle')
        : plashkaUp ? t('alarm.guardUp')
          : t('alarm.guardDown');

    /* Что о приложении думает сама система: группа ожидания и запрет на
       фон. «Батарея без ограничений» — лишь половина ответа; ограниченное
       приложение остаётся без звонков и при ней (выкладка 131). Группа
       неизвестна (старый Android) — строки о ней нет. */
    const группа = standbyName(bucket);
    const состояние = группа
      ? ' ' + t('alarm.deviceState', {
        bucket: группа, bg: t(bgRestricted ? 'alarm.bgOn' : 'alarm.bgOff')
      })
      : '';

    /* Какая сборка стоит (выкладка 171): журнал 24.10.2026 нельзя было привязать к сборке.
       Приложение — номер APK, сайт — номер веб-слоя; они расходятся, пока новый APK не поставлен. */
    const сайт = await номерСайта();
    const сборка = ' ' + t('alarm.build', { apk: apk || '—', web: сайт || '—' });

    $('alarmDevice').textContent =
      t('alarm.device', { maker, model, sdk: androidVersion(sdk), guard: охрана }) + состояние + сборка;
    $('alarmDevice').hidden = false;
  }

  /* ЖУРНАЛ: ЧТО БЫЛО, ПО СЕКУНДАМ.

     Счётчики выше говорят «сколько», а когда звонок промолчал, нужно «что
     было до этого»: был ли он поставлен вообще и на какой час, не заменили
     ли его, не смахнули ли приложение, встал ли страж. Без этого оставалось
     гадать. Строки нейтральные, без перевода: это журнал для разбора, и
     пересылают его скриншотом. */
  if (journal.length) {
    // Само форматирование — в core/alarm-journal.js: там оно под тестами
    $('alarmJournal').textContent = formatJournal(journal);
    $('alarmJournalBox').hidden = false;
    $('alarmJournalShare').hidden = false;
  }

  // Что стоит в системе прямо сейчас — по ключам и часам, а не одним числом
  if (alarms.length) {
    $('alarmList').textContent = formatPending(alarms);
    $('alarmListBox').hidden = false;
  }
}

/* ЖУРНАЛ КОМПЬЮТЕРА (выкладка 162). Владелец 19.10.2026: «на компьютере ведётся свой журнал, на
   телефоне свой, они идут параллельно; где запущено приложение, там и ведутся ошибки». Телефон
   по-прежнему показывает журнал нативной части (showAlarmPending выше). Здесь — то же окно и тот
   же вид строк (core/alarm-journal.js) для браузера и приложения для компьютера: события самого
   компьютера (core/web-journal.js — ошибки, синхронизация, сроки виджетов), а вместо списка
   звонков — то, что сейчас показывают виджеты по часам. Звонков на компьютере нет, и телефонных
   записей здесь тоже нет: у каждого устройства свой журнал. */
let версияСборки = '';

/* Номер выкладки сайта (version.json); прочитан при открытии — берётся оттуда. */
async function номерСайта() {
  if (!версияСборки) {
    try {
      версияСборки = String((await (await fetch('version.json', { cache: 'no-store' })).json()).release || '');
    } catch { /* без сети номер не обязателен */ }
  }
  return версияСборки;
}

function показатьЖурналКомпьютера() {
  const вПриложении = navigator.userAgent.includes('KvantDesktop/');
  const где = t(вПриложении ? 'alarm.webWhereApp' : 'alarm.webWhereBrowser');
  const время = ms => (ms ? new Intl.DateTimeFormat(state.language, {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  }).format(new Date(ms)) : '—');

  $('alarmPending').textContent = t('alarm.webTitle', { where: где });

  const тихо = observerQuiet();
  $('alarmDevice').textContent = t('alarm.webDevice', {
    release: версияСборки || '—',
    net: t(navigator.onLine ? 'alarm.webOnline' : 'alarm.webOffline'),
    server: t(state.serverDown ? 'alarm.webServerDown' : 'alarm.webServerUp'),
    jump: время(Number(localStorage.getItem('last_quantum_jump_time')) || 0),
    named: observerNamedHour() || '—',
    quiet: тихо?.on ? `${тихо.from}–${тихо.until}` : t('alarm.quietOff')
  });
  $('alarmDevice').hidden = false;

  const журнал = readJournal();
  $('alarmJournal').textContent = журнал.length ? formatJournal(журнал) : t('alarm.webEmpty');
  $('alarmJournalHint').textContent = t('alarm.webHint');
  $('alarmJournalBox').hidden = false;
  $('alarmJournalShare').hidden = false;

  // Что показывают виджеты по часам: те же кадры, что кладёт приложение виджетам (publishDesktopWidget)
  let кадры = [];
  try {
    кадры = JSON.parse(localStorage.getItem('kvant-desktop-widget') || '{}').frames || [];
  } catch { /* кадров нет */ }
  if (кадры.length) {
    const чч = ms => new Date(ms).toTimeString().slice(0, 5);
    $('alarmListTitle').textContent = t('alarm.webListTitle');
    $('alarmList').textContent = кадры.slice(0, 40)
      .map(к => `${к.from ? чч(к.from) : t('alarm.webNow')}  ${к.architect} | ${к.observer}`).join('\n');
    $('alarmListBox').hidden = false;
  }
}

/* ВСЁ, ЧТО ВИДНО В ОКНЕ «ЛОГИ», ОДНИМ ТЕКСТОМ.

   Для кнопки «Отправить журнал»: скриншот длинного журнала не прочесть, а текст читается
   целиком и точно. Берётся то, что на экране сейчас (скрытые строки не попадают): что
   поставлено, телефон, шаг, следы и сам журнал со списком того, что стоит в системе. */
function journalText() {
  const виден = id => {
    const элемент = $(id);
    return Boolean(элемент && !элемент.closest('[hidden]') && элемент.textContent.trim());
  };
  const строка = id => (виден(id) ? [$(id).textContent.trim()] : []);

  return [
    `Квант, журнал звонков, ${new Date().toLocaleString('ru')}`,
    ...строка('alarmPending'),
    ...строка('alarmDevice'),
    ...строка('alarmStep'),
    ...строка('alarmTrace'),
    ...(виден('alarmJournal') ? ['', 'Журнал:', $('alarmJournal').textContent.trim()] : []),
    ...(виден('alarmList') ? ['', $('alarmListTitle').textContent.trim(), $('alarmList').textContent.trim()] : [])
  ].join('\n');
}

/* Почему будильник может не зазвонить.

   Две разные беды, и чинятся они по-разному, поэтому и говорятся
   по-разному:

     нет плагина — приложение собрано раньше, чем он появился. Настройкой
     не чинится, нужен новый файл приложения;
     нет разрешения на полноэкранные напоминания — чинится настройкой
     телефона, и туда можно отвести прямо отсюда (Android 14 и новее;
     на Android 13 и старше такой настройки нет, и кнопки не будет).

   Молчать нельзя ни о той, ни о другой: человек включил бы настройку и
   ждал звонка, которого не будет. */
async function showAlarmTrouble() {
  const поле = $('alarmTrouble');
  const кнопка = $('alarmAllow');
  поле.hidden = true;
  поле.className = 'gate-msg';
  кнопка.hidden = true;
  $('alarmOverlayMsg').hidden = true;
  $('alarmOverlayFix').hidden = true;
  $('alarmTest').hidden = !isNative();
  $('alarmTestReal').hidden = !isNative();
  $('alarmTestMsg').textContent = '';
  $('alarmTestMsg').className = 'gate-msg';

  // В браузере напоминаний не бывает вовсе — об этом говорит своя строка
  if (!isNative()) return;

  const состояние = await alarmState();

  /* Красным, а не серым: это не примечание, а причина, по которой
     будильник не зазвонит так, как человек ждёт. Серую строку рядом с
     включённой галочкой он прочтёт как подсказку и пройдёт мимо. */
  if (!состояние.plugin) {
    поле.textContent = t('alarm.noPlugin');
    поле.className = 'gate-msg is-error';
    поле.hidden = false;
    return;
  }

  if (!состояние.fullScreen) {
    поле.textContent = t('alarm.noFullScreen');
    поле.className = 'gate-msg is-error';
    поле.hidden = false;
    кнопка.hidden = !состояние.askable;
  }

  /* ОКНО ПОВЕРХ ТОГО, ЧЕМ ЧЕЛОВЕК ЗАНЯТ.

     Про это молчать нельзя, и это главное, что приложение должно было
     сказать и не сказало. Пока человек смотрит в телефон, Android
     показывает плашку ВМЕСТО окна будильника — таково правило системы, и
     снимает его только разрешение «Поверх других приложений». Человек же
     видел всплывшую плашку и делал единственный возможный вывод:
     приложение сломано.

     Строка стоит отдельно от полноэкранного разрешения: они про разное и
     выдаются в разных местах настроек телефона. */
  const окно = $('alarmOverlayMsg');
  if (!состояние.overlay) {
    окно.textContent = t('alarm.overlayNote');
    окно.className = 'gate-msg is-error';
    окно.hidden = false;
    $('alarmOverlayFix').hidden = !состояние.overlayAskable;
  }
}

/* ОКНО «РЕЖИМ БУДИЛЬНИКА».

   Открываем его, заполнив поля сохранённым, а сохраняем только по кнопке
   «Сохранить» — тот же порядок, что у тихого часа.

   Вынесено из обработчика кнопки в профиле, потому что открывать его
   теперь умеют двое: сама кнопка и плашка стража в шторке («Настроить
   время»). Второму нажимать чужую кнопку было бы обходом: её обработчик
   может измениться, а окно должно открываться одинаково с обеих сторон. */
/* ЖИВОЙ ТАЙМЕР НАБЛЮДАТЕЛЯ В «РЕЖИМЕ БУДИЛЬНИКА» (выкладка 148, ТЗ владельца 18.10.2026).
   Часы Наблюдателя (core/observer-clock.js) — тот же расчёт, что у таймера «До возможного
   следующего прыжка», плашки и виджетов. Час берётся из поля формы, а не из сохранённого:
   правка часа сразу пересчитывает остаток («сейчас 15:30, поставил 16:00 — 00:30:00»). */
let тикЧасов = 0;

function показатьЧасыНаблюдателя() {
  const включено = $('alarmOn').checked && $('alarmWindowMode').value !== 'off';
  const named = включено ? $('alarmWindowAt').value : '';
  const now = Date.now();
  // Час в поле изменён, но ещё не сохранён — для таймера он «назначен только что»
  const назначен = named === observerNamedHour() ? observerNamedSetAt() : now;
  const часы = observerClock({
    lastJump: Number(localStorage.getItem('last_quantum_jump_time')) || 0, named, now, setAt: назначен,
    cooldownMs: SPACE_CONFIG.timing.jumpCooldownMs, windowMs: SPACE_CONFIG.timing.opportunityWindowMs,
    // Окно в тихий час — с её концом, как у плашки и звонка (выкладка 160)
    quiet: observerQuiet(),
    // И не ближе получаса к звонкам Архитектора (выкладка 209)
    architect: observerArchitect(),
    // Час в поле, ещё не сохранённый, человек ставит сам — тишина его не двигает (выкладка 229)
    namedManual: named === observerNamedHour() ? observerNamedManual() : true
  });

  let время = '--:--:--';
  let пояснение = t('alarm.clockAfterJump');
  if (часы.phase === 'never') {
    пояснение = t('alarm.clockOpen');
  } else if (часы.phase === 'open') {
    время = countdownText(часы.closes - now);
    пояснение = t('alarm.clockOpenLeft');
  } else if (часы.next) {
    время = countdownText(часы.next - now);
    пояснение = часы.next === часы.nextNamed ? t('alarm.clockToNamed') : t('alarm.clockToWindow');
  }
  $('alarmClockTime').textContent = время;
  $('alarmClockNote').textContent = пояснение;
}

function завестиЧасыНаблюдателя() {
  clearInterval(тикЧасов);
  показатьЧасыНаблюдателя();
  тикЧасов = setInterval(показатьЧасыНаблюдателя, 1000);
}

async function openAlarmDialog() {
  // Окно уже открыто (плашку нажали дважды) — повторный showModal бросил бы
  // InvalidStateError и оборвал бы остальной вызов
  if ($('alarmDialog').open) return;

  const alarm = await loadAlarm();
  $('alarmOn').checked = alarm.on;
  $('alarmGuard').checked = alarm.guardOn;
  $('alarmWindowMode').value = alarm.windowMode;
  $('alarmMomentsMode').value = alarm.momentsMode;
  $('alarmWindowAt').value = alarm.windowAt;
  $('alarmMomentsAt').value = alarm.momentsAt;

  /* Тихий час называется здесь же, хотя настраивается рядом. Это одна
     модель на два окна: тихий час глушит, режим активности звонит. */
  const тихо = await loadQuiet();
  $('alarmQuietNote').textContent = тихо.on
    ? t('alarm.quietNote', { from: тихо.from, until: тихо.until })
    : t('alarm.quietOff');

  showAlarmStates(alarm);
  завестиЧасыНаблюдателя();
  $('alarmBrowserNote').hidden = isNative();
  await showAlarmTrouble();
  await showAlarmPending();
  showAlarmStates(alarm);   // теперь известно, что стоит в телефоне: зелёное — только стоящее
  $('alarmDialog').returnValue = '';
  // За время ожиданий выше окно могли открыть вторым нажатием
  if (!$('alarmDialog').open) $('alarmDialog').showModal();
}

/* Куда вести, если человека позвали снаружи: звонок будильника или кнопка
 * на плашке стража в шторке.
 *
 * Плагин отвечает один раз и сразу забывает цель — иначе один звонок
 * уводил бы человека на тот же экран при каждом следующем открытии
 * приложения. Пустой ответ — обычное дело: значит пришли сами.
 *
 *   alarm — «Настроить время» на плашке: окно «Режим будильника», где
 *           задаются часы обоих направлений. Раздел под окном не трогаем:
 *           закрыв его, человек вернётся туда, где был.
 *   home  — «Главный кабинет» и нажатие на саму плашку: раздел «Квант» с
 *           вкладкой «Моменты». Там расписание, из которого плашка берёт
 *           время Архитектора, — цифры на плашке и на экране сверяются
 *           глазом.
 *   space — окно возможностей (звонок Наблюдателя).
 *   widget:<номер> — шестерёнка на виджете рабочего стола: окно «Установить
 *           виджет» сразу на настройках этого виджета (раздел 9.21).
 *   всё остальное — вкладка «Моменты», как и раньше. */

/* ПРИШЛИ СНАРУЖИ ЗА ДРУГИМ МЕСТОМ — ОКНА НАСТРОЕК ЗАКРЫВАЮТСЯ.

   Владелец 17.10.2026: «кнопка „Кабинет“ должна переводить в Кабинет, а не в
   Настройки». Окна здесь модальные: нажал шестерёнку на виджете — открылось окно
   «Установить виджет»; ушёл на стол и нажал «Кабинет» — раздел под окном сменился,
   а сверху так и висели настройки. Теперь перед переходом закрываются окна настроек
   (кроме того, за которым пришли).

   ВСЕ ОКНА, А НЕ ТОЛЬКО НАСТРОЙКИ (выкладка 234). Владелец 11.11.2026: «нажимаю Квантовый момент — а
   открывается окно „Запишите расходы, доходы“». Это окно «Запись» из «Денег»: оно осталось открытым с прошлого
   раза, звонок сменил раздел под ним и открыл момент — а сверху так и висела запись. До 234 окна с записями
   (задача, цель, деньги, оценка) нарочно не трогали: в них может быть недописанное. Но звонок зовёт в момент или
   в суперпозицию, и окно поверх прячет как раз то, ради чего позвали. Теперь закрывается любое открытое окно —
   как «Отмена» (close('cancel')): все окна сохраняют только по «Сохранить», так что ничего не запишется само. */
function закрытьОкнаПоверх(кроме) {
  for (const окно of document.querySelectorAll('dialog[open]')) {
    if (окно.id !== кроме) окно.close('cancel');
  }
}

const ПОЛЯ_ЧАСА = { window: 'windowAt', moments: 'momentsAt' };

async function применитьЧасИзВиджета(правка) {
  const [поле, час] = правка.split('=');
  if (!ПОЛЯ_ЧАСА[поле] || !/^\d{2}:\d{2}$/.test(час || '')) return;

  const alarm = await loadAlarm();
  await saveAlarm({ ...alarm, [ПОЛЯ_ЧАСА[поле]]: час }, { windowTouched: поле === 'window' });
  await quietChanged();
  await moveToBack();
}

async function открытьПоЗвонку(изПуша = '') {
  const цель = изПуша || await takeAlarmTarget();
  if (!цель) return;

  const виджет = цель === 'widget' || цель.startsWith('widget:');
  закрытьОкнаПоверх(цель === 'alarm' ? 'alarmDialog' : виджет ? 'widgetsDialog' : '');

  if (цель === 'alarm') {
    await openAlarmDialog();
    return;
  }

  // «Войти через Квант» на сайте GoldenFit (выкладка 211): открыть спорт с пропуском
  if (цель === 'sport-login') {
    await openSport();
    return;
  }

  /* НОВЫЙ ЧАС ИЗ ПАНЕЛИ ВИДЖЕТА: «alarmAt:window=16:30» или «alarmAt:moments=08:02»
     (выкладка 147). Запоминаем его ровно так же, как «Сохранить» в «Режиме будильника»:
     saveAlarm переставляет звонки, плашку и виджеты, quietChanged пересобирает день
     под названный час. Потом уходим в фон — человек остаётся на рабочем столе и видит,
     как виджет переставился. */
  if (цель.startsWith('alarmAt:')) {
    await применитьЧасИзВиджета(цель.slice('alarmAt:'.length));
    return;
  }

  /* Шестерёнка на виджете рабочего стола: «widget:<номер>». Открываем окно «Установить
     виджет» сразу на настройках этого виджета. */
  if (виджет) {
    await openWidgets(Number(цель.slice('widget:'.length)) || 0);
    return;
  }

  /* ЗВОНОК НА МОМЕНТ — СРАЗУ ЖИВОЙ ЭКРАН ЭТОГО МОМЕНТА (выкладка 163). «moment:<номер>» — свой
     момент звонка; «moments» — назначенный час моментов: идущий сейчас или ближайший. Прежде
     открывалась лишь вкладка со списком, и владелец 19.10.2026 «нажал „Прожить“ — и ничего не
     происходит». «home» (кнопка «Главный кабинет» на плашке) по-прежнему только вкладка. */
  await go('quantum');
  if (цель === 'space') {
    openQuantumPart('space');
    return;
  }
  openQuantumPart('moments');
  if (цель === 'moments' || цель.startsWith('moment:')) {
    openMomentLive(цель.startsWith('moment:') ? цель.slice('moment:'.length) : '');
  }
}

let syncStarted = false;
let контрольДоступа = null;

/* Сколько запуск ждёт серверный день (start). Здоровая связь отвечает за доли секунды; дольше — это EDGE или
   сеть, пропавшая после проверки, и человека, разбуженного звонком, дальше держать нельзя. */
const ЖДЁМ_ДЕНЬ_МС = 4000;
// Цели нажатия на пуш (выкладка 205): момент, моменты, пространство — и ничего больше
const ЦЕЛЬ_ПУША = /^(space|moments|moment:[\w-]{1,80})$/;
let pushListening = false;

/* КОГДА ПРИЛОЖЕНИЮ ДЛЯ КОМПЬЮТЕРА СПРОСИТЬ СЕРВЕР (выкладка 158). Владелец 18.10.2026: не
   каждые 15 секунд — «сработал звонок — тогда полное обновление, или раз в час; главное, чтобы
   не грузило память». Поэтому — когда на виджете наступает следующий срок (звонок, открытие
   окна, смена момента: кадры, что кладёт publishDesktopWidget), чуть погодя, а если сроков
   долго нет — через час. Таймер всегда один. */
const ЧАС_МС = 60 * 60 * 1000;
const ПОСЛЕ_СРОКА_МС = 5 * 1000;

function следующийСрокНаСтоле(сейчас = Date.now()) {
    let срок = сейчас + ЧАС_МС;
    try {
        const кадры = JSON.parse(localStorage.getItem('kvant-desktop-widget') || '{}').frames || [];
        for (const к of кадры) if (к.from > сейчас && к.from + ПОСЛЕ_СРОКА_МС < срок) срок = к.from + ПОСЛЕ_СРОКА_МС;
    } catch { /* сроков нет — через час */ }
    return срок;
}
let targetListening = false;

/* «Квант» открыт — первая строка журнала компьютера; версию читаем у сайта (а не из кода: так
   она та, что реально загружена). Один раз на загрузку страницы, а не на каждый повторный вход. */
let открытоЗаписано = false;

async function записатьОткрытие() {
  if (открытоЗаписано) return;
  открытоЗаписано = true;
  try {
    версияСборки = String((await (await fetch('version.json')).json()).release || '');
  } catch { /* версия не обязательна */ }
  const где = navigator.userAgent.includes('KvantDesktop/') ? 'desktop' : 'browser';
  logEvent('START', { m: `${версияСборки || '?'} · ${где}` });
  window.addEventListener('online', () => logEvent('NET', { m: 'online' }));
  window.addEventListener('offline', () => logEvent('NET', { m: 'offline' }));
}

function завестиСинхронизацию() {
  syncStarted = true;
  initSync({
    status: s => { $('syncStatus').textContent = STATUS_KEY[s] ? t(STATUS_KEY[s]) : ''; },
    data: async () => { await reload(); changed(); },
    authLost: showGate,
    // Настройки с других устройств: час Наблюдателя, тихий час, последний прыжок (выкладка 158)
    synced: async known => { if (await syncPrefs(known)) changed(); },
    // Приложение для компьютера спрятано в трей и на вкладку не возвращается: правки с
    // телефона виджеты на столе получают к следующему сроку на виджете или раз в час
    wakeAt: navigator.userAgent.includes('KvantDesktop/') ? следующийСрокНаСтоле : undefined
  });
}

async function start() {
  if (!isNative()) записатьОткрытие();
  await reload();
  // Вход только что принят: прежняя блокировка и чужой срок забыты (auth.js), сервер назовёт настоящий
  контрольДоступа?.checkNow();
  /* Сервер не отвечает — синхронизацию не заводим вовсе. Иначе она сама
     обнаружит отсутствие входа и покажет экран входа, который в этом
     случае бесполезен: войти всё равно некуда. */
  if (!syncStarted && !state.serverDown) {
    завестиСинхронизацию();
  } else if (syncStarted) {
    // После повторного входа start() зовётся снова, а обработчики событий
    // синхронизации вешать второй раз нельзя
    syncNow();
  }

  /* Профиль с устройства — сразу (выкладка 202): имя и фото не зависят от того, ответил ли сервер
     при запуске. Ответ сервера его обновляет; не ответил — остаётся то, что было. */
  if (!state.me) {
    state.me = await cachedMe();
    renderUser();
  }
  /* Свежий профиль с сервера — следом, не задерживая запуск (выкладка 216): на слабой связи запрос идёт до 30 с,
     и всё это время не открывался ни день, ни момент, ради которого разбудил звонок. */
  if (API_BASE && !state.serverDown) {
    fetchMe()
      .then(свежий => {
        if (!свежий) return;
        state.me = свежий;
        renderUser();
      })
      .catch(err => console.warn('[профиль]', err.message));
  }

  /* ДЕНЬ — ПРИ ЛЮБОМ СЕРВЕРЕ (выкладка 208). Счётчик моментов нужен сразу, на любом экране, а главное —
     расписание звонков строится по дню в памяти. Без сервера день здесь не грузился: расписание ставило
     заготовку («moment-next-…»), а заход на вкладку «Квант» — день, посчитанный телефоном
     («moment-local-…»), с другими часами. Журнал 29.10.2026 (сервер недоступен): звонки перескакивали
     между ними с каждым запуском. Без сервера loadQuantum его и не спрашивает. */
  /* Серверный день ждём недолго (выкладка 216): ответил — звонки сразу по нему; не успел — запуск идёт дальше
     с днём из памяти телефона, а ответ сервера дойдёт сам и переставит звонки (loadQuantum). */
  await loadQuantum({ ждатьСерверМс: ЖДЁМ_ДЕНЬ_МС });
  renderNav();

  /* СИСТЕМНЫЕ НАПОМИНАНИЯ.

     Ставим расписание здесь, а не раньше: моменты дня приходят с сервера,
     и до loadQuantum ставить было бы нечего. Окну возможностей сервер не
     нужен, но и торопиться с ним некуда — всё расписание ставится одним
     заходом.

     В браузере эта строка молчит: системных напоминаний там не бывает, и
     кодом это не чинится. Работает только в собранном приложении.

     По нажатию на уведомление открываем ту вкладку, о которой оно: окно
     возможностей живёт в «Пространстве вариантов», моменты — в соседней.
     Иначе человек попадал бы туда, где был в прошлый раз. */
  initReminders(async key => {
    // Окно, оставленное открытым, не должно прятать момент или суперпозицию (выкладка 234)
    закрытьОкнаПоверх('');
    await go('quantum');
    // Про окно это напоминание или про момент — решает ключ: назначенное
    // человеком время приходит со своим, и сравнение со строкой его не ловило
    if (isWindowKey(key)) {
      openQuantumPart('space');
      return;
    }
    openQuantumPart('moments');
    openMomentLive(momentIdOfKey(key));
  });

  /* ПРИШЛИ ПО ЗВОНКУ — ОТКРЫВАЕМ ТО, РАДИ ЧЕГО ПОЗВАЛИ.

     Экран будильника запускает приложение и оставляет плагину признак,
     куда вести. Это не то же самое, что нажатие на обычную плашку выше:
     там приложение уже работало и сработал обработчик уведомления, а
     здесь оно могло быть закрыто вовсе — и узнать о звонке больше
     неоткуда.

     Спрашиваем и при запуске, и при возвращении на экран: если
     приложение было уже открыто, страница не перезагружается, и запуск
     второй раз не случится. */
  await открытьПоЗвонку();

  /* Шестерёнка окна виджета на компьютере (widget.html, выкладка 150) открывает приложение с
     адресом #widgets — сразу окно «Установить виджет». Метка снимается, чтобы обновление
     страницы не открывало окно снова. #widgets:<вид> (выкладка 182, «Надписи и другие виды» из окна
     настроек виджета) — окно сразу на этом виде. */
  /* ПУШ С СЕРВЕРА (выкладка 205): нажатие на пуш открывает «Квант» с #open=<цель> или, если он уже открыт,
     присылает цель сообщением из sw.js. Цели — только экраны звонка: адрес может прийти и не из пуша. */
  const изПуша = /^#open=(.+)$/.exec(location.hash);
  if (изПуша) {
    history.replaceState(null, '', location.pathname + location.search);
    const цель = decodeURIComponent(изПуша[1]);
    if (ЦЕЛЬ_ПУША.test(цель)) await открытьПоЗвонку(цель);
  }
  if (!pushListening && 'serviceWorker' in navigator) {
    pushListening = true;
    navigator.serviceWorker.addEventListener('message', событие => {
      const цель = событие.data?.type === 'kvant-open' ? String(событие.data.target || '') : '';
      if (ЦЕЛЬ_ПУША.test(цель)) открытьПоЗвонку(цель).catch(err => console.warn('[пуш]', err.message));
    });
  }

  const кВиджетам = /^#widgets(?::(\w+))?$/.exec(location.hash);
  if (кВиджетам) {
    history.replaceState(null, '', location.pathname + location.search);
    await openWidgets(кВиджетам[1] || 0);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    открытьПоЗвонку().catch(err => console.warn('[будильник]', err.message));
  });

  /* КНОПКА НА ПЛАШКЕ ПРИ ОТКРЫТОМ ПРИЛОЖЕНИИ.
     visibilitychange молчит, когда шторку открыли поверх приложения: страница
     не скрывалась. Тогда о цели сообщает сам плагин (см. onOpenTarget).
     Подписка одна на всю жизнь страницы: start() зовётся заново после
     повторного входа, а второй обработчик открыл бы окно дважды. */
  if (!targetListening) {
    targetListening = true;
    onOpenTarget(() => {
      открытьПоЗвонку().catch(err => console.warn('[будильник]', err.message));
    });
  }

  /* СФЕРЫ ПО УМОЛЧАНИЮ — ТОЛЬКО КОГДА ИЗВЕСТНО, ЧТО У ЗАПИСИ ИХ НЕТ.

     Прежде здесь стояла проверка «нет сфер — создать», и она и задваивала
     сферы. Устройство, на котором сфер нет, — это не то же самое, что
     учётная запись, у которой их нет: так выглядит и свежая установка, и
     очищенный телефон, и приложение, впервые открытое при недоступном
     сервере. В каждом из этих случаев девять сфер создавались заново, со
     своими случайными id, и при следующей синхронизации складывались с
     теми, что уже лежали на сервере. На экране получалось восемнадцать
     сфер вместо девяти.

     Теперь решение принимает shouldSeed (core/sectors.js), и ему нужен
     ответ на вопрос «а что на сервере». Этот ответ даёт только удачная
     синхронизация: syncNow возвращает true лишь на том единственном пути,
     где обмен с сервером состоялся.

     Сервер недоступен — не засеваем вовсе. Пустое колесо объясняет себя
     само (renderNotice в views/wheel.js), и это честнее, чем девять
     заготовок, которые завтра придётся сводить с настоящими. Потерять мы
     этим ничего не можем: регистрация закрытая, учётную запись выдаёт
     сервер, и пользоваться приложением, ни разу до него не добравшись,
     всё равно нельзя. */
  if (!state.index.sectors.length) {
    const синхронизировано = state.serverDown ? false : Boolean(await syncNow());
    if (синхронизировано) await reload();

    if (shouldSeed({
      signedIn: await hasSession(),
      accountKnown: синхронизировано,
      sectorCount: state.index.sectors.length
    })) {
      await seedSectors();
    }
  }

  /* СХЛОПНУТЬ ДУБЛИ, НАДЕЛАННЫЕ ПРЕЖДЕ.

     Заготовки починены, но сферы, задвоенные старым засевом, так и лежат
     на устройстве: на экране «Колесо» они идут парами, по восемнадцать
     вместо девяти, и руками их не убрать. Само это не рассосётся —
     чинить надо здесь, один раз при запуске.

     Лишние не стираются, а помечаются удалёнными: их уносит обычная
     синхронизация, и то же решение доезжает до других устройств.
     Из пары остаётся та, на которую ссылаются цели, — иначе человек
     потерял бы их молча (правило целиком в core/sectors.js). */
  const занятые = new Set(state.index.goals.map(g => g.sectorId).filter(Boolean));
  const лишние = dedupeSectors(state.index.sectors, занятые);
  if (лишние.length) {
    await save('sectors', лишние);
    await reload();
    console.info('[сферы] схлопнуто дублей:', лишние.length);
  }

  render();

  /* СЛУЖЕБНЫЙ РАБОТНИК НУЖЕН И В ПРИЛОЖЕНИИ (выкладка 213).

     Здесь стояло «в приложении он вреден: файлы и так лежат на телефоне» — так было до 12.10.2026. С тех пор
     приложение открывает страницу прямо с сайта (server.url, docs/OBNOVLENIE.md), файлов на телефоне нет, и это
     условие оставило его без запаса. Звонок будит телефон, а связь поднимается не сразу: в такую секунду
     приложение показывало системную страницу «Не удалось открыть веб-страницу, ERR_INTERNET_DISCONNECTED»
     (скриншот владельца 04.11.2026, журнал: звонок 13:03 ✓, «окно открыто» 13:03). Мост к звонкам со страницей
     из запаса работает: Capacitor вставляет его при открытии любой страницы сайта (addDocumentStartJavaScript).
     Вторым голосом пуш не станет: подписка в приложении скрыта (isNative, блок пушей ниже).

     Запас дополняем при каждом запуске: кнопка «Обновить» его стирает, а установка заполняет только один раз. */
  if ('serviceWorker' in navigator
      && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(рег => рег.active?.postMessage({ type: 'kvant-fill-shell' }))
      .catch(err => console.warn('[sw]', err.message));
    ждатьНовуюВыкладку();
  }

  // Копия фотографий на сервере: вернёт их на новом телефоне (photo-backup/README.md, сервер 16)
  startPhotoBackup();
}

/* НОВАЯ ВЫКЛАДКА ВСТАЛА — ПЕРЕХОДИМ НА НЕЁ, КОГДА ЧЕЛОВЕК УШЁЛ С ЭКРАНА (выкладка 216).

   Страница теперь открывается из запаса своей выкладки (sw.js, «запас первым»), а новую ставит новый работник
   — целиком, в фоне. Встал он — эта страница всё ещё старого кода, и на новый её переводит перезагрузка. Не при
   человеке: посреди момента или записи экран не должен моргать. Ушёл с экрана — перезагружаемся, вернётся уже в
   новую выкладку. Первая установка работника (до неё страницей никто не управлял) — не новая выкладка. */
let новуюЖдём = false;
function ждатьНовуюВыкладку() {
  if (новуюЖдём) return;
  новуюЖдём = true;
  const былаВыкладка = Boolean(navigator.serviceWorker.controller);
  let встала = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (былаВыкладка) встала = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (встала && document.visibilityState === 'hidden') location.reload();
  });
}

async function boot() {
  watchErrors();

  /* Приложение поднялось — отчитываемся сразу, пока не истекли десять
     секунд, после которых плагин откатил бы выкладку назад. И тут же
     смотрим, не вышло ли новое: в браузере обе строчки ничего не делают. */
  markStartedOk();
  checkForUpdate();

  // Повернули телефон или растянули окно — панель должна стать той, какой надо
  window.matchMedia(WIDE).addEventListener('change', e => {
    $('drawer').hidden = !e.matches;
    $('drawerBack').hidden = true;
  });
  state.language = pickLanguage(await getMeta('language').catch(() => null), navigator.languages || []);

  initWheel();
  initDay();
  initQuantum();
  initSpace();
  initScroll();
  initSport();
  initWoman();
  initTerms();
  initSlit();
  initWidgets();
  initSupport();

  /* Срок доступа и «рубильник» (включено решением владельца 04.11.2026, выкладка 214): безлимит работает всегда,
     срок телефон сверяет сам, без связи. Правила и почему блокировка не наступит ложно — в core/access-controller.js. */
  контрольДоступа = new AccessController({
    apiBase: API_BASE,
    getToken: () => getMeta('token'),
    // Закрытое приложение не должно будить человека
    cancelAlarms: cancelAllReminders,
    // Доступ вернули — звонки ставим снова, иначе продлённый человек остался бы без них до следующего запуска
    onAllowed: () => { planReminders().catch(err => console.warn('[напоминания]', err)); },
    texts: вид => (вид === 'admin'
      ? { title: t('auth.blocked'), hint: t('access.adminHint') }
      : { title: t('access.expired'), hint: t('access.expiredHint') })
  });
  контрольДоступа.start();
  onChange(render);

  // Меню, язык, настройки
  $('drawerBack').addEventListener('click', closeDrawer);
  $('langBtn').addEventListener('click', () => {
    const open = $('langMenu').hidden;
    $('langMenu').hidden = !open;
    $('langBtn').setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.lang-wrap')) closeLangMenu();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    closeLangMenu();
    closeDrawer();
  });

  // Группа сфер: сворачивание и быстрый переход к настройке — действия
  // прямо в заголовке группы, как в том меню
  $('spheresToggle').addEventListener('click', () => {
    const open = $('spheresToggle').getAttribute('aria-expanded') === 'true';
    $('spheresToggle').setAttribute('aria-expanded', String(!open));
    renderDrawerSpheres();
  });
  $('spheresSettings').addEventListener('click', () => {
    closeDrawer();
    openSettings();
    $('settingsDialog').showModal();
  });

  /* ТИХИЙ ЧАС.

     Открываем окно, заполнив поля тем, что сохранено. Сохраняем только по
     кнопке «Сохранить»: «Отмена» и крестик должны оставлять прежнее
     время, иначе человек, заглянувший посмотреть, молча поменял бы себе
     настройку. */
  $('quietHours').addEventListener('click', async () => {
    const quiet = await loadQuiet();
    $('quietOn').checked = quiet.on;
    $('quietFrom').value = quiet.from;
    $('quietUntil').value = quiet.until;
    showQuietSummary(quiet);
    // В браузере напоминаний не бывает — говорим об этом прямо в окне
    $('quietBrowserNote').hidden = isNative();
    $('quietDialog').returnValue = '';
    $('quietDialog').showModal();
  });

  // Подсказка живая: человек видит итог, ещё не нажав «Сохранить»
  for (const id of ['quietOn', 'quietFrom', 'quietUntil']) {
    $(id).addEventListener('change', () => showQuietSummary(quietFromForm()));
  }

  $('quietDialog').addEventListener('close', async () => {
    if ($('quietDialog').returnValue !== 'save') return;
    await saveQuiet(quietFromForm());
    /* Тихий час вырезает своё время из окон, поэтому девять моментов
       после его правки другие. Пересобираем день сразу: человек закрыл
       окно и должен увидеть новые времена, а не прежние. */
    await quietChanged();
  });

  /* РЕЖИМ БУДИЛЬНИКА.

     Тот же порядок, что у тихого часа: открываем окно, заполнив
     галочки сохранённым, и сохраняем только по кнопке «Сохранить». */
  $('alarmMode').addEventListener('click', openAlarmDialog);

  // Окно «Логи»: кнопка внизу профиля (выкладка 215)
  $('alarmLogs').addEventListener('click', async () => {
    await showAlarmPending();
    $('alarmLogDialog').showModal();
  });

  for (const id of ['alarmOn', 'alarmGuard', 'alarmWindowMode', 'alarmMomentsMode',
    'alarmWindowAt', 'alarmMomentsAt']) {
    $(id).addEventListener('change', () => {
      const текущее = alarmFromForm();
      showAlarmStates(текущее);
    });
  }

  /* Отвести за разрешением. Окно не закрываем: человек вернётся из
     настроек телефона и должен увидеть ту же настройку, а не пустой
     профиль. */
  $('alarmAllow').addEventListener('click', async () => {
    await openAlarmSettings();
  });

  // Снять усыпление приложения: окно показывает система, отвечает человек
  $('alarmBatteryFix').addEventListener('click', async () => {
    await askBatteryFreedom();
  });

  /* Разрешить окно поверх других приложений. Окно выдачи системное,
     отвечает в нём человек, и обойти его нельзя. Наше окно не закрываем:
     он вернётся из настроек и должен увидеть ту же настройку. */
  $('alarmOverlayFix').addEventListener('click', async () => {
    await openOverlaySettings();
  });

  /* Человек идёт править настройки телефона — отсчёт начинаем заново.

     Забыть следы здесь обязательно. Иначе строка о прошлых пропусках
     висела бы над уже починенным будильником, и человек не смог бы
     понять, помогла его правка или нет, — а это единственное, ради чего
     эта строка и заведена. */
  $('alarmTraceFix').addEventListener('click', async () => {
    await forgetAlarmTrace();
    await showAlarmPending();
    await openAppSettings();
  });

  /* Журнал текстом: на скриншоте он длинный и нечитаемый. Журнал и следы НЕ забываем:
     это чтение, а не правка настроек, и улики должны остаться. Отправляет сам человек,
     выбрав, куда (окно «Поделиться»). */
  $('alarmJournalShare').addEventListener('click', async () => {
    if (isNative()) { await shareText(journalText()); return; }
    // На компьютере «Поделиться» нет — текст уходит в буфер обмена
    const кнопка = $('alarmJournalShare');
    try {
      await navigator.clipboard.writeText(journalText());
      кнопка.textContent = t('alarm.journalCopied');
      setTimeout(() => { кнопка.textContent = t('alarm.journalShare'); }, 2000);
    } catch (err) {
      console.warn('[журнал] не скопировался:', err);
    }
  });

  // «Автозапуск»: отсчёт заново, как и у настроек приложения выше
  $('alarmAutostart').addEventListener('click', async () => {
    await forgetAlarmTrace();
    await showAlarmPending();
    await openAutostart();
  });

  /* Человек вернулся из настроек телефона — перечитываем состояние.
     Иначе красная строка осталась бы висеть над уже выданным
     разрешением, и выглядело бы это как «не помогло». */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!$('alarmDialog').open && !$('alarmLogDialog').open) return;
    showAlarmTrouble().catch(err => console.warn('[будильник]', err.message));
    // И про усыпление тоже: человек мог вернуться именно оттуда
    showAlarmPending().catch(err => console.warn('[будильник]', err.message));
  });

  /* ПРОВЕРОЧНЫЙ ЗВОНОК.

     Единственный способ проверить будильник, не дожидаясь настоящего
     момента: ближайший может быть через час. Ставится через десять
     секунд — успеть заблокировать экран и увидеть, поднимется ли окно
     поверх блокировки.

     Окно профиля не закрываем: человек смотрит на телефон и ждёт
     звонка, а не ищет, куда делась настройка. */
  $('alarmTest').addEventListener('click', async () => {
    const строка = $('alarmTestMsg');
    const поставлен = await testAlarm({
      title: t('alarm.title'),
      body: t('alarm.testGoing'),
      stopLabel: t('alarm.stop')
    });

    строка.textContent = поставлен ? t('alarm.testGoing') : t('alarm.testFailed');
    строка.className = поставлен ? 'gate-msg is-ok' : 'gate-msg is-error';
  });

  /* ПРОВЕРКА КАК НАСТОЯЩАЯ. Обычная срабатывает через десять секунд, пока
     приложение ещё живо, — и потому не повторяет условий, в которых звонки
     молчали. Эта ставится на две минуты вперёд: человек успевает закрыть
     приложение и положить телефон так, как делает это всегда. Потом строка
     следов скажет, дошёл ли звонок и докуда. */
  $('alarmTestReal').addEventListener('click', async () => {
    const строка = $('alarmTestMsg');
    const поставлен = await testAlarm({
      title: t('alarm.title'),
      body: t('alarm.testRealGoing'),
      stopLabel: t('alarm.stop'),
      delayMs: 2 * 60 * 1000,
      key: 'alarm-test-real'
    });

    строка.textContent = поставлен ? t('alarm.testRealGoing') : t('alarm.testFailed');
    строка.className = поставлен ? 'gate-msg is-ok' : 'gate-msg is-error';
  });

  // Правка часа или режима — таймер пересчитывает остаток сразу, до «Сохранить»
  for (const id of ['alarmWindowAt', 'alarmWindowMode', 'alarmOn']) {
    $(id).addEventListener('input', показатьЧасыНаблюдателя);
    $(id).addEventListener('change', показатьЧасыНаблюдателя);
  }

  $('alarmDialog').addEventListener('close', async () => {
    clearInterval(тикЧасов);
    if ($('alarmDialog').returnValue !== 'save') return;
    await saveAlarm(alarmFromForm());
    /* Названный вручную час сдвигает все последующие моменты дня: человек
       только что получил напоминание, и следующее ждёт не через пять
       минут. Пересобираем день сразу, чтобы новые времена были видны на
       экране, а не только в будильнике. */
    await quietChanged();
  });

  // Свой пароль человек меняет сам; администратор выдаёт только первый
  $('changePassword').addEventListener('click', () => {
    $('passwordForm').reset();
    $('passwordMsg').textContent = '';
    $('passwordMsg').className = 'gate-msg';
    $('settingsDialog').close();
    $('passwordDialog').returnValue = '';
    $('passwordDialog').showModal();
  });

  $('passwordDialog').addEventListener('close', async () => {
    if ($('passwordDialog').returnValue !== 'save') return;
    const f = $('passwordForm').elements;
    const next = f.newPassword.value;
    if (next !== f.repeatPassword.value) { showPasswordError(t('password.mismatch')); return; }
    if (next.length < 8) { showPasswordError(t('password.tooShort')); return; }
    try {
      await changeOwnPassword(f.currentPassword.value, next);
      alert(t('password.saved'));
    } catch (err) {
      showPasswordError(t(err.code === 'wrong_current_password' ? 'password.wrongCurrent' : 'password.failed'));
    }
  });

  $('openAssess').addEventListener('click', openAssess);
  $('countButtons').addEventListener('click', async e => {
    const n = Number(e.target.dataset.count);
    if (!n) return;
    const changedSectors = state.index.sectors
      .filter(s => s.active !== (s.position <= n))
      .map(s => ({ ...s, active: s.position <= n }));
    if (changedSectors.length) await save('sectors', changedSectors);
    openSettings();
  });
  $('deleteData').addEventListener('click', async () => {
    if (!confirm(t('settings.deleteConfirm'))) return;
    try {
      await deleteAccount();
    } catch {
      alert(t('auth.noNetwork'));
      return;
    }
    await clearAll();
    location.reload();
  });
  /* ---------- Деньги ---------- */

  // Список категорий заполняется один раз и обновляется при смене языка
  fillCategorySelect($('moneyForm').elements.category);
  $('moneyBack').addEventListener('click', () => $('moneyDialog').close());
  $('moneyDialog').addEventListener('close', async () => {
    if ($('moneyDialog').returnValue === 'save') await saveEntry();
  });

  /* ---------- Профиль ---------- */

  $('drawerUser').addEventListener('click', () => { closeDrawer(); $('profileDialog').showModal(); });
  $('profileBack').addEventListener('click', () => $('profileDialog').close());

  /* Выход без вопросов: он ничего не теряет. Записи остаются на устройстве,
     закрывается только вход. Спрашивать подтверждение у действия, которое
     легко отменить обратным входом, — значит пугать на ровном месте. */
  $('profileLogout').addEventListener('click', async () => {
    await logout();
    location.reload();
  });

  // Фотография: выбрали файл — сжали на устройстве — отправили строкой
  $('photoPick').addEventListener('click', () => $('photoFile').click());
  $('photoFile').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    e.target.value = '';                       // чтобы тот же файл можно было выбрать снова
    if (!file) return;
    const msg = $('photoMsg');
    msg.className = 'gate-msg';
    msg.textContent = t('profile.photoWorking');
    try {
      const small = await shrinkPhoto(file);
      // И большая копия — открыть крупно в кабинете администратора (не вышло — без неё, кружок всё равно уйдёт)
      const large = await shrinkLarge(file).catch(() => '');
      state.me.avatar = await saveAvatar(small, large);
      renderUser();
      msg.className = 'gate-msg is-ok';
      msg.textContent = t('profile.photoSaved');
    } catch (err) {
      msg.className = 'gate-msg is-error';
      msg.textContent = t(err.status === 413 || err.status === 400 ? 'profile.photoTooBig' : 'profile.photoFailed');
    }
    setTimeout(() => { msg.textContent = ''; }, 4000);
  });
  /* Убрать фото — только по решению человека (выкладка 202, владелец: «пока человек её сам не заберёт»):
     кнопка стоит рядом с «Загрузить фото», и случайное нажатие стирало снимок без вопроса. */
  $('photoClear').addEventListener('click', async () => {
    if (!confirm(t('profile.photoClearConfirm'))) return;
    try {
      state.me.avatar = await saveAvatar('');
      renderUser();
    } catch { /* не убралась — остаётся как была */ }
  });

  /* Сервер не ответил при запуске — профиль подтянется, как только вернётся связь или приложение снова
     откроют (выкладка 202). Нет входа — спрашивать некого. */
  const обновитьПрофиль = async () => {
    if (!API_BASE || !(await hasSession())) return;
    const свежий = await fetchMe();
    if (!свежий) return;
    state.me = свежий;
    renderUser();
  };
  window.addEventListener('online', обновитьПрофиль);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') обновитьПрофиль();
  });

  /* УВЕДОМЛЕНИЯ С СЕРВЕРА (выкладка 205) — где своих будильников нет: iPhone с экрана «Домой» и браузер.
     В приложении для Android блока нет: там звонит свой будильник. */
  const показатьПуши = async () => {
    const блок = $('pushBox');
    блок.hidden = isNative() || (!pushSupported() && !needsHomeScreen());
    if (блок.hidden) return;
    const состояние = await pushStatus();
    $('pushNote').textContent = t(`push.${состояние}`);
    $('pushToggle').hidden = !['on', 'off'].includes(состояние);
    $('pushToggle').textContent = t(состояние === 'on' ? 'push.disable' : 'push.enable');
    $('pushToggle').dataset.on = состояние === 'on' ? '1' : '';
  };
  $('pushToggle').addEventListener('click', async () => {
    const msg = $('pushMsg');
    msg.className = 'gate-msg';
    msg.textContent = '';
    try {
      if ($('pushToggle').dataset.on) {
        await disablePush();
      } else {
        await enablePush();   // первым делом — вопрос разрешения: iPhone задаёт его только в ответ на нажатие
        await planReminders();
        msg.className = 'gate-msg is-ok';
        msg.textContent = t('push.done');
      }
    } catch (err) {
      msg.className = 'gate-msg is-error';
      msg.textContent = t(err.message === 'push_off' ? 'push.serverOff' : err.message === 'denied' ? 'push.denied' : 'push.failed');
    }
    await показатьПуши();
  });
  $('drawerUser').addEventListener('click', () => { показатьПуши().catch(() => {}); });
  показатьПуши().catch(() => {});

  // Кнопка установки появляется, только когда браузер готов её предложить
  watchInstall($('installApp'));

  // Вход и заявка
  $('gateTabLogin').addEventListener('click', () => gateTab('login'));
  $('gateTabRequest').addEventListener('click', () => gateTab('request'));
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('loginMsg');
    msg.className = 'gate-msg';
    msg.textContent = '';
    const f = e.target.elements;
    try {
      await doLogin(f.login.value, f.password.value);
      hideGate();
      await start();
    } catch (err) {
      msg.className = 'gate-msg is-error';
      msg.textContent = t(LOGIN_ERRORS[err.code] || 'auth.noNetwork');
    }
  });
  /* Пароль придумывает устройство, а не человек. Показываем его открытым:
     записать можно только то, что видно, а восстановить этот пароль потом
     будет некому — самостоятельного сброса в системе нет. */
  $('setupGenerate').addEventListener('click', () => {
    const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const made = Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
    const f = $('setupForm').elements;
    f.password.value = made;
    f.password2.value = made;
    f.password.type = 'text';
    f.password2.type = 'text';
    const msg = $('setupMsg');
    msg.className = 'gate-msg is-ok';
    msg.textContent = t('auth.passwordMade');
  });

  $('setupForm').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('setupMsg');
    msg.className = 'gate-msg';
    msg.textContent = '';
    const f = e.target.elements;
    // Опечатку в пароле, который нигде больше не записан и который некому
    // восстановить, человек обнаружил бы уже запертым снаружи
    if (f.password.value !== f.password2.value) {
      msg.className = 'gate-msg is-error';
      msg.textContent = t('auth.passwordsDiffer');
      return;
    }
    try {
      await createFirstAdmin({
        displayName: f.displayName.value, email: f.email.value, password: f.password.value
      });
      // Кабинет заведён — сразу входим им же, чтобы не набирать пароль дважды
      await doLogin(f.email.value, f.password.value);
      hideGate();
      await start();
    } catch (err) {
      msg.className = 'gate-msg is-error';
      msg.textContent = t(err.status === 409 ? 'auth.setupDone'
        : err.status === 400 ? 'auth.checkFields' : 'auth.requestFailed');
    }
  });
  $('requestForm').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('requestMsg');
    msg.className = 'gate-msg';
    const f = e.target.elements;
    try {
      await requestAccess({
        displayName: f.displayName.value, email: f.email.value,
        phone: f.phone.value, telegramId: f.telegramId.value
      });
      msg.className = 'gate-msg is-ok';
      msg.textContent = t('auth.requestSent');
      e.target.reset();
    } catch (err) {
      msg.className = 'gate-msg is-error';
      msg.textContent = t(err.status === 400 ? 'auth.checkFields' : 'auth.requestFailed');
    }
  });

  applyLanguage();
  initUpdate();
  initPasswordEyes();

  /* Сервер ещё не поднят — не встречаем человека экраном входа, который
     всё равно не работает. Приложение живёт на устройстве и говорит об
     этом строкой состояния. Как только сервер ответит, вход и синхронизация
     включатся сами (ждатьСервер), без новой выкладки.

     Кто уже вошёл, долго ждать незачем: цена ошибки — синхронизация на минуту позже, а не спрятанный вход, а
     человека, которого разбудил звонок, ждёт момент. Сети нет совсем — не ждём вовсе. */
  /* ПРИШЛИ ИЗ КАБИНЕТА ИГРЫ (18.12.2026: один вход для всех проектов): #kvant=<пропуск>[&to=<раздел>]. Пропуск
     меняем на сессию; не подошёл (истёк, уже использован) — обычный вход. Раздел откроется после запуска. */
  const изИгры = /^#kvant=([\w-]{16,100})(?:&to=(\w+))?$/.exec(location.hash);
  if (изИгры) {
    history.replaceState(null, '', location.pathname + location.search);
    try { await redeem(изИгры[1]); } catch (err) { console.warn('[вход из игры]', err.message); }
  }
  const вошли = await hasSession();
  if (API_BASE && !(navigator.onLine && await serverAlive(вошли ? 3000 : undefined))) {
    state.serverDown = true;
    hideGate();
    await start();
    $('syncStatus').textContent = t('sync.local');
    ждатьСервер();
    // Разрешения будильнику нужны и без сервера: в этой ветке их не спрашивали (журнал 29.10.2026)
    await проверитьГотовность();
    return;
  }

  /* #terms — «Условия доступа» из кабинета игры: пакеты видны и тому, у кого «Квант» ещё закрыт (18.12.2026). */
  const условия = location.hash === '#terms';
  if (условия) history.replaceState(null, '', location.pathname + location.search);
  if (API_BASE && !вошли) { showGate(); if (условия) openTerms(); return; }
  hideGate();
  await start();
  await проверитьГотовность();
  if (изИгры?.[2] || условия) await открытьИзИгры(изИгры?.[2] || 'terms');
}

/* Раздел, который выбрали в меню кабинета игры: Квант, День, Деньги, Колесо, Условия доступа, Сферы, Настройки. */
async function открытьИзИгры(куда) {
  if (SECTIONS.some(s => s.id === куда)) { await go(куда); return; }
  if (куда === 'terms') { openTerms(); return; }
  if (куда === 'settings') { openSettings(); $('settingsDialog').showModal(); return; }
  if (куда === 'spheres') {
    openDrawer();
    if ($('spheresToggle').getAttribute('aria-expanded') === 'false') $('spheresToggle').click();
  }
}

/* ИНТЕРНЕТ ПОЯВИЛСЯ — ПРИЛОЖЕНИЕ СВЯЗЫВАЕТСЯ С СЕРВЕРОМ САМО (выкладка 214).

   Обещание из комментария выше не выполнялось: запустившись без сети, приложение не пробовало снова до следующего
   запуска. Человек, который его не закрывает, оставался без синхронизации и входа при живой сети. День и звонки здесь
   не трогаем: они уже стоят, и новые часы посреди дня переставили бы их. Срок доступа следит за сетью сам. */
function ждатьСервер() {
  let занято = false;
  let таймер = null;
  const проверить = async () => {
    if (занято || !navigator.onLine) return;
    занято = true;
    try {
      if (!(await serverAlive())) return;
      clearInterval(таймер);
      window.removeEventListener('online', проверить);
      document.removeEventListener('visibilitychange', проверить);
      state.serverDown = false;
      if (!(await hasSession())) { showGate(); return; }
      завестиСинхронизацию();
      state.me = (await fetchMe()) || state.me;
      renderUser();
    } finally {
      занято = false;
    }
  };
  window.addEventListener('online', проверить);
  document.addEventListener('visibilitychange', проверить);
  таймер = setInterval(проверить, 60000);
}

/* ГОТОВНОСТЬ БУДИЛЬНИКА — САМА ПРИ СТАРТЕ (выкладка 203, ТЗ владельца 28.10.2026: «запрашивать все права
   самостоятельно»). Чего не хватает телефону, чтобы звонок встал окном поверх всего: снятых ограничений батареи,
   полноэкранного окна, окна «Поверх других приложений». Батарею спрашивает системное окно — зовём его прямо;
   остальное выдаётся в настройках телефона, туда ведут кнопки «Режима будильника» — открываем его, красные
   строки там говорят, что и где включить. Раз в сутки: отказ — решение человека, каждый запуск не донимаем.
   Точные будильники у «Кванта» есть по умолчанию (USE_EXACT_ALARM), уведомления спрашивает initReminders. */
async function проверитьГотовность() {
  if (!isNative()) return;
  try {
    const сегодня = todayKey();
    if (await getMeta('readyAskedDay') === сегодня) return;
    const состояние = await alarmState();
    if (!состояние.plugin) return;
    const { batteryUnrestricted } = await pendingAlarms();
    const экран = !состояние.fullScreen && состояние.askable;
    const поверх = !состояние.overlay && состояние.overlayAskable;
    if (!экран && !поверх && batteryUnrestricted) return;
    await setMeta('readyAskedDay', сегодня);
    if (!batteryUnrestricted) await askBatteryFreedom();
    if (экран || поверх) await openAlarmDialog();
  } catch (err) {
    // Проверка — помощь, а не работа: сбой не должен мешать приложению открыться
    console.error('[alarm] готовность не проверилась:', err);
  }
}

/* ЧЁРНОГО ЭКРАНА БЫТЬ НЕ ДОЛЖНО (выкладка 216). Вход и само приложение скрыты, пока запуск не решит, что
   показать (index.html: hidden у обоих). Упал запуск или повис — оставался чёрный фон без единой кнопки
   (владелец 06.11.2026: «бывает, экран просто чёрный»). Теперь — что случилось, словами, и «Перезапустить».
   Срок с запасом: самая долгая честная ветка — проверка сервера без входа, до 14 с по слабой связи. */
const ЗАПУСК_НЕ_ДОЛЬШЕ_МС = 20000;

function экранПоказан() {
  return !$('authGate').hidden || !$('appRoot').hidden;
}

function запускНеУдался(заголовок, подробно) {
  if (экранПоказан() || document.querySelector('.boot-fail')) return;
  const кнопка = h('button', { type: 'button', class: 'btn primary', text: t('boot.restart') });
  кнопка.addEventListener('click', () => location.reload());
  document.body.appendChild(h('div', { class: 'boot-fail', role: 'alert' },
    h('b', { text: заголовок }),
    подробно ? h('i', { text: подробно }) : '',
    кнопка));
}

const сторожЗапуска = setTimeout(() => запускНеУдался(t('boot.slow'), ''), ЗАПУСК_НЕ_ДОЛЬШЕ_МС);
boot()
  .catch(err => {
    console.error('[запуск]', err);
    запускНеУдался(t('boot.failed'), String(err?.message || err));
  })
  .finally(() => {
    clearTimeout(сторожЗапуска);
    // Запуск дошёл до конца уже после сторожа — его плашка больше не нужна
    if (экранПоказан()) document.querySelector('.boot-fail')?.remove();
  });
