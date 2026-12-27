export class MutationError extends Error {
  constructor(message:string,public status=400){super(message);}
}
export function positiveId(value:unknown):number|null{
  if(typeof value!=="string"&&typeof value!=="number")return null;
  const raw=String(value);if(!/^[1-9]\d*$/.test(raw))return null;
  const id=Number(raw);return Number.isSafeInteger(id)?id:null;
}
export function requestId(value:unknown):string{
  if(value===undefined||value===null||value==="")return crypto.randomUUID();
  if(typeof value!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw new MutationError("Invalid request identifier.");
  return value.toLowerCase();
}
export async function requestHash(value:unknown){
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)));
 return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
export async function boundedBytes(request:Request,max:number):Promise<ArrayBuffer>{
 const stated=request.headers.get("content-length");if(stated&&(!/^\d+$/.test(stated)||Number(stated)>max))throw new MutationError("Request is too large.",413);
 const reader=request.body?.getReader();if(!reader)throw new MutationError("Request body is required.");
 const chunks:Uint8Array[]=[];let size=0;
 while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>max){await reader.cancel().catch(()=>{});throw new MutationError("Request is too large.",413);}chunks.push(chunk.value);}
 const data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
 return data.buffer;
}
export async function boundedJson(request:Request,max=131072):Promise<unknown>{
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))throw new MutationError("Expected JSON.",415);
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await boundedBytes(request,max)));}
 catch(error){if(error instanceof MutationError)throw error;throw new MutationError("Invalid JSON.");}
}
export function dateValue(value:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+"T00:00:00Z");return Number.isFinite(+d)&&d.toISOString().slice(0,10)===value;}
export function safeHttpUrl(value:string){if(value==="")return true;try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&value.length<=2048;}catch{return false;}}
