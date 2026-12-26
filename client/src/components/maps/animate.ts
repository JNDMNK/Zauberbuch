/** Bremst Animationen auf schwachen Geräten: Kommt das nächste Bild nach dem Zeichnen spät, wird der Takt langsamer */
export function pacer(fps: number) {
  let last = 0, late = 0, fresh = false;
  return (now: number) => {
    if (fresh) ((late += (Math.min(200, now - last) - late) * 0.3), (fresh = false));
    if (now - last < Math.max(1000 / fps, late > 40 ? Math.min(250, late * 4) : 0) - 4) return false;
    last = now;
    return (fresh = true);
  };
}

/** Zeichnet in festem Takt, nur solange die Fläche zu sehen ist */
export function animate(cv: HTMLCanvasElement, fps: number, draw: (seconds: number, now: number) => void) {
  const due = pacer(fps);
  let raf = 0, visible = true;
  const frame = (now: number) => {
    raf = visible ? requestAnimationFrame(frame) : 0;
    if (due(now)) draw(now / 1000, now);
  };
  const seen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  });
  seen.observe(cv);
  raf = requestAnimationFrame(frame);
  return () => (cancelAnimationFrame(raf), seen.disconnect());
}
