import { BotonProbar, EscenariosDemo } from "@/components/BotonesDemo";
import { IconoFlecha } from "@/components/Iconos";
import { Marca } from "@/components/Marca";
import { ParaElJurado } from "@/components/ParaElJurado";

export default function Inicio() {
  return (
    <main className="flex flex-1 flex-col">
      {/* En escritorio el primer pantallazo deja ver el inicio del bloque del jurado. */}
      <div className="flex flex-col md:grid md:min-h-[calc(100dvh-9rem)] md:grid-cols-2">
        <section className="bg-canario px-4 pt-6 pb-10 md:flex md:flex-col md:justify-between md:px-10 md:py-10 lg:px-16">
          <div className="flex items-center justify-between gap-4">
            <Marca grande />
            <a
              href="#jurado"
              className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline underline-offset-4 hover:no-underline"
            >
              ¿Eres del jurado?
              <IconoFlecha className="rotate-90" />
            </a>
          </div>
          <div className="mt-8 max-w-xl md:mt-0">
            <h1 className="condensada text-[3.5rem] leading-[0.92] font-extrabold tracking-[-0.02em] md:text-[5.5rem]">
              La plata llega.
              <br />
              La estafa no.
            </h1>
            <p className="mt-5 max-w-[34ch] text-lg leading-snug md:text-xl">
              Mándale plata a tu familia en otro país por <strong>US$0,01</strong>. Si el pedido parece una estafa, te
              avisamos antes de que la plata salga.
            </p>
            <div className="mt-7">
              <BotonProbar />
            </div>
          </div>
          <p className="mt-2 max-w-[40ch] text-[0.9375rem] text-tinta-2 md:mt-0">
            Es una demo: María, Carmen y la plata son de prueba. No tienes que registrarte.
          </p>
        </section>

        <section className="px-4 pt-8 pb-10 md:flex md:flex-col md:justify-center md:px-10 lg:px-16">
          <div className="mx-auto w-full max-w-md">
            <h2 className="condensada text-2xl font-bold">O prueba un caso en un toque</h2>
            <p className="mt-1 text-tinta-2">Cada caso llena el envío con un mensaje como los que le llegan a María por WhatsApp.</p>
            <div className="mt-5">
              <EscenariosDemo />
            </div>
          </div>
        </section>
      </div>

      <ParaElJurado />
    </main>
  );
}
