import { useState } from 'react';
import { all, get } from '../../data/store';
import { exercises, history, recommendationFor, targetsFromExercise } from '../../data/queries';
import { percentFromFirst, records, sessionMetrics, trend, type Trend } from '../../domain/metrics';
import { isCardio } from '../../domain/cardio';
import { useData, go, back } from '../hooks';
import { Chart } from '../components/Charts';
import { Radar } from '../components/Radar';
import { strengthByGroup, volumeByGroup, RADAR_WINDOW_DAYS, VOLUME_WINDOW_DAYS } from '../../domain/strengthRadar';
import { libraryExercise, matchByName } from '../../domain/library';
import { latestWeight } from '../../domain/bodyweight';
import { FALLBACK_WEIGHT_KG } from '../../domain/calories';
import { Icon } from '../components/Icon';
import { ACTION_CLASS, fmt, fmtDay, relDay, setsLine } from '../format';

const TREND: Record<Trend, { icon: string; text: string; color: string }> = {
  up: { icon: 'arrowUp', text: 'Subiendo', color: 'var(--green)' },
  flat: { icon: 'arrowRight', text: 'Estable', color: 'var(--muted)' },
  down: { icon: 'arrowDown', text: 'Bajando', color: 'var(--red)' },
  unknown: { icon: 'dots', text: 'Pocos datos', color: 'var(--faint)' },
};

