"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs/promises"), os = require("node:os"), path = require("node:path");
const { randomUUID } = require("node:crypto");
const { createQuoteStore } = require("../quote-requests");
const { createInquiryJournal } = require("../inquiry-journal");

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sael-inquiry-journal-"));
  t.after(async () => { assert(path.resolve(dir).startsWith(path.join(path.resolve(os.tmpdir()),"sael-inquiry-journal-"))); await fs.rm(dir,{recursive:true,force:true}); });
  let now = Date.parse("2025-05-01T17:59:59Z");
  const owner = {id:randomUUID(),name:"Специалист А"}, owner2 = {id:randomUUID(),name:"Специалист Б"};
  const actor = {id:randomUUID(),name:"Администратор"};
  const chats = [];
  const cms = { journalOwners:async()=>[owner,owner2] };
  const assistant = { journalRecords:async()=>chats, editUnlinkedQuote:async(ref,fn)=>fn(), withJournalLock:async fn=>fn() };
  const init = () => {
    const quoteStore = createQuoteStore(dir,()=>new Date(now));
    return { store:quoteStore, journal:createInquiryJournal({quoteStore,assistant,cms}) };
  };
  const {store,journal} = init();
  async function submit(company) {
    const {reference} = await store.accept({company,person:"Заказчик",email:"lab@example.test",research:"Анализ золота",quote_items:[]},null,randomUUID());
    return "quote:"+reference;
  }
  return {dir,owner,owner2,actor,chats,submit,init,store,journal,stamp:()=>new Date(now).toISOString(),advance(ms){now+=ms;}};
}

test("standalone quote assignments and external replies survive restart, time of entry and reopen are accurate",async t=>{
  const f=await fixture(t), id=await f.submit("Геология"), get=async()=> (await f.journal.detail(id)).item;
  const initial=await get();
  assert.equal(initial.firstResponseAt,null); assert.equal(initial.status,"new");
  await assert.rejects(f.journal.update(id,{revision:initial.revision,ownerId:randomUUID()},f.actor),{code:"owner_invalid"});
  f.advance(60_000);
  const results=await Promise.allSettled([f.owner,f.owner2].map(owner=>f.journal.update(id,{revision:initial.revision,ownerId:owner.id},f.actor)));
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(results.find(result=>result.status==="rejected").reason.status,409);
  const claimed=await get(); assert.equal(claimed.status,"in_progress"); assert.equal(claimed.firstResponseAt,null);
  for(const bad of ["2025-04-30T00:00:00Z","2099-01-01T00:00:00Z","2025-02-31T00:00:00Z","not a date"]) {
    await assert.rejects(f.journal.update(id,{revision:claimed.revision,firstResponseChannel:"phone",respondedAt:bad},f.actor),{code:"inquiry_response_time_invalid"});
  }
  f.advance(120_000);
  const actual=new Date(Date.parse(initial.receivedAt)+45_000).toISOString();
  await f.journal.update(id,{revision:claimed.revision,firstResponseChannel:"phone",respondedAt:actual},f.actor);
  const answered=await get();assert.equal(answered.firstResponseAt,actual);assert.equal(answered.responseSeconds,45);
  const {history}=await f.journal.detail(id);
  const manual=history.find(e=>e.action==="responded");
  assert.equal(manual.at,actual);assert.equal(manual.recordedAt,f.stamp());assert.equal(manual.actor,f.actor.name);
  const reopened=f.init();assert.deepEqual((await reopened.journal.detail(id)).item,answered);
  await f.journal.update(id,{revision:answered.revision,firstResponseChannel:"email"},f.actor);
  assert.equal((await get()).firstResponseChannel,"phone");
  f.advance(1000);
  const quoted=(await f.journal.update(id,{revision:answered.revision,status:"proposal_sent"},f.actor)).item;
  assert.equal(quoted.firstResponseAt,actual);assert.equal(quoted.quotedAt,f.stamp());
  f.advance(1000);
  const closed=(await f.journal.update(id,{revision:quoted.revision,status:"closed"},f.actor)).item;
  assert.equal(closed.completedAt,f.stamp());
  f.advance(1000);
  const again=(await f.journal.update(id,{revision:closed.revision,status:"in_progress"},f.actor)).item;
  assert.equal(again.completedAt,null);
  f.advance(1000);
  const final=(await f.journal.update(id,{revision:again.revision,status:"closed"},f.actor)).item;
  assert.equal(final.completedAt,f.stamp());assert.notEqual(final.completedAt,closed.completedAt);
  assert.equal((await f.journal.detail(id)).history.filter(e=>e.action==="closed").length,2);
});

