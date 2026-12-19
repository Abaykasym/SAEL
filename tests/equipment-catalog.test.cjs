"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const seed = require("../cms-seed.json");
const legacy = require("../cms-equipment-legacy.json");
const { createCms } = require("../cms-server");
const { updateEquipmentCatalog } = require("../cms-equipment-update");
const seo = require("../site-seo");
const merckPhoto = "assets/source-sael/photos/merck-millipore.webp";
const oldMerckCatalog = "https://www.sigmaaldrich.com/US/en/products/water-purification";

test("existing workers upgrade the equipment once, preserving editorial changes and price records", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "sael-equipment-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const open = () => createCms({ root, seed });
  const a = open(), b = open();
  await a.ready;
  const file = path.join(a.dataDir, "content.json");
  const before = structuredClone(seed);
  before.equipment = [
    { id: "kept", model: "A different instrument", manufacturer: "Other laboratory" },
    { id: "equipment-1", model: "Optima 5300DV", manufacturer: "Perkin Elmer" },
    { id: "equipment-3", model: "ELAN DRC-e", manufacturer: "PerkinElmer" },
    { id: "equipment-5", model: "AAnalyst 400", manufacturer: "PerkinElmer" },
    { id: "equipment-millipore", model: "Merck Millipore", image: "", url: oldMerckCatalog, status: "draft", description: { en: "Edited model description" } }
  ];
  before.copy.ru["equipment.intro"] = legacy.ru.homeIntro;
  before.copy.en["equipment.intro"] = "Custom equipment introduction";
  before.aboutContent.kg.equipmentIntro = legacy.kg.aboutIntro;
  before.priceEntries[0].amount = "124.77";
  const detail = before.serviceContent.metallurgy.ru;
  detail.overview = [legacy.ru.metallurgyOverview, "Custom paragraph"];
  detail.methods = [{ ...legacy.ru.combinedMethod, text: "Custom flotation parameters" }, { title: "Independent method", text: "Keep" }];
  before.serviceContent.environment.kg.methods = [{ ...legacy.kg.waterMethod }];
  before.serviceContent["multi-element"].en.methods = [{ title: "Custom laboratory procedure", text: "Keep" }];
  await fs.writeFile(file, JSON.stringify({ schemaVersion: 1, revision: 10, content: before }));
  const snapshots = await Promise.all([a.readSnapshot(), b.getContent()]);
  for (const { content, revision } of snapshots) {
    assert.equal(revision, 11);
    assert.equal(content.equipment[0].id, "equipment-zetium");
    assert.deepEqual(content.equipment.map(row => row.id), ["equipment-zetium", "equipment-agilent-7850", "equipment-skalar-san-plus", "equipment-gc-ms", "equipment-millipore", "equipment-flotation", "equipment-knelson", "equipment-bottle-roller", "kept"]);
    const merck = content.equipment.find(row => row.id === "equipment-millipore");
    assert.equal(merck.status, "draft");
    assert.equal(merck.description.en, "Edited model description");
    assert.equal(merck.image, merckPhoto);
    assert.ok(!Object.hasOwn(merck, "url"));
    assert.equal(content.copy.ru["equipment.intro"], seed.copy.ru["equipment.intro"]);
    assert.equal(content.copy.en["equipment.intro"], "Custom equipment introduction");
    assert.equal(content.aboutContent.kg.equipmentIntro, seed.aboutContent.kg.equipmentIntro);
    assert.equal(content.serviceContent.metallurgy.ru.overview[1], "Custom paragraph");
    assert.equal(content.serviceContent.metallurgy.ru.methods[0].text, "Custom flotation parameters");
    assert.match(content.serviceContent.metallurgy.ru.methods[0].title, /Outotec/);
    assert.match(content.serviceContent.metallurgy.ru.methods[1].title, /Кнельсон/);
    assert.equal(content.serviceContent.metallurgy.ru.methods[2].title, "Independent method");
    assert.match(content.serviceContent.environment.kg.methods[1].text, /Millipore/);
    assert.equal(content.serviceContent["multi-element"].en.methods[1].title, "Custom laboratory procedure");
    assert.deepEqual(content.priceEntries, before.priceEntries);
    assert.deepEqual(content.menus, before.menus);
  }
  assert.equal((await fs.readdir(path.join(a.dataDir, "backups"))).length, 1);
  const next = snapshots[0];
  next.content.equipment.shift();
  await fs.writeFile(file, JSON.stringify(next));
  const restarted = await open().getContent();
  assert.equal(restarted.revision, 11);
  assert.equal(restarted.content.equipment.some(row => row.id === "equipment-zetium"), false);
});

