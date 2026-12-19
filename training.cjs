const fs = require('node:fs');

function reviewKey(text) {
  return text.toLowerCase().replaceAll('ё', 'е').replace(/[^а-яa-z0-9]+/gu, ' ').trim();
}

function hashGroup(group) {
  let hash = 2166136261;
  for (let i = 0; i < group.length; i++) hash = Math.imul(hash ^ group.charCodeAt(i), 16777619);
  return hash >>> 0;
}

function loadCorpus(file, occupied, shuffle, limit) {
  const unique = new Map();
  for (const line of fs.readFileSync(file, 'utf8').trim().split('\n')) {
    const [text, label, group] = JSON.parse(line);
    const key = reviewKey(text);
    if (!key || occupied.has(key)) continue;
    const previous = unique.get(key);
    if (previous && previous.label !== label) previous.label = -1;
    if (!previous) unique.set(key, { text, label, group: group || key });
  }
  const training = [[], [], []], validation = [[], [], []], tests = [[], [], []];
  for (const [key, row] of unique) {
    occupied.add(key);
    if (row.label < 0) continue;
    const bucket = hashGroup(row.group) % 100;
    const split = bucket < 7 ? tests : bucket < 14 ? validation : training;
    split[row.label].push({ text: row.text, label: row.label });
  }
  if ([...training, ...tests, ...validation].some(rows => !rows.length)) throw Error('A class is missing after splitting ' + file);
  return {
    train: training.flatMap(group => shuffle(group).slice(0, limit)),
    validation: validation.flatMap(group => shuffle(group).slice(0, 1000)),
    test: tests.flatMap(group => shuffle(group).slice(0, 1000))
  };
}

function trainExpanded(rows, feature, shuffle) {
  const df = new Map();
  for (const row of rows) {
    for (const key of feature(row.text).keys()) df.set(key, (df.get(key) || 0) + 1);
  }
  const common = [...df].filter(([, count]) => count >= 5).sort((a, b) => b[1] - a[1]).slice(0, 110000);
  df.clear();
  const vocab = Object.create(null);
  const idf = Float32Array.from(common, ([key, count], i) => {
    vocab[key] = i;
    return 1 + Math.log((1 + rows.length) / (count + 1));
  });
  const weights = [new Float32Array(idf.length), new Float32Array(idf.length), new Float32Array(idf.length)];
  const [positive, neutral, negative] = weights;
  const bias = [0, 0, 0], classCounts = [0, 0, 0];
  const vectors = rows.map(row => {
    const indices = [], values = [];
    let squares = 0;
    for (const [key, count] of feature(row.text)) {
      const index = vocab[key];
      if (index === undefined) continue;
      const value = count * idf[index];
      indices.push(index);
      values.push(value);
      squares += value * value;
    }
    classCounts[row.label]++;
    const divisor = Math.sqrt(squares) || 1;
    return { indices: Int32Array.from(indices), values: Float32Array.from(values, value => value / divisor), label: row.label };
  });
  const classWeights = classCounts.map(count => (rows.length / (3 * count)) ** 0.45);
  for (let epoch = 0; epoch < 8; epoch++) {
    const learningRate = 0.20 / (1 + 0.24 * epoch);
    for (const {indices, values, label} of shuffle(vectors)) {
      let a = bias[0], b = bias[1], c = bias[2];
      for (let i = 0; i < indices.length; i++) {
        const index = indices[i], value = values[i];
        a += positive[index] * value;
        b += neutral[index] * value;
        c += negative[index] * value;
      }
      const max = Math.max(a, b, c);
      a = Math.exp(a - max); b = Math.exp(b - max); c = Math.exp(c - max);
      const total = a + b + c;
      const rate = learningRate * classWeights[label];
      const da = rate * ((label === 0 ? 1 : 0) - a / total);
      const db = rate * ((label === 1 ? 1 : 0) - b / total);
      const dc = rate * ((label === 2 ? 1 : 0) - c / total);
      bias[0] += da; bias[1] += db; bias[2] += dc;
      for (let i = 0; i < indices.length; i++) {
        const index = indices[i], value = values[i];
        positive[index] += da * value;
        neutral[index] += db * value;
        negative[index] += dc * value;
      }
    }
    console.log('Expanded model training', epoch + 1, '/ 8');
  }
  function rounded(value) { return Number(value.toFixed(5)); }
  return {
    vocab,
    weights: Array.from(idf, (value, i) => [value, positive[i], neutral[i], negative[i]].map(rounded)),
    bias: bias.map(rounded)
  };
}

function chooseOffsets(validationSets, scoreText, specialCase, previous, evaluate) {
  const weightedDomains = validationSets.length === 4 ? [0.3375,0.225,0.1875,0.25] : [0.45, 0.30, 0.25];
  const target = evaluate(previous, validationSets[0]).matrix[2];
  const minRecall = target[2] / target.reduce((sum, count) => sum + count, 0);
  const prepared = validationSets.map(rows => rows.map(row => ({
    label: row.label, scores: scoreText(row.text), complaint: specialCase(row.text)
  })));
  let best = null;
  for (let neutralStep = -15; neutralStep <= 15; neutralStep++) {
    for (let negativeStep = -5; negativeStep <= 24; negativeStep++) {
      const neutral = neutralStep / 20, negative = negativeStep / 20;
      const results = prepared.map(rows => evaluate(row => {
        if (!row.scores) return 1;
        const [a, b, c] = row.scores;
        const n = b + neutral, m = c + negative;
        if (a >= n && a >= m) return 0;
        if (m > n) return 2;
        return row.complaint ? 2 : 1;
      }, rows, true));
      const actual = results[0].matrix[2];
      const recall = actual[2] / actual.reduce((sum, count) => sum + count, 0);
      if (recall < minRecall) continue;
      const objective = results.reduce((sum, result, i) => sum + result.macro * weightedDomains[i], 0);
      if (!best || objective > best.objective) best = { offsets: [0, neutral, negative], objective, minRecall, recall };
    }
  }
  if (!best) throw Error('No validation offsets preserve negative recall for RuReviews.');
  return best;
}

module.exports = { loadCorpus, trainExpanded, reviewKey, chooseOffsets };
