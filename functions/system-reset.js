"use strict";
const crypto=require("node:crypto");

function buildSystemReset({db,auth,bucket,ownerUid,HttpsError,access,lock,unlock,assertLock,writeJob,now=()=>Date.now()}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const jobRef=id=>db.doc("adminBackupJobs/"+id);
 const control=db.doc("adminBackupControl/state");
 const protectedPaths=id=>new Set([
  "staffUsers/"+ownerUid,
  "adminSecurity/sensitiveAccess",
  "adminSavingsSessions/"+ownerUid,
  "adminBackupControl/state",
  "adminBackupJobs/"+id
 ]);
 const owner=request=>{if(request.auth?.uid!==ownerUid)fail("permission-denied","Bu işlem yalnızca ana yönetici tarafından yapılabilir.")};
 async function start(request){
  owner(request);
  if(request.data?.confirmation!=="SİSTEMİ SIFIRLA")fail("invalid-argument","Sıfırlama onayı eksik.");
  await access(request);
  const id=crypto.randomUUID();
  await lock("reset",id);
  try{
   const rootNames=(await db.listCollections()).map(item=>item.id).sort();
   await writeJob(jobRef(id),{operation:"reset",status:"running",stage:"firestore",rootNames,rootIndex:0,deletedDocuments:0,startedAtMs:now(),heartbeatAtMs:now(),error:""});
   return{jobId:id,completed:false};
  }catch(error){await unlock(id).catch(()=>{});throw error}
 }
 async function resume(request){
  owner(request);
  const id=String(request.data?.jobId||"");
  if(!/^[a-f0-9-]{36}$/.test(id))fail("invalid-argument","Sıfırlama işlem kimliği geçersiz.");
  await verifyPin(request.auth.uid,request.data?.pin);
  await assertLock(id);
  const ref=jobRef(id),snap=await ref.get();
  if(!snap.exists||snap.data()?.operation!=="reset")fail("not-found","Sıfırlama işlemi bulunamadı.");
  const job=snap.data(),deadline=now()+30000;
  try{
   let stage=job.stage||"firestore",rootIndex=Number(job.rootIndex)||0,deletedDocuments=Number(job.deletedDocuments)||0;const rootNames=Array.isArray(job.rootNames)?job.rootNames:[];
   while(now()<deadline){
    await assertLock(id);
    if(stage==="firestore"){
     if(rootIndex>=rootNames.length){stage="auth";await writeJob(ref,{stage,rootIndex,heartbeatAtMs:now()});continue}
     const root=db.collection(rootNames[rootIndex]),keep=protectedPaths(id),refs=await root.listDocuments();
     const target=refs.find(item=>!keep.has(item.path));
     if(target){await db.recursiveDelete(target);deletedDocuments++;await writeJob(ref,{stage,rootIndex,deletedDocuments,heartbeatAtMs:now()});continue}
     rootIndex++;await writeJob(ref,{stage,rootIndex,deletedDocuments,heartbeatAtMs:now()});
    }else if(stage==="auth"){
     const page=await auth.listUsers(1000);
     const uids=page.users.map(user=>user.uid).filter(uid=>uid!==ownerUid);
     if(uids.length){const result=await auth.deleteUsers(uids);if(result.failureCount)fail("internal","Bazı kullanıcı girişleri silinemedi. İşlem kilitli kaldı; devam ettirin.");await writeJob(ref,{stage,deletedUsers:(Number(job.deletedUsers)||0)+uids.length,heartbeatAtMs:now()});}
     else {stage="storage";await writeJob(ref,{stage,heartbeatAtMs:now()});}
    }else if(stage==="storage"){
     const [files]=await bucket.getFiles();
     const removable=files.filter(file=>!file.name.startsWith("boiler-firmware/"));
     for(const file of removable.slice(0,100)){await file.delete({ignoreNotFound:true});}
     if(removable.length===0){stage="finish";await writeJob(ref,{stage,heartbeatAtMs:now()});}
     else await writeJob(ref,{stage,deletedFiles:(Number(job.deletedFiles)||0)+Math.min(100,removable.length),heartbeatAtMs:now()});
    }else if(stage==="finish"){
     await unlock(id);
     await db.doc("adminSavingsSessions/"+ownerUid).delete().catch(()=>{});
     await control.delete().catch(()=>{});
     await ref.delete().catch(()=>{});
     return{completed:true,jobId:id,deletedDocuments,ownerPreserved:true};
    }else fail("data-loss","Sıfırlama aşaması geçersiz.");
    job.stage=stage;job.rootIndex=rootIndex;job.deletedDocuments=deletedDocuments;
   }
   await writeJob(ref,{status:"running",stage,rootIndex,deletedDocuments,heartbeatAtMs:now()});
   return{completed:false,jobId:id,stage,deletedDocuments};
  }catch(error){
   await writeJob(ref,{status:"failed",stage,rootIndex,deletedDocuments,error:String(error.message||error).slice(0,500),heartbeatAtMs:now()}).catch(()=>{});
   throw error;
  }
 }
 return{start,resume};
}
module.exports={buildSystemReset};