test("one row per quote, later quotes do not inherit earlier answers, Bishkek day includes local midnight",async t=>{
  const f=await fixture(t), one=await f.submit("Первый"), first=one.slice(6), firstAt=f.stamp();
  f.advance(1000);
  const two=await f.submit("Второй"), second=two.slice(6), later=f.stamp();
  const special={ id:randomUUID(), version:"v1", requestedAt:firstAt, status:"active", updatedAt:later,
    requestedVia:"chat", contact:{name:"Заказчик"},quotes:[first,second],
    linkTimes:{[first]:firstAt,[second]:later}, assignedTo:f.owner.id, assignedName:f.owner.name,assignedAt:firstAt,
    events:[
      {type:"claimed",at:firstAt,assigneeId:f.owner.id,assigneeName:f.owner.name},
      {type:"responded",channel:"chat",at:firstAt},
      {type:"proposal_sent",reference:first,at:later},
      {type:"responded",channel:"proposal",reference:first,at:later}
    ], proposals:[{reference:first,sentAt:later,version:randomUUID()}] };
  f.chats.push(special);
  const offline={id:randomUUID(),version:"v2",requestedVia:"offline",requestedAt:later,updatedAt:later,status:"callback",subject:"Вода",
    contact:{name:"Второй клиент",email:"water@example.test"},quotes:[],events:[]};
  f.chats.push(offline);
  const list=q=>f.journal.list(new URLSearchParams(q));
  const all=await list("");
  assert.equal(all.total,3);assert.equal(all.metrics.answered,1);assert.equal(all.metrics.awaitingFirstReply,2);
  const earlier=all.items.find(row=>row.reference===first), current=all.items.find(row=>row.reference===second);
  assert.equal(earlier.status,"proposal_sent");assert.equal(earlier.firstResponseChannel,"chat");
  assert.equal(current.status,"new");assert.equal(current.firstResponseAt,null);assert.equal(current.quotedAt,null);
  assert.deepEqual(current.owner,f.owner);assert.equal(current.conversationId,special.id);
  assert.equal((await list("from=2025-05-02&to=2025-05-02")).total,2);
  const dayOne=await list("to=2025-05-01");assert.equal(dayOne.total,1);assert.equal(dayOne.counts.proposal_sent,1);
  assert.equal(dayOne.metrics.medianResponseSeconds,0);assert.equal(dayOne.metrics.averageResponseSeconds,0);
  assert.equal((await list("q=water&type=email&ownerId=unassigned")).items[0].id,"chat:"+offline.id);
  for(const bad of ["from=2025-02-31","from=2025-05-02&to=2025-05-01","to=tomorrow"]) await assert.rejects(list(bad),{status:400});
  await fs.mkdir(path.join(f.dir,"quote-requests","SAEL-20250509-00015"));
  assert.equal((await list("")).total,3);
});

test("legacy stage revisions use the actual transition time and preserve previous notes and recipients",async t=>{
  const f=await fixture(t), id=await f.submit("Legacy"),reference=id.slice(6);
  const files=path.join(f.dir,"quote-requests",reference,"workflow");
  await fs.mkdir(files,{recursive:true});
  const saved=async(n,stage)=>{
    f.advance(1000);
    await fs.writeFile(path.join(files,String(n).padStart(10,"0")+".json"),JSON.stringify({revision:n,stage,note:"note",recipients:[],updatedAt:f.stamp(),updatedBy:"old-admin"}));
    return f.stamp();
  };
  await saved(1,"processing");const sent=await saved(2,"sent");await saved(3,"sent");await saved(4,"done");
  const row=(await f.journal.detail(id)).item;
  assert.equal(row.status,"closed");assert.equal(row.firstResponseAt,sent);assert.equal(row.quotedAt,sent);assert.equal(row.firstResponseChannel,"proposal");
  const migrated=await f.journal.saveQuoteWorkflow(reference,{revision:4,journalRevision:row.revision,stage:"closed",note:"edited",recipients:[]},f.actor);
  assert.equal(migrated.stage,"closed");assert.notEqual(migrated.journalRevision,row.revision);
  assert.equal((await f.journal.detail(id)).item.quotedAt,sent);
});