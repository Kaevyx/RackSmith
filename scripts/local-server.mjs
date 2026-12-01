import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const mode=process.argv[2]==='start'?'start':'dev';
const children=[];
let stopping=false,retry;
function worker(){
 const child=spawn(process.execPath,['--env-file=.env','scripts/health-worker.mjs'],{cwd,stdio:'inherit',windowsHide:true});children[0]=child;
 child.on('error',()=>{console.error('Could not start the health worker.');});
 child.on('exit',code=>{if(!stopping&&code){console.error('Health worker stopped; restarting in five seconds.');retry=setTimeout(worker,5000)}});
}
worker();
children[1]=spawn(process.execPath,['node_modules/next/dist/bin/next',mode,'--hostname','127.0.0.1'],{cwd,stdio:'inherit',windowsHide:true});
function stop(){if(stopping)return;stopping=true;clearTimeout(retry);for(const child of children)child.kill();}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
children[1].on('error',()=>{console.error('Could not start the local app server.');stop();process.exitCode=1});
children[1].on('exit',code=>{stop();process.exitCode=code||0});
