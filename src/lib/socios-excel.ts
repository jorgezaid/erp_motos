/**
 * Excel del reparto entre socios (D45): hojas Mensual, Acumulado y Retiros, con los montos como
 * números en formato "S/ #,##0.00" (Excel los suma y filtra). Solo se usa en el servidor (admin).
 */
import ExcelJS from 'exceljs';
import { etiquetaMes } from '@/lib/gastos';
import type { ResumenSocios, Socio } from '@/lib/socios';
import type { Decimal } from '@/lib/decimal';

export const FORMATO_SOLES = '"S/ "#,##0.00';
const FORMATO_PORCENTAJE = '0.00" %"';
const FORMATO_FECHA = 'dd/mm/yyyy';

export type RetiroExcel = { fecha: string; socio: string; monto_pen: string | number; metodo: string; nota: string | null };

/** Monto exacto de decimal.js → number para la celda (solo presentación, 2 decimales). */
function n(d: Decimal): number {
  return Number(d.toFixed(2));
}

function encabezado(hoja: ExcelJS.Worksheet, columnas: { titulo: string; ancho: number; formato?: string }[]) {
  hoja.columns = columnas.map((c) => ({ header: c.titulo, width: c.ancho, style: c.formato ? { numFmt: c.formato } : {} }));
  hoja.getRow(1).font = { bold: true };
  hoja.views = [{ state: 'frozen', ySplit: 1 }];
}

/** Fecha aaaa-mm-dd como fecha de Excel (UTC, para que no se corra un día). */
function fechaExcel(fecha: string): Date {
  return new Date(`${fecha}T00:00:00Z`);
}

export async function excelSocios(
  resumen: ResumenSocios,
  socios: readonly Socio[],
  retiros: readonly RetiroExcel[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ERP Vehículos Eléctricos';

  const mensual = wb.addWorksheet('Mensual');
  encabezado(mensual, [
    { titulo: 'Mes', ancho: 18 },
    { titulo: 'Utilidad neta del mes', ancho: 22, formato: FORMATO_SOLES },
    { titulo: 'Socio', ancho: 18 },
    { titulo: '%', ancho: 10, formato: FORMATO_PORCENTAJE },
    { titulo: 'Le toca', ancho: 16, formato: FORMATO_SOLES },
    { titulo: 'Retirado', ancho: 16, formato: FORMATO_SOLES },
    { titulo: 'Saldo del mes', ancho: 16, formato: FORMATO_SOLES },
    { titulo: 'Saldo acumulado', ancho: 18, formato: FORMATO_SOLES },
    { titulo: 'Nota', ancho: 14 },
  ]);
  for (const m of resumen.meses) {
    for (const s of socios) {
      const c = m.socios.get(s.id);
      if (!c) continue;
      mensual.addRow([
        etiquetaMes(m.mes),
        n(m.utilidad),
        s.nombre,
        c.porcentaje === null ? null : n(c.porcentaje),
        n(c.toca),
        n(c.retirado),
        n(c.saldoMes),
        n(c.saldoAcumulado),
        m.provisional ? 'En curso' : null,
      ]);
    }
  }

  const acumulado = wb.addWorksheet('Acumulado');
  encabezado(acumulado, [
    { titulo: 'Socio', ancho: 18 },
    { titulo: 'Le toca', ancho: 18, formato: FORMATO_SOLES },
    { titulo: 'Retirado', ancho: 18, formato: FORMATO_SOLES },
    { titulo: 'Saldo por cobrar', ancho: 18, formato: FORMATO_SOLES },
  ]);
  const visibles = new Set(socios.map((s) => s.id));
  for (const a of resumen.acumulado) {
    if (!visibles.has(a.socio.id)) continue;
    acumulado.addRow([a.socio.nombre, n(a.toca), n(a.retirado), n(a.saldo)]);
  }
  const total = acumulado.addRow(['Utilidad neta total', n(resumen.utilidadTotal)]);
  total.font = { bold: true };

  const hojaRetiros = wb.addWorksheet('Retiros');
  encabezado(hojaRetiros, [
    { titulo: 'Fecha', ancho: 12, formato: FORMATO_FECHA },
    { titulo: 'Socio', ancho: 18 },
    { titulo: 'Monto', ancho: 16, formato: FORMATO_SOLES },
    { titulo: 'Método', ancho: 16 },
    { titulo: 'Nota', ancho: 40 },
  ]);
  for (const r of retiros) {
    hojaRetiros.addRow([fechaExcel(r.fecha), r.socio, Number(r.monto_pen), r.metodo, r.nota]);
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
