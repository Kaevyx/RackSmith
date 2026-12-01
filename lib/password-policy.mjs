export function passwordAssessment(value=''){
 const length=value.length>=16&&value.length<=128;
 const characters=value.length>0&&/^[A-Za-z0-9_!@%.+:/=-]+$/.test(value);
 const simple=value.length>0&&(new Set(value.toLowerCase()).size<5||/^(password|racksmith|admin|qwerty|letmein|welcome|123456|abcdef)[0-9!._-]*$/i.test(value));
 const checks=[{label:'16–128 characters',met:length},{label:'Only supported letters, numbers and symbols',met:characters},{label:'Avoid common passwords and repeated characters',met:value.length>0&&!simple}];
 let score=(value.length>=16?1:0)+(value.length>=20?1:0)+(value.length>=24?1:0)+([/[a-z]/,/[A-Z]/,/[0-9]/,/[_!@%.+:/=-]/].filter(r=>r.test(value)).length>=3?1:0)+(value.length>=32?1:0);
 score=Math.min(4,score);
 if(!length||!characters||simple)score=0;
 const strength=value.length===0?'Not Entered':score<=1?'Weak':score===2?'Fair':score===3?'Good':'Strong';
 return {valid:checks.every(x=>x.met),checks,score,strength};
}
