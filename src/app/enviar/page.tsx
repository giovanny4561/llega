import type { Metadata } from "next";
import { Suspense } from "react";
import { AsistenteEnvio } from "@/components/enviar/AsistenteEnvio";
import { Encabezado } from "@/components/Marca";
import { Saludo } from "@/components/Saludo";

export const metadata: Metadata = { title: "Enviar plata · Llega" };

export default function Enviar() {
  return (
    <>
      <Encabezado derecha={<Saludo />} />
      <main className="flex-1">
        {/* El asistente lee el escenario de la URL; sin Suspense el resto no se puede prerenderizar. */}
        <Suspense fallback={<div className="mx-auto mt-10 h-96 max-w-2xl px-4" aria-busy="true" />}>
          <AsistenteEnvio />
        </Suspense>
      </main>
    </>
  );
}
