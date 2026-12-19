// Reader tap and touch-gesture policy shared by the Web adapter and host tests.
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
  if (x < input.viewportWidth * 0.28) return 'prev';
  if (x > input.viewportWidth * 0.72) return 'next';
  return 'toolbar';
}

export function shouldStopPaginatedTouch(flow, phase, moved) {
  if (flow !== 'paginated') return false;
  if (phase === 'move') return true;
  return phase === 'end' && moved;
}
