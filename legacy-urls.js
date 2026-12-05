"use strict";

// The former site's RU and EN menus linked to a dedicated contact page.
// Home, about and all six service pages retain their original addresses.
function legacyRedirect(url) {
  const contacts = /^\/(ru|en)\/contacts\/?$/.exec(url.pathname);
  if (!contacts) return null;
  return "/" + contacts[1] + "/" + url.search + "#contacts";
}

module.exports = { legacyRedirect };
