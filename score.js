function encode(text) {
  const result=[];
  let norm=0;
  for(const [key,n] of features(text)){
    const j=vocab[key];if(typeof j!=='number')continue;
    const z=n*weights[j][0]; result.push([j,z]);norm+=z*z;
  }
  norm=Math.sqrt(norm)||1;
  for(const entry of result)entry[1]/=norm;
  return result;
}
function predict(text) {
  const x=encode(text);
  if(!x.length)return 1;
  const scores=bias.slice();
  for(const [j,z] of x)for(let k=0;k<3;k++)scores[k]+=weights[j][k+1]*z;
  return scores.indexOf(Math.max(...scores));
}
