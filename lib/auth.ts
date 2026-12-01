import {credentialRevision,verifyAdministratorPassword,setupStatus} from './admin-credentials.mjs';
import {createHmac,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
export const sessionCookie='homelab_session';
export const setupSessionCookie='racksmith_setup_session';
export const sessionSeconds=12*60*60;
export function authEnabled(){return !!process.env.APP_PASSWORD}
function signingKey(revision=credentialRevision()){const key=process.env.AUTH_SESSION_SECRET;if(!key||key.length<32)throw Error('Authentication signing key is not configured.');return createHmac('sha256',key).update(revision).digest('hex')}
export function passwordMatches(password:string){return verifyAdministratorPassword(password)}
export function createSession(){return createSessionForRevision(credentialRevision(),sessionSeconds)}
export function createSessionForRevision(revision:string,seconds=300){const payload=Buffer.from(JSON.stringify({exp:Date.now()+seconds*1000,nonce:randomBytes(16).toString('hex')})).toString('base64url');return `${payload}.${createHmac('sha256',signingKey(revision)).update(payload).digest('base64url')}`}
export function validSession(token:string|undefined){try{if(!token||token.length>1024)return false;const [payload,signature,...extra]=token.split('.');if(extra.length||!payload||!signature)return false;const expected=createHmac('sha256',signingKey()).update(payload).digest(),actual=Buffer.from(signature,'base64url');if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return false;const data=JSON.parse(Buffer.from(payload,'base64url').toString());return Number.isFinite(data.exp)&&data.exp>Date.now()&&data.exp<=Date.now()+sessionSeconds*1000+60000}catch{return false}}

export function validAdministratorSession(normal:string|undefined,setup:string|undefined){return validSession(normal)||setupStatus().required&&validSession(setup)}
