"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const filename = fs.existsSync(path.join(__dirname,"../public/analytics.js")) ? "../public/analytics.js" : "../analytics.js";
const code = fs.readFileSync(path.join(__dirname,filename),"utf8");
test("analytics waits for opt-in, records an accepted quote without form values and stops after withdrawal",() => {
  const listeners={},scripts=[],storage=new Map();
  let button;
  const document={documentElement:{dataset:{siteLocale:"ru",pageKind:"service",pageId:"metallurgy",gaMeasurement:"G-TEST1234"}},
    head:{append:s=>scripts.push(s)},querySelector:()=>({append:b=>{button=b;}}),
    createElement:()=>({setAttribute(){},addEventListener(name,fn){this[name]=fn;}}),addEventListener:(name,fn)=>{listeners[name]=fn;}};
  const window={confirm:()=>true,addEventListener:(name,fn)=>{listeners[name]=fn;}};
  const context={document,window,location:{hostname:"sael.kg",origin:"https://sael.kg",pathname:"/ru/services/metallurgy/",search:"?email=private@example.test"},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}};
  vm.runInNewContext(code,context);assert.equal(scripts.length,0);assert.equal(window.dataLayer,undefined);
  button.click();assert.equal(scripts.length,1);
  listeners["sael:quote-accepted"]({detail:{email:"private@example.test"}});
  const events=window.dataLayer.filter(e=>e[0]==="event").map(e=>e[1]);
  assert.deepEqual(Array.from(events),["page_view","view_service","form_submit","generate_lead"]);
  assert.doesNotMatch(JSON.stringify(window.dataLayer),/private@example/);
  button.click();const count=window.dataLayer.length;
  listeners["sael:quote-accepted"]();assert.equal(window.dataLayer.length,count);
});
