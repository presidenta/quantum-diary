/* УСЛОВИЯ ДОСТУПА — окно с четырьмя пакетами (владелец 16.11.2026). Строка в меню — в главном меню игры (II франшиза,
   «Условия доступа» → #terms), в меню «Кванта» её нет (владелец 19.12.2026).

   Ознакомительно, как реклама: человек сам видит пакеты и цены, выбирает и говорит администратору, на каких
   условиях хочет доступ. Выбора и оплаты в приложении нет — доступ открывает администратор вручную (галочки
   и срок в карточке человека, server/src/access/). Тексты на трёх языках — ./texts.js.

   Из app.js: openTerms() — по #terms из кабинета игры. */

import { state } from '../../store.js';
import { textsFor } from './texts.js';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'onclick') node.onclick = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter(c => c !== null && c !== undefined && c !== false));
  return node;
}

function backIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M15 5l-7 7 7 7');
  svg.append(path);
  return svg;
}

function packageCard(t, p, i) {
  return el('article', { class: `terms-card${p.star ? ' terms-card--star' : ''}` },
    el('h3', { class: 'terms-name' },
      el('span', { class: 'terms-num', text: `${i + 1}.` }),
      el('span', { text: p.name }),
      p.star ? el('span', { class: 'terms-star', 'aria-hidden': 'true', text: '★' }) : null),
    el('p', { class: 'terms-lead', text: p.lead }),
    el('div', { class: 'terms-price' },
      el('p', { class: 'terms-old' }, `${t.full} `, el('s', { text: p.old })),
      el('p', { class: 'terms-now' }, el('b', { text: t.today }), el('span', { class: 'terms-sum', text: p.price })),
      el('p', { class: 'terms-note', text: p.priceNote })),
    el('p', { class: 'terms-seats' }, `${t.availability} `, el('b', { text: `🔒 ${p.seats}` })),
    el('p', { class: 'terms-includes', text: t.includes }),
    el('ul', { class: 'terms-list' }, ...p.items.map(item => el('li', { text: item }))),
    el('p', { class: 'terms-total', text: `📊 ${p.total}` }));
}

function dialog() {
  let d = document.getElementById('termsDialog');
  if (!d) {
    d = el('dialog', { id: 'termsDialog', class: 'terms-dialog' });
    // Нажатие мимо окна (по затемнению) — закрыть
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    document.body.append(d);
  }
  return d;
}

/** Открыть окно «Условия доступа» на языке «Кванта». */
export function openTerms() {
  const t = textsFor(state.language);
  const d = dialog();
  const back = el('button', { type: 'button', class: 'icon-btn plain back-btn', 'aria-label': t.back, onclick: () => d.close() }, backIcon());
  d.replaceChildren(el('div', { class: 'sheet terms-sheet' },
    el('div', { class: 'sheet-head' }, back, el('h2', { text: t.title })),
    el('p', { class: 'terms-intro', text: t.intro }),
    ...t.packages.map((p, i) => packageCard(t, p, i))));
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
