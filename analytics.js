/* Enabled only on the final domain when configured and the visitor opts in. */
(function () {
  "use strict";
  const root = document.documentElement;
  const id = root.dataset.gaMeasurement;
  if (location.hostname !== "sael.kg" || !/^G-[A-Z0-9]{4,20}$/.test(id || "")) return;
  const footer = document.querySelector(".footer-bottom");
  if (!footer) return;
  const labels = {
    ru:["Разрешить статистику посещений", "Отключить статистику посещений", "Разрешить SAEL использовать Google Analytics для статистики посещений и заявок? Вы можете изменить выбор внизу страницы."],
    kg:["Кирүүлөрдүн статистикасына уруксат берүү", "Кирүүлөрдүн статистикасын өчүрүү", "SAEL сайтына кирүүлөрдү жана өтүнмөлөрдү Google Analytics аркылуу эсептөөгө уруксат бересизби? Тандоону барактын аягында өзгөртө аласыз."],
    en:["Allow website analytics", "Turn off website analytics", "Allow SAEL to use Google Analytics to measure visits and quotation requests? You can change this choice in the footer."]
  }[root.dataset.siteLocale];
  let active = false, loaded = false, started = false;
  const key = "sael:analytics-consent";
  const button = document.createElement("button");
  button.type = "button"; button.className = "text-link"; footer.append(button);
  const tag = function () { window.dataLayer.push(arguments); };
  function track(event, fields) {
    if (active) tag("event",event,{ ...fields, page_location:location.origin + location.pathname, page_referrer:"" });
  }
  function activate() {
    active = true;
    window["ga-disable-" + id] = false;
    window.dataLayer = window.dataLayer || [];
    if (!loaded) tag("consent","default",{ analytics_storage:"denied", ad_storage:"denied", ad_user_data:"denied", ad_personalization:"denied" });
    tag("consent","update",{ analytics_storage:"granted", ad_storage:"denied", ad_user_data:"denied", ad_personalization:"denied" });
    if (!loaded) {
      loaded = true;
      tag("js",new Date());
      tag("config",id,{ send_page_view:false, cookie_domain:"none", allow_google_signals:false, allow_ad_personalization_signals:false, page_location:location.origin + location.pathname, page_referrer:"" });
      const script = document.createElement("script");
      script.async = true; script.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
      document.head.append(script);
    }
    track("page_view");
    if (root.dataset.pageKind === "service") track("view_service",{service_id:root.dataset.pageId});
  }
  function deactivate() {
    active = false;
    window["ga-disable-" + id] = true;
    if (loaded) tag("consent","update",{ analytics_storage:"denied" });
    for (const cookie of ["_ga","_ga_" + id.slice(2)]) document.cookie = cookie + "=; Max-Age=0; Path=/; Secure; SameSite=Lax";
  }
  function label() { button.textContent = labels[active ? 1 : 0]; button.setAttribute("aria-pressed",String(active)); }
  try { if (localStorage.getItem(key) === "yes") activate(); } catch {}
  label();
  button.addEventListener("click",() => {
    if (active) deactivate();
    else if (window.confirm(labels[2])) activate();
    try { localStorage.setItem(key,active ? "yes" : "no"); } catch {}
    label();
  });
  document.addEventListener("click",event => {
    const link = event.target.closest("a[href]");
    if (!active || !link) return;
    if (link.protocol === "tel:") track("click_phone");
    else if (link.protocol === "mailto:") track("click_email");
    else if (link.closest(".price-controls") && link.target === "_blank") track("download_pricelist");
    else if (link.closest(".certificate-card")) track("download_certificate");
    else if (link.hash === "#request") track("request_analysis");
  });
  document.addEventListener("input",event => {
    if (active && !started && event.target.closest("#request-form")) { started = true; track("form_start"); }
  });
  window.addEventListener("sael:quote-accepted",() => {
    track("form_submit"); track("generate_lead"); started = false;
  });
})();
