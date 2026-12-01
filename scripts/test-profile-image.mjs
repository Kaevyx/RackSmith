import assert from 'node:assert/strict';
import sharp from 'sharp';
import {profileImage,readProfileUpload,maximumProfileBytes} from '../lib/profile-image.mjs';
for(const format of ['png','jpeg','webp']){
 const input=await sharp({create:{width:400,height:300,channels:3,background:'#66d3c9'}}).toFormat(format).toBuffer();
 const output=await profileImage(input),meta=await sharp(output).metadata();assert.equal(meta.format,'png');assert.equal(meta.width,256);assert.equal(meta.height,256);assert.equal(meta.exif,undefined);
}
await assert.rejects(profileImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')));
await assert.rejects(profileImage(Buffer.from('not an image')));
await assert.rejects(profileImage(Buffer.alloc(maximumProfileBytes+1)));
const oversized=await sharp({create:{width:4096,height:4096,channels:3,background:'#000000'}}).png().toBuffer();await assert.rejects(profileImage(oversized));
const upload=new Request('http://localhost',{method:'PUT',body:Buffer.from('fixture')});assert.equal((await readProfileUpload(upload)).toString(),'fixture');
await assert.rejects(readProfileUpload(new Request('http://localhost',{method:'PUT',body:'x',headers:{'Content-Length':String(maximumProfileBytes+1)}})));
console.log('Profile images: PNG/JPEG/WebP decoding, crop/resize, metadata removal, invalid/SVG/oversized and pixel-limit rejection passed.');
