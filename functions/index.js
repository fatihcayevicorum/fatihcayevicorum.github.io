"use strict";
const crypto=require("crypto");
const{onCall:firebaseOnCall,HttpsError}=require("firebase-functions/v2/https");
const{onDocumentCreated:firebaseOnDocumentCreated,onDocumentUpdated:firebaseOnDocumentUpdated,onDocumentWritten:firebaseOnDocumentWritten}=require("firebase-functions/v2/firestore");
const{onSchedule:firebaseOnSchedule}=require("firebase-functions/v2/scheduler");
const{initializeApp}=require("firebase-admin/app");
const{getAuth}=require("firebase-admin/auth");
const{FieldValue,getFirestore,Timestamp,GeoPoint}=require("firebase-admin/firestore");
const{getStorage}=require("firebase-admin/storage");
const{getMessaging}=require("firebase-admin/messaging");
const{logger}=require("firebase-functions");
initializeApp();
const db=getFirestore();
const OWNER_UID="obuZLQXuPAWsHE20bZxcAxCNsO02";
// R572: all application writers share the backup/restore maintenance gate.
const systemBackup=require('./system-backup').buildSystemBackup({db,bucket:getStorage().bucket(),auth:getAuth(),Timestamp,GeoPoint,FieldValue,HttpsError,ownerUid:OWNER_UID,projectId:process.env.GCLOUD_PROJECT||db.projectId});
const onCall=(options,handler)=>firebaseOnCall(options,systemBackup.guard(handler));
const onDocumentCreated=(options,handler)=>firebaseOnDocumentCreated(options,systemBackup.guard(handler,'background'));
const onDocumentUpdated=(options,handler)=>firebaseOnDocumentUpdated(options,systemBackup.guard(handler,'background'));
const onDocumentWritten=(options,handler)=>firebaseOnDocumentWritten(options,systemBackup.guard(handler,'background'));
const onSchedule=(options,handler)=>firebaseOnSchedule(options,systemBackup.guard(handler,'background'));

exports.changePosSalesMode=onCall({region:"europe-west1",cors:true},require('./pos-sales-mode').buildPosSalesMode({db,FieldValue,HttpsError,requireOwner}));

const PANEL_IDS=["themeSave","backgroundAdd","backgroundDelete","tea","pos","currentAccounts","currentAccountTransfer","menu","stock","credit","merchant","reports","cash","home","personnel"];

function businessDateNow(now=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul"}).format(now)}
function numberValue(value){return Number(value)||0}
function requireOwner(request){if(request.auth?.uid!==OWNER_UID)throw new HttpsError("permission-denied","Bu işlem yalnızca ana yönetici tarafından yapılabilir.")}
function personnelAccessLocked(data={},now=Date.now()){return Array.isArray(data.permissions)&&data.permissions.includes("personnel")&&Number(data.personnelAccessLockedUntilMs)>now}
function nextPersonnelAccessAtMs(now=Date.now()){const date=businessDateNow(new Date(now)),todayReset=new Date(`${date}T05:00:00+03:00`).getTime();return now<todayReset?todayReset:todayReset+24*60*60*1000}
async function requirePanel(request,panel){if(request.auth?.uid===OWNER_UID)return;if(!request.auth?.uid)throw new HttpsError("unauthenticated","Oturum açmanız gerekiyor.");const snap=await db.doc(`staffUsers/${request.auth.uid}`).get(),data=snap.data()||{},permissions=Array.isArray(data.permissions)?data.permissions:[],legacyCurrentTransfer=panel==="currentAccountTransfer"&&data.permissionSchemaVersion!=="r286"&&permissions.includes("pos");if(!snap.exists||data.active!==true)throw new HttpsError("permission-denied","Bu işlem için panel yetkiniz bulunmuyor.");if(personnelAccessLocked(data))throw new HttpsError("failed-precondition","Bugünkü çalışmanızı tamamladınız. Yeni işletme günü saat 05.00'te açılır.");if(!permissions.includes(panel)&&!legacyCurrentTransfer)throw new HttpsError("permission-denied","Bu işlem için panel yetkiniz bulunmuyor.")}
function normalizePhone(value){let digits=String(value||"").replace(/\D/g,"");if(digits.startsWith("0090"))digits=digits.slice(2);if(digits.length===11&&digits.startsWith("0"))digits=`90${digits.slice(1)}`;if(digits.length===10)digits=`90${digits}`;if(digits.length!==12||!digits.startsWith("90"))throw new HttpsError("invalid-argument","Telefon numarası geçersiz.");return digits}
function loginEmail(phone){return`p${phone}@login.fatihcayevi.local`}
function cleanPermissions(value){const permissions=[...new Set(Array.isArray(value)?value:[])].filter(x=>PANEL_IDS.includes(x));if(!permissions.length)throw new HttpsError("invalid-argument","En az bir panel yetkisi seçin.");if(permissions.includes("personnel")&&permissions.length!==1)throw new HttpsError("invalid-argument","Personel yetkisi diğer yetkilerle birlikte seçilemez.");return permissions}
function cleanName(value){const name=String(value||"").trim().slice(0,60);if(name.length<2)throw new HttpsError("invalid-argument","Kullanıcı adı geçersiz.");return name}
function cleanPassword(value,required=true){const password=String(value||"");if(required&&password.length<8)throw new HttpsError("invalid-argument","Şifre en az 8 karakter olmalı.");if(password&&password.length<8)throw new HttpsError("invalid-argument","Şifre en az 8 karakter olmalı.");return password}
function cleanDeviceLimit(value,fallback){const limit=Math.floor(Number(value));return Number.isFinite(limit)?Math.min(10,Math.max(1,limit)):fallback}
async function auditUserAction(type,targetUid,actorUid,data={}){await db.collection("staffUserAudit").add({type,targetUid,actorUid,...data,createdAtMs:Date.now(),createdAt:FieldValue.serverTimestamp()})}
function cleanPin(value){const pin=String(value||"").trim();if(!/^\d{4,6}$/.test(pin))throw new HttpsError("invalid-argument","PIN 4–6 rakam olmalı.");return pin}
function pinHash(pin,salt){return crypto.scryptSync(pin,salt,64).toString("hex")}
function safeHashEqual(a,b){try{return crypto.timingSafeEqual(Buffer.from(String(a),"hex"),Buffer.from(String(b),"hex"))}catch{return false}}

exports.setSensitivePin=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);const newPin=cleanPin(request.data?.newPin),currentPin=String(request.data?.currentPin||"").trim(),ref=db.doc("adminSecurity/sensitiveAccess"),snap=await ref.get(),old=snap.data()||{};
  if(snap.exists&&(!currentPin||!safeHashEqual(pinHash(currentPin,old.salt||""),old.pinHash||"")))throw new HttpsError("permission-denied","Mevcut PIN yanlış.");
  const salt=crypto.randomBytes(24).toString("hex");await ref.set({salt,pinHash:pinHash(newPin,salt),updatedAtMs:Date.now(),updatedAt:FieldValue.serverTimestamp(),updatedBy:request.auth.uid});await auditUserAction("sensitive-pin-update",OWNER_UID,request.auth.uid);return{updated:true};
});
async function verifySensitivePinValue(uid,value){
  if(!uid)throw new HttpsError("unauthenticated","Oturum açmanız gerekiyor.");const pin=cleanPin(value),ref=db.doc("adminSecurity/sensitiveAccess"),snap=await ref.get();if(!snap.exists)throw new HttpsError("failed-precondition","Yönetici PIN'i henüz oluşturulmadı.");
  const data=snap.data(),attemptRef=db.doc(`sensitivePinAttempts/${uid}`),attemptSnap=await attemptRef.get(),attempt=attemptSnap.data()||{},now=Date.now();if(Number(attempt.lockedUntilMs)>now)throw new HttpsError("resource-exhausted","Geçici olarak kilitlendi.");
  if(!safeHashEqual(pinHash(pin,data.salt||""),data.pinHash||"")){const count=Number(attempt.count)||0,next=count+1,lockedUntilMs=next>=5?now+5*60*1000:0;await attemptRef.set({count:next>=5?0:next,lockedUntilMs,updatedAt:FieldValue.serverTimestamp()},{merge:true});throw new HttpsError(lockedUntilMs?"resource-exhausted":"permission-denied","PIN yanlış.")}
  await attemptRef.delete().catch(()=>{});return{verified:true,validForSeconds:600};
}
exports.verifySensitivePin=onCall({region:"europe-west1",cors:true},async request=>{
  return verifySensitivePinValue(request.auth?.uid,request.data?.pin);
});

