/* СПИСОК ЛЮДЕЙ СТРАНИЦАМИ (владелец 31.12.2026: при тысячах людей список целиком, с фото, открывался бы минутами).
   Приходит по 40 человек, новые — первыми; «Показать ещё» добавляет следующих; поиск — по имени, почте, телефону или номеру
   кабинета, на сервере. Фото едут отдельно и только у тех, кого видно на экране.

   Из admin.js: createPeoplePages({ api, render, lang }) → { load(status), face(person, el, open) }. */

const PAGE = 40;
const TEXTS = {
  ru: { search: 'Найти: имя, почта, телефон, № кабинета', more: 'Показать ещё', empty: 'Пусто', none: 'Никого не нашлось' },
  uk: { search: 'Знайти: ім’я, пошта, телефон, № кабінету', more: 'Показати ще', empty: 'Порожньо', none: 'Нікого не знайдено' },
  en: { search: 'Find: name, email, phone, account no.', more: 'Show more', empty: 'Empty', none: 'Nobody found' }
};

const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);

export function createPeoplePages({ api, render, lang }) {
  const list = document.getElementById('peopleList');
  const count = document.getElementById('adminCount');
  const text = () => TEXTS[lang()] || TEXTS.ru;
  const field = make('input', { type: 'search', className: 'people-search', autocomplete: 'off' });
  const more = make('button', { type: 'button', className: 'btn wide mt10', hidden: true });
  list.before(field);
  list.after(more);

  let status = 'pending';
  let shown = 0;
  let turn = 0; // ответ на прежний запрос, пришедший позже нового, не рисуем

  const photos = new Map(); // id → фото: список перерисовывается после каждой правки, второй раз не качаем
  const seen = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    seen.unobserve(e.target);
    e.target.loadPhoto();
  }), { rootMargin: '200px' }) : null;

  /** Фото в кружок карточки: сразу, если уже есть, иначе — когда карточка показалась на экране. */
  function face(person, el) {
    const put = (src) => { if (src) { person.avatar = src; el.replaceChildren(make('img', { src, alt: '' })); } };
    if (photos.has(person.id)) { put(photos.get(person.id)); return; }
    el.loadPhoto = async () => {
      try {
        const { avatar } = await api(`/api/admin/users/${person.id}/avatar?small=true`);
        photos.set(person.id, avatar);
        put(avatar);
      } catch { /* сервер не ответил — остаётся буква */ }
    };
    if (seen) seen.observe(el); else el.loadPhoto();
  }

  async function page(offset, limit) {
    const q = field.value.trim();
    const res = await api(`/api/admin/registrations?status=${status}&limit=${limit}&offset=${offset}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
    // Прежний сервер отдаёт всё сразу массивом
    return Array.isArray(res) ? { people: res.slice(offset), total: res.length } : res;
  }

  async function show(want, add) {
    const mine = ++turn;
    const people = [];
    let total = 0;
    const from = add ? shown : 0;
    do {
      const part = await page(from + people.length, Math.min(100, want - people.length));
      if (mine !== turn) return;
      total = part.total;
      people.push(...part.people);
      if (!part.people.length) break;
    } while (people.length < want && from + people.length < total);
    shown = from + people.length;
    count.textContent = String(total);
    const rows = people.map(render);
    if (add) list.append(...rows);
    else list.replaceChildren(...(rows.length ? rows : [make('li', { className: 'empty', textContent: field.value.trim() ? text().none : text().empty })]));
    more.hidden = shown >= total;
    more.textContent = `${text().more} · ${total - shown}`;
    field.placeholder = text().search;
    field.setAttribute('aria-label', text().search);
  }

  /** Список заново: вкладка сменилась — с начала; правка карточки — столько же людей, сколько было показано. */
  function load(next) {
    if (next !== status) { status = next; shown = 0; }
    return show(Math.max(PAGE, shown), false);
  }

  let timer = null;
  field.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { shown = 0; load(status).catch(() => {}); }, 300);
  });
  more.addEventListener('click', async () => {
    more.disabled = true;
    await show(PAGE, true).catch(() => {});
    more.disabled = false;
  });

  return { load, face };
}
