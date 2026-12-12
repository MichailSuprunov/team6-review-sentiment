const toneNames = ['Положительные', 'Нейтральные', 'Отрицательные'];
const countFormat = new Intl.NumberFormat('ru-RU');
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'UTC' });
const reviewDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const oneDay = 86_400_000;
const minTrendReviews = 10;
let topicMetric = 'mentions', showAllTopics = false, currentDashboard, topicDashboard, sentimentDashboard;
const trendModes = {
  mentions: {field:'total', title:'Количество отзывов', label:'Все отзывы', color:'topicBar'},
  complaints: {field:'negative', title:'Доля отрицательных отзывов', label:'Отрицательные', color:'segment2'},
  praise: {field:'positive', title:'Доля положительных отзывов', label:'Положительные', color:'segment0'}
};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const motionDuration = 220;
const motionEasing = 'cubic-bezier(.2,.7,.25,1)';
const updateAnimations = new WeakMap();
function animateUpdate(element,keyframes,options = {}) {
  updateAnimations.get(element)?.cancel();
  if (reducedMotion.matches) return;
  const animation = element.animate(keyframes,{duration:motionDuration,easing:motionEasing,...options});
  updateAnimations.set(element,animation);
}
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) {
    for (const animation of document.getAnimations()) animation.cancel();
  }
});

function replaceChart(chart,content) {
  function measures() {
    const rows = new Map();
    const top = chart.getBoundingClientRect().top;
    for (const row of chart.querySelectorAll('[data-chart-key]')) {
      const bar = row.querySelector('.chartTrack > span');
      const rect = row.getBoundingClientRect();
      if (!rect.height) continue;
      rows.set(row.dataset.chartKey,{row,bar,y:rect.top-top,
        width:bar.getBoundingClientRect().width,color:getComputedStyle(bar).backgroundColor,
        background:getComputedStyle(row).backgroundColor});
    }
    return rows;
  }
  const previous = reducedMotion.matches ? null : measures();
  chart.replaceChildren(content);
  if (!previous) return;
  for (const [key,current] of measures()) {
    const before = previous.get(key);
    if (!before) {
      animateUpdate(current.row,[{opacity:.55},{opacity:1}]);
      if (current.width) animateUpdate(current.bar,[{width:'0px'},{width:current.width+'px'}]);
      continue;
    }
    const offset = before.y-current.y;
    if (Math.abs(offset) > 1 || before.background !== current.background) {
      animateUpdate(current.row,[{transform:'translateY('+offset+'px)',backgroundColor:before.background},
        {transform:'none',backgroundColor:current.background}]);
    }
    if (Math.abs(before.width-current.width) > 1 || before.color !== current.color) {
      animateUpdate(current.bar,[{width:before.width+'px',backgroundColor:before.color},
        {width:current.width+'px',backgroundColor:current.color}]);
    }
  }
}

function tagHasMetric(tag, metric) {
  if (metric === 'complaints') return tag.tone === 2 || tag.tone === 3;
  if (metric === 'praise') return tag.tone === 0 || tag.tone === 3;
  return true;
}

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

function dashboardData(rows, interval) {
  const topics = new Map(), buckets = new Map();
  const tones = [0, 0, 0];
  let texts = 0, negative = 0, dated = 0, first = '', last = '';
  for (const row of rows) {
    if (row.label == null) continue;
    texts++;
    tones[row.label]++;
    if (row.label === 2) negative++;
    for (const tag of row.tags) {
      const totals = topics.get(tag.name) || {name:tag.name, mentions:0, praise:0, complaints:0, inPositive:0};
      totals.mentions++;
      if (tagHasMetric(tag,'praise')) totals.praise++;
      if (tagHasMetric(tag,'complaints')) {
        totals.complaints++;
        if (row.label === 0) totals.inPositive++;
      }
      topics.set(tag.name,totals);
    }
    if (!row.date) continue;
    dated++;
    if (!first || row.date < first) first = row.date;
    if (!last || row.date > last) last = row.date;
    const start = bucketStart(row.date, interval);
    const bucket = buckets.get(start) || { total: 0, positive: 0, negative: 0 };
    bucket.total++;
    if (row.label === 0) bucket.positive++;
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
        ...(buckets.get(cursor) || { total: 0, positive: 0, negative: 0 })
      });
    }
    periods.reverse();
  }
  const completed = periods.filter(period => period.from >= first && period.to <= last);
  const recent = completed.at(-1), previous = completed.at(-2);
  let change = null;
  if (recent?.total >= minTrendReviews && previous?.total >= minTrendReviews) {
    change = { recent, previous };
  }
  return {
    texts, negative, tones, dated, first, last, periods, change,
    topics: [...topics.values()].sort((a,b) => b.mentions-a.mentions || a.name.localeCompare(b.name,'ru'))
  };
}

