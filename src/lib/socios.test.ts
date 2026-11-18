import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { Decimal } from '@/lib/decimal';
import { ErrorReparto, repartirUtilidad, resumenSocios, sociosVisibles, type FilaReparto, type Socio } from './socios';
import { excelSocios, FORMATO_SOLES } from './socios-excel';

const JORGE: Socio = { id: 'j', nombre: 'Jorge', es_principal: true, activo: true };
const FRANCO: Socio = { id: 'f', nombre: 'Franco', es_principal: false, activo: true };

function pct(jorge: number | string, franco: number | string) {
  return [
    { socio_id: 'j', porcentaje: jorge, es_principal: true },
    { socio_id: 'f', porcentaje: franco, es_principal: false },
  ];
}

function filas(mes: string, utilidad: string, jorge: number | string, franco: number | string, desde = mes): FilaReparto[] {
  return pct(jorge, franco).map((p) => ({ ...p, mes: `${mes}-01`, vigente_desde: `${desde}-01`, utilidad_neta_pen: utilidad }));
}

/** Falla la prueba si el valor no existe (en vez de la aserción `!`). */
function hay<T>(valor: T | null | undefined): T {
  if (valor === null || valor === undefined) throw new Error('Se esperaba un valor');
  return valor;
}

const txt = (m: Map<string, Decimal>) => Object.fromEntries([...m].map(([k, v]) => [k, v.toFixed(2)]));

describe('repartirUtilidad (D45, igual que v_reparto_mensual)', () => {
  it('D45: 50/50 de un monto par', () => {
    expect(txt(repartirUtilidad('1000.00', pct(50, 50)))).toEqual({ j: '500.00', f: '500.00' });
  });

  it('D45: los céntimos sobrantes van al socio principal', () => {
    expect(txt(repartirUtilidad('537.29', pct(50, 50)))).toEqual({ j: '268.65', f: '268.64' });
    expect(txt(repartirUtilidad('100.01', pct(50, 50)))).toEqual({ j: '50.01', f: '50.00' });
    expect(txt(repartirUtilidad('100.00', pct('33.33', '66.67')))).toEqual({ j: '33.33', f: '66.67' });
    expect(txt(repartirUtilidad('0.01', pct(50, 50)))).toEqual({ j: '0.01', f: '0.00' });
  });

  it('D45: una pérdida se reparte en negativo y el principal absorbe el céntimo (trunc, como Postgres)', () => {
    // Mismos casos que tests/test_socios.sql
    expect(txt(repartirUtilidad('-100.01', pct(50, 50)))).toEqual({ j: '-50.01', f: '-50.00' });
    expect(txt(repartirUtilidad('-0.03', pct(50, 50)))).toEqual({ j: '-0.02', f: '-0.01' });
    expect(txt(repartirUtilidad('-100.01', pct('33.33', '66.67')))).toEqual({ j: '-33.34', f: '-66.67' });
  });

  it('D45: la suma es siempre exactamente la utilidad', () => {
    for (const u of ['0', '0.01', '-0.01', '12345.67', '-9876.55', '0.99', '1000000.03']) {
      for (const [a, b] of [[50, 50], ['33.33', '66.67'], [70, 30], ['99.99', '0.01']] as const) {
        const m = repartirUtilidad(u, pct(a, b));
        expect([...m.values()].reduce((s, v) => s.plus(v), new Decimal(0)).toFixed(2)).toBe(new Decimal(u).toFixed(2));
      }
    }
  });

  it('D45: exige Σ = 100 % y un solo principal (como la BD)', () => {
    expect(() => repartirUtilidad('10', pct(50, 40))).toThrow(ErrorReparto);
    expect(() =>
      repartirUtilidad('10', [
        { socio_id: 'j', porcentaje: 50, es_principal: false },
        { socio_id: 'f', porcentaje: 50, es_principal: false },
      ]),
    ).toThrow('principal');
  });
});

