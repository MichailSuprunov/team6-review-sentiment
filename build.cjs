// node build.cjs path/to/women-clothing-accessories.3-class.balanced.csv [output.html]
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const core=read('core.js'), ui=read('app.js'), template=read('app.html');
const raw=fs.readFileSync(process.argv[2]);
function parseTsv(s) {
  const rows=[]; let fields=[],field='',quoted=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(quoted && c==='"' && s[i+1]==='"'){field+='"';i++;}
    else if(c==='"' && (quoted || field===''))quoted=!quoted;
    else if(!quoted && (c==='\t'||c==='\n')){
      fields.push(field);field='';
      if(c==='\n'){rows.push(fields);fields=[];}
    } else field+=c;
  }
  if(quoted)throw Error('Unclosed quote');
  if(field || fields.length){fields.push(field);rows.push(fields);}
  return rows;
}
const records=parseTsv(raw.toString('utf8').replace(/\r\n?/g,'\n'));
records.shift();
const unique=new Map();
for(const [text,tag] of records){
  const label={positive:0,neautral:1,neutral:1,negative:2}[tag];
  if(label===undefined)throw Error('Unknown label: '+tag);
  const key=text.toLowerCase().replaceAll('ё','е').replace(/[^а-яa-z0-9]+/gu,' ').trim();
  if(!key)continue;
  if(!unique.has(key))unique.set(key,{text,label});
  else if(unique.get(key).label!==label)unique.get(key).label=-1;
}
let seed=6006;
function shuffle(a){
  for(let i=a.length-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const j=Math.floor(seed/2**32*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
const train=[],hold=[];
for(let label=0;label<3;label++){
  const group=shuffle([...unique.values()].filter(r=>r.label===label));
  if(group.length<7000)throw Error('Insufficient data');
  train.push(...group.slice(0,6000));hold.push(...group.slice(6000,7000));
}
shuffle(train); shuffle(hold);
const {features,baseline}=new Function(core+';return {features,baseline}')();
const df=new Map();
for(const row of train)for(const k of features(row.text).keys())df.set(k,1+(df.get(k)||0));
const vocab=Object.create(null),weights=[];
for(const [key,n] of df)if(n>=4){vocab[key]=weights.length;weights.push([1+Math.log((1+train.length)/(n+1)),0,0,0]);}
const bias=[0,0,0];
const scoreSource=read('score.js');
const {encode,predict}=new Function('vocab','weights','bias','features',scoreSource+';return {encode,predict}')(vocab,weights,bias,features);
const vectors=train.map(r=>({x:encode(r.text),y:r.label}));
for(let epoch=0;epoch<12;epoch++){
  const rate=0.24/(1+epoch*0.18);
  for(const {x,y} of shuffle(vectors)){
    const logits=bias.slice();
    for(const [j,z] of x)for(let k=0;k<3;k++)logits[k]+=weights[j][k+1]*z;
    const exp=logits.map(a=>Math.exp(a-Math.max(...logits))),sum=exp.reduce((a,b)=>a+b,0);
    for(let k=0;k<3;k++){
      const step=rate*((y===k?1:0)-exp[k]/sum);bias[k]+=step;
      for(const [j,z] of x)weights[j][k+1]+=step*z;
    }
  }
}
for(const w of weights)for(let k=0;k<w.length;k++)w[k]=Number(w[k].toFixed(5));
function evaluate(fn){
  const matrix=Array.from({length:3},()=>[0,0,0]);
  for(const r of hold)matrix[r.label][fn(r.text)]++;
  return {matrix,macro:matrix.reduce((s,r,k)=>s+2*r[k]/(r.reduce((a,b)=>a+b)+matrix.reduce((a,b)=>a+b[k],0)),0)/3};
}
const baseReport=evaluate(baseline), report=evaluate(predict), test=hold.slice(0,24);
const data=Object.entries({vocab,weights,bias,baseReport,report,test}).map(([k,v])=>'const '+k+'='+JSON.stringify(v).replaceAll('<','\\u003c')+';').join('\n');
const result=template.replace('/* MODEL */',()=>core+'\n'+data+'\n'+scoreSource).replace('/* APP */',()=>ui);
fs.writeFileSync(process.argv[3]||'Анализ отзывов.html',result);
console.log({records:records.length,sha256:crypto.createHash('sha256').update(raw).digest('hex'),features:weights.length,baseReport,report,matrix:report.matrix});
