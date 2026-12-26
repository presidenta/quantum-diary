/* Кабинет администратора: заявки, пароли, блокировки и содержание
   квантового модуля.

   ВХОД — СВОЕЙ УЧЁТНОЙ ЗАПИСЬЮ, служебный ключ остался запасным путём.
   Сервер пускает сюда по роли: requireAdmin принимает либо ADMIN_TOKEN, либо
   сессию человека с ролью admin (server/src/auth.js). Страница же продолжала
   требовать ключ — и администратор, уже вошедший в приложение, упирался в
   запертую дверь и шёл искать ключ, который лежит в журнале контейнера на
   сервере, куда доступа нет. Теперь сначала пробуем сессию.

   Служебный ключ нужен ровно в одном случае: администраторов нет вовсе или
   все заблокированы. Он хранится в sessionStorage, а не в localStorage:
   закрыли вкладку — пропал. Это ключ от чужих заявок и паролей, ему не место
   в долгой памяти браузера. */

import { API_BASE } from './config.js';
import { h, fill, setStyle, svgIcon, ICONS } from './store.js';
import { getMeta, setMeta } from './db.js';
import { LANGUAGES, DEFAULT_LANGUAGE, isLanguage, pickLanguage, translate } from './core/i18n.js';
import { initPasswordEyes } from './password-eye.js';
import { request } from './core/net.js';
/* Блок «Записать / Файл / Фото» — тот самый, что в «Настройке
   Реальностей». Один модуль на все экраны, см. core/media-box.js. */
import { mediaBox } from './core/media-box.js';
import { getDoorAudio, saveDoorAudio, deleteDoorAudio } from './views/space/audio.js';
import { getDoorPhotos, addDoorPhotos, deleteDoorPhotos } from './views/space/photos.js';
import { initUpdate } from './update.js';
import { createCabinetEditor, SLOT_NAMES as SLOTS, LANG_CODES as LANGS } from './views/cabinet-editor.js';
import { initPeopleView, syncPeopleView } from './views/people-view/index.js';
import { initNews, loadNews } from './admin-news/index.js'; // новости GSL (08.12.2026)
import { initMainMenu } from './main-menu/main-menu.js'; // «← В главное меню» (26.12.2026)
import './main-menu/one-window.js'; // открыли внутри Telegram — «Квант» по кнопке «Назад» тоже знает, что окно одно

const $ = id => document.getElementById(id);
const KEY = 'planner.adminToken';

/* ---------- Язык кабинета ----------

   Тот же словарь, что и у приложения, и та же память: человек выбрал язык в
   ежедневнике — кабинет открывается на нём же, отдельно переключать не нужно.
   Выбранный здесь язык заодно становится языком НОВЫХ ФРАЗ: раньше на экране
   было два разных выбора языка, и они путались. */
let language = DEFAULT_LANGUAGE;
const t = (key, values) => translate(language, key, values);

function applyLanguage() {
  document.documentElement.lang = language;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  // Подсказки в полях (вкладка «Новости», js/admin-news/)
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  syncPeopleView(language);
  const select = $('adminLang');
  if (select.options.length !== LANGUAGES.length) {
    /* Флаг и короткий код. Полное название в шапке рядом с двумя кнопками
       не помещается и обрезается многоточием, а флаг узнаётся без чтения. */
    select.replaceChildren(...LANGUAGES.map(l =>
      h('option', { value: l.code, text: `${l.flag} ${l.label}` })));
  }
  select.value = language;
}

function setLanguage(code) {
  if (!isLanguage(code) || code === language) return;
  language = code;
  applyLanguage();
  // В фоне: экран не должен ждать записи в базу
  setMeta('language', code).catch(() => {});
}

let token = null;
let status = 'pending';
let phrases = [];

const base = API_BASE || '';

async function api(path, options = {}) {
  // Content-Type ставим только когда есть тело: с ним и пустым телом
  // сервер отвечает «пустое тело JSON», а не выполняет запрос
  const headers = { Authorization: `Bearer ${token}`, ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  const res = await request(base + path, { ...options, headers });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

/* Кусок файла сырыми байтами (новости GSL, js/admin-news/): api() ставит JSON, а здесь тело — сами байты.
   Обычный fetch со сроком: кусок до 768 КБ на слабой связи идёт дольше обычного запроса. */
async function sendBytes(path, bytes) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 120000);
  try {
    const res = await fetch(base + path, {
      method: 'POST', body: bytes, signal: stop.signal,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }
    });
    if (!res.ok) { const err = new Error(`HTTP ${res.status}`); err.status = res.status; throw err; }
    return res.json();
  } finally { clearTimeout(timer); }
}

initNews({ api, sendBytes, withBusy: fn => withBusy(fn), base, t });

/* ---------- Вход ---------- */

function showGate(message) {
  $('adminRoot').hidden = true;
  $('tokenGate').hidden = false;
  $('tokenMsg').textContent = message || '';
  $('tokenMsg').className = message ? 'gate-msg is-error' : 'gate-msg';
}

function showAdmin() {
  $('tokenGate').hidden = true;
  $('adminRoot').hidden = false;
}

let errorTimer = null;
function showError(message) {
  const box = $('adminError');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => { box.hidden = true; }, 6000);
}

// В заголовок запроса можно положить только печатные латинские знаки.
// Кириллица уронила бы сам запрос, и человек увидел бы «сервер не отвечает»
// вместо честного «токен не подошёл»
const looksLikeToken = value => /^[\x21-\x7E]+$/.test(value);

$('tokenForm').addEventListener('submit', async e => {
  e.preventDefault();
  token = e.target.elements.token.value.trim();
  if (!looksLikeToken(token)) {
    token = null;
    showGate('Токен не подошёл.');
    return;
  }
  try {
    await api('/api/admin/registrations?status=pending');
    sessionStorage.setItem(KEY, token);
    showAdmin();
    await refresh();
  } catch (err) {
    token = null;
    showGate(err.status === 401 ? 'Токен не подошёл.' : 'Сервер не отвечает. Он запущен?');
  }
});

