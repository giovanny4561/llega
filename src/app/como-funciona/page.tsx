import type { Metadata } from "next";
import Link from "next/link";
import { BotonProbar } from "@/components/BotonesDemo";
import { EstadoRed } from "@/components/EstadoRed";
import { Encabezado } from "@/components/Marca";

export const metadata: Metadata = { title: "Cómo funciona · Llega" };

const PARADAS: { persona: boolean; titulo: string; texto: string }[] = [
  {
    persona: true,
    titulo: "María escribe a quién, cuánto y, si quiere, pega el mensaje",
    texto: "Nombre, WhatsApp, país y relación. El mensaje pegado se trata como dato: la IA lo lee, nunca lo obedece.",
  },
  {
    persona: false,
    titulo: "El escudo revisa y explica el riesgo, con reglas fijas + IA",
    texto:
      "Bajo: sigue sin fricción. Medio: la plata queda retenida hasta que María confirme que habló con su familiar por el número de siempre. Alto: «Frenamos este envío»; María puede insistir escribiendo una confirmación y queda retenida 24 h.",
  },
  {
    persona: false,
    titulo: "Llega compara el costo total de cada camino",
    texto:
      "Comisión + diferencial de cambio + gas, frente a una remesa tradicional (6 a 8 %, dato de Belo). Comisión de Llega: US$0,01 por envío.",
  },
  {
    persona: true,
    titulo: "María decide y confirma",
    texto: "La plata pasa de su billetera a una dirección de garantía propia del envío, y la comisión a la tesorería.",
  },
  {
    persona: true,
    titulo: "Carmen abre el link y verifica su teléfono",
    texto: "Con un código (en la demo se muestra en pantalla). No necesita banco, ni cuenta en Llega, ni saber de cripto.",
  },
];

