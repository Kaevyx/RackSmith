'use client';
import {Children,createContext,isValidElement,useContext,useEffect,useState,type ReactNode} from 'react';
import {ArrowDown,ArrowUp,Check,GripVertical,LayoutDashboard,RotateCcw} from 'lucide-react';
const initial=['favorites','health','watchlist','insights','incidents','certificates','stats','inventory','catalog'];
type LayoutContext={editing:boolean;dragged:string|null;setDragged:(id:string|null)=>void;move:(id:string,offset:number)=>void;drop:(target:string)=>void;order:string[]};
const Context=createContext<LayoutContext|null>(null);
export default function DashboardLayout({enabled,children}:{enabled:boolean;children:ReactNode}){
 const [order,setOrder]=useState(initial),[editing,setEditing]=useState(false),[dragged,setDragged]=useState<string|null>(null);
 useEffect(()=>{try{const saved=JSON.parse(localStorage.getItem('homelab-widget-order')||'null');if(Array.isArray(saved)){const valid=[...new Set(saved.filter((x:unknown):x is string=>typeof x==='string'&&initial.includes(x)))];setOrder([...valid,...initial.filter(x=>!valid.includes(x))])}}catch{}},[]);
 function save(next:string[]){setOrder(next);try{localStorage.setItem('homelab-widget-order',JSON.stringify(next))}catch{}}
 const widgets=Children.toArray(children);const visible=widgets.filter(isValidElement).map(x=>(x.props as {widgetId?:string}).widgetId).filter((id):id is string=>!!id);
 const current=order.filter(x=>visible.includes(x));
 function move(id:string,offset:number){const index=current.indexOf(id),target=current[index+offset];if(!target)return;const next=[...order],a=next.indexOf(id),b=next.indexOf(target);[next[a],next[b]]=[next[b],next[a]];save(next)}
 function drop(target:string){if(!dragged||dragged===target)return;const next=order.filter(x=>x!==dragged);next.splice(next.indexOf(target),0,dragged);save(next);setDragged(null)}
 if(!enabled)return <>{children}</>;
 return <Context.Provider value={{editing,dragged,setDragged,move,drop,order:current}}><div className="widget-layout-toolbar"><span><LayoutDashboard size={14}/>{editing?'Drag a handle or use the arrows to rearrange.':'Your dashboard, your layout.'}</span><div>{editing&&<button className="text-button" onClick={()=>save(initial)}><RotateCcw size={13}/>Reset Layout</button>}<button className="secondary" aria-pressed={editing} onClick={()=>{setEditing(!editing);setDragged(null)}}>{editing?<Check size={14}/>:<GripVertical size={14}/>} {editing?'Done':'Arrange Widgets'}</button></div></div>{[...widgets].sort((a,b)=>{const key=(x:ReactNode)=>isValidElement(x)?order.indexOf((x.props as {widgetId:string}).widgetId):-1;return key(a)-key(b)})}</Context.Provider>
}
export function DashboardWidget({widgetId,title,children}:{widgetId:string;title:string;children:ReactNode}){
 const layout=useContext(Context);if(!layout)return <>{children}</>;
 const index=layout.order.indexOf(widgetId);
 return <section className={`dashboard-widget ${layout.editing?'arranging':''} ${layout.dragged===widgetId?'dragging':''}`} aria-label={`${title} widget`} onDragOver={e=>{if(layout.editing&&layout.dragged){e.preventDefault();e.dataTransfer.dropEffect='move'}}} onDrop={e=>{e.preventDefault();layout.drop(widgetId)}}>{layout.editing&&<div className="widget-handle-bar"><span draggable onDragStart={e=>{layout.setDragged(widgetId);e.dataTransfer.setData('text/plain',widgetId);e.dataTransfer.effectAllowed='move'}} onDragEnd={()=>layout.setDragged(null)} className="widget-drag-handle" title={`Drag ${title}`}><GripVertical size={16}/>{title}</span><div><button aria-label={`Move ${title} up`} disabled={index===0} onClick={()=>layout.move(widgetId,-1)}><ArrowUp size={14}/></button><button aria-label={`Move ${title} down`} disabled={index===layout.order.length-1} onClick={()=>layout.move(widgetId,1)}><ArrowDown size={14}/></button></div></div>}<div className="widget-content">{children}</div></section>
}
