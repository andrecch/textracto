import { useState, useCallback, useEffect } from "react";
import { useAreaStore } from "@/stores/areaStore";
import { useOCRStore } from "@/stores/ocrStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useOCR } from "@/hooks/useOCR";
import { useAreaImage } from "@/hooks/useAreaImage";
import { getAreaImage } from "@/stores/imageStore";
import { downloadPng, sanitizeFileName } from "@/services/imageExport";
import { updateExtraction } from "@/services/api";
import { removeBlankLines } from "@/lib/text";
import { CropPreviewSection } from "./CropPreviewSection";
import { RecognitionSection } from "./RecognitionSection";

export function OCRResultPanel() {
  const { getActiveArea, activeAreaId, updateAreaExtractedText } = useAreaStore();
  const cancelExtraction = useOCRStore((s) => s.cancelExtraction);
  const { extractActive } = useOCR();
  const [copied, setCopied] = useState(false);
  const [showProcessed, setShowProcessed] = useState(false);
  const [imageCollapsed, setImageCollapsed] = useState(false);

  const activeArea = getActiveArea();
  const isProcessing = activeArea?.status === "processing";
  const croppedImageRaw = useAreaImage(activeAreaId, "raw");
  const croppedImageProcessed = useAreaImage(activeAreaId, "processed");
  const autoExtractEnabled = useSettingsStore(
    (s) => s.settings.autoExtractEnabled
  );

  useEffect(() => {
    if (!autoExtractEnabled) return;
    if (!activeAreaId || !activeArea?.zone) return;
    if (activeArea.status !== "zone-defined") return;
    if (!croppedImageRaw && !croppedImageProcessed) return;
    const { autoExtractPendingId, consumeAutoExtract } =
      useAreaStore.getState();
    if (autoExtractPendingId !== activeAreaId) return;
    if (!consumeAutoExtract(activeAreaId)) return;
    void extractActive();
  }, [
    autoExtractEnabled,
    activeArea,
    activeAreaId,
    croppedImageRaw,
    croppedImageProcessed,
    extractActive,
  ]);

  const buildImageFileName = useCallback(
    (suffix: string) => {
      const zoneName = sanitizeFileName(activeArea?.name ?? "area");
      const docNameRaw = activeArea?.documentName ?? "document";
      const docNameNoExt = docNameRaw.replace(/\.[^.]+$/, "");
      const docNameTrunc = docNameNoExt.length > 20 ? docNameNoExt.slice(0, 20) : docNameNoExt;
      const docName = sanitizeFileName(docNameTrunc);
      const suffixPart = suffix ? `_${suffix}` : "";
      return `txtor_${zoneName}_${docName}${suffixPart}.png`;
    },
    [activeArea]
  );

  const handleCopy = async () => {
    if (!activeArea?.extractedText) return;
    await navigator.clipboard.writeText(activeArea.extractedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportTxt = () => {
    if (!activeArea?.extractedText) return;
    const blob = new Blob([activeArea.extractedText], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `textractor-${activeArea.name}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRemoveBlankLines = () => {
    if (!activeAreaId || !activeArea?.extractedText) return;
    const cleaned = removeBlankLines(activeArea.extractedText);
    updateAreaExtractedText(activeAreaId, cleaned);
    if (activeArea.historyId) {
      updateExtraction(activeArea.historyId, { extractedText: cleaned }).catch(
        () => {}
      );
    }
  };

  const handleDownloadCurrent = () => {
    if (!activeAreaId) return;
    const kind = showProcessed ? "processed" : "raw";
    const img = getAreaImage(activeAreaId, kind);
    if (!img) return;
    downloadPng(img, buildImageFileName(kind === "processed" ? "proc" : "raw"));
  };

  const hasCroppedRaw = !!croppedImageRaw;
  const hasCroppedProcessed = !!croppedImageProcessed;
  const hasText = !!activeArea?.extractedText;

  const currentImageSrc = showProcessed ? croppedImageProcessed : croppedImageRaw;
  const hasCurrentImage = showProcessed ? hasCroppedProcessed : hasCroppedRaw;

  return (
    <div className="flex flex-col h-full">
      <CropPreviewSection
        hasCroppedRaw={hasCroppedRaw}
        hasCroppedProcessed={hasCroppedProcessed}
        imageCollapsed={imageCollapsed}
        showProcessed={showProcessed}
        currentImageSrc={currentImageSrc}
        hasCurrentImage={hasCurrentImage}
        onToggleProcessed={() => setShowProcessed((prev) => !prev)}
        onDownloadCurrent={handleDownloadCurrent}
        onToggleCollapse={() => setImageCollapsed((prev) => !prev)}
      />
      <RecognitionSection
        isProcessing={isProcessing}
        hasText={hasText}
        status={activeArea?.status ?? null}
        errorMessage={activeArea?.errorMessage ?? null}
        extractedText={activeArea?.extractedText ?? null}
        copied={copied}
        canExtract={!!activeAreaId && !!activeArea?.zone}
        onToggleExtract={() => {
          if (isProcessing) {
            cancelExtraction(activeAreaId ?? undefined);
          } else {
            void extractActive();
          }
        }}
        onCopy={handleCopy}
        onExportTxt={handleExportTxt}
        onRemoveBlankLines={handleRemoveBlankLines}
      />
    </div>
  );
}
