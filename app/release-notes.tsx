import {fullChangelogUrl,releaseNoteLines} from '@/lib/release-changelog.mjs';
import {GitCompareArrows,ArrowUpRight} from 'lucide-react';
import type {ReleaseInfo} from '@/lib/update-types';
function plain(value:string){return value.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,'$1').replace(/\*\*|`/g,'')}
export default function ReleaseNotes({release}:{release:ReleaseInfo}){
 return <section className="release-notes"><div><h3>Release Notes{release.notesVersion?` · v${release.notesVersion}`:''}</h3>{(release.notesUrl||release.url)&&<a href={release.notesUrl||release.url} target="_blank" rel="noreferrer">View on GitHub</a>}</div>{release.notes?<div className="release-notes-content">{releaseNoteLines(release.notes).map((line:string,i:number)=>{if(!line.trim())return null;const changelog=fullChangelogUrl(line);if(changelog)return <a key={i} className="secondary release-changelog-link" href={changelog} target="_blank" rel="noopener noreferrer"><GitCompareArrows size={15}/>View Full Changelog<ArrowUpRight size={14}/></a>;if(/^#{1,6} /.test(line))return <h4 key={i}>{plain(line.replace(/^#{1,6} /,''))}</h4>;return <p className={/^[-*] /.test(line)?'release-note-bullet':''} key={i}>{plain(line.replace(/^[-*] /,''))}</p>})}</div>:<p>Release notes are available using the GitHub link above.</p>}</section>;
}
