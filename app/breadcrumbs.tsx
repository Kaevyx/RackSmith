'use client';
import {ChevronRight} from 'lucide-react';
export type BreadcrumbItem={label:string;onClick:()=>void};
export default function Breadcrumbs({items}:{items:BreadcrumbItem[]}){return <nav className="page-breadcrumbs" aria-label="Breadcrumb"><ol>{items.map((item,i)=><li key={`${i}-${item.label}`}>{i>0&&<ChevronRight size={13} aria-hidden="true"/>}<button type="button" title={item.label} aria-current={i===items.length-1?'page':undefined} onClick={item.onClick}>{item.label}</button></li>)}</ol></nav>}