exports.createStaffUser=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);const phone=normalizePhone(request.data?.phone),password=cleanPassword(request.data?.password),displayName=cleanName(request.data?.displayName),permissions=cleanPermissions(request.data?.permissions),deviceLimit=cleanDeviceLimit(request.data?.deviceLimit,1);
  try{const user=await getAuth().createUser({email:loginEmail(phone),password,displayName,disabled:request.data?.active===false});await db.doc(`staffUsers/${user.uid}`).set({displayName,phone,role:"staff",active:request.data?.active!==false,permissions,permissionSchemaVersion:"r286",deviceLimit,createdAtMs:Date.now(),createdAt:FieldValue.serverTimestamp(),createdBy:request.auth.uid,updatedAt:FieldValue.serverTimestamp()});await auditUserAction("create",user.uid,request.auth.uid,{displayName,phone,permissions,deviceLimit});return{uid:user.uid}}catch(error){if(error.code==="auth/email-already-exists")throw new HttpsError("already-exists","Bu telefon numarası zaten kayıtlı.");throw new HttpsError("internal",error.message)}
});
exports.updateStaffUser=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);const uid=String(request.data?.uid||"");if(!uid||uid===OWNER_UID)throw new HttpsError("invalid-argument","Kullanıcı geçersiz.");const phone=normalizePhone(request.data?.phone),password=cleanPassword(request.data?.password,false),displayName=cleanName(request.data?.displayName),permissions=cleanPermissions(request.data?.permissions),active=request.data?.active!==false,deviceLimit=cleanDeviceLimit(request.data?.deviceLimit,1);
  const update={email:loginEmail(phone),displayName,disabled:!active};if(password)update.password=password;
  try{await getAuth().updateUser(uid,update);await db.doc(`staffUsers/${uid}`).set({displayName,phone,role:"staff",active,permissions,permissionSchemaVersion:"r286",deviceLimit,updatedAt:FieldValue.serverTimestamp(),updatedBy:request.auth.uid},{merge:true});await auditUserAction("update",uid,request.auth.uid,{displayName,phone,permissions,active,deviceLimit,passwordChanged:Boolean(password)});return{uid}}catch(error){if(error.code==="auth/email-already-exists")throw new HttpsError("already-exists","Bu telefon numarası zaten kayıtlı.");throw new HttpsError("internal",error.message)}
});
exports.deleteStaffUser=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);const uid=String(request.data?.uid||"");if(!uid||uid===OWNER_UID)throw new HttpsError("invalid-argument","Ana yönetici silinemez.");const profile=await db.doc(`staffUsers/${uid}`).get();await getAuth().deleteUser(uid);await db.doc(`staffUsers/${uid}`).delete();await auditUserAction("delete",uid,request.auth.uid,{displayName:profile.data()?.displayName||"",phone:profile.data()?.phone||""});return{uid}
});
exports.submitOwnStaffProfileChange=onCall({region:"europe-west1",cors:true},async request=>{
  const uid=request.auth?.uid;if(!uid)throw new HttpsError("unauthenticated","Oturum açmanız gerekiyor.");if(uid===OWNER_UID)throw new HttpsError("permission-denied","Ana yönetici bilgileri Kullanıcı Yönetimi'nden değiştirilir.");
  const staffRef=db.doc(`staffUsers/${uid}`),staffSnap=await staffRef.get();if(!staffSnap.exists||staffSnap.data().active!==true)throw new HttpsError("permission-denied","Personel hesabı aktif değil.");
  const current=staffSnap.data(),displayName=cleanName(request.data?.displayName),phone=normalizePhone(request.data?.phone),passwordChangeRequested=request.data?.passwordChangeRequested===true,changeRef=db.doc(`staffProfileChangeRequests/${uid}`),existing=await changeRef.get();
  if(existing.exists&&existing.data().status==="pending")throw new HttpsError("failed-precondition","Zaten yönetici onayı bekleyen bir talebiniz var.");
  if(displayName===current.displayName&&phone===current.phone&&!passwordChangeRequested)throw new HttpsError("invalid-argument","Değiştirmek istediğiniz bir bilgi seçin.");
  if(phone!==current.phone){try{const found=await getAuth().getUserByEmail(loginEmail(phone));if(found.uid!==uid)throw new HttpsError("already-exists","Bu telefon numarası başka hesapta kayıtlı.")}catch(error){if(error instanceof HttpsError)throw error;if(error.code!=="auth/user-not-found")throw new HttpsError("internal",error.message)}}
  const now=Date.now(),body=`${current.displayName||"Personel"} kullanıcı bilgilerini güncellemek için onay bekliyor.`;
  const batch=db.batch();batch.set(changeRef,{uid,currentDisplayName:current.displayName||"",currentPhone:current.phone||"",requestedDisplayName:displayName,requestedPhone:phone,passwordChangeRequested,status:"pending",createdAtMs:now,createdAt:FieldValue.serverTimestamp(),requestedBy:uid,updatedAtMs:now,updatedAt:FieldValue.serverTimestamp()});batch.set(db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/staff-profile-change-${uid}`),{type:"staff-profile-change",title:"Personel ayar talebi",body,staffUid:uid,staffName:current.displayName||"Personel",ownerOnly:true,link:"/bildirim-merkezi/#personel-ayar-talepleri",readBy:{},createdAtMs:now,createdAt:FieldValue.serverTimestamp()},{merge:true});await batch.commit();
  sendAdminTeaPush({type:"admin-staff-profile-change",tag:`staff-profile-change-${uid}`,body,link:`${SITE_URL}/bildirim-merkezi/#personel-ayar-talepleri`}).catch(error=>logger.warn("Personel ayar talebi push bildirimi gönderilemedi.",{uid,error:String(error.message||error)}));
  await auditUserAction("staff-profile-change-request",uid,uid,{displayNameChanged:displayName!==current.displayName,phoneChanged:phone!==current.phone,passwordChangeRequested});return{status:"pending"}
});
exports.resolveStaffProfileChange=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);const uid=String(request.data?.uid||""),action=String(request.data?.action||"");if(!uid||uid===OWNER_UID||!["approve","reject"].includes(action))throw new HttpsError("invalid-argument","Talep bilgisi geçersiz.");
  const changeRef=db.doc(`staffProfileChangeRequests/${uid}`),changeSnap=await changeRef.get();if(!changeSnap.exists||changeSnap.data().status!=="pending")throw new HttpsError("failed-precondition","Bu talep daha önce işleme alınmış.");const change=changeSnap.data(),now=Date.now(),notificationRef=db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/staff-profile-change-${uid}`);
  if(action==="reject"){const batch=db.batch();batch.set(changeRef,{status:"rejected",resolvedAtMs:now,resolvedAt:FieldValue.serverTimestamp(),resolvedBy:request.auth.uid,updatedAtMs:now,updatedAt:FieldValue.serverTimestamp()},{merge:true});batch.update(notificationRef,{[`readBy.${request.auth.uid}`]:true,readAtMs:now,updatedAt:FieldValue.serverTimestamp()});await batch.commit();await auditUserAction("staff-profile-change-reject",uid,request.auth.uid);return{status:"rejected"}}
  const staffRef=db.doc(`staffUsers/${uid}`),staffSnap=await staffRef.get();if(!staffSnap.exists||staffSnap.data().active!==true)throw new HttpsError("failed-precondition","Personel hesabı aktif değil.");
  const displayName=cleanName(change.requestedDisplayName),phone=normalizePhone(change.requestedPhone);try{const found=await getAuth().getUserByEmail(loginEmail(phone));if(found.uid!==uid)throw new HttpsError("already-exists","Bu telefon numarası başka hesapta kayıtlı.")}catch(error){if(error instanceof HttpsError)throw error;if(error.code!=="auth/user-not-found")throw new HttpsError("internal",error.message)}
  await getAuth().updateUser(uid,{email:loginEmail(phone),displayName,disabled:false});const linkedPersonnel=await db.collection("adminPersonnel").where("linkedUserUid","==",uid).get(),passwordChangeRequested=change.passwordChangeRequested===true,passwordAuthorizedUntilMs=passwordChangeRequested?now+24*60*60*1000:0,batch=db.batch();batch.set(staffRef,{displayName,phone,active:true,updatedAtMs:now,updatedAt:FieldValue.serverTimestamp(),updatedBy:request.auth.uid},{merge:true});linkedPersonnel.docs.forEach(item=>batch.set(item.ref,{displayName,phone,updatedAtMs:now,updatedAt:FieldValue.serverTimestamp(),updatedBy:request.auth.uid},{merge:true}));batch.set(changeRef,{status:"approved",approvedAtMs:now,approvedAt:FieldValue.serverTimestamp(),resolvedBy:request.auth.uid,passwordAuthorizedUntilMs,passwordCompleted:!passwordChangeRequested,updatedAtMs:now,updatedAt:FieldValue.serverTimestamp()},{merge:true});batch.update(notificationRef,{[`readBy.${request.auth.uid}`]:true,readAtMs:now,updatedAt:FieldValue.serverTimestamp()});await batch.commit();await auditUserAction("staff-profile-change-approve",uid,request.auth.uid,{displayName,phone,passwordChangeRequested});return{status:"approved",passwordChangeRequested,passwordAuthorizedUntilMs}
});
exports.completeOwnStaffPasswordChange=onCall({region:"europe-west1",cors:true},async request=>{
  const uid=request.auth?.uid;if(!uid||uid===OWNER_UID)throw new HttpsError("permission-denied","Bu işlem personel hesabına özeldir.");const changeRef=db.doc(`staffProfileChangeRequests/${uid}`),changeSnap=await changeRef.get(),change=changeSnap.data()||{},now=Date.now();if(!changeSnap.exists||change.status!=="approved"||change.passwordChangeRequested!==true||change.passwordCompleted===true||Number(change.passwordAuthorizedUntilMs)<=now)throw new HttpsError("failed-precondition","Şifre değiştirme onayı bulunamadı veya süresi doldu.");const password=cleanPassword(request.data?.password);await getAuth().updateUser(uid,{password});await changeRef.set({status:"completed",passwordCompleted:true,passwordCompletedAtMs:now,passwordCompletedAt:FieldValue.serverTimestamp(),updatedAtMs:now,updatedAt:FieldValue.serverTimestamp()},{merge:true});await auditUserAction("staff-password-change-complete",uid,uid);return{status:"completed"}
});
exports.configureOwnerLogin=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);const phone=normalizePhone(request.data?.phone),password=cleanPassword(request.data?.password);try{await getAuth().updateUser(OWNER_UID,{email:loginEmail(phone),password,displayName:"Fatih Ali Altınlı",disabled:false});await db.doc(`staffUsers/${OWNER_UID}`).set({displayName:"Fatih Ali Altınlı",phone,role:"owner",active:true,permissions:PANEL_IDS.filter(id=>id!=="personnel"),permissionSchemaVersion:"r286",deviceLimit:7,updatedAt:FieldValue.serverTimestamp(),updatedBy:OWNER_UID},{merge:true});await auditUserAction("owner-phone-login",OWNER_UID,OWNER_UID,{phone});return{phone}}catch(error){if(error.code==="auth/email-already-exists")throw new HttpsError("already-exists","Bu telefon numarası başka hesapta kayıtlı.");throw new HttpsError("internal",error.message)}
});

exports.registerLoginDevice=onCall({region:"europe-west1",cors:true},async request=>{
  const uid=request.auth?.uid;if(!uid)throw new HttpsError("unauthenticated","Oturum açmanız gerekiyor.");const deviceId=String(request.data?.deviceId||"");if(!/^[a-f0-9]{36}$/.test(deviceId))throw new HttpsError("invalid-argument","Cihaz kimliği geçersiz.");
  let role="",profile=null,limit=1;if(uid===OWNER_UID){role="owner";profile=(await db.doc(`staffUsers/${uid}`).get()).data()||{};limit=7}else{const staff=await db.doc(`staffUsers/${uid}`).get();if(staff.exists&&staff.data().active!==false){role="staff";profile=staff.data();if(personnelAccessLocked(profile))throw new HttpsError("failed-precondition","Bugünkü çalışmanızı tamamladınız. Yeni işletme günü saat 05.00'te açılır.");limit=cleanDeviceLimit(profile.deviceLimit,1)}else{const merchant=await db.doc(`merchantProfiles/${uid}`).get();if(!merchant.exists||merchant.data().active===false)throw new HttpsError("permission-denied","Hesap aktif değil.");role="merchant";profile=merchant.data();limit=4}}
  const accountRef=db.doc(`accountDevices/${uid}`),deviceRef=accountRef.collection("devices").doc(deviceId),now=Date.now();await db.runTransaction(async tx=>{const account=await tx.get(accountRef),current=Array.isArray(account.data()?.deviceIds)?account.data().deviceIds:[];if(!current.includes(deviceId)&&current.length>=limit)throw new HttpsError("resource-exhausted",`Bu hesap en fazla ${limit} cihazda kullanılabilir.`);const ids=current.includes(deviceId)?current:[...current,deviceId];tx.set(accountRef,{uid,role,deviceLimit:limit,deviceIds:ids,updatedAtMs:now,updatedAt:FieldValue.serverTimestamp()},{merge:true});tx.set(deviceRef,{deviceId,deviceName:String(request.data?.deviceName||"Cihaz").slice(0,40),deviceType:String(request.data?.deviceType||"bilinmiyor").slice(0,20),platform:String(request.data?.platform||"").slice(0,50),userAgent:String(request.data?.userAgent||"").slice(0,240),firstSeenAtMs:now,lastSeenAtMs:now,lastSeenAt:FieldValue.serverTimestamp()},{merge:true})});return{allowed:true,role,deviceLimit:limit}
});
exports.clearLoginDevices=onCall({region:"europe-west1",cors:true},async request=>{
  const targetUid=String(request.data?.uid||"");if(!targetUid)throw new HttpsError("invalid-argument","Hesap geçersiz.");
  if(request.auth?.uid!==OWNER_UID){await requirePanel(request,"merchant");const merchant=await db.doc(`merchantProfiles/${targetUid}`).get();if(!merchant.exists)throw new HttpsError("permission-denied","Bu hesap için yetkiniz yok.")}
  const accountRef=db.doc(`accountDevices/${targetUid}`),devicesRef=accountRef.collection("devices"),devices=await devicesRef.get(),batch=db.batch();
  devices.docs.forEach(item=>batch.delete(item.ref));batch.delete(accountRef);await batch.commit();
  const[accountAfter,devicesAfter]=await Promise.all([accountRef.get(),devicesRef.limit(1).get()]);
  if(accountAfter.exists||!devicesAfter.empty)throw new HttpsError("internal","Cihaz kayıtları tam olarak temizlenemedi. Lütfen tekrar deneyin.");
  await getAuth().revokeRefreshTokens(targetUid).catch(error=>logger.warn("Oturumlar iptal edilemedi.",{targetUid,error:error.message}));
  await auditUserAction("clear-login-devices",targetUid,request.auth.uid,{cleared:devices.size});
  return{cleared:devices.size,verified:true}
});

exports.finishOwnPersonnelWorkday=onCall({region:"europe-west1",cors:true},async request=>{
  const uid=request.auth?.uid;if(!uid||uid===OWNER_UID)throw new HttpsError("permission-denied","Bu işlem yalnızca personel hesabına özeldir.");
  const ref=db.doc(`staffUsers/${uid}`),snap=await ref.get(),data=snap.data()||{},permissions=Array.isArray(data.permissions)?data.permissions:[];
  if(!snap.exists||data.active!==true||!permissions.includes("personnel"))throw new HttpsError("permission-denied","Aktif personel hesabı bulunamadı.");
  const now=Date.now(),lockedUntilMs=nextPersonnelAccessAtMs(now);await ref.set({personnelAccessLockedUntilMs:lockedUntilMs,personnelAccessLockedAtMs:now,personnelAccessLockedAt:FieldValue.serverTimestamp(),personnelAccessLockedBy:uid},{merge:true});
  await auditUserAction("personnel-workday-finish",uid,uid,{lockedUntilMs});await getAuth().revokeRefreshTokens(uid).catch(error=>logger.warn("Personel oturumları iptal edilemedi.",{uid,error:error.message}));return{locked:true,lockedUntilMs}
});

exports.resetPersonnelDailyAccess=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);const uid=String(request.data?.uid||"");if(!uid||uid===OWNER_UID)throw new HttpsError("invalid-argument","Personel hesabı geçersiz.");
  const ref=db.doc(`staffUsers/${uid}`),snap=await ref.get(),data=snap.data()||{},permissions=Array.isArray(data.permissions)?data.permissions:[];if(!snap.exists||!permissions.includes("personnel"))throw new HttpsError("failed-precondition","Personel hesabı bulunamadı.");
  await ref.set({personnelAccessLockedUntilMs:FieldValue.delete(),personnelAccessLockedAtMs:FieldValue.delete(),personnelAccessLockedAt:FieldValue.delete(),personnelAccessLockedBy:FieldValue.delete(),personnelAccessResetAtMs:Date.now(),personnelAccessResetAt:FieldValue.serverTimestamp(),personnelAccessResetBy:request.auth.uid},{merge:true});
  await auditUserAction("personnel-daily-access-reset",uid,request.auth.uid);return{reset:true}
});

exports.readSystemBackup=onCall({region:"europe-west1",cors:true,memory:"256MiB"},async request=>{
  requireOwner(request);const name=String(request.data?.name||"");
  if(!/^fatih-cay-evi-veri-yedegi-[\w.-]+\.json$/.test(name))throw new HttpsError("invalid-argument","Yedek adı geçersiz.");
  const file=getStorage().bucket().file(`system-backups/${name}`),[exists]=await file.exists();if(!exists)throw new HttpsError("not-found","Yedek bulunamadı.");
  const[meta]=await file.getMetadata(),size=Number(meta.size)||0;if(size>8*1024*1024)throw new HttpsError("resource-exhausted","Yedek doğrudan açmak için çok büyük.");
  const[bytes]=await file.download();return{name,text:bytes.toString("utf8"),size};
});
exports.deleteMerchantUser=onCall({region:"europe-west1",cors:true},async request=>{
  await requirePanel(request,"merchant");const uid=String(request.data?.uid||"");if(!uid)throw new HttpsError("invalid-argument","Esnaf hesabı geçersiz.");
  const profileRef=db.doc(`merchantProfiles/${uid}`),profileSnap=await profileRef.get();if(!profileSnap.exists)throw new HttpsError("not-found","Esnaf hesabı bulunamadı.");
  const profile=profileSnap.data(),balance=Number(profile.balance)||0;if(balance!==0)throw new HttpsError("failed-precondition","Bakiyesi bulunan esnaf silinemez.");
  const activeOrders=await db.collection("merchantOrders").where("merchantId","==",uid).where("status","in",["pending","preparing","on_the_way"]).limit(1).get();if(!activeOrders.empty)throw new HttpsError("failed-precondition","Açık siparişi bulunan esnaf silinemez.");
  const writer=db.bulkWriter();for(const collectionName of["merchantOrders","merchantBalanceMovements"]){const snap=await db.collection(collectionName).where("merchantId","==",uid).get();snap.docs.forEach(item=>writer.delete(item.ref))}writer.delete(profileRef);await writer.close();
  try{await getAuth().deleteUser(uid)}catch(error){if(error.code!=="auth/user-not-found")throw error}
  await auditUserAction("delete-merchant",uid,request.auth.uid,{displayName:profile.name||"",businessName:profile.businessName||"",username:profile.username||""});return{uid}
});

const ADMIN_TEA_DEVICE_COLLECTION="adminTeaPushDevices";
const ADMIN_TEA_EVENT_COLLECTION="adminTeaNotificationEvents";
const CUSTOMER_PUSH_DEVICE_COLLECTION="customerPushDevices";
const MERCHANT_PUSH_DEVICE_COLLECTION="merchantPushDevices";
const ADMIN_IN_APP_NOTIFICATION_COLLECTION="adminInAppNotifications";
const boilerNotificationModule=require('./smart-boiler-notifications');
const SITE_URL="https://fatihcayevi.com.tr";
const TEA_BREWING_MS=20*60*1000;
const TEA_FRESHNESS_MS=60*60*1000;
const TEA_NOTIFICATION_WINDOW_MS=3*60*1000;
const CUSTOMER_TEA_NOTIFICATION_WINDOW_MS=10*60*1000;

async function activeAdminTeaDevices(){
  const snap=await db.collection(ADMIN_TEA_DEVICE_COLLECTION).where("active","==",true).get();
  return snap.docs.filter(item=>typeof item.data().token==="string"&&item.data().token.length>20)
}

async function claimAdminTeaEvent(id,type,brewId){
  const ref=db.collection(ADMIN_TEA_EVENT_COLLECTION).doc(id);
  const now=Date.now(),leaseUntilMs=now+2*60*1000;
  return db.runTransaction(async transaction=>{
    const snapshot=await transaction.get(ref);
    if(snapshot.exists){
      const data=snapshot.data()||{};
      const delivered=Number(data.successCount)>0;
      const processing=data.status==="processing"&&Number(data.leaseUntilMs)>now;
      if((data.status==="sent"&&delivered)||processing)return null;
      transaction.set(ref,{
        type,brewId,status:"processing",leaseUntilMs,
        attemptCount:(Number(data.attemptCount)||0)+1,
        updatedAtMs:now,updatedAt:FieldValue.serverTimestamp()
      },{merge:true});
      return ref
    }
    transaction.create(ref,{
      type,brewId,status:"processing",leaseUntilMs,attemptCount:1,
      createdAtMs:now,createdAt:FieldValue.serverTimestamp()
    });
    return ref
  })
}

async function sendAdminTeaPush(message){
  const documents=await activeAdminTeaDevices(),unique=new Map();
  documents.forEach(item=>unique.set(item.data().token,item));
  const entries=[...unique.entries()],result={deviceCount:entries.length,successCount:0,failureCount:0};
  for(let offset=0;offset<entries.length;offset+=500){
    const part=entries.slice(offset,offset+500),tokens=part.map(([token])=>token);
    const response=await getMessaging().sendEachForMulticast({
      tokens,
      data:{title:"Fatih Çay Evi",body:String(message.body||""),type:message.type,tag:message.tag,link:message.link||`${SITE_URL}/taze-dem-paneli/`},
      webpush:{
        headers:{Urgency:"high"},
        fcmOptions:{link:message.link||`${SITE_URL}/taze-dem-paneli/`}
      }
    });
    result.successCount+=response.successCount;
    result.failureCount+=response.failureCount;
    const invalid=[];
    response.responses.forEach((item,index)=>{
      const code=item.error?.code||"";
      if(!item.success&&(code.includes("registration-token-not-registered")||code.includes("invalid-registration-token")))invalid.push(part[index][1].ref.delete())
    });
    await Promise.allSettled(invalid)
  }
  if(result.successCount<1){
    const error=new Error(result.deviceCount?"Bildirim hiçbir yönetici cihazına teslim edilemedi.":"Aktif yönetici bildirim cihazı bulunamadı.");
    error.deliveryResult=result;
    throw error
  }
  return result
}

async function sendAdminBoilerPush(message){
  const snap=await db.collection(ADMIN_TEA_DEVICE_COLLECTION).where("active","==",true).get(),unique=new Map();
  snap.docs.forEach(item=>{const data=item.data()||{},preferences=data.boilerPreferences||{};if(data.boilerNotificationsEnabled===true&&(Array.isArray(message.preferences)?message.preferences:[message.preference]).some(key=>preferences[key]!==false)&&typeof data.token==="string"&&data.token.length>20)unique.set(data.token,item)});
  const entries=[...unique.entries()],result={deviceCount:entries.length,successCount:0,failureCount:0};
  for(let offset=0;offset<entries.length;offset+=500){
    const part=entries.slice(offset,offset+500),response=await getMessaging().sendEachForMulticast({
      tokens:part.map(([token])=>token),
      data:{title:String(message.title||"Akıllı Kazan"),body:boilerNotificationModule.formatBoilerPushBody(message),type:`admin-boiler-${message.type}`,tag:`admin-boiler-${message.id}`,severity:String(message.severity||"info"),connectionState:String(message.connectionState||""),link:`${SITE_URL}/akilli-kazan/`},
      webpush:{headers:{Urgency:message.severity==="critical"?"high":"normal",TTL:"600"},fcmOptions:{link:`${SITE_URL}/akilli-kazan/`}}
    });
    result.successCount+=response.successCount;result.failureCount+=response.failureCount;
    const invalid=[];response.responses.forEach((entry,index)=>{const code=entry.error?.code||"";if(!entry.success&&(code.includes("registration-token-not-registered")||code.includes("invalid-registration-token")))invalid.push(part[index][1].ref.delete())});await Promise.allSettled(invalid)
  }
  return result
}

exports.setBoilerNotificationPreferences=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);const deviceId=String(request.data?.deviceId||""),enabled=request.data?.enabled===true,input=request.data?.preferences||{};
  if(!/^[a-f0-9]{64}$/.test(deviceId))throw new HttpsError("invalid-argument","Bildirim cihazı geçersiz.");
  const preferences={};for(const key of Object.keys(boilerNotificationModule.DEFAULT_PREFERENCES)){if(typeof input[key]!=="boolean")throw new HttpsError("invalid-argument","Akıllı Kazan bildirim tercihi geçersiz.");preferences[key]=input[key]}
  const ref=db.doc(`${ADMIN_TEA_DEVICE_COLLECTION}/${deviceId}`),snap=await ref.get();if(!snap.exists||snap.data()?.uid!==request.auth.uid||snap.data()?.active!==true)throw new HttpsError("failed-precondition","Önce bu cihazda yönetici bildirimlerini açın.");
  const before={enabled:snap.data()?.boilerNotificationsEnabled===true,preferences:snap.data()?.boilerPreferences||{}},at=Date.now();await ref.set({boilerNotificationsEnabled:enabled,boilerPreferences:preferences,boilerUpdatedAtMs:at,boilerUpdatedBy:request.auth.uid,updatedAtMs:at,updatedAt:FieldValue.serverTimestamp()},{merge:true});
  const actionId=crypto.createHash("sha256").update(`boiler-push:${deviceId}:${at}`).digest("hex");await db.doc(`adminBoilerActions/${actionId}`).set({title:`Bu cihazda Akıllı Kazan bildirimleri ${enabled?"açıldı":"kapatıldı"}`,actionType:"notification-preferences",beforeValue:before,afterValue:{enabled,preferences},createdBy:request.auth.uid,createdAtMs:at,createdAt:FieldValue.serverTimestamp()});return{enabled,preferences}
});

async function sendAndroidWidgetRefresh(){
  const documents=(await activeAdminTeaDevices()).filter(item=>item.data().client==="android-widget"),unique=[...new Set(documents.map(item=>item.data().token))];
  const payload={data:{type:"widget-tea-refresh"},android:{priority:"high",ttl:5*60*1000}};
  const topicMessageId=await getMessaging().send({topic:"fatih-widget-refresh",...payload});
  if(!unique.length)return{deviceCount:0,successCount:1,failureCount:0,topicMessageId};
  const result={deviceCount:unique.length,successCount:1,failureCount:0,topicMessageId};
  for(let offset=0;offset<unique.length;offset+=500){
    const response=await getMessaging().sendEachForMulticast({
      tokens:unique.slice(offset,offset+500),...payload
    });
    result.successCount+=response.successCount;result.failureCount+=response.failureCount;
  }
  return result
}

function cleanPushToken(value){
  const token=String(value||"").trim();
  if(token.length<20||token.length>4096)throw new HttpsError("invalid-argument","Bildirim cihazı geçersiz.");
  return token
}
function customerDeviceId(token){return crypto.createHash("sha256").update(token).digest("hex")}
function cleanCustomerPreferences(value){
  return{tea:value?.tea===true,campaigns:value?.campaigns===true}
}

exports.registerCustomerPushDevice=onCall({region:"europe-west1",cors:true},async request=>{
  const token=cleanPushToken(request.data?.token),preferences=cleanCustomerPreferences(request.data?.preferences);
  if(!preferences.tea&&!preferences.campaigns)throw new HttpsError("invalid-argument","En az bir bildirim tercihi seçin.");
  const id=customerDeviceId(token),now=Date.now();
  await db.doc(`${CUSTOMER_PUSH_DEVICE_COLLECTION}/${id}`).set({
    token,active:true,preferences,deviceType:String(request.data?.deviceType||"Cihaz").slice(0,20),
    platform:String(request.data?.platform||"").slice(0,80),userAgent:String(request.data?.userAgent||"").slice(0,500),
    createdAtMs:now,updatedAtMs:now,updatedAt:FieldValue.serverTimestamp()
  },{merge:true});
  return{registered:true,deviceId:id,preferences}
});

exports.disableCustomerPushDevice=onCall({region:"europe-west1",cors:true},async request=>{
  const token=cleanPushToken(request.data?.token),id=customerDeviceId(token),ref=db.doc(`${CUSTOMER_PUSH_DEVICE_COLLECTION}/${id}`),snap=await ref.get();
  if(snap.exists&&snap.data()?.token===token)await ref.set({active:false,preferences:{tea:false,campaigns:false},updatedAtMs:Date.now(),updatedAt:FieldValue.serverTimestamp()},{merge:true});
  return{disabled:true}
});

async function activeCustomerDevices(preference){
  const snap=await db.collection(CUSTOMER_PUSH_DEVICE_COLLECTION).where("active","==",true).get();
  return snap.docs.filter(item=>item.data()?.preferences?.[preference]===true&&typeof item.data().token==="string"&&item.data().token.length>20)
}

async function sendCustomerPush(message,preference){
  const documents=await activeCustomerDevices(preference),unique=new Map();
  documents.forEach(item=>unique.set(item.data().token,item));
  const entries=[...unique.entries()],result={deviceCount:entries.length,successCount:0,failureCount:0};
  for(let offset=0;offset<entries.length;offset+=500){
    let pending=entries.slice(offset,offset+500);
    for(let attempt=0;attempt<3&&pending.length;attempt++){
      const tokens=pending.map(([token])=>token),response=await getMessaging().sendEachForMulticast({
        tokens,data:{title:message.title||"Fatih Çay Evi",body:String(message.body||""),type:message.type,tag:message.tag,link:message.link||SITE_URL},
        webpush:{
          headers:{Urgency:"high",TTL:"600"},
          fcmOptions:{link:message.link||SITE_URL}
        }
      }),retry=[],invalid=[];
      response.responses.forEach((item,index)=>{
        const entry=pending[index],code=item.error?.code||"";
        if(item.success){result.successCount++;return}
        if(code.includes("registration-token-not-registered")||code.includes("invalid-registration-token")){result.failureCount++;invalid.push(entry[1].ref.delete());return}
        if(attempt<2)retry.push(entry);else result.failureCount++
      });
      await Promise.allSettled(invalid);
      pending=retry;
      if(pending.length&&attempt<2)await new Promise(resolve=>setTimeout(resolve,350*(attempt+1)))
    }
  }
  if(result.successCount<1){
    const error=new Error(result.deviceCount?"Bildirim hiçbir müşteri cihazına teslim edilemedi.":"Taze Dem bildirimi açık müşteri cihazı bulunamadı.");
    error.deliveryResult=result;
    throw error
  }
  return result
}

async function activeMerchantDevices(preference){
  const snap=await db.collection(MERCHANT_PUSH_DEVICE_COLLECTION).where("active","==",true).get();
  return snap.docs.filter(item=>item.data()?.preferences?.[preference]===true&&typeof item.data().token==="string"&&item.data().token.length>20)
}

async function sendMerchantPush(message,preference){
  const documents=await activeMerchantDevices(preference),unique=new Map();
  documents.forEach(item=>unique.set(item.data().token,item));
  const entries=[...unique.entries()],result={deviceCount:entries.length,successCount:0,failureCount:0};
  for(let offset=0;offset<entries.length;offset+=500){
    const part=entries.slice(offset,offset+500),tokens=part.map(([token])=>token);
    const response=await getMessaging().sendEachForMulticast({
      tokens,data:{title:message.title||"Fatih Çay Evi",body:String(message.body||""),type:message.type,tag:message.tag,link:message.link||`${SITE_URL}/esnaf-paneli/`},
      webpush:{headers:{Urgency:"high"},fcmOptions:{link:message.link||`${SITE_URL}/esnaf-paneli/`}}
    });
    result.successCount+=response.successCount;result.failureCount+=response.failureCount;
    const invalid=[];response.responses.forEach((item,index)=>{const code=item.error?.code||"";if(!item.success&&(code.includes("registration-token-not-registered")||code.includes("invalid-registration-token")))invalid.push(part[index][1].ref.delete())});
    await Promise.allSettled(invalid)
  }
  return result
}

exports.sendMerchantBroadcastRequest=onDocumentCreated({document:"merchantBroadcastRequests/{requestId}",region:"europe-west1"},async event=>{
  const ref=event.data?.ref,data=event.data?.data()||{},requestId=event.params.requestId;
  if(data.sentBy!==OWNER_UID||data.status!=="pending"){await ref?.set({status:"rejected",error:"Yetkisiz istek",updatedAt:FieldValue.serverTimestamp()},{merge:true});return}
  const title=String(data.title||"").trim().slice(0,70),body=String(data.body||"").trim().slice(0,220);
  if(title.length<2||body.length<3){await ref.set({status:"error",error:"Başlık veya metin geçersiz",updatedAt:FieldValue.serverTimestamp()},{merge:true});return}
  try{
    const result=await sendMerchantPush({title,body,type:"merchant-announcement",tag:`merchant-announcement-${requestId}`,link:`${SITE_URL}/esnaf-paneli/`},"announcements");
    await ref.set({status:"sent",...result,sentAtMs:Date.now(),sentAt:FieldValue.serverTimestamp()},{merge:true})
  }catch(error){await ref.set({status:"error",error:String(error.message||error),updatedAt:FieldValue.serverTimestamp()},{merge:true});throw error}
});

exports.notifyAdminMerchantOrder=onDocumentCreated({document:"merchantOrders/{orderId}",region:"europe-west1"},async event=>{
  const order=event.data?.data()||{},orderId=event.params.orderId;
  if(order.status!=="pending")return;
  const quantity=Math.max(1,Math.floor(Number(order.quantity)||1)),merchantName=String(order.businessName||order.merchantName||"Esnaf").trim().slice(0,80),teaType=order.teaType==="double"?" duble":"";
  const body=`${merchantName} ${quantity} adet${teaType} çay söyledi.`;
  await db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/${orderId}`).set({
    type:"merchant-order",orderId,merchantId:String(order.merchantId||""),merchantName,quantity,teaType:order.teaType||"normal",body,
    link:`/esnaf-yonetimi/?order=${encodeURIComponent(orderId)}`,readBy:{},createdAtMs:Number(order.createdAtMs)||Date.now(),createdAt:FieldValue.serverTimestamp()
  },{merge:true});
  try{await sendAdminTeaPush({type:"admin-merchant-order",tag:`admin-merchant-order-${orderId}`,body,link:`${SITE_URL}/esnaf-yonetimi/?order=${encodeURIComponent(orderId)}`})}
  catch(error){logger.error("Esnaf siparişi yönetici bildirimi gönderilemedi.",{orderId,error:String(error.message||error)})}
});

