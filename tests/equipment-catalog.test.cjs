"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const seed = require("../cms-seed.json");
const legacy = require("../cms-equipment-legacy.json");
const { createCms } = require("../cms-server");
const seo = require("../site-seo");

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
    { id: "equipment-millipore", model: "Merck Millipore", status: "draft", description: { en: "Edited model description" } }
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
    assert.deepEqual(content.equipment.map(row => row.id), ["equipment-zetium", "equipment-gc-ms", "equipment-millipore", "equipment-flotation", "equipment-knelson", "kept"]);
    assert.equal(content.equipment[2].status, "draft");
    assert.equal(content.equipment[2].description.en, "Edited model description");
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

test("home and inventory HTML feature the Zetium image and localised catalogue in every language", async () => {
  for (const [id, filename] of [["home", "index.html"], ["about", "about.html"]]) {
    let template;
    try { template = await fs.readFile(path.join(__dirname, "..", filename), "utf8"); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      template = await fs.readFile(path.join(__dirname, "..", "templates", filename), "utf8");
    }
    for (const lang of ["ru", "kg", "en"]) {
      const page = seed.pages.find(item => item.id === id);
      const html = seo.render(template, seed, page, lang, false, "", 1);
      assert.match(html, /equipment-card equipment-featured/);
      assert.match(html, /class="equipment-photo" src="\/assets\/source-sael\/photos\/zetium-minerals\.webp"/);
      assert.match(html, /GC-MS/);
      assert.match(html, /Merck Millipore/);
      assert.match(html, /Outotec · Denver/);
      assert.match(html, /Knelson/);
      assert.match(html, /class="text-link equipment-product-link" href="https:\/\/www.sigmaaldrich.com\//);
      assert.doesNotMatch(html, /Optima 5300|ELAN DRC|AAnalyst 400/);
      assert.ok(html.includes(seed.equipment[0].description[lang]));
    }
  }
});
