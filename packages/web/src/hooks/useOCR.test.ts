import { describe, it, expect, beforeEach, vi } from "vitest";
import { runExtraction, _resetOcrQueueForTests, type ExtractionDeps } from "./useOCR";
import { OcrServerError, OcrModelRetiredError, OcrOfflineError } from "@/services/api";
import { useAreaStore } from "@/stores/areaStore";
import { useOCRStore } from "@/stores/ocrStore";
import { setAreaImage, clearAllImages } from "@/stores/imageStore";
import type { Area } from "@/types/area";
import type { AppSettings } from "@/types/settings";
import type { DocumentFile } from "@/types/document";

const TEST_TIMEOUT = 50;

function makeArea(overrides: Partial<Area> = {}): Area {
  const now = new Date().toISOString();
  return {
    id: "area-1",
    name: "Area 1",
    documentName: "doc.pdf",
    pageIndex: 0,
    zone: { x: 0, y: 0, width: 100, height: 100 },
    extractedText: null,
    status: "zone-defined",
    errorMessage: null,
    historyId: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function seedAreas(...areas: Area[]): void {
  useAreaStore.setState({
    areas,
    activeAreaId: areas[0]?.id ?? null,
    areaCounter: areas.length,
  });
  for (const area of areas) {
    setAreaImage(area.id, "processed", `data:image/png;base64,FAKE-${area.id}`);
  }
}

function seedArea(area: Area): void {
  seedAreas(area);
}

function makeDoc(): DocumentFile {
  return {
    id: "doc-1",
    name: "doc.pdf",
    type: "pdf",
    file: new File(["fake"], "doc.pdf", { type: "application/pdf" }),
    url: "blob:fake",
    pageCount: 1,
  };
}

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    autoExtractEnabled: false,
    preprocessingEnabled: true,
    language: "es",
    ocrModel: "test-model",
    ...overrides,
  };
}

function buildDeps(overrides: Partial<ExtractionDeps> = {}): {
  deps: ExtractionDeps;
  mocks: {
    ocrExtract: ReturnType<typeof vi.fn>;
    saveExtraction: ReturnType<typeof vi.fn>;
    setAreaHistoryId: ReturnType<typeof vi.fn>;
    updateAreaStatus: ReturnType<typeof vi.fn>;
    updateAreaExtractedText: ReturnType<typeof vi.fn>;
    startProcessing: ReturnType<typeof vi.fn>;
    endProcessing: ReturnType<typeof vi.fn>;
  };
} {
  const mocks = {
    ocrExtract: vi.fn(async () => ({ text: "extracted", provider: "test" })),
    saveExtraction: vi.fn(async () => ({ id: "hist-1" })),
    setAreaHistoryId: vi.fn(),
    updateAreaStatus: vi.fn(),
    updateAreaExtractedText: vi.fn(),
    startProcessing: vi.fn(),
    endProcessing: vi.fn(),
  };

  const deps: ExtractionDeps = {
    getSettings: () => makeSettings(),
    getDocument: () => makeDoc(),
    getAreaById: (id) =>
      useAreaStore.getState().areas.find((a) => a.id === id) ?? null,
    updateAreaStatus: mocks.updateAreaStatus as ExtractionDeps["updateAreaStatus"],
    updateAreaExtractedText: mocks.updateAreaExtractedText as ExtractionDeps["updateAreaExtractedText"],
    startProcessing: (id, controller) => {
      mocks.startProcessing(id, controller);
      useOCRStore.getState().startProcessing(id, controller);
    },
    endProcessing: (id) => {
      mocks.endProcessing(id);
      useOCRStore.getState().endProcessing(id);
    },
    ocrExtract: mocks.ocrExtract as ExtractionDeps["ocrExtract"],
    saveExtraction: mocks.saveExtraction as ExtractionDeps["saveExtraction"],
    setAreaHistoryId: mocks.setAreaHistoryId as ExtractionDeps["setAreaHistoryId"],
    onModelRetired: vi.fn(),
    dataUrlToJpegDataUrl: async (dataUrl) => dataUrl,
    getAreaImage: (id, kind) =>
      kind === "processed" ? `data:image/png;base64,FAKE-${id}` : null,
    getTimeoutMessage: () => "Timeout",
    getServerDownMessage: () => "Server down",
    getModelRetiredMessage: () => "Model retired",
    getOfflineMessage: () => "No internet",
    getTimeoutMs: () => TEST_TIMEOUT,
    debug: false,
    ...overrides,
  };

  return { deps, mocks };
}

