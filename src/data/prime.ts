// Conexión con Prime: lee los pesajes (§28) y envía las calorías de los entrenos (§29). No escribe nada más allí.
import { gymDays } from '../domain/primeGym';
import { parsePrimeWeights, planPrimeWeights } from '../domain/primeWeights';
import { getMeta, setMeta } from './idb';
import { sessionCalories, validSessions } from './queries';
import { all, commit, del, isLoaded, onLocalWrite, type Change } from './store';

declare const __PRIME_URL__: string;
declare const __PRIME_ANON_KEY__: string;

/** gym: último envío de calorías (texto exacto), para no repetirlo si nada ha cambiado. */
interface PrimeLink { key: string; lastOk: number; gym?: string }
export interface PrimeState { available: boolean; linked: boolean; lastOk: number | null; error: string | null; gymError: string | null }

const MIN_GAP_MS = 60_000;
let link: PrimeLink | null = null;
let lastTry = 0;
let running: Promise<void> | null = null;
let state: PrimeState = { available: !!(__PRIME_URL__ && __PRIME_ANON_KEY__), linked: false, lastOk: null, error: null, gymError: null };
const listeners = new Set<() => void>();
export const getPrimeState = () => state;
export function subscribePrime(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
function setState(patch: Partial<PrimeState>) { state = { ...state, ...patch }; for (const l of listeners) l(); }

async function call(fn: string, body: object): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${__PRIME_URL__}/rest/v1/rpc/${fn}`, {
      method: 'POST', headers: { apikey: __PRIME_ANON_KEY__, Authorization: `Bearer ${__PRIME_ANON_KEY__}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout?.(15_000),
    });
  } catch { throw new Error('Sin conexión con Prime.'); }
  if (res.status === 404) throw new Error('Falta ejecutar el texto SQL en el Supabase de Prime.');
  if (!res.ok) throw new Error(`Prime no responde (${res.status}).`);
  return res.json();
}

async function download(key: string) {
  const list = parsePrimeWeights(await call('prime_pesos', { clave: key }));
  if (!list) throw new Error('Prime no reconoce la clave.');
  return list;
}

async function pull(key: string) {
  const { save, remove } = planPrimeWeights(all('bodyweights', true), await download(key));
  const changes: Change[] = [...save.map((row) => ({ t: 'bodyweights' as const, row })), ...remove.map((id) => del('bodyweights', id))];
  if (changes.length) await commit(changes);
}

/** Trae los pesajes si hay conexión con Prime configurada. Nunca lanza: el fallo queda en el estado. */
export function refreshPrime(force = false): Promise<void> {
  if (running) return running;
  if (!link || (!force && Date.now() - lastTry < MIN_GAP_MS)) return Promise.resolve();
  const key = link.key;
  lastTry = Date.now();
  running = (async () => {
    try {
      await pull(key);
      if (link?.key !== key) return;
      link = { ...link, lastOk: Date.now() };
      await setMeta('prime', link);
      setState({ lastOk: link.lastOk, error: null });
    } catch (e) { setState({ error: (e as Error).message }); }
    await sendGym();
  })().finally(() => { running = null; });
  return running;
}

let sending = false;
/** Envía las calorías de los entrenos si han cambiado desde el último envío. Nunca lanza. */
async function sendGym(): Promise<void> {
  if (!link || sending || !isLoaded()) return;
  sending = true;
  const { key, gym } = link;
  try {
    const before = gym ? Object.keys(JSON.parse(gym) as object) : [];
    const days = gymDays(validSessions().filter((s) => s.endedAt != null).map((s) => ({ startedAt: s.startedAt, endedAt: s.endedAt!, estimate: sessionCalories(s.id) })), before);
    const text = JSON.stringify(days);
    if (text === (gym ?? '{}')) { setState({ gymError: null }); return; }
    if (await call('prime_gym', { clave: key, datos: days }) !== true) throw new Error('Prime no reconoce la clave.');
    if (link?.key !== key) return;
    link = { ...link, gym: text };
    await setMeta('prime', link);
    setState({ gymError: null });
  } catch (e) { setState({ gymError: (e as Error).message }); } finally { sending = false; }
}

/** Guarda la clave solo si funciona. */
export async function linkPrime(raw: string) {
  const key = raw.trim();
  if (!key) throw new Error('Pega la clave.');
  await pull(key);
  link = { key, lastOk: Date.now() };
  await setMeta('prime', link);
  setState({ linked: true, lastOk: link.lastOk, error: null });
  void sendGym();
}

/** Deja de leer. Los pesajes ya traídos se quedan. */
export async function unlinkPrime() {
  link = null;
  await setMeta('prime', null);
  setState({ linked: false, lastOk: null, error: null, gymError: null });
}

export async function initPrime() {
  if (!state.available) return;
  link = (await getMeta<PrimeLink | null>('prime')) ?? null;
  setState({ linked: !!link, lastOk: link?.lastOk ?? null });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshPrime(); });
  let timer: ReturnType<typeof setTimeout> | undefined;
  onLocalWrite(() => { if (!link) return; clearTimeout(timer); timer = setTimeout(() => void sendGym(), 3000); });
  void refreshPrime(true);
}
