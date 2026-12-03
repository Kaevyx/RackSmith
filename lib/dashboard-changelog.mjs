const plain=value=>value.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,'$1').replace(/\*\*|`/g,'').trim();
export function changelogPreview(notes){
 let code=false;const lines=[];
 for(const line of String(notes||'').split(/\r?\n/)){if(/^\s*```/.test(line)){code=!code;continue}if(!code&&line.trim()&&!/full changelog/i.test(line))lines.push(line.trim())}
 const headings=lines.filter(x=>/^#{2,6} /.test(x)).map(x=>plain(x.replace(/^#{2,6} /,''))).filter(x=>!/^(validation|upgrade|upgrading|installation|how to|release notes|changes|what.s new)(?:$|\b)/i.test(x));
 const bullets=lines.filter(x=>/^[-*] /.test(x)).map(x=>plain(x.replace(/^[-*] /,'')));
 const summary=lines.find(x=>!/^#|^[-*] /.test(x));
 return {highlights:[...new Set(headings.length?headings:bullets)].slice(0,3),summary:summary?plain(summary):null};
}
