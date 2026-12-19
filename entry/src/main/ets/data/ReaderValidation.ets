import {
  ReaderSettings, ReaderTheme, ReaderFlow, ReaderTypography, ReaderTextAlign, ReaderWritingMode, ReaderFontFamily,
  defaultReaderSettings, defaultReaderTypography
} from '../model/ReaderModels';

function boundedTypographyNumber(value: number, fallback: number, minimum: number, maximum: number): number {
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, value)) : fallback;
}

export function boundedProgress(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function normalizeTypography(value: ReaderTypography): ReaderTypography {
  const defaults: ReaderTypography = defaultReaderTypography();
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return defaults;

  const paragraphSpacing: number = boundedTypographyNumber(value.paragraphSpacing, defaults.paragraphSpacing, 0, 5);
  const letterSpacing: number = boundedTypographyNumber(value.letterSpacing, defaults.letterSpacing, -3, 7);
  const wordSpacing: number = boundedTypographyNumber(value.wordSpacing, defaults.wordSpacing, -3, 7);
  const fontWeight: number = Number.isFinite(value.fontWeight) ?
    Math.round(Math.max(100, Math.min(900, value.fontWeight)) / 100) * 100 : defaults.fontWeight;
  const headingScale: number = boundedTypographyNumber(value.headingScale, defaults.headingScale, 0.5, 2);
  const indent: number = !Number.isFinite(value.indent) ? defaults.indent :
    value.indent < 0 ? -0.5 : Math.min(8, value.indent);
  const sideMargin: number = boundedTypographyNumber(value.sideMargin, defaults.sideMargin, 0, 20);
  const topMargin: number = boundedTypographyNumber(value.topMargin, defaults.topMargin, 0, 200);
  const bottomMargin: number = boundedTypographyNumber(value.bottomMargin, defaults.bottomMargin, 0, 200);
  const maxColumnCount: number = value.maxColumnCount === 0 || value.maxColumnCount === 1 || value.maxColumnCount === 2 ?
    value.maxColumnCount : defaults.maxColumnCount;
  const columnThreshold: number = boundedTypographyNumber(value.columnThreshold, defaults.columnThreshold, 400, 1200);
  const textAlign: ReaderTextAlign = value.textAlign === 'auto' || value.textAlign === 'left' ||
    value.textAlign === 'center' || value.textAlign === 'right' || value.textAlign === 'justify' ?
    value.textAlign : defaults.textAlign;
  const writingMode: ReaderWritingMode = value.writingMode === 'auto' || value.writingMode === 'horizontal-tb' ||
    value.writingMode === 'vertical-rl' ? value.writingMode : defaults.writingMode;
  const fontFamily: ReaderFontFamily = value.fontFamily === 'book' || value.fontFamily === 'system' ||
    value.fontFamily === 'serif' || value.fontFamily === 'sans-serif' ? value.fontFamily : defaults.fontFamily;
  const customFontId: string = typeof value.customFontId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.customFontId) ?
    value.customFontId.toLowerCase() : defaults.customFontId;

  return {
    useBookStyles: value.useBookStyles === true,
    paragraphSpacing: paragraphSpacing,
    letterSpacing: letterSpacing,
    wordSpacing: wordSpacing,
    fontWeight: fontWeight,
    headingScale: headingScale,
    indent: indent,
    textAlign: textAlign,
    sideMargin: sideMargin,
    topMargin: topMargin,
    bottomMargin: bottomMargin,
    maxColumnCount: maxColumnCount,
    columnThreshold: columnThreshold,
    writingMode: writingMode,
    fontFamily: fontFamily,
    customFontId: customFontId
  };
}

export function normalizeSettings(value: ReaderSettings): ReaderSettings {
  const defaults: ReaderSettings = defaultReaderSettings();
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return defaults;
  const fontSize: number = Number.isFinite(value.fontSize) ? Math.max(14, Math.min(36, value.fontSize)) : defaults.fontSize;
  const lineHeight: number = Number.isFinite(value.lineHeight) ? Math.max(1.2, Math.min(2.4, value.lineHeight)) : defaults.lineHeight;
  const theme: ReaderTheme = value.theme === 'dark' || value.theme === 'sepia' ? value.theme : 'paper';
  const flow: ReaderFlow = value.flow === 'scrolled' ? 'scrolled' : 'paginated';
  const typography: ReaderTypography | undefined = value.typography;
  if (typography !== undefined && typography !== null && typeof typography === 'object' && !Array.isArray(typography)) {
    return {
      fontSize: fontSize,
      lineHeight: lineHeight,
      theme: theme,
      flow: flow,
      typography: normalizeTypography(typography)
    };
  }
  return { fontSize: fontSize, lineHeight: lineHeight, theme: theme, flow: flow };
}
