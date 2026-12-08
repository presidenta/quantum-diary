import { h } from '../store.js';

/* НОВОСТИ GSL — РАЗДЕЛ АДМИНИСТРАТОРА (README.md; сервер gsl/news/). Владелец 08.12.2026: «администратор пишет новости
   у себя в админ-кабинете — для всех: анонсы тренингов, встреч; фото, видео».

   Стыковка в admin.js — одна строка: initNews({ api, sendBytes, withBusy, base, t }) и вкладка «Новости» в admin.html.
   api — запросы администратора с JSON; sendBytes(path, bytes) — кусок файла сырыми байтами (POST: PUT браузеру сервер
   не разрешает); t — словарь админки (надписи news.* на русском, украинском и английском, core/i18n.js).

   Фото пережимается здесь же до одного куска сервера (JPEG, до 1600 точек, до 768 КБ); видео идёт кусками по 768 КБ
   с повтором каждого куска: перед сервером nginx хоста режет запрос больше 1 МБ. */

const $ = (id) => document.getElementById(id);
const MAX_SIDE = 1600;
const MAX_VIDEO = 100 * 1024 * 1024;
const MAX_FILES = 10;
const TRIES = 4;
const t = (key, values) => deps.t(key, values);

let deps = null;
let files = []; // { kind, file, url, blob?, w?, h?, state: 'wait' | 'up' | 'done' | 'fail', id?, pct }

