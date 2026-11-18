/**
 * Conteo físico por ubicación (D46). Funciones puras para la vista previa mientras se escanea;
 * la clasificación definitiva (vendida, en otra ubicación, no registrada) la hace la RPC
 * `registrar_conteo_fisico` al guardar.
 */
import type { Database } from '@/types/database';
import { normalizarSerial } from '@/lib/registro';

export type ResultadoConteo = Database['public']['Enums']['resultado_conteo'];

export const MAX_LECTURAS_CONTEO = 1000;

export const ETIQUETA_RESULTADO: Record<ResultadoConteo, string> = {
  encontrada: 'Encontrada',
  faltante: 'Faltante',
  en_otra_ubicacion: 'En otra ubicación',
  vendida: 'Vendida en el sistema',
  no_registrada: 'No registrada',
};

/** Qué significa cada resultado, para el detalle del conteo. */
export const AYUDA_RESULTADO: Record<ResultadoConteo, string> = {
  encontrada: 'El sistema la tiene en esta ubicación y se escaneó.',
  faltante: 'El sistema la tiene aquí, pero no se escaneó: ¿vendida sin registrar, movida o perdida?',
  en_otra_ubicacion: 'Se escaneó aquí, pero el sistema la tiene en otra ubicación (o sin ubicación).',
  vendida: 'Se escaneó aquí, pero el sistema la tiene vendida.',
  no_registrada: 'Se escaneó, pero ese VIN no existe en el sistema.',
};

/** Orden de las secciones del detalle: primero lo que hay que revisar. */
export const ORDEN_RESULTADOS: readonly ResultadoConteo[] = [
  'faltante',
  'no_registrada',
  'vendida',
  'en_otra_ubicacion',
  'encontrada',
];

/** Lecturas pegadas o escaneadas: una por línea (también tab, coma o punto y coma); vacías fuera. */
export function parsearLecturas(texto: string): string[] {
  return texto
    .split(/[\r\n\t,;]+/)
    .map(normalizarSerial)
    .filter((v) => v.length > 0);
}

export type Esperada = { vin: string };

export type ComparacionConteo<E extends Esperada> = {
  encontradas: E[];
  faltantes: E[];
  /** Escaneadas que no están en esta ubicación según el sistema (al guardar se dice por qué). */
  noCuadran: { vin: string; veces: number }[];
  /** VIN leídos más de una vez. */
  repetidas: { vin: string; veces: number }[];
  lecturas: number;
};

/** Compara las lecturas con las motos que el sistema tiene en la ubicación (sin las vendidas). */
export function compararConteo<E extends Esperada>(esperadas: readonly E[], lecturas: readonly string[]): ComparacionConteo<E> {
  const veces = new Map<string, number>();
  for (const l of lecturas) {
    const vin = normalizarSerial(l);
    if (vin) veces.set(vin, (veces.get(vin) ?? 0) + 1);
  }
  const vinsEsperados = new Set(esperadas.map((e) => normalizarSerial(e.vin)));
  const encontradas: E[] = [];
  const faltantes: E[] = [];
  for (const e of esperadas) (veces.has(normalizarSerial(e.vin)) ? encontradas : faltantes).push(e);
  const noCuadran = [...veces].filter(([vin]) => !vinsEsperados.has(vin)).map(([vin, n]) => ({ vin, veces: n }));
  const repetidas = [...veces].filter(([, n]) => n > 1).map(([vin, n]) => ({ vin, veces: n }));
  return { encontradas, faltantes, noCuadran, repetidas, lecturas: [...veces.values()].reduce((s, n) => s + n, 0) };
}
