import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';import {renderToStaticMarkup} from 'react-dom/server';
const encode=value=>'data:text/javascript;base64,'+Buffer.from(value).toString('base64');
const compile=path=>ts.transpileModule(fs.readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const modules=source=>source.replace(/from ['"]react\/jsx-runtime['"]/g,'from '+JSON.stringify(import.meta.resolve('react/jsx-runtime'))).replace(/from ['"]lucide-react['"]/g,'from '+JSON.stringify(import.meta.resolve('lucide-react')));
const notes=encode(modules(compile('app/release-notes.tsx')).replace(/from ['"]@\/lib\/release-changelog.mjs['"]/,'from '+JSON.stringify(new URL('../lib/release-changelog.mjs',import.meta.url).href)));
let state=[],position=0,effects=[],requests=[],shown=0,closed=0,updates=0,failed=false,empty=false;
globalThis.__changelogFixture={useState:initial=>{const index=position++;if(!(index in state))state[index]=initial;return [state[index],value=>{state[index]=typeof value==='function'?value(state[index]):value}]},useRef:()=>({current:{showModal(){shown++},close(){closed++}}}),useEffect:effect=>effects.push(effect)};
const source=modules(compile('app/changelog-widget.tsx')).replace(/from ['"]react['"]/,'from '+JSON.stringify(encode('export const {useState,useRef,useEffect}=globalThis.__changelogFixture;'))).replace(/from ['"]@\/lib\/dashboard-changelog.mjs['"]/,'from '+JSON.stringify(new URL('../lib/dashboard-changelog.mjs',import.meta.url).href)).replace(/from ['"]\.\/release-notes['"]/,'from '+JSON.stringify(notes));
const {default:Widget}=await import(encode(source));
const props={version:'1.0.0',release:{current:'1.0.0',latest:'2.0.0',available:true,notesVersion:'2.0.0',notes:'UNINSTALLED NOTES'},onUpdates:()=>updates++};
function render(){position=0;effects=[];return Widget(props)}
function nodes(node){if(!node||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(nodes);return [node,...nodes(node.props?.children)]}
const button=(tree,text)=>nodes(tree).find(node=>node.type==='button'&&node.props.children===text);
const settle=()=>new Promise(resolve=>setTimeout(resolve,10));
const originalFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{requests.push({url,options});return Response.json(failed?{error:'Offline'}:{current:'1.0.0',notesVersion:'1.0.0',notes:empty?'':'# Release\n## INSTALLED NOTES\nActual installed changes.',notesUrl:'https://github.com/Kaevyx/RackSmith/releases/tag/v1.0.0'},{status:failed?503:200})};
try{
 assert.match(renderToStaticMarkup(render()),/Loading Release Notes/);const cleanup=effects[0]();await settle();
 assert.equal(requests.length,1);assert.equal(requests[0].url,'/api/system/updates?notesVersion=1.0.0');assert.equal(requests[0].options.cache,'no-store');
 let tree=render(),html=renderToStaticMarkup(tree);assert.match(html,/INSTALLED NOTES/);assert(!html.includes('UNINSTALLED NOTES'));assert.match(html,/v2.0.0/);
 nodes(tree).find(node=>node.props?.className==='changelog-update').props.onClick();assert.equal(updates,1);
 button(tree,'Read Changelog').props.onClick();render();effects.at(-1)();assert.equal(shown,1);
 nodes(render()).find(node=>node.props?.['aria-label']==='Close Changelog').props.onClick();render();effects.at(-1)();assert(closed>0);
 failed=true;nodes(render()).find(node=>node.props?.['aria-label']==='Refresh Changelog').props.onClick();render();effects[0]();await settle();html=renderToStaticMarkup(render());assert.match(html,/Offline/);assert.match(html,/previously loaded notes/);cleanup();
 state=[];requests=[];render();effects[0]();await settle();html=renderToStaticMarkup(render());assert.match(html,/Offline/);assert.match(html,/View Release/);
 failed=false;empty=true;state=[];requests=[];render();effects[0]();await settle();html=renderToStaticMarkup(render());assert.match(html,/No release notes were returned/);assert(!button(render(),'Read Changelog'));
 empty=false;state=[];requests=[];props.release={...props.release,notesVersion:'1.0.0',notes:'Cached installed notes'};render();effects[0]();assert.equal(requests.length,0);assert.match(renderToStaticMarkup(render()),/Cached installed notes/);
}finally{globalThis.fetch=originalFetch;delete globalThis.__changelogFixture}
console.log('Dashboard changelog: installed/latest distinction, shared endpoint/cache, loading/failure states, cached notes, modal open/close and update navigation passed.');
