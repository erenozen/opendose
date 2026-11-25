import { test } from "node:test";
import assert from "node:assert/strict";
import { weightingAdvice } from "../weightingAdvice.ts";

const say = (weighting: string, direction: string, appropriate = false) =>
  weightingAdvice({ weighting, direction, appropriate });

test("weighting advice: more when scatter grows, less when it shrinks", () => {
  assert.equal(say("1/Y2", "rises", true), "weighting looks appropriate");
  assert.match(say("none", "rises"), /weight more \(e\.g\. 1\/Y², relative\)/);
  assert.match(say("1/Y", "rises"), /weight more \(e\.g\. 1\/Y²\)/);
  assert.match(say("1/Y^1.5", "falls"), /weight less \(e\.g\. 1\/Y\)/);
  assert.match(say("1/Y", "falls"), /weight less \(e\.g\. no weighting\)/);
  assert.match(say("1/X", "rises"), /weight more \(e\.g\. 1\/Y²\)/);
});

test("weighting advice never names the weighting already in use", () => {
  assert.match(say("1/Y2", "rises"), /K above 2\)/);
  assert.match(say("1/Y^3", "rises"), /K above 3\)/);
  assert.match(say("none", "falls"), /would not help; with replicates, try 1\/SD²/);
});