exports.sendCustomerBroadcast=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);
  const kind=request.data?.kind==="campaign"?"campaign":"announcement",title=String(request.data?.title||"").trim().slice(0,70),body=String(request.data?.body||"").trim().slice(0,220);
  if(title.length<2||body.length<3)throw new HttpsError("invalid-argument","Başlık ve bildirim metni gerekli.");
  const id=crypto.randomUUID(),result=await sendCustomerPush({title,body,type:`customer-${kind}`,tag:`customer-${kind}-${id}`,link:SITE_URL},"campaigns");
  await db.collection("customerNotificationHistory").doc(id).set({kind,title,body,...result,sentAtMs:Date.now(),sentAt:FieldValue.serverTimestamp(),sentBy:request.auth.uid});
  return result
});

function teaReadyAt(brew,brewingMs=TEA_BREWING_MS){
  const startedAt=Number(brew?.startedAtMs),manualReady=Number(brew?.readyAtMs);
  if(Number.isFinite(manualReady))return manualReady;
  return Number.isFinite(startedAt)?startedAt+brewingMs:NaN
}

async function notifyAdminTeaReady(brew,position,now=Date.now(),settings={}){
  const readyAt=teaReadyAt(brew,settings.brewingMs);
  if(!brew?.id||!Number.isFinite(readyAt)||now<readyAt||now-readyAt>TEA_NOTIFICATION_WINDOW_MS)return;
  const eventRef=await claimAdminTeaEvent(`ready-${brew.id}`,"tea-ready",brew.id);
  if(!eventRef)return;
  try{
    const result=await sendAdminTeaPush({type:"admin-tea-ready",tag:`admin-tea-ready-${brew.id}`,body:`Demlik ${Math.max(1,position)} hazır.`});
    await eventRef.set({status:"sent",leaseUntilMs:0,...result,sentAtMs:Date.now(),sentAt:FieldValue.serverTimestamp()},{merge:true})
  }catch(error){
    await eventRef.set({status:"error",leaseUntilMs:0,...(error.deliveryResult||{}),error:String(error.message||error),updatedAtMs:Date.now()},{merge:true});
    throw error
  }
}

