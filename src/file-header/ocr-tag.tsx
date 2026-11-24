import { CheckmarkIcon, CircleSlashIcon, ExclamationmarkTriangleIcon, XMarkIcon } from '@navikt/aksel-icons';
import { Loader, Tag, Tooltip } from '@navikt/ds-react';
import type { ReactNode } from 'react';
import type { OcrStatus } from '@/files/pdf/ocr/ocr-status';

interface OcrTagProps {
  status: OcrStatus;
  /** Called when the pointer enters or leaves the tag, to show which text comes from OCR. */
  onHoverChange?: (hovered: boolean) => void;
}

interface OcrTagConfig {
  color: 'neutral' | 'warning' | 'danger';
  icon: ReactNode;
  description: string;
}

export const OcrTag = ({ status, onHoverChange }: OcrTagProps) => {
  const { color, icon, description } = getConfig(status);

  return (
    <Tooltip content={description} maxChar={1000} className="max-w-96 whitespace-normal">
      <Tag
        data-color={color}
        variant="moderate"
        size="xsmall"
        className="shrink-0"
        icon={icon}
        data-klage-file-viewer-ocr-status={status.type}
        onMouseEnter={() => onHoverChange?.(true)}
        onMouseLeave={() => onHoverChange?.(false)}
      >
        OCR
      </Tag>
    </Tooltip>
  );
};

const CONFIDENCE_LEGEND = 'Tekst fra OCR er markert grønt, gult eller rødt etter hvor sikker gjenkjenningen er';

const getConfig = (status: OcrStatus): OcrTagConfig => {
  switch (status.type) {
    case 'loading':
      return {
        color: 'neutral',
        icon: <Loader size="xsmall" className="size-4" aria-hidden />,
        description:
          status.pageCount > 1
            ? `Leter etter tekst med tekstgjenkjenning (OCR), side ${(status.finishedPages + 1).toString(10)} av ${status.pageCount.toString(10)}`
            : 'Leter etter tekst med tekstgjenkjenning (OCR)',
      };
    case 'found':
      return {
        color: 'warning',
        icon: <CheckmarkIcon aria-hidden />,
        description: `Tekstgjenkjenning (OCR) fant tekst i dette dokumentet. Tekst fra OCR kan inneholde feil. ${CONFIDENCE_LEGEND}`,
      };
    case 'not-found':
      return {
        color: 'neutral',
        icon: <XMarkIcon aria-hidden />,
        description: 'Tekstgjenkjenning (OCR) fant ingen tekst i dette dokumentet',
      };
    case 'disabled':
      return {
        color: 'neutral',
        icon: <CircleSlashIcon aria-hidden />,
        description: 'Tekstgjenkjenning (OCR) er slått av i innstillingene',
      };
    case 'failed':
      return {
        color: 'danger',
        icon: <ExclamationmarkTriangleIcon aria-hidden />,
        description: getFailedDescription(status.failedPages, status.pageCount, status.hasWords),
      };
  }
};

const getFailedDescription = (failedPages: number, pageCount: number, hasWords: boolean): string => {
  const failed =
    pageCount > 1
      ? `Tekstgjenkjenning (OCR) feilet på ${failedPages.toString(10)} av ${pageCount.toString(10)} sider`
      : 'Tekstgjenkjenning (OCR) feilet';

  return hasWords ? `${failed}. Tekst fra OCR på de andre sidene kan inneholde feil. ${CONFIDENCE_LEGEND}` : failed;
};
