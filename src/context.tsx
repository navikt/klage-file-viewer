import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import type { HighlightStorage } from '@/files/pdf/highlights/storage-contract';

/** The server responded with a non-2xx status code. */
export interface HttpFetchErrorInfo {
  type: 'http';
  url: string;
  status: number;
  body: string;
}

/**
 * The request failed without a usable HTTP response (e.g. network failure, CORS, invalid response headers).
 * Browsers intentionally hide the underlying cause from JavaScript; it is only visible in the browser console.
 */
export interface NetworkFetchErrorInfo {
  type: 'network';
  url: string;
  error: Error;
}

export type FetchErrorInfo = HttpFetchErrorInfo | NetworkFetchErrorInfo;

enum ThemeMode {
  Light = 'light',
  Dark = 'dark',
}

interface KlageFileViewerConfig extends Omit<Props, 'children'> {
  standalone: boolean;
  traceName: string | undefined;
  invertColors: boolean;
  setInvertColors: (value: boolean) => void;
  smoothScrolling: boolean;
  setSmoothScrolling: (value: boolean) => void;
  antiAliasing: boolean;
  setAntiAliasing: (value: boolean) => void;
  ocr: boolean;
  setOcr: (value: boolean) => void;
  /** Turn images and scanned pages so their text is upright. Needs OCR. */
  autoRotate: boolean;
  setAutoRotate: (value: boolean) => void;
}

const INVERT_COLORS_STORAGE_KEY = 'klage-file-viewer/settings/invert-colors-in-dark-mode';
const SMOOTH_SCROLLING_STORAGE_KEY = 'klage-file-viewer/settings/smooth-scrolling';
const ANTI_ALIASING_STORAGE_KEY = 'klage-file-viewer/settings/anti-aliasing';
const OCR_STORAGE_KEY = 'klage-file-viewer/settings/ocr';
const AUTO_ROTATE_STORAGE_KEY = 'klage-file-viewer/settings/auto-rotate';

const readInvertColorsSetting = (): boolean => {
  try {
    // If not explicitly set to 'false', we treat the setting as enabled.
    return localStorage.getItem(INVERT_COLORS_STORAGE_KEY) !== 'false';
  } catch {
    // Ignore errors (e.g. localStorage unavailable).
  }

  return true;
};

const readSmoothScrollingSetting = (): boolean => {
  try {
    // If not explicitly set to 'false', we treat the setting as enabled.
    return localStorage.getItem(SMOOTH_SCROLLING_STORAGE_KEY) !== 'false';
  } catch {
    // Ignore errors (e.g. localStorage unavailable).
  }

  return true;
};

const readAntiAliasingSetting = (): boolean => {
  try {
    // If not explicitly set to 'false', we treat the setting as enabled.
    return localStorage.getItem(ANTI_ALIASING_STORAGE_KEY) !== 'false';
  } catch {
    // Ignore errors (e.g. localStorage unavailable).
  }

  return true;
};

const readOcrSetting = (): boolean => {
  try {
    // If not explicitly set to 'false', we treat the setting as enabled.
    return localStorage.getItem(OCR_STORAGE_KEY) !== 'false';
  } catch {
    // Ignore errors (e.g. localStorage unavailable).
  }

  return true;
};

const readAutoRotateSetting = (): boolean => {
  try {
    // If not explicitly set to 'false', we treat the setting as enabled.
    return localStorage.getItem(AUTO_ROTATE_STORAGE_KEY) !== 'false';
  } catch {
    // Ignore errors (e.g. localStorage unavailable).
  }

  return true;
};

const DEFAULT_CONFIG: KlageFileViewerConfig = {
  standalone: false,
  traceName: undefined,
  theme: ThemeMode.Light,
  invertColors: true,
  setInvertColors: () => undefined,
  smoothScrolling: true,
  setSmoothScrolling: () => undefined,
  antiAliasing: true,
  setAntiAliasing: () => undefined,
  ocr: true,
  setOcr: () => undefined,
  autoRotate: true,
  setAutoRotate: () => undefined,
};

const FileViewerConfigContext = createContext<KlageFileViewerConfig>(DEFAULT_CONFIG);

export const useFileViewerConfig = (): KlageFileViewerConfig => useContext(FileViewerConfigContext);

/** `true` when PDF pages are shown colour-inverted. Images are never inverted. */
export const usePdfColorsInverted = (): boolean => {
  const { theme, invertColors } = useFileViewerConfig();

  return invertColors && theme === ThemeMode.Dark;
};

