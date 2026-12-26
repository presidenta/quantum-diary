import { API_BASE } from '../config.js';
import { request } from '../core/net.js';
import { getMeta } from '../db.js';

/* «В ГЛАВНОЕ МЕНЮ» — один образец во всех приложениях: «Квант», GSL, GoldenFit (владелец 19.12.2026: «везде по
   одному образцу… под фотографией и номером кабинета — кнопка, которая возвращает в главное меню»).
   Фото, «Имя • № N» и под ними золотая строка «← В главное меню» с мягкой подсветкой; нажатие в любом месте блока —
   главный кабинет игры уже вошедшим: одноразовый пропуск (POST /api/game/pass) кабинет меняет на свой вход
   (игра: web/cabinet/from-app/). Пропуска нет (кабинет не связан с игрой, нет сети) — кабинет как есть.
   Где открывается: в браузере — в этом же окне (выход в главное меню); установленное приложение (Android) отдаёт
   адрес своему мосту, настольный «Квант» — браузеру компьютера (как GSL и GoldenFit, views/woman/). */

export const MAIN_CABINET = 'https://game.coreviaflow.com/cabinet/';

function nativeBridge() {
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins) return null;
  if (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform()) return null;
  return cap.Plugins.QuantumAlarm || null;
}

async function passCode(getToken) {
  const token = await getToken();
  if (!API_BASE || !token) return null;
  try {
    const res = await request(`${API_BASE}/api/game/pass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{}'
    });
    if (!res.ok) return null;
    return (await res.json())?.code || null;
  } catch {
    return null;
  }
}

/** getToken — чей вход менять на пропуск: у кабинета администратора он свой (admin.js). */
export async function toMainMenu(e, getToken = () => getMeta('token')) {
  e?.preventDefault();
  const link = e?.currentTarget;
  link?.classList.add('is-going'); // подсветка держится, пока берём пропуск; вернулись «назад» — гаснет
  addEventListener('pageshow', () => link?.classList.remove('is-going'), { once: true });
  const code = await passCode(getToken);
  const url = code ? `${MAIN_CABINET}#pass=${encodeURIComponent(code)}` : MAIN_CABINET;
  const native = nativeBridge();
  if (native) {
    try { await native.openSport({ url }); return; } catch { /* старая сборка — ниже, как в браузере */ }
  }
  if (navigator.userAgent.includes('KvantDesktop/')) { window.open(url, '_blank', 'noopener'); return; }
  location.href = url;
}

/** Номер кабинета в образце: «• № 888». */
export const cabinetMark = (no) => (no ? `• № ${Number(no)}` : '');

/** Блоки с классом main-who (меню, профиль, экран входа) ведут в главное меню. */
export function initMainMenu(getToken) {
  for (const a of document.querySelectorAll('a.main-who')) {
    a.href = MAIN_CABINET;
    a.addEventListener('click', e => toMainMenu(e, getToken));
  }
}
