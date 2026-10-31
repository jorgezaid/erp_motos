/**
 * De la factura SUNAT a la vista previa de «Nueva compra local» (D44, solo admin). Funciones
 * puras: la Server Action consulta el proveedor y los modelos y arma con esto la respuesta.
 */
import { Decimal } from '@/lib/decimal';
import { MENSAJE_FACTURA_DOLARES, vinsDeFactura, type FacturaSunat, type VinsFactura } from './sunat';

/** `linea`: índice de la línea en la factura (para saber de qué ítem es cada VIN). */
export type LineaCompraLeida = { linea: number; model_id: string; cantidad: string; precio: string; descripcion: string };

export type CompraLeida = {
  /** null: proveedor nuevo con `nombre` y `ruc` (o sin RUC si la factura no lo trae). */
  proveedor_id: string | null;
  proveedor_nombre: string;
  proveedor_ruc: string;
  aviso_proveedor: string | null;
  nro_factura: string;
  fecha_compra: string;
  /** La factura SUNAT trae el valor unitario sin IGV. */
  precio_incluye_igv: false;
  lineas: LineaCompraLeida[];
  igv: string | null;
  total: string | null;
};

export type FacturaCompraLeida = {
  /** null si la factura está en dólares: los datos de la compra se completan a mano. */
  compra: CompraLeida | null;
  aviso_moneda: string | null;
  vins: VinsFactura;
};

export type ProveedorPorRuc = { id: string; nombre: string; activo: boolean };
export type ModeloCatalogo = { id: string; codigo_modelo: string };

const compacto = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Modelo cuyo código aparece en la descripción («TRIMOTO XSDU-29 …» → XSDU-29), sin distinguir
 * espacios ni guiones. Si varios coinciden gana el código más largo (XSDU-29 antes que XSDU-2).
 */
export function sugerirModelo(descripcion: string, modelos: readonly ModeloCatalogo[]): string | null {
  const texto = compacto(descripcion);
  const candidatos = modelos
    .filter((m) => {
      const c = compacto(m.codigo_modelo);
      // Que no siga otro dígito: XSDU-2 no coincide con «XSDU-29»
      return c.length > 0 && new RegExp(`${c}(?![0-9])`).test(texto);
    })
    .sort((a, b) => compacto(b.codigo_modelo).length - compacto(a.codigo_modelo).length);
  return candidatos[0]?.id ?? null;
}

/** «6.00» → «6»; una cantidad con decimales se deja como viene (la validación la rechaza). */
export function cantidadDeLinea(cantidad: string): string {
  try {
    const d = new Decimal(cantidad);
    return d.isInteger() ? d.toFixed(0) : cantidad;
  } catch {
    return cantidad;
  }
}

export function compraDeFactura(
  f: FacturaSunat,
  proveedor: ProveedorPorRuc | null,
  modelos: readonly ModeloCatalogo[],
): FacturaCompraLeida {
  const vins = vinsDeFactura(f);
  if (f.moneda === 'USD') return { compra: null, aviso_moneda: MENSAJE_FACTURA_DOLARES, vins };

  const ruc = f.emisor.ruc ?? '';
  const activo = proveedor?.activo ? proveedor : null;
  let aviso: string | null = null;
  if (proveedor && !proveedor.activo) {
    aviso = `El proveedor ${proveedor.nombre} (RUC ${ruc}) está desactivado: actívalo en Proveedores o elige otro.`;
  } else if (!proveedor) {
    aviso = ruc
      ? `No hay un proveedor con RUC ${ruc}: se registrará al crear la compra.`
      : 'La factura no trae el RUC del proveedor: elígelo o regístralo.';
  }
  return {
    compra: {
      proveedor_id: activo?.id ?? null,
      proveedor_nombre: activo?.nombre ?? f.emisor.razon_social ?? '',
      proveedor_ruc: ruc,
      aviso_proveedor: aviso,
      nro_factura: f.serie_numero ?? '',
      fecha_compra: f.fecha_emision ?? '',
      precio_incluye_igv: false,
      lineas: f.lineas.map((l, linea) => ({
        linea,
        model_id: sugerirModelo(l.descripcion, modelos) ?? '',
        cantidad: cantidadDeLinea(l.cantidad),
        precio: l.valor_unitario,
        descripcion: l.descripcion,
      })),
      igv: f.igv,
      total: f.total,
    },
    aviso_moneda: null,
    vins,
  };
}
