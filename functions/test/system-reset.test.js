'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {buildSystemReset}=require('../system-reset');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
function setup(){
 const data=new Map([
  ['staffUsers/owner',{role:'owner'}],['staffUsers/staff-1',{role:'staff'}],
  ['adminSecurity/sensitiveAccess',{pinHash:'KEEP'}],['adminSecurity/other',{value:1}],
  ['adminBackupControl/authorization',{expiresAtMs:999999}],['adminSales/sale-1',{amount:10}],
  ['adminSales/orphan/children/line-1',{amount:20}],['adminBackupJobs/old-job',{status:'completed'}]
 ]);
 const jobs=new Map(),users=new Map([['owner',{uid:'owner'}],['staff-1',{uid:'staff-1'}],['merchant-1',{uid:'merchant-1'}]]);
 const files=new Map([['site/logo.png',{}],['system-backups/old.json',{}],['boiler-firmware/releases/1.0.0.bin',{}]]);
 const ref=path=>({path,get:async()=>({exists:data.has(path),data:()=>data.get(path)}),set:async(value,opts)=>data.set(path,opts?.merge?{...(data.get(path)||{}),...value}:value),delete:async()=>{data.delete(path);jobs.delete(path.split('/').at(-1));}});
 const db={doc:ref,collection:name=>({id:name,listDocuments:async()=>[...new Set([...data.keys()].filter(p=>p.split('/')[0]===name).map(p=>p.split('/').slice(0,2).join('/')))].map(ref)}),listCollections:async()=>[...new Set([...data.keys()].map(p=>p.split('/')[0]))].sort().map(id=>({id})),recursiveDelete:async target=>{for(const path of [...data.keys()])if(path===target.path||path.startsWith(target.path+'/'))data.delete(path);},};
 const auth={listUsers:async()=>({users:[...users.values()]}),deleteUsers:async uids=>{uids.forEach(uid=>users.delete(uid));return{failureCount:0}}};
 const bucket={getFiles:async()=>[[...files.keys()].map(name=>({name,delete:async()=>files.delete(name)}))]};
 let active=false,jobId='';
 const lock=async(op,id)=>{if(active)throw new HttpsError('failed-precondition','locked');active=true;jobId=id;data.set('adminBackupControl/state',{active:true,operation:op,jobId:id});};
 const unlock=async id=>{if(jobId!==id)throw new HttpsError('failed-precondition','wrong lock');active=false;data.set('adminBackupControl/state',{active:false,jobId:id});};
 const assertLock=async id=>{if(!active||jobId!==id)throw new HttpsError('failed-precondition','no lock');};
 const writeJob=async(r,value)=>{data.set(r.path,{...(data.get(r.path)||{}),...value});};
 const access=async request=>{if(request.auth?.uid!=='owner')throw new HttpsError('permission-denied','owner only');};
 let clock=1700000000000;const api=buildSystemReset({db,auth,bucket,ownerUid:'owner',HttpsError,access,lock,unlock,assertLock,writeJob,now:()=>clock+=1000});
 const call=(name,request={},uid='owner')=>api[name]({auth:uid?{uid}:null,data:request});
 return{data,users,files,call};
}
test('factory reset requires the primary owner and the exact typed confirmation',async()=>{const f=setup();await assert.rejects(f.call('start',{confirmation:'SİSTEMİ SIFIRLA'},'staff-1'));await assert.rejects(f.call('start',{confirmation:'SIFIRLA'}),{code:'invalid-argument'});assert.equal(f.data.get('adminSales/sale-1').amount,10);});
test('factory reset deletes business data and every non-owner account while preserving owner and PIN',async()=>{const f=setup(),started=await f.call('start',{confirmation:'SİSTEMİ SIFIRLA'});let result;for(let i=0;i<30;i++){result=await f.call('resume',{jobId:started.jobId});if(result.completed)break;}assert.equal(result.completed,true);assert.deepEqual([...f.data.keys()].sort(),['adminSecurity/sensitiveAccess','staffUsers/owner']);assert.deepEqual([...f.users.keys()],['owner']);assert.deepEqual([...f.files.keys()],['boiler-firmware/releases/1.0.0.bin']);assert.equal(result.ownerPreserved,true);});
