'use client';
export default function OptionSwitch({title,description,name,checked,defaultChecked,onChange,disabled=false}:{title:string;description?:string;name?:string;checked?:boolean;defaultChecked?:boolean;onChange?:(checked:boolean)=>void;disabled?:boolean}){
 return <label className={`option-switch ${disabled?'option-switch-disabled':''}`}><span className="option-switch-copy"><strong>{title}</strong>{description&&<small>{description}</small>}</span><input type="checkbox" role="switch" name={name} checked={checked} defaultChecked={defaultChecked} disabled={disabled} onChange={onChange?event=>onChange(event.target.checked):undefined}/></label>;
}
