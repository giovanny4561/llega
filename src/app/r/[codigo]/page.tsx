import type { Metadata } from "next";
import { Suspense } from "react";
import { Marca } from "@/components/Marca";
import { VistaCarmen } from "@/components/VistaCarmen";

export const metadata: Metadata = { title: "Te enviaron plata · Llega" };

export default function PaginaReclamo({ params }: { params: Promise<{ codigo: string }> }) {
  return (
    <>
      <header className="bg-canario">
        <div className="mx-auto max-w-xl px-4 py-3">
          <Marca />
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pt-7 pb-16 text-[1.25rem] leading-relaxed">
        <Suspense fallback={<div className="esqueleto h-96" aria-busy="true" />}>
          {params.then(({ codigo }) => (
            <VistaCarmen codigo={codigo} />
          ))}
        </Suspense>
      </main>
    </>
  );
}
