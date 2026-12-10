const el = id => document.getElementById(id);
function node(tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}
function table(container, headers, rows) {
  const view = document.createElement('table');
  const heading = view.createTHead().insertRow();
  for (const header of headers) {
    const cell = node('th', header);
    cell.scope = 'col';
    heading.append(cell);
  }
  const body = view.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) {
      const cell = row.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value;
    }
  }
  container.replaceChildren(view);
}
function linkButton(label, action) {
  const button = node('button', label, 'link');
  button.onclick = action;
  return button;
}
function setOptions(select, options, placeholder, desired = select.value) {
  const entries = placeholder ? [['', placeholder], ...options] : options;
  select.replaceChildren(...entries.map(([value, name]) => new Option(name, value)));
  if (entries.some(([value]) => value === desired)) select.value = desired;
}
if (trainingSummary) {
  const total = trainingSummary.reduce((n, source) => n + source.train, 0);
  el('trainingDescription').textContent = 'Для обучения использовано ' + countFormat.format(total) +
    ' отзывов из трёх источников. В каждой строке предыдущая и новая версии проверены на одной и той же выборке.';
  table(el('metrics'), ['Источник', 'Обучение', 'Проверка', 'Macro-F1 раньше', 'Macro-F1 сейчас'],
    trainingSummary.map(source => [source.name, countFormat.format(source.train), countFormat.format(source.test),
      source.prior.macro.toFixed(3), source.current.macro.toFixed(3)]));
  const clothing = trainingSummary[0];
  const recall = result => share(result.matrix[2][2], sum(result.matrix[2]));
  el('negativeRecall').textContent = 'Доля найденных отрицательных отзывов на RuReviews. Раньше ' +
    recall(clothing.prior) + ', сейчас ' + recall(clothing.current) + '.';
  el('negativeRecall').hidden = false;
} else {
  el('trainingDescription').textContent = 'Модель обучена на 18 000 отзывах из RuReviews. Для проверки оставили 3 000 отзывов.';
  table(el('metrics'), ['Метод', 'Macro-F1'], [
    ['Словарный метод', baseReport.macro.toFixed(3)],
    ['Логистическая регрессия с правилом для смешанных отзывов', report.macro.toFixed(3)]
  ]);
}
table(el('matrix'), ['Разметка / прогноз', ...classes], report.matrix.map((row, i) => [classes[i], ...row]));
if (typeof englishModel !== 'undefined' && englishModel) {
  el('englishMetrics').hidden = false;
  table(el('englishTable'), ['Источник', 'Обучение', 'Проверка', 'Macro-F1 словаря', 'Macro-F1 модели'],
    englishModel.summary.map(source => [source.name, countFormat.format(source.train), countFormat.format(source.test),
      source.baseline.macro.toFixed(3), source.current.macro.toFixed(3)]));
}
table(el('cases'), ['Отзыв', 'Разметка', 'Прогноз модели'], test.map(row => [row.text, classes[row.label], classes[predict(row.text)]]));
const storageKey = 'baknin-team6-reviews-v2';
const storeName = 'history';
let historyRows = [], groups = new Map(), matchingRows = [], page = 0, listPeriod = null;
const pageSize = 25;
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('baknin-team6-review-history', 1);
  request.onupgradeneeded = () => request.result.createObjectStore(storeName);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
  request.onblocked = () => reject(Error('Хранилище занято другой вкладкой.'));
}).catch(() => null);
function legacyHistory() {
  return JSON.parse(localStorage.getItem(storageKey) || localStorage.getItem('baknin-team6-reviews-v1') || '[]');
}
async function restoreHistory() {
  const db = await database;
  if (!db) return legacyHistory();
  const stored = await new Promise((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).get(location.pathname);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return stored ?? legacyHistory();
}
async function saveHistory() {
  const db = await database;
  const rawRows = historyRows.map(({ label, tags, flags, ...row }) => row);
  if (!db) {
    localStorage.setItem(storageKey, JSON.stringify(rawRows));
    return;
  }
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore(storeName).put(rawRows, location.pathname);
  });
}
function refreshOptions() {
  groups = new Map();
  for (const row of historyRows) {
    const key = productKey(row);
    if (key && !groups.has(key)) groups.set(key, row);
  }
  const products = [...groups].map(([key, row]) =>
    [key, [row.product, row.seller, row.category].filter(Boolean).join(' · ')]);
  products.sort((a, b) => a[1].localeCompare(b[1], 'ru'));
  const themes = new Set(historyRows.flatMap(row => row.tags.map(tag => tag.name)));
  const topics = topicRules.filter(([topic]) => themes.has(topic)).map(([topic]) => [topic, topic]);
  setOptions(el('sellerProduct'), products, 'Все товары и источники');
  setOptions(el('listTopic'), topics, 'Все темы');
  setOptions(el('buyerTopic'), topics, 'Общая тональность');
  setOptions(el('leftProduct'), products, '');
  const left = el('leftProduct').value;
  const priorRight = el('rightProduct').value;
  const leftCategory = groups.get(left)?.category;
  const rightChoices = products.filter(([key]) => key !== left);
  const sameCategory = rightChoices.find(([key]) => leftCategory && normalized(groups.get(key).category || '') === normalized(leftCategory));
  const fallbackRight = sameCategory?.[0] ?? rightChoices[0]?.[0];
  const right = rightChoices.some(([key]) => key === priorRight) ? priorRight : fallbackRight;
  setOptions(el('rightProduct'), rightChoices, '', right);
  el('leftProduct').disabled = products.length < 2;
  el('rightProduct').disabled = products.length < 2;
}
function inRange(row) {
  const from = el('dateFrom').value, to = el('dateTo').value;
  return (!from && !to) || Boolean(row.date && (!from || row.date >= from) && (!to || row.date <= to));
}
function buyerRows(key) {
  return historyRows.filter(row => inRange(row) && productKey(row) === key);
}
function selectTopic(topic, complaints = false) {
  el('listTopic').value = topic;
  el('complaintOnly').checked = complaints;
  render();
}
function comparisonInsight(current, other, field, topic, comparable) {
  if (!current.texts || !other.texts) return { message: 'Для сопоставления нужны текстовые отзывы об обоих товарах за выбранный период.' };
  if (!comparable) return { message: 'Товары относятся к разным категориям. Выберите сопоставимый товар для тематического вывода.' };
  const candidates = [];
  for (const [name, counts] of current.topics) {
    if (topic && topic !== name) continue;
    const peer = other.topics.get(name);
    if (!peer || !counts[field]) continue;
    const gap = counts[field] / current.texts - peer[field] / other.texts;
    if (gap > 0) candidates.push({name, count: counts[field], peerCount: peer[field], gap, example: counts.example});
  }
  candidates.sort((a,b) => b.gap - a.gap || b.count - a.count);
  const best = candidates[0];
  const complaint = field === 'complaints';
  if (!best) return { message: complaint ? 'Среди тем, упомянутых у обоих товаров, нет темы с большей долей жалоб на ваш товар.' :
    'Среди тем, упомянутых у обоих товаров, нет темы с большей долей похвалы у конкурента.' };
  const evidence = share(best.count, current.texts) + ' (' + best.count + ' из ' + countFormat.format(current.texts) + '), ' +
    (complaint ? 'у конкурента' : 'у вашего товара') + ' — ' + share(best.peerCount, other.texts) + ' (' + best.peerCount + ' из ' + countFormat.format(other.texts) + ').';
  const message = complaint ? 'По теме «' + best.name + '» доля жалоб на ваш товар — ' + evidence + ' ' +
    (topicChecks[best.name] || 'Посмотрите, какие замечания по этой теме повторяются.') :
    'По теме «' + best.name + '» доля похвалы у конкурента — ' + evidence + (best.example ? ' Покупатель пишет «' + best.example + '»' : '');
  return { message, complaint };
}
function addInsight(card, label, { message, complaint }, index) {
  const button = node('button', label, 'insightButton');
  const note = node('p', message, 'insightNote');
  if (complaint) note.classList.add('isComplaint');
  note.id = 'insight-' + index;
  button.setAttribute('aria-controls', note.id);
  let hovered = false, focused = false, pinned = false, dismissed = false;
  function update() {
    note.hidden = dismissed || !(hovered || focused || pinned);
    button.setAttribute('aria-expanded', String(!note.hidden));
  }
  card.onpointerenter = e => { if (e.pointerType === 'mouse') { hovered = true; dismissed = false; update(); } };
  card.onpointerleave = () => { hovered = false; update(); };
  card.onfocusin = () => { focused = true; dismissed = false; update(); };
  card.onfocusout = e => { if (!card.contains(e.relatedTarget)) { focused = pinned = false; update(); } };
  button.onclick = () => { pinned = !pinned; dismissed = !pinned; update(); };
  card.onkeydown = e => { if (e.key === 'Escape') { dismissed = true; pinned = false; update(); } };
  update();
  card.append(button, note);
}
function renderBuyer() {
  const left = el('leftProduct').value, right = el('rightProduct').value;
  const topic = el('buyerTopic').value;
  const container = el('comparison');
  if (!left || !right) {
    el('buyerNote').textContent = 'Для сравнения загрузите отзывы о двух товарах. Укажите их названия в столбце «товар» или загрузите отдельный CSV для каждого.';
    container.replaceChildren();
    return;
  }
  const keys = [left, right];
  const categories = keys.map(key => normalized(groups.get(key).category || ''));
  const comparable = !categories.every(Boolean) || categories[0] === categories[1];
  el('buyerNote').textContent = (comparable ? '' : 'У товаров разные категории. ') +
    (topic ? 'Доли рассчитаны от всех текстов за период. Смешанный отзыв может содержать и похвалу, и жалобу по одной теме.' : 'Доли рассчитаны от всех отзывов с текстом за выбранный период.');
  const summaries = keys.map(key => comparisonStats(buyerRows(key)));
  container.replaceChildren(...keys.map((key, index) => {
    const stats = summaries[index];
    const { product, seller } = groups.get(key);
    const card = node('article', '', 'card');
    card.append(node('span', index ? 'Конкурент' : 'Ваш товар', 'roleTag'), node('h3', product));
    if (seller) card.append(node('span', seller, 'hint'));
    const aspect = stats.topics.get(topic);
    const positive = topic ? aspect?.praise || 0 : stats.tones[0];
    const negative = topic ? aspect?.complaints || 0 : stats.tones[2];
    const sentiment = stats.texts ? Math.round((100 * stats.tones[0] + 50 * stats.tones[1]) / stats.texts) + ' / 100' : 'Нет текстов';
    const rating = stats.rated ? (stats.ratingTotal / stats.rated).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' / 5' : 'Нет оценок';
    const metrics = node('dl', '', 'comparisonMetrics');
    for (const [label, value, detail, marker] of [
      ['Индекс тональности', sentiment, 'Текстов: ' + countFormat.format(stats.texts)],
      ['Рейтинг покупателей', rating, 'Оценок в CSV: ' + countFormat.format(stats.rated)],
      [topic ? 'Хвалят по теме' : 'Положительные', share(positive, stats.texts), positive + ' из ' + countFormat.format(stats.texts), positive ? 'hasTone c0' : ''],
      [topic ? 'Жалуются по теме' : 'Отрицательные', share(negative, stats.texts), negative + ' из ' + countFormat.format(stats.texts), negative ? 'hasTone c2' : '']
    ]) {
      const cell = node('div', '', marker);
      cell.append(node('dt', label), node('dd', value), node('small', detail));
      metrics.append(cell);
    }
    card.append(metrics);
    if (stats.texts && (!topic || aspect?.mentions)) card.append(linkButton('Посмотреть отзывы', () => {
      el('sellerProduct').value = key;
      el('reviewSearch').value = '';
      el('filter').value = '';
      listPeriod = null;
      selectTopic(topic);
      el('reviewList').scrollIntoView({ block: 'start' });
      el('results').focus({ preventScroll: true });
    }));
    addInsight(card, index ? 'За что хвалят конкурента' : 'Что можно улучшить',
      comparisonInsight(stats, summaries[1-index], index ? 'praise' : 'complaints', topic, comparable), index);
    return card;
  }));
}
function selected() {
  const product = el('sellerProduct').value, topic = el('listTopic').value;
  const tone = el('filter').value;
  const search = normalized(el('reviewSearch').value);
  const from = el('dateFrom').value, to = el('dateTo').value;
  const complaints = el('complaintOnly').checked;
  return historyRows.filter(row => {
    if ((from || to) && (!row.date || (from && row.date < from) || (to && row.date > to))) return false;
    if (listPeriod && (!row.date || row.date < listPeriod.from || row.date > listPeriod.to || row.label == null)) return false;
    if (product && productKey(row) !== product) return false;
    if (search && !normalized(row.text).includes(search)) return false;
    const tag = topic ? row.tags.find(item => item.name === topic) : null;
    if (topic && (!tag || (complaints && tag.tone < 2))) return false;
    return !tone || tone === (row.label == null ? 'none' : String(row.label));
  });
}
function renderList() {
  const rows = matchingRows;
  el('totals').textContent = countFormat.format(rows.length);
  const body = el('results');
  body.replaceChildren();
  body.scrollTop = 0;
  for (const item of rows.slice(page * pageSize, (page + 1) * pageSize)) {
    const row = node('li');
    const meta = node('div', '', 'meta');
    const source = [item.product, item.seller, item.variant].filter(Boolean).join(' · ');
    if (source) meta.append(node('span', source, 'sourceName'));
    if (item.date) {
      const date = node('time', reviewDate.format(new Date(item.date)));
      date.dateTime = item.date;
      meta.append(date);
    }
    if (meta.childElementCount) row.append(meta);
    const text = node('p', item.text || 'Запись без текста', 'reviewText');
    row.append(text);
    if (item.text.length > 420) {
      const lastSpace = item.text.lastIndexOf(' ', 420);
      const preview = item.text.slice(0, lastSpace > 300 ? lastSpace : 420).trimEnd() + '…';
      text.textContent = preview;
      const toggle = node('button', 'Читать полностью', 'link readMore');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.onclick = () => {
        const expand = toggle.getAttribute('aria-expanded') === 'false';
        text.textContent = expand ? item.text : preview;
        toggle.textContent = expand ? 'Свернуть отзыв' : 'Читать полностью';
        toggle.setAttribute('aria-expanded', String(expand));
      };
      row.append(toggle);
    }
    const tags = node('div', '', 'reviewTags');
    const label = item.label;
    tags.append(node('span', classes[label] || 'Без текста', 'sentimentTag c' + (label ?? 1)));
    for (const tag of item.tags) {
      const chip = node('button', tag.name + ' · ' + topicLabels[tag.tone].toLowerCase(), 'reviewTag');
      chip.setAttribute('aria-label', 'Фильтр по теме «' + tag.name + '». ' + topicLabels[tag.tone]);
      chip.onclick = () => {
        selectTopic(tag.name);
        el('listTopic').focus({ preventScroll: true });
      };
      tags.append(chip);
    }
    row.append(tags);
    body.append(row);
  }
  el('empty').hidden = Boolean(rows.length);
  el('empty').textContent = historyRows.length ? 'По этим условиям отзывов нет. Измените фильтры или поисковый запрос.' : 'Загрузите CSV, чтобы прочитать отзывы и увидеть аналитику.';
  el('pager').hidden = rows.length <= pageSize;
  el('prev').disabled = page === 0;
  el('next').disabled = (page + 1) * pageSize >= rows.length;
  el('page').textContent = (page + 1) + ' из ' + countFormat.format(Math.ceil(rows.length / pageSize));
}
function render() {
  const from = el('dateFrom').value, to = el('dateTo').value;
  const display = value => reviewDate.format(new Date(value));
  el('dateSummary').textContent = from && to ? display(from) + ' — ' + display(to) :
    from ? 'С ' + display(from) : to ? 'До ' + display(to) : 'За всё время';
  el('dateNote').textContent = from && to && from > to ? 'Начальная дата позже конечной.' : '';
  el('dateNote').hidden = !el('dateNote').textContent;
  const topic = el('listTopic').value;
  el('complaintControl').hidden = !topic;
  el('clearListPeriod').hidden = !listPeriod;
  if (listPeriod) el('clearListPeriod').textContent = periodName(listPeriod, listPeriod.interval, true) + ' ×';
  el('activeFilters').hidden = !(topic || el('filter').value || el('reviewSearch').value || from || to || listPeriod);
  matchingRows = selected();
  page = 0;
  renderDashboard(matchingRows, topic);
  renderList();
}
function addReviews(reviews) {
  const keys = new Set(historyRows.filter(row => row.id).map(row => JSON.stringify([productKey(row), row.id])));
  const added = [];
  for (const review of reviews) {
    if (review.id) {
      const key = JSON.stringify([productKey(review), review.id]);
      if (keys.has(key)) continue;
      keys.add(key);
    }
    added.push(analyzeReview(review));
  }
  historyRows = added.concat(historyRows);
  el('storageNote').textContent = 'Сохраняем историю в браузере…';
  saveHistory().then(() => {
    el('storageNote').textContent = 'История сохранена в этом браузере.';
  }).catch(() => {
    el('storageNote').textContent = 'История не сохранилась. Оставьте исходный CSV, чтобы загрузить его повторно.';
  });
  for (const id of ['listTopic', 'filter', 'dateFrom', 'dateTo', 'reviewSearch']) el(id).value = '';
  el('complaintOnly').checked = false;
  listPeriod = null;
  page = 0;
  refreshOptions();
  const importedProducts = [...new Set(added.map(productKey).filter(Boolean))];
  const firstProduct = importedProducts[0] || '';
  el('sellerProduct').value = firstProduct;
  render();
  if (el('buyerPanel').open) renderBuyer();
  return added;
}
function followBookmark() {
  const section = { '#buyer': 'buyerPanel', '#quality': 'quality', '#reviews': 'reviewList' }[location.hash];
  if (!section) return;
  const target = el(section);
  if (target instanceof HTMLDetailsElement) target.open = true;
  target.scrollIntoView();
}
window.addEventListener('hashchange', followBookmark);
const smallScreen = matchMedia('(max-width: 760px)');
el('breakdown').open = !smallScreen.matches;
smallScreen.addEventListener('change', event => { el('breakdown').open = !event.matches; });
el('resetDates').onclick = () => {
  el('dateFrom').value = '';
  el('dateTo').value = '';
  el('dateControl').open = false;
  listPeriod = null;
  render();
  if (el('buyerPanel').open) renderBuyer();
};
el('clearListPeriod').onclick = () => { listPeriod = null; render(); };
el('resetReviewFilters').onclick = () => {
  for (const id of ['listTopic', 'filter', 'dateFrom', 'dateTo', 'reviewSearch']) el(id).value = '';
  el('complaintOnly').checked = false;
  el('dateControl').open = false;
  listPeriod = null;
  render();
  if (el('buyerPanel').open) renderBuyer();
};
el('upload').onchange = async event => {
  const input = event.target;
  const files = Array.from(input.files);
  if (!files.length) return;
  input.disabled = true;
  el('status').textContent = 'Читаем файлы и анализируем отзывы…';
  const reviews = [], errors = [];
  for (const file of files) {
    try {
      if (file.size > 32 * 1024 * 1024) throw Error('Размер файла превышает 32 МБ.');
      const data = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      const fallbackProduct = file.name.replace(/\.(csv|tsv)$/i, '');
      for (const row of readReviews(data)) reviews.push({ ...row, product: row.product || fallbackProduct });
    } catch (error) {
      errors.push(file.name + '. ' + (error instanceof TypeError ? 'Сохраните файл в UTF-8.' : error.message));
    }
  }
  const added = reviews.length ? addReviews(reviews) : [];
  el('status').textContent = ['Добавлено записей: ' + added.length + '.', ...errors].join(' ');
  input.value = '';
  input.disabled = false;
};
el('sellerProduct').onchange = () => {
  listPeriod = null;
  render();
};
for (const id of ['dateFrom', 'dateTo']) {
  el(id).onchange = () => { listPeriod = null; render(); if (el('buyerPanel').open) renderBuyer(); };
}
el('buyerPanel').ontoggle = () => { if (el('buyerPanel').open) renderBuyer(); };
el('buyerTopic').onchange = el('rightProduct').onchange = renderBuyer;
el('interval').onchange = () => { listPeriod = null; render(); };
el('leftProduct').onchange = () => { refreshOptions(); renderBuyer(); };
el('listTopic').onchange = () => selectTopic(el('listTopic').value);
el('filter').onchange = el('complaintOnly').onchange = render;
el('reviewSearch').oninput = render;
el('prev').onclick = () => { page--; renderList(); };
el('next').onclick = () => { page++; renderList(); };
async function loadBundledCorpus() {
  const cached = historyRows.filter(row => row.corpus === 'RuReviews').length;
  if (cached) return cached;
  const compressed = Uint8Array.from(atob(bundledCorpus), letter => letter.charCodeAt(0));
  const decompressed = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const text = await new Response(decompressed).text();
  const rows = readReviews(text).map(row => analyzeReview({
    ...row, corpus: 'RuReviews', product: 'RuReviews', category: 'Одежда и аксессуары'
  }));
  historyRows = rows.concat(historyRows);
  el('storageNote').textContent = 'Сохраняем историю в браузере…';
  saveHistory().then(() => {
    el('storageNote').textContent = 'История сохранена в этом браузере.';
  }).catch(() => {
    el('storageNote').textContent = 'История не сохранилась. Встроенный корпус появится при следующем открытии.';
  });
  return rows.length;
}
const historyReady = (async () => {
  const upload = el('upload');
  upload.disabled = true;
  const status = el('status');
  status.textContent = 'Восстанавливаем историю…';
  try {
    const saved = await restoreHistory();
    if (Array.isArray(saved)) historyRows = saved.filter(row => row && typeof row.text === 'string').map(row =>
      analyzeReview({ ...row, rating: row.rating ?? null }));
  } catch {
    el('storageNote').textContent = 'История браузера недоступна.';
  }
  let message = '';
  if (bundledCorpus) {
    status.textContent = 'Загружаем корпус RuReviews…';
    try {
      const count = await loadBundledCorpus();
      message = 'RuReviews · Загружено записей с текстом: ' + count.toLocaleString('ru-RU') + '.';
    } catch (error) {
      message = 'Не удалось прочитать встроенный RuReviews. ' + error.message;
    }
  }
  refreshOptions();
  const preferred = historyRows.find(row => !row.corpus && row.product) || historyRows.find(row => row.product);
  if (preferred) {
    el('sellerProduct').value = productKey(preferred);
  }
  render();
  if (el('buyerPanel').open) renderBuyer();
  followBookmark();
  status.textContent = message;
  upload.disabled = false;
})();
