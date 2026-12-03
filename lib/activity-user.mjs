export function activityUser(event,displayName='User'){
 return event.actor==='Administrator'?(event.user_name?.trim()||displayName?.trim()||'User'):event.actor==='System'?'System':'Unauthenticated';
}
