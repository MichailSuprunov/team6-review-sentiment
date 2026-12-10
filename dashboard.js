const toneNames = ['Положительные', 'Нейтральные', 'Отрицательные'];
const countFormat = new Intl.NumberFormat('ru-RU');
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'UTC' });
const reviewDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const oneDay = 86_400_000;
const minTrendReviews = 10;
const topicChecks = {
  'Размер и посадка': 'Сверьте замеры товара с таблицей размеров в карточке.',
  'Ткань и материал': 'Сверьте описание ткани с тем, что покупатели пишут о материале.',
  'Цвет': 'Проверьте, совпадает ли оттенок на фото с товаром.',
  'Пошив и сборка': 'Посмотрите, повторяется ли один дефект в нескольких отзывах.',
  'Доставка': 'Уточните по отзывам, на каком этапе возникают претензии к доставке.',
  'Упаковка': 'Проверьте, какие повреждения повторяются и как упакован товар.'
};

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}
function bucketStart(date, interval) {
  const parsed = new Date(date);
  if (interval === 'month') {
    parsed.setUTCDate(1);
    return parsed.valueOf();
  }
  return parsed.valueOf() - ((parsed.getUTCDay() + 6) % 7) * oneDay;
}
function moveBucket(start, interval, amount) {
  if (interval === 'week') return start + amount * 7 * oneDay;
  const date = new Date(start);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.valueOf();
}
function isoDate(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10);
}
function periodName(period, interval, withYear = false) {
  const { from, to } = period;
  const first = new Date(from), last = new Date(to);
  const label = interval === 'month' ? monthName.format(first) :
    from.slice(0, 7) === to.slice(0, 7) ? first.getUTCDate() + '–' + shortDate.format(last) :
    shortDate.format(first) + ' – ' + shortDate.format(last);
  if (!withYear) return label;
  const years = from.slice(0, 4) === to.slice(0, 4) ? to.slice(0, 4) : from.slice(0, 4) + '–' + to.slice(0, 4);
  return label + ' ' + years;
}
function share(value, total) {
  return total ? countFormat.format(Math.round(value / total * 1000) / 10) + ' %' : '—';
}

function dashboardData(rows, interval, topic = '') {
  const topics = new Map(), buckets = new Map();
  const tones = [0, 0, 0];
  let texts = 0, negative = 0, dated = 0, first = '', last = '';
  for (const row of rows) {
    if (row.label == null) continue;
    texts++;
    tones[row.label]++;
    if (row.label === 2) negative++;
    for (const tag of row.tags) {
      if (tag.tone >= 2 && (!topic || topic === tag.name)) topics.set(tag.name, (topics.get(tag.name) || 0) + 1);
    }
    if (!row.date) continue;
    dated++;
    if (!first || row.date < first) first = row.date;
    if (!last || row.date > last) last = row.date;
    const start = bucketStart(row.date, interval);
    const bucket = buckets.get(start) || { total: 0, negative: 0 };
    bucket.total++;
    if (row.label === 2) bucket.negative++;
    buckets.set(start, bucket);
  }
  const periods = [];
  if (dated) {
    const earliest = bucketStart(first, interval);
    for (let cursor = bucketStart(last, interval); cursor >= earliest && periods.length < 12;
      cursor = moveBucket(cursor, interval, -1)) {
      periods.push({
        from: isoDate(cursor),
        to: isoDate(moveBucket(cursor, interval, 1) - oneDay),
        ...(buckets.get(cursor) || { total: 0, negative: 0 })
      });
    }
    periods.reverse();
  }
  const completed = periods.filter(period => period.from >= first && period.to <= last);
  const recent = completed.at(-1), previous = completed.at(-2);
  let change = null;
  if (recent?.total >= minTrendReviews && previous?.total >= minTrendReviews) {
    change = { recent, previous, delta: (recent.negative / recent.total - previous.negative / previous.total) * 100 };
  }
  return {
    texts, negative, tones, dated, first, last, periods, change,
    issues: [...topics].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru')).slice(0, 5)
  };
}

