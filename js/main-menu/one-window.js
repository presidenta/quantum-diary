/* ОДНО ОКНО — «Квант» открыт внутри Telegram (владелец 26.12.2026: «открывать их в том же окне, а назад возвращаться
   кнопкой «В главное меню»»). Новых окон у Telegram нет: на iPhone пустая вкладка не открывается вовсе. Поэтому GSL и
   GoldenFit открываются здесь же.

   Сам «Квант» понять, что он в Telegram, не может: свой признак Telegram даёт только сайту игры. Поэтому об этом
   говорит кабинет игры — открывает «Квант» с ?tg=1 (игра: web/cabinet/kvant-menu/place.js). Метка живёт до закрытия
   окна; в обычном браузере, в приложении и на компьютере её нет — там всё как было. */

const KEY = 'kvant_one_window';

try {
  if (new URLSearchParams(location.search).get('tg') === '1') sessionStorage.setItem(KEY, '1');
} catch { /* хранилище закрыто — откроем по-старому, новой вкладкой */ }

export function oneWindow() {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
