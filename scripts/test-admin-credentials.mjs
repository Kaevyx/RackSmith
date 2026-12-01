import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {credentialRevision,verifyAdministratorPassword,saveAdministratorPassword,initialiseSetup,setupStatus,finishSetup,skipSetupPassword} from '../lib/admin-credentials.mjs';
const root=mkdtempSync(join(tmpdir(),'racksmith-auth-test-')),previous={DATA_DIR:process.env.DATA_DIR,APP_PASSWORD:process.env.APP_PASSWORD};
try{
 process.env.DATA_DIR=join(root,'fresh');process.env.APP_PASSWORD='temporary-fixture-password';
 assert.equal((await initialiseSetup({query:async()=>({rows:[{existing:false}]})})).required,true);assert.equal(setupStatus().passwordChanged,false);assert.throws(finishSetup);
 assert.equal(verifyAdministratorPassword('temporary-fixture-password'),true);const oldRevision=credentialRevision();
 saveAdministratorPassword('chosen-fixture-password');assert.equal(verifyAdministratorPassword('chosen-fixture-password'),true);assert.equal(verifyAdministratorPassword('temporary-fixture-password'),false);assert.notEqual(credentialRevision(),oldRevision);assert.equal(setupStatus().passwordChanged,true);
 const saved=readFileSync(join(process.env.DATA_DIR,'admin-credentials.json'),'utf8');assert.ok(!saved.includes('chosen-fixture-password'));assert.ok(!saved.includes('temporary-fixture-password'));
 finishSetup();assert.equal(setupStatus().required,false);await initialiseSetup({query:async()=>{throw Error('Must preserve completed setup')}});assert.equal(setupStatus().required,false);
 process.env.APP_PASSWORD='host-reset-fixture-password';assert.equal(verifyAdministratorPassword('host-reset-fixture-password'),true);assert.equal(verifyAdministratorPassword('chosen-fixture-password'),false);
 process.env.DATA_DIR=join(root,'skipped');process.env.APP_PASSWORD='temporary-skip-fixture-password';
 await initialiseSetup({query:async()=>({rows:[{existing:false}]})});
 assert.throws(finishSetup);const initialRevision=credentialRevision();
 assert.equal(skipSetupPassword().passwordSkipped,true);assert.equal(setupStatus().passwordChanged,false);
 assert.equal(credentialRevision(),initialRevision);assert.equal(verifyAdministratorPassword('temporary-skip-fixture-password'),true);
 await initialiseSetup({query:async()=>{throw Error('Must retain explicit skip')}});assert.equal(setupStatus().passwordSkipped,true);
 finishSetup();assert.equal(setupStatus().required,false);assert.throws(skipSetupPassword);
 saveAdministratorPassword('new-after-setup-fixture-password');assert.equal(verifyAdministratorPassword('new-after-setup-fixture-password'),true);assert.equal(verifyAdministratorPassword('temporary-skip-fixture-password'),false);
 process.env.DATA_DIR=join(root,'upgrade');assert.equal((await initialiseSetup({query:async()=>({rows:[{existing:true}]})})).required,false);
 writeFileSync(join(process.env.DATA_DIR,'admin-credentials.json'),'invalid');assert.throws(()=>verifyAdministratorPassword(process.env.APP_PASSWORD));
 console.log('Credentials and onboarding: fresh setup, explicit password choice and persisted skip, hashed persistence, session revision, explicit host reset, existing-install preservation and fail-closed corruption passed.');
}finally{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value}rmSync(root,{recursive:true,force:true})}
