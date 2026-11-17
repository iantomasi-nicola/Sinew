import assert from "node:assert/strict";
import { test } from "node:test";
import { median, medianScore } from "./median.ts";

test("median of an odd count is the middle value, whatever the order", () => {
  assert.equal(median([0.9, 0.62, 0.71]), 0.71);
});

test("median of an even count is the mean of the two middle values", () => {
  assert.equal(median([1, 2, 3, 10]), 2.5);
});

test("one outlier run does not move the median", () => {
  assert.equal(median([0.88, 0.87, 0.3, 0.89, 0.86]), 0.87);
});

test("an empty list is an error", () => {
  assert.throws(() => median([]));
});

test("runs without a score count against the result", () => {
  assert.ok(Math.abs((medianScore([0.9, null, 0.8]) ?? 0) - 0.85) < 1e-9);
  assert.equal(medianScore([0.9, null, null]), null);
  assert.equal(medianScore([null, null]), null);
});
