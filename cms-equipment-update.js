"use strict";

const legacy = require("./cms-equipment-legacy.json");
const EQUIPMENT_REVISION = 6;
const additions = ["equipment-zetium", "equipment-gc-ms", "equipment-millipore", "equipment-flotation", "equipment-knelson"];
const normalize = value => String(value || "").toLowerCase().replace(/[\s.·‐‑–—-]+/g, "");
const retiredModels = new Set(["optima5300dv", "elandrce", "aanalyst400"]);

function updateDefault(target, key, before, after) {
  if (target && target[key] === before && after !== undefined) target[key] = after;
}

function insertMethod(methods, method, position) {
  if (method && !methods.some(row => row?.title === method.title || row?.text === method.text)) {
    methods.splice(position, 0, structuredClone(method));
  }
}

function updateServiceDetails(current, defaults, lang, old) {
  const multi = current["multi-element"]?.[lang], newMulti = defaults["multi-element"][lang];
  if (multi) {
    for (const [key, value] of Object.entries(old.multiElement)) updateDefault(multi, key, value, newMulti[key]);
    if (Array.isArray(multi.methods)) insertMethod(multi.methods, newMulti.methods.find(row => row.title.includes("WD XRF")), 0);
  }
  const metallurgy = current.metallurgy?.[lang], newMetallurgy = defaults.metallurgy[lang];
  if (Array.isArray(metallurgy?.overview)) {
    const index = metallurgy.overview.indexOf(old.metallurgyOverview);
    if (index >= 0) metallurgy.overview[index] = newMetallurgy.overview[1];
  }
  if (Array.isArray(metallurgy?.methods)) {
    const methods = metallurgy.methods;
    const combined = methods.find(row => row?.title === old.combinedMethod.title || row?.text === old.combinedMethod.text);
    const flotation = newMetallurgy.methods.find(row => row.title.includes("Outotec"));
    const gravity = newMetallurgy.methods.find(row => /Кнельсон|Knelson/i.test(row.title));
    if (combined && flotation) {
      for (const key of ["title", "text"]) updateDefault(combined, key, old.combinedMethod[key], flotation[key]);
    } else insertMethod(methods, flotation, methods.length);
    insertMethod(methods, gravity, combined ? methods.indexOf(combined) + 1 : methods.length);
  }
  const environment = current.environment?.[lang], newEnvironment = defaults.environment[lang];
  if (Array.isArray(environment?.methods)) {
    const water = environment.methods.find(row => row?.title === old.waterMethod.title || row?.text === old.waterMethod.text);
    const nextWater = newEnvironment.methods.find(row => row.title === old.waterMethod.title);
    if (nextWater) updateDefault(water, "text", old.waterMethod.text, nextWater.text);
    insertMethod(environment.methods, newEnvironment.methods.find(row => row.title.includes("GC-MS")), 0);
  }
}

function installInitialCatalog(content, seed) {
  const remaining = content.equipment.filter(item => !retiredModels.has(normalize(item.model)));
  const featured = [];
  for (const id of additions) {
    const item = seed.equipment.find(row => row.id === id);
    if (!item) continue;
    let index = remaining.findIndex(row => row.id === id);
    if (index < 0) index = remaining.findIndex(row => normalize(row.model) === normalize(item.model)
      && (!item.manufacturer || normalize(row.manufacturer) === normalize(item.manufacturer)));
    if (index < 0) featured.push(structuredClone(item));
    else {
      const existing = remaining.splice(index, 1)[0];
      featured.push({ ...structuredClone(item), ...existing, id });
    }
  }
  content.equipment = featured.concat(remaining);
  for (const [lang, old] of Object.entries(legacy)) {
    updateDefault(content.copy?.[lang], "equipment.intro", old.homeIntro, seed.copy[lang]["equipment.intro"]);
    updateDefault(content.aboutContent?.[lang], "equipmentIntro", old.aboutIntro, seed.aboutContent[lang].equipmentIntro);
    for (const [id, previous] of Object.entries(old.serviceMethods)) {
      const current = content.services.find(row => row.id === id);
      const canonical = seed.services.find(row => row.id === id);
      if (canonical) updateDefault(current?.method, lang, previous, canonical.method?.[lang]);
    }
    updateServiceDetails(content.serviceContent, seed.serviceContent, lang, old);
  }
}

