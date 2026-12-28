import type { DuelEvent } from '../scene/engine';

export interface Cue extends DuelEvent { id: number }

/** Anime title cards: the named technique, the meeting, the kill, the deflection. */
export function Cues({ cue }: { cue: Cue | null }) {
  if (!cue || cue.type === 'leave') return null;
  if (cue.type === 'art') {
    return (
      <div key={cue.id} className="cue-art pointer-events-none absolute inset-y-0 right-0 flex w-[min(46cqw,420px)] items-center justify-end">
        <div className="cut absolute inset-y-0 -right-[22%] w-[88%] bg-[linear-gradient(180deg,#0d2f9c,#1f86e6_55%,#5fd3ff)] opacity-90" />
        <div className="relative flex h-full items-center gap-3 pr-[8%] @3xl:gap-5">
          <p className="text-[15px] font-black leading-tight text-white [writing-mode:vertical-rl] @3xl:text-[18px]">Azure Dragon Flash</p>
          <p lang="ja" className="kanji text-[clamp(46px,min(13cqh,15cqw),128px)] leading-[1.04] text-white [text-orientation:upright] [writing-mode:vertical-rl]">蒼龍一閃</p>
        </div>
      </div>
    );
  }
  if (cue.type === 'deflect') {
    return (
      <div key={cue.id} className="cue-stamp pointer-events-none absolute left-[12%] top-[34%]" style={{ '--d': '0.75s' } as React.CSSProperties}>
        <p lang="ja" className="kanji on-sky text-[clamp(56px,12cqh,120px)] leading-none text-white">弾</p>
        <p className="on-sky text-[16px] font-black">Deflected</p>
      </div>
    );
  }
  const [big, small, time] = {
    meet: [cue.kanji, `${cue.name}. ${cue.note}`, '2.6s'],
    slain: ['討伐', `${cue.name} falls. ${cue.note}`, '4.6s'],
    fallen: ['蓮', 'Ren is down. Give him a breath.', '2.6s'],
  }[cue.type];
  return (
    <div key={cue.id} className="cue-stamp pointer-events-none absolute inset-x-0 top-[24%] px-6 text-center" style={{ '--d': time } as React.CSSProperties}>
      <p lang="ja" className="kanji on-sky text-[clamp(56px,min(17cqh,19cqw),168px)] leading-none">{big}</p>
      <p className="on-sky mt-3 text-balance text-[18px] font-black @3xl:text-[22px]">{small}</p>
    </div>
  );
}
