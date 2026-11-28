import Link from "next/link";
import { IconoRuta } from "./Iconos";

export function Marca({ grande = false }: { grande?: boolean }) {
  return (
    <span className={`condensada inline-flex items-center gap-2 font-extrabold ${grande ? "text-5xl" : "text-3xl"}`}>
      <IconoRuta className={grande ? "h-6 w-10" : "h-4 w-7"} />
      Llega
    </span>
  );
}

/** Barra superior de las pantallas de María. Carmen no la ve: su vista es mínima. */
export function Encabezado({ derecha, ancho = "max-w-2xl" }: { derecha?: React.ReactNode; ancho?: string }) {
  return (
    <header className="bg-canario">
      <div className={`mx-auto flex ${ancho} items-center justify-between gap-4 px-4 py-3`}>
        <Link href="/" className="rounded-md" aria-label="Llega, ir al inicio">
          <Marca />
        </Link>
        {derecha}
      </div>
    </header>
  );
}