function stackedChart(counts, scale, colors = ['segment0', 'segment1', 'segment2']) {
  const track = node('span', '', 'chartTrack');
  track.setAttribute('aria-hidden', 'true');
  counts.forEach((value, i) => {
    if (!value || !scale) return;
    const bar = node('span', '', colors[i]);
    bar.style.width = 100 * value / scale + '%';
    track.append(bar);
  });
  return track;
}
function renderSentiment(dash) {
  const ring = node('div', '', 'toneRing');
  if (dash.texts) {
    const positive = 100 * dash.tones[0] / dash.texts;
    const neutral = 100 * (dash.tones[0] + dash.tones[1]) / dash.texts;
    ring.style.background = 'conic-gradient(var(--positive) 0 ' + positive + '%, var(--neutral) ' +
      positive + '% ' + neutral + '%, var(--negative) ' + neutral + '% 100%)';
  }
  const center = node('div', '', 'ringCenter');
  center.append(node('strong', countFormat.format(dash.texts)), node('span', 'с текстом'));
  ring.append(center);
  const legend = node('div', '', 'toneList');
  toneNames.forEach((name, i) => {
    const line = node('button', '', 'toneRow');
    const active = el('filter').value === String(i);
    line.setAttribute('aria-pressed', String(active));
    line.disabled = !dash.tones[i] && !active;
    line.setAttribute('aria-label', name + '. ' + countFormat.format(dash.tones[i]) + ' из ' + countFormat.format(dash.texts));
    line.onclick = () => {
      el('filter').value = active ? '' : String(i);
      render();
      el('filter').focus({ preventScroll: true });
    };
    line.append(node('i', '', 'swatch segment' + i), node('span', name),
      node('strong', share(dash.tones[i], dash.texts)));
    legend.append(line);
  });
  el('kpis').replaceChildren(ring, legend);
}
function trendFinding(dash, interval) {
  if (!dash.change) return 'Для сравнения нужны два полных соседних периода минимум с 10 текстовыми отзывами в каждом.';
  const { recent, previous, delta } = dash.change;
  const rounded = Math.round(Math.abs(delta) * 10) / 10;
  const direction = !rounded ? 'почти не изменилась' :
    (delta > 0 ? 'выросла' : 'снизилась') + ' на ' + countFormat.format(rounded) + ' п. п.';
  return 'Доля негатива ' + direction + ' (' + periodName(previous, interval, true) + ' — ' +
    share(previous.negative, previous.total) + ', ' + periodName(recent, interval, true) + ' — ' +
    share(recent.negative, recent.total) + ').';
}
function renderTimeline(dash, interval) {
  const target = el('timeline');
  el('interval').hidden = !dash.periods.length;
  if (!dash.periods.length) {
    target.replaceChildren(node('p', dash.texts
      ? 'У выбранных отзывов нет дат. Для графика нужен столбец «дата» в CSV.'
      : 'График появится, когда в выборке будут отзывы с текстом и датой.', 'emptyChart'));
    return;
  }
  const wrap = node('div');
  wrap.append(node('p', trendFinding(dash, interval), 'trendFinding'));
  const undated = dash.texts - dash.dated;
  const firstYear = dash.periods[0].from.slice(0, 4), lastYear = dash.periods.at(-1).to.slice(0, 4);
  const spansYears = firstYear !== lastYear;
  wrap.append(node('p', 'Доля отрицательных за период. Нажмите на период, чтобы увидеть его отзывы.' +
    (undated ? ' Отзывов без даты: ' + countFormat.format(undated) + '.' : '') +
    (spansYears ? '' : ' ' + firstYear + ' год.'), 'hint trendExplain'));
  for (const period of dash.periods) {
    const caption = periodName(period, interval, spansYears);
    const value = share(period.negative, period.total);
    const line = node('button', '', 'chartLine');
    line.disabled = !period.total;
    line.onclick = () => {
      listPeriod = { ...period, interval };
      render();
      el('clearListPeriod').focus({ preventScroll: true });
    };
    line.setAttribute('aria-label', caption + '. Негативных ' + period.negative + ' из ' + period.total);
    line.append(node('span', caption), stackedChart([period.negative], period.total, ['segment2']),
      node('span', value + ' · ' + period.negative + '/' + period.total, 'chartValue'));
    wrap.append(line);
  }
  target.replaceChildren(wrap);
}
function renderComplaints(dash) {
  const target = el('complaints');
  if (!dash.issues.length) {
    target.replaceChildren(node('p', dash.texts
      ? 'В выбранных отзывах жалоб по известным темам не найдено.'
      : 'Для определения тем нужны отзывы с текстом.', 'emptyChart'));
    return;
  }
  const list = node('div', '', 'issueList');
  const lead = node('p', 'Доля от всех текстов в выборке. В одном отзыве может быть несколько жалоб.', 'hint trendExplain');
  for (const [topic, count] of dash.issues) {
    const line = node('button', '', 'issueLine');
    line.onclick = () => {
      selectTopic(topic, true);
      el('complaintOnly').focus({ preventScroll: true });
    };
    line.setAttribute('aria-label', topic + '. ' + count + ' из ' + dash.texts + ' текстовых отзывов');
    line.append(node('span', topic), node('span', countFormat.format(count) + ' · ' + share(count, dash.texts), 'chartValue'),
      stackedChart([count], dash.texts, ['issueFill']));
    list.append(line);
  }
  const firstTopic = dash.issues[0][0];
  const check = topicChecks[firstTopic];
  target.replaceChildren(lead, list);
  if (check) target.append(node('p', check, 'checkNote'));
}
function renderDashboard(rows, topic) {
  const interval = el('interval').value;
  const dash = dashboardData(rows, interval, topic);
  renderSentiment(dash);
  renderTimeline(dash, interval);
  renderComplaints(dash);
}