export interface KlageFileViewerProviderProps {
  /** When `true`, shows all fit options (fit-to-width, fit-to-page). When `false` (default), hides options that depend on a fixed container width. */
  standalone?: boolean;
  /** Optional name used as the `component.instance` attribute on OpenTelemetry spans. Useful for differentiating multiple instances of the viewer. */
  traceName?: string;
  theme: 'light' | 'dark';
  /** Called when a file fetch fails. */
  onFetchError?: (error: FetchErrorInfo) => void;
  /** Where marker highlights are stored. Marker highlighting is unavailable without it. */
  highlightStorage?: HighlightStorage;
  /** Optional component rendered inside the error alert alongside the default reload button. */
  errorComponent?: React.ComponentType<{ refresh: () => void }>;
  /** Common passwords to automatically try when a PDF is password-protected. */
  commonPasswords?: string[];
}

interface Props extends KlageFileViewerProviderProps {
  children: ReactNode;
}

export const FileViewerProvider = ({
  standalone = false,
  traceName,
  onFetchError,
  highlightStorage,
  errorComponent,
  commonPasswords,
  theme,
  children,
}: Props) => {
  const [invertColors, setInvertColorsState] = useState<boolean>(() => readInvertColorsSetting());
  const [smoothScrolling, setSmoothScrollingState] = useState<boolean>(() => readSmoothScrollingSetting());
  const [antiAliasing, setAntiAliasingState] = useState<boolean>(() => readAntiAliasingSetting());
  const [ocr, setOcrState] = useState<boolean>(() => readOcrSetting());
  const [autoRotate, setAutoRotateState] = useState<boolean>(() => readAutoRotateSetting());

  const setInvertColors = useCallback((newValue: boolean) => {
    setInvertColorsState(newValue);

    try {
      localStorage.setItem(INVERT_COLORS_STORAGE_KEY, newValue ? 'true' : 'false');
    } catch (error) {
      if (error instanceof Error) {
        console.warn('Could not save setting to localStorage', error);
      } else {
        console.warn('Could not save setting to localStorage');
      }
    }
  }, []);

  const setSmoothScrolling = useCallback((newValue: boolean) => {
    setSmoothScrollingState(newValue);

    try {
      localStorage.setItem(SMOOTH_SCROLLING_STORAGE_KEY, newValue ? 'true' : 'false');
    } catch (error) {
      if (error instanceof Error) {
        console.warn('Could not save setting to localStorage', error);
      } else {
        console.warn('Could not save setting to localStorage');
      }
    }
  }, []);

  const setAntiAliasing = useCallback((newValue: boolean) => {
    setAntiAliasingState(newValue);

    try {
      localStorage.setItem(ANTI_ALIASING_STORAGE_KEY, newValue ? 'true' : 'false');
    } catch (error) {
      if (error instanceof Error) {
        console.warn('Could not save setting to localStorage', error);
      } else {
        console.warn('Could not save setting to localStorage');
      }
    }
  }, []);

  const setOcr = useCallback((newValue: boolean) => {
    setOcrState(newValue);

    try {
      localStorage.setItem(OCR_STORAGE_KEY, newValue ? 'true' : 'false');
    } catch (error) {
      if (error instanceof Error) {
        console.warn('Could not save setting to localStorage', error);
      } else {
        console.warn('Could not save setting to localStorage');
      }
    }
  }, []);

  const setAutoRotate = useCallback((newValue: boolean) => {
    setAutoRotateState(newValue);

    try {
      localStorage.setItem(AUTO_ROTATE_STORAGE_KEY, newValue ? 'true' : 'false');
    } catch (error) {
      if (error instanceof Error) {
        console.warn('Could not save setting to localStorage', error);
      } else {
        console.warn('Could not save setting to localStorage');
      }
    }
  }, []);

  const config = useMemo<KlageFileViewerConfig>(
    () => ({
      standalone,
      traceName,
      onFetchError,
      highlightStorage,
      errorComponent,
      commonPasswords,
      theme,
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
    }),
    [
      standalone,
      traceName,
      onFetchError,
      highlightStorage,
      errorComponent,
      commonPasswords,
      theme,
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
    ],
  );

  return <FileViewerConfigContext.Provider value={config}>{children}</FileViewerConfigContext.Provider>;
};
