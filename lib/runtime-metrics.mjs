import {existsSync,readFileSync} from 'node:fs';

function amount(read,path) {
  try {const value=String(read(path,'utf8')).trim();return /^\d+$/.test(value)&&Number.isSafeInteger(Number(value))?Number(value):null} catch {return null}
}

export function createRuntimeCollector({read=readFileSync,exists=existsSync,clock=Date.now,runtime=process}={}) {
  let previous=null;
  const startedAt=new Date(clock()-runtime.uptime()*1000).toISOString();
  return function collect(version) {
    const at=clock(),usage=runtime.cpuUsage(),memory=runtime.memoryUsage();
    const cpuPercent=previous&&at>previous.at?Math.max(0,((usage.user+usage.system)-(previous.usage.user+previous.usage.system))/((at-previous.at)*1000)*100):null;
    previous={at,usage};
    const docker=exists('/.dockerenv');
    const used=docker?(amount(read,'/sys/fs/cgroup/memory.current')??amount(read,'/sys/fs/cgroup/memory/memory.usage_in_bytes')):null;
    const rawLimit=docker?(amount(read,'/sys/fs/cgroup/memory.max')??amount(read,'/sys/fs/cgroup/memory/memory.limit_in_bytes')):null;
    const limit=rawLimit&&rawLimit<2**60?rawLimit:null;
    return {version,mode:docker?'docker':'native',startedAt,uptimeSeconds:Math.floor(runtime.uptime()),nodeVersion:runtime.version,
      processMemoryBytes:memory.rss,heapUsedBytes:memory.heapUsed,heapTotalBytes:memory.heapTotal,cpuPercent,
      containerMemoryBytes:used,containerMemoryLimitBytes:limit,checkedAt:new Date(at).toISOString()};
  };
}
