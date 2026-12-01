import {z} from 'zod';
import {unifiRequest,pick} from '@/lib/unifi';
import {redactUnifi} from '@/lib/unifi-redact';
export async function GET(r:Request){const parsed=z.object({siteId:z.uuid(),deviceId:z.uuid()}).safeParse(Object.fromEntries(new URL(r.url).searchParams));if(!parsed.success)return Response.json({error:'Invalid site or device ID.'},{status:400});try{const {siteId,deviceId}=parsed.data;const d=await unifiRequest(`/sites/${siteId}/devices/${deviceId}/statistics/latest`);const stats=d.data||d;return Response.json({stats:redactUnifi(stats),uplink:stats.uplink?pick(stats.uplink,['txRateBps','rxRateBps']):{}},{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:(e as Error).message},{status:502})}}
