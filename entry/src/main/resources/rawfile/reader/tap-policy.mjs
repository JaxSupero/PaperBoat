// Reader tap and touch-gesture policy shared by the Web adapter and host tests.
const readerTapActions = new Set(['prev', 'next', 'toolbar', 'toc', 'bookmarks', 'search', 'settings', 'none']);
const defaultTapZones = ['prev', 'toolbar', 'next', 'prev', 'toolbar', 'next', 'prev', 'toolbar', 'next'];

export function normalizeReaderControls(value) {
  // Absence identifies older hosts whose 28% / 72% hit regions must stay intact.
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const tapZones = defaultTapZones.slice();
  if (Array.isArray(value.tapZones) && value.tapZones.length === 9) {
    for (let index = 0; index < 9; index++) {
      if (readerTapActions.has(value.tapZones[index])) tapZones[index] = value.tapZones[index];
    }
  }
  return { tapZones, keyboardEnabled: value.keyboardEnabled !== false };
}

export function isReaderInputTarget(target) {
  const element = target?.nodeType === 1 ? target : target?.parentElement;
  return !!element && (element.isContentEditable === true || !!element.closest?.(
    'input, textarea, select, button, a[href], summary, [contenteditable]:not([contenteditable="false"]), ' +
    '[role="textbox"], [role="combobox"], [role="listbox"], [role="slider"], [role="spinbutton"], [role="button"]'));
}

export function readerKeyAction(input) {
  if (!input || input.enabled === false || input.interactive || input.selected || input.defaultPrevented ||
      input.isComposing || input.ctrlKey || input.altKey || input.metaKey || input.shiftKey) return '';
  if (['ArrowRight', 'PageDown', ' '].includes(input.key)) return 'next';
  if (['ArrowLeft', 'PageUp'].includes(input.key)) return 'prev';
  return '';
}

export function classifyReaderTap(input) {
  if (!input || !Number.isFinite(input.startX) || !Number.isFinite(input.startY) ||
      !Number.isFinite(input.endX) || !Number.isFinite(input.endY) ||
      !Number.isFinite(input.startTime) || !Number.isFinite(input.endTime) ||
      !Number.isFinite(input.viewportWidth) || input.viewportWidth <= 0) return '';
  if (input.selected || input.interactive || input.primary === false) return '';
  const elapsed = input.endTime - input.startTime;
  if (elapsed < 0 || elapsed > 400) return '';
  const deltaX = input.endX - input.startX;
  const deltaY = input.endY - input.startY;
  if (deltaX * deltaX + deltaY * deltaY > 144) return '';
  const x = input.endX;
  if (input.controls) {
    if (!Number.isFinite(input.viewportHeight) || input.viewportHeight <= 0 || x < 0 || x >= input.viewportWidth ||
        input.endY < 0 || input.endY >= input.viewportHeight) return '';
    const controls = normalizeReaderControls(input.controls);
    if (!controls) return '';
    const index = Math.floor(input.endY / input.viewportHeight * 3) * 3 + Math.floor(x / input.viewportWidth * 3);
    const action = controls.tapZones[index];
    return action === 'none' ? '' : action;
  }
  if (x < input.viewportWidth * 0.28) return 'prev';
  if (x > input.viewportWidth * 0.72) return 'next';
  return 'toolbar';
}

export function shouldStopPaginatedTouch(flow, phase, moved) {
  if (flow !== 'paginated') return false;
  if (phase === 'move') return true;
  return phase === 'end' && moved;
}

// A swipe is separate from the nine-region tap map. It always means physical
// horizontal navigation and is finally arbitrated by the native reader host.
export function classifyReaderSwipe(input) {
  if (!input || input.flow !== 'paginated' || input.selected || input.interactive ||
      input.cancelled || input.multitouch || input.primary === false) return '';
  for (const key of ['startX', 'startY', 'endX', 'endY', 'startTime', 'endTime', 'viewportWidth']) {
    if (!Number.isFinite(input[key])) return '';
  }
  if (input.viewportWidth <= 0) return '';
  const elapsed = input.endTime - input.startTime;
  if (elapsed < 0 || elapsed > 420) return '';
  const dx = input.endX - input.startX;
  const dy = input.endY - input.startY;
  const threshold = Math.max(36, Math.min(72, input.viewportWidth * .12));
  if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.7) return '';
  const forward = input.rtl ? dx > 0 : dx < 0;
  return forward ? 'next' : 'prev';
}
