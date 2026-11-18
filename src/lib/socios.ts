/**
 * Reparto de utilidades entre socios (D45). Funciones puras con decimal.js.
 *
 * La regla es la misma que la de `v_reparto_mensual` (BD): cada socio no principal recibe
 * utilidad × % / 100 truncado a céntimos hacia el cero (`trunc` en SQL, ROUND_DOWN aquí) y el
 * principal recibe la utilidad menos la suma de los demás, así se queda con los céntimos sobrantes.
 * Un mes con pérdida se reparte en negativo. Saldo por cobrar = lo que le toca − lo que retiró.
 */
import { Decimal } from '@/lib/decimal';

type Monto = string | number | Decimal;

export type PorcentajeSocio = { socio_id: string; porcentaje: Monto; es_principal: boolean };

/** Una fila de `v_reparto_mensual` (lo que la pantalla necesita). */
export type FilaReparto = {
  mes: string; // aaaa-mm-01
  vigente_desde: string;
  socio_id: string;
  porcentaje: Monto;
  es_principal: boolean;
  utilidad_neta_pen: Monto;
};

export type Socio = { id: string; nombre: string; es_principal: boolean; activo: boolean };
export type RetiroResumen = { socio_id: string; fecha: string; monto_pen: Monto };

export class ErrorReparto extends Error {}

/** Lo que le toca a cada socio de `utilidad` (Σ = utilidad exacta). */
export function repartirUtilidad(utilidad: Monto, porcentajes: readonly PorcentajeSocio[]): Map<string, Decimal> {
  const total = new Decimal(utilidad);
  const principales = porcentajes.filter((p) => p.es_principal);
  const principal = principales[0];
  if (!principal || principales.length !== 1) throw new ErrorReparto('El reparto necesita exactamente un socio principal.');
  const suma = porcentajes.reduce((s, p) => s.plus(p.porcentaje), new Decimal(0));
  if (!suma.eq(100)) throw new ErrorReparto(`Los porcentajes suman ${suma.toFixed(2)} %; deben sumar 100 %.`);

  const montos = new Map<string, Decimal>();
  let asignado = new Decimal(0);
  for (const p of porcentajes) {
    if (p.es_principal) continue;
    const monto = total.times(p.porcentaje).dividedBy(100).toDecimalPlaces(2, Decimal.ROUND_DOWN);
    montos.set(p.socio_id, monto);
    asignado = asignado.plus(monto);
  }
  montos.set(principal.socio_id, total.minus(asignado));
  return montos;
}

export type CeldaSocio = {
  porcentaje: Decimal | null; // null: el socio no participa ese mes
  toca: Decimal;
  retirado: Decimal;
  saldoMes: Decimal;
  saldoAcumulado: Decimal; // al cierre del mes
};

export type MesReparto = {
  mes: string; // aaaa-mm
  utilidad: Decimal;
  vigenteDesde: string | null; // aaaa-mm (null: mes solo con retiros)
  provisional: boolean; // mes en curso
  socios: Map<string, CeldaSocio>;
};

export type AcumuladoSocio = { socio: Socio; toca: Decimal; retirado: Decimal; saldo: Decimal };

export type ResumenSocios = {
  meses: MesReparto[]; // del más reciente al más antiguo
  acumulado: AcumuladoSocio[];
  utilidadTotal: Decimal;
};

/**
 * Por mes y acumulado: utilidad, lo que le toca a cada socio, lo retirado y el saldo por cobrar.
 * Los meses salen de la utilidad (v_reparto_mensual) y de los retiros. `mesActual` = aaaa-mm de Lima.
 */
export function resumenSocios(
  socios: readonly Socio[],
  reparto: readonly FilaReparto[],
  retiros: readonly RetiroResumen[],
  mesActual: string,
): ResumenSocios {
  const porMes = new Map<string, { utilidad: Decimal; vigente: string; filas: FilaReparto[] }>();
  for (const f of reparto) {
    const mes = f.mes.slice(0, 7);
    const actual = porMes.get(mes) ?? { utilidad: new Decimal(f.utilidad_neta_pen), vigente: f.vigente_desde.slice(0, 7), filas: [] };
    actual.filas.push(f);
    porMes.set(mes, actual);
  }

  const retiradoPorMes = new Map<string, Map<string, Decimal>>();
  for (const r of retiros) {
    const mes = r.fecha.slice(0, 7);
    const delMes = retiradoPorMes.get(mes) ?? new Map<string, Decimal>();
    delMes.set(r.socio_id, (delMes.get(r.socio_id) ?? new Decimal(0)).plus(r.monto_pen));
    retiradoPorMes.set(mes, delMes);
  }

  const mesesOrdenados = [...new Set([...porMes.keys(), ...retiradoPorMes.keys()])].sort();
  const acumulado = new Map(
    socios.map((s) => [s.id, { socio: s, toca: new Decimal(0), retirado: new Decimal(0), saldo: new Decimal(0) }]),
  );
  let utilidadTotal = new Decimal(0);
  const meses: MesReparto[] = [];

  for (const mes of mesesOrdenados) {
    const datos = porMes.get(mes);
    const montos = datos ? repartirUtilidad(datos.utilidad, datos.filas) : new Map<string, Decimal>();
    const retiradoMes = retiradoPorMes.get(mes) ?? new Map<string, Decimal>();
    const celdas = new Map<string, CeldaSocio>();
    for (const a of acumulado.values()) {
      const id = a.socio.id;
      const fila = datos?.filas.find((f) => f.socio_id === id);
      const tocaMes = montos.get(id) ?? new Decimal(0);
      const retiradoSocio = retiradoMes.get(id) ?? new Decimal(0);
      const saldoMes = tocaMes.minus(retiradoSocio);
      a.toca = a.toca.plus(tocaMes);
      a.retirado = a.retirado.plus(retiradoSocio);
      a.saldo = a.saldo.plus(saldoMes);
      celdas.set(id, {
        porcentaje: fila ? new Decimal(fila.porcentaje) : null,
        toca: tocaMes,
        retirado: retiradoSocio,
        saldoMes,
        saldoAcumulado: a.saldo,
      });
    }
    const utilidad = datos?.utilidad ?? new Decimal(0);
    utilidadTotal = utilidadTotal.plus(utilidad);
    meses.push({ mes, utilidad, vigenteDesde: datos?.vigente ?? null, provisional: mes === mesActual, socios: celdas });
  }

  return {
    meses: meses.reverse(),
    acumulado: [...acumulado.values()],
    utilidadTotal,
  };
}

/** Socios que aparecen en el resumen: los activos y los inactivos con movimientos; el principal primero. */
export function sociosVisibles(socios: readonly Socio[], resumen: ResumenSocios): Socio[] {
  const conMovimientos = new Set(
    resumen.acumulado.filter((a) => !a.toca.isZero() || !a.retirado.isZero()).map((a) => a.socio.id),
  );
  return socios
    .filter((s) => s.activo || conMovimientos.has(s.id))
    .sort((a, b) => Number(b.es_principal) - Number(a.es_principal) || a.nombre.localeCompare(b.nombre, 'es'));
}
