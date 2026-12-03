export function activityUser(event,displayName='User'){
 return event.actor==='Administrator'?(event.user_name?.trim()||(event.event_key?.startsWith('host:')?'User (Name Not Recorded)':displayName?.trim()||'User')):event.actor==='System'?'System':'Unauthenticated';
}
