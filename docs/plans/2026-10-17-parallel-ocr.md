# Extracciones OCR paralelas (3 simultáneas + cola FIFO)

**Goal:** Permitir lanzar OCR en varias áreas a la vez (el panel OCR ya no se bloquea globalmente), con límite de 3 requests simultáneos a NVIDIA y cola FIFO automática.

**Architecture:** El cuello de botella es client-side (`ocrStore.isProcessing` booleano global + un solo `AbortController`). Se migra a estado per-área (`processingIds` + `Map<id, AbortController>`), `runExtraction` pasa a operar por `areaId` explícito, y un semáforo FIFO module-scope en `useOCR.ts` limita la concurrencia. La API no cambia (ya es stateless y concurrente).

**Tech Stack:** React + Zustand + vitest (front); API intocada. Decisión de diseño: límite fijo `MAX_CONCURRENT_OCR = 3` con cola FIFO automática.

---

## Task 1: `ocrStore` — estado de procesamiento per-área

**Files:**
- Modify: `packages/web/src/stores/ocrStore.ts` (completo)
- Create: `packages/web/src/stores/ocrStore.test.ts`

Nuevo store:

```ts
interface OCRState {
  processingIds: string[];
  abortControllers: Map<string, AbortController>;
  startProcessing: (id: string, controller: AbortController) => void;
  endProcessing: (id: string) => void;
  cancelExtraction: (id?: string) => void; // sin id = todas
}
```

Tests: lifecycle (start/end), idempotencia por id, cancel(id) aborta solo esa, cancel() aborta todas.

## Task 2: Semáforo FIFO en `useOCR.ts`

```ts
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

export function _resetOcrQueueForTests(): void { ... }
```

## Task 3: `runExtraction` por `areaId` + integración con slot

**Files:** `useOCR.ts` (runExtraction), `useOCR.test.ts` (adaptación completa + 4 tests nuevos)

- `ExtractionDeps`: `getActiveArea` → `getAreaById(id)`; `setProcessing`/`setAbortController` → `startProcessing(id, controller)`/`endProcessing(id)`.
- Firma: `runExtraction(deps, areaId)`.
- Guard: skip si área inexistente, sin zona, o `status === "processing"`.
- Controller se crea y registra ANTES de esperar slot (permite cancelar mientras está en cola); el timeout inicia SOLO tras acquiring; `updateAreaStatus("processing")` también tras acquiring (en cola el área sigue `zone-defined`).
- finally: `endProcessing(areaId)` + `release?.()`.

Tests nuevos: parallel (2 áreas completan concurrentes), queue (4 áreas → solo 3 llegan a ocrExtract hasta liberar), cancel por-área aislado, guard processing-skip.

## Task 4: API del hook — `extractArea(id)` + `extractActive()`

`useOCR()` retorna `{ extractActive, extractArea }` (se elimina `isProcessing` del retorno; único consumidor: OCRResultPanel). `extractArea` chequea `processingIds` antes de delegar (anti doble-clic).

## Task 5: Wiring de `OCRResultPanel`

- `isProcessing` local: `activeArea?.status === "processing"`.
- Auto-extract: quitar el `if (isProcessing) return;` global → el guard por-área (`status !== "zone-defined"`) basta; dibujar zona en B mientras A procesa dispara B.
- `onToggleExtract`: cancel con `activeAreaId ?? undefined` (envuelto en arrow para no pasar el MouseEvent como id).

## Task 6: Cancelación en flujos que invalidan áreas

**Mejora aplicada sobre el plan aprobado:** en vez de tocar `useArea.ts`, `DocumentViewer.tsx`, `Header.tsx` y `useDocument.ts`, se centraliza en **`areaStore.ts`** (chokepoint único, cubre todos los call sites automáticamente; no hay ciclo de imports porque `ocrStore` no importa `areaStore`):

- `removeArea(id)` / `updateAreaZone(id, ...)` → `cancelExtraction(id)`.
- `rotateZonesCW(...)` / `clearAreas()` / `initializeForNewDocument(...)` → `cancelExtraction()` (todas).
- Test en `areaStore.test.ts`: removeArea aborta el controller del área.

## Task 7: Spinner per-área en `AreaItem`

`status === "processing"` → `<Loader2 className="h-3 w-3 animate-spin text-yellow-500" />` en lugar del `Circle` amarillo.

## Task 8: Docs + verificación final

- `docs/ARCHITECTURE.md`: nota de 1 línea sobre paralelismo (3 simultáneas, cola FIFO, client-side).
- `npx tsc -b && npm run test` en `packages/web` (~34+ tests PASS). API sin cambios.
- Smoke Playwright: 4 áreas, extracciones concurrentes + cola + cancelación aislada.
- Commit con OK del usuario: `feat(web): parallel OCR extractions with concurrency limit of 3`

---

**Addendum (post-ejecución):** las áreas en cola ahora se muestran `processing`
desde el momento del despacho (no al obtener slot), para feedback inmediato del
usuario. `updateAreaStatus("processing")` se movió antes de `acquireSlot()`; el
timeout real sigue arrancando al obtener slot.
