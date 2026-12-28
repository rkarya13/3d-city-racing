import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { GUARDIANS, type Graphics, type PresetName, type View } from '../scene/engine';
import { cn } from '../utils/cn';
import type { Shape } from '../stage';

function Choice<T extends string>({ label, value, options, onPick, hint }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void; hint?: string }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1.5 flex items-baseline justify-between text-[14px] font-bold">
        {label}
        {hint && <span className="text-[13px] font-medium opacity-70">{hint}</span>}
      </p>
      <div className="seg">
        {options.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onPick(id)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, format, onPick }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onPick: (v: number) => void }) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <label className="block">
      <span className="mb-1 flex items-baseline justify-between text-[14px] font-bold">
        {label}
        <span className="font-mono text-[13px] opacity-80">{format(value)}</span>
      </span>
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--fill' as string]: `${fill}%` }}
        onChange={(e) => onPick(Number(e.target.value))}
      />
    </label>
  );
}

/** The ten guardians and the one who waits behind them. */
function Hunt({ beaten, onStartOver }: { beaten: number[]; onStartOver: () => void }) {
  const [sure, setSure] = useState(false);
  const last = beaten.length >= GUARDIANS.length;
  return (
    <section aria-label="Guardians">
      <h3 className="mb-2 flex items-baseline justify-between text-[16px] font-black">
        Guardians
        <span className="text-[14px] font-medium opacity-80">{beaten.length} of {GUARDIANS.length} beaten</span>
      </h3>
      <ul className="grid grid-cols-2 gap-x-3 text-[14px]">
        {GUARDIANS.map((g, i) => {
          const done = beaten.includes(i);
          return (
            <li key={g.name} className={cn('flex min-h-8 items-center gap-2', done && 'opacity-55')}>
              <span aria-hidden className="h-3 w-3 shrink-0 rotate-45" style={done ? { background: g.color } : { boxShadow: `inset 0 0 0 2px ${g.color}` }} />
              <span className={cn('font-bold', done && 'line-through')}>{g.name}</span>
              {done && <span className="sr-only">beaten</span>}
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-[14px] leading-snug opacity-85">
        {last ? 'Homura waits at the next gate.' : 'Beat all ten and Homura, the last boss, takes the next gate.'}
      </p>
      <button
        type="button"
        onClick={() => (sure ? onStartOver() : setSure(true))}
        className="mt-2.5 min-h-11 w-full cursor-pointer bg-paper/10 px-3 text-left text-[14px] font-bold hover:bg-paper/20"
      >
        {sure ? 'Tap again to forget every victory' : 'Start the hunt over'}
      </button>
    </section>
  );
}

const KEYS: [string, string][] = [
  ['WASD', 'Move'], ['Shift', 'Dash, hold to sprint'], ['Click or J', 'Slash'], ['Space', 'Jump, leap at a guardian, climb out of water'],
  ['Q or L', 'Azure Dragon Flash'], ['V', '1st or 3rd person'], ['C', 'Cinematic camera'], ['F', 'Fullscreen'],
  ['R', 'Horizontal or vertical'], ['P', 'Freeze time'], ['H', 'Hide controls'],
];

interface Props {
  view: View;
  shape: Shape;
  auto: boolean;
  frozen: boolean;
  flashes: boolean;
  touch: boolean;
  gfx: Graphics | null;
  preset: PresetName | 'Custom';
  fps: number;
  onView: (v: View) => void;
  onShape: (s: Shape) => void;
  onAuto: (v: boolean) => void;
  onFrozen: (v: boolean) => void;
  onFlashes: (v: boolean) => void;
  onPreset: (p: PresetName) => void;
  onGfx: (patch: Partial<Graphics>) => void;
  beaten: number[];
  onStartOver: () => void;
  onHide: () => void;
  onClose: () => void;
}

export function GameMenu({ view, shape, auto, frozen, flashes, touch, gfx, preset, fps, onView, onShape, onAuto, onFrozen, onFlashes, onPreset, onGfx, beaten, onStartOver, onHide, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const onOff: [string, string][] = [['on', 'On'], ['off', 'Off']];
  const flag = (v: boolean) => (v ? 'on' : 'off');
  const presets: PresetName[] = ['Low', 'Medium', 'High', 'Ultra'];
  return (
    <div className="absolute inset-0 z-20 flex justify-end bg-ink/35" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        tabIndex={-1}
        className="safe menu-in h-full w-[min(100%,392px)] overflow-y-auto overscroll-contain bg-ink/95 outline-none"
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-[20px] font-black">Paused</h2>
          <button type="button" aria-label="Close menu" onClick={onClose} className="grid h-11 w-11 cursor-pointer place-items-center hover:bg-plum"><X size={21} /></button>
        </div>
        <div className="grid gap-4">
          <Hunt beaten={beaten} onStartOver={onStartOver} />
          <hr className="border-paper/15" />
          <Choice label="Camera" value={view} options={[['third', '3rd person'], ['first', '1st person'], ['cinema', 'Cinematic']]} onPick={onView} />
          <Choice label="Screen" value={shape} options={[['horizontal', 'Horizontal'], ['vertical', 'Vertical']]} onPick={onShape} />
          <Choice label="Autopilot" value={flag(auto)} options={onOff} onPick={(v) => onAuto(v === 'on')} />
          <Choice label="Impact flashes and shake" value={flag(flashes)} options={onOff} onPick={(v) => onFlashes(v === 'on')} />
          <Choice label="Freeze time after closing" value={flag(frozen)} options={onOff} onPick={(v) => onFrozen(v === 'on')} />
          <button type="button" onClick={onHide} className="min-h-11 cursor-pointer bg-paper/10 px-3 text-left text-[14px] font-bold hover:bg-paper/20">Hide controls and keep playing</button>

          <hr className="mt-2 border-paper/15" />
          <h3 className="text-[16px] font-black">Graphics</h3>
          {gfx ? (
            <>
              <div role="group" aria-label="Quality preset">
                <p className="mb-1.5 text-[14px] font-bold">Preset</p>
                <div className="seg">
                  {presets.map((p) => (
                    <button key={p} type="button" aria-pressed={preset === p} onClick={() => onPreset(p)}>{p}</button>
                  ))}
                </div>
              </div>
              <Slider
                label="Resolution scale"
                value={gfx.scale}
                min={0.5}
                max={2}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onPick={(v) => onGfx({ scale: v })}
              />
              <Choice
                label="Anti-aliasing"
                value={String(gfx.msaa) as '0' | '2' | '4'}
                options={[['0', 'Off'], ['2', '2×'], ['4', '4×']]}
                onPick={(v) => onGfx({ msaa: Number(v) as 0 | 2 | 4 })}
              />
              <Choice label="Shadows" value={flag(gfx.shadows)} options={onOff} onPick={(v) => onGfx({ shadows: v === 'on' })} />
              {gfx.shadows && (
                <Choice
                  label="Shadow resolution"
                  value={String(gfx.shadowSize) as '1024' | '2048'}
                  options={[['1024', '1k'], ['2048', '2k']]}
                  onPick={(v) => onGfx({ shadowSize: Number(v) })}
                />
              )}
              <Choice label="Sun light shafts" value={flag(gfx.rays)} options={onOff} onPick={(v) => onGfx({ rays: v === 'on' })} />
              <Slider label="Glow" value={gfx.bloom} min={0} max={1.2} step={0.05} format={(v) => v.toFixed(2)} onPick={(v) => onGfx({ bloom: v })} />
              <Slider
                label="Grass and foliage"
                value={gfx.density}
                min={0.15}
                max={1}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onPick={(v) => onGfx({ density: v })}
              />
              <Choice
                label="View distance"
                value={String(gfx.reach) as '2' | '3' | '4'}
                options={[['2', 'Near'], ['3', 'Far'], ['4', 'Furthest']]}
                onPick={(v) => onGfx({ reach: Number(v) })}
              />
              <p className="text-[14px] font-bold">
                <span className="opacity-70">Frame rate </span>
                <span className="font-mono">{fps > 0 ? `${fps} fps` : 'measuring…'}</span>
              </p>
            </>
          ) : (
            <p className="text-[14px] opacity-70">Graphics appear once the forest has loaded.</p>
          )}
        </div>

        {!touch && (
          <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-[14px]">
            {KEYS.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-bold">{k}</dt>
                <dd className="opacity-85">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
