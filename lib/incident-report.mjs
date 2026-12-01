/** @typedef {{id:string,entry_id:string,name:string,started_at:string,confirmed_at:string,resolved_at:string|null,cause:string,last_error:string,resolution:string|null,duration_seconds:number}} Incident */

/** @param {Incident} incident */
export function incidentStatus(incident) {
  if (!incident.resolved_at) return 'Open';
  if (incident.resolution === 'maintenance') return 'Closed for Maintenance';
  if (incident.resolution === 'configuration') return 'Endpoint Changed';
  return 'Recovered';
}

/** @param {Incident[]} incidents @param {{query?:string,status?:string,sort?:string}} options */
export function selectIncidents(incidents, {query='',status='all',sort='newest'}={}) {
  const text=query.trim().toLocaleLowerCase('en-GB');
  return incidents.filter(incident=>
    (status==='all'||(status==='open'?!incident.resolved_at:status==='recovered'?!!incident.resolved_at&&incidentStatus(incident)==='Recovered':!!incident.resolved_at))&&
    (!text||[incident.name,incident.cause,incident.last_error,incidentStatus(incident)].some(value=>value?.toLocaleLowerCase('en-GB').includes(text)))
  ).sort((a,b)=>{
    if(sort==='longest')return b.duration_seconds-a.duration_seconds||a.id.localeCompare(b.id);
    if(sort==='name')return a.name.localeCompare(b.name,'en-GB',{numeric:true})||Date.parse(b.confirmed_at)-Date.parse(a.confirmed_at);
    const order=Date.parse(b.confirmed_at)-Date.parse(a.confirmed_at)||a.id.localeCompare(b.id);
    return sort==='oldest'?-order:order;
  });
}

function cell(value) {
  let text=String(value??'');
  // Keep spreadsheet applications from interpreting endpoint names/errors as formulas.
  if(/^[\s]*[=+@-]/u.test(text)||/^[\t\r\n]/u.test(text))text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}

/** @param {Incident[]} incidents */
export function incidentCsv(incidents) {
  const headings=['Server or Service','Status','Started (UTC)','Confirmed (UTC)','Ended (UTC)','Duration (Seconds)','Cause','Latest Failure'];
  const rows=incidents.map(incident=>[incident.name,incidentStatus(incident),incident.started_at,incident.confirmed_at,incident.resolved_at,incident.duration_seconds,incident.cause,incident.last_error]);
  return '\uFEFF'+[headings,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
