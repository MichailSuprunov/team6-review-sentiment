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
module.exports=parseTsv;
