export interface OCRModel {
  id: string;
  name: string;
  descriptionKey: "nemotronOcrV2" | "llama32Vision90b" | "nemotronParse";
}

export const OCR_MODELS: OCRModel[] = [
  {
    id: "nvidia/nemotron-ocr-v2",
    name: "Nemotron OCR v2",
    descriptionKey: "nemotronOcrV2",
  },
  {
    id: "meta/llama-3.2-90b-vision-instruct",
    name: "Llama 3.2 90B Vision",
    descriptionKey: "llama32Vision90b",
  },
  {
    id: "nvidia/nemotron-parse",
    name: "Nemotron Parse",
    descriptionKey: "nemotronParse",
  },
];

export const DEFAULT_OCR_MODEL = "nvidia/nemotron-ocr-v2";

export function isValidOcrModel(modelId: string): boolean {
  return OCR_MODELS.some((m) => m.id === modelId);
}
