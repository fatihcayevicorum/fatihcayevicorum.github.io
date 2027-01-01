import{getApps,initializeApp}from"https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js";
import{getAuth,onAuthStateChanged,signOut}from"https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";
import{getFirestore,waitForPendingWrites}from"https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";
import{getStorage,ref as storageRef,uploadBytes}from"https://www.gstatic.com/firebasejs/12.16.0/firebase-storage.js";
import{getFunctions,httpsCallable}from"https://www.gstatic.com/firebasejs/12.16.0/firebase-functions.js";
import{ADMIN_UID,firebaseConfig}from"../assets/js/firebase-config.js";
import{requireServerSensitiveAccess}from"../assets/js/sensitive-access.js";
import{makeBackupZip,openBackupZip}from"../assets/js/backup-package.js?v=683";

const app=getApps().find(x=>x.name==="[DEFAULT]")||initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app),storage=getStorage(app),functions=getFunctions(app,"europe-west1"),$=id=>document.getElementById(id);
const BACKUP_PREFIX="system-backups/";
const apiNames={create:"createFullSystemBackup",packageInfo:"fullSystemBackupPackage",chunk:"readFullSystemBackupChunk",remove:"deleteFullSystemBackup",inspect:"inspectFullSystemBackup",finishUpload:"finishFullSystemBackupUpload",start:"startFullSystemRestore",resume:"continueFullSystemRestore",status:"fullSystemBackupStatus",continueBackup:"continueFullSystemBackup"};
let busy=false,pendingAction=null,pendingRestore=null,restoreSafetyBackup="",pendingResetJobId="",toastTimer=null;

$("logoutButton").onclick=async()=>{await signOut(auth);location.replace("../yonetici-giris.html")};
$("backupButton").onclick=()=>createLocalBackup().catch(()=>{});
$("restoreFile").onchange=readRestoreFile;
$("restoreButton").onclick=prepareRestore;
$("resetButton").onclick=prepareSystemReset;
$("confirmInput").oninput=()=>{$("confirmAction").disabled=$("confirmInput").value.trim().toLocaleUpperCase("tr-TR")!==$("confirmAction").dataset.phrase};
$("confirmAction").onclick=()=>{if($("confirmAction").disabled||!pendingAction)return;const action=pendingAction;pendingAction=null;setTimeout(action,0)};
document.addEventListener("click",e=>{const menu=document.querySelector(".panel-menu");if(menu?.open&&!menu.contains(e.target))menu.removeAttribute("open")});
tick();setInterval(tick,1000);

onAuthStateChanged(auth,async user=>{
 if(!user||user.uid!==ADMIN_UID){if(user)await signOut(auth);location.replace("../yonetici-giris.html?next=veri-yonetimi/");return;}
 $("connection").innerHTML='<i class="fa-solid fa-circle-check"></i> Yönetici bağlantısı hazır';$("connection").classList.add("ok");
 await checkResetStatus();
});