test("revision one gains the Merck photo and retires catalogue links without recreating removed entries", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "sael-merck-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const cms = createCms({ root, seed });
  await cms.ready;
  const original = structuredClone(seed);
  original.equipment = [
    { id: "custom-equipment", model: "Custom", url: "https://edited.example/custom" },
    { id: "equipment-millipore", model: "Millipore", description: { ru: "Описание администратора" }, image: "", url: oldMerckCatalog }
  ];
  original.copy.ru["equipment.intro"] = legacy.ru.homeIntro;
  await fs.writeFile(path.join(cms.dataDir, "content.json"), JSON.stringify({ schemaVersion: 1, revision: 15, equipmentRevision: 1, content: original }));
  const state = await cms.getContent();
  assert.equal(state.revision, 16);
  assert.equal(state.equipmentRevision, 6);
  const expected = structuredClone(original);
  expected.equipment.push(...seed.equipment.slice(1, 3), seed.equipment.find(row => row.id === "equipment-bottle-roller"));
  expected.equipment[1].image = merckPhoto;
  delete expected.equipment[1].url;
  assert.deepEqual(state.content, expected);
  const response = { setHeader() {}, end(payload) { this.payload = payload; } };
  await cms.handle({ method: "GET", headers: {} }, response, "/api/cms/public");
  assert.equal(response.statusCode, 200);
  const rows = JSON.parse(response.payload).content.equipment;
  assert.ok(rows.every(item => !Object.hasOwn(item, "url")));
  assert.equal(rows[1].image, merckPhoto);
  const restarted = createCms({ root, seed });
  assert.deepEqual(await restarted.getContent(), state);

  const custom = structuredClone(original);
  custom.equipment[1].image = "uploads/custom.webp";
  updateEquipmentCatalog(custom, seed, 1);
  assert.equal(custom.equipment[1].image, "uploads/custom.webp");
  custom.equipment = [];
  updateEquipmentCatalog(custom, seed, 1);
  assert.deepEqual(custom.equipment, []);
});

test("revision two gains missing photos only on matching equipment and keeps later edits", () => {
  const content = structuredClone(seed);
  content.equipment = content.equipment.slice(5).filter(row => row.id !== "equipment-bottle-roller");
  for (const row of content.equipment) delete row.image;
  const [custom, renamed, otherBrand, cleared] = content.equipment;
  custom.image = "uploads/custom.webp";
  renamed.model = "Replaced";
  otherBrand.manufacturer = "Other";
  updateEquipmentCatalog(content, seed, 2);
  assert.equal(content.equipment.length, 12);
  assert.equal(custom.image, "uploads/custom.webp");
  assert.deepEqual(content.equipment.filter(row => !row.image), [renamed, otherBrand]);
  cleared.image = "";
  updateEquipmentCatalog(content, seed, 3);
  assert.equal(content.equipment.find(row => row.id === cleared.id).image, "");
});

test("revision three replaces five stock photographs, preserving custom images and captions", () => {
  const original = structuredClone(seed);
  const names = { "gc-ms": "gc-ms-perkinelmer", flotation: "outotec", 4: "agilent-7800", 7: "leco-lab", 10: "balance" };
  const item = (catalog, id) => catalog.equipment.find(row => row.id === "equipment-" + id);
  for (const [id, name] of Object.entries(names)) {
    const row = item(original, id);
    row.image = "assets/equipment/" + name + ".webp";
    delete row.caption;
  }
  Object.assign(item(original, 7), { model: "DL144", caption: {
    ru: "Зал анализаторов LECO в SAEL", kg: "SAEL лабораториясындагы LECO анализаторлор залы", en: "LECO instrument room at SAEL"
  }});
  const custom = structuredClone(original);
  updateEquipmentCatalog(original, seed, 3);
  assert.deepEqual(original.equipment, seed.equipment);
  item(custom, 7).caption.en = "Custom caption";
  item(custom, 10).image = "/uploads/balance.webp";
  item(custom, 4).model = "Replacement instrument";
  item(custom, "flotation").image = "";
  updateEquipmentCatalog(custom, seed, 3);
  assert.equal(item(custom, 7).caption.en, "Custom caption");
  assert.equal(item(custom, 7).caption.ru, item(seed, 7).caption.ru);
  assert.equal(item(custom, 10).image, "/uploads/balance.webp");
  assert.equal(item(custom, 4).image, "assets/equipment/agilent-7800.webp");
  assert.equal(item(custom, "flotation").image, "");
  const saved = structuredClone(custom);
  updateEquipmentCatalog(custom, seed, 4);
  assert.deepEqual(custom, saved);
});

test("revision four adds two instruments once and preserves the 7800 and unpublished custom cards", () => {
  const content = structuredClone(seed);
  const [agilent, skalar] = content.equipment.splice(1, 2);
  const manual = structuredClone(content);
  updateEquipmentCatalog(content, seed, 4);
  assert.deepEqual(content, seed);
  updateEquipmentCatalog(content, seed, 4);
  assert.deepEqual(content, seed);
  content.equipment.splice(1, 2);
  updateEquipmentCatalog(content, seed, 5);
  assert.deepEqual(content, manual);
  manual.equipment.push(
    { ...agilent, id: "custom-7850", model: "7850 ICP-MS", image: "uploads/lab.webp" },
    { ...skalar, id: "custom-san", model: "Scalar SAN++", status: "draft" }
  );
  const saved = structuredClone(manual);
  updateEquipmentCatalog(manual, seed, 4);
  assert.deepEqual(manual, saved);
});

