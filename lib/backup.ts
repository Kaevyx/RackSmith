import {scheduleFields} from '@/lib/check-schedule';
import {z} from 'zod';
export const backupEntry=z.object({...scheduleFields,name:z.string().trim().min(1).max(100),kind:z.enum(['server','service']),type:z.string().min(1).max(50),url:z.url().refine(v=>['http:','https:'].includes(new URL(v).protocol),'Only HTTP and HTTPS URLs are allowed'),host:z.string().max(100).default(''),description:z.string().max(500).default(''),favorite:z.boolean().default(false)});
export const backupSchema=z.object({version:z.literal(1),entries:z.array(backupEntry).max(500)});
export type Backup=z.infer<typeof backupSchema>;
