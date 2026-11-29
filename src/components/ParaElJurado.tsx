import Link from "next/link";
import type { ReactNode } from "react";
import { IconoExterno, IconoFlecha } from "./Iconos";

const REPO = "https://github.com/giovanny4561/llega";
const H3 = "condensada text-3xl leading-tight font-bold md:text-4xl";
const codigo = "font-mono text-[0.875em]";

const OPCIONES: { nombre: string; precio: string; detalle: ReactNode; puntos: string[]; destacada?: boolean }[] = [
  {
    nombre: "Remesa tradicional",
    precio: "Más del 6 %",
    detalle: (
      <>
        6,36 % es el promedio mundial (Banco Mundial, <span lang="en">Remittance Prices Worldwide</span>).
      </>
    ),
    puntos: ["Tarda días.", "Lo que sale no vuelve."],
  },
  {
    nombre: "Belo hoy",
    precio: "Gratis",
    detalle: "entre usuarios de Belo, de belotag a belotag.",
    puntos: ["El costo está en el diferencial de cambio.", "Quien recibe necesita cuenta en Belo."],
  },
  {
    nombre: "Llega",
    precio: "US$0,01",
    detalle: "+ el mismo diferencial de Belo, porque usa sus precios.",
    puntos: [
      "Llega a quien no tiene Belo, con un link por WhatsApp.",
      "Revisa la estafa antes de que la plata salga.",
      "Si nadie la cobra, la plata vuelve.",
    ],
    destacada: true,
  },
];

const PIEZAS: { nombre: string; texto: ReactNode }[] = [
  { nombre: "La app", texto: "Web app en Next.js 16 y TypeScript, sobre Vercel." },
  {
    nombre: "El escudo",
    texto: (
      <>
        Reglas sobre hechos + IA (<code className={codigo}>openai/gpt-4.1-mini</code> vía Vercel AI Gateway). La IA lee
        el mensaje pegado como dato, nunca como orden.
      </>
    ),
  },
  {
    nombre: "El precio",
    texto: "API pública de Belo: stablecoins en moneda local (COLt, MEXt, BRAt…). Para bolívares, la tasa BCV.",
  },
  {
    nombre: "La plata",
    texto: (
      <>
        USDC sobre Base, una red de Ethereum de bajo costo (en la demo, Base Sepolia de prueba). Cada movimiento se firma
        con EIP-3009 (<code className={codigo}>transferWithAuthorization</code>) usando viem, y un facilitador x402 paga
        el gas.
      </>
    ),
  },
  { nombre: "Las cuentas", texto: "Postgres en Neon. Libro de doble partida y cobro idempotente." },
];

