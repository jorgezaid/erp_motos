/**
 * Factura electrónica de SUNAT (D44): interpreta el texto extraído del PDF (formato «SEE-SOL»
 * del portal de SUNAT). Funciones puras: no leen el PDF ni la BD. El resultado solo llena una
 * vista previa editable; nunca se guarda sin que el usuario lo confirme.
 */
import { Decimal } from '@/lib/decimal';
import { normalizarSerial } from '@/lib/registro';

export type Moneda = 'PEN' | 'USD';
export type LineaFactura = { cantidad: string; unidad: string; descripcion: string; valor_unitario: string };
export type PistaColor = { color: string; cantidad: number };
export type ParVinMotor = { vin: string; motor: string };
/** `linea`: índice (desde 0) de la línea de la factura donde viene el VIN; no es un monto. */
export type UnidadFactura = ParVinMotor & { linea: number };

export type FacturaSunat = {
  emisor: { ruc: string | null; razon_social: string | null };
  serie_numero: string | null;
  /** yyyy-mm-dd */
  fecha_emision: string | null;
  moneda: Moneda | null;
  lineas: LineaFactura[];
  descuentos: string | null;
  igv: string | null;
  total: string | null;
  unidades: UnidadFactura[];
  pistas_color: PistaColor[];
  /** Avisos sobre VIN y motores (no mencionan montos: también los ve el técnico). */
  avisos_vin: string[];
};

/** Lo único que ve quien registra unidades (técnico, vendedor_tecnico): sin precios ni totales. */
export type VinsFactura = { unidades: UnidadFactura[]; pistas_color: PistaColor[]; avisos: string[] };

export const MENSAJE_FACTURA_DOLARES =
  'Esta factura está en dólares. Las compras locales se registran en soles: completa los datos a mano.';
export const MENSAJE_NO_ES_FACTURA = 'El PDF no parece una factura electrónica de SUNAT. Completa los datos a mano.';

/** VIN (ISO 3779): 17 caracteres, sin I, O ni Q. */
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;
const MOTOR = /^[A-Z0-9][A-Z0-9-]{7,39}$/;
const MONTO = String.raw`(?:S\/|US\$|\$)?\s*(-?[\d,]+\.\d{2,})`;

/** «10,525.20» → «10525.20» */
function monto(texto: string | undefined): string | null {
  return texto ? texto.replace(/,/g, '') : null;
}

function buscar(texto: string, re: RegExp): string | undefined {
  return re.exec(texto)?.[1]?.trim();
}

