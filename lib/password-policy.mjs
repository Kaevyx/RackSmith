import {ZxcvbnFactory} from '@zxcvbn-ts/core';
import * as common from '@zxcvbn-ts/language-common';
import * as english from '@zxcvbn-ts/language-en';
const estimator=new ZxcvbnFactory({translations:english.translations,graphs:common.adjacencyGraphs,dictionary:{...common.dictionary,...english.dictionary},maxLength:128});
const context=['racksmith','homelab','administrator','correcthorsebatterystaple'];
function repeatedBlock(value){
 const normalized=value.toLowerCase().replace(/[^a-z0-9]/g,'');
 if(!normalized)return true;
 for(let size=1;size<=Math.floor(normalized.length/2);size++)if(normalized.length%size===0&&normalized.slice(0,size).repeat(normalized.length/size)===normalized)return true;
 return false;
}
export function passwordAssessment(value=''){
 const length=value.length>=16&&value.length<=128;
 const characters=value.length>0&&/^[A-Za-z0-9_!@%.+:/=-]+$/.test(value);
 const letters=value.toLowerCase().replace(/[^a-z]/g,'');
 const repeated=value.length>0&&value.length<=128&&(new Set(value.toLowerCase()).size<5||repeatedBlock(value)||letters.length>=6&&repeatedBlock(letters));
 // Never return/log the estimator result: it includes the original password.
 const result=length&&characters&&!repeated?estimator.check(value,context):null;
 const core=value.replace(/^[0-9_!@%.+:/=-]+|[0-9_!@%.+:/=-]+$/g,'');
 const predictableAffixes=!!result&&core.length>0&&core!==value&&estimator.check(core,context).score<3;
 const score=predictableAffixes?0:result?.score??0;
 const checks=[{label:'16–128 characters',met:length},{label:'Only supported letters, numbers and symbols',met:characters},{label:'No repeated phrases or character blocks',met:value.length>0&&!repeated},{label:'Rated Good or Strong, avoiding common words and predictable patterns',met:score>=3}];
 const strength=value.length===0?'Not Entered':score<=1?'Weak':score===2?'Fair':score===3?'Good':'Strong';
 const valid=checks.every(x=>x.met);
 const feedback=!value?'':!length?'Use 16–128 characters.':!characters?'Use only the supported letters, numbers and symbols.':repeated?'Use distinct words or a generated password instead of repeating the same phrase or character block.':predictableAffixes?'Adding numbers or symbols to a common word does not make a suitable password. Use several unrelated words or a generated password.':score<3?(result?.feedback.warning||'This password is too predictable. Use several unrelated words or a unique generated password.'):'';
 return {valid,checks,score,strength,feedback};
}
