const revisionKey=Symbol.for('racksmith.technitium.record-revision');
export const technitiumRecordRevision=()=>globalThis[revisionKey]||0;
export function invalidateTechnitiumRecords(){globalThis[revisionKey]=technitiumRecordRevision()+1}
