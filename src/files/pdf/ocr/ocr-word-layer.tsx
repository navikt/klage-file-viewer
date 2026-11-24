import { toDisplayedRect } from '@/files/pdf/ocr/ocr-rotation';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { toPercentRectStyle } from '@/lib/percent-rect-style';

interface OcrWordLayerProps {
  words: OcrWord[];
}

type ConfidenceLevel = 'high' | 'medium' | 'low';

/** Tesseract word confidence (0–100) from which a word counts as reliable. */
const HIGH_CONFIDENCE = 85;

/** Tesseract word confidence (0–100) below which a word is likely wrong. */
const LOW_CONFIDENCE = 60;

const COLORS: Record<ConfidenceLevel, string> = {
  high: 'rgba(0, 150, 80, 0.3)',
  medium: 'rgba(240, 170, 0, 0.4)',
  low: 'rgba(220, 40, 40, 0.4)',
};

/** Shows which words come from OCR, coloured by how confident Tesseract is in each word. */
export const OcrWordLayer = ({ words }: OcrWordLayerProps) => {
  if (words.length === 0) {
    return null;
  }

  return (
    <div
      className="pointer-events-none absolute top-0 left-0 h-full w-full select-none"
      style={{ zIndex: 1 }}
      data-klage-file-viewer-ocr-words
    >
      {words.map((word, index) => {
        const level = getConfidenceLevel(word.confidence);

        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: Words never reorder.
            key={index}
            className="absolute rounded-sm"
            data-confidence={level}
            style={{
              ...toPercentRectStyle(toDisplayedRect(word, word.rotation)),
              backgroundColor: COLORS[level],
            }}
          />
        );
      })}
    </div>
  );
};

const getConfidenceLevel = (confidence: number): ConfidenceLevel => {
  if (confidence >= HIGH_CONFIDENCE) {
    return 'high';
  }

  return confidence >= LOW_CONFIDENCE ? 'medium' : 'low';
};