const formerCatalogueLinks = new Set([
  "https://www.malvernpanalytical.com/en/products/product-range/zetium/the-minerals-edition-of-zetium",
  "https://www.sigmaaldrich.com/US/en/products/water-purification"
]);

// Only replace the original SAEL images. Editors may already have uploaded alternatives.
const previousImages = {
  "equipment-gc-ms": "gc-ms-perkinelmer",
  "equipment-flotation": "outotec",
  "equipment-4": "agilent-7800",
  "equipment-7": "leco-lab",
  "equipment-10": "balance"
};
const previousLecoCaption = {
  ru: "Зал анализаторов LECO в SAEL",
  kg: "SAEL лабораториясындагы LECO анализаторлор залы",
  en: "LECO instrument room at SAEL"
};

// Match cards entered manually before the new lab photographs arrived, including drafts.
function addLabInstruments(items, defaults) {
  if (!items.length) return;
  const additions = [];
  for (const id of ["equipment-agilent-7850", "equipment-skalar-san-plus"]) {
    const row = defaults.find(item => item.id === id);
    if (!row) continue;
    const alreadyListed = items.some(item => {
      if (item.id === id) return true;
      const model = normalize(item.model).replace(/^scalar/, "skalar");
      const brand = normalize(item.manufacturer).replace(/^scalar/, "skalar");
      if (id === "equipment-agilent-7850") {
        return /^(agilent)?7850(icpms)?$/.test(model) && (model.startsWith("agilent") || brand.startsWith("agilent"));
      }
      return model === "skalarsan++" || (brand.startsWith("skalar") && model === "san++");
    });
    if (!alreadyListed) additions.push(structuredClone(row));
  }
  const featured = items.findIndex(item => item.id === "equipment-zetium");
  items.splice(featured < 0 ? items.length : featured + 1, 0, ...additions);
}

function addBottleRoller(items, defaults) {
  const roller = defaults.find(item => item.id === "equipment-bottle-roller");
  if (!items.length || !roller) return;
  // A manually entered model, including a draft, takes precedence.
  const names = new Set(["бутылочныйагитатор", "бөтөлкөаралаштыргычы", "bottleroller", "bottlerolltest"]);
  if (items.some(item => item.id === roller.id || names.has(normalize(item.model)))) return;
  const knelson = items.findIndex(item => item.id === "equipment-knelson");
  items.splice(knelson < 0 ? items.length : knelson + 1, 0, structuredClone(roller));
}

function updateEquipmentCatalog(content, seed, previousRevision = 0) {
  if (previousRevision < 1) installInitialCatalog(content, seed);
  if (previousRevision < 2) {
    const newPhoto = seed.equipment.find(row => row.id === "equipment-millipore")?.image;
    for (const item of content.equipment) {
      if (formerCatalogueLinks.has(item.url)) delete item.url;
      if (item.id === "equipment-millipore" && newPhoto && !item.image) item.image = newPhoto;
    }
  }
  if (previousRevision < 4) {
    const defaults = new Map(seed.equipment.map(row => [row.id, row]));
    for (const item of content.equipment) {
      const row = defaults.get(item.id);
      if (!row?.image || normalize(row.manufacturer) !== normalize(item.manufacturer)) continue;
      const leco = item.id === "equipment-7";
      const oldLecoName = leco && normalize(item.model) === "dl144";
      if (!oldLecoName && normalize(row.model) !== normalize(item.model)) continue;
      const oldPhoto = previousImages[item.id];
      const replaceOriginal = oldPhoto && item.image?.replace(/^\//, "") === "assets/equipment/" + oldPhoto + ".webp";
      if (oldLecoName) item.model = row.model;
      if (!replaceOriginal && (item.image || previousRevision >= 3)) continue;
      item.image = row.image;
      if (row.caption && !item.caption) item.caption = structuredClone(row.caption);
      if (leco && row.caption) {
        for (const [lang, caption] of Object.entries(previousLecoCaption)) {
          updateDefault(item.caption, lang, caption, row.caption[lang]);
        }
      }
    }
  }
  if (previousRevision < 5) addLabInstruments(content.equipment, seed.equipment);
  if (previousRevision < 6) addBottleRoller(content.equipment, seed.equipment);
}

module.exports = { updateEquipmentCatalog, EQUIPMENT_REVISION };
