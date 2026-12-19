const fs=require('node:fs');
const {reviewKey}=require('./training.cjs');
const readReviews=new Function(fs.readFileSync(__dirname+'/reviews.js','utf8')+';return readReviews')();
module.exports=function splitOzon(file,occupied=new Set()){
 const groups=new Map(),seen=new Set(),total=[0,0,0];
 for(const row of readReviews(fs.readFileSync(file,'utf8'))){
  const key=reviewKey(row.text);
  if(!row.product||!row.rating||!key||seen.has(key)||occupied.has(key))throw Error('Use the cleaned Ozon sample without duplicates or corpus overlap');
  seen.add(key);
  const label=row.rating>=4?0:row.rating===3?1:2;
  if(!groups.has(row.product))groups.set(row.product,[]);
  groups.get(row.product).push({text:row.text,label,product:row.product,rating:row.rating,date:row.date});
  total[label]++;
 }
 // Allocate whole products, balancing class counts without looking at model outputs.
 const splits=[.70,.15,.15].map(r=>({target:total.map(n=>n*r),counts:[0,0,0],rows:[]}));
 for(const rows of [...groups.values()].sort((a,b)=>b.length-a.length||Number(a[0].product)-Number(b[0].product))){
  const delta=[0,0,0];for(const row of rows)delta[row.label]++;
  const cost=s=>delta.reduce((sum,n,i)=>sum+(2*(s.counts[i]-s.target[i])*n+n*n)/total[i],0);
  const dest=splits.reduce((a,b)=>cost(a)<=cost(b)?a:b);
  delta.forEach((v,i)=>dest.counts[i]+=v);
  dest.rows.push(...rows);
 }
 if(splits.some(s=>s.counts.includes(0)))throw Error('Missing class');
 return {train:splits[0].rows,validation:splits[1].rows,test:splits[2].rows};
};
