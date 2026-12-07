/* ПЛАН ФАЗ НА ТЕЛЕФОНЕ: хранение (правила — core/slot-plan.js).

   Сервер — хозяин плана (quantum_slot_plan). Телефон держит его копию, чтобы закрытое приложение
   знало, сколько моментов в фазе звонит, и не ставило на завтра все девять.

   Откуда копия обновляется, по убыванию надёжности:
     1. ответ сервера — вместе с днём и на «выключить момент» (slotPlan): это сам план;
     2. настоящий серверный день, когда сервер плана ещё не присылает (старая выкладка сервера);
     3. сохранённый день из памяти телефона — только если копии нет вовсе.
   День, посчитанный на месте, плана не даёт: он сам строится по нему.

   Копия привязана к человеку: на одном телефоне могут побывать двое, и чужой план чужому не нужен. */

import { getMeta, setMeta } from './db.js';
import { normalizeSlotPlan, sameSlotPlan, slotPlanFromDay } from './core/slot-plan.js';

const KEY = 'quantum_slot_plan';

async function whoAmI() {
  try { return String((await getMeta('userId')) || ''); } catch { return ''; }
}

/**
 * Сохранённый план этого человека или null, если его ещё не знаем (тогда считаются все три).
 * Хранилище недоступно — тоже null: молчание лучше выдуманного числа.
 */
export async function loadSlotPlan() {
  try {
    const saved = await getMeta(KEY);
    if (!saved || typeof saved !== 'object' || !saved.plan) return null;
    if (String(saved.person || '') !== await whoAmI()) return null;
    return normalizeSlotPlan(saved.plan);
  } catch {
    return null;
  }
}

/**
 * Запомнить план. Тот же план повторно не пишется: день грузят часто, и запись в хранилище
 * на каждый вызов была бы лишней работой.
 *
 * @returns {Promise<boolean>} изменился ли сохранённый план
 */
export async function saveSlotPlan(plan) {
  try {
    const next = normalizeSlotPlan(plan);
    const now = await loadSlotPlan();
    if (now && sameSlotPlan(now, next)) return false;
    await setMeta(KEY, { person: await whoAmI(), plan: next });
    return true;
  } catch {
    return false;
  }
}

/**
 * Принять план из ответа сервера или с настоящего дня — в порядке надёжности (см. шапку).
 *
 * @param {object|null} fromServer поле slotPlan из ответа сервера, если оно было
 * @param {object|null} day        день, с которого можно прочесть план, если сервер плана не прислал
 * @returns {Promise<boolean>} изменился ли сохранённый план
 */
export async function rememberSlotPlan(fromServer, day = null) {
  if (fromServer && typeof fromServer === 'object') return saveSlotPlan(fromServer);
  const derived = slotPlanFromDay(day);
  return derived ? saveSlotPlan(derived) : false;
}

/** Сохранённый день из памяти даёт план только тогда, когда своей копии ещё нет. */
export async function rememberSlotPlanIfUnknown(day) {
  if (await loadSlotPlan()) return false;
  const derived = slotPlanFromDay(day);
  return derived ? saveSlotPlan(derived) : false;
}
