'use client';

import { useRouter } from 'next/navigation';
import { BotonConfirmar } from '@/components/confirmar';
import { avisar } from '@/lib/toast';
import { borrarConteo } from '../../conteo/acciones';

/** Solo admin (D46): borra un conteo hecho por error. El inventario no cambia. */
export function BorrarConteo({ id }: { id: string }) {
  const router = useRouter();
  return (
    <BotonConfirmar
      etiqueta="Borrar"
      variante="outline"
      titulo="¿Borrar este conteo?"
      descripcion="Se borra solo el registro del conteo. Ninguna moto cambia."
      confirmar="Borrar"
      alConfirmar={async () => {
        const ok = avisar(await borrarConteo(id), 'Conteo borrado');
        if (ok) router.push('/inventario/conteos');
        return ok;
      }}
    />
  );
}