export function ProgressList() {
  useData();
  const rows = exercises()
    .map((e) => ({ e, h: history(e.id) }))
    .filter((x) => x.h.length)
    .sort((a, b) => b.h[b.h.length - 1].session.startedAt - a.h[a.h.length - 1].session.startedAt);
  return (
    <div>
      <div className="topbar"><h1>Progreso</h1></div>
      {!rows.length && <div className="card empty"><h3>Aún no hay datos</h3><p>Completa entrenamientos para ver la evolución de cada ejercicio.</p></div>}
      {rows.length > 0 && <button className="btn block" onClick={() => go('/review')}>Revisión de 4 semanas: peso y fuerza</button>}
      {rows.length > 0 && <GlobalChart rows={rows.filter(({ e }) => !isCardio(e) && (libraryExercise(e.libraryId) ?? matchByName(e.name))?.equipment !== 'cardio').map(({ e, h }) => ({ id: e.id, name: e.name, unit: e.unit, history: h }))} />}
      {rows.length > 0 && <StrengthCard inputs={rows.map(({ e, h }) => ({ libraryId: e.libraryId ?? matchByName(e.name)?.id ?? null, history: h }))} />}
      {rows.length > 0 && <div className="section-title">Ejercicios</div>}
      {rows.length > 0 && <p className="tiny faint" style={{ margin: '-4px 0 8px' }}>Toca uno para ver su gráfica de pesos.</p>}
      <div className="list">
        {rows.map(({ e, h }) => {
          const m = h.map(sessionMetrics);
          const last = m[m.length - 1];
          const tr = TREND[trend(m)];
          return (
            <button key={e.id} className="list-item" onClick={() => go(`/progress/${e.id}`)}>
              <span className="grow">
                <span style={{ display: 'block' }} className="ellipsis">{e.name}</span>
                <span className="small muted num">{fmt(last.topLoad)} {e.unit} × {last.repsAtTop.join('/')}, {relDay(last.date)}</span>
              </span>
              <span style={{ color: tr.color }} title={`Tendencia del 1RM estimado: ${tr.text}`}><Icon name={tr.icon} size={20} /></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const PALETTE = ['#4d8df7', '#f2c14e', '#45c486', '#f0645a', '#b48cf2', '#4dd0e1', '#ff9f5a', '#f27ab8', '#a3d65c', '#c9a27e', '#e6e6e6', '#1fa37a', '#ff6fd8', '#ffd98a', '#7a8cff', '#b5651d', '#00bcd4', '#cddc39'];
const HIDDEN_KEY = 'gymtrack.globalChart.hidden';
type GlobalMode = 'kg' | 'pct';

/** Gráfica global: carga máxima de cada ejercicio por sesión, uno por color, con casillas para mostrar/ocultar (§20). */
function GlobalChart({ rows }: { rows: { id: string; name: string; unit: string; history: ReturnType<typeof history> }[] }) {
  const [mode, setMode] = useState<GlobalMode>('kg');
  const [period, setPeriod] = useState<Period>('all');
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[]); } catch { return new Set(); }
  });
  const save = (h: Set<string>) => { setHidden(h); try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...h])); } catch { /* sin almacenamiento */ } };
  const toggle = (id: string) => { const h = new Set(hidden); if (h.has(id)) h.delete(id); else h.add(id); save(h); };
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const color = (id: string) => PALETTE[sorted.findIndex((r) => r.id === id) % PALETTE.length];
  const now = Date.now();
  const inPeriod = (h: ReturnType<typeof history>) => period === 'last10' ? h.slice(-10) : period === 'all' ? h
    : h.filter((e) => e.session.startedAt >= now - (period === 'month' ? 31 : 92) * 86_400_000);
  const series = sorted.filter((r) => !hidden.has(r.id)).map((r) => {
    const pts = inPeriod(r.history).map(sessionMetrics).map((m) => ({ x: m.date, y: m.topLoad }));
    return { label: r.name, color: color(r.id), points: mode === 'pct' ? percentFromFirst(pts) : pts };
  }).filter((s) => s.points.length);
  const units = new Set(rows.map((r) => r.unit));
  return (
    <>
      <div className="section-title">Evolución de todos los ejercicios</div>
      <div className="card">
        <div className="chips" style={{ marginBottom: 8 }}>
          <button className={`chip${mode === 'kg' ? ' on' : ''}`} onClick={() => setMode('kg')}>{units.size === 1 ? [...units][0] : 'Carga'}</button>
          <button className={`chip${mode === 'pct' ? ' on' : ''}`} onClick={() => setMode('pct')}>% de mejora</button>
        </div>
        <div className="chips" style={{ marginBottom: 8 }}>
          {PERIODS.map(([k, l]) => <button key={k} className={`chip${period === k ? ' on' : ''}`} onClick={() => setPeriod(k)}>{l}</button>)}
        </div>
        <Chart height={240} legend={false} unit={mode === 'pct' ? '%' : units.size === 1 ? [...units][0] : ''} series={series} />
        <div className="toggles" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {sorted.map((r) => {
            const on = !hidden.has(r.id);
            return (
              <button key={r.id} type="button" className={`chip${on ? '' : ' off'}`} aria-pressed={on} onClick={() => toggle(r.id)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: on ? 1 : 0.45, color: 'var(--text)' }}>
                <i style={{ width: 12, height: 12, borderRadius: 3, background: on ? color(r.id) : 'transparent', border: `2px solid ${color(r.id)}`, display: 'inline-block' }} />
                {r.name}
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button type="button" className="btn ghost sm" onClick={() => save(new Set())}>Marcar todos</button>
          <button type="button" className="btn ghost sm" onClick={() => save(new Set(rows.map((r) => r.id)))}>Desmarcar todos</button>
        </div>
        <p className="tiny faint" style={{ marginTop: 6 }}>{mode === 'pct'
          ? 'Carga máxima de cada sesión respecto a la primera del periodo (0 % = primera sesión). Sirve para comparar ejercicios con pesos muy distintos.'
          : 'Carga máxima de cada sesión. Toca un ejercicio para mostrarlo u ocultarlo.'}</p>
      </div>
    </>
  );
}

type RadarMode = 'level' | 'volume';

/** Polígono de fuerza por grupo muscular (§19). */
function StrengthCard({ inputs }: { inputs: { libraryId?: string | null; history: ReturnType<typeof history> }[] }) {
  const [mode, setMode] = useState<RadarMode>('level');
  const now = Date.now();
  const bw = latestWeight(all('bodyweights'));
  const bodyKg = bw?.weightKg ?? FALLBACK_WEIGHT_KG;
  const groups = mode === 'level' ? strengthByGroup(inputs, bodyKg, now) : volumeByGroup(inputs, now);
  const vals = groups.map((g) => g.value ?? 0);
  const top = Math.max(0, ...vals);
  const any = top > 0;
  const max = mode === 'level' ? Math.max(100, Math.ceil(top / 25) * 25) : top || 1;
  const text = (v: number | null) => v == null ? '—' : mode === 'level' ? String(v) : v >= 1000 ? `${fmt(v / 1000, 1)} t` : `${v} kg`;
  const ranked = groups.filter((g) => g.value != null).sort((a, b) => b.value! - a.value!);
  return (
    <>
      <div className="section-title">Tu carta de fuerza</div>
      <div className="card">
        <div className="chips" style={{ marginBottom: 8 }}>
          <button className={`chip${mode === 'level' ? ' on' : ''}`} onClick={() => setMode('level')}>Nivel</button>
          <button className={`chip${mode === 'volume' ? ' on' : ''}`} onClick={() => setMode('volume')}>Kilos movidos</button>
        </div>
        {!any ? <p className="small muted" style={{ margin: '12px 0' }}>{mode === 'level'
          ? `Sin datos de los últimos ${RADAR_WINDOW_DAYS} días en ejercicios vinculados a la biblioteca (ficha del ejercicio).`
          : `Sin kilos en los últimos ${VOLUME_WINDOW_DAYS} días en ejercicios vinculados a la biblioteca.`}</p> : (
          <>
            <Radar max={max} ring={mode === 'level' ? 100 : undefined} axes={groups.map((g) => ({ label: g.group, value: g.value, text: text(g.value) }))} />
            {ranked.length > 1 && <p className="small" style={{ margin: '8px 0 0' }}>Más fuerte: <b>{ranked[0].group}</b>. Más flojo: <b>{ranked[ranked.length - 1].group}</b>.</p>}
            <p className="tiny faint" style={{ marginTop: 6 }}>{mode === 'level'
              ? `Nivel = tu mejor 1RM estimado de los últimos ${RADAR_WINDOW_DAYS} días entre tu peso corporal (${fmt(bodyKg, 1)} kg${bw ? '' : ', sin pesaje: valor por defecto'}), frente a una referencia orientativa de nivel intermedio por ejercicio. 100 = esa referencia (línea discontinua). Media de los ejercicios de cada grupo; las mancuernas cuentan por mancuerna. Los ejercicios con peso corporal o asistidos no puntúan.`
              : `Peso × repeticiones de los últimos ${VOLUME_WINDOW_DAYS} días. Músculo principal cuenta entero; secundario, la mitad.`}</p>
          </>
        )}
      </div>
    </>
  );
}

type Period = 'last10' | 'month' | 'quarter' | 'all';
const PERIODS: [Period, string][] = [['last10', 'Últimas 10'], ['month', 'Último mes'], ['quarter', '3 meses'], ['all', 'Todo']];

export function ExerciseProgress({ id }: { id: string }) {
  useData();
  const [period, setPeriod] = useState<Period>('last10');
  const ex = get('exercises', id);
  if (!ex) return <div className="empty">Ejercicio no encontrado.</div>;
  const unit = ex.unit;
  const full = history(id);
  const now = Date.now();
  const h = period === 'last10' ? full.slice(-10)
    : period === 'all' ? full
    : full.filter((e) => e.session.startedAt >= now - (period === 'month' ? 31 : 92) * 86_400_000);
  const m = h.map(sessionMetrics);
  const rec = records(full);
  const allM = full.map(sessionMetrics);
  const last = allM[allM.length - 1], prev = allM[allM.length - 2];
  const tr = TREND[trend(allM)];
  // Configuración vigente: la del ejercicio en la primera rutina que lo contiene, o la de la ficha.
  const re = all('routineExercises').find((r) => r.exerciseId === id && get('routines', r.routineId) && !get('routines', r.routineId)!.deletedAt);
  const recommendation = recommendationFor(id, re ?? targetsFromExercise(ex));

  const delta = (a?: number | null, b?: number | null, d = 1) => {
    if (a == null || b == null) return null;
    const v = a - b;
    if (Math.abs(v) < 1e-9) return <span className="muted">(=)</span>;
    return <span style={{ color: v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : 'var(--muted)' }}>{v > 0 ? '+' : ''}{fmt(v, d)}</span>;
  };

  return (
    <div>
      <div className="topbar"><button className="back" onClick={() => back('/progress')}><Icon name="chevL" /> Progreso</button>
        <span className="grow" /><button className="btn ghost sm" onClick={() => go(`/exercises/${id}`)}>Ficha</button></div>
      <h1 style={{ marginBottom: 4 }}>{ex.name}</h1>
      <p className="muted small" style={{ marginBottom: 14 }}>{full.length === 1 ? '1 sesión válida' : `${full.length} sesiones válidas`}. Tendencia del 1RM estimado: <span style={{ color: tr.color }}>{tr.text.toLowerCase()}</span></p>

      {!full.length ? <div className="card empty small">Sin sesiones completadas con este ejercicio.</div> : (
        <>
          {recommendation && (
            <div className={`rec ${ACTION_CLASS[recommendation.action]}`}>
              <div><span className={`badge ${ACTION_CLASS[recommendation.action]}`}>{recommendation.action}</span> <b className="num">{fmt(recommendation.nextLoad)} {unit}</b></div>
              <p className="small" style={{ margin: '8px 0 0' }}>{recommendation.goal}</p>
              <details className="why"><summary>Por qué</summary><ul>{recommendation.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></details>
            </div>
          )}

          <div className="section-title">Récords</div>
          <div className="records">
            <div className="stat"><div className="l">Máxima carga</div><div className="v">{fmt(rec.maxLoad?.weight)} {unit}</div><div className="small muted">× {rec.maxLoad?.reps} reps, {rec.maxLoad && fmtDay(rec.maxLoad.date)}</div></div>
            <div className="stat"><div className="l">Mejor 1RM estimado</div><div className="v">{rec.bestE1rm ? `${fmt(rec.bestE1rm.value, 1)} ${unit}` : '—'}</div><div className="small muted">{rec.bestE1rm ? `${fmt(rec.bestE1rm.weight)}×${rec.bestE1rm.reps}${rec.bestE1rm.reliable ? '' : ', baja fiabilidad'}` : 'Requiere series de 1–12 reps'}</div></div>
            <div className="stat"><div className="l">Mayor volumen en una sesión</div><div className="v">{fmt(rec.maxVolume?.value, 0)}</div><div className="small muted">{rec.maxVolume && fmtDay(rec.maxVolume.date)}</div></div>
            <div className="stat"><div className="l">Mejor serie</div><div className="v">{rec.bestE1rm ? `${fmt(rec.bestE1rm.weight)}×${rec.bestE1rm.reps}` : '—'}</div><div className="small muted">Por 1RM estimado</div></div>
          </div>
          {rec.maxRepsByLoad.length > 0 && (
            <details className="why" style={{ marginTop: 8 }}><summary>Máximas repeticiones por carga</summary>
              <div className="card" style={{ marginTop: 6 }}>{rec.maxRepsByLoad.map((r) => <div key={r.weight} className="kv small"><span className="num">{fmt(r.weight)} {unit}</span><span className="num">{r.reps} reps, {fmtDay(r.date)}</span></div>)}</div>
            </details>
          )}

          {prev && (
            <>
              <div className="section-title">Última sesión frente a la anterior</div>
              <div className="card small">
                <div className="kv"><span>Carga máxima</span><span className="num">{fmt(last.topLoad)} {unit} {delta(last.topLoad, prev.topLoad)}</span></div>
                <div className="kv"><span>Reps con esa carga</span><span className="num">{last.repsAtTop.join('/')} (antes {prev.repsAtTop.join('/')})</span></div>
                <div className="kv"><span>Volumen</span><span className="num">{fmt(last.volume, 0)} {delta(last.volume, prev.volume, 0)}</span></div>
                <div className="kv"><span>1RM estimado</span><span className="num">{fmt(last.e1rm, 1)} {delta(last.e1rm, prev.e1rm)}</span></div>
              </div>
            </>
          )}

          <div className="chips" style={{ margin: '20px 0 4px' }}>
            {PERIODS.map(([k, l]) => <button key={k} className={`chip${period === k ? ' on' : ''}`} onClick={() => setPeriod(k)}>{l}</button>)}
          </div>
          <div className="section-title">Carga</div>
          <div className="card">
            <Chart unit={unit} series={[
              { label: 'Carga máxima (real)', color: '#4d8df7', points: m.map((x) => ({ x: x.date, y: x.topLoad })) },
              { label: '1RM estimado', color: '#f2c14e', dashed: true, points: m.filter((x) => x.e1rm != null).map((x) => ({ x: x.date, y: x.e1rm! })) },
            ]} />
          </div>
          <div className="section-title">Repeticiones con la carga máxima (total)</div>
          <div className="card"><Chart unit="reps" series={[{ label: 'Repeticiones', color: '#45c486', points: m.map((x) => ({ x: x.date, y: x.repsAtTop.reduce((a, b) => a + b, 0) })) }]} /></div>
          <div className="section-title">Volumen por sesión</div>
          <div className="card">
            <Chart unit={`${unit}·rep`} zeroBased series={[{ label: 'Volumen', color: '#7d8a99', bars: true, points: m.map((x) => ({ x: x.date, y: x.volume })) }]} />
            <p className="tiny faint" style={{ marginTop: 6 }}>Más volumen no significa más fuerza máxima.{ex.kind === 'bodyweight' || ex.kind === 'assisted' ? ' En este ejercicio solo incluye la carga añadida.' : ''}</p>
          </div>

          <div className="section-title">Sesiones</div>
          <div className="list">
            {[...h].reverse().map((e) => (
              <button key={e.session.id} className="list-item" onClick={() => go(`/history/${e.session.id}`)}>
                <span className="grow"><span className="small muted">{fmtDay(e.session.startedAt)}, {e.session.routineName}</span><br /><span className="num">{setsLine(e.sets)} {unit}</span></span>
                <Icon name="chevR" size={18} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
