import type {DbAdapter} from "@/lib/db-adapter";
import {boundedBytes,MutationError,requestId} from "@/lib/mutations";
export const MAX_IMAGE_BYTES=10*1024*1024;
const MAX_FORM_BYTES=MAX_IMAGE_BYTES+65536,MAX_PIXELS=16_000_000,MAX_EDGE=6000;
type ImageType="image/jpeg"|"image/png"|"image/webp";
const extensions:Record<ImageType,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
const publicBase="https://pub-e1c9171c4bd943de82761aca95e4fedf.r2.dev/";
export async function boundedForm(request:Request){
  const type=request.headers.get("content-type")??"";
  if(type.length>300||!/^multipart\/form-data;\s*boundary=(?:"[^"]+"|[^;\s]+)$/i.test(type))throw new MutationError("Expected a photo upload form.",415);
  try{return await new Request("https://upload.invalid/",{method:"POST",headers:{"Content-Type":type},body:await boundedBytes(request,MAX_FORM_BYTES)}).formData();}
  catch(error){if(error instanceof MutationError)throw error;throw new MutationError("Invalid upload form.");}
}
function dimensions(width:number,height:number){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>MAX_EDGE||height>MAX_EDGE||width*height>MAX_PIXELS)throw new MutationError("Photo dimensions are too large. Resize to 16 megapixels or less.",422);
}
export function inspectImage(buffer:ArrayBuffer,declared:string):ImageType{
 const a=new Uint8Array(buffer),v=new DataView(buffer);
 const fail=()=>{throw new MutationError("That file is not a valid still JPG, PNG or WebP photo.",422)};
 if(a.length<16||a.length>MAX_IMAGE_BYTES||!Object.hasOwn(extensions,declared))return fail() as never;
 const str=(i:number,n:number)=>String.fromCharCode(...a.subarray(i,i+n));
 if(declared==="image/png"){
   if(str(0,8)!=="\x89PNG\r\n\x1a\n"||a.length<45)fail();
   let i=8,w=0,h=0,idat=false,ended=false;
   while(i+12<=a.length){const length=v.getUint32(i),kind=str(i+4,4);if(length>a.length-i-12||!/^[A-Za-z]{4}$/.test(kind))fail();
     if(i===8){if(kind!=="IHDR"||length!==13)fail();w=v.getUint32(i+8);h=v.getUint32(i+12);dimensions(w,h);}
     else if(kind==="IHDR"||kind==="acTL"||kind==="fcTL"||kind==="fdAT")fail();
     if(kind==="IDAT"){if(!length)fail();idat=true;}
     i+=length+12;if(kind==="IEND"){if(length||i!==a.length||!idat)fail();ended=true;break;}
   }if(!ended||!w||!h)fail();
 }else if(declared==="image/jpeg"){
   if(a[0]!==255||a[1]!==216||a[a.length-2]!==255||a[a.length-1]!==217)fail();
   let i=2,found=false,sos=false;
   while(i+3<a.length){if(a[i++]!==255)fail();while(a[i]===255&&i<a.length)i++;const marker=a[i++];
     if(marker===0xd9)break;
     if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue;
     if(i+2>a.length)fail();const n=v.getUint16(i);if(n<2||i+n>a.length)fail();
     if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){if(n<8)fail();dimensions(v.getUint16(i+5),v.getUint16(i+3));found=true;}
     if(marker===0xda){sos=true;break;}i+=n;
   }if(!found||!sos)fail();
 }else{
   if(str(0,4)!=="RIFF"||str(8,4)!=="WEBP"||v.getUint32(4,true)+8!==a.length)fail();
   let i=12,found=false;
   while(i+8<=a.length){const kind=str(i,4),n=v.getUint32(i+4,true),b=i+8,end=b+n;if(end>a.length)fail();
     if(kind==="ANIM"||kind==="ANMF")fail();
     if(kind==="VP8X"){if(n!==10||(a[b]&2)!==0)fail();dimensions(1+a[b+4]+a[b+5]*256+a[b+6]*65536,1+a[b+7]+a[b+8]*256+a[b+9]*65536);}
     if(kind==="VP8 "){if(n<10||a[b+3]!==0x9d||a[b+4]!==1||a[b+5]!==0x2a||found)fail();dimensions(v.getUint16(b+6,true)&0x3fff,v.getUint16(b+8,true)&0x3fff);found=true;}
     if(kind==="VP8L"){if(n<5||a[b]!==0x2f||found)fail();const bits=v.getUint32(b+1,true);dimensions((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1);found=true;}
     i=end+(n%2);
   }if(i!==a.length||!found)fail();
 }
 return declared as ImageType;
}
export type UploadReceipt={id:string;request_id:string;purpose:"entry"|"album";object_key:string;image_url:string;content_type:string;content_sha256:string;byte_size:number};
export async function uploadImage(db:DbAdapter,form:FormData,purpose:"entry"|"album"):Promise<UploadReceipt>{
 const raw=form.get("file");if(!raw||typeof raw==="string"||typeof raw.arrayBuffer!=="function")throw new MutationError("Choose a photo.");
 if(form.getAll("file").length!==1)throw new MutationError("Upload one photo per request.");
 if(raw.size<16||raw.size>MAX_IMAGE_BYTES)throw new MutationError("Photo must be under 10 MB.",413);
 const data=await raw.arrayBuffer(),type=inspectImage(data,raw.type);
 const request=requestId(form.get("request_id")??undefined);
 const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",data))].map(b=>b.toString(16).padStart(2,"0")).join("");
 const existing=await db.queryFirst<UploadReceipt>("SELECT * FROM uploaded_images WHERE request_id=?",[request]);
 if(existing){if(existing.purpose!==purpose||existing.content_sha256!==hash||existing.content_type!==type)throw new MutationError("Upload retry does not match the original photo.",409);return existing;}
 let bucket:{put(key:string,data:ArrayBuffer,opts:{httpMetadata:{contentType:string}}):Promise<unknown>}|undefined;
 try{const {getCloudflareContext}=await import("@opennextjs/cloudflare");bucket=(getCloudflareContext().env as Record<string,unknown>).PHOTOS_BUCKET as typeof bucket;}catch{}
 if(!bucket)throw new MutationError("Photo storage is unavailable. The photo was not saved; please retry.",503);
 const id=crypto.randomUUID(),key=(purpose==="album"?"album/":"photos/misc/")+id+"."+extensions[type],url=publicBase+key;
 try{await bucket.put(key,data,{httpMetadata:{contentType:type}});}catch{throw new MutationError("Photo upload failed. Nothing was attached; please retry.",503);}
 const inserted=await db.queryFirst<UploadReceipt>("INSERT INTO uploaded_images(id,request_id,content_sha256,purpose,object_key,image_url,content_type,byte_size) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(request_id) DO NOTHING RETURNING *",[id,request,hash,purpose,key,url,type,data.byteLength]);
 if(inserted)return inserted;
 const concurrent=await db.queryFirst<UploadReceipt>("SELECT * FROM uploaded_images WHERE request_id=?",[request]);
 if(!concurrent||concurrent.purpose!==purpose||concurrent.content_sha256!==hash||concurrent.content_type!==type)throw new MutationError("Upload retry does not match the original photo.",409);
 // A racing or interrupted write may leave an unreferenced R2 object. Never delete uncertain objects.
 return concurrent;
}
export async function attachEntryPhoto(db:DbAdapter,entryId:number,url:string,label:string|null){
 const receipt=await db.queryFirst("SELECT id FROM uploaded_images WHERE purpose='entry' AND image_url=?",[url]);
 if(!receipt)throw new MutationError("This photo was not uploaded by Movie Diary.",422);
 if(!await db.queryFirst("SELECT id FROM diary_entries WHERE id=?",[entryId]))throw new MutationError("Entry not found.",404);
 const inserted=await db.queryFirst<{id:number}>("INSERT INTO photos(entry_id,url,label) SELECT de.id,u.image_url,? FROM diary_entries de JOIN uploaded_images u ON u.image_url=? AND u.purpose='entry' WHERE de.id=? AND NOT EXISTS (SELECT 1 FROM photos WHERE entry_id=de.id AND url=u.image_url) RETURNING id",[label,url,entryId]);
 const photo=inserted??await db.queryFirst<{id:number}>("SELECT id FROM photos WHERE entry_id=? AND url=? ORDER BY id LIMIT 1",[entryId,url]);
 if(!photo)throw new MutationError("The photo could not be attached. Retry the same upload.",409);
 return photo.id;
}
