import { weeklyMin, type WeekAdherence, type WeekState } from '../../domain/adherence';

const COLOR: Record<WeekState, string> = { goal: 'var(--green)', min: 'var(--yellow)', below: 'var(--red)', current: 'var(--iron-3)' };
const TEXT: Record<WeekState, string> = { goal: 'objetivo cumplido', min: 'mínimo', below: 'por debajo del mínimo', current: 'en curso' };
const label = (t: number) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'numeric' });

/** Últimas semanas en color, con su número de entrenos (§26). */
export function WeekStrip({ weeks, goal }: { weeks: WeekAdherence[]; goal: number }) {
  const min = weeklyMin(goal);
  return (
    <div>
      <div className="week-strip">
        {weeks.map((w) => (
          <div key={w.weekStart} role="img" aria-label={`Semana del ${label(w.weekStart)}: ${w.count} entrenos, ${TEXT[w.state]}`}>
            <i className="num" style={{ background: COLOR[w.state], color: w.state === 'current' ? 'var(--text)' : 'var(--iron)' }}>{w.count}</i>
            <span>{label(w.weekStart)}</span>
          </div>
        ))}
      </div>
      <div className="legend">
        <span><b style={{ background: COLOR.goal }} />{goal} o más</span>
        {min < goal && <span><b style={{ background: COLOR.min }} />{min}</span>}
        <span><b style={{ background: COLOR.below }} />menos de {min}</span>
      </div>
    </div>
  );
}
