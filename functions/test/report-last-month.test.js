"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../../raporlar/script.js"),"utf8");
function range(now){const c=vm.createContext({today:()=>now,Intl,Date});vm.runInContext(source.match(/function periodRange\(type\)\{[^\n]+/)[0]+"\n"+source.match(/function iso\(d\)\{[^\n]+?\.format\(d\)\}/)[0],c);return{...c.periodRange("lastMonth")}}
test("last month covers the whole previous calendar month, across years and leap days",()=>{
 assert.deepEqual(range("2027-01-01"),{start:"2026-12-01",end:"2026-12-31"});
 assert.deepEqual(range("2027-03-31"),{start:"2027-02-01",end:"2027-02-28"});
 assert.deepEqual(range("2028-03-15"),{start:"2028-02-01",end:"2028-02-29"});
});