async function notifyCustomerTeaReady(brew,position,now=Date.now(),settings={}){
  if(settings.serviceOpen===false||settings.customerNotificationsEnabled===false)return;
  const readyAt=teaReadyAt(brew,settings.brewingMs);
  if(!brew?.id||!Number.isFinite(readyAt)||now<readyAt||now-readyAt>CUSTOMER_TEA_NOTIFICATION_WINDOW_MS)return;
  const eventRef=await claimAdminTeaEvent(`customer-ready-${brew.id}`,"customer-tea-ready",brew.id);if(!eventRef)return;
  try{
    const result=await sendCustomerPush({title:"Taze Dem Hazır",body:`Demlik ${Math.max(1,position)} servise hazır. Taze çayınızı bekletmeyin.`,type:"customer-tea-ready",tag:`customer-tea-ready-${brew.id}`,link:`${SITE_URL}/#taze-dem`},"tea");
    await eventRef.set({status:"sent",leaseUntilMs:0,...result,sentAtMs:Date.now(),sentAt:FieldValue.serverTimestamp()},{merge:true})
  }catch(error){await eventRef.set({status:"error",leaseUntilMs:0,...(error.deliveryResult||{}),error:String(error.message||error),updatedAtMs:Date.now()},{merge:true});throw error}
}

