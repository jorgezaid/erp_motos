'use client';

import { CheckCircle2, CircleAlert, CircleHelp, Copy, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { EstadoUnidad } from '@/components/estado-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { compararConteo, MAX_LECTURAS_CONTEO, parsearLecturas } from '@/lib/conteo';
import { normalizarSerial } from '@/lib/registro';
import { avisar } from '@/lib/toast';
import type { Database } from '@/types/database';
import { registrarConteo } from './acciones';

export type MotoEsperada = {
  vin: string;
  modelo: string;
  estado: Database['public']['Enums']['vehicle_status'];
  colores: string;
};

type UltimaLectura = { vin: string; tipo: 'encontrada' | 'no_cuadra' | 'repetida' };

export function ConteoFisico({
  ubicaciones,
  ubicacionId,
  esperadas,
}: {
  ubicaciones: { id: string; nombre: string }[];
  ubicacionId: string | null;
  esperadas: MotoEsperada[];
}) {
  const router = useRouter();
  const [lecturas, setLecturas] = useState<string[]>([]);
  const [escaneo, setEscaneo] = useState('');
  const [pegado, setPegado] = useState('');
  const [notas, setNotas] = useState('');
  const [ultima, setUltima] = useState<UltimaLectura | null>(null);
  const [pendiente, startTransition] = useTransition();
  const refEscaneo = useRef<HTMLInputElement>(null);

  const r = useMemo(() => compararConteo(esperadas, lecturas), [esperadas, lecturas]);
  const vinsEsperados = useMemo(() => new Set(esperadas.map((e) => e.vin)), [esperadas]);
  const excede = lecturas.length > MAX_LECTURAS_CONTEO;
  const nombreUbicacion = ubicaciones.find((u) => u.id === ubicacionId)?.nombre ?? '';

  // Aviso si se sale de la página con lecturas sin guardar
  useEffect(() => {
    if (lecturas.length === 0) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [lecturas.length]);

  function agregar(nuevas: string[]) {
    if (nuevas.length === 0) return;
    const ya = new Set(lecturas);
    const ultimaVin = nuevas[nuevas.length - 1] ?? '';
    setUltima({
      vin: ultimaVin,
      tipo: ya.has(ultimaVin) || nuevas.indexOf(ultimaVin) < nuevas.length - 1 ? 'repetida' : vinsEsperados.has(ultimaVin) ? 'encontrada' : 'no_cuadra',
    });
    setLecturas((l) => [...l, ...nuevas]);
  }

  function agregarEscaneo() {
    const vin = normalizarSerial(escaneo);
    setEscaneo('');
    refEscaneo.current?.focus();
    if (vin) agregar([vin]);
  }

  function agregarPegado() {
    agregar(parsearLecturas(pegado));
    setPegado('');
  }

  function guardar() {
    if (!ubicacionId) return;
    startTransition(async () => {
      const res = await registrarConteo({ ubicacionId, lecturas, notas });
      if (avisar(res, 'Conteo guardado') && res.ok) {
        setLecturas([]);
        router.push(`/inventario/conteos/${res.datos.id}`);
      }
    });
  }

  return (
    <div className="grid max-w-5xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>1. Ubicación</CardTitle>
          <CardDescription>Al cambiar de ubicación se empieza un conteo nuevo.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="ubicacion-conteo">Ubicación</Label>
            <Select
              value={ubicacionId ?? ''}
              onValueChange={(id) => {
                if (lecturas.length > 0 && !window.confirm('Se perderán las lecturas de este conteo. ¿Cambiar de ubicación?')) return;
                router.push(`/inventario/conteo?ubicacion=${id}`);
              }}
            >
              <SelectTrigger id="ubicacion-conteo" className="w-full" aria-label="Ubicación">
                <SelectValue placeholder="Elige la ubicación que vas a contar" />
              </SelectTrigger>
              <SelectContent>
                {ubicaciones.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {ubicacionId && (
            <p className="self-end text-sm text-muted-foreground">
              Según el sistema hay <strong className="text-foreground">{esperadas.length}</strong> moto(s) en {nombreUbicacion}{' '}
              (sin contar las vendidas).
            </p>
          )}
        </CardContent>
      </Card>

      {ubicacionId && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>2. VIN que están físicamente</CardTitle>
              <CardDescription>Con el escáner, cada lectura termina con Enter. También puedes pegar una lista (un VIN por línea).</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <form
                className="grid content-start gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  agregarEscaneo();
                }}
              >
                <Label htmlFor="escaneo-conteo">Escanear VIN</Label>
                <div className="flex gap-2">
                  <Input
                    id="escaneo-conteo"
                    ref={refEscaneo}
                    value={escaneo}
                    onChange={(e) => setEscaneo(e.target.value)}
                    autoFocus
                    autoComplete="off"
                    placeholder="Escanea o escribe y pulsa Enter"
                  />
                  <Button type="submit" variant="outline">
                    Agregar
                  </Button>
                </div>
                {ultima && <AvisoLectura ultima={ultima} />}
              </form>
              <div className="grid gap-1.5">
                <Label htmlFor="pegado-conteo">Pegar lista</Label>
                <Textarea id="pegado-conteo" rows={3} value={pegado} onChange={(e) => setPegado(e.target.value)} placeholder="Un VIN por línea" />
                <Button type="button" variant="outline" onClick={agregarPegado} disabled={!pegado.trim()} className="justify-self-start">
                  Agregar lista
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <span className="text-sm text-muted-foreground">
                  {lecturas.length} lectura(s){r.repetidas.length > 0 && ` · ${r.repetidas.length} VIN leído(s) más de una vez`}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={lecturas.length === 0}
                  onClick={() => {
                    setLecturas((l) => l.slice(0, -1));
                    setUltima(null);
                  }}
                >
                  <Undo2 aria-hidden /> Quitar la última
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={lecturas.length === 0}
                  onClick={() => {
                    if (window.confirm('¿Borrar todas las lecturas?')) {
                      setLecturas([]);
                      setUltima(null);
                    }
                  }}
                >
                  Empezar de nuevo
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-3">
            <Resumen titulo="Encontradas" valor={`${r.encontradas.length} de ${esperadas.length}`} />
            <Resumen titulo="Faltan (no escaneadas)" valor={r.faltantes.length} alerta={r.faltantes.length > 0} />
            <Resumen titulo="Escaneadas que no cuadran" valor={r.noCuadran.length} alerta={r.noCuadran.length > 0} />
          </div>

          {r.faltantes.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Faltan: el sistema las tiene aquí y no se escanearon</CardTitle>
                <CardDescription>Posibles vendidas sin registrar, movidas a otra ubicación o perdidas.</CardDescription>
              </CardHeader>
              <CardContent>
                <TablaMotos motos={r.faltantes} />
              </CardContent>
            </Card>
          )}

          {r.noCuadran.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Escaneadas que no cuadran</CardTitle>
                <CardDescription>
                  No están en {nombreUbicacion} según el sistema. Al guardar se indica si están en otra ubicación, vendidas o no registradas.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-1 font-mono text-sm sm:grid-cols-2">
                  {r.noCuadran.map((n) => (
                    <li key={n.vin}>
                      {n.vin}
                      {n.veces > 1 && <span className="text-muted-foreground"> ×{n.veces}</span>}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {r.encontradas.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Encontradas</CardTitle>
              </CardHeader>
              <CardContent>
                <TablaMotos motos={r.encontradas} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>3. Guardar el conteo</CardTitle>
              <CardDescription>Queda con la fecha y tu usuario. No mueve ni cambia ninguna moto.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="notas-conteo">Notas (opcional)</Label>
                <Textarea id="notas-conteo" rows={2} maxLength={500} value={notas} onChange={(e) => setNotas(e.target.value)} />
              </div>
              {excede && (
                <p className="text-sm text-destructive">
                  Un conteo admite como máximo {MAX_LECTURAS_CONTEO} lecturas. Divide el conteo.
                </p>
              )}
              <Button type="button" onClick={guardar} disabled={pendiente || excede} className="justify-self-start">
                {pendiente ? 'Guardando…' : 'Guardar conteo'}
              </Button>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function AvisoLectura({ ultima }: { ultima: UltimaLectura }) {
  const { Icono, texto, clase } = {
    encontrada: { Icono: CheckCircle2, texto: 'encontrada', clase: 'text-emerald-700 dark:text-emerald-400' },
    no_cuadra: { Icono: CircleHelp, texto: 'no está en esta ubicación según el sistema', clase: 'text-amber-700 dark:text-amber-400' },
    repetida: { Icono: Copy, texto: 'ya se había leído', clase: 'text-muted-foreground' },
  }[ultima.tipo];
  return (
    <p className={`flex items-center gap-1.5 text-sm ${clase}`} aria-live="polite">
      <Icono className="size-4" aria-hidden />
      <span className="font-mono">{ultima.vin}</span>: {texto}
    </p>
  );
}

function Resumen({ titulo, valor, alerta = false }: { titulo: string; valor: React.ReactNode; alerta?: boolean }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        {alerta && <CircleAlert className="size-4 text-amber-600" aria-hidden />}
        {titulo}
      </p>
      <p className="text-2xl font-semibold tabular-nums">{valor}</p>
    </div>
  );
}

function TablaMotos({ motos }: { motos: readonly MotoEsperada[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>VIN</TableHead>
          <TableHead>Modelo</TableHead>
          <TableHead>Colores</TableHead>
          <TableHead>Estado</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {motos.map((m) => (
          <TableRow key={m.vin}>
            <TableCell className="font-mono">{m.vin}</TableCell>
            <TableCell>{m.modelo}</TableCell>
            <TableCell>{m.colores || '—'}</TableCell>
            <TableCell>
              <EstadoUnidad estado={m.estado} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
