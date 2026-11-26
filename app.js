function parseTable(input) {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = text.split('\n')[0];
  const sep = [';', ',', '\t'].find(s => first.split(s).some(h => /^(text|отзыв)$/i.test(h.replaceAll('"','').trim()))) || ',';
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  for (let i=0; i<text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i+1] === '"') {field += '"'; i++;}
      else {quoted = false; closed = true;}
    } else if (c === sep || c === '\n') {
      row.push(field); field = ''; closed = false;
      if (c === '\n') {rows.push(row); row = [];}
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (closed || c === '"') throw Error('Проверьте кавычки и разделитель в CSV.');
    else field += c;
  }
  if (quoted) throw Error('В CSV осталась незакрытая кавычка.');
  row.push(field); rows.push(row);
  const header = rows.shift();
  const column = header.findIndex(s => /^(отзыв|text)$/i.test(s.trim()));
  if (column < 0) throw Error('В первой строке CSV нужен заголовок «отзыв» или «text».');
  const reviews = [];
  for (const [i,r] of rows.entries()) {
    if (!r.some(v => v.trim())) continue;
    if (r.length !== header.length) throw Error('Проверьте число полей в записи № ' + (i+1) + '.');
    const review = r[column].trim();
    if (review.length > 10000) throw Error('В записи № ' + (i+1) + ' больше 10 000 символов.');
    if (review) reviews.push(review);
  }
  if (!reviews.length) throw Error('В файле нет отзывов.');
  return reviews;
}
const el = id => document.getElementById(id);
function table(container, headers, rows) {
  const t = document.createElement('table');
  const tr = t.createTHead().insertRow();
  headers.forEach(h => { const th = document.createElement('th'); th.textContent=h; tr.append(th); });
  const body = t.createTBody();
  rows.forEach(row => {const r = body.insertRow(); row.forEach(x => r.insertCell().textContent=x);});
  container.replaceChildren(t);
}

table(el('metrics'), ['Метод','Macro-F1'], [['Словарный метод',baseReport.macro.toFixed(3)],['TF-IDF и логистическая регрессия',report.macro.toFixed(3)]]);
table(el('matrix'), ['Разметка / прогноз',...classes], report.matrix.map((r,i)=>[classes[i],...r]));
table(el('cases'), ['Отзыв','Разметка','Прогноз модели'],test.map(r=>[r.text,classes[r.label],classes[predict(r.text)]]));
function navigate(quality) {
  el('analysis').hidden=quality; el('quality').hidden=!quality;
  el('qualityNav').setAttribute('aria-pressed',String(quality));
  el('analyzeNav').setAttribute('aria-pressed',String(!quality));
}
el('qualityNav').onclick=()=>navigate(true);
el('analyzeNav').onclick=()=>navigate(false);
classes.forEach((s,i)=>el('filter').add(new Option(s,String(i))));
const storageKey='baknin-team6-reviews-v1';
let historyRows=[], page=0;
try {
  const saved=JSON.parse(localStorage.getItem(storageKey)||'[]');
  historyRows=saved.filter(r=>r && typeof r.text==='string' && Number.isInteger(r.label) && classes[r.label]);
} catch { el('storageNote').textContent='История браузера недоступна. Результаты можно скачать в CSV.'; }
function selected() {
  const f=el('filter').value;
  return f==='' ? historyRows : historyRows.filter(r=>r.label===Number(f));
}
function render() {
  const rows=selected(), counts=[0,0,0];
  historyRows.forEach(r=>counts[r.label]++);
  el('totals').textContent='Всего '+historyRows.length+' · Положительных '+counts[0]+' · Нейтральных '+counts[1]+' · Отрицательных '+counts[2];
  const body=el('results'); body.replaceChildren();
  for(const item of rows.slice(page*25,(page+1)*25)) {
    const row=body.insertRow(); row.insertCell().textContent=item.text;
    const tag=document.createElement('span'); tag.className='tag c'+item.label;
    tag.textContent=classes[item.label]; row.insertCell().append(tag);
  }
  el('empty').textContent=rows.length ? '' : historyRows.length ? 'Отзывов с такой тональностью пока нет.' : 'Введите отзыв или выберите CSV, чтобы увидеть результат.';
  el('pager').hidden=rows.length<=25;
  el('prev').disabled=page===0; el('next').disabled=(page+1)*25>=rows.length;
  el('page').textContent=(page+1)+' / '+Math.ceil(rows.length/25);
  el('download').disabled=!rows.length;
}
function addReviews(texts) {
  const added=texts.map(text=>({text,label:predict(text)}));
  historyRows=added.concat(historyRows);
  try {localStorage.setItem(storageKey,JSON.stringify(historyRows));}
  catch {el('storageNote').textContent='Браузер не смог сохранить историю. Скачайте результаты перед закрытием страницы.';}
  page=0; el('filter').value=''; render();
  el('status').textContent=added.length===1 ? 'Результат — '+classes[added[0].label].toLowerCase()+' отзыв.' : 'Обработано отзывов — '+added.length+'.';
}
el('run').onclick=()=>{
  const value=el('review').value.trim();
  if (!value) {el('status').textContent='Введите текст отзыва.'; el('review').focus(); return;}
  addReviews([value]); el('review').value='';
};
el('upload').onchange=async event=>{
  const file=event.target.files[0]; if(!file) return;
  try {
    if(file.size>2*1024*1024) throw Error('Для одного импорта выберите файл до 2 МБ.');
    const data=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    addReviews(parseTable(data));
  } catch(e) { el('status').textContent=e instanceof TypeError ? 'Сохраните CSV в кодировке UTF-8.' : e.message; }
  event.target.value='';
};
function csvCell(value) {
  const safe=/^[\s]*[=+@-]/.test(value) ? "'"+value : value;
  return '"'+safe.replaceAll('"','""')+'"';
}
el('download').onclick=()=>{
  const lines=selected().map(r=>[r.text,classes[r.label]].map(csvCell).join(';'));
  const url=URL.createObjectURL(new Blob(['\uFEFFотзыв;тональность\r\n'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a'); link.href=url; link.download='результаты.csv'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
};
el('filter').onchange=()=>{page=0;render();};
el('prev').onclick=()=>{page--;render();}; el('next').onclick=()=>{page++;render();};
render();

