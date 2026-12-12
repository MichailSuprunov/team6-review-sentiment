const checksByTopic = {
  'Размер и посадка': 'Сверьте замеры изделия с размерной сеткой и укажите, как выбрать размер между двумя соседними.',
  'Ткань и материал': 'Проверьте материал на образце из текущей партии и уточните состав и плотность в карточке.',
  'Цвет': 'Сравните товар с фото при дневном свете и проверьте, как подписаны оттенки.',
  'Пошив и сборка': 'Осмотрите швы и обработку краёв у нескольких изделий из одной партии.',
  'Вкус': 'Сверьте описание вкуса с образцом продукта и указанной пропорцией разведения.',
  'Питательные свойства': 'Сопоставьте содержание белка на порцию в карточке и на этикетке.',
  'Растворимость': 'Попробуйте приготовить порцию по инструкции и проверьте, остаются ли комки.',
  'Упаковка': 'Проверьте, как закрывается упаковка и выдерживает ли она доставку.',
  'Цена': 'Сверьте цену с указанными объёмом, комплектацией и условиями скидки.',
  'Доставка': 'Сопоставьте обещанный срок доставки с датами получения в проблемных заказах.',
  'Батарея и зарядка': 'Проверьте время работы и зарядки в условиях, описанных покупателями.',
  'Работа устройства': 'Попробуйте воспроизвести сбой по описаниям покупателей.',
  'Сборка устройства': 'Проверьте крепления и зазоры у нескольких экземпляров из партии.',
  'Обслуживание': 'Разберите с командой обращения, в которых повторяется одна и та же жалоба.',
  'Срок выполнения': 'Сравните обещанные сроки с фактическими по заказам из отзывов.'
};
const specificChecks = {
  'Посадка теснее ожидаемой': 'Сравните замеры изделия с таблицей размеров. Если модель маломерит, укажите это в карточке.',
  'Посадка свободнее ожидаемой': 'Сравните ширину изделия с замерами в карточке. Покажите свободную посадку на фото.',
  'Слишком сладко': 'Проверьте вкус при рекомендованном разведении. Укажите степень сладости и пропорции на порцию.',
  'Ткань просвечивает': 'Проверьте ткань при дневном свете и добавьте фото, на котором видна её плотность.',
  'Появляются катышки': 'Проверьте образец после стирки по инструкции и сверьте рекомендации по уходу.',
  'Упаковка повреждена': 'Проверьте защиту при перевозке и сравните повреждения у разных партий.'
};
const rulesByTopic = new Map(aspectList.map(([name,domain,,rules]) => [name,{domain,rules}]));
const reasonCache = new WeakMap();

