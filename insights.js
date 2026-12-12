const verificationSources = typeof checkedSources !== 'undefined' ? checkedSources :
  [...(trainingSummary || [{name:'RuReviews',current:report}]),...(typeof englishModel === 'undefined' ? [] : englishModel.summary)]
    .map(source => ({name:source.name,matrix:source.current.matrix}));

function showQuality() {
  const local = el('qualitySource').value === 'local';
  let matrix;
  const mismatches = [];
  if (local) {
    matrix = Array.from({length:3},()=>[0,0,0]);
    for (const row of historyRows) {
      if (!row.rating || row.label == null || row.corpus) continue;
      if (el('sellerProduct').value && productKey(row) !== el('sellerProduct').value) continue;
      const expected = row.rating >= 4 ? 0 : row.rating <= 2 ? 2 : 1;
      matrix[expected][row.label]++;
      if (row.label !== expected && mismatches.length < 10) mismatches.push([row.text,row.rating,classes[row.label]]);
    }
  } else {
    matrix = verificationSources[Number(el('qualitySource').value)].matrix;
  }
  const total = sum(matrix.map(sum));
  const correct = sum(matrix.map((row,i)=>row[i]));
  el('qualityScore').textContent = total ? share(correct,total) : 'Нет оценок';
  el('qualityBase').textContent = total ? countFormat.format(correct)+' совпадений из '+countFormat.format(total) :
    'Нужны тексты с оценкой от 1 до 5 в выбранном источнике.';
  el('qualityOrigin').textContent = local ?
    'Все загруженные тексты с оценкой для выбранного товара или источника, до остальных фильтров. Сравнение со звёздами: 4–5 — положительные, 3 — нейтральные, 1–2 — отрицательные.' :
    'Отложенная выборка. Метки отражают разметку источника, которая может расходиться со смыслом текста.';
  table(el('classQuality'),['Прогноз','Совпало','Точность','Полнота'],matrix.map((row,i)=>{
    const predicted = sum(matrix.map(r=>r[i]));
    return [classes[i],countFormat.format(row[i])+' из '+countFormat.format(predicted),share(row[i],predicted),share(row[i],sum(row))];
  }));
  table(el('matrix'),['Разметка / прогноз',...classes],matrix.map((row,i)=>[classes[i],...row]));
  el('classQuality').hidden = el('matrixDetails').hidden = !total;
  el('localCases').hidden = !mismatches.length;
  if (mismatches.length) table(el('mismatches'),['Отзыв','Звёзды','Прогноз'],mismatches);
}
function openQuality() {
  showQuality();
  el('quality').open = true;
  requestAnimationFrame(()=>el('quality').scrollIntoView({block:'start',behavior:reducedMotion.matches ? 'instant' : 'smooth'}));
}
function signedPoints(a,b) {
  if (!a.total || !b.total) return '—';
  const difference = Math.round(1000*(b.count/b.total-a.count/a.total))/10;
  return (difference > 0 ? '+' : '') + countFormat.format(difference) + ' п. п.';
}
function ratioText(value) {
  if (!value.total) return 'Нет данных';
  return countFormat.format(value.count)+' из '+countFormat.format(value.total)+' · '+share(value.count,value.total);
}
function ratioBar(label,value) {
  const line = node('div','','ratioLine');
  line.append(node('span',label),node('strong',ratioText(value)),stackedChart([value.count],value.total,['segment2']));
  return line;
}
const changesByProduct = new Map();
let analysisRows = [], issues = [], comparisons = [];
function issueOptions(rows) {
  const found = new Map();
  for (const row of rows) {
    for (const tag of row.tags) {
      if (!tagHasMetric(tag,'complaints')) continue;
      if (!found.has(tag.name)) found.set(tag.name,{title:tag.name,topic:tag.name,field:'complaints'});
    }
    for (const rule of reasonsFor(row)) {
      if (rule[1] !== '-' || found.has(rule[0])) continue;
      const topic = aspectList.find(group => group[3].includes(rule))[0];
      found.set(rule[0],{title:rule[0],topic,field:'complaints',rule});
    }
  }
  return [...found.values()].sort((a,b)=>a.topic.localeCompare(b.topic,'ru') || Number(!!a.rule)-Number(!!b.rule));
}
function changeSettings() {
  const key = el('sellerProduct').value;
  if (changesByProduct.has(key)) return changesByProduct.get(key);
  try {
    const saved = JSON.parse(localStorage.getItem('review-change:'+location.pathname+':'+key));
    if (saved && [7,14,30].includes(saved.days) && (!saved.date || parseDate(saved.date))) return saved;
  } catch {}
  return {date:'',days:14};
}
function summarizeIssues(rows,items,settings) {
  const change = Date.parse(settings.date);
  const windowSize = settings.days*oneDay;
  const from = settings.date ? isoDate(change-windowSize) : '';
  const until = settings.date ? isoDate(change+windowSize) : '';
  const group = () => ({total:0,negative:0});
  const all = group(), before = group(), after = group();
  const stats = items.map(item=>({item,withIssue:group(),before:group(),after:group()}));
  const byTopic = new Map(stats.filter(s=>!s.item.rule).map(s=>[s.item.topic,s]));
  const byRule = new Map(stats.filter(s=>s.item.rule).map(s=>[s.item.rule,s]));
  function add(bucket,row) {
    bucket.total++;
    if (row.label === 2) bucket.negative++;
  }
  for (const row of rows) {
    add(all,row);
    const period = settings.date && row.date >= from && row.date < until ?
      row.date < settings.date ? 'before' : 'after' : '';
    if (period) add(period === 'before' ? before : after,row);
    function record(stat) {
      add(stat.withIssue,row);
      if (period) add(stat[period],row);
    }
    for (const tag of row.tags) if (tagHasMetric(tag,'complaints')) record(byTopic.get(tag.name));
    for (const rule of reasonsFor(row)) if (rule[1] === '-') record(byRule.get(rule));
  }
  const ratio = (count,total)=>({count,total});
  return stats.map(stat=>({
    item:stat.item,
    withIssue:ratio(stat.withIssue.negative,stat.withIssue.total),
    withoutIssue:ratio(all.negative-stat.withIssue.negative,all.total-stat.withIssue.total),
    rates:[
      ['Жалобы на эту проблему',ratio(stat.before.total,before.total),ratio(stat.after.total,after.total)],
      ['Все отрицательные отзывы',ratio(before.negative,before.total),ratio(after.negative,after.total)]
    ]
  }));
}
function drawComparison() {
  const result = el('analysisResult');
  result.replaceChildren();
  const selected = comparisons.find(row=>row.item.title === el('issueSelect').value);
  if (!selected) return;
  const {withIssue,withoutIssue,rates} = selected;
  result.append(node('h3','Доля отрицательных отзывов'),
    ratioBar('С этой жалобой',withIssue),ratioBar('Без неё',withoutIssue));
  const difference = signedPoints(withoutIssue,withIssue);
  const sparse = Math.min(withIssue.total,withoutIssue.total) < 10;
  result.append(node('p',difference === '—' ? 'Для сравнения нужны отзывы и с жалобой, и без неё.' :
    'Разница '+difference+(sparse ? ' В одной из групп меньше 10 текстов.' : ''),'analysisNote'));
  result.append(node('p','Это связь с общей тональностью текста. На неё могут влиять другие жалобы в том же отзыве.','hint'));
  const settings = changeSettings();
  if (!settings.date || el('changeControls').hidden) return;
  const event = Date.parse(settings.date);
  const date = offset => new Date(event+offset*oneDay).toLocaleDateString('ru-RU',{timeZone:'UTC'});
  result.append(node('h3','До и после изменения'),
    node('p',date(-settings.days)+' – '+date(-1)+'  /  '+date(0)+' – '+date(settings.days-1),'hint'));
  const summary = node('div','','beforeAfter');
  table(summary,['Показатель','До','После','Разница'],rates.map(([name,a,b])=>[name,ratioText(a),ratioText(b),signedPoints(a,b)]));
  result.append(summary);
  const size = Math.min(rates[0][1].total,rates[0][2].total);
  if (size < 10) result.append(node('p',size ? 'Меньше 10 текстов в одном из периодов. Вывод предварительный.' :
    'Нет датированных текстов с одной или обеих сторон. Выберите другую дату или период.','analysisNote'));
  result.append(node('p','День изменения входит в период «После». Учитываются только датированные тексты. Разница может зависеть от сезонности и состава покупателей.','hint'));
}
function prepareAnalysis() {
  const product = el('sellerProduct').value;
  analysisRows = historyRows.filter(row=>row.label != null && (!product || productKey(row)===product));
  issues = issueOptions(analysisRows);
  const preferred = selectedFinding?.field === 'complaints' ? selectedFinding.title :
    findings.issues[0]?.title || el('listTopic').value;
  setOptions(el('issueSelect'),issues.map(item=>[item.title,item.rule ? item.topic+' / '+item.title : item.title]),'',preferred);
  const dated = analysisRows.some(r=>r.date);
  el('analysisBody').hidden = !issues.length;
  el('noIssues').hidden = Boolean(issues.length);
  el('changeControls').hidden = !dated;
  el('missingDates').hidden = dated;
  const settings = dated ? changeSettings() : {date:'',days:14};
  el('changeDate').value = settings.date;
  el('changeWindow').value = String(settings.days);
  comparisons = summarizeIssues(analysisRows,issues,settings);
  drawComparison();
}
function updateChange() {
  const date = el('changeDate').value;
  if (!el('changeDate').checkValidity()) {
    el('changeDate').reportValidity();
    el('changeDate').value = changeSettings().date;
    return;
  }
  const settings = {date,days:Number(el('changeWindow').value)};
  const key = el('sellerProduct').value;
  changesByProduct.set(key,settings);
  try { localStorage.setItem('review-change:'+location.pathname+':'+key,JSON.stringify(settings)); } catch {}
  comparisons = summarizeIssues(analysisRows,issues,settings);
  drawComparison();
}
function setReportPage(analysis) {
  el('reportSummary').hidden = analysis;
  el('reportAnalysis').hidden = !analysis;
  el('overviewTab').setAttribute('aria-pressed',String(!analysis));
  el('analysisTab').setAttribute('aria-pressed',String(analysis));
  el('reportScope').textContent = analysis ?
    el('sellerProduct').selectedOptions[0].textContent+' · Все тексты до фильтров ('+countFormat.format(analysisRows.length)+')' : reportScope();
  el('report').scrollTop = 0;
}
