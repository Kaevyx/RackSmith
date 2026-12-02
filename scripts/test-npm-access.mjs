import fs from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';

const compile=path=>ts.transpileModule(fs.readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const authUrl=moduleUrl(compile('../lib/auth.ts').replace("'./admin-credentials.mjs'",JSON.stringify(new URL('../lib/admin-credentials.mjs',import.meta.url).href)));
const accessSource=compile('../lib/request-access.ts').replace("'./auth'",JSON.stringify(authUrl)).replace("import { authenticatedAdmin } from './host-manager';",'const authenticatedAdmin=async()=>globalThis.__npmTestAdmin;');
const {localOrAdministratorAccess:npmAccessAllowed}=await import(moduleUrl(accessSource));
const previous={mode:process.env.NODE_ENV,password:process.env.APP_PASSWORD};
const request=(url,host)=>new Request(url,{headers:host?{host}:{}});
try{
 globalThis.__npmTestAdmin=false;
 process.env.NODE_ENV='development';delete process.env.APP_PASSWORD;
 for(const host of ['localhost','127.0.0.1','[::1]'])assert.equal(await npmAccessAllowed(request(`http://${host}:3000/api/npm`,`${host}:3000`)),true);
 assert.equal(await npmAccessAllowed(request('http://127.0.0.1:3000/api/npm','example.net')),false);
 assert.equal(await npmAccessAllowed(request('http://example.net/api/npm','127.0.0.1:3000')),false);
 process.env.APP_PASSWORD='fixture-password';
 assert.equal(await npmAccessAllowed(request('http://localhost:3000/api/npm')),false);
 globalThis.__npmTestAdmin=true;
 assert.equal(await npmAccessAllowed(request('http://localhost:3000/api/npm')),true);
 globalThis.__npmTestAdmin=false;delete process.env.APP_PASSWORD;
 for(const mode of ['production','test','']){process.env.NODE_ENV=mode;assert.equal(await npmAccessAllowed(request('http://localhost:3000/api/npm')),false)}
 process.env.NODE_ENV='production';globalThis.__npmTestAdmin=true;
 assert.equal(await npmAccessAllowed(request('https://racksmith.example.net/api/npm')),true);
 console.log('NPM access tests passed: unauthenticated loopback development, configured login, production protection and host validation.');
}finally{
 delete globalThis.__npmTestAdmin;
 for(const [key,value] of [['NODE_ENV',previous.mode],['APP_PASSWORD',previous.password]]){if(value===undefined)delete process.env[key];else process.env[key]=value}
}