async function notifyMerchantTeaReady(brew,position,now=Date.now(),settings={}){
  if(settings.serviceOpen===false||settings.merchantNotificationsEnabled===false)return;
  const readyAt=teaReadyAt(brew,settings.brewingMs);
  if(!brew?.id||!Number.isFinite(readyAt)||now<readyAt||now-readyAt>TEA_NOTIFICATION_WINDOW_MS)return;
  const eventRef=await claimAdminTeaEvent(`merchant-ready-${brew.id}`,"merchant-tea-ready",brew.id);if(!eventRef)return;
  try{
    const result=await sendMerchantPush({title:"Taze Dem Hazır",body:`Demlik ${Math.max(1,position)} servise hazır. Taze çayınızı şimdi söyleyebilirsiniz.`,type:"merchant-tea-ready",tag:`merchant-tea-ready-${brew.id}`,link:`${SITE_URL}/esnaf-paneli/`},"tea");
    await eventRef.set({status:"sent",leaseUntilMs:0,...result,sentAtMs:Date.now(),sentAt:FieldValue.serverTimestamp()},{merge:true})
  }catch(error){await eventRef.set({status:"error",leaseUntilMs:0,error:String(error.message||error),updatedAtMs:Date.now()},{merge:true});throw error}
}

async function notifyAdminTeaExpired(brew,position,now=Date.now(),settings={}){
  const readyAt=teaReadyAt(brew,settings.brewingMs),freshnessMs=settings.freshnessMs||TEA_FRESHNESS_MS;
  if(!brew?.id||!Number.isFinite(readyAt)||now<readyAt+freshnessMs||now-(readyAt+freshnessMs)>TEA_NOTIFICATION_WINDOW_MS)return;
  const eventRef=await claimAdminTeaEvent(`expired-${brew.id}`,"tea-expired",brew.id);
  if(!eventRef)return;
  try{
    const result=await sendAdminTeaPush({type:"admin-tea-expired",tag:`admin-tea-expired-${brew.id}`,body:`Demlik ${Math.max(1,position)} için dem süresi bitti. Yeni çay demleyin.`});
    await eventRef.set({status:"sent",leaseUntilMs:0,...result,sentAtMs:Date.now(),sentAt:FieldValue.serverTimestamp()},{merge:true})
  }catch(error){
    await eventRef.set({status:"error",leaseUntilMs:0,...(error.deliveryResult||{}),error:String(error.message||error),updatedAtMs:Date.now()},{merge:true});
    throw error
  }
}

async function checkAdminTeaBrew(brew,position,now,settings={}){
  const channels=[
    ["admin-ready",notifyAdminTeaReady(brew,position,now,settings)],
    ["customer-ready",notifyCustomerTeaReady(brew,position,now,settings)],
    ["merchant-ready",notifyMerchantTeaReady(brew,position,now,settings)],
    ["admin-expired",notifyAdminTeaExpired(brew,position,now,settings)]
  ];
  const results=await Promise.allSettled(channels.map(([,task])=>task));
  results.forEach((result,index)=>{
    if(result.status==="rejected")logger.error("Taze Dem bildirim kanalı başarısız oldu.",{channel:channels[index][0],brewId:brew?.id||"",position,error:String(result.reason?.message||result.reason)})
  })
}

exports.notifyAdminTeaOnStateChange=onDocumentUpdated({document:"adminTea/state",region:"europe-west1"},async event=>{
  const before=event.data?.before.data()||{},state=event.data?.after.data()||{},active=Array.isArray(state.activeBrews)?state.activeBrews:[],now=Date.now(),settings=teaNotificationSettings(state);
  // Müşteri Taze Dem yayınları kapatılıp yeniden açıldığında, kapalı dönemde oluşmuş
  // müşteri olay kilitlerini temizle. Böylece aktif ve hâlâ bildirim penceresindeki
  // demlikler yeniden değerlendirilir; yönetici/esnaf bildirimlerine dokunulmaz.
  if(before.customerNotificationsEnabled===false&&state.customerNotificationsEnabled!==false&&active.length){
    await Promise.allSettled(active.map(brew=>brew?.id?db.doc(`${ADMIN_TEA_EVENT_COLLECTION}/customer-ready-${brew.id}`).delete():Promise.resolve()));
  }
  const results=await Promise.allSettled([sendAndroidWidgetRefresh(),...active.map((brew,index)=>checkAdminTeaBrew(brew,index+1,now,settings))]);
  results.forEach((result,index)=>{if(result.status==="rejected")logger.error("Yönetici çay bildirimi gönderilemedi.",{channel:index===0?"android-widget":"tea-alert",brewId:active[index-1]?.id||"",position:index,error:String(result.reason?.message||result.reason)})})
});

exports.checkAdminTeaNotifications=onSchedule({schedule:"every 1 minutes",region:"europe-west1",timeZone:"Europe/Istanbul"},async()=>{
  const state=(await db.doc("adminTea/state").get()).data()||{},active=Array.isArray(state.activeBrews)?state.activeBrews:[],now=Date.now(),settings=teaNotificationSettings(state);
  const results=await Promise.allSettled(active.map((brew,index)=>checkAdminTeaBrew(brew,index+1,now,settings)));
  results.forEach((result,index)=>{if(result.status==="rejected")logger.error("Zamanlanmış yönetici çay bildirimi gönderilemedi.",{brewId:active[index]?.id||"",position:index+1,error:String(result.reason?.message||result.reason)})})
});

