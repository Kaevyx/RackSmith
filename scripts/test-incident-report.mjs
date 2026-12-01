import assert from 'node:assert/strict';
import {selectIncidents,incidentStatus,incidentCsv} from '../lib/incident-report.mjs';
const base={entry_id:'fixture',started_at:'2026-12-01T08:00:00.000Z',cause:'DNS lookup failed',last_error:'DNS lookup failed',resolution:null,resolved_at:null};
const incidents=[
 {...base,id:'1',name:'DNS 2',confirmed_at:'2026-12-01T08:01:00.000Z',duration_seconds:3600},
 {...base,id:'2',name:'Proxmox',confirmed_at:'2026-12-01T09:01:00.000Z',resolved_at:'2026-12-01T09:05:00.000Z',duration_seconds:300,resolution:'recovery'},
 {...base,id:'3',name:'DNS 10',confirmed_at:'2026-12-01T10:01:00.000Z',resolved_at:'2026-12-01T10:05:00.000Z',duration_seconds:600,resolution:'maintenance'},
];
assert.equal(selectIncidents(incidents,{status:'open'}).length,1);
assert.deepEqual(selectIncidents(incidents,{status:'recovered'}).map(i=>i.id),['2']);
assert.equal(selectIncidents(incidents,{status:'closed'}).length,2);
assert.deepEqual(selectIncidents(incidents,{query:'  PROXMOX '}).map(i=>i.id),['2']);
assert.equal(selectIncidents(incidents,{query:'lookup'}).length,3);
assert.equal(selectIncidents(incidents,{query:'missing'}).length,0);
assert.deepEqual(selectIncidents(incidents,{sort:'oldest'}).map(i=>i.id),['1','2','3']);
assert.deepEqual(selectIncidents(incidents,{sort:'longest'}).map(i=>i.id),['1','3','2']);
assert.deepEqual(selectIncidents(incidents,{sort:'name'}).map(i=>i.name),['DNS 2','DNS 10','Proxmox']);
assert.deepEqual(incidents.map(i=>i.id),['1','2','3'],'sorting must not mutate state');
assert.equal(incidentStatus(incidents[2]),'Closed for Maintenance');
assert.equal(incidentStatus({...incidents[2],resolution:'configuration'}),'Endpoint Changed');
const filtered=selectIncidents(incidents,{query:'Proxmox'}),csv=incidentCsv(filtered);
assert.equal(csv.split('\r\n').length,3);
assert.ok(csv.includes('Started (UTC)'));assert.ok(csv.includes('2026-12-01T09:05:00.000Z'));
assert.ok(!csv.includes('DNS 2'));
const dangerous=incidentCsv([{...incidents[0],name:'=HYPERLINK("https://example.org")',cause:'line 1\nline 2, "quoted"',last_error:' \t+SUM(1,2)'}]);
assert.ok(dangerous.includes('"\'=HYPERLINK(""https://example.org"")"'));
assert.ok(dangerous.includes('"line 1\nline 2, ""quoted"""'));
assert.ok(dangerous.includes('"\' \t+SUM(1,2)"'));
assert.equal(incidentCsv([]).split('\r\n').length,2);
console.log('Incident reports: filters, natural sorting, immutable input, statuses, filtered CSV, UTC timestamps and spreadsheet formula escaping passed.');
