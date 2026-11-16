export interface OCRModel {
  id: string;
  name: string;
  descriptionKey: "nemotronOcrV2" | "llama32Vision90b" | "nemotronParse";
  timeoutMs: number;
}

export const DEFAULT_OCR_TIMEOUT_MS = 60000;

export const OCR_MODELS: OCRModel[] = [
  {
    id: "nvidia/nemotron-ocr-v2",
    name: "Nemotron OCR v2",
    descriptionKey: "nemotronOcrV2",
    timeoutMs: 60000,
  },
  {
    id: "meta/llama-3.2-90b-vision-instruct",
    name: "Llama 3.2 90B Vision",
    descriptionKey: "llama32Vision90b",
    timeoutMs: 120000,
  },
  {
    id: "nvidia/nemotron-parse",
    name: "Nemotron Parse",
    descriptionKey: "nemotronParse",
    timeoutMs: 120000,
  },
];

export const DEFAULT_OCR_MODEL = "nvidia/nemotron-ocr-v2";

export function isValidOcrModel(modelId: string): boolean {
  return OCR_MODELS.some((m) => m.id === modelId);
}

export function getOcrTimeoutMs(modelId: string): number {
  return OCR_MODELS.find((m) => m.id === modelId)?.timeoutMs ?? DEFAULT_OCR_TIMEOUT_MS;
}
