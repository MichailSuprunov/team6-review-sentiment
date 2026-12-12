// node build.cjs path/to/women-clothing-accessories.3-class.balanced.csv [output.html]
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const {loadCorpus, trainExpanded, reviewKey, chooseOffsets}=require('./training.cjs');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const core=read('core.js'), ui=read('app.js'), template=read('app.html');
const raw=fs.readFileSync(process.argv[2]);
const scoreSource=read('score.js');
const option=name=>{
  const index=process.argv.indexOf(name, 3);
  if(index<0)return null;
  const value=process.argv[index+1];
  if(!value || value.startsWith('--')) throw Error('Missing argument for '+name);
  return value;
};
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
function splitRussian() {
  const records=parseTsv(raw.toString('utf8').replace(/\r\n?/g,'\n'));
  records.shift();
  const unique=new Map();
  for(const [text,tag] of records){
    const label={positive:0,neautral:1,neutral:1,negative:2}[tag];
    if(label===undefined)throw Error('Unknown label: '+tag);
    const key=reviewKey(text);
    if(!key)continue;
    if(!unique.has(key))unique.set(key,{text,label});
    else if(unique.get(key).label!==label)unique.get(key).label=-1;
  }
  let seed=6006;
  function shuffle(a){
    for(let i=a.length-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const j=Math.floor(seed/2**32*(i+1));[a[i],a[j]]=[a[j],a[i]];}
    return a;
  }
  const train=[],hold=[],expandedRu=[],validationRu=[];
  for(let label=0;label<3;label++){
    const group=shuffle([...unique.values()].filter(r=>r.label===label));
    if(group.length<7000)throw Error('Insufficient data');
    train.push(...group.slice(0,6000));hold.push(...group.slice(6000,7000));
    validationRu.push(...group.slice(7000,8000));
    expandedRu.push(...group.slice(0,6000), ...group.slice(8000));
  }
  shuffle(train); shuffle(hold);
  return {train,hold,expandedRu,validationRu,unique,shuffle};
}
function trainModels() {
  const {train,hold,expandedRu,validationRu,unique,shuffle}=splitRussian();
  const {features,extendedFeatures,baseline}=new Function(core+';return {features,extendedFeatures,baseline}')();
  const df=new Map();
  for(const row of train)for(const k of features(row.text).keys())df.set(k,1+(df.get(k)||0));
  const vocab=Object.create(null),weights=[];
  for(const [key,n] of df)if(n>=4){vocab[key]=weights.length;weights.push([1+Math.log((1+train.length)/(n+1)),0,0,0]);}
  const bias=[0,0,0];
  const makeScorer=new Function('vocab','weights','bias','features','extendedFeatures','featureProfile',scoreSource+';return {encode,predict,scoreText,hasOnePositiveAmidComplaint}');
  const {encode,predict}=makeScorer(vocab,weights,bias,features,extendedFeatures,'original');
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
  function evaluate(fn, rows=hold, rowInput=false){
    const matrix=Array.from({length:3},()=>[0,0,0]);
    for(const r of rows)matrix[r.label][fn(rowInput ? r : r.text)]++;
    return {n:rows.length,matrix,macro:matrix.reduce((s,r,k)=>s+2*r[k]/(r.reduce((a,b)=>a+b)+matrix.reduce((a,b)=>a+b[k],0)),0)/3};
  }
  const baseReport=evaluate(baseline), previous=evaluate(predict), test=hold.slice(0,24);
  let model={vocab,weights,bias,baseReport,report:previous,test,featureProfile:'original',trainingSummary:null};
  const kaspi=option('--kaspi'), geo=option('--geo');
  if (kaspi || geo) {
    if (!kaspi || !geo) throw Error('Supply both --kaspi and --geo for expanded training');
    const occupied=new Set(unique.keys());
    const product=loadCorpus(kaspi,occupied,shuffle,46000);
    const services=loadCorpus(geo,occupied,shuffle,46000);
    const sources=[
      {name:'RuReviews', train:expandedRu, validation:validationRu, test:hold},
      {name:'Kaspi', ...product},
      {name:'Яндекс Карты', ...services}
    ];
    const counts=sources.map(({name,train,validation,test})=>({name, train:train.length, validation:validation.length, test:test.length}));
    console.log('Expanded model:', JSON.stringify(counts));
    const trained=trainExpanded(sources.flatMap(source=>source.train),extendedFeatures,shuffle);
    const updated=makeScorer(trained.vocab,trained.weights,trained.bias,features,extendedFeatures,'extended');
    const calibration=chooseOffsets(sources.map(source=>source.validation), updated.scoreText, updated.hasOnePositiveAmidComplaint, predict, evaluate);
    trained.bias.forEach((value,i)=>trained.bias[i]=Number((value+calibration.offsets[i]).toFixed(5)));
    const evaluations=sources.map(({name,train,test})=>({
      name, train:train.length, test:test.length, prior:evaluate(predict,test), current:evaluate(updated.predict,test)
    }));
    model={...model,...trained,featureProfile:'extended',report:evaluations[0].current,trainingSummary:evaluations,calibration};
  }
  return model;
}
const cache=option('--model');
const model=cache ? JSON.parse(fs.readFileSync(cache,'utf8')) : trainModels();
const englishModelPath=option('--english-model');
if (englishModelPath) {
  delete model.checkedSources;
  model.englishModel=JSON.parse(fs.readFileSync(englishModelPath,'utf8'));
}
const verificationDir=option('--verify-data');
if (verificationDir) {
  const {splitEnglish}=require('./train-english.cjs');
  const {train,hold,unique,shuffle}=splitRussian();
  // Replay the original shuffle sequence before drawing the Kaspi and Geo splits.
  for(let epoch=0;epoch<12;epoch++) shuffle(train);
  const seen=new Set(unique.keys());
  const product=loadCorpus(path.join(verificationDir,'kaspi.jsonl'),seen,shuffle,46000);
  const services=loadCorpus(path.join(verificationDir,'geo.jsonl'),seen,shuffle,46000);
  const {amazonTest,clothing,yelpTest}=splitEnglish(verificationDir);
  const predict=new Function('vocab','weights','bias','featureProfile','englishModel',
    core+'\n'+scoreSource+'\nreturn predict;')(model.vocab,model.weights,model.bias,model.featureProfile,model.englishModel);
  const sources=[...model.trainingSummary,...model.englishModel.summary];
  model.checkedSources=[hold,product.test,services.test,amazonTest,clothing.test,yelpTest].map((rows,index)=>{
    const source=sources[index];
    if(rows.length!==source.test) throw Error('Unexpected test size for '+source.name);
    const matrix=Array.from({length:3},()=>[0,0,0]);
    for(const row of rows) matrix[row.label][predict(row.text)]++;
    return {name:source.name,matrix};
  });
}
const modelOutput=option('--save-model');
if(modelOutput) fs.writeFileSync(modelOutput,JSON.stringify(model));
const data=Object.entries(model).map(([k,v])=>'const '+k+'='+JSON.stringify(v).replaceAll('<','\\u003c')+';').join('\n');
const bundledCorpus=process.argv.includes('--include-dataset')
  ? require('node:zlib').gzipSync(raw).toString('base64')
  : null;
