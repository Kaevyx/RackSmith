'use client';
import {Children,createContext,isValidElement,useContext,useEffect,useState,type ReactNode} from 'react';
import {ArrowDown,ArrowUp,Check,GripVertical,LayoutDashboard,RotateCcw} from 'lucide-react';
import {defaultWidgetOrder,normalizeWidgetOrder,normalizeHiddenWidgets,dashboardCompactWidgets,dashboardLinks} from '@/lib/dashboard-preferences.mjs';
const initial:string[]=defaultWidgetOrder;
type LayoutContext={editing:boolean;dragged:string|null;setDragged:(id:string|null)=>void;move:(id:string,offset:number)=>void;drop:(target:string)=>void;order:string[];hidden:string[];compact:string[]};
const Context=createContext<LayoutContext|null>(null);
export default function DashboardLayout({enabled,children}:{enabled:boolean;children:ReactNode}){
 const [hidden,setHidden]=useState<string[]>([]);
 const [order,setOrder]=useState(initial),[editing,setEditing]=useState(false),[dragged,setDragged]=useState<string|null>(null);
 useEffect(()=>{try{setOrder(normalizeWidgetOrder(JSON.parse(localStorage.getItem('homelab-widget-order')||'null')));setHidden(normalizeHiddenWidgets(JSON.parse(localStorage.getItem('homelab-widget-hidden')||'null')))}catch{}},[]);
 function toggle(id:string){const next=hidden.includes(id)?hidden.filter(x=>x!==id):[...hidden,id];setHidden(next);try{localStorage.setItem('homelab-widget-hidden',JSON.stringify(next))}catch{}}

 function save(next:string[]){setOrder(next);try{localStorage.setItem('homelab-widget-order',JSON.stringify(next))}catch{}}
 const widgets=Children.toArray(children);const visible=widgets.filter(isValidElement).map(x=>(x.props as {widgetId?:string}).widgetId).filter((id):id is string=>!!id);
 const current=order.filter(x=>visible.includes(x)&&!hidden.includes(x));
 const compact=dashboardCompactWidgets(current);
 const links=dashboardLinks(order,hidden,visible);
 function move(id:string,offset:number){const index=current.indexOf(id),target=current[index+offset];if(!target)return;const next=[...order],a=next.indexOf(id),b=next.indexOf(target);[next[a],next[b]]=[next[b],next[a]];save(next)}
 function drop(target:string){if(!dragged||dragged===target)return;const next=order.filter(x=>x!==dragged);next.splice(next.indexOf(target),0,dragged);save(next);setDragged(null)}
 if(!enabled)return <>{children}</>;
 return <Context.Provider value={{editing,dragged,setDragged,move,drop,order:current,hidden,compact}}><div className="dashboard-overview-layout"><div className="widget-layout-toolbar"><span><LayoutDashboard size={14}/>{editing?'Drag a handle or use the arrows to rearrange.':'Health, infrastructure and recent changes.'}</span><div>{editing&&<button className="text-button" onClick={()=>save(initial)}><RotateCcw size={13}/>Reset Layout</button>}<button className="secondary" aria-pressed={editing} onClick={()=>{setEditing(!editing);setDragged(null)}}>{editing?<Check size={14}/>:<GripVertical size={14}/>} {editing?'Done':'Arrange Widgets'}</button></div></div>{editing&&<div className="widget-visibility-settings" aria-label="Widget Settings">{widgets.filter(isValidElement).map(x=>{const p=x.props as {widgetId:string;title:string};return <label key={p.widgetId}><input type="checkbox" checked={!hidden.includes(p.widgetId)} onChange={()=>toggle(p.widgetId)}/>{p.title}</label>})}</div>}{!editing&&<nav className="dashboard-section-links" aria-label="Overview Sections">{links.map((link)=><button key={link.title} onClick={()=>document.getElementById('dashboard-'+link.target)?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'})}>{link.title}<ArrowDown size={12}/></button>)}</nav>}<div className="dashboard-widget-grid">{[...widgets].sort((a,b)=>{const key=(x:ReactNode)=>isValidElement(x)?order.indexOf((x.props as {widgetId:string}).widgetId):-1;return key(a)-key(b)})}</div></div></Context.Provider>
}
export function DashboardWidget({widgetId,title,children}:{widgetId:string;title:string;children:ReactNode}){
 const layout=useContext(Context);if(!layout)return <>{children}</>;
 if(layout.hidden.includes(widgetId))return null;
 const index=layout.order.indexOf(widgetId);
 return <section id={'dashboard-'+widgetId} data-widget-id={widgetId} className={`dashboard-widget ${layout.compact.includes(widgetId)?'dashboard-widget-compact':'dashboard-widget-wide'} ${layout.editing?'arranging':''} ${layout.dragged===widgetId?'dragging':''}`} aria-label={`${title} widget`} onDragOver={e=>{if(layout.editing&&layout.dragged){e.preventDefault();e.dataTransfer.dropEffect='move'}}} onDrop={e=>{e.preventDefault();layout.drop(widgetId)}}>{layout.editing&&<div className="widget-handle-bar"><span draggable onDragStart={e=>{layout.setDragged(widgetId);e.dataTransfer.setData('text/plain',widgetId);e.dataTransfer.effectAllowed='move'}} onDragEnd={()=>layout.setDragged(null)} className="widget-drag-handle" title={`Drag ${title}`}><GripVertical size={16}/>{title}</span><div><button aria-label={`Move ${title} up`} disabled={index===0} onClick={()=>layout.move(widgetId,-1)}><ArrowUp size={14}/></button><button aria-label={`Move ${title} down`} disabled={index===layout.order.length-1} onClick={()=>layout.move(widgetId,1)}><ArrowDown size={14}/></button></div></div>}<div className="widget-content">{children}</div></section>
}
