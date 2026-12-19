const fs=require('node:fs'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8');
const dir='datasets/ozon/';
const samples=require('./split-ozon.cjs')(dir+'test.csv');
const ids=new Set(),sizes={};
for(const [part,rows] of Object.entries(samples)){
 const products=new Set(rows.map(r=>r.product));
 for(const id of products){assert(!ids.has(id));ids.add(id)}
 sizes[part]={products:products.size,n:rows.length,counts:[0,1,2].map(i=>rows.filter(r=>r.label===i).length)};
 fs.writeFileSync(dir+part+'-products.json',JSON.stringify([...products]));
}
function metrics(matrix){
 const sum=a=>a.reduce((s,n)=>s+n,0),n=sum(matrix.map(sum)),tp=matrix.map((r,i)=>r[i]);
 const recall=tp.map((v,i)=>v/sum(matrix[i]));
 const macro=sum(tp.map((v,i)=>2*v/(sum(matrix[i])+sum(matrix.map(r=>r[i])))))/3;
 return {matrix,n,accuracy:sum(tp)/n,macro,recall};
}
const models=['control','candidate'].map(name=>JSON.parse(read(dir+name+'.json')));
assert.deepEqual(models[0].englishModel,models[1].englishModel);
const results=models.map(m=>{
 const predict=new Function(...Object.keys(m),read('core.js')+'\n'+read('score.js')+'\nreturn predict;')(...Object.values(m));
 const matrix=Array.from({length:3},()=>[0,0,0]);
 for(const r of samples.test)matrix[r.label][predict(r.text)]++;
 return Object.fromEntries([...m.checkedSources,{name:'Ozon',matrix}].map(s=>[s.name,metrics(s.matrix)]));
});
const comparison={sizes,classes:['positive','neutral','negative'],control:results[0],candidate:results[1]};
for(const k of Object.keys(results[0])){
 const [a,b]=results.map(r=>r[k]);
 assert.deepEqual(a.matrix.map(r=>r.reduce((x,y)=>x+y)),b.matrix.map(r=>r.reduce((x,y)=>x+y)));
 console.log(k,...[a,b].map(m=>[m.accuracy,m.macro,...m.recall].map(x=>x.toFixed(5)).join(' ')));
}
console.log(sizes,results.map(x=>x.Ozon.matrix));
fs.writeFileSync('docs/ozon-comparison.json',JSON.stringify(comparison,null,2)+'\n');
const candidate=models[1];
candidate.trainingSummary=candidate.trainingSummary.map(s=>({...s,prior:results[0][s.name],current:results[1][s.name]}));
candidate.checkedSources=Object.entries(results[1]).map(([name,value])=>({name,matrix:value.matrix}));
candidate.report=results[1].RuReviews;
fs.writeFileSync(dir+'verified.json',JSON.stringify(candidate));
const csv=['product;date;rating;text'];
for(const row of samples.test)csv.push([row.product,row.date,row.rating,row.text].map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';'));
fs.writeFileSync(dir+'holdout.csv','\ufeff'+csv.join('\n'));