// A reason is counted only if the topic and the wording agree on its polarity.
function reasonsFor(row) {
  if (reasonCache.has(row)) return reasonCache.get(row);
  const reasons = [];
  const text = normalized(row.text);
  for (const tag of row.tags) {
    const group = rulesByTopic.get(tag.name);
    if (!group || tag.tone === 1) continue;
    if (group.domain !== 'all' && group.domain !== productDomain(row)) continue;
    for (const rule of group.rules) {
      const field = rule[1] === '-' ? 'complaints' : 'praise';
      if (tagHasMetric(tag,field) && rule[2].test(text) && hasEvidence(text,rule[2])) reasons.push(rule);
    }
  }
  reasonCache.set(row,reasons);
  return reasons;
}
function findingPath(item) {
  return item.parent ? findingPath(item.parent) + ' / ' + item.title : item.title;
}
function matchesFinding(row,item) {
  if (item.parent && !matchesFinding(row,item.parent)) return false;
  if (item.rule) return reasonsFor(row).includes(item.rule);
  return row.tags.some(tag => tag.name === item.topic && tagHasMetric(tag,item.field));
}
function reportFindings(rows,dash) {
  const counts = new Map();
  for (const row of rows) {
    for (const rule of reasonsFor(row)) counts.set(rule,(counts.get(rule) || 0) + 1);
  }
  function rank(field) {
    const sign = field === 'complaints' ? '-' : '+';
    const items = [];
    for (const topic of dash.topics) {
      if (el('listTopic').value && topic.name !== el('listTopic').value) continue;
      if (topic[field] < 2) continue;
      const rules = rulesByTopic.get(topic.name)?.rules || [];
      const rule = rules.filter(r => r[1] === sign && counts.get(r) >= 2)
        .sort((a,b) => counts.get(b) - counts.get(a))[0];
      const title = rule ? rule[0] : topic.name;
      const count = rule ? counts.get(rule) : topic[field];
      const action = field === 'complaints' ? specificChecks[title] || checksByTopic[topic.name] : '';
      items.push({topic:topic.name,field,rule,title,count,action});
    }
    return items.sort((a,b) => b.count-a.count || Number(Boolean(b.rule))-Number(Boolean(a.rule)) || a.title.localeCompare(b.title,'ru')).slice(0,3);
  }
  return {issues:rank('complaints'),strengths:rank('praise')};
}
let selectedFinding = null;
let findings;
function inspectFinding(item) {
  if (el('report').open) el('report').close();
  if (!selectedFinding || item.count !== matchingRows.length) {
    selectedFinding = {...item,parent:selectedFinding};
  }
  render();
  el('results').focus({preventScroll:true});
}
function renderPriority() {
  const panel = el('priority');
  const item = findings.issues[0];
  panel.hidden = !item || Boolean(selectedFinding);
  if (panel.hidden) return;
  el('priorityName').textContent = item.title;
  el('priorityAction').textContent = item.action;
  el('priorityCount').textContent = countFormat.format(item.count) + ' из ' + countFormat.format(currentDashboard.texts);
  el('inspectPriority').onclick = () => inspectFinding(item);
}
function reportScope() {
  const filters = [el('sellerProduct').selectedOptions[0].textContent, el('dateSummary').textContent];
  if (listPeriod) filters.push(periodName(listPeriod,listPeriod.interval,true));
  if (el('listTopic').value) filters.push(el('listTopic').value,el('topicAngle').selectedOptions[0].textContent);
  if (el('filter').value) filters.push(el('filter').selectedOptions[0].textContent);
  if (el('reviewSearch').value) filters.push('Поиск «' + el('reviewSearch').value + '»');
  if (selectedFinding) filters.push(findingPath(selectedFinding));
  return filters.join(' · ');
}
function showReport(analysis = false) {
  const dash = currentDashboard;
  const report = el('report');
  const body = el('reportBody');
  body.replaceChildren();
  const total = matchingRows.length;
  const distribution = node('div','','reportTones');
  for (const [label,value] of [['Всего',total],...toneNames.map((name,i)=>[name,dash.tones[i]])]) {
    const statistic = node('div');
    statistic.append(node('span',label),node('strong',countFormat.format(value)));
    distribution.append(statistic);
  }
  body.append(distribution);
  if (total > dash.texts) body.append(node('p','Без текста — ' + countFormat.format(total-dash.texts) + '. Эти записи исключены из анализа тем.','hint'));
  function section(title,items,empty) {
    body.append(node('h3',title));
    if (!items.length) body.append(node('p',empty,'hint'));
    for (const item of items) {
      const entry = node('article','','reportFinding');
      const heading = node('div','','reportLine');
      const open = node('button',countFormat.format(item.count) + ' из ' + countFormat.format(dash.texts) + ' · ' + share(item.count,dash.texts),'reportCount');
      open.title = 'Открыть отзывы по теме «' + item.title + '»';
      open.onclick = () => inspectFinding(item);
      heading.append(node('strong',item.title),open);
      entry.append(heading);
      if (item.action) entry.append(node('p',item.action));
      body.append(entry);
    }
  }
  section('Что проверить',findings.issues,'Повторяющихся жалоб по распознанным темам нет.');
  section('Что ценят покупатели',findings.strengths,'Для вывода нужны хотя бы два отзыва с похвалой по одной теме.');
  const hidden = mixedFinding(dash);
  if (hidden) {
    body.append(node('h3','Жалобы в положительных отзывах'),
      node('p','«' + hidden.name + '» — ' + countFormat.format(hidden.inPositive) + ' из ' + countFormat.format(dash.tones[0]) + ' положительных отзывов содержат замечание по этой теме.'));
  }
  body.append(node('h3','Динамика'));
  if (!dash.dated) {
    body.append(node('p','В выборке нет текстов с датой. Для сравнения периодов нужен столбец «дата».','hint'));
  } else {
    const interval = el('interval').value;
    body.append(node('p','Текстов с датой — ' + countFormat.format(dash.dated) + ' из ' + countFormat.format(dash.texts) + '. Показаны последние периоды, до 12 включительно.','hint'));
    const table = node('table');
    const header = table.createTHead().insertRow();
    for (const label of ['Период','Текстов','Положительные','Отрицательные']) header.append(node('th',label));
    const data = table.createTBody();
    for (const period of dash.periods) {
      const row = data.insertRow();
      for (const value of [periodName(period,interval,true),countFormat.format(period.total),share(period.positive,period.total),share(period.negative,period.total)]) row.insertCell().textContent = value;
    }
    body.append(table);
    const change = el('filter').value ? '' : trendFinding(dash,trendModes.complaints);
    if (change) body.append(node('p','Доля отрицательных отзывов. ' + change,'trendFinding'));
  }
  el('reportMethod').open = false;
  prepareAnalysis();
  setReportPage(analysis);
  report.showModal();
  report.scrollTop = 0;
}
