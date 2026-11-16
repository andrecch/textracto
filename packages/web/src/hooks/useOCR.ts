import { useCallback } from "react";
import { useOCRStore } from "@/stores/ocrStore";
import { useAreaStore } from "@/stores/areaStore";
import { useDocumentStore } from "@/stores/documentStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { getAreaImage } from "@/stores/imageStore";
import { ocrExtract, saveExtraction, OcrServerError, OcrModelRetiredError, OcrOfflineError } from "@/services/api";
import i18n from "@/i18n";
import { toast } from "sonner";
import { DEFAULT_OCR_MODEL, OCR_MODELS } from "@/config/ocrModels";
import type { Area } from "@/types/area";
import type { AppSettings } from "@/types/settings";
import type { DocumentFile } from "@/types/document";
import { getOcrTimeoutMs } from "@/config/ocrModels";

const DEBUG_OCR = true;

const MAX_CONCURRENT_OCR = 3;
let activeSlots = 0;
const waiters: Array<() => void> = [];

async function acquireSlot(): Promise<() => void> {
  if (activeSlots < MAX_CONCURRENT_OCR) {
    activeSlots++;
    return releaseSlot;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  return releaseSlot;
}

function releaseSlot(): void {
  const next = waiters.shift();
  if (next) next();
  else activeSlots--;
}

export function _resetOcrQueueForTests(): void {
  activeSlots = 0;
  waiters.length = 0;
}

function dataUrlToJpegDataUrl(dataUrl: string, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Failed to get 2d context"));
        return;
      }
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = dataUrl;
  });
}

export interface ExtractionDeps {
  getSettings: () => AppSettings;
  getDocument: () => DocumentFile | null;
  getAreaById: (id: string) => Area | null;
  updateAreaStatus: (id: string, status: Area["status"], error?: string) => void;
  updateAreaExtractedText: (id: string, text: string) => void;
  startProcessing: (id: string, controller: AbortController) => void;
  endProcessing: (id: string) => void;
  ocrExtract: (
    imageBase64: string,
    model?: string,
    signal?: AbortSignal
  ) => Promise<{ text: string; provider: string }>;
  saveExtraction: (data: {
    documentName: string;
    areaName: string;
    pageIndex: number;
    zone: { x: number; y: number; width: number; height: number };
    extractedText: string;
    provider: string;
    model: string;
  }) => Promise<{ id: string }>;
  setAreaHistoryId: (areaId: string, historyId: string) => void;
  onModelRetired: (model: string) => void;
  dataUrlToJpegDataUrl: (dataUrl: string, quality: number) => Promise<string>;
  getAreaImage: (id: string, kind: "raw" | "processed") => string | null;
  getTimeoutMessage: () => string;
  getServerDownMessage: () => string;
  getModelRetiredMessage: () => string;
  getOfflineMessage: () => string;
  getTimeoutMs: (model: string) => number;
  debug: boolean;
}

export type ExtractionOutcome = {
  status: Area["status"] | null;
  reason: "success" | "error" | "cancelled" | "timeout" | "skipped";
};

function classifyAbort(signal: AbortSignal): "timeout" | "cancelled" | null {
  if (!signal.aborted) return null;
  return signal.reason instanceof DOMException && signal.reason.name === "TimeoutError"
    ? "timeout"
    : "cancelled";
}

function resolveExtractionErrorMessage(
  err: unknown,
  messages: {
    getServerDownMessage: () => string;
    getModelRetiredMessage: () => string;
    getOfflineMessage: () => string;
  }
): string {
  if (err instanceof OcrServerError) return messages.getServerDownMessage();
  if (err instanceof OcrModelRetiredError) return messages.getModelRetiredMessage();
  if (err instanceof OcrOfflineError) return messages.getOfflineMessage();
  return err instanceof Error ? err.message : "Unknown error";
}

