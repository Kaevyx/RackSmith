import {DockerError} from './docker-error.mjs';
export function decodeDockerLogs(buffer){
 if(buffer.length>262144)throw new DockerError('size','Container logs exceed the 256 KB limit. Use the host console for this output.');
 let text='';
 const framed=buffer.length>=8&&buffer[0]<=2&&buffer[1]===0&&buffer[2]===0&&buffer[3]===0;
 if(framed){for(let offset=0;offset<buffer.length;){if(offset+8>buffer.length||buffer[offset]>2||buffer[offset+1]||buffer[offset+2]||buffer[offset+3])throw new DockerError('response','Invalid Docker log stream.');const length=buffer.readUInt32BE(offset+4);if(offset+8+length>buffer.length)throw new DockerError('response','Incomplete Docker log stream.');text+=buffer.subarray(offset+8,offset+8+length).toString('utf8');offset+=8+length}}
 else text=buffer.toString('utf8');
 return text.replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g,'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'');
}