function leerMoneda(texto: string): Moneda | null {
  const m = buscar(texto, /Tipo de Moneda\s*:\s*(.+)/i)?.toUpperCase();
  if (m?.includes('DOLAR') || m?.includes('DÓLAR')) return 'USD';
  if (m?.includes('SOL')) return 'PEN';
  if (/Importe Total\s*:\s*US\$/i.test(texto)) return 'USD';
  if (/Importe Total\s*:\s*S\//i.test(texto)) return 'PEN';
  return null;
}

/** «17/10/2026» → «2026-10-17» */
function leerFecha(texto: string): string | null {
  const m = /Fecha de Emisi[oó]n\s*:\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(texto);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

const INICIO_LINEA = /^(?<cantidad>\d+\.\d{2,})\s+(?<unidad>[A-ZÁÉÍÓÚÑ]+)\s*(?<resto>.*)$/;
/** Valor unitario e ICBPER al final de la línea. */
const FIN_LINEA = /^(?<valor>\d[\d,]*\.\d{2,})\s+\d[\d,]*\.\d{2,}$/;

/**
 * Líneas del detalle: «6.00 UNIDAD <descripción en varias líneas> … 1754.20 0.00». La cantidad
 * lleva decimales, así que una línea de la descripción como «2 AZULES» no abre otra línea.
 */
function leerLineas(texto: string): LineaFactura[] {
  const filas = texto.split(/\r?\n/).map((l) => l.trim());
  const inicio = filas.findIndex((l) => /^Cantidad\s+Unidad/i.test(l));
  if (inicio < 0) return [];
  const lineas: LineaFactura[] = [];
  let actual: { cantidad: string; unidad: string; partes: string[] } | null = null;
  for (const fila of filas.slice(inicio + 1)) {
    if (/^(Valor de Venta de Operaciones|SON:|Sub Total)/i.test(fila)) break;
    if (!actual) {
      const g = INICIO_LINEA.exec(fila)?.groups;
      if (g?.cantidad && g.unidad) actual = { cantidad: g.cantidad, unidad: g.unidad, partes: g.resto ? [g.resto] : [] };
      continue;
    }
    const valor = FIN_LINEA.exec(fila)?.groups?.valor;
    if (valor) {
      lineas.push({
        cantidad: actual.cantidad,
        unidad: actual.unidad,
        descripcion: actual.partes.join(' ').replace(/\s+/g, ' ').trim(),
        valor_unitario: valor.replace(/,/g, ''),
      });
      actual = null;
    } else if (fila) {
      actual.partes.push(fila);
    }
  }
  return lineas;
}

const ETIQUETA_VIN = /\b(?:VIN|CHASIS|N[°º]?\s*DE\s*CHASIS|SERIE)\s*[:.]?/i;
const ETIQUETA_MOTOR = /\b(?:N[°º]?\s*DE\s*)?MOTOR(?:ES)?\s*[:.]?/i;
const ETIQUETA_COLOR = /\bCOLOR(?:ES)?\s*[:.]?/i;

function tokens(texto: string): string[] {
  return texto
    .split(/[\s,;/]+/)
    .map(normalizarSerial)
    .filter(Boolean);
}

/** VIN y motores de una descripción: «VIN: … MOTOR: …». Sin la etiqueta VIN, cualquier VIN suelto. */
function leerSeriales(descripcion: string): { vins: string[]; motores: string[] } {
  const iVin = descripcion.search(ETIQUETA_VIN);
  if (iVin < 0) return { vins: tokens(descripcion).filter((t) => VIN.test(t) && /\d/.test(t) && /[A-Z]/.test(t)), motores: [] };
  // La etiqueta MOTOR que cuenta es la que sigue a los VIN («MOTOR 1500W» antes no son seriales)
  const despues = descripcion.slice(iVin + 3).search(ETIQUETA_MOTOR);
  const iMotor = despues < 0 ? -1 : iVin + 3 + despues;
  const vins = tokens(descripcion.slice(iVin, iMotor < 0 ? undefined : iMotor).replace(ETIQUETA_VIN, ' ')).filter((t) =>
    VIN.test(t),
  );
  const motores =
    iMotor < 0
      ? []
      : tokens(descripcion.slice(iMotor).replace(ETIQUETA_MOTOR, ' ')).filter((t) => MOTOR.test(t) && /\d/.test(t));
  return { vins, motores };
}

/** Plurales de los colores comunes; el resto se deja como viene (el usuario lo corrige). */
const SINGULAR: Record<string, string> = {
  AZULES: 'AZUL',
  GRISES: 'GRIS',
  MARRONES: 'MARRON',
  VERDES: 'VERDE',
  CELESTES: 'CELESTE',
  BEIGES: 'BEIGE',
};

export function singularColor(palabra: string): string {
  const p = palabra.toUpperCase();
  if (SINGULAR[p]) return SINGULAR[p];
  // ROJOS → ROJO, NARANJAS → NARANJA, PLATEADOS → PLATEADO
  if (/[OA]S$/.test(p) && p.length > 3) return p.slice(0, -1);
  return p;
}

/**
 * «COLOR 1 ROJO 2 AZULES 3 VERDES» → ROJO ×1, AZUL ×2, VERDE ×3. Solo después de la etiqueta
 * COLOR y antes de los VIN y motores. Colores repetidos se suman.
 */
export function pistasDeColor(descripcion: string): PistaColor[] {
  const iColor = descripcion.search(ETIQUETA_COLOR);
  if (iColor < 0) return [];
  const fin = [descripcion.search(ETIQUETA_VIN), descripcion.search(ETIQUETA_MOTOR)].filter((i) => i > iColor);
  const tramo = descripcion.slice(iColor, fin.length ? Math.min(...fin) : undefined).replace(ETIQUETA_COLOR, ' ');
  const pistas = new Map<string, number>();
  for (const [, cantidad = '0', nombre = ''] of tramo.matchAll(/(\d+)\s+([A-ZÁÉÍÓÚÑ]+(?:\s+[A-ZÁÉÍÓÚÑ]+)*)/giu)) {
    const color = nombre.split(/\s+/).map(singularColor).join(' ');
    pistas.set(color, (pistas.get(color) ?? 0) + Number(cantidad));
  }
  return [...pistas].map(([color, cantidad]) => ({ color, cantidad }));
}

/**
 * Empareja cada VIN con el motor que termina en los mismos 6 caracteres. Si no hay uno (o hay
 * más de uno), el motor queda vacío para escribirlo a mano.
 */
export function emparejarVinMotor(vins: readonly string[], motores: readonly string[]): { unidades: ParVinMotor[]; avisos: string[] } {
  const avisos: string[] = [];
  const usados = new Set<string>();
  const unidades = vins.map((vin) => {
    const candidatos = motores.filter((m) => m.slice(-6) === vin.slice(-6) && !usados.has(m));
    const [motor] = candidatos;
    if (motor !== undefined && candidatos.length === 1) {
      usados.add(motor);
      return { vin, motor };
    }
    avisos.push(
      candidatos.length === 0
        ? `El VIN ${vin} no tiene un motor que termine en ${vin.slice(-6)}: escríbelo a mano.`
        : `El VIN ${vin} tiene varios motores que terminan en ${vin.slice(-6)}: elige el correcto.`,
    );
    return { vin, motor: '' };
  });
  const sobrantes = motores.filter((m) => !usados.has(m));
  if (sobrantes.length) avisos.push(`Motores sin VIN: ${sobrantes.join(', ')}.`);
  const repetidos = vins.filter((v, i) => vins.indexOf(v) !== i);
  if (repetidos.length) avisos.push(`VIN repetidos en la factura: ${[...new Set(repetidos)].join(', ')}.`);
  return { unidades, avisos };
}

/** Interpreta el texto del PDF. null si no parece una factura electrónica de SUNAT. */
export function leerFacturaSunat(texto: string): FacturaSunat | null {
  if (!/FACTURA\s+ELECTR[OÓ]NICA/i.test(texto)) return null;
  // El primer RUC es el del emisor; el del cliente viene después de «Señor(es)»
  const cabecera = texto.split(/Señor\(es\)/i)[0] ?? texto;
  const lineas = leerLineas(texto);

  const unidades: UnidadFactura[] = [];
  const avisos: string[] = [];
  const pistas = new Map<string, number>();
  for (const [i, l] of lineas.entries()) {
    const { vins, motores } = leerSeriales(l.descripcion);
    const par = emparejarVinMotor(vins, motores);
    unidades.push(...par.unidades.map((u) => ({ ...u, linea: i })));
    avisos.push(...par.avisos);
    const cantidad = new Decimal(l.cantidad);
    if (vins.length > 0 && !cantidad.eq(vins.length)) {
      const n = lineas.length > 1 ? ` (línea ${i + 1})` : '';
      avisos.push(`La factura dice ${cantidad.toString()} unidades${n} pero trae ${vins.length} VIN.`);
    }
    for (const p of pistasDeColor(l.descripcion)) pistas.set(p.color, (pistas.get(p.color) ?? 0) + p.cantidad);
  }
  if (lineas.length > 0 && unidades.length === 0) avisos.push('La factura no trae VIN: regístralos a mano.');

  return {
    emisor: {
      ruc: buscar(cabecera, /RUC\s*:?\s*(\d{11})/i) ?? null,
      razon_social: texto.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? null,
    },
    serie_numero: buscar(texto, /^\s*([A-Z][A-Z0-9]{3}-\d{1,8})\s*$/m) ?? null,
    fecha_emision: leerFecha(texto),
    moneda: leerMoneda(texto),
    lineas,
    descuentos: monto(buscar(texto, new RegExp(`^\\s*Descuentos\\s*:\\s*${MONTO}`, 'im'))),
    igv: monto(buscar(texto, new RegExp(`^\\s*IGV\\s*:\\s*${MONTO}`, 'im'))),
    total: monto(buscar(texto, new RegExp(`Importe Total\\s*:\\s*${MONTO}`, 'i'))),
    unidades,
    pistas_color: [...pistas].map(([color, cantidad]) => ({ color, cantidad })),
    avisos_vin: avisos,
  };
}

/** Solo VIN, motor y pistas de color, campo por campo (nunca un spread de la factura). */
export function vinsDeFactura(f: FacturaSunat): VinsFactura {
  return {
    unidades: f.unidades.map((u) => ({ vin: u.vin, motor: u.motor, linea: u.linea })),
    pistas_color: f.pistas_color.map((p) => ({ color: p.color, cantidad: p.cantidad })),
    avisos: [...f.avisos_vin],
  };
}

export type Cuadre = { cuadra: boolean; subtotal: string; esperado: string; total: string; diferencia: string };

/**
 * Σ cantidad × valor unitario (a céntimos, half-up) + IGV = importe total. null si falta el IGV o
 * el total. Recibe las líneas por separado para recalcular con lo que el usuario corrigió.
 */
export function cuadreFactura(
  lineas: readonly { cantidad: string; valor_unitario: string }[],
  igv: string | null,
  total: string | null,
): Cuadre | null {
  if (igv === null || total === null) return null;
  try {
    const subtotal = lineas
      .reduce((s, l) => s.plus(new Decimal(l.cantidad).times(l.valor_unitario)), new Decimal(0))
      .toDecimalPlaces(2);
    const esperado = subtotal.plus(igv);
    const diferencia = new Decimal(total).minus(esperado);
    return {
      cuadra: diferencia.isZero(),
      subtotal: subtotal.toFixed(2),
      esperado: esperado.toFixed(2),
      total: new Decimal(total).toFixed(2),
      diferencia: diferencia.toFixed(2),
    };
  } catch {
    return null;
  }
}
