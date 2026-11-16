import { describe, it, expect, beforeEach } from "vitest";
import { migrateSettings, consumeModelFallbackNotice } from "./settingsStore";
import { DEFAULT_OCR_MODEL } from "@/config/ocrModels";

describe("migrateSettings (v3 model fallback)", () => {
  beforeEach(() => {
    consumeModelFallbackNotice();
  });

  it("retired model (Llama 3.2 11B) falls back to default and sets a notice", () => {
    const result = migrateSettings({
      settings: { ocrModel: "meta/llama-3.2-11b-vision-instruct", language: "en" },
    });
    expect(result.settings.ocrModel).toBe(DEFAULT_OCR_MODEL);
    expect(result.settings.language).toBe("en");
    expect(consumeModelFallbackNotice()).toBe("meta/llama-3.2-11b-vision-instruct");
  });

  it("notice is one-shot", () => {
    migrateSettings({ settings: { ocrModel: "retired/model" } });
    expect(consumeModelFallbackNotice()).toBe("retired/model");
    expect(consumeModelFallbackNotice()).toBeNull();
  });

  it("valid model is kept without notice", () => {
    const result = migrateSettings({
      settings: { ocrModel: "meta/llama-3.2-90b-vision-instruct" },
    });
    expect(result.settings.ocrModel).toBe("meta/llama-3.2-90b-vision-instruct");
    expect(consumeModelFallbackNotice()).toBeNull();
  });

  it("fresh user without saved model gets default and no notice", () => {
    const result = migrateSettings({ settings: {} });
    expect(result.settings.ocrModel).toBe(DEFAULT_OCR_MODEL);
    expect(consumeModelFallbackNotice()).toBeNull();
  });

  it("drops legacy ocrEnabled key", () => {
    const result = migrateSettings({
      settings: { ocrEnabled: true, ocrModel: DEFAULT_OCR_MODEL },
    });
    expect("ocrEnabled" in result.settings).toBe(false);
  });
});
