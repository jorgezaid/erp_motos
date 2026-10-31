/**
 * Texto de una factura electrónica de SUNAT tal como lo extrae `unpdf` (formato «SEE-SOL»).
 * Anonimizado a partir de una factura real del cliente: proveedor, cliente, RUC, direcciones,
 * VIN y motores son ficticios; la estructura, los montos y la fecha se conservan. Cada VIN y su
 * motor siguen compartiendo los últimos 6 caracteres.
 */
export const TEXTO_FACTURA_SOLES = `PROVEEDOR DEMO S.A.C.
AV. DEMO 123 URB. EJEMPLO
LIMA - LIMA - LIMA
FACTURA ELECTRONICA
RUC: 20100000001
E001-4
Fecha de Emisión : 17/10/2026
Señor(es) : CLIENTE DEMO S.A.C.
RUC : 20600000002
Establecimiento del Emisor :
AV. DEMO 123 URB. EJEMPLO -
LIMA-LIMA-
LIMA
Tipo de Moneda : SOLES
Observación :
Forma de pago: Contado
Cantidad Unidad Medida Código Descripción Valor Unitario ICBPER
6.00 UNIDAD COLOR 1
ROJO 2
AZULES 3
VERDES
VIN:TSTVN1A1ATX100150 TSTVN1A1ATX100160
TSTVN1A1ATX100162 TSTVN1A1ATX100143
TSTVN1A1ATX100144 TSTVN1A1ATX100145
MOTOR:TSTMT1500W26100150
TSTMT1500W26100160 TSTMT1500W26100162
TSTMT1500W26100143 TSTMT1500W26100144
TSTMT1500W26100145
1754.20 0.00
Valor de Venta de Operaciones Gratuitas : S/ 0.00
SON: DOCE MIL CUATROCIENTOS DIECINUEVE Y 74/100 SOLES
Sub Total Ventas : S/ 10,525.20
Anticipos : S/ 0.00
Descuentos : S/ 0.00
Valor Venta : S/ 10,525.20
ISC : S/ 0.00
IGV : S/ 1,894.54
ICBPER : S/ 0.00
Otros Cargos : S/ 0.00
Otros Tributos : S/ 0.00
Monto de redondeo : S/ 0.00
Importe Total : S/ 12,419.74
Esta es una representación impresa de la factura electrónica, generada en el Sistema de SUNAT. Puede
verificarla utilizando su clave SOL.`;

/** Variante en dólares (misma estructura): la compra local es solo en soles. */
export const TEXTO_FACTURA_DOLARES = TEXTO_FACTURA_SOLES.replace('Tipo de Moneda : SOLES', 'Tipo de Moneda : DOLARES AMERICANOS')
  .replace(/S\/ /g, 'US$ ')
  .replace('74/100 SOLES', '74/100 DOLARES AMERICANOS');

/** Variante con dos líneas (dos modelos) y un número de motor que no coincide con su VIN. */
export const TEXTO_FACTURA_DOS_LINEAS = `PROVEEDOR DEMO S.A.C.
FACTURA ELECTRONICA
RUC: 20100000001
E001-15
Fecha de Emisión : 03/11/2026
Señor(es) : CLIENTE DEMO S.A.C.
RUC : 20600000002
Tipo de Moneda : SOLES
Cantidad Unidad Medida Código Descripción Valor Unitario ICBPER
2.00 UNIDAD TRIMOTO XSDU-29 COLOR 2
NEGROS
VIN:TSTVN1A1ATX200001 TSTVN1A1ATX200002
MOTOR:TSTMT1500W26200001 TSTMT1500W26999999
2500.00 0.00
1.00 UNIDAD BICIMOTO XSDU-17 COLOR 1 GRIS
VIN:TSTVN1A1ATX300001
MOTOR:TSTMT1500W26300001
1200.50 0.00
Valor de Venta de Operaciones Gratuitas : S/ 0.00
Sub Total Ventas : S/ 6,200.50
Descuentos : S/ 0.00
Valor Venta : S/ 6,200.50
IGV : S/ 1,116.09
Importe Total : S/ 7,316.59`;
