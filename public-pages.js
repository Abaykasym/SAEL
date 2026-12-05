"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const routes = require("./site-routes");
const seo = require("./site-seo");
const { legacyRedirect } = require("./legacy-urls");
const files = { home:"index.html", about:"about.html", service:"service.html", custom:"page.html" };
function createPublicPages(templateRoot, readSnapshot) {
  let currentState;
  const cache = new Map();
  const templates = new Map();
  function send(req, res, status, type, body) {
    const data = Buffer.isBuffer(body) ? body : Buffer.from(body);
    res.writeHead(status, { "Content-Type":type + "; charset=utf-8", "Content-Length":data.length, "Cache-Control":res.getHeader("Cache-Control") || (status === 200 ? "no-cache" : "no-store") });
    res.end(req.method === "HEAD" ? undefined : data);
  }
  function notice(req,res,status,lang) {
    const messages = {
      ru:["Страница не найдена", "Материалы сайта временно не обновляются", "Связаться с SAEL", "На главную"],
      kg:["Барак табылган жок", "Сайттын материалдары убактылуу жаңыртылбай жатат", "SAEL менен байланышуу", "Башкы бет"],
      en:["Page not found", "Site content is temporarily unavailable", "Contact SAEL", "Home"]
    }[lang];
    res.setHeader("X-Robots-Tag","noindex");
    if (status === 503) res.setHeader("Retry-After","60");
    const title = messages[status === 404 ? 0 : 1];
    send(req,res,status,"text/html",'<!doctype html><html lang="' + (lang === "kg" ? "ky" : lang) + '"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + ' — SAEL</title><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/assistant.css?v=staff-presence-1"><script defer src="/assistant-client.js?v=staff-presence-1"></script><main class="wrap"><h1>' + title + '</h1><p><a href="/' + lang + '/">' + messages[3] + '</a></p><p>' + messages[2] + ' · <a href="tel:+996313331925">+996 3133 31925</a></p></main></html>');
  }
  return async function handle(req,res,url) {
    const pathname = url.pathname;
    const special = pathname === "/robots.txt" || pathname === "/sitemap.xml";
    const clean = routes.parse(pathname);
    const old = routes.legacy(url);
    if (!special && !clean && !old && !/^\/(?:ru|en|kg)(?:\/|$)/.test(pathname)) return false;
    if (!["HEAD","GET"].includes(req.method)) { res.setHeader("Allow","GET, HEAD"); send(req,res,405,"text/plain","Method not allowed"); return true; }
    const indexed = seo.indexable(req.headers.host, process.env.SITE_INDEXING);
    if (!indexed) res.setHeader("X-Robots-Tag","noindex, follow");
    const moved = legacyRedirect(url);
    if (moved) { res.writeHead(301,{ Location:moved, "Cache-Control":"no-cache" }); res.end(); return true; }
    if (pathname === "/robots.txt") {
      send(req,res,200,"text/plain","User-agent: *\nDisallow: /api/\nDisallow: /admin/\nDisallow: /support\n" + (indexed ? "Sitemap: " + seo.origin + "/sitemap.xml\n" : "")); return true;
    }
    const route = clean || old;
    const lang = clean?.lang || "ru";
    const canonical = route && routes.address(route,lang);
    const cacheKey = indexed + ":" + canonical;
    let state;
    try { state = await readSnapshot(); }
    catch (error) {
      console.error("public_content_read_failed", error.code || error.name);
      const fallback = route && cache.get(cacheKey);
      if (fallback) { res.setHeader("Cache-Control","no-store"); send(req,res,200,"text/html",fallback); }
      else notice(req,res,503,lang);
      return true;
    }
    if (currentState !== state) { cache.clear(); currentState = state; }
    if (pathname === "/sitemap.xml") { send(req,res,200,"application/xml",seo.sitemap(state.content)); return true; }
    const page = route && seo.pageFor(state.content,route);
    if (!seo.available(state.content,page,lang)) { notice(req,res,404,lang); return true; }
    if (pathname !== canonical && pathname !== "/") {
      const params = new URLSearchParams(url.search);
      if (old?.kind === "service") params.delete("service");
      if (old?.kind === "custom") params.delete("slug");
      res.writeHead(301,{ Location:canonical + (params.size ? "?" + params : ""), "Cache-Control":"no-cache" }); res.end(); return true;
    }
    const measurement = indexed && /^G-[A-Z0-9]{4,20}$/.test(process.env.GA4_MEASUREMENT_ID || "") ? process.env.GA4_MEASUREMENT_ID : "";
    if (measurement) {
      const policy = res.getHeader("Content-Security-Policy");
      if (policy) res.setHeader("Content-Security-Policy",policy.replace("script-src 'self'","script-src 'self' https://www.googletagmanager.com").replace("connect-src 'self'","connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com"));
    }
    let payload = cache.get(cacheKey);
    if (!payload) {
      const filename = files[page.kind];
      if (!templates.has(filename)) templates.set(filename,await fs.readFile(path.join(templateRoot,filename),"utf8"));
      payload = Buffer.from(seo.render(templates.get(filename),state.content,page,lang,indexed,measurement,state.revision));
      if (cache.size >= 64) cache.delete(cache.keys().next().value);
      cache.set(cacheKey,payload);
    }
    send(req,res,200,"text/html",payload);
    return true;
  };
}
module.exports = { createPublicPages };