export async function runExtraction(
  deps: ExtractionDeps,
  areaId: string
): Promise<ExtractionOutcome> {
  const {
    getSettings,
    getDocument,
    getAreaById,
    updateAreaStatus,
    updateAreaExtractedText,
    startProcessing,
    endProcessing,
    ocrExtract: doOcrExtract,
    saveExtraction: doSaveExtraction,
    setAreaHistoryId,
    onModelRetired,
    dataUrlToJpegDataUrl: convertImage,
    getAreaImage: getImage,
    getTimeoutMessage,
    getServerDownMessage,
    getModelRetiredMessage,
    getOfflineMessage,
    getTimeoutMs,
    debug,
  } = deps;

  const settings = getSettings();
  const doc = getDocument();

  if (!doc) {
    return { status: null, reason: "skipped" };
  }

  const area = getAreaById(areaId);
  if (!area || !area.zone) {
    return { status: null, reason: "skipped" };
  }

  if (area.status === "processing") {
    return { status: null, reason: "skipped" };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    updateAreaStatus(area.id, "error", getOfflineMessage());
    return { status: "error", reason: "error" };
  }

  const abortController = new AbortController();
  startProcessing(area.id, abortController);
  const signal = abortController.signal;

  updateAreaStatus(area.id, "processing");

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let release: (() => void) | null = null;
  let wasCancelled = false;
  let wasTimeout = false;
  let finalStatus: Area["status"] | null = null;
  let finalReason: ExtractionOutcome["reason"] = "success";

  try {
    release = await acquireSlot();

    if (signal.aborted) {
      wasCancelled = true;
      if (signal.reason instanceof DOMException && signal.reason.name === "TimeoutError") {
        wasTimeout = true;
      }
      return { status: finalStatus, reason: wasTimeout ? "timeout" : "cancelled" };
    }

    timeoutId = setTimeout(() => {
      abortController.abort(
        new DOMException("OCR request timed out", "TimeoutError")
      );
    }, getTimeoutMs(settings.ocrModel));

    const processedDataUrl = getImage(area.id, "processed") ?? getImage(area.id, "raw");
    if (!processedDataUrl) {
      updateAreaStatus(area.id, "error", "No crop image available");
      finalStatus = "error";
      finalReason = "error";
      return { status: finalStatus, reason: finalReason };
    }

    if (debug) {
      const sizeKB = (new Blob([processedDataUrl]).size / 1024).toFixed(1);
      console.log(`[OCR] Source image size: ${sizeKB} KB`);
    }

    const ocrPayload = await convertImage(processedDataUrl, 0.85);

    if (debug) console.log(`[OCR] Sending request to backend...`);
    const response = await doOcrExtract(ocrPayload, settings.ocrModel, signal);

    if (signal.aborted) {
      wasCancelled = true;
      if (signal.reason instanceof DOMException && signal.reason.name === "TimeoutError") {
        wasTimeout = true;
      }
      return { status: finalStatus, reason: wasTimeout ? "timeout" : "cancelled" };
    }

    const cleanText = response.text.trim();

    updateAreaExtractedText(area.id, cleanText);

    const { id: historyId } = await doSaveExtraction({
      documentName: doc.name,
      areaName: area.name,
      pageIndex: area.pageIndex,
      zone: area.zone,
      extractedText: cleanText,
      provider: response.provider,
      model: settings.ocrModel,
    });

    setAreaHistoryId(area.id, historyId);

    updateAreaStatus(area.id, "extracted");
    finalStatus = "extracted";
    finalReason = "success";
    return { status: finalStatus, reason: finalReason };
  } catch (err) {
    if (debug) {
      const errName = err instanceof Error ? err.name : "Unknown";
      const errMsg = err instanceof Error ? err.message : String(err);
      console.log(`[OCR] ERROR - ${errName}: ${errMsg}`);
    }
    if (err instanceof OcrModelRetiredError) {
      onModelRetired(settings.ocrModel);
    }
    if (err instanceof DOMException && err.name === "TimeoutError") {
      wasCancelled = true;
      wasTimeout = true;
      return { status: null, reason: "timeout" };
    }
    if (
      (err instanceof DOMException && err.name === "AbortError") ||
      signal.aborted
    ) {
      const abortOutcome = classifyAbort(signal);
      wasCancelled = true;
      if (abortOutcome === "timeout") wasTimeout = true;
      return { status: null, reason: abortOutcome ?? "cancelled" };
    }
    updateAreaStatus(
      area.id,
      "error",
      resolveExtractionErrorMessage(err, { getServerDownMessage, getModelRetiredMessage, getOfflineMessage })
    );
    finalStatus = "error";
    finalReason = "error";
    return { status: finalStatus, reason: finalReason };
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
    if (wasTimeout) {
      updateAreaStatus(area.id, "error", getTimeoutMessage());
      finalStatus = "error";
      finalReason = "timeout";
    } else if (wasCancelled) {
      updateAreaStatus(area.id, "zone-defined");
      finalStatus = "zone-defined";
      finalReason = "cancelled";
    }
    endProcessing(area.id);
    if (release) release();
  }
}

export function useOCR() {
  const extractArea = useCallback(async (areaId: string): Promise<ExtractionOutcome> => {
    if (useOCRStore.getState().processingIds.includes(areaId)) {
      return { status: null, reason: "skipped" };
    }

    const {
      updateAreaStatus,
      updateAreaExtractedText,
      setAreaHistoryId,
    } = useAreaStore.getState();

    const onModelRetired = (model: string) => {
      useSettingsStore.getState().updateSettings({ ocrModel: DEFAULT_OCR_MODEL });
      const label = OCR_MODELS.find((m) => m.id === model)?.name ?? model;
      toast.warning(i18n.t("settings.modelRetiredNotice", { model: label }));
    };

    if (DEBUG_OCR) console.log(`[OCR] Starting extraction for ${areaId}...`);

    return runExtraction({
      getSettings: () => useSettingsStore.getState().settings,
      getDocument: () => useDocumentStore.getState().document,
      getAreaById: (id) =>
        useAreaStore.getState().areas.find((a) => a.id === id) ?? null,
      updateAreaStatus,
      updateAreaExtractedText,
      setAreaHistoryId,
      onModelRetired,
      startProcessing: (id, controller) =>
        useOCRStore.getState().startProcessing(id, controller),
      endProcessing: (id) => useOCRStore.getState().endProcessing(id),
      ocrExtract,
      saveExtraction,
      dataUrlToJpegDataUrl,
      getAreaImage,
      getTimeoutMessage: () => i18n.t("ocr.timeout"),
      getServerDownMessage: () => i18n.t("ocr.serverDown"),
      getModelRetiredMessage: () => i18n.t("ocr.modelRetired"),
      getOfflineMessage: () => i18n.t("ocr.noInternet"),
      getTimeoutMs: getOcrTimeoutMs,
      debug: DEBUG_OCR,
    }, areaId);
  }, []);

  const extractActive = useCallback((): Promise<ExtractionOutcome> => {
    const id = useAreaStore.getState().activeAreaId;
    if (!id) {
      return Promise.resolve({ status: null, reason: "skipped" });
    }
    return extractArea(id);
  }, [extractArea]);

  return { extractActive, extractArea };
}
