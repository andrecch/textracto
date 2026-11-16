import { Router } from "express";
import {
  callNvidiaBuildVision,
  DEFAULT_MODEL,
  validateNvidiaNimKey,
  NETWORK_UNREACHABLE_MESSAGE,
} from "../services/nvidiaBuild.js";
import { getCachedOcr, setCachedOcr } from "../services/ocrCache.js";

const router = Router();
const DEBUG_OCR = true;

router.post("/extract", async (req, res) => {
  const tRouteStart = performance.now();
  const { imageBase64, model } = req.body;
  if (DEBUG_OCR) {
    const sizeKB = imageBase64 ? (new Blob([imageBase64]).size / 1024).toFixed(1) : "0";
    console.log(`[OCR-API] /extract received, image size: ${sizeKB} KB, model: ${model ?? "default"}`);
  }

  try {
    if (!imageBase64) {
      res.status(400).json({ error: "imageBase64 is required" });
      return;
    }

    const effectiveModel: string = model || DEFAULT_MODEL;
    const cached = getCachedOcr(effectiveModel, imageBase64);
    if (cached) {
      if (DEBUG_OCR) console.log(`[OCR-API] Cache hit, returning immediately`);
      res.json({ text: cached, provider: "nvidia-build", cached: true });
      return;
    }

    const text = await callNvidiaBuildVision(imageBase64, undefined, effectiveModel);

    if (text) {
      setCachedOcr(effectiveModel, imageBase64, text);
    }

    res.json({ text, provider: "nvidia-build" });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      if (DEBUG_OCR) console.log(`[OCR-API] Request aborted by client`);
      if (!res.headersSent) {
        try {
          res.status(499).json({ error: "Request aborted by client" });
        } catch {
          // Response already closed, ignore
        }
      }
      return;
    }
    if (err instanceof Error && err.message === NETWORK_UNREACHABLE_MESSAGE) {
      if (DEBUG_OCR) console.log(`[OCR-API] Upstream unreachable`);
      res.status(502).json({ error: NETWORK_UNREACHABLE_MESSAGE });
      return;
    }
    if (DEBUG_OCR) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.log(`[OCR-API] Error: ${errMsg}`);
    }
    const message = err instanceof Error ? err.message : "OCR failed";
    res.status(500).json({ error: message });
  } finally {
    if (DEBUG_OCR) {
      const totalMs = performance.now() - tRouteStart;
      console.log(`[OCR-API] /extract finished in ${(totalMs / 1000).toFixed(1)}s`);
    }
  }
});

router.post("/validate", async (req, res) => {
  try {
    const { apiKey } = req.body;
    const result = await validateNvidiaNimKey(apiKey || undefined);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Validation failed";
    res.status(500).json({ valid: false, error: message });
  }
});

export default router;
