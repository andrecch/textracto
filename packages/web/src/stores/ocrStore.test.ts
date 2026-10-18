import { describe, it, expect, beforeEach } from "vitest";
import { useOCRStore } from "./ocrStore";

describe("ocrStore (per-area processing)", () => {
  beforeEach(() => {
    useOCRStore.setState({ processingIds: [], abortControllers: new Map() });
  });

  it("startProcessing registra id y controller; endProcessing los limpia", () => {
    const ctrl = new AbortController();
    useOCRStore.getState().startProcessing("a1", ctrl);
    expect(useOCRStore.getState().processingIds).toEqual(["a1"]);
    expect(useOCRStore.getState().abortControllers.get("a1")).toBe(ctrl);

    useOCRStore.getState().endProcessing("a1");
    expect(useOCRStore.getState().processingIds).toEqual([]);
    expect(useOCRStore.getState().abortControllers.has("a1")).toBe(false);
  });

  it("startProcessing es idempotente por id", () => {
    useOCRStore.getState().startProcessing("a1", new AbortController());
    useOCRStore.getState().startProcessing("a1", new AbortController());
    expect(useOCRStore.getState().processingIds).toEqual(["a1"]);
  });

  it("cancelExtraction(id) aborta solo esa área", () => {
    const a = new AbortController();
    const b = new AbortController();
    useOCRStore.getState().startProcessing("a1", a);
    useOCRStore.getState().startProcessing("a2", b);
    useOCRStore.getState().cancelExtraction("a1");
    expect(a.signal.aborted).toBe(true);
    expect(b.signal.aborted).toBe(false);
  });

  it("cancelExtraction() sin id aborta todas", () => {
    const a = new AbortController();
    const b = new AbortController();
    useOCRStore.getState().startProcessing("a1", a);
    useOCRStore.getState().startProcessing("a2", b);
    useOCRStore.getState().cancelExtraction();
    expect(a.signal.aborted).toBe(true);
    expect(b.signal.aborted).toBe(true);
  });
});