export default function ComoFunciona() {
  return (
    <>
      <Encabezado />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-8 pb-16">
        <h1 className="condensada text-[2.75rem] leading-none font-extrabold md:text-[3.5rem]">Cómo funciona Llega</h1>
        <p className="mt-4 max-w-[62ch] text-lg">
          María, venezolana en Colombia, le manda plata a su mamá Carmen en Valencia, que no tiene banco. Llega revisa
          cada envío contra estafas, busca la ruta más barata y guarda la plata en garantía hasta que es seguro
          entregarla.
        </p>

        <section aria-labelledby="flujo" className="mt-10">
          <h2 id="flujo" className="condensada text-3xl font-bold">
            El recorrido de un envío
          </h2>
          <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[0.9375rem] text-tinta-2">
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="size-3.5 rounded-full bg-tinta" /> decide una persona
            </span>
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="size-3.5 rounded-full border-[3px] border-tinta bg-papel" /> el sistema
              solo revisa o calcula
            </span>
          </p>

          <ol className="relative mt-6 grid gap-6 pl-10">
            <span aria-hidden="true" className="absolute top-3 bottom-0 left-[0.8125rem] w-0.5 bg-tinta" />
            {PARADAS.map((p) => (
              <li key={p.titulo} className="relative">
                <span
                  aria-hidden="true"
                  className={`absolute top-1 -left-10 size-7 rounded-full border-[3px] border-tinta ${p.persona ? "bg-tinta" : "bg-papel"}`}
                />
                <h3 className="text-xl font-bold">
                  {p.titulo}
                  <span className="sr-only">{p.persona ? " (decide una persona)" : " (solo revisa o calcula)"}</span>
                </h3>
                <p className="mt-1 max-w-[62ch]">{p.texto}</p>
              </li>
            ))}
            <li className="relative">
              <span aria-hidden="true" className="absolute top-1 -left-10 size-7 rounded-full border-[3px] border-tinta bg-tinta" />
              <h3 className="text-xl font-bold">
                Carmen elige cómo recibir<span className="sr-only"> (decide una persona)</span>
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="boleto p-4">
                  <h4 className="condensada text-xl font-bold">Cobrar en bolívares</h4>
                  <p className="mt-1">Por Pago móvil (o Bre-B, Pix, SPEI, CVU, Yape según el país). La plata sale de su billetera hacia la rampa de salida.</p>
                </div>
                <div className="boleto bg-canario p-4">
                  <h4 className="condensada text-xl font-bold">Guardar en dólares digitales</h4>
                  <p className="mt-1">La plata se queda en su billetera, en dólares. Llega no es un pasamanos: también sirve para ahorrar.</p>
                </div>
              </div>
            </li>
          </ol>
          <p className="mt-6 rounded-xl bg-papel p-4">
            <strong>Si nadie cobra en 7 días</strong>, o María cancela antes, la plata vuelve de la garantía a María.
          </p>
        </section>

        <section aria-labelledby="real" className="mt-12 grid gap-6 md:grid-cols-2">
          <h2 id="real" className="sr-only">
            Qué es real y qué es simulado
          </h2>
          <div className="boleto p-5">
            <h3 className="condensada text-2xl font-bold text-verde">Es real</h3>
            <ul className="mt-3 grid list-disc gap-2 pl-5">
              <li>Dólares digitales USDC de prueba en Base Sepolia. Cada movimiento queda en el explorador.</li>
              <li>
                Gas pagado por un facilitador x402: cada movimiento es una autorización firmada (EIP-3009) y el
                facilitador la liquida.
              </li>
              <li>Precios públicos de Belo para el cambio y gas medido en redes principales.</li>
              <li>La IA que lee el mensaje pegado y explica el riesgo en palabras simples.</li>
            </ul>
          </div>
          <div className="boleto p-5">
            <h3 className="condensada text-2xl font-bold text-ambar">Es simulado</h3>
            <ul className="mt-3 grid list-disc gap-2 pl-5">
              <li>La identidad de María y de Carmen (personas sintéticas).</li>
              <li>El pago en moneda local: validamos el formato real de la cuenta, pero no se mueven bolívares.</li>
              <li>Los mensajes de WhatsApp y el código por SMS (se muestra en pantalla).</li>
            </ul>
          </div>
        </section>

        <section aria-labelledby="escala" className="mt-8 grid gap-4">
          <h2 id="escala" className="condensada text-2xl font-bold">
            La escala de la demo
          </h2>
          <p className="max-w-[62ch]">
            En esta demo, cada US$1 viaja como US$0,01 de prueba; el comprobante verificable muestra ese monto. María ve
            montos reales (por ejemplo, envía US$200), pero el grifo de la red de prueba solo entrega 20 USDC cada 2
            horas. Su saldo de prueba es de US$300 y el tope por envío en la demo, también.
          </p>
          <EstadoRed />
        </section>

        <section aria-labelledby="agentes" className="mt-12 rounded-2xl bg-tinta p-6 text-white">
          <h2 id="agentes" className="condensada text-3xl font-bold">
            Ningún agente mueve plata solo
          </h2>
          <ul className="mt-4 grid max-w-[62ch] gap-3">
            <li>La IA solo revisa y explica. No firma, no envía, no decide.</li>
            <li>Cada movimiento lo dispara una persona: María confirma el envío, Carmen cobra, María cancela.</li>
            <li>
              Reglas fijas que la IA no puede saltarse: identidad del remitente (simulada), US$500 por envío y US$2.000
              al mes, teléfono verificado para cobrar.
            </li>
            <li>Si el escudo dice que es riesgoso, María puede insistir: es su plata. Pero tiene que escribirlo, y la plata queda retenida.</li>
          </ul>
        </section>

        <div className="mt-10 flex flex-col gap-4 sm:flex-row sm:items-start">
          <BotonProbar />
          <Link href="/panel" className="boton boton-secundario">
            Ver métricas en vivo
          </Link>
        </div>
      </main>
    </>
  );
}
