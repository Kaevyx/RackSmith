import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';
const encode=value=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
const state=[];let position=0,posts=[],refreshes=0,fail=false;
globalThis.__controlsFixture={useState:initial=>{const index=position++;if(!(index in state))state[index]=initial;return [state[index],value=>{state[index]=value}]},useRef:()=>({current:{showModal(){},close(){}}}),useEffect:()=>{}};
let source=ts.transpileModule(fs.readFileSync(new URL('../app/docker-container-controls.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
source=source.replace(/from ['"]react['"]/,'from '+JSON.stringify(encode('export const {useState,useRef,useEffect}=globalThis.__controlsFixture;'))).replace(/from ['"]react\/jsx-runtime['"]/,'from '+JSON.stringify(import.meta.resolve('react/jsx-runtime'))).replace(/from ['"]lucide-react['"]/,'from '+JSON.stringify(import.meta.resolve('lucide-react'))).replace(/from ['"]@\/lib\/docker-controls.mjs['"]/,'from '+JSON.stringify(new URL('../lib/docker-controls.mjs',import.meta.url).href));
const {default:Controls}=await import(encode(source));const host={entryId:'host-fixture',name:'Disposable Host',type:'agent',management:true,status:'connected',stale:false},container={id:'a'.repeat(64),name:'Disposable Target',state:'running',labels:{'io.racksmith.manage':'true'},error:null};
const props={host,container,onRefresh:async()=>{refreshes++}};
const render=()=>{position=0;return Controls(props)};
function nodes(node){if(!node||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(nodes);return [node,...nodes(node.props?.children)]}
const button=(tree,label)=>nodes(tree).find(node=>node.type==='button'&&node.props.children===label);
const originalFetch=globalThis.fetch;globalThis.fetch=async(url,options)=>{assert.equal(url,'/api/docker');posts.push(JSON.parse(options.body));return Response.json(fail?{error:'Not Confirmed'}:{message:'Completed'}, {status:fail?409:200})};
try{
 button(render(),'Restart').props.onClick();assert.equal(posts.length,0);let tree=render();assert(button(tree,'Confirm Restart'));button(tree,'Cancel').props.onClick();assert.equal(posts.length,0);
 button(render(),'Restart').props.onClick();button(render(),'Confirm Restart').props.onClick();await new Promise(resolve=>setTimeout(resolve,10));
 assert.deepEqual(posts,[{entryId:host.entryId,id:container.id,action:'restart',confirmed:true}]);assert.equal(refreshes,1);assert.equal(state[0],null);
 fail=true;button(render(),'Stop').props.onClick();button(render(),'Confirm Stop').props.onClick();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(state[2],'Not Confirmed');assert.equal(refreshes,2);assert.equal(posts.length,2);
 props.container={...container,state:'exited'};assert(button(render(),'Confirm Stop').props.disabled);props.container=container;
 state[0]=null;props.host={...host,stale:true};assert(button(render(),'Restart').props.disabled);
 props.host={...host,management:false};assert(!button(render(),'Restart'));
}finally{globalThis.fetch=originalFetch;delete globalThis.__controlsFixture}
console.log('Dashboard actions: no request before confirmation, cancel, exact host/container targeting, success refresh, failure feedback and disabled controls passed.');
