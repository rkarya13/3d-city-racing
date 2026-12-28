import { useCallback, useEffect, useRef, useState } from 'react';
import { createEngine, type Action, type Engine, type Graphics, type HudState, type PresetName, type View } from './scene/engine';
import { Hud } from './components/Hud';
import { GameMenu } from './components/GameMenu';
import { Cues, type Cue } from './components/Cues';
import { useFullscreen, useStage } from './stage';
import { cn } from './utils/cn';

const START: HudState = {
  hero: 1, dragon: 1, spirit: 0.3, auto: false, engaged: true, name: 'Kyubi', kanji: '九尾', beaten: [], bar: ['#c42f6e', '#ffb3d1'], swimming: false,
  view: 'third', frozen: false, locked: false, region: '', way: null, fps: 0,
};

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hud, setHud] = useState(START);
  const [cue, setCue] = useState<Cue | null>(null);
  const [bare, setBare] = useState(false);
  const [menu, setMenu] = useState(false);
  const [still, setStill] = useState(false);
  const [note, setNote] = useState('');
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches);
  const [flashes, setFlashes] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [gfx, setGfx] = useState<(Graphics & { preset: PresetName | 'Custom' }) | null>(null);
  const { shape, turned, style, setShape } = useStage(touch);
  const blocked = useCallback(() => setNote(
    touch && !document.fullscreenEnabled
      ? 'This browser has no fullscreen mode. Add the page to your home screen to play without the toolbars.'
      : 'This page is not allowed to go fullscreen here. Open it in its own tab and try again.',
  ), [touch]);
  const full = useFullscreen(shape, blocked);

  useEffect(() => {
    let e: Engine | null = null;
    let n = 0;
    // let the title card paint before the forest is grown on the main thread
    const id = window.setTimeout(() => {
      try {
        e = createEngine(host.current!, {
          onHud: setHud,
          onEvent: (ev) => setCue({ ...ev, id: ++n }),
          onReady: () => setReady(true),
        });
        engine.current = e;
        setGfx(e.graphics);
      } catch (err) {
        console.error(err);
        setFailed(true);
      }
    }, 80);
    return () => {
      clearTimeout(id);
      e?.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => engine.current?.setFlashes(flashes), [flashes, ready]);
  useEffect(() => engine.current?.setTurned(turned), [turned, ready]);
  useEffect(() => engine.current?.setFrozen(menu || still), [menu, still, ready]);
  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(() => setNote(''), 6000);
    return () => clearTimeout(id);
  }, [note]);

  const act = useCallback((a: Action) => engine.current?.act(a), []);
  const readGfx = useCallback(() => setGfx(engine.current?.graphics ?? null), []);
  const patchGfx = useCallback((patch: Partial<Graphics>) => {
    engine.current?.setGraphics(patch);
    readGfx();
  }, [readGfx]);
  const pickPreset = useCallback((p: PresetName) => {
    engine.current?.setGraphics({ preset: p });
    readGfx();
  }, [readGfx]);
  const stick = useCallback((x: number, y: number) => engine.current?.setStick(x, y), []);
  const setView = useCallback((v: View) => engine.current?.setView(v), []);
  const toggleMenu = useCallback((open: boolean) => {
    if (open) engine.current?.freeMouse();
    setMenu(open);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyV') setView(hud.view === 'first' ? 'third' : hud.view === 'cinema' ? 'third' : 'first');
      if (e.code === 'KeyC') setView(hud.view === 'cinema' ? 'third' : 'cinema');
      if (e.code === 'KeyF') full.toggle();
      if (e.code === 'KeyR') setShape(shape === 'horizontal' ? 'vertical' : 'horizontal');
      if (e.code === 'KeyP') setStill((s) => !s);
      if (e.code === 'KeyH') setBare((b) => !b);
      if (e.code === 'KeyM') toggleMenu(!menu);
      if (e.code === 'Escape') {
        setMenu(false);
        setBare(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.view, full, shape, setShape, setView, menu, toggleMenu]);

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <div className="stage dusk" style={style}>
        <div
          ref={host}
          role="img"
          aria-label={`A cel-shaded demon forest. A swordsman named Ren faces ${hud.name}, one of the eleven great beasts, at its gate in the hex.`}
          className={cn('appear absolute inset-0', ready ? 'opacity-100' : 'opacity-0')}
        />

        {ready && !bare && (
          <Hud
            hud={hud}
            touch={touch}
            turned={turned}
            canCapture={engine.current?.canCapture ?? false}
            shape={shape}
            fullscreen={full.on}
            menuOpen={menu}
            onAct={act}
            onStick={stick}
            onView={setView}
            onShape={setShape}
            onFullscreen={full.toggle}
            onMenu={() => toggleMenu(true)}
          />
        )}
        {bare && !menu && (
          <button type="button" onClick={() => setBare(false)} className="tile cut absolute right-6 top-6 h-11 px-4 opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-80">
            <span className="uncut block text-[14px] font-bold">Show controls</span>
          </button>
        )}
        {ready && <Cues cue={cue} />}
        {still && !menu && !bare && <p className="on-sky pointer-events-none absolute inset-x-0 top-[22%] text-center text-[16px] font-black">Time is frozen. Look around{touch ? '' : ', then press P'}.</p>}
        {note && <p role="status" className="absolute inset-x-0 top-[30%] mx-auto w-fit max-w-[min(90%,42ch)] bg-ink/95 px-5 py-4 text-[15px] leading-relaxed">{note}</p>}
        {menu && (
          <GameMenu
            view={hud.view}
            shape={shape}
            gfx={gfx}
            preset={gfx?.preset ?? 'Custom'}
            fps={hud.fps}
            onPreset={pickPreset}
            onGfx={patchGfx}
            auto={hud.auto}
            frozen={still}
            flashes={flashes}
            touch={touch}
            onView={setView}
            onShape={setShape}
            onAuto={(v) => engine.current?.setAuto(v)}
            onFrozen={setStill}
            onFlashes={setFlashes}
            beaten={hud.beaten}
            onStartOver={() => { engine.current?.startOver(); setMenu(false); }}
            onHide={() => { setBare(true); setMenu(false); }}
            onClose={() => setMenu(false)}
          />
        )}

        <div className={cn('pointer-events-none absolute inset-0 grid place-items-center', !failed && '@3xl:justify-items-end @3xl:pr-[13cqw]', ready && 'title-out')}>
          {failed ? (
            <p className="max-w-[38ch] bg-ink p-6 text-[17px] leading-relaxed">
              This scene needs WebGL 2, and the browser would not start it. Turn on hardware acceleration, or open it in a current version of Chrome, Edge, Firefox or Safari.
            </p>
          ) : (
            <div className="flex items-center gap-5 @3xl:gap-7">
              <h1 className="on-sky text-[19px] font-black leading-snug [writing-mode:vertical-rl] @3xl:text-[24px]">Duel in the Demon Forest</h1>
              <p lang="ja" className="kanji on-sky text-[clamp(56px,17cqh,164px)] leading-[1.06] [text-orientation:upright] [writing-mode:vertical-rl]">魔森</p>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
