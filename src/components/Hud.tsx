import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { Eye, Maximize, Menu, Minimize, Navigation, RectangleHorizontal, RectangleVertical, User } from 'lucide-react';
import type { Action, HudState, View } from '../scene/engine';
import type { Shape } from '../stage';
import { cn } from '../utils/cn';

/** After a mouse click, give the keyboard back to the game; keyboard users keep their focus. */
const release = (e: React.MouseEvent<HTMLButtonElement>) => {
  if (e.detail > 0) e.currentTarget.blur();
};

const scale = (v: number): CSSProperties => ({ transform: `scaleX(${v})` });

function Meter({ value, label, fill, className, ticks }: { value: number; label: string; fill: string; className?: string; ticks?: number[] }) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      className={cn('bar cut', className)}
    >
      <i className="lag" style={scale(value)} />
      <i className="now" style={{ ...scale(value), background: fill }} />
      {ticks?.map((t) => <i key={t} className="tick" style={{ left: `${t * 100}%` }} />)}
    </div>
  );
}

const ACTIONS: { id: Action; kanji: string; label: string; keys: string }[] = [
  { id: 'slash', kanji: '斬', label: 'Slash', keys: 'J' },
  { id: 'dash', kanji: '駆', label: 'Dash', keys: 'K' },
  { id: 'leap', kanji: '跳', label: 'Leap', keys: 'Space' },
  { id: 'art', kanji: '奥', label: 'Flash', keys: 'L' },
];

function ActionTile({ a, spirit, onAct }: { a: (typeof ACTIONS)[number]; spirit: number; onAct: (a: Action) => void }) {
  const [hit, setHit] = useState(false);
  const art = a.id === 'art';
  const ready = art && spirit >= 1;
  const fire = () => {
    onAct(a.id);
    setHit(true);
    window.setTimeout(() => setHit(false), 110);
  };
  return (
    <button
      type="button"
      aria-label={art ? `Azure Dragon Flash, ${ready ? 'ready' : `${Math.round(spirit * 100)}% charged`}` : a.label}
      data-ready={ready}
      data-hit={hit}
      // act on press, not release, so attacks feel immediate; keep focus on the page
      onPointerDown={(e) => {
        e.preventDefault();
        fire();
      }}
      onClick={(e) => { if (e.detail === 0) fire(); }}
      className="tile cut h-[62px] w-[60px] @3xl:h-[70px] @3xl:w-[74px]"
    >
      {art && <span aria-hidden className="absolute inset-0 origin-bottom bg-azure transition-transform duration-200" style={{ transform: `scaleY(${spirit})`, opacity: ready ? 1 : 0.45 }} />}
      <span className="uncut relative flex h-full flex-col items-center justify-center gap-1 leading-none">
        <span aria-hidden className="kanji text-[26px] @3xl:text-[29px]">{a.kanji}</span>
        <span className="text-[12px] font-bold">
          {a.label}
          <span className="ml-1 hidden opacity-65 pointer-fine:@3xl:inline">{a.keys}</span>
        </span>
      </span>
    </button>
  );
}

function Tool({ label, onClick, expanded, children }: { label: string; onClick: () => void; expanded?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-expanded={expanded} onClick={(e) => { release(e); onClick(); }} className="tile cut grid h-11 min-w-11 place-items-center px-2">
      <span className="uncut flex items-center gap-2 text-[14px] font-bold">{children}</span>
    </button>
  );
}

/** Thumb stick for touch screens. `turned` means the stage is drawn a quarter turn round. */
function Stick({ turned, onMove }: { turned: boolean; onMove: (x: number, y: number) => void }) {
  const base = useRef<HTMLDivElement>(null);
  const id = useRef<number | null>(null);
  const [k, setK] = useState({ x: 0, y: 0 });
  useEffect(() => () => onMove(0, 0), [onMove]);
  const track = (e: RPointerEvent) => {
    if (id.current !== e.pointerId || !base.current) return;
    const r = base.current.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    if (turned) [x, y] = [y, -x];
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    setK({ x, y });
    onMove(x, -y);
  };
  const end = (e: RPointerEvent) => {
    if (id.current !== e.pointerId) return;
    id.current = null;
    setK({ x: 0, y: 0 });
    onMove(0, 0);
  };
  return (
    <div
      ref={base}
      aria-hidden
      data-stick
      onPointerDown={(e) => {
        id.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        track(e);
      }}
      onPointerMove={track}
      onPointerUp={end}
      onPointerCancel={end}
      className="pointer-events-auto relative h-[124px] w-[124px] shrink-0 touch-none rounded-full bg-ink/50 shadow-[inset_0_0_0_2px_rgb(255_241_216/0.28)]"
    >
      <span
        className="absolute left-1/2 top-1/2 h-[52px] w-[52px] rounded-full bg-paper/90"
        style={{ transform: `translate(calc(-50% + ${k.x * 36}px), calc(-50% + ${k.y * 36}px))` }}
      />
    </div>
  );
}

function hintFor(hud: HudState, touch: boolean, canCapture: boolean) {
  if (hud.swimming) return 'You are in the river. Swim with the sticks, Space climbs out.';
  if (hud.auto) return 'Autopilot is on. Move or attack to take over.';
  if (hud.view === 'cinema') return touch ? 'Cinematic camera. Drag to go back to third person.' : 'Cinematic camera. Press V to go back to third person.';
  if (touch) return 'Stick to move, push it all the way to run. Drag to look.';
  if (hud.locked) return 'WASD to move, hold Shift to sprint. Esc frees the mouse.';
  return canCapture ? 'WASD to move, hold Shift to sprint. Click to aim with the mouse.' : 'WASD to move, hold Shift to sprint. Drag to look, click to slash.';
}

