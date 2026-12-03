export function dockerControlState(host,container){
 if(!host.management)return {actions:[],disabled:true,reason:'Container management is disabled. Enable it in Connection Settings.'};
 if(host.type==='agent'&&container.labels?.['io.racksmith.manage']!=='true')return {actions:[],disabled:true,reason:'This container needs the io.racksmith.manage=true label for agent management.'};
 const actions=container.state==='running'?['stop','restart','pause']:container.state==='paused'?['unpause']:['exited','created','dead'].includes(container.state)?['start']:[];
 const disabled=host.stale||host.status!=='connected'||!!container.error;
 return {actions,disabled,reason:disabled?'Refresh monitoring and reconnect this host before using container controls.':actions.length?'':'No actions are available for this container state.'};
}
