const reviewFields = {
  text: ['отзыв', 'текст', 'text', 'review'],
  product: ['товар', 'объект', 'услуга', 'product'],
  seller: ['продавец', 'seller'],
  category: ['категория', 'category'],
  variant: ['вариант', 'variant'],
  rating: ['оценка', 'звезды', 'rating'],
  date: ['дата', 'date'],
  id: ['id', 'идентификатор']
};
const topicRules = [
  ['Размер и посадка', /^(размер|посадк|маломер|большемер|сидит|сидят|сел[аи]?|жмет|велик|тесн|подош)/u],
  ['Ткань и материал', /^(ткан|материал|просвеч|колет|колюч|линя|катыш|мягк)/u],
  ['Цвет', /^(цвет|оттен)/u],
  ['Пошив и сборка', /^(шов|шв[а-ы]|строчк|нитк|пошив|сборк|брак|разошл|оторв)/u],
  ['Доставка', /^(достав|курьер|опозд|привез|задерж)/u],
  ['Упаковка', /^(упаков|коробк|пакет|помят)/u],
  ['Цена', /^(цен[аеыу]|ценник|дешев|дорог|переплат)/u],
  ['Батарея и зарядка', /^(заряд|батаре|аккумулятор|разряж)/u],
  ['Работа устройства', /^(устройств|нагрев|греет|завис|перегрев|сломал)/u],
  ['Обслуживание', /^(персонал|вежлив|сотрудник|мастер|сервис|поддержк|нахам)/u],
  ['Срок выполнения', /^(срок|ожидани|вовремя|ждал|ждала)/u]
];
const topicLabels = ['Похвала', 'Упоминание', 'Жалоба', 'Смешанная оценка'];
const topicPositive = /^(мягк|ровн|крепк|цел[аоы]|удоб|идеаль|приятн|стойк|подош)/u;
const topicNegative = /^(маломер|большемер|жмет|тесн|велик|просвеч|колюч|колет|линя|катыш|разошл|оторв|помят|смят|порв|дорог|крив|слаб|разряж|перегрев|тонковат|затянул)/u;
function normalized(value) {
  return value.trim().toLowerCase().replaceAll('ё', 'е');
}
function parseDate(value) {
  if (!value) return '';
  const dot = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  const iso = dot ? [dot[3], dot[2], dot[1]].join('-') : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const date = new Date(iso);
  return Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== iso ? '' : iso;
}
function csvRecords(text, sep, headerOnly = false) {
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === sep || c === '\n') {
      row.push(field);
      field = '';
      closed = false;
      if (c === '\n') {
        rows.push(row);
        if (headerOnly) return rows;
        row = [];
      }
    } else if (c === '"' && !field && !closed) {
      quoted = true;
    } else if (closed || c === '"') {
      throw Error('Проверьте кавычки и разделитель в CSV.');
    } else {
      field += c;
    }
  }
  if (quoted) throw Error('В CSV осталась незакрытая кавычка.');
  row.push(field);
  rows.push(row);
  return rows;
}
function readReviews(input) {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '');
  const formats = [];
  for (const sep of [';', ',', '\t']) {
    try {
      const [header] = csvRecords(text, sep, true);
      const columns = header.map(normalized);
      const positions = Object.fromEntries(Object.entries(reviewFields).map(([field, aliases]) =>
        [field, columns.findIndex(column => aliases.includes(column))]));
      if (positions.text >= 0 || positions.rating >= 0) {
        const score = Object.values(positions).filter(index => index >= 0).length;
        formats.push({ sep, width: header.length, positions, score });
      }
    } catch { /* Try the other supported separators. */ }
  }
  const format = formats.sort((a, b) => b.score - a.score || b.width - a.width)[0];
  if (!format) throw Error('В заголовке CSV нужен столбец «отзыв», «text» или «оценка».');
  const rows = csvRecords(text, format.sep);
  rows.shift();
  const reviews = [];
  for (const [i, row] of rows.entries()) {
    if (!row.some(value => value.trim())) continue;
    const location = 'Запись № ' + (i + 1) + '. ';
    if (row.length !== format.width) throw Error(location + 'Проверьте число полей.');
    const review = Object.fromEntries(Object.entries(format.positions).map(([key, index]) =>
      [key, index < 0 ? '' : row[index].trim()]));
    if (review.text.length > 10000) throw Error(location + 'Максимальная длина отзыва — 10 000 символов.');
    if (review.rating && !/^[1-5]$/.test(review.rating)) throw Error(location + 'Оценка должна быть целым числом от 1 до 5.');
    if (review.date && !parseDate(review.date)) throw Error(location + 'Введите дату в формате ГГГГ-ММ-ДД или ДД.ММ.ГГГГ.');
    review.rating = review.rating ? Number(review.rating) : null;
    review.date = parseDate(review.date);
    if (review.text || review.rating !== null) reviews.push(review);
  }
  if (!reviews.length) throw Error('В файле нет текстов отзывов или оценок.');
  return reviews;
}
function labelTopics(text) {
  const found = new Map();
  const parts = normalized(text).split(/[.!?;\n]+|(?:,\s*|\s+)(?:но|зато|однако|а)(?:\s+|$)/u);
  for (const part of parts) {
    const words = tokens(part);
    const mentions = [];
    for (const [name, pattern] of topicRules) {
      for (const [index, word] of words.entries()) if (pattern.test(word)) mentions.push({ name, index });
    }
    for (const { name } of mentions) if (!found.has(name)) found.set(name, { positive: false, negative: false });
    words.forEach((word, index) => {
      let cue = polarity(words, index);
      const direction = ['не', 'без', 'нет'].includes(words[index - 1]) ? -1 : 1;
      if (!cue && topicPositive.test(word)) cue = direction;
      if (!cue && topicNegative.test(word)) cue = -direction;
      if (!cue || !mentions.length) return;
      const distance = Math.min(...mentions.map(mention => Math.abs(mention.index - index)));
      if (distance > 4) return;
      const nearest = new Set(mentions.filter(mention => Math.abs(mention.index - index) === distance).map(mention => mention.name));
      if (nearest.size !== 1) return;
      const state = found.get(nearest.values().next().value);
      if (cue > 0) state.positive = true;
      else state.negative = true;
    });
  }
  return [...found].map(([name, state]) => ({
    name,
    tone: state.positive && state.negative ? 3 : state.positive ? 0 : state.negative ? 2 : 1
  }));
}
function analyzeReview(row) {
  const label = row.text ? predict(row.text) : null;
  const tags = labelTopics(row.text);
  return { ...row, label, tags };
}
function productKey(row) {
  if (!row.product) return '';
  return JSON.stringify([row.category, row.product, row.seller].map(value => normalized(value || '')));
}
function comparisonStats(rows) {
  const stats = { texts: 0, tones: [0, 0, 0], rated: 0, ratingTotal: 0, topics: new Map() };
  for (const row of rows) {
    if (row.rating != null) {
      stats.rated++;
      stats.ratingTotal += row.rating;
    }
    if (row.label == null) continue;
    stats.texts++;
    stats.tones[row.label]++;
    for (const { name, tone } of row.tags) {
      const counts = stats.topics.get(name) || { mentions: 0, praise: 0, complaints: 0 };
      counts.mentions++;
      if (tone === 0 || tone === 3) counts.praise++;
      if (tone === 0 && row.text.length <= 135 && !counts.example) counts.example = row.text;
      if (tone >= 2) counts.complaints++;
      stats.topics.set(name, counts);
    }
  }
  return stats;
}
