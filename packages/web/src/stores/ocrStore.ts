import { create } from "zustand";

interface OCRState {
  processingIds: string[];
  abortControllers: Map<string, AbortController>;
  startProcessing: (id: string, controller: AbortController) => void;
  endProcessing: (id: string) => void;
  cancelExtraction: (id?: string) => void;
}

export const useOCRStore = create<OCRState>((set, get) => ({
  processingIds: [],
  abortControllers: new Map(),

  startProcessing: (id, controller) =>
    set((state) => ({
      processingIds: state.processingIds.includes(id)
        ? state.processingIds
        : [...state.processingIds, id],
      abortControllers: new Map(state.abortControllers).set(id, controller),
    })),

  endProcessing: (id) =>
    set((state) => {
      const abortControllers = new Map(state.abortControllers);
      abortControllers.delete(id);
      return {
        processingIds: state.processingIds.filter((x) => x !== id),
        abortControllers,
      };
    }),

  cancelExtraction: (id) => {
    const { abortControllers } = get();
    if (id) {
      abortControllers.get(id)?.abort();
      return;
    }
    for (const controller of abortControllers.values()) controller.abort();
  },
}));
