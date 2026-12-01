import './design.css';
import DisplayPreferences from './display-preferences';
export const metadata={title:'RackSmith.',applicationName:'RackSmith.',description:'Your local infrastructure, in one place.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en" data-theme="dark" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:`try{document.documentElement.dataset.theme=localStorage.getItem('homelab-theme')==='light'?'light':'dark'}catch{}`}}/></head><body><DisplayPreferences>{children}</DisplayPreferences></body></html>}
