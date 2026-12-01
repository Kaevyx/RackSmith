import {z} from 'zod';
export const scheduleFields={checkMode:z.enum(['manual','automatic']).default('manual'),checkInterval:z.coerce.number().int().refine(n=>[30,60,300,900,3600].includes(n),'Choose a supported check interval').default(60)};