let result=template
  .replace('/* STYLE */',()=>read('ui.css'))
  .replace('/* MODEL */',()=>core+'\n'+data+'\n'+scoreSource)
  .replace('/* REVIEWS */',()=>read('reviews.js'))
  .replace('/* DASHBOARD */',()=>read('dashboard.js'))
  .replace('/* CORPUS */',()=>`const bundledCorpus = ${JSON.stringify(bundledCorpus)};`)
  .replace('/* ASPECTS */',()=>read('aspects.js'))
  .replace('/* INSIGHTS */',()=>read('insights.js'))
  .replace('/* REPORT */',()=>read('report.js'))
  .replace('/* EXPORT */',()=>read('export.js'))
  .replace('/* APP */',()=>ui);
if (bundledCorpus || model.trainingSummary) {
  result+='\n<!-- RuReviews · https://github.com/sismetanin/rureviews\n'+read('RuReviews-LICENSE.txt')+'\n-->\n';
}
if (model.trainingSummary) {
  const notices=[
    ['Kaspi reviews', 'https://github.com/akanat/russian_reviews_dataset', 'licenses/Kaspi-MIT.txt'],
    ['Geo Reviews Dataset 2023', 'https://github.com/yandex/geo-reviews-dataset-2023', 'licenses/Yandex-MIT.txt']
  ];
  for (const [name, url, license] of notices) {
    result+='\n<!-- '+name+' · '+url+'\n'+read(license).replace(/\r\n/g,'\n')+'\n-->\n';
  }
}
const output=process.argv[3];
fs.writeFileSync(output && !output.startsWith('--') ? output : 'Анализ отзывов.html',result);
console.log(JSON.stringify({sha256:crypto.createHash('sha256').update(raw).digest('hex'),features:model.weights.length,
  baseReport:model.baseReport, report:model.report, trainingSummary:model.trainingSummary}));
