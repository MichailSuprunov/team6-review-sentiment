const el = id => document.getElementById(id);
applyTheme();
el('themeSwitch').onclick = () => {
  chosenTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  try { localStorage.setItem('review-display-theme',chosenTheme); } catch {}
};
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
setOptions(el('qualitySource'),[...verificationSources.map((source,i)=>[String(i),source.name]),['local','Мои отзывы со звёздами']],'','0');
el('qualitySource').onchange = showQuality;
el('openQuality').onclick = openQuality;
el('quality').ontoggle = () => { if (el('quality').open) showQuality(); };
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
  setOptions(el('sellerProduct'), products, 'Все товары и источники');
}
function refreshTopicOptions() {
  const product = el('sellerProduct').value;
  const themes = new Set();
  for (const row of historyRows) {
    if (product && productKey(row) !== product) continue;
    for (const tag of row.tags) themes.add(tag.name);
  }
  const topics = [...themes].sort((a,b) => a.localeCompare(b,'ru')).map(name => [name,name]);
  setOptions(el('listTopic'), topics, 'Все темы');
  el('listTopic').disabled = !topics.length;
}
function selectTopic(topic, angle = 'mentions') {
  el('listTopic').value = topic;
  el('topicAngle').value = angle;
  render();
}
function baseSelection() {
  const product = el('sellerProduct').value;
  const search = normalized(el('reviewSearch').value);
  const from = el('dateFrom').value, to = el('dateTo').value;
  return historyRows.filter(row => {
    if ((from || to) && (!row.date || (from && row.date < from) || (to && row.date > to))) return false;
    if (listPeriod && (!row.date || row.date < listPeriod.from || row.date > listPeriod.to || row.label == null)) return false;
    if (product && productKey(row) !== product) return false;
    if (search && !normalized(row.text).includes(search)) return false;
    if (selectedFinding && !matchesFinding(row,selectedFinding)) return false;
    return true;
  });
}
let visibleReviewRows = [];
function renderList() {
  const rows = matchingRows;
  el('totals').textContent = countFormat.format(rows.length);
  const body = el('results');
  const visible = rows.slice(page*pageSize,(page+1)*pageSize);
  const changed = visible.length !== visibleReviewRows.length || visible.some((row,i) => row !== visibleReviewRows[i]);
  visibleReviewRows = visible;
  body.replaceChildren();
  body.scrollTop = 0;
  const singleProduct = Boolean(el('sellerProduct').value);
  for (const item of visible) {
    const row = node('li');
    if (item.label != null) {
      const mark = node('span','','reviewTone c'+item.label);
      mark.title = classes[item.label]+' отзыв';
      mark.setAttribute('role','img');
      mark.setAttribute('aria-label',mark.title);
      row.append(mark);
    }
    const meta = node('div', '', 'meta');
    const source = singleProduct ? '' : [item.product, item.seller].filter(Boolean).join(' · ');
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
        const oldHeight = reducedMotion.matches ? 0 : text.getBoundingClientRect().height;
        updateAnimations.get(text)?.cancel();
        text.textContent = expand ? item.text : preview;
        if (oldHeight) animateUpdate(text,[{height:oldHeight+'px'},{height:text.scrollHeight+'px'}]);
        toggle.textContent = expand ? 'Свернуть отзыв' : 'Читать полностью';
        toggle.setAttribute('aria-expanded', String(expand));
      };
      row.append(toggle);
    }
    const tags = node('div', '', 'reviewTags');
    for (const tag of item.tags) {
      const chip = node('button',tag.name,'reviewTag');
      chip.title = topicLabels[tag.tone];
      chip.setAttribute('aria-label', 'Фильтр по теме «' + tag.name + '». ' + topicLabels[tag.tone]);
      chip.onclick = () => {
        topicMetric = 'mentions';
        selectTopic(tag.name);
        el('listTopic').focus({ preventScroll: true });
      };
      tags.append(chip);
    }
    if (tags.childElementCount) row.append(tags);
    body.append(row);
  }
  if (changed && visible.length) animateUpdate(body,[{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'none'}]);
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
  el('topicAngleControl').hidden = !topic;
  el('clearListPeriod').hidden = !listPeriod;
  if (listPeriod) el('clearListPeriod').textContent = periodName(listPeriod, listPeriod.interval, true) + ' ×';
  el('clearFinding').hidden = !selectedFinding;
  if (selectedFinding) el('clearFinding').textContent = findingPath(selectedFinding) + ' ×';
  el('activeFilters').hidden = !(selectedFinding || topic || el('filter').value || el('reviewSearch').value || from || to || listPeriod);
  const availableRows = baseSelection();
  const angle = el('topicAngle').value;
  const hasTopic = row => row.tags.some(tag => tag.name === topic && tagHasMetric(tag,angle));
  const tone = el('filter').value;
  const hasTone = row => tone === (row.label == null ? 'none' : String(row.label));
  const baseRows = tone ? availableRows.filter(hasTone) : availableRows;
  const topicRows = topic ? availableRows.filter(hasTopic) : availableRows;
  matchingRows = !tone ? topicRows : !topic ? baseRows : topicRows.filter(hasTone);
  page = 0;
  renderDashboard(matchingRows,baseRows,topicRows);
  findings = reportFindings(matchingRows,currentDashboard);
  renderPriority();
  if (el('quality').open) showQuality();
  el('exportAnalytics').disabled = !matchingRows.length;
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
  if (!added.length) return added;
  historyRows = added.concat(historyRows);
  el('storageNote').textContent = 'Сохраняем историю в браузере…';
  saveHistory().then(() => {
    el('storageNote').textContent = 'История сохранена в этом браузере.';
  }).catch(() => {
    el('storageNote').textContent = 'История не сохранилась. Оставьте исходный CSV, чтобы загрузить его повторно.';
  });
  selectedFinding = null;
  for (const id of ['listTopic', 'filter', 'dateFrom', 'dateTo', 'reviewSearch']) el(id).value = '';
  el('topicAngle').value = 'mentions';
  topicMetric = 'mentions';
  listPeriod = null;
  page = 0;
  refreshOptions();
  const importedProducts = [...new Set(added.map(productKey).filter(Boolean))];
  const firstProduct = importedProducts[0] || '';
  el('sellerProduct').value = firstProduct;
  refreshTopicOptions();
  render();
  return added;
}
function followBookmark() {
  const section = { '#buyer': 'customerTopics', '#quality': 'quality', '#reviews': 'reviewList' }[location.hash];
  if (!section) return;
  const target = el(section);
  if (target instanceof HTMLDetailsElement) target.open = true;
  target.scrollIntoView();
}
window.addEventListener('hashchange', followBookmark);
const smallScreen = matchMedia('(max-width: 760px)');
el('breakdown').open = !smallScreen.matches;
smallScreen.addEventListener('change', event => { el('breakdown').open = !event.matches; });
const popupSelector = 'details[name="review-popup"]';
function closeOtherPopups(event) {
  for (const popup of document.querySelectorAll(popupSelector + '[open]')) {
    if (!popup.contains(event.target)) popup.open = false;
  }
}
document.addEventListener('pointerdown', closeOtherPopups, true);
document.addEventListener('focusin', closeOtherPopups);
document.addEventListener('click', closeOtherPopups);
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const popup = document.querySelector(popupSelector + '[open]');
  if (!popup) return;
  popup.open = false;
  popup.querySelector('summary').focus();
});
el('resetDates').onclick = () => {
  el('dateFrom').value = '';
  el('dateTo').value = '';
  el('dateControl').open = false;
  listPeriod = null;
  render();
};
el('clearListPeriod').onclick = () => { listPeriod = null; render(); };
el('resetReviewFilters').onclick = () => {
  selectedFinding = null;
  for (const id of ['listTopic', 'filter', 'dateFrom', 'dateTo', 'reviewSearch']) el(id).value = '';
  el('topicAngle').value = 'mentions';
  topicMetric = 'mentions';
  el('dateControl').open = false;
  listPeriod = null;
  render();
};
el('clearFinding').onclick = () => { selectedFinding = null; render(); };
el('exportAnalytics').onclick = () => showReport(false);
el('analyzeIssue').onclick = () => showReport(true);
el('analysisTab').onclick = () => setReportPage(true);
el('overviewTab').onclick = () => setReportPage(false);
el('issueSelect').onchange = drawComparison;
el('changeDate').onchange = updateChange;
el('changeWindow').onchange = updateChange;
el('downloadReport').onclick = downloadAnalytics;
el('printReport').onclick = () => window.print();
el('closeReport').onclick = () => el('report').close();
el('report').onclick = event => {
  if (event.target !== event.currentTarget) return;
  const box = event.currentTarget.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) event.currentTarget.close();
};
for (const button of document.querySelectorAll('.topicModes button')) {
  button.onclick = () => {
    topicMetric = button.dataset.metric;
    showAllTopics = false;
    if (el('listTopic').value && el('topicAngle').value !== topicMetric) {
      el('topicAngle').value = topicMetric;
      render();
    } else if (currentDashboard) {
      renderTopics(topicDashboard);
      renderTimeline(currentDashboard,el('interval').value);
    }
  };
}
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
  selectedFinding = null;
  listPeriod = null;
  el('listTopic').value = '';
  el('topicAngle').value = 'mentions';
  topicMetric = 'mentions';
  refreshTopicOptions();
  render();
};
for (const id of ['dateFrom', 'dateTo']) {
  el(id).onchange = () => { listPeriod = null; render(); };
}
el('interval').onchange = () => { listPeriod = null; render(); };
el('listTopic').onchange = () => selectTopic(el('listTopic').value,topicMetric);
el('filter').onchange = render;
el('topicAngle').onchange = () => {
  topicMetric = el('topicAngle').value;
  showAllTopics = false;
  render();
};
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
      await loadBundledCorpus();
    } catch (error) {
      message = 'Не удалось прочитать встроенный RuReviews. ' + error.message;
    }
  }
  refreshOptions();
  const preferred = historyRows.find(row => !row.corpus && row.product) || historyRows.find(row => row.product);
  if (preferred) {
    el('sellerProduct').value = productKey(preferred);
  }
  refreshTopicOptions();
  render();
  followBookmark();
  status.textContent = message;
  upload.disabled = false;
})();