function teaNotificationSettings(state={}){
  const minutes=(value,min,max,fallback)=>{const number=Math.floor(Number(value));return Number.isFinite(number)?Math.min(max,Math.max(min,number)):fallback};
  return{brewingMs:minutes(state.brewingMinutes,1,120,20)*60*1000,freshnessMs:minutes(state.freshnessMinutes,1,240,60)*60*1000,serviceOpen:state.serviceOpen!==false,customerNotificationsEnabled:state.customerNotificationsEnabled!==false,merchantNotificationsEnabled:state.merchantNotificationsEnabled!==false}
}

function localDate(now=new Date()){
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now).reduce((a,x)=>(a[x.type]=x.value,a),{});
  return{date:`${parts.year}-${parts.month}-${parts.day}`,year:parts.year,month:parts.month,day:Number(parts.day),hour:Number(parts.hour),minute:Number(parts.minute)}
}
function lastDayOfMonth(year,month){return new Date(Date.UTC(Number(year),Number(month),0)).getUTCDate()}
async function putBusinessNotification(id,data){const ref=db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/${id}`);await db.runTransaction(async tx=>{if((await tx.get(ref)).exists)return;tx.create(ref,{...data,readBy:{},snoozedUntilBy:{},createdAtMs:Date.now(),createdAt:FieldValue.serverTimestamp()})})}
async function ownerReminderPreferences(){return(await db.doc(`adminReminderPreferences/${OWNER_UID}`).get()).data()||{}}
async function notificationDocsByTypes(types=[]){if(!types.length)return[];const snapshots=await Promise.all(types.map(type=>db.collection(ADMIN_IN_APP_NOTIFICATION_COLLECTION).where("type","==",type).get()));return snapshots.flatMap(snapshot=>snapshot.docs)}
async function deleteNotificationDocs(documents=[]){if(!documents.length)return;const writer=db.bulkWriter();documents.forEach(item=>writer.delete(item.ref));await writer.close()}
async function clearBusinessNotifications(types=[]){await deleteNotificationDocs(await notificationDocsByTypes(types))}
async function stockInOpenPurchaseFlow(stockItemId){
  const[draftSnap,ordersSnap]=await Promise.all([db.doc("adminPurchaseDrafts/notification-draft").get(),db.collection("adminPurchaseOrders").where("status","in",["pending","partial"]).get()]);
  const inItems=items=>Array.isArray(items)&&items.some(item=>String(item.stockItemId||"")===String(stockItemId)&&(Number(item.receivedQuantity)||0)<(Number(item.orderedQuantity)||0));
  return inItems(draftSnap.data()?.items)||ordersSnap.docs.some(item=>inItems(item.data()?.items))
}

exports.cleanupDisabledAdminReminderNotificationsOnWrite=onDocumentWritten({document:"adminReminderPreferences/{uid}",region:"europe-west1"},async event=>{
  if(event.params.uid!==OWNER_UID)return;const after=event.data?.after.data()||{},types=[];
  if(after.purchaseOrders===false)types.push("purchase-order-stale");if(after.stockCritical===false)types.push("stock-critical");if(after.stockEmpty===false)types.push("stock-empty");if(after.stockCount===false)types.push("stock-count");if(after.paymentDue===false)types.push("payment-due");if(after.paymentOverdue===false)types.push("payment-overdue");
  await clearBusinessNotifications(types)
});

exports.syncPurchaseOrderNotifications=onDocumentWritten({document:"adminPurchaseOrders/{orderId}",region:"europe-west1"},async event=>{
  const after=event.data?.after.data()||{},pendingItems=Array.isArray(after.items)?after.items.filter(item=>(Number(item.receivedQuantity)||0)<(Number(item.orderedQuantity)||0)):[],oldReminders=await notificationDocsByTypes(["purchase-order-stale"]),deletes=oldReminders.filter(item=>String(item.data()?.sourceId||"")===String(event.params.orderId));
  for(const item of pendingItems){const id=String(item.stockItemId||"");if(!id)continue;deletes.push({ref:db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/stock-critical-${id}`)});deletes.push({ref:db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/stock-empty-${id}`)})}
  await deleteNotificationDocs(deletes)
});

exports.notifyAdminStockLevel=onDocumentUpdated({document:"adminStockItems/{stockItemId}",region:"europe-west1"},async event=>{
  const before=event.data?.before.data()||{},after=event.data?.after.data()||{},id=event.params.stockItemId;
  const criticalRef=db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/stock-critical-${id}`),emptyRef=db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/stock-empty-${id}`);
  if(after.active===false||after.stockTrackingEnabled===false){await Promise.allSettled([criticalRef.delete(),emptyRef.delete()]);return}
  const quantity=Number(after.quantity)||0,threshold=Math.max(0,Number(after.warningThreshold)||0),oldQuantity=Number(before.quantity)||0,oldThreshold=Math.max(0,Number(before.warningThreshold)||0);
  if(after.stockAlertsEnabled===false){await Promise.allSettled([criticalRef.delete(),emptyRef.delete()]);return}
  const state=quantity<=0?"empty":quantity<=threshold?"critical":"normal",oldState=oldQuantity<=0?"empty":oldQuantity<=oldThreshold?"critical":"normal";if(state===oldState)return;
  if(state==="normal"){await Promise.allSettled([criticalRef.delete(),emptyRef.delete()]);return}
  const name=String(after.name||"Ürün").slice(0,90),empty=state==="empty",preferences=await ownerReminderPreferences(),enabled=empty?preferences.stockEmpty!==false:preferences.stockCritical!==false;if(!enabled||await stockInOpenPurchaseFlow(id)){await Promise.allSettled([criticalRef.delete(),emptyRef.delete()]);return}await Promise.allSettled([empty?criticalRef.delete():emptyRef.delete()]);
  await putBusinessNotification(`stock-${state}-${id}`,{type:empty?"stock-empty":"stock-critical",preferenceKey:empty?"stockEmpty":"stockCritical",stockItemId:id,title:empty?`${name} stokta tükendi`:`${name} kritik seviyede`,body:empty?`${name} stokta tükendi. Sipariş listesine eklemek ister misiniz?`:`${name} kritik seviyeye düştü. Sipariş listesine eklensin mi?`,link:`/stok-yonetimi/?item=${encodeURIComponent(id)}`})
});

async function syncPublicMenuStockAvailability(menuItemIds=[]){
  const stockSnap=await db.collection("adminStockItems").get(),targets=new Set(menuItemIds.filter(Boolean).map(String)),all=!targets.size,linked=new Map();
  for(const stockDoc of stockSnap.docs){const stock=stockDoc.data()||{},menuId=String(stock.linkedMenuItemId||"");if(!menuId||stock.active===false||stock.automaticDeduction!==true)continue;if(!linked.has(menuId))linked.set(menuId,[]);linked.get(menuId).push(stock)}
  const catalogRef=db.doc("publicMenu/catalog");
  await db.runTransaction(async tx=>{const snap=await tx.get(catalogRef);if(!snap.exists)return;const data=snap.data()||{},items=Array.isArray(data.items)?data.items:[];let changed=false;const next=items.map(item=>{const id=String(item.id||"");if(!all&&!targets.has(id)&&!item.recipe?.length)return item;const stocks=Array.isArray(item.recipe)&&item.recipe.length?item.recipe.map(r=>{const d=stockSnap.docs.find(d=>d.id===r.stockItemId),stock=d?.data();return stock&&stock.active!==false&&stock.stockTrackingEnabled!==false?{...stock,deductionAmount:Number(r.amount)}:{quantity:0,deductionAmount:1}}):(linked.get(id)||[]);if(!stocks.length){if(typeof item.stockAvailable!=="boolean")return item;const copy={...item};delete copy.stockAvailable;changed=true;return copy}const stockAvailable=stocks.every(stock=>(Number(stock.quantity)||0)>=Math.max(0.0001,Number(stock.deductionAmount)||1));if(item.stockAvailable===stockAvailable)return item;changed=true;return{...item,stockAvailable}});if(changed)tx.update(catalogRef,{items:next,stockAvailabilityUpdatedAt:FieldValue.serverTimestamp()})})
}

exports.syncPublicMenuStockOnWrite=onDocumentWritten({document:"adminStockItems/{stockItemId}",region:"europe-west1"},async event=>{
  const before=event.data?.before.data()||{},after=event.data?.after.data()||{};
  await syncPublicMenuStockAvailability([before.linkedMenuItemId,after.linkedMenuItemId])
});

exports.syncPublicMenuStockSchedule=onSchedule({schedule:"every 5 minutes",region:"europe-west1",timeZone:"Europe/Istanbul"},()=>syncPublicMenuStockAvailability());

exports.addReminderStockToPurchaseOrder=onCall({region:"europe-west1",cors:true},async request=>{
  await requirePanel(request,"stock");const stockItemId=String(request.data?.stockItemId||"");if(!stockItemId)throw new HttpsError("invalid-argument","Ürün seçilmedi.");const stockSnap=await db.doc(`adminStockItems/${stockItemId}`).get();if(!stockSnap.exists)throw new HttpsError("not-found","Stok ürünü bulunamadı.");
  const target=db.doc("adminPurchaseDrafts/notification-draft"),now=Date.now(),stock=stockSnap.data();
  const result=await db.runTransaction(async tx=>{const snap=await tx.get(target),data=snap.data()||{},items=Array.isArray(data.items)?[...data.items]:[],existing=items.some(x=>x.stockItemId===stockItemId);if(!existing)items.push({stockItemId,name:String(stock.name||"Ürün").slice(0,90),category:String(stock.category||""),categoryId:String(stock.categoryId||""),currentStock:Number(stock.quantity)||0,targetStock:(Number(stock.quantity)||0)+1,orderEntryMode:"direct",orderedQuantity:1,receivedQuantity:0,unit:"adet",unitsPerPackage:Number(stock.unitsPerPackage)||1,addedAtMs:now});tx.set(target,{title:"Otomatik Eklenenler",items,createdAtMs:Number(data.createdAtMs)||now,createdAt:data.createdAt||FieldValue.serverTimestamp(),updatedAtMs:now,updatedAt:FieldValue.serverTimestamp(),updatedBy:request.auth.uid},{merge:true});return{draftId:target.id,itemCount:items.length,alreadyExists:existing,productName:String(stock.name||"Ürün")}});
  await Promise.allSettled([db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/stock-critical-${stockItemId}`).delete(),db.doc(`${ADMIN_IN_APP_NOTIFICATION_COLLECTION}/stock-empty-${stockItemId}`).delete()]);return result
});

