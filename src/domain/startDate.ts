// Fecha de inicio del seguimiento. DECISIONES §22.

/** Medianoche (hora local) de una fecha 'AAAA-MM-DD'. Null si falta o no es una fecha real posterior a 2000. */
export function parseStartDate(date: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(y, mo - 1, d);
  return y >= 2000 && t.getMonth() === mo - 1 && t.getDate() === d ? t.getTime() : null;
}

/** Elementos desde la fecha de inicio (incluida). Sin fecha válida, todos. */
export function sinceStart<T>(items: T[], date: string | null | undefined, at: (item: T) => number): T[] {
  const from = parseStartDate(date);
  return from == null ? items : items.filter((x) => at(x) >= from);
}
