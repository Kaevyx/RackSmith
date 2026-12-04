import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=ts.transpileModule(fs.readFileSync(new URL('../lib/notification-events.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {eventTitle,eventDescription,newHealthEvents}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const first={id:'1',entry_id:'entry',name:'Test Server',status:'online',previous:null,error:null,checked_at:'2026-11-14T01:00:00Z'};
const offline={...first,id:'2',status:'offline',previous:'online',error:'Timed out'};
const recovery={...first,id:'3',previous:'offline'};
assert.match(eventTitle(offline),/Went Offline/);assert.match(eventTitle(recovery),/Back Online/);assert.match(eventDescription(first),/First recorded/);assert.equal(eventDescription(offline),'Timed out');
assert.deepEqual(newHealthEvents([recovery,offline,first],new Set(['1'])).map(e=>e.id),['2','3']);
assert.deepEqual(newHealthEvents([recovery,offline,first],new Set(['1','2','3'])),[]);
const certificate={...first,kind:'certificate',status:'warning',error:'Certificate expires within 7 days.'};assert.match(eventTitle(certificate),/Certificate Alert/);assert.equal(eventDescription(certificate),'Certificate expires within 7 days.');
console.log('Notification tests passed: first checks, outage/recovery labels, new-event ordering, and replay suppression.');

const backup={...first,kind:'backup',name:'Scheduled Backup',error:'Backup completed successfully.'};assert.match(eventTitle(backup),/Completed Successfully/);assert.equal(eventDescription(backup),backup.error);assert.match(eventTitle({...backup,status:'warning'}),/Failed/);

const peerAlert={...offline,kind:'netbird',name:'Example Peer'};assert.match(eventTitle(peerAlert),/NetBird Peer Offline/);assert.match(eventTitle({...peerAlert,status:'online'}),/Peer Reconnected/);
