// Lectura de los pesajes de Prime (§28). Solo lectura: GymTrack nunca escribe en Prime.
import { parsePrimeWeights, planPrimeWeights } from '../domain/primeWeights';
import { getMeta, setMeta } from './idb';
import { all, commit, del, type Change } from './store';

declare const __PRIME_URL__: string;
declare const __PRIME_ANON_KEY__: string;

interface PrimeLink { key: string; lastOk: number }
export interface PrimeState { available: boolean; linked: boolean; lastOk: number | null; error: string | null }

const MIN_GAP_MS = 60_000;
let link: PrimeLink | null = null;
let lastTry = 0;
let running: Promise<void> | null = null;
let state: PrimeState = { available: !!(__PRIME_URL__ && __PRIME_ANON_KEY__), linked: false, lastOk: null, error: null };
const listeners = new Set<() => void>();
export const getPrimeState = () => state;
export function subscribePrime(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
function setState(patch: Partial<PrimeState>) { state = { ...state, ...patch }; for (const l of listeners) l(); }

async function download(key: string) {
  let res: Response;
  try {
    res = await fetch(`${__PRIME_URL__}/rest/v1/rpc/prime_pesos`, {
      method: 'POST', headers: { apikey: __PRIME_ANON_KEY__, Authorization: `Bearer ${__PRIME_ANON_KEY__}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clave: key }), signal: AbortSignal.timeout?.(15_000),
    });
  } catch { throw new Error('Sin conexión con Prime.'); }
  if (res.status === 404) throw new Error('Falta ejecutar el texto SQL en el Supabase de Prime.');
  if (!res.ok) throw new Error(`Prime no responde (${res.status}).`);
  const list = parsePrimeWeights(await res.json());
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
      link = { key, lastOk: Date.now() };
      await setMeta('prime', link);
      setState({ lastOk: link.lastOk, error: null });
    } catch (e) { setState({ error: (e as Error).message }); }
  })().finally(() => { running = null; });
  return running;
}

/** Guarda la clave solo si funciona. */
export async function linkPrime(raw: string) {
  const key = raw.trim();
  if (!key) throw new Error('Pega la clave.');
  await pull(key);
  link = { key, lastOk: Date.now() };
  await setMeta('prime', link);
  setState({ linked: true, lastOk: link.lastOk, error: null });
}

/** Deja de leer. Los pesajes ya traídos se quedan. */
export async function unlinkPrime() {
  link = null;
  await setMeta('prime', null);
  setState({ linked: false, lastOk: null, error: null });
}

export async function initPrime() {
  if (!state.available) return;
  link = (await getMeta<PrimeLink | null>('prime')) ?? null;
  setState({ linked: !!link, lastOk: link?.lastOk ?? null });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshPrime(); });
  void refreshPrime(true);
}
