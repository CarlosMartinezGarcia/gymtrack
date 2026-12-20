// Polígono tipo «carta FIFA» por grupo muscular (§19). SVG ligero, sin librerías.
export interface RadarAxis { label: string; value: number | null; text: string }

export function Radar({ axes, max, ring }: { axes: RadarAxis[]; max: number; ring?: number }) {
  const size = 300, c = size / 2, r = 100;
  const n = axes.length;
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const k = Math.max(0, Math.min(1, v / max));
    return [c + Math.cos(a) * r * k, c + Math.sin(a) * r * k] as const;
  };
  const poly = (v: (i: number) => number) => axes.map((_, i) => pt(i, v(i)).join(',')).join(' ');
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width="100%" style={{ maxWidth: 360, display: 'block', margin: '0 auto' }} role="img"
      aria-label={axes.map((a) => `${a.label} ${a.text}`).join(', ')}>
      {[0.25, 0.5, 0.75, 1].map((f) => <polygon key={f} points={poly(() => max * f)} fill="none" stroke="var(--line, #2a3340)" strokeWidth={1} />)}
      {axes.map((_, i) => { const [x, y] = pt(i, max); return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="var(--line, #2a3340)" strokeWidth={1} />; })}
      {ring != null && ring < max && <polygon points={poly(() => ring)} fill="none" stroke="var(--faint, #6b7684)" strokeDasharray="4 4" strokeWidth={1.5} />}
      <polygon points={poly((i) => axes[i].value ?? 0)} fill="rgba(77,141,247,0.35)" stroke="#4d8df7" strokeWidth={2.5} strokeLinejoin="round" />
      {axes.map((a, i) => { const [x, y] = pt(i, a.value ?? 0); return a.value ? <circle key={i} cx={x} cy={y} r={3.5} fill="#4d8df7" /> : null; })}
      {axes.map((a, i) => {
        const [x, y] = pt(i, max * 1.24);
        const anchor = Math.abs(x - c) < 8 ? 'middle' : x > c ? 'start' : 'end';
        const dx = anchor === 'start' ? -10 : anchor === 'end' ? 10 : 0;
        return (
          <text key={i} x={x + dx} y={y} textAnchor={anchor} fontSize={13} fill="currentColor">
            <tspan x={x + dx} dy="-0.2em" fontWeight={600}>{a.label}</tspan>
            <tspan x={x + dx} dy="1.2em" fontSize={12} opacity={0.7}>{a.text}</tspan>
          </text>
        );
      })}
    </svg>
  );
}