function stackedChart(counts, scale, colors = ['segment0', 'segment1', 'segment2']) {
  const track = node('span', '', 'chartTrack');
  track.setAttribute('aria-hidden', 'true');
  counts.forEach((value, i) => {
    const bar = node('span', '', colors[i]);
    bar.style.width = (scale ? 100 * value / scale : 0) + '%';
    track.append(bar);
  });
  return track;
}
function renderSentiment(dash) {
  const panel = el('kpis');
  if (!panel.firstElementChild) {
    const distribution = node('div','','toneRing');
    distribution.setAttribute('role','img');
    distribution.append(node('span','','ringArcs'),node('strong','','ringCenter'));
    const legend = node('div','','toneList');
    toneNames.forEach((name,i) => {
      const button = node('button','','toneRow');
      button.append(node('span',name),node('strong'));
      button.onclick = () => {
        el('filter').value = el('filter').value === String(i) ? '' : String(i);
        render();
        button.focus({preventScroll:true});
      };
      legend.append(button);
    });
    panel.append(distribution,legend);
  }
  const ring = panel.firstElementChild;
  const filter = el('filter').value;
  const all = filter === '';
  const count = all ? dash.total : filter === 'none' ? dash.total - dash.texts : dash.tones[Number(filter)];
  const label = all ? 'Все отзывы' : filter === 'none' ? 'Без текста' : toneNames[Number(filter)];
  const fraction = share(count,dash.total);
  ring.title = all ? label + ' — ' + countFormat.format(count)
    : label + ' — ' + countFormat.format(count) + ' из ' + countFormat.format(dash.total) + ' (' + fraction + ')';
  ring.setAttribute('aria-label',ring.title);
  ring.querySelector('.ringCenter').textContent = all ? countFormat.format(count) : fraction;
  const arcs = ring.firstElementChild;
  const colors = ['var(--positive)','var(--neutral)','var(--negative)','var(--muted)'];
  const percent = n => dash.total ? 100*n/dash.total : 0;
  let end = 0;
  const stops = [];
  if (all) {
    dash.tones.forEach((value,i) => {
      const start = end;
      end += percent(value);
      stops.push(colors[i] + ' ' + start + '% ' + end + '%');
    });
  } else {
    end = percent(count);
    stops.push(colors[filter === 'none' ? 3 : Number(filter)] + ' 0% ' + end + '%');
  }
  stops.push('transparent ' + end + '% 100%');
  const gradient = 'conic-gradient(' + stops.join(',') + ')';
  if (arcs.dataset.gradient !== gradient || ring.dataset.tone !== filter) {
    arcs.style.backgroundImage = gradient;
    arcs.dataset.gradient = gradient;
    ring.dataset.tone = filter;
    animateUpdate(arcs,[{'--arc-reveal':'0%'},{'--arc-reveal':end+'%'}],{duration:540});
  }
  [...panel.lastElementChild.children].forEach((line,i) => {
    const active = el('filter').value === String(i);
    line.setAttribute('aria-pressed',String(active));
    line.disabled = !dash.tones[i] && !active;
    line.setAttribute('aria-label',toneNames[i]+'. '+countFormat.format(dash.tones[i])+' из '+countFormat.format(dash.total));
    line.lastElementChild.textContent = share(dash.tones[i],dash.total);
  });
}
function trendFinding(dash, mode) {
  if (!dash.change || mode.field === 'total') return '';
  const { recent, previous } = dash.change;
  const delta = Math.round((recent[mode.field]/recent.total - previous[mode.field]/previous.total)*1000)/10;
  if (!delta) return 'Без изменения за два полных периода.';
  return (delta > 0 ? 'Рост на ' : 'Снижение на ') + countFormat.format(Math.abs(delta)) + ' п. п. за два полных периода.';
}
function timelineMode() {
  return el('filter').value ? trendModes.mentions : trendModes[topicMetric];
}
function renderTimeline(dash, interval) {
  const target = el('timeline'), mode = timelineMode();
  el('breakdown').hidden = !dash.periods.length;
  el('trendTitle').textContent = el('trendSummary').textContent = mode.title;
  el('interval').hidden = !dash.periods.length;
  if (!dash.periods.length) {
    target.replaceChildren(node('p',dash.texts ? 'Нет отзывов с датой.' : 'Нет данных.','emptyChart'));
    return;
  }
  const wrap = node('div');
  const finding = trendFinding(dash,mode);
  if (finding) wrap.append(node('p',finding,'trendFinding'));
  const volume = mode.field === 'total';
  const maxTotal = Math.max(...dash.periods.map(p => p.total));
  let previousGroup = '';
  for (const period of dash.periods) {
    const first = new Date(period.from), last = new Date(period.to);
    const group = interval === 'week' ? monthName.format(first) + ' ' + first.getUTCFullYear() : String(first.getUTCFullYear());
    if (group !== previousGroup) {
      wrap.append(node('p',group,'timelineGroup'));
      previousGroup = group;
    }
    const caption = interval === 'week' && period.from.slice(0,7) === period.to.slice(0,7)
      ? first.getUTCDate() + '–' + last.getUTCDate() : periodName(period,interval);
    const count = period[mode.field];
    const value = volume ? countFormat.format(count) : share(count,period.total);
    const line = node('button', '', 'chartLine');
    line.dataset.chartKey = interval + period.from;
    line.disabled = !period.total;
    line.onclick = () => {
      listPeriod = { ...period, interval };
      render();
      el('clearListPeriod').focus({ preventScroll: true });
    };
    const detail = periodName(period,interval,true) + '. ' + mode.label + ' — ' + count + (volume ? '' : ' из ' + period.total);
    line.title = detail;
    line.setAttribute('aria-label',detail);
    line.append(node('span',caption), stackedChart([count],volume ? maxTotal : period.total,[mode.color]),
      node('span',value,'chartValue'));
    wrap.append(line);
  }
  replaceChart(target,wrap);
}
function renderTopics(dash) {
  if (!dash) return;
  for (const button of document.querySelectorAll('.topicModes button'))
    button.setAttribute('aria-pressed',String(button.dataset.metric === topicMetric));
  const chart = el('topicChart');
  const scope = ['положительных','нейтральных','отрицательных'][el('filter').value];
  const metric = {mentions:'Упоминания',complaints:'Жалобы',praise:'Похвала'}[topicMetric];
  el('topicScope').textContent = dash.texts && (scope || el('listTopic').value) ?
    metric + (scope ? ' в ' + scope + ' отзывах' : '') + ' · всего ' + countFormat.format(dash.texts) : '';
  el('topicScope').hidden = !el('topicScope').textContent;
  const topics = dash.topics.filter(t => t[topicMetric]).sort((a,b) => b[topicMetric]-a[topicMetric]);
  if (!topics.length) {
    chart.replaceChildren(node('p',dash.texts ? 'Совпадений нет.' : 'Нет отзывов с текстом.','emptyChart'));
    return;
  }
  const content = document.createDocumentFragment();
  for (const t of showAllTopics ? topics : topics.slice(0,5)) {
    const count = t[topicMetric];
    const button = node('button','','issueLine');
    const active = el('listTopic').value === t.name && el('topicAngle').value === topicMetric;
    button.setAttribute('aria-pressed',String(active));
    button.dataset.chartKey = t.name;
    button.title = t.name + ' — ' + countFormat.format(count) + ' из ' + countFormat.format(dash.texts) +
      (scope ? ' (' + scope + ')' : '') + '. Один отзыв может затрагивать несколько тем.';
    button.onclick = () => {
      selectTopic(active ? '' : t.name,active ? 'mentions' : topicMetric);
      [...chart.querySelectorAll('.issueLine')].find(line => line.dataset.chartKey === t.name)?.focus({preventScroll:true});
    };
    button.append(node('span',t.name),node('span',countFormat.format(count)+' · '+share(count,dash.texts),'chartValue'),
      stackedChart([count],dash.texts,[topicMetric === 'praise' ? 'segment0' : topicMetric === 'complaints' ? 'segment2' : 'topicBar']));
    content.append(button);
  }
  if (topics.length > 5) {
    const more = node('button',showAllTopics ? 'Свернуть список' : 'Все темы ('+topics.length+')','link');
    more.onclick = () => {showAllTopics = !showAllTopics; renderTopics(dash); chart.lastElementChild.focus();};
    content.append(more);
  }
  replaceChart(chart,content);
}
function mixedFinding(dash) {
  const selected = el('listTopic').value;
  let best;
  for (const topic of dash.topics) {
    if (selected && topic.name !== selected) continue;
    if (topic.inPositive >= 2 && (!best || topic.inPositive > best.inPositive)) best = topic;
  }
  return best;
}
function renderMixedFinding(dash) {
  const button = el('mixedFinding');
  const topic = mixedFinding(dash);
  button.hidden = !topic || Boolean(el('listTopic').value);
  if (button.hidden) return;
  const count = countFormat.format(topic.inPositive);
  button.querySelector('strong').textContent = topic.name + ' · ' + count;
  button.title = 'Открыть положительные отзывы с жалобой на тему «' + topic.name + '» (' + count + ')';
  button.setAttribute('aria-label',button.title);
  button.onclick = () => {
    topicMetric = 'complaints';
    el('filter').value = '0';
    selectTopic(topic.name,'complaints');
    el('results').focus({preventScroll:true});
  };
}
function renderDashboard(rows,baseRows,topicRows) {
  const interval = el('interval').value;
  currentDashboard = dashboardData(rows,interval);
  topicDashboard = baseRows === rows ? currentDashboard : dashboardData(baseRows,interval);
  if (topicRows === rows) {
    sentimentDashboard = currentDashboard;
  } else {
    const tones = [0,0,0];
    for (const row of topicRows) if (row.label != null) tones[row.label]++;
    sentimentDashboard = {tones,texts:sum(tones)};
  }
  sentimentDashboard.total = topicRows.length;
  renderSentiment(sentimentDashboard);
  renderMixedFinding(currentDashboard);
  renderTopics(topicDashboard);
  renderTimeline(currentDashboard,interval);
}