interface Props {
  hud: HudState;
  touch: boolean;
  turned: boolean;
  canCapture: boolean;
  shape: Shape;
  fullscreen: boolean;
  menuOpen: boolean;
  onAct: (a: Action) => void;
  onStick: (x: number, y: number) => void;
  onView: (v: View) => void;
  onShape: (s: Shape) => void;
  onFullscreen: () => void;
  onMenu: () => void;
}

export function Hud({ hud, touch, turned, canCapture, shape, fullscreen, menuOpen, onAct, onStick, onView, onShape, onFullscreen, onMenu }: Props) {
  const text = hintFor(hud, touch, canCapture);
  const [hint, setHint] = useState(true);
  useEffect(() => {
    setHint(true);
    const id = window.setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(id);
  }, [text]);
  const first = hud.view === 'first';
  const other: Shape = shape === 'horizontal' ? 'vertical' : 'horizontal';

  return (
    <div className="safe pointer-events-none absolute inset-0 flex flex-col justify-between">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-5 gap-y-3 @3xl:grid-cols-[minmax(0,230px)_minmax(0,1fr)_auto]">
        <div className="min-w-0 pl-1 pt-0.5">
          <p className="on-sky flex items-baseline gap-2 text-[16px] font-black leading-none">
            <span aria-hidden className="kanji text-[22px]">蓮</span>
            Ren
          </p>
          <Meter value={hud.hero} label="Ren health" fill="linear-gradient(90deg,#fff1d8,#ffd27a)" className="ml-1 mt-2 h-3" />
          <Meter value={hud.spirit} label="Spirit" fill="linear-gradient(90deg,#2a7de0,#5fd3ff)" className="mt-1.5 h-1.5 w-[86%]" />
        </div>

        <div className="order-3 col-span-2 min-w-0 @3xl:order-none @3xl:col-span-1 @3xl:px-4">
          {hud.engaged ? (
            <div className="mx-auto max-w-[460px] pl-1 pt-0.5">
              <p className="on-sky flex items-baseline gap-2 text-[16px] font-black leading-none">
                <span aria-hidden className="kanji text-[22px]">{hud.kanji}</span>
                {hud.name}
              </p>
              <Meter value={hud.dragon} label={`${hud.name} health`} ticks={[1 / 3, 2 / 3]} fill={`linear-gradient(90deg,${hud.bar[0]},${hud.bar[1]})`} className="ml-1 mt-2 h-3" />
            </div>
          ) : (
            <div className="flex @3xl:justify-center">
              <div className="cut bg-ink/75 px-4 py-2">
                <div className="uncut flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] font-bold">
              {hud.way && (
                <span className="flex items-center gap-2">
                  <Navigation aria-hidden size={18} className="fill-paper" style={{ transform: `rotate(${hud.way.turn - 45}deg)` }} />
                  <span>{hud.way.name}, {hud.way.dist} m</span>
                </span>
              )}
              <span className="font-medium opacity-90">{hud.beaten.length} of 10 beaten</span>
              <span className="font-medium opacity-90">{hud.region}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex gap-1.5 pr-1">
          <Tool label={hud.view === 'third' ? 'Switch to first person (V)' : 'Switch to third person (V)'} onClick={() => onView(hud.view === 'third' ? 'first' : 'third')}>
            {first ? <Eye size={19} /> : <User size={19} />}
            <span className="hidden @3xl:inline">{first ? '1st person' : hud.view === 'cinema' ? 'Cinematic' : '3rd person'}</span>
          </Tool>
          <Tool label={`Switch to ${other} view (R)`} onClick={() => onShape(other)}>{shape === 'horizontal' ? <RectangleHorizontal size={20} /> : <RectangleVertical size={20} />}</Tool>
          <Tool label={fullscreen ? 'Leave fullscreen (F)' : 'Fullscreen (F)'} onClick={onFullscreen}>{fullscreen ? <Minimize size={19} /> : <Maximize size={19} />}</Tool>
          <Tool label="Menu (M)" expanded={menuOpen} onClick={onMenu}><Menu size={20} /></Tool>
        </div>
      </div>

      {first && !hud.auto && (
        <span aria-hidden className="absolute left-1/2 top-1/2 h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rotate-45 bg-paper shadow-[0_0_0_1.5px_rgb(29_15_40/0.75)]" />
      )}

      <div>
        <p className={cn('on-sky appear mx-auto mb-3 max-w-[44ch] text-balance text-center text-[14px] leading-snug', hint ? 'opacity-100' : 'opacity-0')}>{text}</p>
        <div className="flex items-end justify-between gap-3">
          {touch && !hud.auto ? <Stick turned={turned} onMove={onStick} /> : <span />}
          <div className={cn('pointer-events-auto grid gap-1.5 pr-2', touch ? 'grid-cols-2 @lg:grid-cols-4' : 'grid-cols-4')}>
            {ACTIONS.map((a) => <ActionTile key={a.id} a={a} spirit={hud.spirit} onAct={onAct} />)}
          </div>
        </div>
      </div>
    </div>
  );
}
