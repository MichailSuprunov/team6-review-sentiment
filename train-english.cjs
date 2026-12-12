const fs = require('node:fs');
const path = require('node:path');
const { loadCorpus, trainExpanded, reviewKey } = require('./training.cjs');

function splitEnglish(dataDir) {
  let seed = 6710;
  function shuffle(rows) {
    for (let i = rows.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(seed / 2 ** 32 * (i + 1));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    return rows;
  }
  const seen = new Set();
  function read(split) {
    const rows = new Map();
    for (const line of fs.readFileSync(path.join(dataDir, split + '.jsonl'), 'utf8').trim().split('\n')) {
      const [text, label] = JSON.parse(line);
      const key = reviewKey(text);
      if (!key || seen.has(key)) continue;
      const prior = rows.get(key);
      if (!prior) rows.set(key, { text, label });
      else if (prior.label !== label) prior.label = -1;
    }
    for (const key of rows.keys()) seen.add(key);
    return [...rows.values()].filter(row => row.label >= 0);
  }
  function evaluate(rows, classifier) {
    const matrix = Array.from({ length: 3 }, () => [0, 0, 0]);
    for (const row of rows) matrix[row.label][classifier(row.text)]++;
    const macro = matrix.reduce((sum, row, i) => {
      const denom = row.reduce((a,b) => a+b, 0) + matrix.reduce((n, other) => n + other[i], 0);
      return sum + (denom ? 2 * row[i] / denom : 0);
    }, 0) / 3;
    return { n: rows.length, macro, matrix };
  }
  const amazonTest = read('amazon-test');
  const yelpTest = read('yelp-test');
  const amazonVal = read('amazon-val');
  const amazonTrain = read('amazon-train');
  const clothing = loadCorpus(path.join(dataDir, 'clothing.jsonl'), seen, shuffle, 30000);
  return {amazonTest,yelpTest,amazonVal,amazonTrain,clothing,shuffle};
}
module.exports = {splitEnglish};

if (require.main === module) {
  const [dataDir, output] = process.argv.slice(2);
  if (!dataDir || !output) throw Error('Usage: node train-english.cjs <dataset directory> <model.json>');
  const readLocal = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
  const { englishFeatures, predictEnglish } = new Function(
    readLocal('core.js') + '\n' + readLocal('score.js') + '\nreturn { englishFeatures, predictEnglish };'
  )();
  const {amazonTest,yelpTest,amazonVal,amazonTrain,clothing,shuffle}=splitEnglish(dataDir);
  const train = amazonTrain.concat(clothing.train);
  console.log('English training rows:', train.length);
  const model = trainExpanded(train, englishFeatures, shuffle);
  const baseline = text => /\b(?:awful|terrible|horrible|worst|disappointed|broke|broken|refund)\b/i.test(text) ? 2 :
    /\b(?:excellent|amazing|perfect|love|great|recommend)\b/i.test(text) ? 0 : 1;
  const stats = [
    ['Amazon MARC', amazonTrain, amazonTest],
    ['Women’s E-Commerce Clothing', clothing.train, clothing.test],
    ['Yelp Full', [], yelpTest],
  ];
  model.summary = stats.map(([name, training, test]) => ({
    name, train: training.length, test: test.length,
    baseline: evaluate(test, baseline),
    current: evaluate(test, text => predictEnglish(text, model)),
  }));
  model.validation = evaluate(amazonVal.concat(clothing.validation), text => predictEnglish(text, model));
  fs.writeFileSync(output, JSON.stringify(model));
  console.log(JSON.stringify(model.summary));
}
