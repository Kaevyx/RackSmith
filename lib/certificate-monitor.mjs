export async function ensureCertificateSchema(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS monitored_certificates (entry_id UUID PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,target_url TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,issuer TEXT,last_verified_at TIMESTAMPTZ NOT NULL)`);
 await pool.query(`CREATE TABLE IF NOT EXISTS certificate_events (id BIGSERIAL PRIMARY KEY,entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE,target_url TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,milestone INTEGER NOT NULL,message TEXT NOT NULL,checked_at TIMESTAMPTZ NOT NULL,UNIQUE(entry_id,target_url,expires_at,milestone))`);
}
export function certificateMilestone(expiresAt,now){
 const remaining=Date.parse(expiresAt)-new Date(now).getTime();
 if(!Number.isFinite(remaining))return null;
 if(remaining<=0)return 0;
 const days=remaining/86400000;
 return days<=7?7:days<=14?14:days<=30?30:null;
}
export async function trackCertificate(client,entry,result,now){
 if(!entry.url.startsWith('https:')||entry.type.toLowerCase()==='postgresql')return;
 const tls=result.diagnostics?.tls;
 if(tls?.expiresAt&&['pass','warning'].includes(tls.status)&&Number.isFinite(Date.parse(tls.expiresAt))){
  await client.query(`INSERT INTO monitored_certificates(entry_id,target_url,expires_at,issuer,last_verified_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(entry_id) DO UPDATE SET target_url=EXCLUDED.target_url,expires_at=EXCLUDED.expires_at,issuer=EXCLUDED.issuer,last_verified_at=EXCLUDED.last_verified_at`,[entry.id,entry.url,tls.expiresAt,tls.issuer||null,now]);
 }
 if(entry.maintenance_until&&new Date(entry.maintenance_until)>new Date(now))return;
 const certificate=(await client.query('SELECT * FROM monitored_certificates WHERE entry_id=$1 AND target_url=$2',[entry.id,entry.url])).rows[0];
 if(!certificate)return;
 const milestone=certificateMilestone(certificate.expires_at,now);
 if(milestone===null)return;
 const message=milestone===0?'The last verified HTTPS certificate has expired. Check renewal and run Check Now.':`HTTPS certificate expires within ${milestone} days. Check automatic renewal before it expires.`;
 await client.query(`INSERT INTO certificate_events(entry_id,target_url,expires_at,milestone,message,checked_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(entry_id,target_url,expires_at,milestone) DO NOTHING`,[entry.id,entry.url,certificate.expires_at,milestone,message,now]);
}
