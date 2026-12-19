const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(f,'utf8');
const dir=process.argv[2]||'datasets';
const model=JSON.parse(read(process.argv[3]));
const {predict,readReviews}=new Function(...Object.keys(model),[read('core.js'),read('score.js'),read('reviews.js'),'return {predict,readReviews}'].join('\n'))(...Object.values(model));
const rows=readReviews(read('datasets/ozon/reviews.csv'));
const key=s=>s.toLowerCase().replaceAll('ё','е').replace(/[^а-яa-z0-9]+/g,' ').trim();
const unique=new Map(), conflicts=new Set();
for(const row of rows){
 const k=key(row.text);if(!k||!row.rating)continue;
 const label=row.rating>=4?0:row.rating===3?1:2;
 if(unique.has(k)&&unique.get(k).label!==label)conflicts.add(k);
 else if(!unique.has(k))unique.set(k,{row,label});
}
for(const k of conflicts)unique.delete(k);
const before=unique.size;
for(const [text] of require('./parse-tsv.cjs')(read(process.argv[4]||'rureviews.tsv').replace(/\r\n?/g,'\n')).slice(1))unique.delete(key(text));
for(const name of ['kaspi','geo','amazon-train','clothing','amazon-val','amazon-test','yelp-test']){
 for(const line of read(path.join(dir,name+'.jsonl')).split('\n'))if(line.trim())unique.delete(key(JSON.parse(line)[0]));
}
const matrix=Array.from({length:3},()=>[0,0,0]);
const csv=['product;date;rating;text'];
for(const {row,label} of unique.values()){
 matrix[label][predict(row.text)]++;
 csv.push([row.product,row.date,row.rating,row.text].map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';'));
}
const sum=a=>a.reduce((x,y)=>x+y,0);
const tp=matrix.map((r,i)=>r[i]);
const f1=tp.map((n,i)=>2*n/(sum(matrix[i])+sum(matrix.map(r=>r[i]))||1));
const result={source:'Ozon',records:rows.length,products:new Set(rows.map(r=>r.product)).size,withText:rows.filter(r=>r.text).length,conflictingGroups:conflicts.size,overlaps:before-unique.size,test:unique.size,classes:['positive','neutral','negative'],matrix,accuracy:sum(tp)/unique.size,macroF1:sum(f1)/3,majority:Math.max(...matrix.map(sum))/unique.size};
if(readReviews(csv.join('\n')).length!==unique.size)throw Error('CSV mismatch');
fs.writeFileSync('datasets/ozon/test.csv','\ufeff'+csv.join('\n'));
fs.writeFileSync('docs/ozon-results.json',JSON.stringify(result,null,2)+'\n');
console.log(result);
