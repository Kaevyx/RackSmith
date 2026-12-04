import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const source=await readFile(new URL('../lib/setup-guides.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {getSetupGuide}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
for(const platform of ['Docker','Proxmox','UniFi','TrueNAS','PostgreSQL','Technitium DNS','Nginx Proxy Manager','n8n','NetBird','Custom','Unknown Platform'])for(const kind of ['server','service']){
 const guide=getSetupGuide(platform,kind);assert.ok(guide.title&&guide.summary&&guide.permissions);for(const section of ['requirements','steps','verify','troubleshooting'])assert.ok(guide[section].length>=2,platform+' '+section);for(const link of guide.links)assert.ok(link.url.startsWith('https://'));
}
assert.match(getSetupGuide('Docker').permissions,/root-equivalent/);assert.match(getSetupGuide('NetBird').permissions,/api.netbird.io/);assert.match(getSetupGuide('NetBird').steps.join(' '),/Test Connection/);assert.equal(getSetupGuide('Custom','server').title,'Custom Server');assert.equal(getSetupGuide('docker').title,'Docker Engine');
console.log('Setup guides passed: all platforms, server/service contexts, unknown fallback, prerequisites, verification, permissions and HTTPS references.');
