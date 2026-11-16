import assert from "node:assert/strict";
import test from "node:test";
import { getCachedOcr, setCachedOcr, clearOcrCache } from "./ocrCache.js";

const MODEL_A = "nvidia/nemotron-ocr-v2";
const MODEL_B = "meta/llama-3.2-90b-vision-instruct";

test("same model and same image -> cache hit", () => {
  clearOcrCache();
  setCachedOcr(MODEL_A, "data:image/png;base64,AAAA", "texto");
  assert.equal(getCachedOcr(MODEL_A, "data:image/png;base64,AAAA"), "texto");
});

test("same image with a different model -> cache miss", () => {
  clearOcrCache();
  setCachedOcr(MODEL_A, "data:image/png;base64,AAAA", "texto");
  assert.equal(getCachedOcr(MODEL_B, "data:image/png;base64,AAAA"), null);
});

test("images sharing a long prefix do not collide", () => {
  clearOcrCache();
  const prefix = "A".repeat(2 * 1024 * 1024);
  setCachedOcr(MODEL_A, prefix + "1", "primera");
  assert.equal(getCachedOcr(MODEL_A, prefix + "2"), null);
  assert.equal(getCachedOcr(MODEL_A, prefix + "1"), "primera");
});
