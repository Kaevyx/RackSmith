import sharp from 'sharp';
export const maximumProfileBytes=5*1024*1024;
export async function profileImage(input){
 if(!input.length||input.length>maximumProfileBytes)throw Error('Choose an image smaller than 5 MB.');
 const png=input.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpeg=input[0]===255&&input[1]===216&&input[2]===255,webp=input.toString('ascii',0,4)==='RIFF'&&input.toString('ascii',8,12)==='WEBP';
 if(!png&&!jpeg&&!webp)throw Error('Choose a PNG, JPEG or WebP image.');
 const image=sharp(input,{limitInputPixels:16000000,animated:false});
 const metadata=await image.metadata();
 if(!['jpeg','png','webp'].includes(metadata.format))throw Error('Choose a PNG, JPEG or WebP image.');
 // Decode and re-encode instead of serving user-supplied bytes or metadata.
 return image.rotate().resize(256,256,{fit:'cover'}).png().toBuffer();
}
export async function readProfileUpload(request){
 if(Number(request.headers.get('content-length'))>maximumProfileBytes)throw Error('Choose an image smaller than 5 MB.');
 if(!request.body)throw Error('Choose an image.');
 const reader=request.body.getReader(),parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maximumProfileBytes){await reader.cancel();throw Error('Choose an image smaller than 5 MB.')}parts.push(value)}}finally{reader.releaseLock()}
 return Buffer.concat(parts);
}
