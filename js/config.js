/* Запрос мимо браузерных ограничений: в установленном приложении обычный
   fetch до сервера не доходит — см. core/net.js. */
import { request } from './core/net.js';

const PRODUCTION_API = 'https://game.coreviaflow.com/genesisystem';

/* ПОЧЕМУ СМОТРИМ НА ПРОТОКОЛ, А НЕ ТОЛЬКО НА ИМЯ УЗЛА.

   Собранное приложение открывает страницу по адресу https://localhost:
   файлы лежат внутри APK, но для браузера внутри приложения это localhost.
   Имя узла там ровно такое же, как у сервера разработки на компьютере.
   Если различать только по имени, приложение на телефоне пойдёт искать
   сервер разработки на самом телефоне, не найдёт — и останется без входа
   и без синхронизации.

   Различаем по протоколу: сервер разработки отдаёт http, Capacitor — https.
   И отдельно спрашиваем сам Capacitor, раз он есть: две независимые
   проверки надёжнее одной. */
const nativeApp = typeof window !== 'undefined'
  && window.Capacitor
  && typeof window.Capacitor.isNativePlatform === 'function'
  && window.Capacitor.isNativePlatform();

const localDev = !nativeApp
  && location.protocol === 'http:'
  && ['localhost', '127.0.0.1'].includes(location.hostname);

export const API_BASE = localDev ? 'http://localhost:8580' : PRODUCTION_API;

export async function serverAlive(timeoutMs = 7000) {
  if (!API_BASE) return false;
  /* Спрашиваем тем же способом, каким потом будем работать. Иначе
     выходит нелепость: приложение решает, что сервер мёртв, браузерной
     проверкой — и прячет вход, хотя родным запросом сервер прекрасно
     отвечает. Именно так и было: вход не показывался при живом сервере.
     Срок увеличен до семи секунд: мобильная сеть бывает медленной, а
     ценой ошибки здесь становится спрятанный экран входа. */
  /* СРОК ДЕРЖИТ САМА ПРОВЕРКА (выкладка 261). По ней запуск решает, что показать, и до ответа экран чёрный.
     В приложении запрос идёт сетью телефона (CapacitorHttp), и timeoutMs там — только connectTimeout и
     readTimeout: поиск адреса сервера (DNS) ими не ограничен, а соединение ждётся заново для каждого адреса.
     Телефон, разбуженный звонком, ещё без рабочей связи — «3 секунды» висели дольше 20, вместо коридора был
     «Запуск затянулся» (владелец 29.11.2026). Не ответил за срок — сервера сейчас нет; придёт связь —
     ждатьСервер (app.js) подключит его сам. Замок — test/zapusk-bez-svyazi.test.js. */
  const ответ = request(`${API_BASE}/api/version`, { cache: 'no-store', timeoutMs })
    .then(res => res.ok, () => false);
  let таймер;
  const срок = new Promise(готово => { таймер = setTimeout(() => готово(false), timeoutMs); });
  try {
    return await Promise.race([ответ, срок]);
  } finally {
    clearTimeout(таймер);
  }
}