describe("runExtraction", () => {
  beforeEach(() => {
    clearAllImages();
    useAreaStore.setState({ areas: [], activeAreaId: null, areaCounter: 0 });
    useOCRStore.setState({ processingIds: [], abortControllers: new Map() });
    _resetOcrQueueForTests();
  });

  it("skips when there is no document", async () => {
    seedArea(makeArea());
    const { deps, mocks } = buildDeps({ getDocument: () => null });
    const outcome = await runExtraction(deps, "area-1");
    expect(outcome.reason).toBe("skipped");
    expect(mocks.ocrExtract).not.toHaveBeenCalled();
  });

  it("skips when the area does not exist", async () => {
    useAreaStore.setState({ areas: [], activeAreaId: null, areaCounter: 0 });
    const { deps, mocks } = buildDeps();
    const outcome = await runExtraction(deps, "ghost-area");
    expect(outcome.reason).toBe("skipped");
    expect(mocks.ocrExtract).not.toHaveBeenCalled();
  });

  it("skips when the area has no zone", async () => {
    seedArea(makeArea({ zone: null }));
    const { deps, mocks } = buildDeps();
    const outcome = await runExtraction(deps, "area-1");
    expect(outcome.reason).toBe("skipped");
    expect(mocks.ocrExtract).not.toHaveBeenCalled();
  });

  it("guard: skip if the area is already processing", async () => {
    seedArea(makeArea({ status: "processing" }));
    const { deps, mocks } = buildDeps();
    const outcome = await runExtraction(deps, "area-1");
    expect(outcome.reason).toBe("skipped");
    expect(mocks.ocrExtract).not.toHaveBeenCalled();
    expect(mocks.startProcessing).not.toHaveBeenCalled();
  });

  it("happy path: transitions to 'extracted' and clears processing", async () => {
    seedArea(makeArea({ status: "zone-defined" }));
    const { deps, mocks } = buildDeps();
    const outcome = await runExtraction(deps, "area-1");

    expect(outcome.status).toBe("extracted");
    expect(outcome.reason).toBe("success");

    expect(mocks.updateAreaStatus).toHaveBeenCalledWith("area-1", "processing");
    expect(mocks.updateAreaExtractedText).toHaveBeenCalledWith("area-1", "extracted");
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "extracted");
    expect(mocks.saveExtraction).toHaveBeenCalledOnce();
    expect(mocks.setAreaHistoryId).toHaveBeenCalledWith("area-1", "hist-1");
    expect(mocks.startProcessing).toHaveBeenCalledWith("area-1", expect.any(AbortController));
    expect(mocks.endProcessing).toHaveBeenLastCalledWith("area-1");
    expect(useOCRStore.getState().processingIds).toEqual([]);
  });

  it("error: ocrExtract throws -> area ends in 'error'", async () => {
    seedArea(makeArea());
    const { deps, mocks } = buildDeps({
      ocrExtract: vi.fn(async () => {
        throw new Error("backend down");
      }) as ExtractionDeps["ocrExtract"],
    });
    const outcome = await runExtraction(deps, "area-1");

    expect(outcome.reason).toBe("error");
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "error", "backend down");
    expect(mocks.updateAreaExtractedText).not.toHaveBeenCalled();
    expect(mocks.saveExtraction).not.toHaveBeenCalled();
    expect(mocks.endProcessing).toHaveBeenLastCalledWith("area-1");
  });

  it("error: ocrExtract throws OcrServerError -> area ends in 'error' with server-down message", async () => {
    seedArea(makeArea());
    const { deps, mocks } = buildDeps({
      ocrExtract: vi.fn(async () => {
        throw new OcrServerError();
      }) as ExtractionDeps["ocrExtract"],
    });
    const outcome = await runExtraction(deps, "area-1");

    expect(outcome.reason).toBe("error");
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "error", "Server down");
    expect(mocks.updateAreaExtractedText).not.toHaveBeenCalled();
    expect(mocks.saveExtraction).not.toHaveBeenCalled();
    expect(mocks.endProcessing).toHaveBeenLastCalledWith("area-1");
  });

  it("error: ocrExtract throws OcrModelRetiredError -> area ends in 'error' with retired message", async () => {
    seedArea(makeArea());
    const { deps, mocks } = buildDeps({
      ocrExtract: vi.fn(async () => {
        throw new OcrModelRetiredError("gone");
      }) as ExtractionDeps["ocrExtract"],
    });
    const outcome = await runExtraction(deps, "area-1");

    expect(outcome.reason).toBe("error");
    expect(deps.onModelRetired).toHaveBeenCalledWith("test-model");
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "error", "Model retired");
    expect(mocks.updateAreaExtractedText).not.toHaveBeenCalled();
    expect(mocks.saveExtraction).not.toHaveBeenCalled();
    expect(mocks.endProcessing).toHaveBeenLastCalledWith("area-1");
  });

  it("error: ocrExtract throws OcrOfflineError -> area ends in 'error' with offline message", async () => {
    seedArea(makeArea());
    const { deps, mocks } = buildDeps({
      ocrExtract: vi.fn(async () => {
        throw new OcrOfflineError();
      }) as ExtractionDeps["ocrExtract"],
    });
    const outcome = await runExtraction(deps, "area-1");

    expect(outcome.reason).toBe("error");
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "error", "No internet");
    expect(mocks.saveExtraction).not.toHaveBeenCalled();
  });

  it("offline preflight: navigator.onLine false -> error without calling ocr", async () => {
    seedArea(makeArea());
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    try {
      const { deps, mocks } = buildDeps();
      const outcome = await runExtraction(deps, "area-1");

      expect(outcome.reason).toBe("error");
      expect(outcome.status).toBe("error");
      expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "error", "No internet");
      expect(mocks.ocrExtract).not.toHaveBeenCalled();
    } finally {
      delete (navigator as unknown as { onLine?: boolean }).onLine;
    }
  });

  it("error: saveExtraction throws -> area ends in 'error' with text preserved", async () => {
    seedArea(makeArea());
    const { deps, mocks } = buildDeps();
    mocks.saveExtraction.mockImplementationOnce(async () => {
      throw new Error("history down");
    });
    const outcome = await runExtraction(deps, "area-1");

    expect(outcome.reason).toBe("error");
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "error", "history down");
    expect(mocks.updateAreaExtractedText).toHaveBeenCalledWith("area-1", "extracted");
    expect(mocks.saveExtraction).toHaveBeenCalledOnce();
    expect(mocks.endProcessing).toHaveBeenLastCalledWith("area-1");
  });

  it("timeout: aborts after timeoutMs -> area ends in 'error' with timeout message", async () => {
    seedArea(makeArea());
    let capturedSignal: AbortSignal | undefined;
    const { deps, mocks } = buildDeps({
      getTimeoutMs: () => 10,
    });
    mocks.ocrExtract.mockImplementationOnce(async (_img, _model, signal) => {
      capturedSignal = signal;
      return await new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          const reason = signal.reason;
          if (reason instanceof DOMException && reason.name === "TimeoutError") {
            reject(reason);
          } else {
            reject(new DOMException("aborted", "AbortError"));
          }
        });
      });
    });
    const outcome = await runExtraction(deps, "area-1");

    expect(outcome.reason).toBe("timeout");
    expect(capturedSignal).toBeDefined();
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "error", "Timeout");
    expect(mocks.endProcessing).toHaveBeenLastCalledWith("area-1");
  });

  it("missing crop image: area ends in 'error' without calling ocr", async () => {
    seedArea(makeArea());
    const { deps, mocks } = buildDeps({
      getAreaImage: () => null,
    });
    const outcome = await runExtraction(deps, "area-1");

    expect(outcome.reason).toBe("error");
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("area-1", "error", "No crop image available");
    expect(mocks.ocrExtract).not.toHaveBeenCalled();
  });

  it("parallel: two areas complete concurrently", async () => {
    seedAreas(makeArea({ id: "area-a" }), makeArea({ id: "area-b" }));
    const { deps, mocks } = buildDeps();
    const resolvers: Array<(v: { text: string; provider: string }) => void> = [];
    mocks.ocrExtract.mockImplementation(() => new Promise((resolve) => {
      resolvers.push(resolve);
    }));

    const runA = runExtraction(deps, "area-a");
    const runB = runExtraction(deps, "area-b");
    await new Promise((r) => setTimeout(r, 0));
    expect(resolvers.length).toBe(2);

    resolvers[0]!({ text: "texto-a", provider: "test" });
    resolvers[1]!({ text: "texto-b", provider: "test" });
    const [outA, outB] = await Promise.all([runA, runB]);

    expect(outA.reason).toBe("success");
    expect(outB.reason).toBe("success");
    expect(mocks.updateAreaExtractedText).toHaveBeenCalledWith("area-a", "texto-a");
    expect(mocks.updateAreaExtractedText).toHaveBeenCalledWith("area-b", "texto-b");
    expect(useOCRStore.getState().processingIds).toEqual([]);
  });

  it("queue: with 4 areas only 3 reach ocrExtract until a slot frees", async () => {
    seedAreas(
      makeArea({ id: "a1" }),
      makeArea({ id: "a2" }),
      makeArea({ id: "a3" }),
      makeArea({ id: "a4" })
    );
    const { deps, mocks } = buildDeps();
    const resolvers: Array<(v: { text: string; provider: string }) => void> = [];
    mocks.ocrExtract.mockImplementation(() => new Promise((resolve) => {
      resolvers.push(resolve);
    }));

    const runs = ["a1", "a2", "a3", "a4"].map((id) => runExtraction(deps, id));
    await new Promise((r) => setTimeout(r, 0));
    expect(mocks.ocrExtract).toHaveBeenCalledTimes(3);

    resolvers[0]!({ text: "t", provider: "test" });
    expect(await runs[0]!).toMatchObject({ reason: "success" });
    await new Promise((r) => setTimeout(r, 0));
    expect(mocks.ocrExtract).toHaveBeenCalledTimes(4);

    resolvers[1]!({ text: "t", provider: "test" });
    resolvers[2]!({ text: "t", provider: "test" });
    resolvers[3]!({ text: "t", provider: "test" });
    const outcomes = await Promise.all(runs);
    expect(outcomes.map((o) => o.reason)).toEqual([
      "success",
      "success",
      "success",
      "success",
    ]);
  });

  it("queue: queued area shows processing status immediately", async () => {
    seedAreas(
      makeArea({ id: "a1" }),
      makeArea({ id: "a2" }),
      makeArea({ id: "a3" }),
      makeArea({ id: "a4" })
    );
    const { deps, mocks } = buildDeps();
    const resolvers: Array<(v: { text: string; provider: string }) => void> = [];
    mocks.ocrExtract.mockImplementation(() => new Promise((resolve) => {
      resolvers.push(resolve);
    }));

    const runs = ["a1", "a2", "a3", "a4"].map((id) => runExtraction(deps, id));
    await new Promise((r) => setTimeout(r, 0));

    expect(mocks.ocrExtract).toHaveBeenCalledTimes(3);
    expect(mocks.updateAreaStatus).toHaveBeenCalledWith("a4", "processing");

    resolvers[0]!({ text: "t", provider: "test" });
    await new Promise((r) => setTimeout(r, 0));
    expect(mocks.ocrExtract).toHaveBeenCalledTimes(4);

    resolvers[1]!({ text: "t", provider: "test" });
    resolvers[2]!({ text: "t", provider: "test" });
    resolvers[3]!({ text: "t", provider: "test" });
    await Promise.all(runs);
  });

  it("cancel: queued area returns to zone-defined", async () => {
    seedAreas(
      makeArea({ id: "a1" }),
      makeArea({ id: "a2" }),
      makeArea({ id: "a3" }),
      makeArea({ id: "a4" })
    );
    const { deps, mocks } = buildDeps();
    const resolvers: Array<(v: { text: string; provider: string }) => void> = [];
    mocks.ocrExtract.mockImplementation(() => new Promise((resolve) => {
      resolvers.push(resolve);
    }));

    const runs = ["a1", "a2", "a3", "a4"].map((id) => runExtraction(deps, id));
    await new Promise((r) => setTimeout(r, 0));
    expect(mocks.ocrExtract).toHaveBeenCalledTimes(3);

    useOCRStore.getState().cancelExtraction("a4");
    resolvers[0]!({ text: "t", provider: "test" });
    const out4 = await runs[3]!;
    expect(out4.reason).toBe("cancelled");
    expect(mocks.updateAreaStatus).toHaveBeenLastCalledWith("a4", "zone-defined");

    resolvers[1]!({ text: "t", provider: "test" });
    resolvers[2]!({ text: "t", provider: "test" });
    await Promise.all([runs[1]!, runs[2]!]);
  });

  it("cancel: cancelling one area does not abort the other", async () => {
    seedAreas(makeArea({ id: "area-a" }), makeArea({ id: "area-b" }));
    const { deps, mocks } = buildDeps();
    mocks.ocrExtract.mockImplementation(
      (_img: string, _model: string, signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        })
    );

    const runA = runExtraction(deps, "area-a");
    const runB = runExtraction(deps, "area-b");
    await new Promise((r) => setTimeout(r, 0));

    const ctrlB = useOCRStore.getState().abortControllers.get("area-b");
    expect(ctrlB?.signal.aborted).toBe(false);

    useOCRStore.getState().cancelExtraction("area-a");
    const outA = await runA;
    expect(outA.reason).toBe("cancelled");
    expect(ctrlB?.signal.aborted).toBe(false);
    expect(mocks.updateAreaStatus).toHaveBeenCalledWith("area-a", "zone-defined");
    expect(useOCRStore.getState().processingIds).toEqual(["area-b"]);

    ctrlB?.abort();
    expect((await runB).reason).toBe("cancelled");
  });
});
