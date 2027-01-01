"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=f=>fs.readFileSync(path.join(__dirname,"../..",f),"utf8");
test("retired savings UI has no button, report PIN prompt or active page",()=>{
 for(const folder of ["kasa-hesap-yonetimi","raporlar","isletme-asistani"]){
   const html=source(folder+"/index.html"),js=source(folder+"/script.js");
   assert.doesNotMatch(html,/savingsPageLink|savingsPanelDialog|birikim-hesaplari/);
   assert.doesNotMatch(js,/attachSavingsSummary|unlockSavings|openSavingsMovement/);
 }
 assert.match(source("birikim-hesaplari/index.html"),/http-equiv="refresh".*kasa-hesap-yonetimi/);
 assert.doesNotMatch(source("service-worker.js"),/\.\/birikim-hesaplari\/script\.js/);
});
test("old savings cash movements remain read-only without changing their balance treatment",()=>{
 const js=source("kasa-hesap-yonetimi/script.js"),fn=js.match(/^function movementButtons\(id\).*$/m)[0];
 const ctx={manualMovements:[{id:"old",source:"savings",type:"transfer",amountCents:12345}],esc:x=>x};
 vm.createContext(ctx);vm.runInContext(fn+";this.output=movementButtons('old')",ctx);
 assert.match(ctx.output,/Salt okunur/);assert.doesNotMatch(ctx.output,/data-edit|data-delete/);
 assert.match(js,/source==="savings"\?\{amount:d\.data\(\)\.amountCents\/100\}/);
 assert.match(source("firestore.rules"),/resource\.data\.get\('source', ''\) != 'savings'/);
});
test("retired cloud exports stay disabled, existing history read and dedicated backup PIN stay active",()=>{
 const js=source("functions/index.js");
 for(const name of ["unlockSavings","readSavings","manageSavingsAccount","saveSavingsMovement","lockSavings","savingsStatus","refreshSavingsRates","updateSavingsRates","captureOperationHistory"])
   assert.doesNotMatch(js,new RegExp("exports\\."+name+"="));
 for(const name of ["readOperationHistory","unlockOperationHistory","unlockFullSystemBackup","createFullSystemBackup","startSystemReset","receiveBoilerTemperature"])
   assert.match(js,new RegExp("exports\\."+name+"="));
 assert.doesNotMatch(source("veri-yonetimi/script.js"),/httpsCallable\(functions,"verifySensitivePin"\)/);
 assert.match(source("veri-yonetimi/script.js"),/httpsCallable\(functions,"unlockFullSystemBackup"\)/);
});