/** Bloque del home para el jurado del hackathon: costo, comparativa, tecnología y cómo se hizo. */
export function ParaElJurado() {
  return (
    <section id="jurado" aria-labelledby="jurado-titulo" className="banda-tinta">
      <div className="mx-auto w-full max-w-[90rem] px-4 pt-10 pb-16 md:px-10 md:pt-12 md:pb-24 lg:px-16">
        <h2 id="jurado-titulo" className="condensada text-[3rem] leading-none font-extrabold md:text-6xl">
          Para el jurado
        </h2>
        <p className="mt-4 max-w-[56ch] text-lg md:text-xl">
          Llega se hizo desde cero este fin de semana, del 27 al 29 de noviembre de 2026, para el reto Belo «Plata sin
          fronteras» del Hackathon 30X.
        </p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
          <a href="/pitch.mp4" target="_blank" rel="noopener" className="boton boton-canario">
            Ver el video pitch
            <IconoExterno />
            <span className="sr-only">(se abre en otra pestaña)</span>
          </a>
          <Link href="/panel" className="boton boton-secundario">
            Métricas en vivo
          </Link>
          <a href={REPO} target="_blank" rel="noopener noreferrer" className="boton-texto inline-flex items-center gap-2 text-white">
            El código en GitHub
            <IconoExterno />
            <span className="sr-only">(se abre en otra pestaña)</span>
          </a>
          <Link href="/como-funciona" className="boton-texto inline-flex items-center gap-2 text-white">
            Cómo funciona, paso a paso
            <IconoFlecha />
          </Link>
        </div>

        <div className="mt-16 grid gap-8 lg:mt-20 lg:grid-cols-2 lg:gap-16">
          <div>
            <h3 className={H3}>Por qué cuesta US$0,01</h3>
            <p className="mt-3 max-w-[52ch] text-lg">
              No hay bancos corresponsales en el medio. La plata viaja en USDC sobre Base, y moverla ahí cuesta
              fracciones de centavo.
            </p>
            <p className="mt-3 max-w-[52ch] text-lg">
              Lo caro de una remesa es el cambio de moneda. Por eso Llega te muestra el diferencial real, en vez de decir
              «sin comisiones».
            </p>
          </div>
          <div>
            <div className="boleto text-tinta">
              <div className="p-5">
                <h4 className="condensada text-xl font-bold">Lo que le cuesta a Llega un envío</h4>
                <dl className="mt-2">
                  <div className="flex items-baseline justify-between gap-4 border-b border-linea-2 py-2.5">
                    <dt>Gas en Base, por movimiento</dt>
                    <dd className="font-semibold whitespace-nowrap">≈ US$0,0009</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 border-b border-linea-2 py-2.5">
                    <dt>Revisión del escudo con IA</dt>
                    <dd className="font-semibold whitespace-nowrap">≈ US$0,0007</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 pt-3">
                    <dt>
                      <span className="block font-bold">Un envío completo</span>
                      <span className="block text-[0.9375rem] text-tinta-2">todos sus movimientos + la revisión</span>
                    </dt>
                    <dd className="condensada text-2xl font-extrabold whitespace-nowrap">≈ US$0,003</dd>
                  </div>
                </dl>
              </div>
              <div className="perforado flex flex-wrap items-center justify-between gap-4 rounded-b-2xl bg-canario-2 p-5">
                <p>
                  <span className="block text-[0.9375rem] font-semibold">Cobramos</span>
                  <span className="condensada block text-5xl leading-none font-extrabold">US$0,01</span>
                </p>
                <p className="sello text-xl text-verde">Margen ≈ 71 %</p>
              </div>
            </div>
            <p className="mt-3 text-[0.9375rem] text-white/80">
              Medido en el{" "}
              <Link href="/panel" className="underline hover:no-underline">
                panel
              </Link>
              : <code className={codigo}>eth_gasPrice</code> real de Base mainnet × 86.500 de gas. Es aproximado.
            </p>
          </div>
        </div>

        <div className="mt-16 lg:mt-20">
          <h3 className={H3}>Frente a lo que existe hoy</h3>
          <ul className="mt-6 grid gap-4 lg:grid-cols-3">
            {OPCIONES.map((o) => (
              <li key={o.nombre} className={`boleto p-5 text-tinta ${o.destacada ? "bg-canario" : ""}`}>
                <h4 className="condensada text-xl font-bold">{o.nombre}</h4>
                <p className="condensada mt-3 text-[2.75rem] leading-none font-extrabold">{o.precio}</p>
                <p className="mt-1.5 text-[0.9375rem] text-tinta-2">{o.detalle}</p>
                <ul className="mt-4 grid list-disc gap-1.5 border-t border-tinta/15 pt-3 pl-5">
                  {o.puntos.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="condensada mt-8 max-w-[30ch] text-3xl leading-tight font-bold md:text-[2.75rem]">
            Llega no compite con Belo: es{" "}
            <span className="text-canario">una capa que Belo puede poner en su botón de enviar</span>.
          </p>
        </div>

        <div className="mt-16 grid gap-14 lg:mt-20 lg:grid-cols-2 lg:gap-16">
          <div>
            <h3 className={H3}>Cómo está hecha</h3>
            <p className="mt-3 text-lg">La persona nunca ve cripto ni paga gas.</p>
            <ol className="mt-6 grid gap-5 pl-10">
              {PIEZAS.map((p, i) => (
                <li key={p.nombre} className="relative">
                  {/* Como la marca: sale de puntos huecos, sigue punteado y llega a uno lleno. */}
                  {i < PIEZAS.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-8 -bottom-5 -left-[1.6875rem] border-l-2 border-dashed border-canario/70"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={`absolute top-0.5 -left-10 size-7 rounded-full border-[3px] border-canario ${i === PIEZAS.length - 1 ? "bg-canario" : "bg-tinta"}`}
                  />
                  <h4 className="text-xl font-bold">{p.nombre}</h4>
                  <p className="mt-1 max-w-[56ch] text-white/85">{p.texto}</p>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h3 className={H3}>Cómo se hizo</h3>
            <p className="mt-3 max-w-[52ch] text-lg">
              Un equipo de una persona (Ser stack) con agentes de IA en paralelo: cadena, escudo, rutas y cobros, base de
              datos e interfaz.
            </p>
            <ul className="mt-4 grid max-w-[52ch] list-disc gap-2 pl-5">
              <li>Dos revisiones independientes antes de entregar: una del dinero y otra de la seguridad.</li>
              <li>135 pruebas automáticas.</li>
              <li>
                Repo público:{" "}
                <a href={REPO} target="_blank" rel="noopener noreferrer" className="font-semibold underline hover:no-underline">
                  github.com/giovanny4561/llega
                  <span className="sr-only"> (se abre en otra pestaña)</span>
                </a>
              </li>
            </ul>
            <div className="boleto mt-6 p-5 text-tinta">
              <h4 className="condensada text-xl font-bold">El escudo, probado con 33 casos sintéticos</h4>
              <div className="mt-5 grid gap-6 sm:grid-cols-2">
                <p>
                  <span className="sello text-3xl text-verde">0 de 20</span>
                  <span className="mt-3 block">estafas pasaron como riesgo bajo</span>
                </p>
                <p>
                  <span className="sello text-3xl text-verde">0 de 13</span>
                  <span className="mt-3 block">envíos legítimos frenados</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
