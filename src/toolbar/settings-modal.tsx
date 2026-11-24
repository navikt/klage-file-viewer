import { HelpText, Modal, Switch } from '@navikt/ds-react';
import { useFileViewerConfig } from '@/context';
import { ScaleSettings } from '@/scale/scale';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal = ({ open, onClose }: SettingsModalProps) => {
  const {
    invertColors,
    setInvertColors,
    smoothScrolling,
    setSmoothScrolling,
    antiAliasing,
    setAntiAliasing,
    ocr,
    setOcr,
    autoRotate,
    setAutoRotate,
  } = useFileViewerConfig();

  return (
    <Modal
      open={open}
      onClose={onClose}
      header={{ heading: 'Innstillinger' }}
      className="w-fit max-w-[calc(100%-2rem)] whitespace-normal"
      closeOnBackdropClick
    >
      <Modal.Body>
        <Switch
          checked={invertColors}
          onChange={(e) => {
            setInvertColors(e.target.checked);
          }}
        >
          <div className="flex flex-row items-center gap-2">
            <span>Inverter PDF-farger i mørk modus</span>
            <HelpText>Har bare effekt i mørk modus. Gjør alle PDFer mørke.</HelpText>
          </div>
        </Switch>

        <Switch
          checked={smoothScrolling}
          onChange={(e) => {
            setSmoothScrolling(e.target.checked);
          }}
        >
          Animert/jevn skrolling
        </Switch>

        <Switch
          checked={antiAliasing}
          onChange={(e) => {
            setAntiAliasing(e.target.checked);
          }}
        >
          <div className="flex flex-row items-center gap-2">
            <span>Anti-aliasing på bilder og PDFer</span>
            <HelpText>Når av, vises piksler skarpt uten utjevning. Nyttig for skannede dokumenter.</HelpText>
          </div>
        </Switch>

        <Switch
          checked={ocr}
          onChange={(e) => {
            setOcr(e.target.checked);
          }}
        >
          <div className="flex flex-row items-center gap-2">
            <span>Tekstgjenkjenning (OCR)</span>
            <HelpText>
              Gjenkjenner tekst i bilder og skannede PDFer, slik at den kan markeres, kopieres og søkes i. Tekst fra OCR
              kan inneholde feil.
            </HelpText>
          </div>
        </Switch>

        <Switch
          checked={autoRotate}
          disabled={!ocr}
          onChange={(e) => {
            setAutoRotate(e.target.checked);
          }}
        >
          <div className="flex flex-row items-center gap-2">
            <span>Roter skannede sider automatisk</span>
            <HelpText>
              Roterer bilder og skannede sider slik at teksten står riktig vei, med mindre du har rotert dem selv.
              Krever tekstgjenkjenning (OCR).
            </HelpText>
          </div>
        </Switch>

        <ScaleSettings />
      </Modal.Body>
    </Modal>
  );
};
