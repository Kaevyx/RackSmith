// Manual checks share a cooldown across browser tabs on this server.
export function createUpdateCheckPolicy({cooldownMs=15000,now=Date.now}={}){
 let next=0;
 return {claim(){const at=now();if(at<next)return Math.ceil((next-at)/1000);next=at+cooldownMs;return 0}};
}
