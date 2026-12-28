import { useCallback, useEffect, useState, type CSSProperties } from 'react';

export type Shape = 'horizontal' | 'vertical';

interface Stage { shape: Shape; turned: boolean; style: CSSProperties }

/**
 * Fit the requested shape into the window. A phone held the other way gets the
 * whole stage turned a quarter, so the player just turns the phone; a desktop
 * window gets a centred frame instead.
 */
function fit(want: Shape | null, touch: boolean, vw: number, vh: number): Stage {
  const natural: Shape = vw >= vh ? 'horizontal' : 'vertical';
  const shape = want ?? natural;
  const base: CSSProperties = { position: 'absolute' };
  if (shape === natural) return { shape, turned: false, style: { ...base, inset: 0 } };
  if (touch) {
    return {
      shape, turned: true,
      style: { ...base, left: 0, top: 0, width: vh, height: vw, transformOrigin: '0 0', transform: `translateX(${vw}px) rotate(90deg)` },
    };
  }
  const width = Math.floor(shape === 'vertical' ? Math.min(vw, vh * 0.5625) : vw);
  const height = Math.floor(shape === 'vertical' ? vh : Math.min(vh, vw * 0.5625));
  return { shape, turned: false, style: { ...base, width, height, left: Math.floor((vw - width) / 2), top: Math.floor((vh - height) / 2) } };
}

export function useStage(touch: boolean) {
  const [want, setWant] = useState<Shape | null>(null);
  const [size, setSize] = useState(() => [window.innerWidth, window.innerHeight]);
  useEffect(() => {
    const on = () => setSize([window.innerWidth, window.innerHeight]);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const stage = fit(want, touch, size[0], size[1]);
  const setShape = useCallback((s: Shape) => {
    setWant(s);
    holdOrientation(s);
  }, []);
  return { ...stage, setShape };
}

/** Phones in fullscreen can turn the real display; everywhere else fit() does the job. */
function holdOrientation(s: Shape) {
  const o = screen.orientation as ScreenOrientation & { lock?: (t: string) => Promise<void> };
  if (!document.fullscreenElement || !o?.lock) return;
  o.lock(s === 'horizontal' ? 'landscape' : 'portrait').catch(() => {});
}

type FsDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void; webkitFullscreenEnabled?: boolean };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };

export function useFullscreen(shape: Shape, onBlocked: () => void) {
  const doc = document as FsDoc;
  const current = () => Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
  const [on, setOn] = useState(current);
  useEffect(() => {
    const sync = () => setOn(current());
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);
  const toggle = useCallback(async () => {
    try {
      if (current()) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else doc.webkitExitFullscreen?.();
        return;
      }
      const el = document.documentElement as FsEl;
      if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else throw new Error('unsupported');
      holdOrientation(shape);
    } catch {
      onBlocked();
    }
  }, [shape, onBlocked]);
  return { on, toggle };
}
