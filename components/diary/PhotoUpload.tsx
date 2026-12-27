"use client";
import {useState,useRef,useEffect} from "react";
import Image from "next/image";
import {Upload,X,Loader2,RefreshCw} from "lucide-react";
import {motion,AnimatePresence} from "framer-motion";
interface PhotoFile { id:string;file:File;previewUrl:string;uploadedUrl?:string;uploading:boolean;error?:string;attachedId?:number }
interface PhotoUploadProps {entryId?:number;onChange?:(urls:string[])=>void;onUploaded?:(photo:{id:number;url:string})=>void;onPendingChange?:(pending:boolean)=>void;disabled?:boolean}
export function PhotoUpload({entryId,onChange,onUploaded,onPendingChange,disabled=false}:PhotoUploadProps){
 const [photos,setPhotos]=useState<PhotoFile[]>([]),[error,setError]=useState("");
 const records=useRef<PhotoFile[]>([]),inputRef=useRef<HTMLInputElement>(null),mounted=useRef(true),controllers=useRef(new Map<string,AbortController>());
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;for(const c of controllers.current.values())c.abort();for(const p of records.current)URL.revokeObjectURL(p.previewUrl);};},[]);
 function commit(next:PhotoFile[]){records.current=next;if(!mounted.current)return;setPhotos(next);onChange?.(next.map(p=>p.uploadedUrl).filter((url):url is string=>!!url));onPendingChange?.(next.some(p=>p.uploading||!!p.error));}
 function patch(id:string,update:Partial<PhotoFile>){commit(records.current.map(p=>p.id===id?{...p,...update}:p));}
 async function upload(photo:PhotoFile){
  if(controllers.current.has(photo.id)||!records.current.some(p=>p.id===photo.id))return;
  const controller=new AbortController();controllers.current.set(photo.id,controller);patch(photo.id,{uploading:true,error:undefined});
  try{
   const form=new FormData();form.append("file",photo.file);form.append("request_id",photo.id);if(entryId)form.append("entry_id",String(entryId));
   const response=await fetch("/api/upload",{method:"POST",body:form,signal:controller.signal});
   const data=await response.json() as {url?:string;id?:number;error?:string};
   if(!response.ok||typeof data.url!=="string"||(entryId&&!Number.isSafeInteger(data.id)))throw new Error(data.error||"Upload did not complete. Retry this photo.");
   if(!mounted.current||!records.current.some(p=>p.id===photo.id))return;
   patch(photo.id,{uploadedUrl:data.url,attachedId:data.id,uploading:false,error:undefined});
   if(data.id)onUploaded?.({id:data.id,url:data.url});
  }catch(problem){if(!controller.signal.aborted&&mounted.current)patch(photo.id,{uploading:false,error:problem instanceof Error?problem.message:"Upload failed."});}
  finally{controllers.current.delete(photo.id);}
 }
 async function handleFiles(files:FileList){
  if(disabled)return;setError("");const remaining=6-records.current.length;
  const selected=Array.from(files),valid=selected.filter(file=>["image/jpeg","image/png","image/webp"].includes(file.type)&&file.size>0&&file.size<=10*1024*1024).slice(0,remaining);
  if(valid.length!==selected.length)setError("Some photos were skipped: up to 6 JPG, PNG or WebP photos, 10 MB each.");
  const next=valid.map(file=>({id:crypto.randomUUID(),file,previewUrl:URL.createObjectURL(file),uploading:true}));
  commit([...records.current,...next]);for(const photo of next)await upload(photo);
 }
 function remove(id:string){const photo=records.current.find(p=>p.id===id);if(!photo||photo.attachedId)return;controllers.current.get(id)?.abort();URL.revokeObjectURL(photo.previewUrl);commit(records.current.filter(p=>p.id!==id));}
 return <div className="space-y-3">
  <div onClick={()=>!disabled&&inputRef.current?.click()} onDrop={event=>{event.preventDefault();void handleFiles(event.dataTransfer.files);}} onDragOver={event=>event.preventDefault()} className="border-2 border-dashed border-[#e8dcc8] rounded-xl p-6 text-center cursor-pointer hover:border-rose-300 hover:bg-rose-50/30 transition-colors">
   <Upload size={24} className="mx-auto text-[#c99f7f] mb-2"/><p className="text-sm text-[#7a5c47] font-medium">Drop photos here or click to upload</p><p className="text-xs text-[#b8a090] mt-1">JPG, PNG or WebP, up to 10 MB each (6 photos)</p><input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" disabled={disabled} onChange={event=>{if(event.target.files){void handleFiles(event.target.files);event.target.value="";}}}/>
  </div>
  {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
  <AnimatePresence>{photos.length>0&&<motion.div initial={{opacity:0}} animate={{opacity:1}} className="grid grid-cols-2 sm:grid-cols-3 gap-2">{photos.map(photo=><div key={photo.id} className="space-y-1 min-w-0">
    <motion.div className="relative aspect-square rounded-lg overflow-hidden bg-[#f0e6d2] group shadow-sm">
     <Image src={photo.previewUrl} alt="Upload preview" fill className="object-cover" unoptimized/>
     {photo.uploading&&<div className="absolute inset-0 bg-black/30 flex items-center justify-center"><Loader2 size={20} className="text-white animate-spin"/></div>}
     {photo.error&&<div className="absolute inset-0 bg-red-700/60 flex items-center justify-center"><p className="text-white text-xs">Upload failed</p></div>}
     {!photo.attachedId&&<button type="button" disabled={disabled} aria-label="Remove photo" onClick={()=>remove(photo.id)} className="absolute top-1 right-1 bg-white/90 rounded-full p-2 shadow"><X size={14}/></button>}
    </motion.div>
    {photo.error&&<><p role="alert" className="text-xs text-rose-700 break-words">{photo.error}</p><button type="button" disabled={disabled} onClick={()=>void upload(photo)} className="text-sm flex items-center gap-1 text-rose-700"><RefreshCw size={14}/> Retry upload</button></>}
    {photo.uploadedUrl&&<p className="text-xs text-emerald-700">{photo.attachedId?"Attached to entry":"Ready to save"}</p>}
   </div>)}</motion.div>}</AnimatePresence>
 </div>;
}
