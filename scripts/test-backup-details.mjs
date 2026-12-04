import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
const encode=value=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
let source=ts.transpileModule(fs.readFileSync(new URL('../app/backup-details.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
source=source.replace(/from ['"]react['"]/g,'from '+JSON.stringify(import.meta.resolve('react'))).replace(/from ['"]react\/jsx-runtime['"]/g,'from '+JSON.stringify(import.meta.resolve('react/jsx-runtime'))).replace(/from ['"]lucide-react['"]/g,'from '+JSON.stringify(import.meta.resolve('lucide-react'))).replace(/from ['"]\.\/display-preferences['"]/g,'from '+JSON.stringify(encode("export const useDateFormats=()=>({UK_DATE_TIME:{timeZone:'Europe/London'}})")));
const {default:Details,backupSource,backupDescription}=await import(encode(source));
const item={id:'fixture',kind:'installation',bytes:1024,createdAt:'2026-12-03T17:00:00Z',complete:true,files:[{name:'database.dump',bytes:512}],metadata:{source:'update',status:'failed'}};
assert.equal(backupSource(item),'Update Safety Backup');
let html=renderToStaticMarkup(React.createElement(Details,{item,onClose(){}}));assert.match(html,/Failed/);assert.match(html,/Update Safety Backup/);assert.match(html,/database.dump/);
html=renderToStaticMarkup(React.createElement(Details,{item:{...item,complete:true,metadata:{}},onClose(){}}));assert.match(html,/Not Confirmed/);assert.match(html,/Source Not Recorded/);
html=renderToStaticMarkup(React.createElement(Details,{run:{id:'failed',source:'scheduled',status:'failed',message:'No backup created.'},onClose(){}}));assert.match(html,/Scheduled Backup/);assert.match(html,/No backup created/);
console.log('Backup details: failed/scheduled/update triggers, safe file summary and honest legacy states passed.');

assert.match(backupDescription({...item,metadata:{source:'update',fromVersion:'1.6.0',toVersion:'1.7.0'}}),/from v1.6.0 to v1.7.0/);assert.match(backupDescription(item),/target version was not recorded/);assert.match(backupDescription({...item,metadata:{source:'scheduled'}}),/backup schedule/);assert.match(backupDescription({...item,metadata:{}}),/not recorded/);
