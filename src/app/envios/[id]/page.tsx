import type { Metadata } from "next";
import { Suspense } from "react";
import { EstadoEnvio } from "@/components/EstadoEnvio";
import { Encabezado } from "@/components/Marca";
import { Saludo } from "@/components/Saludo";

export const metadata: Metadata = { title: "Tu envío · Llega" };

export default function PaginaEnvio({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <Encabezado derecha={<Saludo />} />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-6 pb-16">
        <Suspense fallback={<div className="esqueleto h-96" aria-busy="true" />}>
          {params.then(({ id }) => (
            <EstadoEnvio id={id} />
          ))}
        </Suspense>
      </main>
    </>
  );
}
