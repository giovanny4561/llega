import type { Metadata } from "next";
import { Encabezado } from "@/components/Marca";
import { PanelVivo } from "@/components/PanelVivo";

export const metadata: Metadata = { title: "Métricas en vivo · Llega" };

export default function PaginaPanel() {
  return (
    <>
      <Encabezado ancho="max-w-6xl md:px-8" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-8 pb-16 md:px-8">
        <h1 className="condensada text-[2.75rem] leading-none font-extrabold md:text-[3.5rem]">Llega en vivo</h1>
        <p className="mt-3 max-w-[60ch] text-lg">Datos en vivo de la demo; personas sintéticas, dinero de prueba.</p>
        <div className="mt-6">
          <PanelVivo />
        </div>
      </main>
    </>
  );
}