exports.checkAdminBusinessReminders=onSchedule({schedule:"every 30 minutes",region:"europe-west1",timeZone:"Europe/Istanbul"},async()=>{
  const now=Date.now(),local=localDate(),writes=[],preferences=await ownerReminderPreferences();
  const existingOrderNotifications=await notificationDocsByTypes(["purchase-order-stale"]),keptOrderNotificationIds=new Set;
  if(preferences.purchaseOrders===false)writes.push(deleteNotificationDocs(existingOrderNotifications));else{
    const orders=await db.collection("adminPurchaseOrders").where("status","in",["pending","partial"]).get();
    for(const s of orders.docs){const x=s.data(),pendingItems=(x.items||[]).filter(i=>Number(i.receivedQuantity)<Number(i.orderedQuantity));if(!pendingItems.length){writes.push(s.ref.set({status:"completed",totalReceived:Number(x.totalOrdered)||Number(x.totalReceived)||0,updatedAtMs:now,updatedAt:FieldValue.serverTimestamp()},{merge:true}));continue}const last=Number(x.updatedAtMs)||Number(x.lastReceivedAtMs)||Number(x.createdAtMs)||now;if(now-last<48*60*60*1000)continue;const notificationId=`purchase-order-stale-${s.id}`,date=new Date(Number(x.createdAtMs)||last).toLocaleDateString("tr-TR");keptOrderNotificationIds.add(notificationId);writes.push(putBusinessNotification(notificationId,{type:"purchase-order-stale",preferenceKey:"purchaseOrders",sourceId:s.id,title:"Sipariş listenizi unutmuş olabilirsiniz",body:`${date} tarihli sipariş listenizde ${pendingItems.length} ürün hâlâ bekliyor.`,link:`/siparis-listesi/?order=${encodeURIComponent(s.id)}`}))}
    writes.push(deleteNotificationDocs(existingOrderNotifications.filter(item=>!keptOrderNotificationIds.has(item.id))))
  }
  const payments=await db.collection("adminPaymentReminders").where("status","==","pending").get();payments.docs.forEach(s=>{const x=s.data(),due=String(x.dueDate||"");if(!due||due>local.date)return;const overdue=due<local.date,type=overdue?"payment-overdue":"payment-due",key=overdue?"paymentOverdue":"paymentDue";if(preferences[key]===false)return;writes.push(putBusinessNotification(`${type}-${s.id}-${local.date}`,{type,preferenceKey:key,sourceId:s.id,title:overdue?"Geciken ödeme":"Bugünkü ödeme",body:`${String(x.name||"Ödeme")} • ${new Date(`${due}T12:00:00`).toLocaleDateString("tr-TR")}`,link:`/kasa-hesap-yonetimi/?reminder=${encodeURIComponent(s.id)}`}))});
  if(preferences.stockCount!==false&&local.day===lastDayOfMonth(local.year,local.month)&&local.hour===21&&local.minute>=30)writes.push(putBusinessNotification(`stock-count-${local.year}-${local.month}`,{type:"stock-count",preferenceKey:"stockCount",title:"Aylık stok sayımı",body:"Ay sonu stok sayımı zamanı. Lütfen stok sayımını yapın.",link:"/stok-yonetimi/"}));await Promise.allSettled(writes)
});


// R349: deliberately restricted to the verified 21 September loan payment.
// The full original record is retained atomically inside the same backed-up document.
exports.correctAkbankLoanPaymentR349=onCall({region:"europe-west1",cors:true},async request=>{
  requireOwner(request);
  const mode=request.data?.mode;
  if(!["preview","apply"].includes(mode))throw new HttpsError("invalid-argument","İşlem türü geçersiz.");
  if(mode==="apply"&&request.data?.confirmation!=="AKBANK-20260921-11234.55")throw new HttpsError("invalid-argument","Düzeltme onayı eksik.");
  const ref=db.doc("adminCashMovements/d0SW4fjrPrewk4CrZn6k");
  return db.runTransaction(async transaction=>{
    const snap=await transaction.get(ref);
    if(!snap.exists)throw new HttpsError("not-found","Düzeltilecek kayıt bulunamadı.");
    const before=snap.data();
    if(before.correctionR349?.version==="r349"){
      if(before.toAccount!=="bankLoan")throw new HttpsError("failed-precondition","Düzeltilmiş kayıt sonradan değişmiş; yeniden inceleme gerekli.");
      return{status:"already-corrected",amount:11234.55};
    }
    if(before.type!=="transfer"||before.fromAccount!=="card"||before.toAccount!=="creditCard"||
      before.amount!==11234.55||before.businessDate!=="2026-09-21"||before.source!=="manual"||
      before.automatic!==false||before.createdBy!==OWNER_UID||before.createdAtMs!==1789984315408||
      before.updatedAtMs!==1789984315407||before.description!=="Akbank kredi ödmeesi"||
      before.category!=="Hesap Aktarımı"||before.account!==""||before.correctionR349)
      throw new HttpsError("failed-precondition","Kayıt incelenen yedekle uyuşmuyor. Hiçbir değişiklik yapılmadı.");
    if(mode==="preview")return{status:"ready",amount:11234.55,date:before.businessDate,cardDebtIncrease:11234.55,posChange:0};
    const now=Date.now();
    transaction.update(ref,{
      toAccount:"bankLoan",category:"Banka Kredisi Taksit Ödemesi",
      description:"Akbank banka kredisi taksit ödemesi",
      updatedAtMs:now,updatedAt:FieldValue.serverTimestamp(),updatedBy:request.auth.uid,
      correctionR349:{version:"r349",reason:"Banka kredisi taksiti yanlışlıkla kredi kartı borç ödemesi olarak seçilmiş.",
        before,correctedAtMs:now,correctedBy:request.auth.uid}
    });
    return{status:"corrected",amount:11234.55,cardDebtIncrease:11234.55,posChange:0};
  });
});

exports.syncRecipeMenuOnWrite=onDocumentWritten({document:"publicMenu/catalog",region:"europe-west1"},async event=>{
 const before=event.data?.before.data()?.items||[],after=event.data?.after.data()?.items||[];
 const recipes=items=>JSON.stringify(items.map(i=>({id:i.id,recipe:i.recipe||[]})));
 if(recipes(before)!==recipes(after))await syncPublicMenuStockAvailability();
});

// R419 candidate: private savings APIs, server-side PIN grant, atomic ledger and cached market rates.
const savingsHandlers=require("./savings").buildSavings({db,FieldValue,HttpsError,ownerUid:OWNER_UID,pinHash,safeHashEqual});
const{updateSavingsRates}=require("./savings-rates");
exports.unlockSavings=firebaseOnCall({region:"europe-west1",cors:true},savingsHandlers.unlock);
exports.readSavings=onCall({region:"europe-west1",cors:true},savingsHandlers.read);
exports.manageSavingsAccount=onCall({region:"europe-west1",cors:true},savingsHandlers.account);
exports.saveSavingsMovement=onCall({region:"europe-west1",cors:true,timeoutSeconds:120},savingsHandlers.movement);
exports.lockSavings=onCall({region:"europe-west1",cors:true},savingsHandlers.lockSession);
exports.savingsStatus=onCall({region:"europe-west1",cors:true},savingsHandlers.status);
exports.refreshSavingsRates=onCall({region:"europe-west1",cors:true,timeoutSeconds:30},async request=>{requireOwner(request);return updateSavingsRates({db,FieldValue})});
exports.updateSavingsRates=onSchedule({region:"europe-west1",schedule:"every 5 minutes",timeZone:"Europe/Istanbul",timeoutSeconds:30,retryCount:1},async()=>updateSavingsRates({db,FieldValue}));

// R428: append-only history; business records and balances are never changed here.
const {onDocumentWrittenWithAuthContext:firebaseOnDocumentWrittenWithAuthContext}=require("firebase-functions/v2/firestore");
const operationHistory=require("./operation-history").buildHistory({db,FieldValue,HttpsError,ownerUid:OWNER_UID,pinHash,safeHashEqual});
const onDocumentWrittenWithAuthContext=(options,handler)=>firebaseOnDocumentWrittenWithAuthContext(options,systemBackup.guard(handler,'background'));
exports.captureOperationHistory=onDocumentWrittenWithAuthContext({document:"{source}/{recordId}",region:"europe-west1",retry:true},operationHistory.capture);
exports.unlockOperationHistory=onCall({region:"europe-west1",cors:true},operationHistory.unlock);
exports.lockOperationHistory=onCall({region:"europe-west1",cors:true},operationHistory.lock);
exports.operationHistoryStatus=onCall({region:"europe-west1",cors:true},operationHistory.status);
exports.readOperationHistory=onCall({region:"europe-west1",cors:true},operationHistory.read);

// Backup endpoints bypass only the maintenance writer gate, never owner/PIN access.
const multipartBackup=require('./system-backup-parts').buildMultipartBackup({db,bucket:getStorage().bucket(),auth:getAuth(),Timestamp,GeoPoint,FieldValue,HttpsError,ownerUid:OWNER_UID,projectId:process.env.GCLOUD_PROJECT||db.projectId},systemBackup);
const backupOptions={region:'europe-west1',cors:true,memory:'1GiB',timeoutSeconds:540,concurrency:1};
const backupDataOptions={...backupOptions,memory:'2GiB'};
exports.createFullSystemBackup=firebaseOnCall(backupDataOptions,multipartBackup.create);
exports.inspectFullSystemBackup=firebaseOnCall(backupDataOptions,multipartBackup.inspect);
exports.readFullSystemBackupChunk=firebaseOnCall(backupOptions,multipartBackup.chunk);
exports.listFullSystemBackups=firebaseOnCall(backupOptions,multipartBackup.list);
exports.deleteFullSystemBackup=firebaseOnCall(backupOptions,multipartBackup.remove);
exports.fullSystemBackupStatus=firebaseOnCall(backupOptions,multipartBackup.status);
exports.startFullSystemRestore=firebaseOnCall(backupDataOptions,multipartBackup.start);
exports.continueFullSystemRestore=firebaseOnCall(backupDataOptions,multipartBackup.resume);
exports.releaseFullSystemBackup=firebaseOnCall(backupOptions,multipartBackup.release);
exports.rollbackFullSystemRestore=firebaseOnCall(backupDataOptions,multipartBackup.rollback);

