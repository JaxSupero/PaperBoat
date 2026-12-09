import { ReaderSettings, ReaderTheme, ReaderFlow, defaultReaderSettings } from '../model/ReaderModels';

export function boundedProgress(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function normalizeSettings(value: ReaderSettings): ReaderSettings {
  const defaults: ReaderSettings = defaultReaderSettings();
  const fontSize: number = Number.isFinite(value.fontSize) ? Math.max(14, Math.min(36, value.fontSize)) : defaults.fontSize;
  const lineHeight: number = Number.isFinite(value.lineHeight) ? Math.max(1.2, Math.min(2.4, value.lineHeight)) : defaults.lineHeight;
  const theme: ReaderTheme = value.theme === 'dark' || value.theme === 'sepia' ? value.theme : 'paper';
  const flow: ReaderFlow = value.flow === 'scrolled' ? 'scrolled' : 'paginated';
  return { fontSize: fontSize, lineHeight: lineHeight, theme: theme, flow: flow };
}
