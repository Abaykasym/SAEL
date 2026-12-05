/* The HTTP site and the navigation generated in the browser use the same addresses. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.saelRoutes = factory();
})(typeof window === "undefined" ? null : window, function () {
  "use strict";
  const languages = ["ru", "kg", "en"];
  function address(page, lang) {
    const prefix = "/" + lang + "/";
    if (page.kind === "home") return prefix;
    if (page.kind === "about") return prefix + "about/";
    if (page.kind === "service") return prefix + "services/" + encodeURIComponent(page.serviceId === "preparation" ? "sample-preparation" : page.serviceId) + "/";
    return prefix + "pages/" + encodeURIComponent(page.slug) + "/";
  }
  function parse(path) {
    const match = /^\/(ru|kg|en)(?:\/(about|services|pages)(?:\/([^/]+))?)?\/?$/.exec(path);
    if (!match) return null;
    const [, lang, group, slug] = match;
    if (!group) return { lang, kind: "home" };
    if (group === "about") return slug ? null : { lang, kind: "about" };
    if (!slug) return null;
    let id;
    try { id = decodeURIComponent(slug); } catch { return null; }
    return group === "services" ? { lang, kind: "service", serviceId: id === "sample-preparation" ? "preparation" : id } : { lang, kind: "custom", slug: id };
  }
  function legacy(url) {
    if (["/", "/index.html"].includes(url.pathname)) return { kind: "home" };
    if (url.pathname === "/about.html") return { kind: "about" };
    if (url.pathname === "/service.html") return { kind: "service", serviceId: url.searchParams.get("service") || "" };
    if (url.pathname === "/page.html") return { kind: "custom", slug: url.searchParams.get("slug") || "" };
    return null;
  }
  function localLink(href, lang, current) {
    if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return href;
    if (href.startsWith("#")) return current + href;
    const url = new URL(href, "https://sael.kg/");
    const page = legacy(url);
    if (!page) return href;
    if (page.kind === "service") url.searchParams.delete("service");
    if (page.kind === "custom") url.searchParams.delete("slug");
    return address(page, lang) + url.search + url.hash;
  }
  return { languages, address, parse, legacy, localLink };
});
