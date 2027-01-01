"use strict";
const {test}=require('node:test'),assert=require('node:assert/strict');
const {buildBackupPinGrant}=require('../backup-pin');
const {fixture,HttpsError}=require('./backup-fixture.cjs');
const make=(f,verifyPin)=>buildBackupPinGrant({db:f.db,HttpsError,ownerUid:'owner',verifyPin,now:()=>1700000000000});
test('backup PIN grant independent of savings and accessible during maintenance',async()=>{
 const f=fixture();f.db.data.delete('adminBackupControl/authorization');f.db.data.set('adminSavingsSessions/owner',{expiresAtMs:9999999999999,pinVersion:8});
 await assert.rejects(f.call('create'),{code:'permission-denied'});
 f.db.data.set('adminBackupControl/state',{active:true,operation:'backup',jobId:'paused'});
 const grant=make(f,async(uid,pin)=>{assert.equal(uid,'owner');assert.equal(pin,'123456');return{verified:true,pinVersion:8};});
 await grant({auth:{uid:'owner'},data:{pin:'123456'}});
 assert.equal(f.db.data.get('adminBackupControl/authorization').expiresAtMs,1700000600000);
 assert.equal(f.db.data.get('adminBackupControl/state').active,true);
 f.db.data.delete('adminBackupControl/state');
 const saved=await f.call('create');assert.ok(saved.name);
});
test('backup PIN grant refuses nonowner, invalid PIN and race with PIN version change',async()=>{
 const f=fixture();f.db.data.delete('adminBackupControl/authorization');let called=0;
 const grant=make(f,async()=>{called++;throw new HttpsError('permission-denied','wrong PIN');});
 await assert.rejects(grant({auth:{uid:'staff'},data:{pin:'123456'}}),{code:'permission-denied'});assert.equal(called,0);
 await assert.rejects(grant({auth:{uid:'owner'},data:{pin:'wrong'}}),{code:'permission-denied'});assert.equal(f.db.data.has('adminBackupControl/authorization'),false);
 const racing=make(f,async()=>{f.db.data.set('adminSecurity/sensitiveAccess',{updatedAtMs:9});return{verified:true,pinVersion:8}});
 await assert.rejects(racing({auth:{uid:'owner'},data:{pin:'123456'}}),{code:'permission-denied'});assert.equal(f.db.data.has('adminBackupControl/authorization'),false);
});