test("revision five adds only the bottle roller and respects manual entries and removals", () => {
  const id = "equipment-bottle-roller";
  const previous = structuredClone(seed);
  previous.equipment = previous.equipment.filter(row => row.id !== id);
  const upgraded = structuredClone(previous);
  updateEquipmentCatalog(upgraded, seed, 5);
  assert.deepEqual(upgraded, seed);
  updateEquipmentCatalog(upgraded, seed, 5);
  assert.deepEqual(upgraded, seed);
  const edited = structuredClone(previous);
  edited.equipment.push({ id: "local", model: "Bottle Roller", status: "draft", image: "uploads/custom.webp" });
  const saved = structuredClone(edited);
  updateEquipmentCatalog(edited, seed, 5);
  assert.deepEqual(edited, saved);
  updateEquipmentCatalog(previous, seed, 6);
  assert(!previous.equipment.some(row => row.id === id));
});

test("home and inventory show the instrument photos without catalogue links in every language", async () => {
  const content = structuredClone(seed);
  content.equipment.find(row => row.id === "equipment-millipore").url = oldMerckCatalog;
  for (const [id, filename] of [["home", "index.html"], ["about", "about.html"]]) {
    let template;
    try { template = await fs.readFile(path.join(__dirname, "..", filename), "utf8"); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      template = await fs.readFile(path.join(__dirname, "..", "templates", filename), "utf8");
    }
    for (const lang of ["ru", "kg", "en"]) {
      const page = seed.pages.find(item => item.id === id);
      const html = seo.render(template, content, page, lang, false, "", 1);
      assert.match(html, /equipment-card equipment-featured/);
      assert.match(html, /class="equipment-photo" src="\/assets\/source-sael\/photos\/zetium-minerals\.webp"/);
      assert.match(html, /GC-MS/);
      assert.match(html, /Merck Millipore/);
      assert.match(html, /Outotec · Denver/);
      assert.match(html, /Knelson/);
      assert.match(html, /class="equipment-photo" src="\/assets\/source-sael\/photos\/merck-millipore\.webp" alt="H₂O · Merck Millipore" width="1447" height="1087"/);
      const images = [...html.matchAll(/class="equipment-photo" src="([^"]+)" alt="[^"]+"/g)].map(match => match[1]);
      assert.equal(images.length, id === "home" ? 10 : 15);
      const roller = content.equipment.find(row => row.id === "equipment-bottle-roller");
      const title = {ru:"Бутылочный агитатор", kg:"Бөтөлкө аралаштыргычы", en:"Bottle Roller"}[lang];
      assert(html.includes("<h3>" + title + "</h3>"));
      assert(html.includes('src="/' + roller.image + '" alt="BR · ' + title + '"'));
      assert(html.includes(roller.description[lang]) && html.includes(roller.caption[lang]));
      for (const model of ["Agilent 7850", "Skalar SAN++"]) {
        assert(html.includes("<h3>" + model + "</h3>"));
        assert(html.includes(seed.equipment.find(row => row.model === model).description[lang]));
      }
      assert.equal(new Set(images).size, images.length);
      for (const name of ["perkinelmer-clarus", "outotec-labcell", "product-agilent-7800", "agilent-7850", "skalar-san-plus"]) {
        assert(images.includes("/assets/equipment/" + name + ".webp"));
      }
      if (id === "about") {
        assert(images.includes("/assets/equipment/product-leco-sc144dr.webp"));
        assert(images.includes("/assets/equipment/product-mettler-ms204ts.webp"));
        const label = { ru: "Анализаторы LECO", kg: "LECO анализаторлору", en: "LECO analyzers" }[lang];
        assert(html.includes("<h3>" + label + "</h3>"));
        assert.match(html, /class="equipment-caption">[^<]*SC-144DR/);
        assert.match(html, /class="equipment-caption">[^<]*MS204TS/);
        assert.doesNotMatch(html, /DL144/);
      }
      for (const image of images) {
        const file = path.join(__dirname, "..", image);
        const bytes = await fs.readFile(file).catch(() => fs.readFile(path.join(__dirname, "..", "public", image)));
        assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
      }
      assert.doesNotMatch(html, /equipment-product-link|sigmaaldrich\.com|malvernpanalytical\.com/);
      assert.doesNotMatch(html, /Optima 5300|ELAN DRC|AAnalyst 400/);
      assert.ok(html.includes(seed.equipment[0].description[lang]));
    }
  }
});
