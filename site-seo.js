"use strict";

const { parse, parseFragment, serialize } = require("parse5");
const routes = require("./site-routes");
const { renderSiteAssets, siteImagePath } = require("./site-assets");

const origin = "https://sael.kg";
const topics = {
  home: ["Аналитическая лаборатория в Кыргызстане — геохимия и анализ руд", "Кыргызстандагы аналитикалык лаборатория — геохимия жана кен талдоо", "Analytical laboratory in Kyrgyzstan — geochemistry and ore testing"],
  preparation: ["Пробоподготовка руд, керна и геологических проб", "Кенди, кернди жана геологиялык үлгүлөрдү даярдоо", "Sample preparation for drill core, rock and ore"],
  "precious-metals": ["Анализ руды на золото и серебро — пробирный анализ", "Кендеги алтынды жана күмүштү аныктоо — пробирдик талдоо", "Gold and silver in ore — fire assay and precious metal analysis"],
  "multi-element": ["Многоэлементный анализ руд и геологических проб — ICP-MS и ICP-AES", "Кенди жана геологиялык үлгүлөрдү көп элементтүү талдоо — ICP-MS жана ICP-AES", "Multi-element geochemical analysis by ICP-MS and ICP-AES"],
  metallurgy: ["Металлургические испытания руд — флотация и выщелачивание", "Кенди металлургиялык сыноо — флотация жана эритип бөлүп алуу", "Metallurgical testing of ore — flotation and leaching"],
  environment: ["Экологический анализ воды, почвы и пыли в Кыргызстане", "Кыргызстанда сууну, топуракты жана чаңды экологиялык талдоо", "Environmental testing in Kyrgyzstan — water, soil and dust"],
  inspection: ["Инспекция и отбор проб руды и концентратов", "Кенди жана концентраттарды инспекциялоо жана үлгү алуу", "Ore and concentrate inspection and sampling"]
};
const live = item => !!item && item.enabled !== false && item.status !== "draft";
const text = (value, lang) => typeof value === "string" ? value : value?.[lang] || "";
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const plain = value => String(value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const attr = (node, key) => node.attrs?.find(a => a.name === key)?.value;
function set(node, key, value) {
  const old = node.attrs.find(a => a.name === key);
  if (old) old.value = String(value);
  else node.attrs.push({ name: key, value: String(value) });
}
function children(node, html) {
  node.childNodes = parseFragment(html).childNodes;
  for (const child of node.childNodes) child.parentNode = node;
}
function walk(node, fn) {
  if (node.tagName) fn(node);
  for (const child of node.childNodes || []) walk(child, fn);
}
function remove(node) {
  const siblings = node.parentNode?.childNodes;
  if (siblings && siblings.includes(node)) siblings.splice(siblings.indexOf(node), 1);
}
function webLink(value) {
  if (!value || /[\u0000-\u0020\\]/.test(value) || value.startsWith("//")) return "";
  try {
    const url = new URL(value,origin);
    return ["https:","http:","mailto:","tel:"].includes(url.protocol) ? value : "";
  } catch { return ""; }
}
function menuMarkup(items, lang, extra = "") {
  return items.filter(live).map(item => {
    const href = webLink(item.url), label = text(item.label,lang);
    if (!href || !label) return "";
    return '<a href="' + esc(href.startsWith("#") ? "index.html" + href : href) + '"' + (item.target === "_blank" ? ' target="_blank" rel="noopener noreferrer"' : "") + ">" + esc(label) + "</a>";
  }).join("") + extra;
}
function equipmentMarkup(items, lang, about = false) {
  const stockNames = {
    "Бутылочный агитатор": { kg: "Бөтөлкө аралаштыргычы", en: "Bottle Roller" },
    "Анализаторы LECO": { kg: "LECO анализаторлору", en: "LECO analyzers" },
    "Спектрофотометры": { kg: "Спектрофотометрлер", en: "Spectrophotometers" },
    "Лабораторные весы": { kg: "Лабораториялык таразалар", en: "Laboratory balances" },
    "Электронные весы": { kg: "Электрондук таразалар", en: "Electronic balances" }
  };
  const photoDimensions = {
    "/assets/equipment/bottle-roller.webp": ' width="1448" height="1086"',
    "/assets/source-sael/photos/zetium-minerals.webp": ' width="774" height="1089"',
    "/assets/source-sael/photos/merck-millipore.webp": ' width="1447" height="1087"'
  };
  return items.filter(item => live(item) && (about || item.showOnHome !== false)).map(item => {
    const photo = siteImagePath(item.image);
    const css = (about ? "about-equipment-card" : "equipment-card") + (item.id === "equipment-zetium" ? " equipment-featured" : "");
    const description = esc(text(item.description, lang));
    const credit = text(item.caption, lang);
    const model = stockNames[item.model]?.[lang] || text(item.model, lang);
    const alt = credit && item.id === "equipment-7" ? credit
      : [item.type !== item.model && text(item.type, lang), model].filter(Boolean).join(" · ");
    return '<article class="' + css + '"><div class="equipment-copy">'
      + (item.type && item.type !== item.model ? '<span class="equip-index">' + esc(text(item.type, lang)) + '</span>' : "")
      + '<h3>' + esc(model) + '</h3>'
      + (item.manufacturer && item.type !== item.manufacturer ? '<p>' + esc(stockNames[item.manufacturer]?.[lang] || item.manufacturer) + '</p>' : "")
      + (about ? '<small>' + description + '</small>' : '<div class="equip-rule"></div><span class="equip-purpose">' + description + '</span>')
      + '</div>' + (photo ? '<img class="equipment-photo" src="' + esc(photo) + '" alt="' + esc(alt) + '"'
        + (photoDimensions[photo] || "")
        + ' loading="lazy" decoding="async">' + (credit ? '<span class="equipment-caption">' + esc(credit) + '</span>' : "") : "") + '</article>';
  }).join("");
}
function collectionMarkup(content,lang) {
  return {
    "equipment-grid": equipmentMarkup(content.equipment, lang),
    "certificate-grid": content.documents.filter(i => live(i) && webLink(i.url)).map(i => {
      const title = esc(text(i.title,lang)), url = esc(i.url);
      const image = /\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(i.url) ? '<img src="' + url + '" alt="' + title + '" loading="lazy">' : '<span class="cms-document-icon">PDF</span>';
      return '<a class="certificate-card" href="' + url + '" target="_blank" rel="noopener noreferrer"><span class="certificate-image">' + image + '</span><b>' + title + '</b><span>' + esc(text(i.caption,lang)) + '</span></a>';
    }).join(""),
    "partners-grid": content.partners.filter(live).map(i => {
      const src = webLink(i.logo);
      const body = (src ? '<img src="' + esc(src) + '" alt="" loading="lazy">' : "") + '<span>' + esc(i.name) + '</span>';
      return "<li>" + (webLink(i.url) ? '<a href="' + esc(i.url) + '">' + body + '</a>' : body) + "</li>";
    }).join("")
  };
}
function translatedBlock(block, lang) {
  return [block.text, ...(block.items || [])].every(value => !value || typeof value === "string" || !Object.values(value).some(Boolean) || !!text(value, lang));
}
function available(content, page, lang) {
  if (!live(page) || !text(page.title, lang)) return false;
  if (text(page.description,"ru") && !text(page.description,lang)) return false;
  if (page.kind === "about" && !content.aboutContent?.[lang]?.lead) return false;
  if (!(page.blocks || []).filter(live).every(b => translatedBlock(b, lang))) return false;
  const sections = content.sections.filter(s => live(s) && (s.page === page.id || s.page === page.kind + ":" + (page.serviceId || page.slug)));
  if (!sections.every(s => (s.blocks || []).filter(live).every(b => translatedBlock(b, lang)))) return false;
  if (page.kind !== "service") return true;
  const service = content.services.find(item => item.id === page.serviceId);
  const detail = content.serviceContent?.[page.serviceId];
  return live(service) && !!text(service.name, lang) && !!text(service.desc, lang) && (!detail?.ru?.lead || !!detail[lang]?.lead);
}
function pageFor(content, route) {
  return content.pages.find(page => page.kind === route.kind && (route.kind !== "service" || page.serviceId === route.serviceId) && (route.kind !== "custom" || page.slug === route.slug));
}
function indexable(host, enabled) { return enabled === "true" && /^sael\.kg(?::443)?$/i.test(host || ""); }
function sitemap(content) {
  const urls = content.pages.flatMap(page => routes.languages.filter(lang => available(content, page, lang)).map(lang =>
    "<url><loc>" + esc(origin + routes.address(page, lang)) + "</loc></url>"));
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.join("\n") + "</urlset>";
}
function blockMarkup(blocks, lang) {
  return (blocks || []).filter(live).map(b => {
    const label = esc(plain(text(b.text, lang)));
    if (b.type === "list") return "<ul>" + (b.items || []).map(i => "<li>" + esc(text(i, lang)) + "</li>").join("") + "</ul>";
    if (b.type === "heading") return "<h2>" + label + "</h2>";
    if (b.type === "image") {
      const src = siteImagePath(b.src);
      return src ? '<img loading="lazy" src="' + esc(src) + '" alt="' + esc(text(b.alt, lang)) + '">' : "";
    }
    if (b.type === "button" && /^(?:https?:\/\/|\/(?!\/)|#|[a-z][\w-]*\.html)/i.test(b.url || "")) return '<a href="' + esc(b.url) + '">' + label + "</a>";
    return label ? "<p>" + label + "</p>" : "";
  }).join("");
}
function render(html, content, page, lang, indexed, measurementId, revision) {
  const copy = content.copy[lang] || {};
  const service = page.kind === "service" && content.services.find(s => s.id === page.serviceId);
  const detail = content.serviceContent?.[page.serviceId]?.[lang] || {};
  const key = page.kind === "home" ? "home" : page.serviceId;
  const topic = Object.hasOwn(topics,key) ? topics[key][routes.languages.indexOf(lang)] : "";
  const title = text(page.seoTitle, lang) || (topic || text(page.title, lang)) + " — " + (content.settings.siteName || "SAEL");
  const desc = plain(text(page.seoDescription, lang) || detail.lead || (page.kind === "home" && copy["hero.lead"]) || text(page.description, lang));
  const current = routes.address(page, lang);
  const doc = parse(renderSiteAssets(html, content, origin));
  const nodes = [];
  walk(doc, n => nodes.push(n));
  const byId = id => nodes.find(n => attr(n, "id") === id);
  const fill = (id, markup) => { const n = byId(id); if (n) children(n, markup); };
  const settings = content.settings;
  const lists = page.kind === "home" ? collectionMarkup(content,lang) : {};
  const limsLink = webLink(settings.limsUrl) ? '<a class="mobile-lims-link" href="' + esc(settings.limsUrl) + '" target="_blank" rel="noopener">' + esc(copy["nav.lims"]) + '</a>' : "";
  fill("main-nav",menuMarkup(content.menus.header,lang,limsLink));
  const root = nodes.find(n => n.tagName === "html");
  const head = nodes.find(n => n.tagName === "head");
  const langCode = l => l === "kg" ? "ky" : l;
  set(root, "lang", langCode(lang));
  set(root, "data-site-locale", lang);
  if (Number.isSafeInteger(revision)) set(root,"data-cms-revision",revision);
  set(root, "data-page-kind", page.kind);
  set(root, "data-page-id", page.serviceId || page.slug);
  for (const n of nodes) {
    const key = attr(n, "data-i18n");
    const classes = (attr(n,"class") || "").split(/\s+/);
    for (const c of classes) if (Object.hasOwn(lists,c)) children(n,lists[c]);
    if (classes.includes("footer-links")) children(n,menuMarkup(content.menus.footer,lang));
    if (key && typeof copy[key] === "string") {
      // Only typographic markup from CMS translations is needed in site templates.
      const parts = copy[key].split(/(<\/?(?:em|strong|b|i)>|<br\s*\/?>)/i);
      children(n, parts.map((p, i) => i % 2 ? p : esc(plain(p))).join(" "));
    }
    for (const [marker, attribute] of [["data-i18n-aria","aria-label"],["data-i18n-placeholder","placeholder"],["data-i18n-alt","alt"]]) {
      if (copy[attr(n, marker)]) set(n, attribute, plain(copy[attr(n, marker)]));
    }
    if (key === "contact.address" || key === "contact.hours") children(n, esc(text(settings[key.split(".")[1]],lang)));
    if (n.tagName === "a") {
      const href = attr(n,"href") || "";
      if (/^(tel:|mailto:)/.test(href)) {
        const mail = href.startsWith("mailto:");
        const secondary = !mail && href.endsWith("34251");
        const value = mail ? settings.email : settings[secondary ? "phoneSecondary" : "phone"];
        if (secondary) set(n,"data-cms-secondary","true");
        if (value) { children(n,esc(value)); set(n,"href",mail ? "mailto:" + value : "tel:" + value.replace(/[^\d+]/g,"")); }
        else remove(n);
      }
      const setting = classes.includes("button-lims") ? "limsUrl" : classes.includes("map-link") ? "mapUrl" : key === "media.youtube" ? "videoUrl" : href.endsWith("/cb/pricelist.pdf") ? "pricePdf" : "";
      if (setting) { if (webLink(settings[setting])) set(n,"href",settings[setting]); else remove(n); }
    }
    for (const [c,setting] of [["brand-logo-full","logoFull"],["brand-logo-mark","logoMark"]]) {
      if (classes.includes(c) && webLink(settings[setting])) set(n,"src",settings[setting].replace(/^(\/?assets\/sael-logo-(?:full|mark))\.png$/,"$1.svg"));
    }
    if (n.tagName === "title") children(n, esc(title));
    if (n.tagName === "meta" && ["description", "og:title", "og:description", "og:url", "robots", "twitter:card"].includes(attr(n,"name") || attr(n,"property"))) remove(n);
    if (n.tagName === "link" && attr(n, "rel") === "canonical") remove(n);
  }
  const sections = content.sections.filter(s => s.page === page.id || s.page === page.kind + ":" + (page.serviceId || page.slug));
  const enabled = id => sections.some(s => live(s) && (s.targetId || s.id) === id);
  if (page.kind === "home") {
    const main = byId("main");
    for (const n of [...main.childNodes]) if (n.tagName === "section" && attr(n,"id") && !enabled(attr(n,"id"))) remove(n);
    fill("faq-list",(content.faqs[lang] || []).map(([q,a]) => '<details class="faq-item" name="sael-faq"><summary>' + esc(q) + '</summary><p>' + esc(a) + '</p></details>').join(""));
    fill("process-list",(content.processSteps[lang] || []).map(([title,description],i) => '<div class="process-item"><span>' + String(i+1).padStart(2,"0") + '</span><b>' + esc(title) + '</b><p>' + esc(description) + '</p></div>').join(""));
    fill("client-steps",(content.clientSteps[lang] || []).map((step,i) => '<div class="client-step"><span>' + String(i+1).padStart(2,"0") + '</span><b>' + esc(step) + '</b></div>').join(""));
    fill("price-catalog-count",String(content.priceEntries.filter(live).length));
    fill("service-grid", content.pages.filter(p => p.kind === "service" && available(content, p, lang)).map(p => {
      const s = content.services.find(item => item.id === p.serviceId);
      const photo = webLink(s.photo);
      return '<article class="service-card">' + (photo ? '<div class="service-card-media"><img alt="" loading="lazy" src="' + esc(photo) + '"></div>' : "") + '<h3><a href="' + esc(routes.address(p, lang)) + '">' + esc(text(s.name, lang)) + "</a></h3><p>" + esc(text(s.desc, lang)) + "</p></article>";
    }).join(""));
  } else if (service) {
    fill("detail-title", esc(text(service.name, lang)));
    fill("detail-lead", esc(detail.lead || text(service.desc, lang)));
    const photo = siteImagePath(service.photo);
    if (photo) fill("detail-hero-photo", '<img src="' + esc(photo) + '" alt="' + esc(text(service.name,lang)) + '" fetchpriority="high">');
    const parts = {
      "detail-overview": [detail.overviewTitle, detail.overview || [text(service.desc,lang)]],
      "detail-methods": [detail.methodsTitle || copy["detail.methods"], detail.methods?.flatMap(m => [m.title, m.text]) || [text(service.method,lang)]],
      "detail-samples": [copy["detail.samples"], [...(detail.sampleTags || []), ...(detail.requirements || [text(service.requirements,lang)])]],
      "detail-result": [copy["detail.result"], [detail.result || text(service.result,lang)]],
      "detail-pricing": [copy["serviceUi.priceTitle"], content.priceEntries.filter(i => live(i) && i.category === service.category).slice(0,3).map(i => [i.code, text(i.title,lang), text(i.amountLocalized,lang) || i.amount].join(" · "))],
      "detail-faq": [copy["serviceUi.faqTitle"], (detail.faq || []).flat()]
    };
    fill("detail-content", sections.filter(live).map(s => {
      const id = s.targetId || s.id, part = parts[id];
      if (!part && !s.blocks?.length) return "";
      return '<section class="service-body-section" id="' + esc(id) + '"><div class="wrap"><h2>' + esc(part?.[0] || text(s.title,lang)) + "</h2>" + (part?.[1] || []).filter(Boolean).map(p => "<p>"+esc(p)+"</p>").join("") + blockMarkup(s.blocks,lang) + "</div></section>";
    }).join(""));
    fill("detail-hero-actions", '<a class="button button-primary" href="index.html?service=' + encodeURIComponent(service.id) + '#request">' + esc(copy["nav.cta"]) + "</a>");
  } else if (page.kind === "about") {
    const about = content.aboutContent[lang] || {};
    fill("about-title", esc(about.title || text(page.title, lang)));
    fill("about-lead", esc(about.lead || desc));
    const aboutParts = {
      "company-overview":[about.overviewTitle,about.overview],
      "company-history":[about.historyTitle,about.timeline?.map(row => row.slice(0,2).join(" · "))],
      "company-services":[about.capabilitiesTitle,about.capabilities?.map(row => row.slice(0,2).join(" · "))],
      equipment:[about.equipmentTitle,[about.equipmentIntro]],
      "company-quality":[about.qualityTitle,[about.qualityText,...(about.qualityBullets || [])]],
      "company-next":[about.ctaTitle,[about.ctaText]]
    };
    fill("about-content",sections.filter(live).map(s => {
      const id = s.targetId || s.id, part = aboutParts[id] || [text(s.title,lang),[]];
      const inventory = id === "equipment" ? '<div class="about-equipment-grid">' + equipmentMarkup(content.equipment, lang, true) + '</div>' : "";
      return '<section class="service-body-section" id="' + esc(id) + '"><div class="wrap"><h2>' + esc(part[0]) + '</h2>' + (part[1] || []).filter(Boolean).map(p => "<p>"+esc(p)+"</p>").join("") + inventory + blockMarkup(s.blocks,lang) + '</div></section>';
    }).join(""));
  } else {
    fill("main", '<section class="cms-section"><div class="wrap"><h1>' + esc(text(page.title,lang)) + "</h1><p>" + esc(text(page.description,lang)) + "</p>" + blockMarkup(page.blocks,lang) + sections.filter(live).map(s=>blockMarkup(s.blocks,lang)).join("") + "</div></section>");
  }
  const meta = (name, value, property) => '<meta ' + (property ? "property" : "name") + '="' + name + '" content="' + esc(value) + '">';
  const url = origin + current;
  const org = { "@type":"Organization", "@id":origin+"/#sael", name:content.settings.siteName || "SAEL", url:origin+"/" };
  const schema = { "@context":"https://schema.org", "@graph":[org, page.kind === "service" ? { "@type":"Service", name:text(service.name,lang), description:desc, provider:{"@id":org["@id"]}, url } : { "@type":"WebPage", name:title, description:desc, inLanguage:langCode(lang), url }] };
  const tags = ['<base href="/">', meta("description",desc), meta("og:title",title,true), meta("og:description",desc,true), meta("og:url",url,true), meta("twitter:card","summary"), meta("robots",indexed?"index,follow":"noindex,follow"), '<link rel="canonical" href="' + esc(url) + '">'];
  if (indexed && measurementId) {
    set(root,"data-ga-measurement",measurementId);
    tags.push('<script defer src="/analytics.js"></script>');
  }
  for (const other of routes.languages.filter(l => available(content, page, l))) tags.push('<link rel="alternate" hreflang="' + langCode(other) + '" href="' + esc(origin + routes.address(page,other)) + '">');
  tags.push('<script type="application/ld+json">' + JSON.stringify(schema).replace(/</g,"\\u003c") + '</script>');
  head.childNodes.unshift(...parseFragment(tags.join("\n")).childNodes);
  walk(doc, n => {
    if (n.tagName === "a" && attr(n,"href")) set(n,"href",routes.localLink(attr(n,"href"),lang,current));
    if (attr(n,"data-lang") && !available(content,page,attr(n,"data-lang"))) set(n,"hidden","");
  });
  return serialize(doc);
}
module.exports = { available, pageFor, indexable, sitemap, render, origin };
