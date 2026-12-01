'use client';
import {createContext,useContext,useEffect,useMemo,useState} from 'react';
import {defaultDisplayPreferences,displayDateFormats,normalizeDisplayPreferences} from '@/lib/display-preferences.mjs';
type Formats={UK_DATE_TIME:Intl.DateTimeFormatOptions;UK_TIME:Intl.DateTimeFormatOptions;UK_SHORT_TIME:Intl.DateTimeFormatOptions};
const Context=createContext(displayDateFormats() as Formats);
export function useDateFormats(){return useContext(Context)}
export default function DisplayPreferences({children}:{children:React.ReactNode}){
 const [preferences,setPreferences]=useState(defaultDisplayPreferences);
 useEffect(()=>{const update=(event:Event)=>setPreferences(normalizeDisplayPreferences((event as CustomEvent).detail||{}));window.addEventListener('racksmith-display-preferences',update);return()=>window.removeEventListener('racksmith-display-preferences',update)},[]);
 useEffect(()=>{document.documentElement.dataset.fixedHeader=String(preferences.fixedHeader)},[preferences.fixedHeader]);
 const formats=useMemo(()=>displayDateFormats(preferences) as Formats,[preferences.timeZone,preferences.timeFormat]);
 return <Context.Provider value={formats}>{children}</Context.Provider>;
}
