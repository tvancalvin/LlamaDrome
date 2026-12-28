/* Size the backing store for the current CSS size and display scale. */
export function syncCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width, height, dpr };
}

/* Leave room for the now-playing badge at the top and the mode bar at the bottom. */
export function plotMargins(width: number, height: number) {
  const side = Math.max(16, Math.min(34, width * 0.035));
  const top = Math.max(56, Math.min(92, height * 0.105));
  const bottom = Math.max(62, Math.min(92, height * 0.12));
  const plotW = Math.max(1, width - side * 2);
  const plotH = Math.max(1, height - top - bottom);
  return { side, top, bottom, plotW, plotH };
}
