"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { parse } = require("parse5");
const seed = require("../cms-seed.json");
const seo = require("../site-seo");
const routes = require("../site-routes");
const { createPublicPages } = require("../public-pages");
const root = path.join(__dirname,"..");
const templates = fs.existsSync(path.join(root,"templates","index.html")) ? path.join(root,"templates") : root;
function fixture() {
  let current = {content:structuredClone(seed)};
  const handler = createPublicPages(templates,async () => { if (!current) throw new Error("simulated unavailable storage"); return current; });
  async function get(path, host = "sael.kb.kg", method = "GET") {
    const res = {headers:{},setHeader(k,v){this.headers[k]=v;},getHeader(k){return this.headers[k];},
      writeHead(status,headers){this.status=status;Object.assign(this.headers,headers);},end(body){this.body=body?.toString() || "";}};
    res.handled = await handler({method,headers:{host}},res,new URL(path,"https://"+host));
    return res;
  }
  return {get,replace:next => {current=next;},state:()=>current};
}
const readTemplate = name => fs.readFileSync(path.join(templates,name),"utf8");
test("all published services have localized, crawlable bodies, canonicals and reciprocal alternates",() => {
  const doc = readTemplate("service.html"), titles = new Set();
  for (const page of seed.pages.filter(p=>p.kind==="service")) for (const lang of routes.languages) {
    const html=seo.render(doc,seed,page,lang,false);
    const tree=parse(html);
    const nodes=[];
    function visit(n){if(n.tagName)nodes.push(n);for(const child of n.childNodes || [])visit(child);}
    visit(tree);
    assert.equal(nodes.filter(n=>n.tagName==="h1").length,1);
    assert.ok(html.includes(seed.services.find(s=>s.id===page.serviceId).name[lang]));
    assert.ok(html.includes(seed.serviceContent[page.serviceId][lang].methods[0].title.replaceAll("&","&amp;")));
    assert.ok(html.includes('rel="canonical" href="https://sael.kg'+routes.address(page,lang)+'"'));
    assert.ok(html.includes('hreflang="ky"')); assert.ok(html.includes('"@type":"Service"'));
    assert.equal((html.match(/rel="alternate"/g)||[]).length,3);
    titles.add(html.match(/<title>([^<]+)/)[1]);
  }
  assert.equal(titles.size,18);
});
test("draft vs final hostname, published-only sitemap, old links and unavailable translations",async t => {
  const previous=process.env.SITE_INDEXING,ga=process.env.GA4_MEASUREMENT_ID;
  t.after(()=>{for(const [k,v] of [["SITE_INDEXING",previous],["GA4_MEASUREMENT_ID",ga]]){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
  process.env.SITE_INDEXING="true";process.env.GA4_MEASUREMENT_ID="G-TEST12345";
  const app=fixture(), url="/en/services/multi-element/";
  let result=await app.get(url);
  assert.equal(result.status,200);assert.equal(result.headers["X-Robots-Tag"],"noindex, follow");
  assert.doesNotMatch(result.body,/analytics\.js|G-TEST/);
  assert.doesNotMatch((await app.get("/robots.txt")).body,/Sitemap:/);
  result=await app.get(url,"sael.kg");
  assert.match(result.body,/content="index,follow"/);assert.match(result.body,/data-ga-measurement="G-TEST12345"/);
  assert.match((await app.get("/robots.txt","sael.kg")).body,/Sitemap: https:\/\/sael.kg\/sitemap.xml/);
  assert.equal((await app.get("/service.html?service=preparation&utm_source=ref")).headers.Location,"/ru/services/sample-preparation/?utm_source=ref");
  assert.equal((await app.get("/ru/contacts/")).headers.Location,"/ru/#contacts");
  assert.equal((await app.get("/cb")).handled,false);
  assert.equal((await app.get(url,"sael.kg","HEAD")).body,"");
  const content=structuredClone(seed);
  content.pages.find(p=>p.serviceId==="multi-element").status="draft";
  content.pages.push({id:"custom-task",kind:"custom",slug:"task",title:{ru:"Задача",en:"Task"},description:{ru:"Описание"},blocks:[],status:"published"});
  app.replace({content});
  assert.equal((await app.get(url)).status,404);
  assert.equal((await app.get("/en/pages/task/")).status,404);
  const xml=(await app.get("/sitemap.xml")).body;
  assert.ok(xml.includes("/ru/pages/task/"));assert.doesNotMatch(xml,/\/multi-element\/|\/en\/pages\/task\//);
});
test("public pages and localized 404s load the specialist chat across all languages", async () => {
  const app = fixture();
  const content = structuredClone(seed);
  content.pages.push({
    id: "support-info", kind: "custom", slug: "support-info", status: "published",
    title: { ru: "Поддержка", kg: "Колдоо", en: "Support" },
    description: { ru: "Связь", kg: "Байланыш", en: "Contact" }, blocks: []
  });
  app.replace({ content });
  for (const lang of routes.languages) {
    for (const [slug, status] of [["", 200], ["about/", 200], ["services/sample-preparation/", 200],
      ["pages/support-info/", 200], ["pages/missing/", 404]]) {
      const route = "/" + lang + "/" + slug;
      const response = await app.get(route);
      assert.equal(response.status, status, route);
      const base = response.body.match(/<base href="([^"]+)"/)?.[1] || route;
      const script = response.body.match(/<script[^>]+src="([^"]*assistant-client\.js\?[^"]+)"/)?.[1];
      const style = response.body.match(/<link[^>]+href="([^"]*assistant\.css\?[^"]+)"/)?.[1];
      for (const [asset, pathname] of [[script, "/assistant-client.js"], [style, "/assistant.css"]]) {
        assert.ok(asset, route + " " + pathname);
        assert.equal(new URL(asset, new URL(base, "https://sael.test")).pathname, pathname, route);
      }
    }
  }
});
test("a cached published page remains readable during a storage outage; edits invalidate previous snapshots",async () => {
  const app=fixture(),url="/ru/services/precious-metals/";
  const first=await app.get(url);
  const content=structuredClone(seed),page=content.pages.find(p=>p.serviceId==="precious-metals");
  page.seoTitle={ru:"Золото в руде — расчёт SAEL"};
  content.sections.find(s=>s.page===page.id && s.targetId==="detail-methods").enabled=false;
  app.replace({content});
  const changed=await app.get(url);assert.notEqual(changed.body,first.body);assert.ok(changed.body.includes("<title>"+page.seoTitle.ru+"</title>"));
  assert.doesNotMatch(changed.body,/id="detail-methods"/);
  app.replace(null);const fallback=await app.get(url);
  assert.equal(fallback.status,200);assert.equal(fallback.body,changed.body);
  assert.equal((await app.get("/ru/pages/unknown/")).status,503);
});
