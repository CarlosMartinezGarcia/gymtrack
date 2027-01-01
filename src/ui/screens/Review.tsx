import { all } from '../../data/store';
import { exercises, history, profile, validSessions } from '../../data/queries';
import { isCardio } from '../../domain/cardio';
import { libraryExercise, matchByName } from '../../domain/library';
import { sinceStart } from '../../domain/startDate';
import { MIN_COMPARABLE, reviewWindow, strengthChange, verdict, weightReview, type StrengthState, type Verdict } from '../../domain/review';
import { weeklyAdherence } from '../../domain/adherence';
import { useData, back } from '../hooks';
import { Icon } from '../components/Icon';
import { WeekStrip } from '../components/WeekStrip';
import { fmt, fmtDay } from '../format';

const STATE: Record<StrengthState, { icon: string; text: string; color: string }> = {
  up: { icon: 'arrowUp', text: 'Sube', color: 'var(--green)' },
  flat: { icon: 'arrowRight', text: 'Se mantiene', color: 'var(--muted)' },
  down: { icon: 'arrowDown', text: 'Baja', color: 'var(--red)' },
  unknown: { icon: 'dots', text: 'Faltan datos', color: 'var(--faint)' },
};
const ORDER: StrengthState[] = ['down', 'flat', 'up', 'unknown'];

const VERDICT: Record<Verdict, string> = {
  'losing-kept': 'Bajas de peso y la fuerza se mantiene o sube',
  'losing-weaker': 'Bajas de peso y también pierdes fuerza',
  'steady-kept': 'El peso no se mueve y la fuerza se mantiene o sube',
  'steady-weaker': 'El peso no se mueve y pierdes fuerza',
  'gaining-kept': 'Subes de peso y la fuerza se mantiene o sube',
  'gaining-weaker': 'Subes de peso y pierdes fuerza',
};

/** Revisión de las últimas 4 semanas (§27). */
export function Review() {
  useData();
  const now = Date.now();
  const p = profile();
  const w = reviewWindow(now);
  const weight = weightReview(sinceStart(all('bodyweights'), p.startDate, (e) => e.measuredAt), w);
  const rows = exercises()
    .filter((e) => !isCardio(e) && (libraryExercise(e.libraryId) ?? matchByName(e.name))?.equipment !== 'cardio')
    .map((e) => ({ e, h: history(e.id).filter((x) => x.session.startedAt >= w.from && x.session.startedAt < w.to) }))
    .filter((x) => x.h.length)
    .map(({ e, h }) => ({ e, ...strengthChange(h, w) }))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.e.name.localeCompare(b.e.name, 'es'));
  const n = (s: StrengthState) => rows.filter((r) => r.state === s).length;
  const comparable = rows.length - n('unknown');
  const result = verdict(weight, rows.map((r) => r.state));
  const dates = validSessions().map((s) => s.startedAt);
  const sessions = dates.filter((d) => d >= w.from && d < w.to).length;

  return (
    <div>
      <div className="topbar"><button className="back" onClick={() => back('/progress')}><Icon name="chevL" /> Progreso</button></div>
      <h1>Últimas 4 semanas</h1>
      <p className="muted small" style={{ marginTop: -8 }}>Del {fmtDay(w.from)} al {fmtDay(now)}. Compara las dos últimas semanas con las dos anteriores.</p>

      <div className="card">
        {result
          ? <h3 style={{ color: result.endsWith('weaker') ? 'var(--red)' : undefined }}>{VERDICT[result]}</h3>
          : <>
            <h3>Faltan datos para comparar</h3>
            <ul className="small muted" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
              {!weight && <li>Al menos dos pesajes en cada mitad, separados una semana o más.</li>}
              {comparable < MIN_COMPARABLE && <li>{MIN_COMPARABLE} ejercicios hechos en las dos mitades (tienes {comparable}).</li>}
            </ul>
          </>}
      </div>

      <div className="stat-grid">
        <div className="stat"><div className="l">Peso medio</div>
          <div className="v">{weight ? `${fmt(weight.afterKg, 1)} kg` : '—'}</div>
          <div className="small muted">{weight ? `Antes ${fmt(weight.beforeKg, 1)} kg, ${weight.perWeekKg > 0 ? '+' : ''}${fmt(weight.perWeekKg, 2)} kg por semana` : 'Faltan pesajes'}</div></div>
        <div className="stat"><div className="l">Entrenos</div>
          <div className="v">{sessions}</div>
          <div className="small muted">{fmt(sessions / 4, 1)} por semana, objetivo {p.weeklyGoal}</div></div>
      </div>

      <div className="section-title">Semanas</div>
      <div className="card"><WeekStrip weeks={weeklyAdherence(dates, now, p.weeklyGoal, p.startDate)} goal={p.weeklyGoal} /></div>

      <div className="section-title">Fuerza por ejercicio</div>
      {rows.length ? (
        <>
          <p className="small muted" style={{ margin: '-4px 4px 8px' }}>{n('up')} suben, {n('flat')} se mantienen, {n('down')} bajan{n('unknown') ? `, ${n('unknown')} sin comparar` : ''}.</p>
          <div className="list">
            {rows.map(({ e, state, pct }) => (
              <a key={e.id} className="list-item" href={`#/progress/${e.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                <span className="grow ellipsis">{e.name}</span>
                <span className="small num" style={{ color: STATE[state].color }}>{STATE[state].text}{pct ? ` ${pct > 0 ? '+' : ''}${fmt(pct, 1)} %` : ''}</span>
                <span style={{ color: STATE[state].color }}><Icon name={STATE[state].icon} size={18} /></span>
              </a>
            ))}
          </div>
        </>
      ) : <div className="card empty small">Sin ejercicios de fuerza en estas 4 semanas.</div>}
      <p className="tiny faint" style={{ marginTop: 10 }}>Compara la mejor serie de cada mitad, juntando kilos y repeticiones. Un cambio de hasta el 2 % cuenta como que se mantiene. La fuerza es una pista sobre el músculo, no una medida.</p>
    </div>
  );
}
