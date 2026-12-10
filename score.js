function encode(text) {
  const result=[];
  let norm=0;
  const extract = featureProfile === 'extended' ? extendedFeatures : features;
  for(const [key,n] of extract(text)){
    const j=vocab[key];if(typeof j!=='number')continue;
    const z=n*weights[j][0]; result.push([j,z]);norm+=z*z;
  }
  norm=Math.sqrt(norm)||1;
  for(const entry of result)entry[1]/=norm;
  return result;
}
function scoreText(text) {
  const x=encode(text);
  if(!x.length)return null;
  const scores=bias.slice();
  for(const [j,z] of x)for(let k=0;k<3;k++)scores[k]+=weights[j][k+1]*z;
  return scores;
}
function hasOnePositiveAmidComplaint(text) {
  const description = text.toLowerCase().replaceAll('ё', 'е');
  const solePositive = /(?:^|[^а-я])(?:(?:единственный|единственное)\s*(?:плюс|достоинство|\+)|из плюсов только)(?![а-я])/u;
  const clearComplaint = /(?:^|[^а-я])(?:(?:а|просто|полный)\s+(?:ужас|кошмар)(?![а-я])|висит мешком|разошелся шов|просто отвратительно)/u;
  return solePositive.test(description) && clearComplaint.test(description);
}
function predict(text) {
  if (typeof englishModel !== 'undefined' && englishModel) {
    const latin = (text.match(/[a-z]/gi) || []).length;
    const cyrillic = (text.match(/[а-яё]/gi) || []).length;
    if (latin > cyrillic) return predictEnglish(text, englishModel);
  }
  const scores = scoreText(text);
  if (!scores) return 1;
  const label = scores.indexOf(Math.max(...scores));
  return label === 1 && hasOnePositiveAmidComplaint(text) ? 2 : label;
}

function predictEnglish(text, model) {
  const scores = model.bias.slice();
  const sums = [0, 0, 0];
  let norm = 0;
  for (const [key, count] of englishFeatures(text)) {
    const index = model.vocab[key];
    if (typeof index !== 'number') continue;
    const weights = model.weights[index];
    const value = count * weights[0];
    norm += value * value;
    for (let k = 0; k < 3; k++) sums[k] += value * weights[k + 1];
  }
  if (!norm) return 1;
  for (let k = 0; k < 3; k++) scores[k] += sums[k] / Math.sqrt(norm);
  return scores.indexOf(Math.max(...scores));
}
