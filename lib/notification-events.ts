export type HealthEvent = {
 id: string; entry_id: string; name: string;
 kind?: 'incident' | 'certificate' | 'backup' | 'netbird'; status: 'online' | 'offline' | 'warning'; previous: string | null;
 error: string | null; checked_at: string;
};
export function eventTitle(event: HealthEvent): string {
 if(event.kind==='netbird')return `${event.name} — NetBird ${event.status==='offline'?'Peer Offline':'Peer Reconnected'}`;
 if(event.kind==='backup')return `${event.name} — ${event.status==='online'?'Completed Successfully':'Failed'}`;
 if(event.kind==='certificate')return `${event.name} — Certificate Alert`;
 return `${event.name} ${event.status === 'offline' ? 'Went Offline' : event.previous === 'offline' ? 'Back Online' : 'Online'}`;
}
export function eventDescription(event: HealthEvent): string {
 if(event.kind==='backup')return event.error||'View the backup completion report and saved contents.';
 if(event.kind==='certificate')return event.error||'Check the HTTPS certificate expiry and renewal.';
 if (!event.previous) return `First recorded check: ${event.status === 'online' ? 'Online' : 'Offline'}.`;
 return event.error || (event.status === 'online' ? 'The endpoint is responding again.' : 'The endpoint is not responding.');
}
export function newHealthEvents(events: HealthEvent[], seen: Set<string>): HealthEvent[] {
 return events.filter(event => !seen.has(event.id)).sort((a,b) => Date.parse(a.checked_at)-Date.parse(b.checked_at) || a.id.localeCompare(b.id, undefined, {numeric:true}));
}