const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.ceil(n / 1024)} КБ`);

/** Фото → JPEG до MAX_SIDE точек и до limit байт (качество снижается шагами). */
async function shrinkPhoto(file, limit) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bmp) throw new Error(t('news.photoBad'));
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  let w = Math.round(bmp.width * k);
  let hgt = Math.round(bmp.height * k);
  for (let side = 0; side < 4; side++) {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = hgt;
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, hgt);
    for (const q of [0.86, 0.78, 0.7, 0.6, 0.5]) {
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= limit) return { blob, w, h: hgt };
    }
    w = Math.round(w * 0.8); hgt = Math.round(hgt * 0.8);
  }
  throw new Error(t('news.photoBig'));
}

/** Размер видео — для правильной рамки в приложении. */
const videoSize = (url) => new Promise((resolve) => {
  const v = document.createElement('video');
  v.preload = 'metadata';
  v.onloadedmetadata = () => resolve({ w: v.videoWidth || 0, h: v.videoHeight || 0 });
  v.onerror = () => resolve({ w: 0, h: 0 });
  v.src = url;
});

/** Загрузить один файл: заготовка → куски (каждый с повтором) → готово. Возвращает id. */
async function upload(item, onPct) {
  const blob = item.blob || item.file;
  const mime = item.kind === 'photo' ? 'image/jpeg' : (item.file.type || 'video/mp4');
  const { id, part, parts } = await deps.api('/api/admin/gsl/news/media', {
    method: 'POST', body: JSON.stringify({ kind: item.kind, mime, size: blob.size, w: item.w || 0, h: item.h || 0 }),
  });
  for (let n = 0; n < parts; n++) {
    const bytes = await blob.slice(n * part, (n + 1) * part).arrayBuffer();
    for (let attempt = 1; ; attempt++) {
      try { await deps.sendBytes(`/api/admin/gsl/news/media/${id}/part/${n}`, bytes); break; } catch (e) {
        if (attempt >= TRIES) throw e;
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
    onPct(Math.round(((n + 1) / parts) * 100));
  }
  await deps.api(`/api/admin/gsl/news/media/${id}/done`, { method: 'POST', body: '{}' });
  return id;
}

function paintFiles() {
  $('newsFiles').replaceChildren(...files.map((f, i) => h('li', { class: 'news-file' },
    f.kind === 'photo' ? h('img', { src: f.url, alt: '' }) : h('video', { src: f.url, muted: true, preload: 'metadata' }),
    h('span', { class: 'news-file__meta', text: `${t(f.kind === 'photo' ? 'news.photo' : 'news.video')} · ${kb((f.blob || f.file).size)}${f.state === 'up' ? ` · ${t('news.uploading', { pct: f.pct })}` : f.state === 'done' ? ` · ${t('news.uploaded')}` : f.state === 'fail' ? ` · ${t('news.failed')}` : ''}` }),
    h('button', { type: 'button', class: 'remove', text: '×', 'aria-label': t('news.removeFile'), onclick: () => { URL.revokeObjectURL(f.url); files.splice(i, 1); paintFiles(); } }))));
}

async function addFiles(list) {
  for (const file of list) {
    if (files.length >= MAX_FILES) { say(t('news.tooMany', { n: MAX_FILES })); break; }
    const url = URL.createObjectURL(file);
    if (file.type.startsWith('image/')) {
      try {
        const { blob, w, h: hgt } = await shrinkPhoto(file, 768 * 1024);
        files.push({ kind: 'photo', file, blob, w, h: hgt, url, state: 'wait', pct: 0 });
      } catch (e) { URL.revokeObjectURL(url); say(e.message); }
    } else if (file.type.startsWith('video/')) {
      if (file.size > MAX_VIDEO) { URL.revokeObjectURL(url); say(t('news.tooBig', { name: file.name })); continue; }
      const { w, h: hgt } = await videoSize(url);
      files.push({ kind: 'video', file, w, h: hgt, url, state: 'wait', pct: 0 });
    } else { URL.revokeObjectURL(url); say(t('news.notMedia', { name: file.name })); }
  }
  paintFiles();
}

const say = (text) => { $('newsDone').textContent = text; };

async function publish(e) {
  e.preventDefault();
  const f = e.target.elements;
  const title = f.title.value.trim();
  const body = f.body.value.trim();
  if (!title && !body && !files.length) { say(t('news.empty')); return; }
  const btn = $('newsPublish');
  btn.disabled = true;
  try {
    const ids = [];
    for (const item of files) {
      if (item.state === 'done') { ids.push(item.id); continue; }
      item.state = 'up'; item.pct = 0; paintFiles();
      try {
        item.id = await upload(item, (pct) => { item.pct = pct; paintFiles(); });
        item.state = 'done';
      } catch (err) {
        item.state = 'fail'; paintFiles();
        say(t('news.fileFail', { err: err.message }));
        return;
      }
      ids.push(item.id);
      paintFiles();
    }
    await deps.api('/api/admin/gsl/news', {
      method: 'POST',
      body: JSON.stringify({ audience: f.audience.value, title, body, link: f.link.value.trim() || null, media: ids }),
    });
    files.forEach((x) => URL.revokeObjectURL(x.url));
    files = [];
    e.target.reset();
    paintFiles();
    say(t('news.done', { to: t(`news.${f.audience.value}`).toLowerCase() }));
    await loadNews();
  } catch (err) {
    say(t('news.fail', { err: err.message }));
  } finally {
    btn.disabled = false;
  }
}

function newsRow(n, base) {
  const when = new Intl.DateTimeFormat(document.documentElement.lang || 'ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(n.at));
  return h('li', { class: 'news-row' },
    h('p', { class: 'muted m0', text: `${when} · ${t(`news.${n.audience}`)}` }),
    n.title ? h('h3', { class: 'news-row__title', text: n.title }) : null,
    n.body ? h('p', { class: 'news-row__body', text: n.body }) : null,
    n.link ? h('a', { href: n.link, target: '_blank', rel: 'noopener', text: n.link }) : null,
    n.media.length ? h('div', { class: 'news-row__media' }, ...n.media.map((m) => (m.kind === 'photo'
      ? h('img', { src: `${base}/api/gsl/news/media/${m.id}`, alt: '', loading: 'lazy' })
      : h('video', { src: `${base}/api/gsl/news/media/${m.id}`, controls: true, preload: 'metadata' })))) : null,
    h('button', {
      type: 'button', class: 'btn danger mt10', text: t('news.remove'),
      onclick: () => {
        if (!confirm(t('news.removeAsk', { title: n.title ? ` «${n.title}»` : '' }))) return;
        deps.withBusy(async () => {
          await deps.api(`/api/admin/gsl/news/${n.id}/remove`, { method: 'POST', body: '{}' });
          await loadNews();
        });
      },
    }));
}

export async function loadNews() {
  const list = await deps.api('/api/admin/gsl/news');
  $('newsCount').textContent = String(list.length);
  $('newsList').replaceChildren(...(list.length ? list.map((n) => newsRow(n, deps.base)) : [h('li', { class: 'empty', text: t('news.none') })]));
}

/** Подключить раздел: { api, sendBytes, withBusy, base, t } — base — адрес сервера для фото и видео, t — словарь. */
export function initNews(d) {
  deps = d;
  $('newsForm').addEventListener('submit', publish);
  $('newsPick').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
}
