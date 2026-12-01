import fs from 'node:fs/promises';
import path from 'node:path';
const notices=[];
async function walk(folder){for(const item of await fs.readdir(folder,{withFileTypes:true})){if(!item.isDirectory()||item.name.startsWith('.'))continue;const root=path.join(folder,item.name);if(item.name.startsWith('@')){await walk(root);continue}
 try{const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));let text=`\n${pkg.name} ${pkg.version}\nLicence: ${pkg.license||'See package files'}\n`;
 for(const name of await fs.readdir(root))if(/^(licen[cs]e|notice|copying)(\.|$)/i.test(name)){const file=path.join(root,name);if((await fs.stat(file)).isFile())text+=`\n${name}\n${await fs.readFile(file,'utf8')}\n`}
 notices.push(text);try{await walk(path.join(root,'node_modules'))}catch{}
 }catch{}
}}
await walk('node_modules');await fs.writeFile('THIRD_PARTY_NOTICES.txt','Third-party dependency notices for this build.\n'+notices.sort().join('\n---\n'));