exports.continueFullSystemBackup=firebaseOnCall(backupDataOptions,multipartBackup.continueBackup);
exports.fullSystemBackupPackage=firebaseOnCall(backupDataOptions,multipartBackup.packageInfo);
exports.finishFullSystemBackupUpload=firebaseOnCall(backupDataOptions,multipartBackup.finishUpload);

// R610 candidate: Android W1.1 tea commands; existing PWA flow is preserved.
exports.widgetTea=onCall({region:"europe-west1",cors:true},require('./widget-tea').buildWidgetTea({db,FieldValue,HttpsError,ownerUid:OWNER_UID}));

// R611: owner-only email settings and safe test delivery.
const emailReport=require('./email-report').buildEmailReport({db,FieldValue,HttpsError,requireOwner});
exports.emailReportSettings=onCall({region:"europe-west1",cors:true},emailReport.settings);
exports.emailReportSend=onCall({region:"europe-west1",cors:true,secrets:["RESEND_API_KEY"],timeoutSeconds:60,maxInstances:2},emailReport.send);

// R612: finance close stays independent from email. Jobs contain immutable report snapshots.
const dailyEmail=require('./email-daily').buildDailyEmail({db,FieldValue});
exports.queueFinanceDailyEmail=onDocumentCreated({document:"adminFinanceDays/{businessDate}",region:"europe-west1",retry:true,timeoutSeconds:120,memory:"512MiB",maxInstances:2},dailyEmail.onFinanceClosed);
exports.sendFinanceDailyEmail=onDocumentCreated({document:"adminEmailDailyJobs/{businessDate}",region:"europe-west1",retry:true,secrets:["RESEND_API_KEY"],timeoutSeconds:300,memory:"512MiB",maxInstances:1,concurrency:1},dailyEmail.onJobCreated);
exports.retryFinanceDailyEmails=onSchedule({schedule:"every 15 minutes",region:"europe-west1",timeZone:"Europe/Istanbul",secrets:["RESEND_API_KEY"],timeoutSeconds:300,memory:"512MiB",maxInstances:1,retryCount:1},dailyEmail.retryPending);

// R624: güvenli ESP32 firmware dağıtımı ve mevcut kazan telemetrisi.
const boilerProjectId=process.env.GCLOUD_PROJECT||db.projectId;
const boilerOta=require('./smart-boiler-ota').buildBoilerOta({db,bucket:getStorage().bucket(),FieldValue,HttpsError,ownerUid:OWNER_UID,projectId:boilerProjectId});
const boiler=require('./smart-boiler').buildSmartBoiler({db,HttpsError,ownerUid:OWNER_UID,projectId:boilerProjectId,ota:boilerOta,authorizePower:request=>verifySensitivePinValue(request.auth?.uid,request.data?.pin)});
exports.configureBoilerDevice=onCall({region:'europe-west1',cors:true},boiler.configure);
exports.receiveBoilerTemperature=require('firebase-functions/v2/https').onRequest({region:'europe-west1',cors:false,invoker:'public',maxInstances:2,timeoutSeconds:15},boiler.receive);

exports.setBoilerTarget=onCall({region:'europe-west1',cors:true},boiler.setTarget);
exports.setBoilerTargetRange=onCall({region:'europe-west1',cors:true},boiler.setTargetRange);
exports.setBoilerHysteresis=onCall({region:'europe-west1',cors:true},boiler.setHysteresis);
exports.setBoilerPower=onCall({region:'europe-west1',cors:true},boiler.setPower);
exports.setBoilerCalibration=onCall({region:'europe-west1',cors:true},boiler.setCalibration);
exports.renameBoilerDevice=onCall({region:'europe-west1',cors:true},boiler.setDeviceName);
exports.publishBoilerFirmware=onCall({region:'europe-west1',cors:true,timeoutSeconds:120,memory:'512MiB'},boilerOta.publish);
exports.startBoilerFirmwareUpdate=onCall({region:'europe-west1',cors:true},boilerOta.start);
exports.cancelBoilerFirmwareUpdate=onCall({region:'europe-west1',cors:true},boilerOta.cancel);
exports.downloadBoilerFirmware=require('firebase-functions/v2/https').onRequest({region:'europe-west1',cors:false,invoker:'public',maxInstances:2,timeoutSeconds:300,memory:'512MiB'},boilerOta.download);
// R658: ENDA C6 açma/kapatma saha testi 15.11.2026 tarihinde doğrulandı.
// Haftalık program artık kayıtlı Türkiye saatlerinde gerçek cihaz komutu üretebilir.
const boilerSchedule=require('./smart-boiler-schedule').buildBoilerSchedule({db,executionEnabled:true});
exports.runBoilerWeeklySchedule=firebaseOnSchedule({schedule:'every 1 minutes',region:'europe-west1',timeZone:'Europe/Istanbul',timeoutSeconds:30,maxInstances:1,retryCount:1},boilerSchedule.run);

// R659 adayı: Taze Dem akışına dokunmadan, yönetici cihaz tercihlerine göre
// Akıllı Kazan olaylarını kalıcı kaydeder ve uygulama kapalıyken push gönderir.
const boilerNotifications=boilerNotificationModule.buildBoilerNotifications({db,FieldValue,sendPush:sendAdminBoilerPush});
exports.runBoilerNotificationMonitor=firebaseOnSchedule({schedule:'every 1 minutes',region:'europe-west1',timeZone:'Europe/Istanbul',timeoutSeconds:45,maxInstances:1,retryCount:1},boilerNotifications.run);

exports.recordBoilerModeSelection=onCall({region:'europe-west1',cors:true},async request=>{
  requireOwner(request);const data=request.data||{},id=String(data.id||''),name=String(data.name||'').trim();
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id)||!name||name.length>24||!Number.isInteger(data.target)||data.target<20||data.target>100||!Number.isInteger(data.hysteresis)||data.hysteresis<1||data.hysteresis>10)throw new HttpsError('invalid-argument','Kazan modu geçersiz.');
  const actionId=crypto.createHash('sha256').update(`boiler-mode:${request.auth.uid}:${id}:${Date.now()}`).digest('hex');
  await db.doc(`adminBoilerActions/${actionId}`).set({title:`${name} çalışma modu seçildi`,actionType:'mode-select',modeId:id,modeName:name,target:data.target,hysteresis:data.hysteresis,createdBy:request.auth.uid,createdAtMs:Date.now(),createdAt:FieldValue.serverTimestamp()});return{recorded:true}
});

async function recordBoilerStateActions(before,after){
  const rows=[];
  for(const [key,type,label,value] of [['command','target','Hedef sıcaklık',x=>`${x.target}°C`],['hysteresisCommand','hysteresis','ON/OFF farkı',x=>`${x.value}°C`],['powerCommand','power','Kazan kontrolü',x=>x.enabled?'açıldı':'kapatıldı'],['calibrationCommand','calibration','Sıcaklık kalibrasyonu',x=>`${x.valueC}°C`]]){
    const old=before?.[key],next=after?.[key];if(!next?.id||next.id===old?.id)continue;rows.push({id:next.id,data:{title:`${label} ${value(next)}`,actionType:type,source:next.source||'manual',beforeValue:next.expected??null,afterValue:key==='command'?next.target:key==='hysteresisCommand'?next.value:key==='powerCommand'?next.enabled:next.valueC,createdBy:next.createdBy||'system',createdAtMs:Number(next.createdAtMs)||Date.now(),createdAt:FieldValue.serverTimestamp()}})
  }
  if(JSON.stringify(before?.targetRange||null)!==JSON.stringify(after?.targetRange||null)&&after?.targetRange?.updatedAtMs)rows.push({id:`range-${after.targetRange.updatedAtMs}`,data:{title:`Hedef sıcaklık aralığı ${after.targetRange.min}–${after.targetRange.max}°C oldu`,actionType:'target-range',beforeValue:before?.targetRange||null,afterValue:after.targetRange,createdBy:after.targetRange.updatedBy||'system',createdAtMs:after.targetRange.updatedAtMs,createdAt:FieldValue.serverTimestamp()}});
  if(before?.deviceName!==after?.deviceName&&after?.deviceNameUpdatedAtMs)rows.push({id:`name-${after.deviceNameUpdatedAtMs}`,data:{title:`Kazan cihaz adı ${after.deviceName} oldu`,actionType:'device-name',beforeValue:before?.deviceName||'',afterValue:after.deviceName,createdBy:after.deviceNameUpdatedBy||'system',createdAtMs:after.deviceNameUpdatedAtMs,createdAt:FieldValue.serverTimestamp()}});
  if(!rows.length)return;const batch=db.batch();rows.forEach(row=>batch.set(db.doc(`adminBoilerActions/${row.id}`),row.data,{merge:false}));await batch.commit()
}

// R621: Kazan telemetrisi değiştiğinde Android widget'ını en fazla 5 saniyede bir yenile.
exports.refreshAndroidWidgetOnBoilerState=onDocumentUpdated({document:'adminBoilerState/kazan-1',region:'europe-west1'},async event=>{
  const before=event.data?.before?.data()||{};
  const after=event.data?.after?.data()||{};
  await recordBoilerStateActions(before,after);
  if(after.paired!==true)return null;
  const now=Date.now(),ref=db.doc('adminWidgetRefreshControl/boiler');
  const claimed=await db.runTransaction(async tx=>{
    const snap=await tx.get(ref),last=Number(snap.data()?.lastSentAtMs)||0;
    if(now-last<5000)return false;
    tx.set(ref,{lastSentAtMs:now,updatedAt:FieldValue.serverTimestamp()},{merge:true});
    return true;
  });
  if(!claimed)return null;
  return sendAndroidWidgetRefresh();
});

// R671 — Owner-only transactional invoices and supplier payments.
exports.manageInvoices=onCall({region:"europe-west1",cors:true},require("./invoices").buildInvoices({db,FieldValue,HttpsError,requireOwner}).handler);

// R683: double-confirmed factory reset; only the primary owner and PIN survive.
const systemReset=require('./system-reset').buildSystemReset({db,auth:getAuth(),bucket:getStorage().bucket(),ownerUid:OWNER_UID,HttpsError,verifyPin:verifySensitivePinValue,...systemBackup.internals});
exports.startSystemReset=require('firebase-functions/v2/https').onCall({region:'europe-west1',cors:true,timeoutSeconds:60},systemReset.start);
exports.continueSystemReset=require('firebase-functions/v2/https').onCall({region:'europe-west1',cors:true,memory:'1GiB',timeoutSeconds:120},systemReset.resume);
