import assert from "node:assert/strict";
import { test } from "node:test";
import { tableSpec } from "../src/lib/allowlist.ts";
import { paymentStatus, trackingUrl } from "../src/lib/labels.ts";
import { parseBool, parseDate, parseLinks, parseNumber, parseText, parseTexts, project } from "../src/sync/normalize.ts";

test("value parsers accept SmartSuite shapes", () => {
  assert.equal(parseText({ value: "backlog", updated_on: "2026-01-01" }), "backlog");
  assert.equal(parseText("null"), null);
  assert.equal(parseText("  "), null);
  assert.deepEqual(parseTexts(["1Z1", "", "null", "1Z2"]), ["1Z1", "1Z2"]);
  assert.deepEqual(parseTexts([[{ value: "complete" }]]), ["complete"]);
  assert.deepEqual(parseLinks(["6af332364cbacca9b5d0cd1d"]), ["6af332364cbacca9b5d0cd1d"]);
  assert.deepEqual(parseLinks([{ id: "6af332364cbacca9b5d0cd1d", title: "x" }]), ["6af332364cbacca9b5d0cd1d"]);
  assert.equal(parseLinks([]), null);
  assert.equal(parseNumber("1,234.50"), 1234.5);
  assert.equal(parseNumber({ value: 3 }), 3);
  assert.equal(parseNumber("abc"), null);
  assert.equal(parseDate({ date: "2026-11-10T00:00:00Z", include_time: false }), "2026-11-10");
  assert.equal(parseDate("2026-11-23"), "2026-11-23");
  assert.equal(parseDate(""), null);
  assert.equal(parseBool(true), true);
  assert.equal(parseBool(""), false);
  assert.equal(parseBool("Yes"), true);
});

test("project() reads only allow-listed keys", () => {
  const raw = {
    id: "6af332364cbacca9b5d0cd1d",
    last_updated: { on: "2026-12-07T16:50:12Z", by: "x" },
    title: "437-R72076",
    s785686927: ["6a6aacd9f20790d5b6a4c191"],
    sdaee4b6d7: "68.22",
    seb6502a07: [{ value: "complete" }],
    strknums: ["1Z2172200372935195"],
    s64fce1a82: "4111 1111 1111 1111 12/29 123",
    s2a8cc793d: "DOE, JOHN Q",
    s65b776d6a: [{ handle: "abc" }],
  };
  const p = project(tableSpec("orders"), raw)!;
  assert.equal(p.id, raw.id);
  assert.equal(p.row.po_number, "437-R72076");
  assert.equal(p.row.account_id, "6a6aacd9f20790d5b6a4c191");
  assert.equal(p.row.total, 68.22);
  assert.deepEqual(p.row.payment_statuses, ["complete"]);
  const dump = JSON.stringify(p);
  assert.ok(!dump.includes("4111"), "card number leaked");
  assert.ok(!dump.includes("DOE"), "ship-to name leaked");
  assert.ok(!dump.includes("abc"), "attachment leaked");
});

test("project() rejects records without a sane id", () => {
  assert.equal(project(tableSpec("orders"), { title: "x" }), null);
  assert.equal(project(tableSpec("orders"), { id: "../../etc" }), null);
  assert.equal(project(tableSpec("orders"), null), null);
});

test("payment status rolls up multiple invoices", () => {
  assert.equal(paymentStatus(["complete"], true).label, "Paid");
  assert.equal(paymentStatus(["complete", "x15cS"], true).label, "Paid");
  assert.equal(paymentStatus(["complete", "backlog"], true).label, "Open");
  assert.equal(paymentStatus(["NAEkp"], true).label, "Invoice sent");
  assert.equal(paymentStatus(null, false).label, "Not invoiced yet");
  assert.equal(paymentStatus(["x15cS"], true).label, "Invoiced");
});

test("tracking links", () => {
  assert.match(trackingUrl("1Z2172200372935195")!, /^https:\/\/www\.ups\.com\/track\?tracknum=1Z/);
  assert.match(trackingUrl("777700000000", "fedex")!, /fedex\.com/);
  assert.equal(trackingUrl("<script>"), null);
  assert.equal(trackingUrl("12345678901"), null);
});
