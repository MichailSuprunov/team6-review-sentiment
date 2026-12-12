function analyticsCsv(dash, total) {
  const values = [['Раздел','Показатель','Значение','Количество','База для доли','Доля, %']];
  const info = (section,metric,value) => values.push([section,metric,value,'','','']);
  const measure = (section,metric,count,base,detail='') => {
    const percent = base ? (Math.round(count/base*1000)/10).toLocaleString('ru-RU',{useGrouping:false}) : '';
    values.push([section,metric,detail,count,base,percent]);
  };
  const selectedLabel = id => el(id).selectedOptions[0]?.textContent || '';
  info('Фильтры','Товар или источник',selectedLabel('sellerProduct'));
  info('Фильтры','Тема',selectedLabel('listTopic'));
  if (el('listTopic').value) info('Фильтры','Оценка темы',selectedLabel('topicAngle'));
  info('Фильтры','Тональность',selectedLabel('filter'));
  info('Фильтры','Период',el('dateSummary').textContent);
  if (listPeriod) info('Фильтры','Период на графике',periodName(listPeriod,listPeriod.interval,true));
  if (el('reviewSearch').value) info('Фильтры','Поиск по тексту',el('reviewSearch').value);
  if (selectedFinding) info('Фильтры','Наблюдение',findingPath(selectedFinding));
  info('Сводка','Всего записей',total);
  info('Сводка','С текстом',dash.texts);
  info('Сводка','Без текста',total-dash.texts);
  info('Сводка','Тексты без даты',dash.texts-dash.dated);
  toneNames.forEach((name,i)=>measure('Тональность',name,dash.tones[i],total));
  if (sentimentDashboard !== dash) toneNames.forEach((name,i) =>
    measure('Тональность на диаграмме (до фильтра по тональности)',name,sentimentDashboard.tones[i],sentimentDashboard.total));
  for (const item of findings.issues) {
    measure('Что проверить',item.title,item.count,dash.texts,item.action);
  }
  for (const item of findings.strengths) {
    measure('Что ценят покупатели',item.title,item.count,dash.texts,item.topic);
  }
  const findingTopic = mixedFinding(dash);
  if (findingTopic) measure('Жалобы в положительных отзывах',findingTopic.name,findingTopic.inPositive,dash.tones[0],'Среди положительных отзывов');
  function writeTopics(section,data) {
    for (const t of data.topics) {
      for (const [field,label] of [['mentions','Упоминания'],['complaints','Жалобы'],['praise','Похвала']])
        measure(section,t.name,t[field],data.texts,label);
    }
  }
  writeTopics('Темы',dash);
  if (topicDashboard !== dash) writeTopics('Темы на диаграмме (до фильтра по теме)',topicDashboard);
  info('Динамика','Группировка',selectedLabel('interval'));
  const mode = timelineMode();
  info('Динамика','Показатель',mode.title);
  const finding = dash.dated ? trendFinding(dash,mode) : 'Нет отзывов с датой.';
  if (finding) info('Динамика','Вывод',finding);
  for (const period of dash.periods) {
    const caption = periodName(period,el('interval').value,true);
    values.push(['Динамика',trendModes.mentions.label,caption,period.total,'','']);
    for (const trend of [trendModes.praise,trendModes.complaints]) {
      measure('Динамика',trend.label,period[trend.field],period.total,caption);
    }
  }
  if (el('report').open && comparisons.length) {
    info('Разбор жалоб','Область','Все тексты выбранного источника до фильтров');
    const settings = el('changeControls').hidden ? {date:''} : changeSettings();
    if (settings.date) {
      info('Изменение товара','Дата',settings.date);
      info('Изменение товара','Дней с каждой стороны',settings.days);
    }
    for (const {item,withIssue,withoutIssue,rates} of comparisons) {
      measure('Негатив с жалобой',item.title,withIssue.count,withIssue.total);
      measure('Негатив без жалобы',item.title,withoutIssue.count,withoutIssue.total);
      info('Разница в доле негатива',item.title,signedPoints(withoutIssue,withIssue));
      if (settings.date) for (const [label,before,after] of rates) {
        measure(label+' до',item.title,before.count,before.total);
        measure(label+' после',item.title,after.count,after.total);
        info(label+' · изменение',item.title,signedPoints(before,after));
      }
    }
  }
  function cell(value) {
    let text = String(value);
    if (/^\s*[=+@-]/u.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"','""') + '"';
  }
  return '\uFEFF' + values.map(row=>row.map(cell).join(';')).join('\r\n') + '\r\n';
}
function downloadAnalytics() {
  if (!matchingRows.length || !currentDashboard) return;
  const file = new Blob([analyticsCsv(currentDashboard,matchingRows.length)],{type:'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  const today = new Date();
  const day = [today.getFullYear(),today.getMonth()+1,today.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
  a.download = 'Аналитика отзывов '+day+'.csv';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