async function backupApi(action,data={}){
 if(navigator.onLine===false)throw Error("Yedekleme ve geri yükleme için internet bağlantısı gerekiyor.");
 const call=httpsCallable(functions,apiNames[action],{timeout:action==="status"?30000:540000});
 try{return(await call(data)).data}catch(error){
  if(String(error.code).includes("permission-denied")&&action!=="status"){
   const allowed=await requireServerSensitiveAccess(httpsCallable(functions,"unlockFullSystemBackup"),{title:"Veri ve Yedekleme",message:"Bu işlem için yönetici PIN’inizi girin."});
   if(!allowed)throw Error("İşlemden vazgeçildi.");return(await call(data)).data;
  }
  throw error;
 }
}
function errorText(error){return String(error?.message||"İşlem tamamlanamadı.");}
async function settleLocalWrites(){
 if(navigator.onLine===false)throw Error("Önce internete bağlanın.");
 let timer;try{await Promise.race([waitForPendingWrites(db),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Bekleyen işlemler henüz eşitlenmedi. Yedekleme başlatılmadı.")),30000)})]);}finally{clearTimeout(timer);}
}
async function createLocalBackup(){
 if(busy)return;setBusy(true,"Bekleyen kayıtlar eşitleniyor…");
 let name="";
 try{
  await settleLocalWrites();setProgress("İşletme verileri ve görseller yedekleniyor…");
  let result=await backupApi("create",{reason:"manual"});if(result.format===6)result=await continueBackup(result.jobId);
  name=result.name;setProgress("Tam yedek cihazınıza indiriliyor…");await downloadCloudBackup(name);
  try{await backupApi("remove",{name});name="";}catch(error){console.error("Geçici sunucu yedeği temizlenemedi",error);}
  toast("Tam sistem yedeği cihazınıza indirildi."); 
 }catch(error){console.error(error);toast(name?"Yedek oluşturuldu ancak cihazınıza indirme tamamlanamadı: "+errorText(error):errorText(error));}
 finally{setBusy(false);}
}
async function continueBackup(jobId){let result;do{setProgress("Tam yedek hazırlanıyor…");result=await backupApi("continueBackup",{jobId});}while(!result.completed);return result;}
async function blobHash(blob){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer())),x=>x.toString(16).padStart(2,"0")).join("");}
async function downloadCloudBackup(name){
 const info=await backupApi("packageInfo",{name});
 if(!info.legacy){
  const entries=[{name:"manifest.json",blob:new Blob([JSON.stringify(info.manifest)],{type:"application/json"})}];let count=0;
  for(const entry of info.entries){const chunks=[];let offset=0,generation=null;do{const r=await backupApi("chunk",{name,entry:entry.key,offset});if(r.offset!==offset||r.size!==entry.bytes||r.nextOffset<=offset||r.sha256!==entry.sha256||generation!==null&&generation!==r.generation)throw Error("Yedek parçası indirilirken değişti.");generation=r.generation;const bytes=Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0));if(bytes.length!==r.nextOffset-offset)throw Error("Yedek parçası eksik.");chunks.push(bytes);offset=r.nextOffset;}while(offset<entry.bytes);const blob=new Blob(chunks);if(await blobHash(blob)!==entry.sha256)throw Error("Yedek parçasının sağlaması uyuşmuyor.");entries.push({name:entry.key,blob});setProgress(`Yedek indiriliyor: ${++count}/${info.entries.length} parça`);}
  const zip=await makeBackupZip(entries);downloadBlob(zip,name.replace(/\.json$/i,".zip"));return;
 }
 let offset=0,size=null,generation=null,sha256=null;const chunks=[];
 do{const result=await backupApi("chunk",{name,offset});if(result.offset!==offset||result.nextOffset<offset||(result.nextOffset===offset&&result.nextOffset!==result.size)||(size!==null&&size!==result.size)||(generation!==null&&generation!==result.generation))throw Error("Yedek indirme sırasında değişti.");size=result.size;generation=result.generation;sha256=result.sha256;const bytes=Uint8Array.from(atob(result.base64),c=>c.charCodeAt(0));if(bytes.length!==result.nextOffset-offset)throw Error("Yedek parçası eksik.");chunks.push(bytes);offset=result.nextOffset;setProgress(`Yedek indiriliyor: ${fileSize(offset)} / ${fileSize(size)}`);}while(offset<size);
 const blob=new Blob(chunks,{type:"application/json"});if(sha256&&await blobHash(blob)!==sha256)throw Error("İndirilen yedeğin sağlaması uyuşmuyor.");downloadBlob(blob,name);
}
// async function previewCloudBackup(name){ — test seam for the local restore flow.
async function readRestoreFile(){
 if(busy)return;const file=$("restoreFile").files[0];pendingRestore=null;restoreSafetyBackup="";$("restoreButton").disabled=true;$("restorePreview").hidden=true;
 if(!file){$("restoreFileName").textContent="ZIP dosyası seçilmedi";return;}
 setBusy(true,"Yedek dosyası kontrol ediliyor…");
 try{
  if(!/\.zip$/i.test(file.name))throw Error("Geri yükleme için Fatih Çay Evi tam ZIP yedeği seçin.");
  const entries=await openBackupZip(file),manifestEntry=entries.get("manifest.json");if(!manifestEntry)throw Error("Yedek ana dosyası bulunamadı.");
  const manifestBlob=await manifestEntry.blob();if(manifestBlob.size>4*1024*1024)throw Error("Yedek ana dosyası çok büyük.");
  const manifest=JSON.parse(await manifestBlob.text());if(manifest.backupVersion!==6||manifest.projectId!==firebaseConfig.projectId)throw Error("Yedek biçimi veya Firebase projesi farklı.");
  const parts=[...manifest.parts,...manifest.assets.flatMap(a=>a.chunks)];if(parts.length+1!==entries.size||new Set(parts.map(p=>p.key)).size!==parts.length)throw Error("ZIP içinde eksik, fazla veya tekrarlanan parça var.");
  const uploadId=crypto.randomUUID();let count=0;
  for(const part of parts){const entry=entries.get(part.key);if(!entry||entry.size!==part.bytes)throw Error("Yedek parçası eksik.");const blob=await entry.blob();if(await blobHash(blob)!==part.sha256)throw Error("Yedek parçası bozuk.");await uploadBytes(storageRef(storage,BACKUP_PREFIX+"uploads/"+uploadId+"/"+part.key),blob,{contentType:"application/octet-stream"});setProgress(`Yedek geçici olarak aktarılıyor: ${++count}/${parts.length}`);}
  await uploadBytes(storageRef(storage,BACKUP_PREFIX+"uploads/"+uploadId+"/manifest.json"),manifestBlob,{contentType:"application/json"});
  let imported;do{imported=await backupApi("finishUpload",{uploadId});setProgress(`Yedek doğrulanıyor: ${imported.cursor}/${imported.total} parça`);}while(!imported.completed);
  await previewCloudBackup(imported.name);
 }catch(error){$("restoreFileName").textContent="Yedek doğrulanamadı";toast(errorText(error));}
 finally{setBusy(false);}
}
function prepareRestore(){
 if(!pendingRestore||busy)return;
 confirmAction({title:"Tam Sistem Yedeği Geri Yüklensin mi?",text:"Mevcut işletme verilerinin tamamı yedekteki verilerle değiştirilecek. Önce güncel durum için geçici kurtarma yedeği alınacak. Diğer cihazlardaki işlemleri durdurun ve çevrimdışı kayıtları eşitleyin. Ana yönetici hesabı ve PIN korunur.",phrase:"GERİ YÜKLE",action:restoreBackup});
}
async function restoreBackup(){
 if(busy||!pendingRestore)return;setBusy(true,"Bekleyen kayıtlar eşitleniyor…");
 try{await settleLocalWrites();setProgress("Geri yükleme güvenlik kontrolü yapılıyor…");const result=await backupApi("start",{...pendingRestore,confirmation:"GERİ YÜKLE"});restoreSafetyBackup=result.safetyBackup||"";await continueRestore(result.jobId);}
 catch(error){console.error(error);toast(errorText(error));}
 finally{setBusy(false);}
}
async function continueRestore(jobId){
 let result;do{setProgress("Tam sistem geri yükleniyor…");result=await backupApi("resume",{jobId});}while(!result.completed);
 const target=pendingRestore?.name,safety=restoreSafetyBackup||result.safetyBackup;
 pendingRestore=null;restoreSafetyBackup="";$("restorePreview").hidden=true;$("restoreButton").disabled=true;
 for(const name of [target,safety].filter(Boolean)){try{await backupApi("remove",{name});}catch(error){console.warn("Geçici geri yükleme dosyası temizlenemedi",error);}}
 toast("Yedek başarıyla geri yüklendi. Sayfa yenileniyor…");setTimeout(()=>location.reload(),1200);
}
async function prepareSystemReset(){
 if(busy)return;
 const allowed=await requireServerSensitiveAccess(httpsCallable(functions,"unlockFullSystemBackup"),{title:"Fabrika Sıfırlama",message:"Sıfırlama işlemi için ana yönetici PIN’inizi doğrulayın."});
 if(!allowed)return;
 const continuing=Boolean(pendingResetJobId);
 confirmAction({title:continuing?"Fabrika Sıfırlamaya Devam Et":"Fabrika Sıfırlama Onayı",text:continuing?"Önceden başlatılmış sıfırlama işlemi sürdürülecek. İşlem tamamlanana kadar sistem kilitli kalır.":"Menüler, ürünler, stoklar, faturalar, kasa, birikim, cari hesaplar, satışlar, personel/esnaf hesapları, geçmişler ve site görselleri kalıcı olarak silinecek. Yalnızca ana yönetici hesabı, PIN ve ESP32 firmware dosyaları korunacak. Önce yerel yedek almanız önerilir.",phrase:continuing?"SIFIRLAMAYA DEVAM ET":"SİSTEMİ SIFIRLA",action:runSystemReset});
}
async function runSystemReset(){
 if(busy)return;setBusy(true,"Fabrika sıfırlama başlatılıyor…");$("resetProgress").hidden=false;
 try{
  let jobId=pendingResetJobId;
  if(!jobId){await settleLocalWrites();const start=await httpsCallable(functions,"startSystemReset",{timeout:60000})({confirmation:"SİSTEMİ SIFIRLA"});jobId=start.data.jobId;pendingResetJobId=jobId;}
  let result;do{result=(await httpsCallable(functions,"continueSystemReset",{timeout:120000})({jobId})).data;setProgress(`Sıfırlama sürüyor… ${result.deletedDocuments||0} veri kaydı temizlendi.`);}while(!result.completed);
  pendingResetJobId="";toast("Fabrika sıfırlama tamamlandı. Ana yönetici hesabı korundu.");setTimeout(()=>location.replace("../yonetici-giris.html"),1500);
 }catch(error){console.error(error);await checkResetStatus();toast("Sıfırlama tamamlanmadı. İşlem kilitli ve devam ettirilebilir: "+errorText(error));$("resetButton").textContent="Sıfırlamaya Devam Et";}
 finally{setBusy(false);}
}
async function checkResetStatus(){
 try{const s=await backupApi("status");if(s.active&&s.operation==="reset"&&s.jobId){pendingResetJobId=s.jobId;$("resetButton").innerHTML='<i class="fa-solid fa-rotate"></i> Sıfırlamaya Devam Et';$("resetProgress").hidden=false;$("resetProgress").querySelector("span").textContent="Yarım kalan sıfırlama işlemi bulundu. Devam etmek için yönetici PIN’i doğrulanmalı.";}}
 catch(error){console.warn("Sıfırlama durumu okunamadı",error);}
}
function confirmAction({title,text,phrase,action}){$("confirmTitle").textContent=title;$("confirmText").textContent=text;$("confirmInstruction").textContent=`Devam etmek için “${phrase}” yaz:`;$("confirmInput").value="";$("confirmAction").dataset.phrase=phrase.toLocaleUpperCase("tr-TR");$("confirmAction").disabled=true;pendingAction=action;$("confirmDialog").showModal();$("confirmInput").focus();}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.style.display="none";document.body.append(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(url)},4000);}
function formatDateTime(date){return new Intl.DateTimeFormat("tr-TR",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Istanbul"}).format(date);}
function fileSize(bytes){return bytes<1024*1024?`${Math.max(1,Math.round(bytes/1024))} KB`:`${(bytes/1024/1024).toFixed(1)} MB`;}
async function readLocalText(file){if(typeof file.text==="function")return await file.text();return await new Promise((resolve,reject)=>{const reader=new FileReader;reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(reader.error||Error("Dosya okunamadı."));reader.readAsText(file,"utf-8")});}
function setBusy(value,message="İşlem sürüyor…"){busy=value;$("backupButton").disabled=value;$("restoreButton").disabled=value||!pendingRestore;$("resetButton").disabled=value;if(value){$("backupProgress").hidden=false;setProgress(message);}else $("backupProgress").hidden=true;}
function setProgress(message){$("backupProgress").querySelector("span").textContent=message;}
async function previewCloudBackup(name){
 const summary=await backupApi("inspect",{name});pendingRestore={name,checksum:summary.checksum};$("restoreFileName").textContent=name;$("restorePreview").hidden=false;
 $("restorePreview").textContent=`Dosya doğrulandı • ${formatDateTime(new Date(summary.createdAt))} • ${summary.totalRecords} kayıt • ${summary.totalAssets} görsel • ${summary.collections.length} koleksiyon`;
 $("restoreButton").disabled=false;
}
function tick(){const n=new Date();$("currentTime").textContent=n.toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"});$("currentDate").textContent=n.toLocaleDateString("tr-TR");}
function toast(message){clearTimeout(toastTimer);$("toast").textContent=message;$("toast").classList.add("show");toastTimer=setTimeout(()=>$("toast").classList.remove("show"),4200);}
