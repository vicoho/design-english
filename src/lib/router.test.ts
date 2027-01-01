import assert from "node:assert/strict";
import { test } from "node:test";
import { href, parse } from "./router";

test("parse decodes valid percent-encoded word ids", () => {
  assert.deepEqual(parse("#/w/hello%20world"), {
    route: { page: "atlas" },
    word: "hello world",
  });
});

test("parse does not throw on malformed percent-encoding in #/w/:id", () => {
  assert.doesNotThrow(() => parse("#/w/%E0%A4%A"));
  assert.deepEqual(parse("#/w/%E0%A4%A"), {
    route: { page: "atlas" },
    word: "%E0%A4%A",
  });
  assert.deepEqual(parse("#/w/100%"), {
    route: { page: "atlas" },
    word: "100%",
  });
});

test("parse and href round-trip atlas topic filter and word query", () => {
  const h = href({ page: "atlas", topic: "city", q: "gap" }, "w-gap");
  assert.deepEqual(parse(h), {
    route: { page: "atlas", topic: "city", q: "gap" },
    word: "w-gap",
  });
});

test("removed routes fall back to today", () => {
  assert.deepEqual(parse("#/about"), { route: { page: "today" }, word: null });
  assert.deepEqual(parse("#/practice"), { route: { page: "today" }, word: null });
});
