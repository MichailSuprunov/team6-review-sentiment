const classes = ['Положительный', 'Нейтральный', 'Отрицательный'];
const positive = /^(отлич|хорош|супер|замечатель|прекрас|удобн|удобен|понрав|рекоменд|совету|довол|доволен|идеаль|порад|лучш|вежлив|спасиб|классн|качествен|вовремя|быстр|нрав)/u;
const negative = /^(плох|ужас|отврат|разочар|слома|брак|недовол|хам|нахам|опозд|порва|разби|трещин|худш|игнор|завис|возврат|бесполез|задерж|потерял|долго)/u;
function tokens(text) {
  return text.toLowerCase().replaceAll('ё','е').match(/[а-яa-z0-9]+|[.!?,]/gu) || [];
}
function polarity(words, i) {
  const word = words[i];
  const negated = i > 0 && ['не', 'без', 'нет'].includes(words[i-1]);
  if (positive.test(word)) return negated ? -1 : 1;
  if (negative.test(word)) return negated ? 1 : -1;
  if (negated && /^(работа|достав|подош|получ|стоит)/u.test(word)) return -1;
  return 0;
}
function baseline(text) {
  const words = tokens(text);
  const score = words.reduce((sum, _, i) => sum + polarity(words, i), 0);
  return score === 0 ? 1 : score > 0 ? 0 : 2;
}
function features(text) {
  const counts = new Map(), words = tokens(text);
  function add(key, weight) { counts.set(key, (counts.get(key) || 0) + weight); }
  words.forEach((word, i) => {
    if (/^[.!?,]$/.test(word)) return;
    add('w/' + word, 1);
    if (i) add('b/' + words[i-1] + ' ' + word, 0.8);
    if (word.length >= 4) add('p/' + word.slice(0,4), 0.75);
    const val = polarity(words, i);
    if (val) add('эмоция/' + val, 2);
  });
  return counts;
}