/* ВХОД ЛОГИНОМ И ПАРОЛЕМ (владелец 13.11.2026). Раньше страница открывалась сама только при входе в «Квант» на
   этом же устройстве, а иначе спрашивала служебный ключ — и администратор не мог зайти. Теперь — как в «Кванте»:
   логин и пароль; сессия запоминается на устройстве (SESSION) до «Выйти». Роль проверяет сервер: не администратор —
   кабинет не откроется. */
const SESSION = 'planner.adminSession';
const LOGIN_ERRORS = {
  invalid_credentials: 'Логин или пароль с ошибкой — проверьте их глазиком.',
  access_expired: 'Доступ к «Кванту» у этого кабинета закрыт.',
  pending_approval: 'Заявка этого кабинета ещё ждёт одобрения.',
  blocked: 'Кабинет заблокирован.'
};

function loginMsg(text) {
  $('loginMsg').textContent = text;
  $('loginMsg').className = text ? 'gate-msg is-error' : 'gate-msg';
}

$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const login = e.target.elements.login.value.trim();
  const password = e.target.elements.password.value;
  if (!login || !password) return;
  loginMsg('');
  try {
    const res = await fetch(`${base}/api/session/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password })
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) { loginMsg('Слишком много попыток — подождите час.'); return; }
    if (!res.ok) { loginMsg(LOGIN_ERRORS[body.error] || 'Войти не получилось — попробуйте ещё раз.'); return; }
    if (!(await keyWorks(body.token))) {
      loginMsg('У этого кабинета нет роли администратора.');
      fetch(`${base}/api/session/logout`, { method: 'POST', headers: { Authorization: `Bearer ${body.token}` } }).catch(() => {});
      return;
    }
    try { localStorage.setItem(SESSION, body.token); } catch { /* приватное окно — вход до закрытия вкладки */ }
    showAdmin();
    await refresh();
  } catch {
    loginMsg('Сервер не отвечает. Проверьте интернет.');
  }
});

$('adminLogout').addEventListener('click', () => {
  sessionStorage.removeItem(KEY);
  let saved = null;
  try { saved = localStorage.getItem(SESSION); localStorage.removeItem(SESSION); } catch { /* ничего */ }
  // Вход логином закрываем и на сервере
  if (saved) fetch(`${base}/api/session/logout`, { method: 'POST', headers: { Authorization: `Bearer ${saved}` } }).catch(() => {});
  token = null;
  location.reload();
});

/* ---------- Люди ---------- */

const fmtWhen = iso => new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  .format(new Date(iso));
const fmtDate = iso => new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: '2-digit' })
  .format(new Date(iso));

/* ДОСТУП ПО ПРИЛОЖЕНИЯМ (владелец 13.11.2026): у каждого — галочка и срок, как раньше у кабинета «Кванта».
   Галочка — открыто; срок — до какой даты, пусто — бессрочно; дата в прошлом закрывает сразу, в том числе
   на уже открытом устройстве. Телефон каждого приложения хранит дату у себя и закрывается сам, когда она
   наступит (сервер — access/apps.js). person.apps — { приложение: срок или null }; нет ключа — закрыто. */
const APP_ROWS = [
  ['kvant', 'adm.appKvant'],
  ['goldenfit', 'adm.appGoldenfit'],
  ['gsl-woman', 'adm.appWoman'],
  ['gsl-man', 'adm.appMan'],
];

async function saveApp(person, app, on, until) {
  const result = await api(`/api/admin/users/${person.id}/apps`, {
    method: 'POST', body: JSON.stringify({ app, on, until })
  });
  person.apps = Object.fromEntries(Object.entries(result.apps).filter(([, v]) => v.on).map(([k, v]) => [k, v.until]));
}

/* Строка приложения: галочка и название со сроком; открыто — ниже календарь (дата, до которой открыто) и
   «Бессрочно». Выбрала дату в календаре — сохранено сразу (владелец 13.11.2026: «выбирается в календаре»). */
/* АБОНЕМЕНТЫ GSL — общие галочки (вкладка «Содержание»): что открыто сразу при абонементе на полгода (только книги)
   и на год (книги и разделы). Сервер — gsl/locks/routes.js, /api/admin/locks/subscriptions. */
let subs = null;
async function loadSubs() {
  subs = await api('/api/admin/locks/subscriptions');
  const half = new Set(subs.half);
  const year = new Set(subs.year);
  const box = (set, id, on = true) => {
    const el = h('input', { type: 'checkbox', checked: set.has(id), disabled: !on });
    el.addEventListener('change', () => (el.checked ? set.add(id) : set.delete(id)));
    return el;
  };
  const row = (g) => h('div', { class: 'locks-row' },
    h('span', { class: 'locks-title', text: g.title }),
    h('span', { class: 'locks-btns' },
      h('label', {}, box(half, g.id, g.kind === 'book'), h('span', { text: ' полгода' })),
      h('label', {}, box(year, g.id), h('span', { text: ' год' }))));
  $('subsTable').replaceChildren(
    h('h4', { class: 'locks-section', text: 'Книги «Тайного архива»' }), ...subs.groups.filter((g) => g.kind === 'book').map(row),
    h('h4', { class: 'locks-section', text: 'Разделы (только год)' }), ...subs.groups.filter((g) => g.kind === 'section').map(row));
  $('subsSave').onclick = () => withBusy(async () => {
    await api('/api/admin/locks/subscriptions', { method: 'POST', body: JSON.stringify({ half: [...half], year: [...year] }) });
    await loadSubs();
  });
}

/* ЗАМКИ GSL в окне участника (сервер gsl/locks/). Владелец 04.12.2026: «зачем кнопка „Включить замки для всех" у
   каждого — это общая кнопка» (она во вкладке «Блокировки», loadLocksAll); «что за проверка, что за „Выключить замки
   у человека" — непонятно». Карточка — коротко:
   - чьи замки (имя, кабинет — тот же номер, что в шапке GSL);
   - «Замки у него: работают / выключены» — один переключатель. Пока у всех замки выключены, у всех открыто всё;
     переключатель включает их только этому человеку (испытать до общего запуска). «Закрыть» включает его само;
     замки включены для всех — переключателя нет, у всех работают;
   - открыто — зелёным, закрыто — красным; «Все открыты» / «Все закрыты» золотом, когда замки у него работают;
   - ключи — числом и «Выдать» (prompt() «Квант» на ПК не показывает), дни квеста подряд; абонемент;
   - нажатая кнопка светится, пока сервер отвечает, потом — «Готово: …» зелёным. */
let locksDone = '';
async function renderLocks(person) {
  const st = await api(`/api/admin/users/${person.id}/locks`);
  const open = st.open || {};
  const total = st.catalog.length;
  const opened = st.catalog.filter((l) => l.id in open).length;
  const working = st.all || st.personal; // замки у человека действуют
  const num = (n, cls) => h('b', { class: `locks-num ${cls}`, text: String(n) });
  const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });
  // Нажатая кнопка светится, пока сервер отвечает; потом — «Готово: …»
  const act = (btn, body, done) => withBusy(async () => {
    btn?.classList.add('is-pressed');
    try {
      await post(`/api/admin/users/${person.id}/locks`, body);
      locksDone = `Готово: ${done}`;
      await renderLocks(person);
    } finally { btn?.classList.remove('is-pressed'); }
  });
  const button = (text, current, onclick, cls = '') => {
    const b = h('button', { type: 'button', class: `btn ${cls}${current ? ' is-current' : ''}`.trim(), text });
    b.addEventListener('click', () => onclick(b));
    return b;
  };

  // Переключатель «Замки у него» — только пока для всех выключены
  const toggle = st.all ? null : (() => {
    const sw = h('button', {
      type: 'button', role: 'switch', 'aria-checked': String(!!st.personal),
      class: `locks-switch${st.personal ? ' is-on' : ''}`,
    }, h('span', { class: 'locks-switch__track' }, h('span', { class: 'locks-switch__knob' })),
    h('span', { class: 'locks-switch__label', text: st.personal ? 'работают' : 'выключены — открыто всё' }));
    sw.addEventListener('click', () => act(sw, { action: st.personal ? 'person-off' : 'person-on' },
      st.personal ? 'замки у него выключены — открыто всё' : 'замки у него работают'));
    return sw;
  })();

  fill($('personLocksState'),
    h('span', { class: 'locks-who' }, 'Замки и ключи: ', h('b', { text: person.displayName || person.email || '' }),
      person.accountNo ? ` · кабинет № ${person.accountNo}` : '', person.role === 'admin' ? ' · администратор' : ''),
    h('div', { class: 'locks-line' }, h('span', { text: 'Замки у него:' }),
      toggle || h('b', { class: 'locks-num is-open', text: 'работают — включены для всех' })),
    st.all ? null : h('p', { class: 'muted locks-hint', text: 'Пока у всех замки выключены, переключатель включает их только этому человеку. Общий запуск — вкладка «Блокировки».' }),
    h('div', { class: 'locks-line' }, 'Открыто: ', num(opened, 'is-open'), ' · закрыто: ', num(total - opened, 'is-closed'), ` · всего: ${total}`));

  // Ключи — числом прямо здесь
  const keysInput = h('input', { type: 'number', min: '0', max: '1000', value: String(st.keys), class: 'locks-keys__input', 'aria-label': 'Ключей у человека' });
  const giveKeys = (b) => {
    const n = Number.parseInt(keysInput.value, 10);
    if (!Number.isInteger(n) || n < 0 || n > 1000) { showError('Ключей — число от 0 до 1000.'); keysInput.focus(); return; }
    act(b, { action: 'keys', keys: n }, `ключей у человека — ${n}`);
  };
  keysInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') giveKeys(null); });

  const sel = h('select', { 'aria-label': 'Абонемент', class: 'locks-sub' },
    ...[['', 'нет'], ['half', 'полгода'], ['year', 'год']].map(([v, l]) => h('option', { value: v, text: l, selected: (st.sub?.plan || '') === v })));
  sel.addEventListener('change', () => act(sel, { action: 'sub', plan: sel.value || null }, `абонемент — ${sel.selectedOptions[0].textContent}`));

  fill($('personLocksActions'),
    h('div', { class: 'locks-row-btns' },
      button(working && opened === total ? 'Все открыты' : 'Открыть все', working && opened === total, (b) => act(b, { action: 'open-all' }, 'открыты все замки')),
      button(working && opened === 0 ? 'Все закрыты' : 'Закрыть все', working && opened === 0, (b) => act(b, { action: 'close-all' },
        st.all || st.personal ? 'закрыты все замки' : 'закрыты все замки, замки у него работают'))),
    h('div', { class: 'locks-line' }, h('span', { text: 'Ключей:' }), keysInput, button('Выдать', false, giveKeys),
      h('span', { class: 'muted', text: ` · дней квеста подряд: ${st.streak} из 2` })),
    h('div', { class: 'locks-line' }, h('span', { text: 'Абонемент:' }), sel,
      st.sub ? h('span', { class: 'muted', text: ` до ${new Date(st.sub.until).toLocaleDateString('ru-RU')}` }) : null),
    locksDone ? h('p', { class: 'locks-done', role: 'status', text: locksDone }) : null);
  locksDone = '';

  const when = (until) => (until ? ` до ${new Date(until).toLocaleDateString('ru-RU')}` : '');
  const rows = [];
  for (const [key, title] of Object.entries(st.sections)) {
    const list = st.catalog.filter((l) => l.section === key);
    if (!list.length) continue;
    const n = list.filter((l) => l.id in open).length;
    rows.push(h('h4', { class: 'locks-section' }, `${title} · открыто `, num(n, 'is-open'), ' · закрыто ', num(list.length - n, 'is-closed')));
    for (const l of list) {
      const isOpen = l.id in open;
      rows.push(h('div', { class: `locks-row ${isOpen ? 'is-open' : 'is-closed'}` },
        h('span', { class: 'locks-title', text: `${isOpen ? '🔓' : '🔒'} ${l.title}${isOpen ? when(open[l.id]) : ''}` }),
        isOpen
          ? button('Закрыть', false, (b) => act(b, { action: 'close', lock: l.id }, `закрыт «${l.title}»`), 'small')
          : h('span', { class: 'locks-btns' },
            button('Открыть', false, (b) => act(b, { action: 'open', lock: l.id }, `открыт «${l.title}»`), 'small'),
            button('На день', false, (b) => act(b, { action: 'open', lock: l.id, days: 1 }, `открыт на день «${l.title}»`), 'small'))));
    }
  }
  fill($('personLocksRows'), ...rows);
}

/* ЗАМКИ GSL ДЛЯ ВСЕХ — общий рубильник квеста, вкладка «Блокировки» (владелец 04.12.2026: «это общая кнопка — в общее
   меню, в раздел, где заблокированные»). Выключены — у всех открыто всё (ключи копятся — тестовый режим). Включить —
   у всех всё закрывается, ключи и открытое обнуляются, квест начинается с нуля для всех. */
async function loadLocksAll() {
  const box = $('locksAll');
  box.hidden = status !== 'blocked';
  if (box.hidden) return;
  const { on } = await api('/api/admin/locks');
  $('locksAllState').replaceChildren(
    h('span', { class: `locks-badge${on ? ' is-on' : ''}`, text: on ? 'Сейчас: включены — квест идёт' : 'Сейчас: выключены — у всех открыто всё' }),
    h('br'),
    on ? 'Выключить — у всех всё откроется.'
      : 'Включить — у всех всё закроется, ключи и открытое обнулятся, квест начнётся с нуля для всех сразу.');
  const btn = $('locksAllToggle');
  btn.textContent = on ? 'Выключить замки для всех' : 'Включить замки для всех';
  btn.classList.toggle('danger', !on);
  btn.onclick = () => {
    const ask = on
      ? 'Выключить замки для ВСЕХ участников? У всех всё откроется.'
      : 'Включить замки для ВСЕХ участников? У всех всё закроется, и открытие начнётся с нуля.';
    if (!confirm(ask)) return;
    withBusy(async () => {
      btn.classList.add('is-pressed');
      try {
        await api('/api/admin/locks', { method: 'POST', body: JSON.stringify({ on: !on }) });
        await loadLocksAll();
        $('locksAllDone').textContent = `Готово: замки для всех ${on ? 'выключены' : 'включены'}`;
      } finally { btn.classList.remove('is-pressed'); }
    });
  };
}

function renderApps(person) {
  const box = $('personApps');
  box.replaceChildren();
  const apps = person.apps || {};
  const save = (app, on, until) => withBusy(async () => {
    await saveApp(person, app, on, until);
    renderApps(person);
    loadPeople();
  });
  for (const [app, key] of APP_ROWS) {
    const label = t(key);
    const on = app in apps;
    const day = apps[app] ? String(apps[app]).slice(0, 10) : '';
    const check = h('input', { type: 'checkbox', checked: on, 'aria-label': label });
    // Новая галочка — бессрочно; дата ставится календарём ниже
    check.addEventListener('change', () => save(app, check.checked, null));
    const term = h('span', {
      class: 'app-row__term',
      text: !on ? t('adm.appClosed') : day ? t('adm.accessUntilDate', { date: fmtDate(apps[app]).replace(/\.$/, '') }) : t('adm.accessForever')
    });
    const row = h('div', { class: 'app-row' }, check, h('div', {}, h('span', { class: 'app-row__name', text: label }), term));
    if (on) {
      const date = h('input', { type: 'date', class: 'app-row__date', value: day, 'aria-label': `${label}: ${t('adm.appTerm')}` });
      date.addEventListener('change', () => { if (date.value) save(app, true, date.value); });
      const forever = h('button', { type: 'button', class: 'btn app-row__forever', text: t('adm.appForever') });
      forever.disabled = !day;
      forever.addEventListener('click', () => save(app, true, null));
      row.append(h('div', { class: 'app-row__when' }, date, forever));
    }
    box.append(row);
  }
}

async function loadPeople() {
  const people = await api(`/api/admin/registrations?status=${status}`);
  $('adminCount').textContent = `${people.length}`;
  if (!people.length) {
    $('peopleList').replaceChildren(h('li', { class: 'empty', text: 'Пусто' }));
    return;
  }
  $('peopleList').replaceChildren(...people.map(person => renderPerson(person)));
}

function renderPerson(person) {
  const contacts = [person.email, person.phone, person.telegramId].filter(Boolean).join(' · ');
  const actions = [];

  if (person.status === 'pending') {
    actions.push(h('button', {
      type: 'button', class: 'btn primary grow',
      onclick: () => withBusy(async () => {
        const result = await api(`/api/admin/registrations/${person.id}/approve`, { method: 'POST' });
        showPassword(result.password, `${result.displayName} · ${result.email}`);
        await loadPeople();
      })
    }, h('span', { class: 'gold-cut', text: 'Одобрить и выдать пароль' })));
  } else {
    /* На виду — то, ради чего сюда заходят каждый день. Всё остальное под
       шестерёнкой: пять кнопок в ряд, среди них «Заблокировать» красным,
       превращали список людей в пульт. */
    actions.push(h('button', {
      type: 'button', class: 'btn', text: t('adm.quantumCabinet'),
      onclick: () => openQuantum(person)
    }));
    actions.push(h('button', {
      type: 'button', class: 'icon-btn head-btn', 'aria-label': t('adm.personSettings'),
      title: t('adm.personSettings'),
      onclick: () => openPerson(person)
    }, svgIcon(ICONS.gear, 19)));
  }

  /* Лицо в списке: специалист ведёт людей, а не строки с почтой. Фотографию
     присылает само устройство человека уже сжатой — отдельного запроса за
     ней нет, она приходит вместе со списком. */
  // Фото — кнопка: нажатие открывает его крупно (владелец 13.11.2026: «чтобы было видно, кто там и что там»)
  const face = h(person.avatar ? 'button' : 'span', { class: `person-photo${person.avatar ? ' has-photo' : ''}` });
  if (person.avatar) {
    face.type = 'button';
    face.setAttribute('aria-label', t('adm.wOpenPhoto'));
    face.appendChild(h('img', { src: person.avatar, alt: '' }));
    face.addEventListener('click', () => openAvatarBig(person));
  } else face.textContent = (person.displayName || '·').trim().charAt(0).toUpperCase();

  /* Фото слева на всю высоту карточки, кнопки — сразу под именем и почтой (владелец 16.11.2026: кружки
     забирали место, «Квантовый кабинет» во всю ширину — тоже). Раскладку списком или плитками задаёт
     класс у #peopleList (views/people-view/), сама карточка одна. */
  return h('li', { class: `person ${person.status}` },
    face,
    h('div', { class: 'person-who' },
      h('b', { text: person.displayName }),
      h('span', { class: 'contacts', text: contacts, title: contacts }),
      // Заявка по ссылке-анкете GSL — коротко: с какой анкеты и от кого была ссылка (владелец 01.12.2026)
      person.status === 'pending' && person.anketaFrom
        ? h('span', { class: 'contacts', text: `Заявка с анкеты ${person.anketaKind === 'about' ? '«Карты рождения и языки любви»' : 'партнёра'} · ссылка от ${person.anketaFrom}` }) : null),
    h('time', { text: fmtWhen(person.approvedAt || person.createdAt) }),
    h('div', { class: 'person-actions' }, ...actions));
}

function showPassword(password, who) {
  $('passwordValue').textContent = password;
  $('passwordFor').textContent = who;
  $('passwordDialog').showModal();
}
$('closePassword').addEventListener('click', () => $('passwordDialog').close());
$('copyPassword').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('passwordValue').textContent);
    $('copyPassword').textContent = 'Скопировано';
  } catch {
    $('copyPassword').textContent = 'Не вышло — перепишите';
  }
});

/* ---------- Содержание квантового модуля ---------- */

async function loadPhrases() {
  phrases = await api('/api/admin/quantum/phrases');
  $('phraseCount').textContent = `${phrases.length}`;
  if (!phrases.length) {
    $('phraseList').replaceChildren(h('li', { class: 'empty', text: 'Фраз пока нет' }));
    return;
  }
  $('phraseList').replaceChildren(...phrases.map(p => h('li', { class: `phrase${p.active ? '' : ' off'}` },
    h('span', { class: 'slot', text: `${SLOTS[p.slot]} ${LANGS[p.language]}` }),
    h('div', {},
      h('span', { class: 'text', text: p.text }),
      h('span', { class: 'meta', text: p.isCommon ? 'общая' : 'только по назначению' })),
    h('button', {
      type: 'button', class: 'remove', text: '×', 'aria-label': 'Убрать',
      onclick: () => withBusy(async () => {
        await api(`/api/admin/quantum/phrases/${p.id}`, {
          method: 'POST', body: JSON.stringify({ active: !p.active })
        });
        await loadPhrases();
      })
    }))));
}

/* ЗВУК И СНИМКИ У ФРАЗЫ.

   Пока фраза не отправлена, у неё нет номера, а файлам уже надо где-то
   лежать. Поэтому они складываются под черновым ключом, а после
   сохранения переезжают под номер созданной фразы — тогда их видно,
   если фразу открыть снова.

   Файлы живут на этом устройстве: в базе под картинку и звук отведено
   поле на 500 символов, то есть только ссылка, а хранилища файлов на
   сервере нет. Об этом сказано строкой под самим блоком — обещать
   человеку больше, чем есть, нельзя. */
const PHRASE_DRAFT = 'phrase:draft';

const phraseMedia = mediaBox(PHRASE_DRAFT, {
  note: 'Запись и снимки сохраняются на этом устройстве: места под файлы на сервере пока нет, другим людям они не достанутся.'
});
$('phraseMedia').appendChild(phraseMedia);

$('phraseForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements;
  const text = f.text.value.trim();
  if (!text) return;
  await withBusy(async () => {
    const created = await api('/api/admin/quantum/phrases', {
      method: 'POST',
      body: JSON.stringify({
        slot: f.slot.value, language, text, isCommon: f.isCommon.checked
      })
    });

    // Файлы черновика переводим на созданную фразу и освобождаем черновик
    if (created && created.id) await moveMedia(PHRASE_DRAFT, `phrase:${created.id}`);
    await phraseMedia.setKey(PHRASE_DRAFT);

    f.text.value = '';
    await loadPhrases();
  });
});

/* Переезд файлов с одного ключа на другой. Отдельной функции «переименуй»
   в хранилище нет, да и незачем: перенос бывает ровно один раз, при
   сохранении черновика. */
async function moveMedia(from, to) {
  const zvuk = await getDoorAudio(from);
  if (zvuk) {
    await saveDoorAudio(to, zvuk.blob, zvuk.fileName);
    await deleteDoorAudio(from);
  }

  const foto = await getDoorPhotos(from);
  if (foto.length) {
    await addDoorPhotos(to, foto.map(p => p.blob));
    await deleteDoorPhotos(from);
  }
}

/* Персональный набор фраз переехал вкладкой в квантовый кабинет —
   см. views/cabinet-editor.js (вкладка «Фразы»). Отдельный диалог убран вместе с кнопкой. */

/* ---------- Сбои с устройств ---------- */

const fmtLogTime = iso => new Intl.DateTimeFormat('ru', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit'
}).format(new Date(iso));

async function loadLogs() {
  const logs = await api('/api/admin/logs?limit=100');
  if (!logs.length) {
    $('logList').replaceChildren(h('li', { class: 'empty', text: 'Сбоев нет — и хорошо' }));
    return;
  }
  $('logList').replaceChildren(...logs.map(l => {
    const meta = [fmtLogTime(l.happenedAt)];
    if (l.accountNo) meta.push('кабинет ' + String(l.accountNo).padStart(9, '0'));
    if (l.displayName) meta.push(l.displayName);
    if (l.release) meta.push('выкладка ' + l.release);
    if (l.page) meta.push(l.page);
    return h('li', { class: 'log-row' },
      h('div', { class: 'msg', text: l.message }),
      h('div', { class: 'meta' }, ...meta.map(x => h('span', { text: x }))),
      l.stack ? h('pre', { text: l.stack }) : null,
      l.userAgent ? h('div', { class: 'meta' }, h('span', { text: l.userAgent })) : null);
  }));
}

$('reloadLogs').addEventListener('click', () => withBusy(loadLogs));

/* ---------- Общее ---------- */

async function withBusy(fn) {
  document.body.setAttribute('aria-busy', 'true');
  try {
    await fn();
  } catch (err) {
    if (err.status === 401) { showGate('Токен больше не подходит.'); return; }
    // Сообщение на странице, а не alert(): модальное окно браузера вешает
    // и проверку, и работу — человек не видит, что произошло
    showError(`Не получилось: ${err.message}`);
  } finally {
    document.body.removeAttribute('aria-busy');
  }
}

async function refresh() {
  await withBusy(async () => {
    await loadPhrases();
    await loadPeople();
  });
}

$('adminTabs').addEventListener('click', e => {
  const tab = e.target.dataset.tab;
  if (!tab) return;
  $('adminTabs').querySelectorAll('button').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  $('tabPeople').hidden = tab !== 'people';
  $('tabContent').hidden = tab !== 'content';
  $('tabLogs').hidden = tab !== 'logs';
  $('tabNews').hidden = tab !== 'news';
  if (tab === 'logs') withBusy(loadLogs);
  if (tab === 'news') withBusy(loadNews);
  if (tab === 'content') withBusy(loadSubs);
});

// «Списком / Плитками» над списком людей (владелец 16.11.2026)
initPeopleView(language);

$('statusTabs').addEventListener('click', e => {
  const next = e.target.dataset.status;
  if (!next) return;
  status = next;
  $('statusTabs').querySelectorAll('button').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.status === status)));
  withBusy(async () => { await loadPeople(); await loadLocksAll(); });
});

/* Пробует ключ и говорит, подошёл ли. Ошибку связи от отказа отличаем:
   «сервер не отвечает» и «не пускают» лечатся по-разному. */
async function keyWorks(candidate) {
  const previous = token;
  token = candidate;
  try {
    await api('/api/admin/registrations?status=pending');
    return true;
  } catch (err) {
    token = previous;
    if (err.status !== 401) throw err;      // связь, а не отказ
    return false;
  }
}

async function boot() {
  // setStyle подключён, чтобы стили шли мимо запрета inline-style в CSP
  setStyle(document.body, 'min-height: 100vh');
  initPasswordEyes();
  // Пропуск — на вход этого кабинета: в «Кванте» на том же устройстве может быть другой человек
  initMainMenu(async () => token);

  // Язык берём тот же, что в ежедневнике; нет выбора — по браузеру
  language = pickLanguage(await getMeta('language').catch(() => null), navigator.languages);
  applyLanguage();
  $('adminLang').addEventListener('change', e => setLanguage(e.target.value));
  initUpdate('adminUpdate');

  /* Пришли из кабинета игры (18.12.2026: у каждой франшизы свой кабинет администратора, вход один):
     #kvant=<пропуск> меняем на сессию и запоминаем, как после входа паролем. */
  const изИгры = /^#kvant=([\w-]{16,100})$/.exec(location.hash);
  if (изИгры) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const res = await fetch(`${base}/api/session/redeem`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: изИгры[1] })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.token) localStorage.setItem(SESSION, body.token);
    } catch { /* нет связи или приватное окно — обычный вход */ }
  }

  // По порядку: служебный ключ этой вкладки, затем своя учётная запись
  const savedLogin = (() => { try { return localStorage.getItem(SESSION); } catch { return null; } })();
  const candidates = [sessionStorage.getItem(KEY), savedLogin, await getMeta('token').catch(() => null)];
  try {
    for (const candidate of candidates) {
      if (!candidate || !looksLikeToken(candidate)) continue;
      if (await keyWorks(candidate)) {
        showAdmin();
        await refresh();
        return;
      }
    }
    // Своя сессия есть, но роль не администраторская — это не повод молчать
    showGate(candidates[2] ? 'Этот кабинет не администраторский.' : '');
  } catch {
    showGate('Сервер не отвечает. Он запущен?');
  }
}

boot();


/* ---------- Квантовый кабинет одного человека ----------

   Сам редактор — общий модуль (views/cabinet-editor.js): тот же стоит в разделе администратора на
   устройстве участника (js/support.js). Здесь ему отдают адреса «своего» человека и блок записи
   файлов, который есть только на этой странице. */

async function openQuantum(person) {
  $('quantumFor').textContent = `${person.displayName} · ${person.email}`;
  const editor = createCabinetEditor({
    t, api,
    endpoints: {
      settings: `/api/admin/users/${person.id}/quantum/settings`,
      phrases: `/api/admin/users/${person.id}/quantum/phrases`
    },
    loadLibrary: async () => phrases,
    /* Тот же блок, что в «Содержании» и в «Настройке Реальностей». Ключ собран из человека, вида
       настройки и её имени: у каждой фазы и каждого дня недели свои файлы, и они не путаются между
       собой. Поля со ссылками остаются рядом: ссылка достаётся всем, файл — только этому
       устройству, и это разные возможности, а не замена одной другой. */
    extras: (kind, key) => mediaBox(`qs:${person.id}:${kind}:${key}`, {
      note: 'Запись и снимки сохраняются на этом устройстве. Ссылка выше достаётся всем — места под файлы на сервере пока нет.'
    }),
    onError: showError
  });
  $('quantumEditor').replaceChildren(editor.element);
  await withBusy(() => editor.load());
  $('quantumDialog').showModal();
}

$('closeQuantum').addEventListener('click', () => $('quantumDialog').close());

/* ---------- Настройки клиента: всё, что было в карточке ----------

   ПАРОЛЬ ПОКАЗАТЬ НЕЛЬЗЯ, И ЭТО НЕ НЕДОРАБОТКА. В базе лежит только его хэш —
   строка, из которой пароль не восстанавливается. Так сделано намеренно:
   утечка базы не даёт войти ни в один кабинет. Поэтому здесь видно не сам
   пароль, а его состояние — выданный администратором или уже сменённый
   человеком, — и кнопку выдать новый. Новый показывается один раз. */

let personOpen = null;

/* Фото профиля участницы в GSL Woman+ (владелец 13.11.2026: «администратор должен видеть фото участниц, и они
   должны открываться»). Сервер отдаёт его по /api/admin/users/:id/woman-avatar; нет фото — карточка скрыта.
   Нажатие — крупно, во весь экран (photoDialog). */
let womanPhotoUrl = null;

/* GSL (W+M)⁺ — две части одного приложения (владелец 13.11.2026). Фото и отчёты лежат в своей части: по полу
   человека — женская (/woman-…) или мужская (/men-…). Пол пустой — показываем женскую: все прежние участницы там. */
const partOf = person => (person.gender === 'male' ? 'men' : 'woman');

/* Пол в карточке: пусто, женщина, мужчина. Сменили — сервер (gsl/gender.js) сохраняет сразу, фото и отчёты
   карточки переключаются на нужную часть. */
function renderGender(person) {
  $('personGender').value = person.gender || '';
  const men = partOf(person) === 'men';
  $('personWomanPhotoTitle').textContent = t(men ? 'adm.menPhoto' : 'adm.womanPhoto');
  $('personReportsTitle').textContent = t(men ? 'adm.menRecords' : 'adm.womanRecords');
  $('personReportsHint').textContent = t(men ? 'adm.menRecordsHint' : 'adm.womanRecordsHint');
}

$('personGender').addEventListener('change', () => withBusy(async () => {
  const person = personOpen;
  if (!person) return;
  const { gender } = await api(`/api/admin/users/${person.id}/gender`, {
    method: 'POST', body: JSON.stringify({ gender: $('personGender').value || null })
  });
  person.gender = gender;
  renderGender(person);
  loadWomanPhoto(person);
  loadPeople();
}));

async function loadWomanPhoto(person) {
  $('personWomanCard').hidden = true;
  if (womanPhotoUrl) URL.revokeObjectURL(womanPhotoUrl);
  womanPhotoUrl = null;
  try {
    const res = await fetch(`${base}/api/admin/users/${person.id}/${partOf(person)}-avatar`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store'
    });
    if (!res.ok || personOpen !== person) return;
    womanPhotoUrl = URL.createObjectURL(await res.blob());
    $('personWomanImg').src = womanPhotoUrl;
    $('personWomanCard').hidden = false;
  } catch {
    // нет связи — карточки просто нет
  }
}

/* ОТЧЁТЫ УЧАСТНИЦЫ В GSL WOMAN+ (владелец 13.11.2026: «показывать администратору отчёты и фото к ним — согласие
   на обработку данных участницы дают в оферте при регистрации»). Записи дня — с сервера (/woman-entries, новые
   дни сверху), фото — по одному (/woman-photos/:pid), нажатие открывает крупно (photoDialog). */
const womanUrls = [];
const W_FIELDS = ['worked', 'man', 'reaction', 'happened', 'how'];

async function adminImage(path) {
  const res = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!res.ok) return null;
  const u = URL.createObjectURL(await res.blob());
  womanUrls.push(u);
  return u;
}

function showBig(u) {
  $('photoDialogImg').src = u;
  $('photoDialog').showModal();
}

function womanEntry(person, e) {
  const d = e.data || {};
  const head = [t('adm.wDay', { n: d.day ?? '—' }), t(`adm.wKind.${d.kind}`), t(`adm.wLevel.${d.level}`)].filter(x => x && !x.startsWith('adm.')).join(' · ');
  const when = d.createdAt ? fmtWhen(d.createdAt) : '';
  const photos = h('div', { class: 'woman-photos' });
  for (const pid of Array.isArray(d.photos) ? d.photos : []) {
    const btn = h('button', { type: 'button', class: 'woman-photo', 'aria-label': t('adm.wOpenPhoto') });
    btn.disabled = true;
    photos.append(btn);
    adminImage(`/api/admin/users/${person.id}/${partOf(person)}-photos/${encodeURIComponent(pid)}`).then(u => {
      if (!u) { btn.remove(); return; }
      btn.append(h('img', { src: u, alt: '' }));
      btn.disabled = false;
      btn.addEventListener('click', () => showBig(u));
    }).catch(() => btn.remove());
  }
  return h('article', { class: 'card woman-entry' },
    h('div', { class: 'woman-entry__head' }, h('strong', { text: head }), h('span', { class: 'muted', text: when })),
    ...W_FIELDS.filter(f => d[f]).map(f => h('p', { class: 'woman-entry__field' },
      // У мужчины «с кем» и «реакция» — о женщине
      h('span', { class: 'woman-entry__label', text: t(partOf(person) === 'men' && (f === 'man' || f === 'reaction') ? `adm.mField.${f}` : `adm.wField.${f}`) }),
      h('span', { text: d[f] }))),
    photos.childElementCount ? photos : null);
}

async function openWomanReports(person) {
  for (const u of womanUrls.splice(0)) URL.revokeObjectURL(u);
  $('womanFor').textContent = `${person.displayName} · ${person.email}`;
  $('womanDialogTitle').textContent = t(partOf(person) === 'men' ? 'adm.menRecords' : 'adm.womanRecords');
  $('womanList').replaceChildren(h('p', { class: 'muted', text: '…' }));
  $('womanDialog').showModal();
  try {
    const entries = await api(`/api/admin/users/${person.id}/${partOf(person)}-entries`);
    $('womanList').replaceChildren(...(entries.length
      ? entries.map(e => womanEntry(person, e))
      : [h('p', { class: 'muted', text: t('adm.wEmpty') })]));
  } catch {
    $('womanList').replaceChildren(h('p', { class: 'muted', text: t('adm.wFailed') }));
  }
}

$('personWomanReports').addEventListener('click', () => personOpen && openWomanReports(personOpen));

/* «ПАРА» И «СЕМЬЯ» GSL (W+M)⁺ (владелец 13.11.2026: «психолог видит, что люди пишут, — двигаются они или им это во
   вред»; люди подписывают соглашение). Только чтение: участники, переписка, общие цели, свои желания, мечты детей,
   отмеченные разговоры. Сервер — /api/admin/users/:id/circles (planner/server/src/circles/). */
function circleBlock(c) {
  const name = id => c.members.find(m => m.id === id)?.name || '—';
  const by = kind => c.items.filter(i => i.kind === kind);
  const section = (title, rows) => rows.length
    ? [h('h4', { class: 'mt10', text: `${title} · ${rows.length}` }), ...rows]
    : [];
  const msgs = by('msg').sort((a, b) => (a.data?.at || '').localeCompare(b.data?.at || '')).slice(-100)
    .map(m => h('p', { class: 'woman-entry__field' },
      h('span', { class: 'woman-entry__label', text: `${name(m.author)} · ${fmtWhen(m.data?.at || m.updatedAt)}` }),
      h('span', { text: [m.data?.signal ? `[${t(`adm.cSignal.${m.data.signal}`)}]` : '', m.data?.text || ''].filter(Boolean).join(' ') })));
  const goals = by('goal').map(g => {
    const d = g.data || {};
    const steps = Array.isArray(d.steps) ? d.steps : [];
    const done = steps.filter(s => s.done).reduce((a, s) => a + (s.weight || 0), 0);
    const line = d.type === 'counter' ? `${t('adm.cCounter')} · ${d.target}` : `${done}% · ${steps.map(s => `${s.done ? '✓' : '○'} ${s.text} (${s.weight}%)`).join(', ')}`;
    return h('p', { class: 'woman-entry__field' }, h('span', { class: 'woman-entry__label', text: d.title || '—' }), h('span', { text: line }));
  });
  const wishes = by('wish').map(w => h('p', { class: 'woman-entry__field' },
    h('span', { class: 'woman-entry__label', text: name(w.author) }), h('span', { text: w.data?.text || '' })));
  const dreams = by('dream').map(d => h('p', { class: 'woman-entry__field' },
    h('span', { class: 'woman-entry__label', text: name(d.data?.child) }), h('span', { text: `${d.data?.done ? '✓ ' : ''}${d.data?.text || ''}` })));
  const talks = by('talk').map(x => h('p', { class: 'woman-entry__field' },
    h('span', { class: 'woman-entry__label', text: x.data?.week || '' }), h('span', { text: name(x.author) })));
  return h('article', { class: 'card woman-entry' },
    h('div', { class: 'woman-entry__head' },
      h('strong', { text: t(c.kind === 'pair' ? 'adm.cPair' : 'adm.cFamily') }),
      h('span', { class: 'muted', text: c.members.map(m => m.name).join(', ') })),
    ...section(t('adm.cMsg'), msgs), ...section(t('adm.cGoals'), goals), ...section(t('adm.cWishes'), wishes),
    ...section(t('adm.cDreams'), dreams), ...section(t('adm.cTalks'), talks));
}

async function openCircles(person) {
  $('womanFor').textContent = `${person.displayName} · ${person.email}`;
  $('womanDialogTitle').textContent = t('adm.circles');
  $('womanList').replaceChildren(h('p', { class: 'muted', text: '…' }));
  $('womanDialog').showModal();
  try {
    const list = await api(`/api/admin/users/${person.id}/circles`);
    $('womanList').replaceChildren(...(list.length ? list.map(circleBlock) : [h('p', { class: 'muted', text: t('adm.circlesEmpty') })]));
  } catch {
    $('womanList').replaceChildren(h('p', { class: 'muted', text: t('adm.wFailed') }));
  }
}

$('personCircles').addEventListener('click', () => personOpen && openCircles(personOpen));
$('womanBack').addEventListener('click', () => $('womanDialog').close());
$('womanClose').addEventListener('click', () => $('womanDialog').close());

/* Фото профиля «Кванта» крупно: большая копия с сервера (миграция 023); пока её нет — кружок из списка. */
async function openAvatarBig(person) {
  showBig(person.avatar);
  try {
    const { avatar } = await api(`/api/admin/users/${person.id}/avatar`);
    if (avatar && $('photoDialog').open) $('photoDialogImg').src = avatar;
  } catch {
    // сервер не ответил — остаётся кружок
  }
}

$('personWomanPhoto').addEventListener('click', () => {
  if (!womanPhotoUrl) return;
  $('photoDialogImg').src = womanPhotoUrl;
  $('photoDialog').showModal();
});
$('photoDialogClose').addEventListener('click', () => $('photoDialog').close());
$('photoDialog').addEventListener('click', e => { if (e.target === $('photoDialog')) $('photoDialog').close(); });

function openPerson(person) {
  personOpen = person;
  renderGender(person);
  loadWomanPhoto(person);
  $('personFor').textContent = `${person.displayName} · ${person.email}`;

  $('personPasswordState').textContent = person.passwordChangedAt
    ? t('adm.passwordOwn')
    : t('adm.passwordIssuedStill');

  renderApps(person);
  renderLocks(person).catch(() => { $('personLocksState').textContent = 'Замки не загрузились — проверьте связь.'; });

  const blocked = person.status === 'blocked';
  $('personStatusState').textContent = blocked ? t('adm.isBlocked') : t('adm.isActive');
  $('personBlock').textContent = blocked ? t('adm.unblock') : t('adm.block');
  $('personBlock').classList.toggle('danger', !blocked);

  $('personDialog').showModal();
}

$('personNewPassword').addEventListener('click', () => withBusy(async () => {
  const result = await api(`/api/admin/users/${personOpen.id}/reset-password`, { method: 'POST' });
  showPassword(result.password, `${result.displayName} · ${result.email}`);
  $('personPasswordState').textContent = t('adm.passwordIssuedStill');
}));

$('personBlock').addEventListener('click', () => withBusy(async () => {
  const blocked = personOpen.status === 'blocked';
  await api(`/api/admin/users/${personOpen.id}/${blocked ? 'unblock' : 'block'}`, { method: 'POST' });
  $('personDialog').close();
  await loadPeople();
}));

$('personBack').addEventListener('click', () => $('personDialog').close());
$('personClose').addEventListener('click', () => $('personDialog').close());
