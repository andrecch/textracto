import { describe, it, expect } from "vitest";
import { getOcrTimeoutMs, OCR_MODELS, DEFAULT_OCR_TIMEOUT_MS } from "./ocrModels";

describe("getOcrTimeoutMs", () => {
  it("Nemotron OCR v2 (CV, single pass) keeps 60 s", () => {
    expect(getOcrTimeoutMs("nvidia/nemotron-ocr-v2")).toBe(60000);
  });

  it("Llama 3.2 90B Vision (chat VLM, slow) gets 120 s", () => {
    expect(getOcrTimeoutMs("meta/llama-3.2-90b-vision-instruct")).toBe(120000);
  });

  it("Nemotron Parse gets 120 s (up to 9000 generated tokens)", () => {
    expect(getOcrTimeoutMs("nvidia/nemotron-parse")).toBe(120000);
  });

  it("unknown model falls back to the default timeout", () => {
    expect(getOcrTimeoutMs("unknown/model")).toBe(DEFAULT_OCR_TIMEOUT_MS);
  });

  it("every listed model declares a positive timeout", () => {
    for (const model of OCR_MODELS) {
      expect(model.timeoutMs).toBeGreaterThan(0);
    }
  });
});