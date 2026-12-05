"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { legacyRedirect } = require("../legacy-urls");
const { address, parse } = require("../site-routes");

test("old contact pages lead to contacts in their original language with campaign parameters intact", () => {
  const resolve = path => legacyRedirect(new URL(path, "https://sael.kg"));
  assert.equal(resolve("/ru/contacts/"), "/ru/#contacts");
  assert.equal(resolve("/en/contacts?utm_source=directory&utm_term=a%2Fb"), "/en/?utm_source=directory&utm_term=a%2Fb#contacts");
  for (const path of ["/", "/cb", "/cb/pricelistRu.pdf", "/kg/contacts/", "/ru/contacts/document", "/ru/contacts.pdf", "/ru/unknown/", "/en/about/"]) {
    assert.equal(resolve(path), null);
  }
  for (const lang of ["ru", "en"]) {
    const paths = ["/", "/about/", ...["sample-preparation", "precious-metals", "multi-element", "metallurgy", "environment", "inspection"].map(slug => "/services/" + slug + "/")];
    for (const old of paths) {
      const original = "/" + lang + old;
      assert.equal(resolve(original), null);
      assert.equal(address(parse(original), lang), original);
    }
  }
});
