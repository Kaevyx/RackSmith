export function stableVersion(value){return typeof value==='string'&&/^v?\d+\.\d+\.\d+$/.test(value)?value.replace(/^v/,''):null}
export function newerVersion(latest,current){const a=stableVersion(latest),b=stableVersion(current);if(!a||!b)return false;const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i]}return false}