describe('resumenSocios', () => {
  const reparto = [
    ...filas('2026-09', '-100.01', 50, 50),
    ...filas('2026-10', '2000.00', 50, 50, '2026-09'),
    ...filas('2026-11', '300.00', 40, 60),
  ];
  const retiros = [
    { socio_id: 'f', fecha: '2026-10-15', monto_pen: '800.00' },
    { socio_id: 'j', fecha: '2026-10-20', monto_pen: '200.50' },
    { socio_id: 'j', fecha: '2026-12-02', monto_pen: '100.00' }, // mes solo con retiros
  ];
  const r = resumenSocios([JORGE, FRANCO], reparto, retiros, '2026-11');

  it('D45: meses del más reciente al más antiguo, también los que solo tienen retiros', () => {
    expect(r.meses.map((m) => m.mes)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09']);
    expect(hay(r.meses[0]).vigenteDesde).toBeNull();
    expect(hay(r.meses[0]).utilidad.toFixed(2)).toBe('0.00');
  });

  it('D45: el mes en curso se marca como provisional', () => {
    expect(r.meses.filter((m) => m.provisional).map((m) => m.mes)).toEqual(['2026-11']);
  });

  it('D45: por mes, lo que toca, lo retirado y el saldo (mes y acumulado)', () => {
    const oct = hay(r.meses.find((m) => m.mes === '2026-10'));
    const f = hay(oct.socios.get('f'));
    expect(f.toca.toFixed(2)).toBe('1000.00');
    expect(f.retirado.toFixed(2)).toBe('800.00');
    expect(f.saldoMes.toFixed(2)).toBe('200.00');
    expect(f.saldoAcumulado.toFixed(2)).toBe('150.00'); // −50.00 + 200
    const jorgeNov = hay(hay(r.meses.find((m) => m.mes === '2026-11')).socios.get('j'));
    expect(hay(jorgeNov.porcentaje).toFixed(2)).toBe('40.00');
    expect(jorgeNov.toca.toFixed(2)).toBe('120.00');
  });

  it('D45: acumulado por socio y utilidad total', () => {
    const porSocio = Object.fromEntries(r.acumulado.map((a) => [a.socio.id, [a.toca, a.retirado, a.saldo].map((d) => d.toFixed(2))]));
    // Jorge: −50.01 + 1000 + 120 = 1069.99; retiró 300.50
    expect(porSocio.j).toEqual(['1069.99', '300.50', '769.49']);
    // Franco: −50.00 + 1000 + 180 = 1130.00; retiró 800
    expect(porSocio.f).toEqual(['1130.00', '800.00', '330.00']);
    expect(r.utilidadTotal.toFixed(2)).toBe('2199.99');
  });

  it('un socio que no participa en un mes tiene % vacío y no le toca nada', () => {
    const otro: Socio = { id: 'o', nombre: 'Otro', es_principal: false, activo: true };
    const r2 = resumenSocios([JORGE, FRANCO, otro], filas('2026-10', '10.00', 50, 50), [], '2026-11');
    const c = hay(hay(r2.meses[0]).socios.get('o'));
    expect(c.porcentaje).toBeNull();
    expect(c.toca.toFixed(2)).toBe('0.00');
  });

  it('sociosVisibles: el principal primero y oculta inactivos sin movimientos', () => {
    const inactivo: Socio = { id: 'i', nombre: 'Antes', es_principal: false, activo: false };
    const r3 = resumenSocios([FRANCO, JORGE, inactivo], filas('2026-10', '10.00', 50, 50), [], '2026-11');
    expect(sociosVisibles([FRANCO, JORGE, inactivo], r3).map((s) => s.id)).toEqual(['j', 'f']);
  });
});

describe('excelSocios', () => {
  it('D45: genera las hojas Mensual, Acumulado y Retiros con montos en soles', async () => {
    const r = resumenSocios([JORGE, FRANCO], filas('2026-10', '100.01', 50, 50), [], '2026-11');
    const buffer = await excelSocios(r, [JORGE, FRANCO], [
      { fecha: '2026-10-15', socio: 'Franco', monto_pen: '20.00', metodo: 'Efectivo', nota: '=1+1' },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(wb.worksheets.map((h) => h.name)).toEqual(['Mensual', 'Acumulado', 'Retiros']);

    const mensual = hay(wb.getWorksheet('Mensual'));
    expect(mensual.getRow(2).values).toEqual([undefined, 'Octubre 2026', 100.01, 'Jorge', 50, 50.01, 0, 50.01, 50.01]);
    expect(mensual.getRow(3).getCell(5).value).toBe(50);
    expect(mensual.getRow(2).getCell(5).numFmt).toBe(FORMATO_SOLES);

    const acumulado = hay(wb.getWorksheet('Acumulado'));
    expect(acumulado.getRow(3).values).toEqual([undefined, 'Franco', 50, 0, 50]);

    const retiros = hay(wb.getWorksheet('Retiros'));
    expect(retiros.getRow(2).getCell(3).value).toBe(20);
    // Una nota que parece fórmula queda como texto
    expect(retiros.getRow(2).getCell(5).value).toBe('=1+1');
  });
});
