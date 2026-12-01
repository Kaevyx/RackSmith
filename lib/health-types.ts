export type ProbeResult={status:'pass'|'fail'|'skip'|'warning';message:string;latency?:number;addresses?:string[];expiresAt?:string;issuer?:string;daysRemaining?:number};
export type Diagnostics={dns?:ProbeResult;tcp?:ProbeResult;tls?:ProbeResult;endpoint?:ProbeResult;target?:{host:string;port:number;protocol:string};duration?:number};
