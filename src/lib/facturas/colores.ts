/**
 * Colores de las motos leídas de una factura (D44). La factura dice cuántas hay de cada color
 * («1 ROJO 2 AZULES 3 VERDES») pero no qué VIN es de qué color: lo asigna el usuario. Estas
 * funciones solo ayudan en la vista previa; nada se guarda sin su confirmación.
 */
import type { PistaColor, UnidadFactura } from './sunat';

/** Fila de la vista previa: VIN, motor y color editables, y la línea de la factura. */
export type FilaVin = UnidadFactura & { color: string };

/** Igual que `public.normalizar_color`: MAYÚSCULAS y un solo espacio. */
export function normalizarColor(color: string): string {
  return color.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * «Repartir según la factura»: asigna los colores de las pistas en orden (1 ROJO, 2 AZUL, …) a
 * las filas, de arriba abajo. Si hay más filas que colores en las pistas, el resto queda igual.
 */
export function repartirColores<F extends { color: string }>(filas: readonly F[], pistas: readonly PistaColor[]): F[] {
  const orden = pistas.flatMap((p) => Array.from({ length: p.cantidad }, () => p.color));
  return filas.map((f, i) => (i < orden.length ? { ...f, color: orden[i] ?? f.color } : f));
}

export type ConteoColor = { color: string; asignadas: number; esperadas: number | null };

/**
 * Cuántas motos tienen cada color frente a lo que dice la factura («AZUL 1/2»). Los colores que
 * no están en la factura aparecen con `esperadas: null`.
 */
export function conteoColores(filas: readonly { color: string }[], pistas: readonly PistaColor[]): ConteoColor[] {
  const asignadas = new Map<string, number>();
  for (const f of filas) {
    const c = normalizarColor(f.color);
    if (c) asignadas.set(c, (asignadas.get(c) ?? 0) + 1);
  }
  const conteo: ConteoColor[] = pistas.map((p) => {
    const c = normalizarColor(p.color);
    return { color: c, asignadas: asignadas.get(c) ?? 0, esperadas: p.cantidad };
  });
  const enPistas = new Set(conteo.map((c) => c.color));
  for (const [color, n] of asignadas) if (!enPistas.has(color)) conteo.push({ color, asignadas: n, esperadas: null });
  return conteo;
}

/**
 * Agrupa las filas por el modelo de su línea (para registrar cada modelo en su llamada, todo o
 * nada por modelo). Las filas cuya línea ya no tiene ítem van en `sinModelo`.
 */
export function agruparPorModelo<F extends { linea: number }>(
  filas: readonly F[],
  lineas: readonly { linea: number; model_id: string }[],
): { grupos: { model_id: string; filas: F[] }[]; sinModelo: F[] } {
  const porModelo = new Map<string, F[]>();
  const sinModelo: F[] = [];
  for (const f of filas) {
    const modelo = lineas.find((l) => l.linea === f.linea)?.model_id;
    if (!modelo) sinModelo.push(f);
    else porModelo.set(modelo, [...(porModelo.get(modelo) ?? []), f]);
  }
  return { grupos: [...porModelo].map(([model_id, fs]) => ({ model_id, filas: fs })), sinModelo };
}
