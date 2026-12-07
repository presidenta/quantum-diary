/* ПЛАН ФАЗ: СКОЛЬКО МОМЕНТОВ В КАЖДОЙ ФАЗЕ ЗВОНИТ.

   Человек гасит лишние времена крестиком, и сервер запоминает: завтра в этой фазе звонков будет
   столько, сколько он оставил (server/src/quantum.js, quantum_slot_plan). Окон при этом всегда
   девять, по три в фазе: сверх плана они приходят погашенными, перечёркнутыми, с плюсиком. Гасятся
   последние по часам, звонят первые.

   ЗАЧЕМ ЭТО ТЕЛЕФОНУ. Закрытое приложение не может спросить сервер, а будильники на завтра ставит
   заранее — по заготовке дня (provisionalDay) и по дню, посчитанному на месте (localDay). Заготовка
   про план не знала и строила все девять: человек оставлял себе три, а звонило девять, весь день
   (владелец, 06.12.2026: «я отключил плашки, а они всё равно звонят»). Теперь план хранится на
   телефоне (slot-plan-store.js), приходит с сервера вместе с днём и в ответе на «выключить момент»,
   и заготовка гасит ровно те моменты, что погасил бы сервер.

   Здесь — только чистые правила, без браузера и хранилища: их проверяют тесты. */

export const SLOTS = ['morning', 'day', 'evening'];

/** Сколько моментов в фазе, пока человек ничего не гасил. Совпадает с PER_WINDOW (core/quantum.js) и сервером. */
export const SLOT_MAX = 3;

/**
 * План фаз в одном виде: целое от 0 до 3 на каждую из трёх фаз.
 *
 * Негодное или отсутствующее значение — три, то есть «как задумано»: испорченная запись не вправе
 * молча выключить фазу (то же правило, что у сервера, countFor).
 */
export function normalizeSlotPlan(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(SLOTS.map(slot => {
    const n = src[slot];
    return [slot, Number.isInteger(n) ? Math.min(Math.max(n, 0), SLOT_MAX) : SLOT_MAX];
  }));
}

/** Одинаковы ли два плана. */
export function sameSlotPlan(a, b) {
  const x = normalizeSlotPlan(a);
  const y = normalizeSlotPlan(b);
  return SLOTS.every(slot => x[slot] === y[slot]);
}

/**
 * План, который читается с настоящего дня: сколько в каждой фазе осталось невыключенных.
 *
 * Нужен, пока сервер не присылает план сам (старая выкладка сервера) и когда человек только что
 * погасил время и ответа ещё нет. Правило то же, что на сервере: «что видно на экране, то и в базе».
 *
 * Дня, посчитанного на телефоне (offline), и пустого дня — не настоящие: из них плана не прочесть,
 * вернётся null. Фаза без единого окна тоже не считается: «нет окон» — не то же, что «погашены все».
 *
 * @returns {object|null} план или null
 */
export function slotPlanFromDay(day) {
  if (!day || day.offline || !Array.isArray(day.moments) || day.moments.length === 0) return null;

  return Object.fromEntries(SLOTS.map(slot => {
    const svoi = day.moments.filter(m => m.slot === slot);
    return [slot, svoi.length === 0 ? SLOT_MAX : svoi.filter(m => !m.offAt).length];
  }));
}

/**
 * Погасить моменты сверх плана — так же, как это делает сервер при создании дня: в каждой фазе
 * звонят первые, погашены последние. Порядок — как в списке; он обязан идти по возрастанию часов
 * внутри фазы (так строят и заготовку, и день на месте).
 *
 * План не задан (null) — ничего не гасится: прежнее поведение, «все девять».
 *
 * @param {Array} moments моменты одного дня
 * @param {object|null} plan план фаз
 * @param {string} offMark что записать в offAt погашенному (любая непустая строка)
 * @returns {Array} новый список; исходные объекты не меняются
 */
export function applySlotPlan(moments, plan, offMark) {
  if (!plan) return moments;

  const keep = normalizeSlotPlan(plan);
  const seen = {};
  return moments.map(m => {
    const index = seen[m.slot] = (seen[m.slot] ?? -1) + 1;
    const limit = keep[m.slot];
    return limit !== undefined && index >= limit ? { ...m, offAt: offMark } : m;
  });
}

/** Метка «погашено планом»: дата дня в виде ISO — отличима от настоящего времени нажатия и всегда одна и та же. */
export const planOffMark = dateKey => `${dateKey}T00:00:00.000Z`;
