/* Public CMS adapter. The existing site remains a usable file-based preview when the API is unavailable. */
(function () {
  "use strict";
  const languages = ["ru", "kg", "en"];
  const state = { content: null, revision: null, bindings: null, loadError: false };
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
  const clone = value => JSON.parse(JSON.stringify(value));
  const localeText = (value, locale) => typeof value === "string" ? value : String(value && value[locale] || "");
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  };
  function safeUrl(value, image) {
    if (typeof value !== "string" || !value.trim() || /[\u0000-\u001f\u007f"'<>`]/.test(value) || /&#(?:x[\da-f]+|\d+);?/i.test(value)) return "";
    try {
      const parsed = new URL(value.trim(), document.baseURI);
      const protocols = image ? ["http:", "https:", "file:"] : ["http:", "https:", "file:", "mailto:", "tel:"];
      if (!protocols.includes(parsed.protocol) || parsed.username || parsed.password) return "";
      if (parsed.protocol === "file:" && location.protocol !== "file:") return "";
      return value.trim();
    } catch { return ""; }
  }
  function richHtml(value) {
    const template = document.createElement("template");
    template.innerHTML = String(value || "");
    const allowed = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "S", "UL", "OL", "LI", "A", "BLOCKQUOTE", "H2", "H3", "H4", "SUP", "SUB", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD"]);
    const forbidden = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "LINK", "META", "BASE"]);
    function walk(parent) {
      for (const child of Array.from(parent.childNodes)) {
        if (child.nodeType === 8) { child.remove(); continue; }
        if (child.nodeType !== 1) continue;
        if (forbidden.has(child.tagName)) { child.remove(); continue; }
        walk(child);
        if (!allowed.has(child.tagName)) { child.replaceWith(...child.childNodes); continue; }
        const href = child.tagName === "A" ? safeUrl(child.getAttribute("href")) : "";
        const blank = child.getAttribute("target") === "_blank";
        for (const attr of Array.from(child.attributes)) child.removeAttribute(attr.name);
        if (href) {
          child.setAttribute("href", href);
          if (blank) { child.target = "_blank"; child.rel = "noopener noreferrer"; }
        }
      }
    }
    walk(template.content);
    return template.innerHTML;
  }
  window.saelCmsSafeHtml = richHtml;
  window.saelCmsSafeUrl = safeUrl;
  function replace(target, value) {
    if (Array.isArray(target) && Array.isArray(value)) target.splice(0, target.length, ...clone(value));
    else if (target && value && typeof target === "object" && typeof value === "object") {
      for (const key of Object.keys(target)) delete target[key];
      Object.assign(target, clone(value));
    }
  }
  function published(item) { return !!item && item.status !== "draft" && item.enabled !== false; }
  function translated(value) {
    const result = {};
    for (const lang of languages) result[lang] = typeof value === "string" ? value : String(value?.[lang] || "");
    return result;
  }
  function servicePages(content, services) {
    const result = {};
    for (const service of services) {
      result[service.id] = {};
      for (const lang of languages) {
        const source = content?.[service.id]?.[lang] || {};
        const page = { lead: service.desc[lang], overviewTitle: service.name[lang], methodsTitle: { ru: "Методы и процедуры", kg: "Методдор жана жол-жоболор", en: "Methods and procedures" }[lang], result: service.result[lang], note: "", ...clone(source) };
        for (const key of ["overview", "sampleTags", "requirements"]) page[key] = Array.isArray(source[key]) ? source[key].map(String) : key === "overview" ? [service.method[lang]] : key === "requirements" ? [service.requirements[lang]] : [];
        page.facts = Array.isArray(source.facts) ? source.facts.filter(Array.isArray).map(item => [String(item[0] || ""), String(item[1] || "")]) : [];
        page.faq = Array.isArray(source.faq) ? source.faq.filter(Array.isArray).map(item => [String(item[0] || ""), String(item[1] || "")]) : [];
        page.methods = Array.isArray(source.methods) ? source.methods.filter(item => item && typeof item === "object").map(item => ({ title: String(item.title || ""), text: String(item.text || "") })) : [];
        result[service.id][lang] = page;
      }
    }
    return result;
  }
  function companyPages(content) {
    const result = {};
    for (const lang of languages) {
      const source = content?.[lang] || {}, page = clone(source);
      for (const key of ["title", "lead", "eyebrow", "overviewTitle", "historyTitle", "capabilitiesTitle", "equipmentTitle", "equipmentIntro", "qualityTitle", "qualityText", "ctaTitle", "ctaText"]) page[key] = String(page[key] || "");
      for (const key of ["overview", "qualityBullets"]) page[key] = Array.isArray(page[key]) ? page[key].map(String) : [];
      for (const key of ["timeline", "capabilities"]) page[key] = Array.isArray(page[key]) ? page[key].filter(Array.isArray).map(item => item.map(String)) : [];
      result[lang] = page;
    }
    return result;
  }
  const httpSite = ["http:", "https:"].includes(location.protocol);
  const snapshotKey = "sael:public-cms:v1";
  let inFlight = null;
  function validSnapshot(result) {
    const content = result?.content;
    return content?.schemaVersion === 1 && Array.isArray(content.pages) && Array.isArray(content.services)
      && Array.isArray(content.priceEntries) && content.copy && Number.isSafeInteger(result.revision);
  }
  function useSnapshot(result) {
    if (state.content && state.revision === result.revision && state.updatedAt === result.updatedAt) return;
    state.content = window.saelCmsContent = result.content;
    state.revision = result.revision;
    state.updatedAt = result.updatedAt;
  }
  async function fetchSnapshot() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch("/api/cms/public", { signal: controller.signal, credentials: "omit", headers: { Accept: "application/json" } });
      if (!response.ok) throw Object.assign(new Error("CMS HTTP error"), { status: response.status });
      const result = await response.json();
      if (!validSnapshot(result)) throw new Error("Invalid public content");
      return result;
    } finally { clearTimeout(timer); }
  }
  function refreshContent() {
    if (inFlight) return inFlight;
    state.loadError = false;
    inFlight = (async function () {
      let result;
      try { result = await fetchSnapshot(); }
      catch (error) {
        if (error.status && error.status < 500 && error.status !== 408 && error.status !== 429) throw error;
        await new Promise(resolve => setTimeout(resolve, 750));
        result = await fetchSnapshot();
      }
      useSnapshot(result);
      // This tab's fallback contains only the public GET response, never form or account data.
      try { sessionStorage.setItem(snapshotKey, JSON.stringify(result)); } catch {}
    })().catch(function () { state.loadError = true; }).finally(function () {
      inFlight = null;
      window.dispatchEvent(new Event("sael:cms-update"));
    });
    return inFlight;
  }
  window.saelCmsReady = (async function () {
    if (!httpSite) return null;
    let timer;
    await Promise.race([refreshContent(), new Promise(resolve => { timer = setTimeout(resolve, 500); })]);
    clearTimeout(timer);
    if (!state.content) {
      try {
        const cached = JSON.parse(sessionStorage.getItem(snapshotKey));
        if (validSnapshot(cached) && cached.revision >= Number(document.documentElement.dataset.cmsRevision || 0)) useSnapshot(cached);
      } catch {}
    }
    return state.content;
  })();
  window.addEventListener("online", function () { if (httpSite && state.loadError) refreshContent(); });
  window.saelCmsApply = function (bindings) {
    state.bindings = bindings;
    const content = state.content;
    if (!content) return false;
    for (const key of ["copy", "categories", "processSteps", "clientSteps", "faqs"]) if (own(content, key)) replace(bindings[key], content[key]);
    if (bindings.copy) {
      for (const lang of languages) {
        const localized = bindings.copy[lang] || (bindings.copy[lang] = {});
        for (const key of Object.keys(localized)) {
          localized[key] = richHtml(localized[key]);
          if (/^(serviceUi|aboutUi)\./.test(key)) { const text = document.createElement("template"); text.innerHTML = localized[key]; localized[key] = text.content.textContent; }
        }
        if (content.settings && own(content.settings.address, lang)) localized["contact.address"] = richHtml(content.settings.address[lang]);
        if (content.settings && own(content.settings.hours, lang)) localized["contact.hours"] = richHtml(content.settings.hours[lang]);
      }
    }
    if (own(content, "services")) {
      const services = content.services.filter(published).map(item => {
        const service = clone(item);
        for (const key of ["name", "desc", "method", "samples", "requirements", "result", "material"]) service[key] = translated(service[key]);
        service.category = String(service.category || "other");
        if (!["sample", "spark", "bars", "flask", "drop", "check"].includes(service.icon)) service.icon = "sample";
        return service;
      });
      replace(bindings.services, services);
      for (const lang of languages) {
        if (bindings.categories && !bindings.categories[lang]) bindings.categories[lang] = {};
        for (const item of services) if (bindings.categories?.[lang] && !own(bindings.categories[lang], item.category)) bindings.categories[lang][item.category] = item.category;
      }
      if (bindings.servicePhotos) {
        for (const item of services) bindings.servicePhotos[item.id] = safeUrl(item.photo, true) || "assets/sael-logo-mark.svg";
      }
    }
    if (own(content, "priceEntries")) replace(bindings.priceEntries, content.priceEntries.filter(published));
    if (content.serviceContent || own(content, "services")) window.saelServiceContent = servicePages(content.serviceContent, bindings.services || []);
    if (content.aboutContent) window.saelAboutContent = companyPages(content.aboutContent);
    if (content.priceTranslations) window.saelPriceTranslations = clone(content.priceTranslations);
    return true;
  };
  function route() {
    const clean = window.saelRoutes?.parse(location.pathname);
    if (clean) return { ...clean, key:clean.kind === "service" ? "service:" + clean.serviceId : clean.kind === "custom" ? "custom:" + clean.slug : clean.kind };
    const name = location.pathname.split("/").pop();
    if (name === "about.html") return { kind: "about", key: "about" };
    if (name === "service.html") { const id = new URLSearchParams(location.search).get("service"); return { kind: "service", key: "service:" + id, serviceId: id }; }
    if (name === "page.html") { const slug = new URLSearchParams(location.search).get("slug"); return { kind: "custom", key: "custom:" + slug, slug }; }
    return { kind: "home", key: "home" };
  }
  function pageFor(current) {
    return (state.content.pages || []).find(page => page.kind === current.kind && (current.kind !== "service" || page.serviceId === current.serviceId) && (current.kind !== "custom" || page.slug === current.slug));
  }
  function closeMenu() {
    if (typeof window.saelCmsSetMenuOpen === "function") window.saelCmsSetMenuOpen(false, false);
    else if (document.querySelector(".main-nav.is-open")) document.querySelector(".menu-toggle")?.click();
  }
  function isAvailableLink(value, locale) {
    if (!safeUrl(value)) return false;
    let url;
    try { url = new URL(value, document.baseURI); } catch { return false; }
    if (url.origin !== location.origin || !["http:", "https:", "file:"].includes(url.protocol)) return true;
    const file = url.pathname.split("/").pop();
    const clean = window.saelRoutes?.parse(url.pathname);
    const kind = clean?.kind || (file === "about.html" ? "about" : file === "service.html" ? "service" : file === "page.html" ? "custom" : file === "index.html" || !file ? "home" : "");
    if (!kind) return true;
    const serviceId = clean?.serviceId || url.searchParams.get("service");
    const selected = pageFor({ kind, serviceId, slug: clean?.slug || url.searchParams.get("slug") });
    if (state.content.pages && (!selected || !published(selected))) return false;
    if (kind === "service" && !(state.content.services || []).some(service => service.id === serviceId && published(service))) return false;
    if (selected && !localeText(selected.title, locale)) return false;
    if (selected && url.hash && Array.isArray(state.content.sections)) {
      const anchors = { request: "contacts", certificates: "quality" };
      const id = url.hash.slice(1), target = kind === "home" && own(anchors,id) ? anchors[id] : id;
      const section = state.content.sections.find(s => s.page === selected.id && (s.targetId || s.id) === target);
      if (section) return published(section);
      const builtins = kind === "home" ? ["hero", "about", "services", "quality", "equipment", "process", "clients", "requirements-band", "price", "faq", "partners", "contacts"]
        : kind === "service" ? ["detail-overview","detail-methods","detail-samples","detail-result","detail-pricing","detail-faq","detail-related","detail-next"]
        : kind === "about" ? ["company-overview","company-history","company-services","equipment","company-quality","company-next"] : [];
      if (builtins.includes(target) || target.startsWith("cms-")) return false;
    }
    return true;
  }
  function makeLink(item, locale, className) {
    const label = localeText(item.label || item.title || item.name, locale);
    let href = safeUrl(item.url);
    if (!label || !href || !isAvailableLink(href, locale)) return null;
    const link = element("a", className, label);
    link.href = href;
    if (item.target === "_blank") { link.target = "_blank"; link.rel = "noopener noreferrer"; }
    link.addEventListener("click", closeMenu);
    return link;
  }
  function renderMenus(locale) {
    const menus = state.content.menus;
    if (!menus) return;
    for (const [key, selector] of [["header", "#main-nav"], ["footer", ".footer-links"]]) {
      if (!Array.isArray(menus[key])) continue;
      const container = document.querySelector(selector);
      if (!container) continue;
      container.replaceChildren();
      for (const item of menus[key].filter(published)) {
        const menuItem = typeof item.url === "string" && item.url.startsWith("#") && route().kind !== "home" ? { ...item, url: "index.html" + item.url } : item;
        const link = makeLink(menuItem, locale);
        if (link) container.append(link);
      }
      if (key === "header" && state.content.settings?.limsUrl) {
        const captions = { ru: "LIMS кабинет ↗", kg: "LIMS кабинети ↗", en: "LIMS portal ↗" };
        const lims = makeLink({ url: state.content.settings.limsUrl, label: captions[locale], target: "_blank" }, locale, "mobile-lims-link");
        if (lims) container.append(lims);
      }
    }
  }
  function blocksNode(blocks, locale) {
    const container = element("div", "cms-blocks");
    for (const block of (blocks || []).filter(published)) {
      const text = localeText(block.text, locale);
      let node;
      if (block.type === "heading") {
        if (!text) continue;
        node = element(block.level === 3 ? "h3" : "h2", "cms-heading", text);
      } else if (block.type === "image") {
        const src = safeUrl(block.src, true);
        if (!src) continue;
        node = element("figure", "cms-image");
        const image = element("img"); image.src = src; image.alt = localeText(block.alt, locale); image.loading = "lazy"; image.decoding = "async";
        node.append(image);
        if (text) node.append(element("figcaption", "", text));
      } else if (block.type === "button") {
        node = makeLink({ label: text, url: block.url }, locale, "button button-primary cms-button");
        if (!node) continue;
      } else if (block.type === "list") {
        node = element("ul", "cms-list");
        for (const value of block.items || []) { const item = localeText(value, locale); if (item) node.append(element("li", "", item)); }
        if (!node.childNodes.length) continue;
      } else if (block.type === "quote") {
        if (!text) continue;
        node = element("blockquote", "cms-quote"); node.innerHTML = richHtml(text);
      } else {
        if (!text) continue;
        node = element("div", "cms-prose"); node.innerHTML = richHtml(text);
      }
      container.append(node);
    }
    return container;
  }
  function renderSections(current, page, locale) {
    const main = document.querySelector("main");
    if (!main) return;
    document.querySelectorAll(".cms-section-extra, .cms-page-extra, .cms-generated-section").forEach(node => node.remove());
    const applicable = (state.content.sections || []).filter(section => section.page === current.key || section.page === page?.id);
    if (!applicable.length && current.kind === "custom") return;
    const host = current.kind === "about" ? document.getElementById("about-content") : current.kind === "service" ? document.getElementById("detail-content") : main;
    if (!host) return;
    const managed = Array.from(host.children).filter(node => node.matches("section") && node.id && !node.classList.contains("cms-unavailable"));
    const tail = managed.length ? Array.from(host.children).find(node => !managed.includes(node) && !node.classList.contains("cms-page-extra")) : null;
    const ordered = [];
    for (const node of managed) node.hidden = !applicable.some(section => (section.targetId || section.id) === node.id && section.enabled !== false);
    for (const section of applicable) {
      const targetId = section.targetId || section.id;
      let node = document.getElementById(targetId);
      if (node && !host.contains(node)) node = null;
      if (section.enabled === false) { if (node) node.hidden = true; continue; }
      if (!node) {
        node = element("section", "cms-section cms-generated-section");
        if (/^[a-zA-Z][a-zA-Z0-9_-]{0,119}$/.test(targetId || "")) node.id = targetId;
        const wrap = element("div", "wrap");
        const title = localeText(section.title, locale); if (title) wrap.append(element("h2", "cms-section-title", title));
        wrap.append(blocksNode(section.blocks, locale)); node.append(wrap);
      } else {
        node.hidden = false;
        if (section.blocks?.length) { const extra = element("div", "wrap cms-section-extra"); extra.append(blocksNode(section.blocks, locale)); node.append(extra); }
      }
      ordered.push(node);
    }
    let next = tail || null;
    for (let i = ordered.length - 1; i >= 0; i--) {
      const node = ordered[i];
      if (node.parentElement !== host || node.nextElementSibling !== next) host.insertBefore(node, next);
      next = node;
    }
    if (page?.blocks?.length && current.kind !== "custom") {
      const extra = element("section", "cms-page-extra cms-section"); const wrap = element("div", "wrap"); wrap.append(blocksNode(page.blocks, locale)); extra.append(wrap); main.append(extra);
    }
  }
  const stockNames = {
    "Бутылочный агитатор": { kg: "Бөтөлкө аралаштыргычы", en: "Bottle Roller" },
    "Анализаторы LECO": { kg: "LECO анализаторлору", en: "LECO analyzers" },
    "Спектрофотометры": { kg: "Спектрофотометрлер", en: "Spectrophotometers" },
    "Лабораторные весы": { kg: "Лабораториялык таразалар", en: "Laboratory balances" },
    "Электронные весы": { kg: "Электрондук таразалар", en: "Electronic balances" }
  };
  const equipmentName = (value, locale) => stockNames[value]?.[locale] || value || "";
  window.saelEquipmentName = equipmentName;
  function renderEquipment(items, locale) {
    for (const container of document.querySelectorAll(".equipment-grid, .about-equipment-grid")) {
      const home = container.classList.contains("equipment-grid");
      const cards = document.createDocumentFragment();
      for (const item of items.filter(item => published(item) && (!home || item.showOnHome !== false))) {
        const featured = item.id === "equipment-zetium";
        const card = element("article", home ? "equipment-card" : "about-equipment-card");
        if (featured) card.classList.add("equipment-featured");
        const copy = element("div", "equipment-copy");
        if (item.type && item.type !== item.model) copy.append(element("span", "equip-index", item.type));
        const name = equipmentName(item.model, locale);
        copy.append(element("h3", "", name));
        if (item.manufacturer && item.type !== item.manufacturer) copy.append(element("p", "", equipmentName(item.manufacturer, locale)));
        if (home) copy.append(element("div", "equip-rule"));
        copy.append(element(home ? "span" : "small", home ? "equip-purpose" : "", localeText(item.description, locale)));
        card.append(copy);
        const src = safeUrl(item.image, true);
        if (src) {
          const image = element("img", "equipment-photo");
          image.alt = [item.type !== item.model && item.type, name].filter(Boolean).join(" · ");
          image.loading = "lazy";
          image.decoding = "async";
          if (src === "assets/source-sael/photos/zetium-minerals.webp") {
            image.width = 774;
            image.height = 1089;
          } else if (src === "assets/source-sael/photos/merck-millipore.webp") {
            image.width = 1447;
            image.height = 1087;
          } else if (src === "assets/equipment/bottle-roller.webp") {
            image.width = 1448;
            image.height = 1086;
          }
          image.src = src;
          card.append(image);
          const credit = localeText(item.caption, locale);
          if (credit) {
            if (item.id === "equipment-7") image.alt = credit;
            card.append(element("span", "equipment-caption", credit));
          }
        }
        cards.append(card);
      }
      container.replaceChildren(cards);
    }
  }
  window.saelRenderEquipment = renderEquipment;
  function renderCollections(locale) {
    const content = state.content;
    if (Array.isArray(content.documents)) document.querySelectorAll(".certificate-grid").forEach(container => {
      container.replaceChildren();
      for (const item of content.documents.filter(published)) {
        const href = safeUrl(item.url); if (!href) continue;
        const card = element("a", "certificate-card"); card.href = href; card.target = "_blank"; card.rel = "noopener noreferrer";
        const media = element("span", "certificate-image");
        if (/\.(png|jpe?g|webp)(?:[?#]|$)/i.test(href)) { const image = element("img"); image.src = href; image.alt = localeText(item.title, locale); image.loading = "lazy"; media.append(image); }
        else media.append(element("span", "cms-document-icon", "PDF"));
        card.append(media, element("b", "", localeText(item.title, locale)), element("span", "", localeText(item.caption, locale))); container.append(card);
      }
    });
    if (Array.isArray(content.partners)) document.querySelectorAll(".partners-grid").forEach(container => {
      container.replaceChildren();
      for (const item of content.partners.filter(published)) {
        const row = element("li"); const logo = safeUrl(item.logo, true); let target = row;
        if (safeUrl(item.url)) { target = element("a"); target.href = safeUrl(item.url); target.target = "_blank"; target.rel = "noopener noreferrer"; row.append(target); }
        if (logo) { const image = element("img"); image.src = logo; image.alt = ""; image.loading = "lazy"; target.append(image); }
        target.append(element("span", "", item.name || "")); container.append(row);
      }
    });
    if (Array.isArray(content.equipment)) renderEquipment(content.equipment, locale);
  }
  function youtubeId(url) {
    try {
      const parsed = new URL(url);
      if (!["https:", "http:"].includes(parsed.protocol)) return "";
      let id = "";
      if (["youtu.be", "www.youtu.be"].includes(parsed.hostname)) id = parsed.pathname.split("/")[1];
      if (["youtube.com", "www.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(parsed.hostname)) id = parsed.searchParams.get("v") || parsed.pathname.split("/").filter(Boolean).pop();
      return /^[a-zA-Z0-9_-]{11}$/.test(id || "") ? id : "";
    } catch { return ""; }
  }
  function renderSettings(locale) {
    const settings = state.content.settings || {};
    const favicon = safeUrl(settings.favicon, true);
    const faviconExtension = favicon.match(/\.(png|jpe?g|webp)$/i)?.[1].toLowerCase();
    if (faviconExtension) {
      const faviconType = faviconExtension === "jpg" ? "image/jpeg" : "image/" + faviconExtension;
      document.querySelectorAll('link[rel="icon"]').forEach(link => {
        link.href = favicon;
        link.type = faviconType;
      });
    }
    for (const [key, variant] of [["logoFull", "full"], ["logoMark", "mark"]]) {
      const src = safeUrl(settings[key], true);
      if (!src) continue;
      const builtIn = new URL("assets/sael-logo-" + variant + ".png", document.baseURI);
      const current = new URL(src, document.baseURI);
      const vector = current.origin === builtIn.origin && current.pathname === builtIn.pathname
        ? builtIn.href.replace(/\.png$/, ".svg")
        : src;
      document.querySelectorAll(".brand-logo-" + variant).forEach(image => { image.src = vector; });
    }
    document.querySelectorAll('a[href^="tel:"]').forEach(link => {
      const secondary = link.dataset.cmsSecondary === "true" || /34251/.test(link.getAttribute("href"));
      link.dataset.cmsSecondary = String(secondary); const value = secondary ? settings.phoneSecondary : settings.phone;
      if (value === undefined) return;
      link.hidden = !value; link.textContent = value || ""; link.href = "tel:" + String(value || "").replace(/[^+0-9]/g, "");
    });
    if (own(settings, "email")) document.querySelectorAll('a[href^="mailto:"]').forEach(link => { link.textContent = settings.email; link.href = "mailto:" + String(settings.email).replace(/[\r\n?]/g, ""); link.hidden = !settings.email; });
    if (own(settings, "limsUrl")) document.querySelectorAll(".button-lims, .mobile-lims-link").forEach(link => { const href = safeUrl(settings.limsUrl); link.hidden = !href; if (href) link.href = href; });
    if (own(settings, "pricePdf")) document.querySelectorAll(".price-controls a[target]").forEach(link => { const href = safeUrl(settings.pricePdf); link.hidden = !href; if (href) link.href = href; });
    if (own(settings, "mapUrl")) document.querySelectorAll(".map-link").forEach(link => { const href = safeUrl(settings.mapUrl); link.hidden = !href; if (href) link.href = href; });
    if (own(settings, "videoUrl")) {
      document.querySelectorAll('a[href*="youtube.com/watch"], a[data-i18n="media.youtube"]').forEach(link => { const href = safeUrl(settings.videoUrl); link.hidden = !href; if (href) link.href = href; });
      const button = document.querySelector(".hero-video-open");
      if (button && !button.dataset.cmsBound) {
        button.dataset.cmsBound = "true";
        button.addEventListener("click", function (event) {
          event.preventDefault(); event.stopImmediatePropagation();
          const id = youtubeId(state.content.settings.videoUrl); if (!id) return;
          const dialog = document.getElementById("sael-video-dialog"), host = document.getElementById("sael-video-host"), shell = document.getElementById("sael-video-shell");
          if (!dialog || !host) return;
          const frame = element("iframe"); frame.src = "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&rel=0"; frame.title = localeText(state.content.copy?.[locale]?.["media.title"] || "SAEL", locale); frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture"; frame.allowFullscreen = true; frame.referrerPolicy = "strict-origin-when-cross-origin";
          host.replaceChildren(frame); if (!dialog.open) dialog.showModal(); document.body.classList.add("video-open");
          if (shell?.requestFullscreen) { try { Promise.resolve(shell.requestFullscreen()).catch(function () {}); } catch {} }
        }, true);
      }
      if (button) { button.disabled = !youtubeId(settings.videoUrl); button.setAttribute("aria-disabled", String(button.disabled)); }
    }
    for (const item of state.content.images || []) {
      const src = safeUrl(item.src, true); if (!src || typeof item.selector !== "string") continue;
      let images; try { images = document.querySelectorAll(item.selector); } catch { continue; }
      images.forEach(image => { if (image.tagName !== "IMG") return; image.src = src; image.alt = localeText(item.alt, locale); });
    }
  }
  const loadingText = {
    ru: ["Загружаем страницу…", "Получаем опубликованный материал из каталога SAEL.", "Не удалось загрузить эту страницу", "Можно повторить загрузку или перейти на главную.", "Повторить", "Материалы временно не обновляются. Условия заказа можно уточнить в SAEL."],
    kg: ["Барак жүктөлүүдө…", "SAEL каталогунан жарыяланган материал жүктөлүүдө.", "Бул барак жүктөлгөн жок", "Кайра аракет кылыңыз же башкы бетке өтүңүз.", "Кайра аракет кылуу", "Материалдар азырынча жаңыртылган жок. Буйрутманын шарттарын SAELден тактаңыз."],
    en: ["Loading this page…", "Retrieving the published information from SAEL.", "This page could not be loaded", "Try loading it again or return to the home page.", "Try again", "Updates are temporarily unavailable. Contact SAEL to confirm your order requirements."]
  };
  function retryButton(locale) {
    const button = element("button", "button button-ghost", loadingText[locale][4]);
    button.type = "button";
    button.addEventListener("click", () => { button.disabled = true; refreshContent(); });
    return button;
  }
  function availabilityNote(locale, show) {
    let note = document.getElementById("cms-update-note");
    if (!show) { note?.remove(); return; }
    if (!note) {
      note = element("aside", "wrap cms-update-note");
      note.id = "cms-update-note";
      document.querySelector("footer")?.before(note);
    }
    note.replaceChildren(element("span", "", loadingText[locale][5]), retryButton(locale));
  }
  function unavailable(locale, untranslated, awaitingContent = false) {
    const messages = {
      ru: [untranslated ? "Страница пока не переведена" : "Страница не найдена", untranslated ? "Выберите другой язык или свяжитесь с лабораторией." : "Возможно, страница была перемещена или снята с публикации.", "На главную"],
      kg: [untranslated ? "Барак азырынча которула элек" : "Барак табылган жок", untranslated ? "Башка тилди тандаңыз же лаборатория менен байланышыңыз." : "Барак жылдырылган же жарыялоодон алынган болушу мүмкүн.", "Башкы бет"],
      en: [untranslated ? "This page has not been translated yet" : "Page not found", untranslated ? "Choose another language or contact the laboratory." : "The page may have moved or is no longer published.", "Home"]
    }[locale];
    let label = untranslated ? "TRANSLATION" : "404";
    if (awaitingContent) {
      const text = loadingText[locale];
      messages[0] = text[state.loadError ? 2 : 0];
      messages[1] = text[state.loadError ? 3 : 1];
      label = "";
    }
    const main = document.querySelector("main"); if (!main) return;
    main.dataset.cmsUnavailable = "true";
    let notice = main.querySelector(".cms-unavailable"); if (!notice) { notice = element("section", "cms-unavailable cms-section"); main.prepend(notice); }
    notice.replaceChildren(); const wrap = element("div", "wrap"); const link = element("a", "button button-primary", messages[2]); link.href = "index.html";
    wrap.append(element("p", "eyebrow", label ? "SAEL / " + label : "SAEL"), element("h1", "", messages[0]), element("p", "cms-page-lead", messages[1]));
    if (awaitingContent && state.loadError) wrap.append(retryButton(locale));
    wrap.append(link); notice.append(wrap);
    document.title = messages[0] + " — " + (state.content?.settings?.siteName || "SAEL");
  }
  function renderPage(current, page, locale) {
    const main = document.querySelector("main"); if (!main) return;
    delete main.dataset.cmsUnavailable;
    main.querySelector(".cms-unavailable")?.remove();
    if (current.kind === "custom") {
      main.replaceChildren(); main.classList.add("cms-custom-page");
      const hero = element("section", "cms-page-hero"); const wrap = element("div", "wrap");
      const crumb = element("a", "cms-breadcrumb", { ru: "Главная", kg: "Башкы бет", en: "Home" }[locale]); crumb.href = "index.html";
      wrap.append(crumb, element("p", "eyebrow", state.content.settings?.siteName || "SAEL"), element("h1", "", localeText(page.title, locale)));
      const lead = localeText(page.description, locale); if (lead) wrap.append(element("p", "cms-page-lead", lead));
      hero.append(wrap); main.append(hero);
      const body = element("section", "cms-section"); const bodyWrap = element("div", "wrap"); bodyWrap.append(blocksNode(page.blocks, locale)); body.append(bodyWrap); main.append(body);
    }
    if (document.documentElement.dataset.siteLocale === locale) return;
    const title = localeText(page.seoTitle || page.title, locale), description = localeText(page.seoDescription || page.description, locale);
    if (title) document.title = title + " — " + (state.content.settings?.siteName || "SAEL");
    if (description) document.querySelector('meta[name="description"]')?.setAttribute("content", description);
    document.querySelector('meta[property="og:title"]')?.setAttribute("content", document.title);
    document.querySelector('meta[property="og:description"]')?.setAttribute("content", description || document.querySelector('meta[name="description"]')?.content || "");
  }
  window.saelCmsRender = function (value) {
    const locale = languages.includes(value) ? value : "ru";
    const current = route();
    const needsSnapshot = current.kind === "custom" || httpSite && current.kind === "service";
    availabilityNote(locale, state.loadError && (!!state.content || !needsSnapshot || !!document.documentElement.dataset.siteLocale));
    if (!state.content) {
      if (needsSnapshot && !document.documentElement.dataset.siteLocale) unavailable(locale, false, httpSite);
      return;
    }
    const page = pageFor(current);
    renderMenus(locale); renderSettings(locale); renderCollections(locale);
    const missingService = current.kind === "service" && !(state.content.services || []).some(service => service.id === current.serviceId && published(service));
    if (missingService || Array.isArray(state.content.pages) && (!page || !published(page))) { unavailable(locale, false); return; }
    if (page && !localeText(page.title, locale)) { unavailable(locale, true); return; }
    if (page) renderPage(current, page, locale);
    renderSections(current, page, locale);
    document.querySelectorAll('a[href]').forEach(link => {
      if (link.closest(".cms-unavailable")) return;
      if (!isAvailableLink(link.getAttribute("href"), locale)) { link.hidden = true; link.dataset.cmsUnavailableLink = "true"; }
      else if (link.dataset.cmsUnavailableLink) { link.hidden = false; delete link.dataset.cmsUnavailableLink; }
    });
    window.dispatchEvent(new CustomEvent("sael:cms-rendered", { detail: { locale, revision: state.revision } }));
  };
})();
