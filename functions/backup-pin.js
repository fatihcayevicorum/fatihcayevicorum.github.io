"use strict";
// Backup authorization is independent of the retired savings UI and may be
// renewed while a backup/restore maintenance lock is active.
function buildBackupPinGrant({db,HttpsError,ownerUid,verifyPin,now=()=>Date.now()}){
 return async request=>{
  if(request.auth?.uid!==ownerUid)throw new HttpsError("permission-denied","Yalnızca ana yönetici bu işlemi yapabilir.");
  const verified=await verifyPin(ownerUid,request.data?.pin);
  if(verified?.verified!==true||!Number.isFinite(verified.pinVersion))throw new HttpsError("permission-denied","PIN doğrulanamadı.");
  return db.runTransaction(async tx=>{
   const security=await tx.get(db.doc("adminSecurity/sensitiveAccess"));
   if(!security.exists||(security.data()?.updatedAtMs||0)!==verified.pinVersion)throw new HttpsError("permission-denied","PIN değişti. Yeniden doğrulayın.");
   const expiresAtMs=now()+600000;
   tx.set(db.doc("adminBackupControl/authorization"),{expiresAtMs,pinVersion:verified.pinVersion});
   return {verified:true,validForSeconds:600};
  });
 };
}
module.exports={buildBackupPinGrant};
