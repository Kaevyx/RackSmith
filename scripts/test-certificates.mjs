import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {ensureHealthSchema} from '../lib/health-runner.mjs';
import {trackCertificate,certificateMilestone} from '../lib/certificate-monitor.mjs';
const schema='test_certificates_'+randomUUID().replaceAll('-',''),admin=new Pool({connectionString:process.env.DATABASE_URL,max:1});
let pool;
try{
 await admin.query(`CREATE SCHEMA "${schema}"`);pool=new Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`,max:2});await ensureHealthSchema(pool);
 const id=randomUUID(),entry={id,url:'https://certificate.example.test',type:'Custom',maintenance_until:null};
 await pool.query("INSERT INTO entries(id,name,kind,type,url) VALUES($1,'Certificate Fixture','server','Custom',$2)",[id,entry.url]);
 const now=new Date('2026-12-01T12:00:00Z'),expires=new Date('2026-12-21T12:00:00Z');
 const result={diagnostics:{tls:{status:'warning',expiresAt:expires.toISOString(),issuer:'Fixture CA'}}};
 assert.equal(certificateMilestone(expires,now),30);assert.equal(certificateMilestone(expires,new Date('2026-12-10T12:00:00Z')),14);assert.equal(certificateMilestone(expires,expires),0);
 const count=async()=>Number((await pool.query('SELECT count(*) AS n FROM certificate_events')).rows[0].n);
 await trackCertificate(pool,entry,result,now);await trackCertificate(pool,entry,result,now);assert.equal(await count(),1);
 await trackCertificate(pool,entry,result,new Date('2026-12-10T12:00:00Z'));assert.equal(await count(),2);
 await trackCertificate(pool,{...entry,maintenance_until:new Date('2026-12-25')},result,new Date('2026-12-16'));assert.equal(await count(),2);
 await trackCertificate(pool,entry,result,new Date('2026-12-16'));assert.equal(await count(),3);
 await trackCertificate(pool,entry,{diagnostics:{tls:{status:'fail'}}},new Date('2026-12-22'));assert.equal(await count(),4);
 assert.equal((await pool.query('SELECT expires_at FROM monitored_certificates')).rows[0].expires_at.toISOString(),expires.toISOString());
 await trackCertificate(pool,entry,{diagnostics:{tls:{status:'pass',expiresAt:'2027-06-01T12:00:00Z',issuer:'Renewed CA'}}},new Date('2026-12-22'));assert.equal(await count(),4);
 await trackCertificate(pool,{...entry,url:'https://changed.example.test'},{diagnostics:{}},new Date('2027-06-02'));assert.equal(await count(),4);
 console.log('Certificate tests passed: 30/14/7/expiry milestones, deduplication, maintenance, last-verified retention, renewal and changed-target isolation.');
}finally{await pool?.end();await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.end()}
