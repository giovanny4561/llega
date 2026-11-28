import type { Comparativa } from "@/lib/tipos";
import { dinero, hora } from "./formato";

/** Tablero de rutas: costo total de cada camino y cuánto recibe la otra persona. */
export function Rutas({ comparativa, nombre }: { comparativa: Comparativa; nombre: string }) {
  const ahorro = Number(comparativa.ahorroVsTradicionalUsd);
  const elegida = comparativa.gas.find((g) => g.red === comparativa.redElegida);
  return (
    <section aria-labelledby="rutas-titulo" className="boleto overflow-hidden">
      <div className="p-5">
        <h2 id="rutas-titulo" className="condensada text-[2rem] leading-none font-extrabold">
          {ahorro > 0 ? <>Te ahorras {dinero(ahorro)}</> : <>La ruta más barata</>}
        </h2>
        {ahorro > 0 && <p className="mt-1 text-tinta-2">frente a una remesa tradicional, con el mismo monto.</p>}
      </div>

      <ul className="border-t border-linea">
        {comparativa.opciones.map((o) => {
          const recomendada = o.id === comparativa.recomendada;
          return (
            <li
              key={o.id}
              className={`grid grid-cols-2 gap-x-4 gap-y-1 border-b border-linea-2 px-5 py-4 last:border-b-0 ${
                recomendada ? "bg-canario-2" : ""
              }`}
            >
              <p className="col-span-2 flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-bold">
                  {o.nombre}
                  {recomendada && (
                    <span className="ml-2 rounded-full bg-tinta px-2 py-0.5 align-middle text-xs font-semibold text-white">
                      La más barata
                    </span>
                  )}
                </span>
                <span className="text-sm text-tinta-2">Llega en {o.tiempo}</span>
              </p>
              <p>
                <span className="block text-sm text-tinta-2">Te cuesta</span>
                <span className={`condensada text-2xl font-bold ${o.id === "tradicional" ? "text-rojo" : ""}`}>
                  {dinero(o.costoTotalUsd)}
                </span>
              </p>
              <p>
                <span className="block text-sm text-tinta-2">{nombre} recibe</span>
                <span className="condensada text-2xl font-bold">{dinero(o.recibe.monto, o.recibe.moneda)}</span>
              </p>
            </li>
          );
        })}
      </ul>

      <p className="border-t border-linea px-5 py-3 text-[0.9375rem]">
        Comisión de Llega: <strong>US$0,01</strong> por envío. El costo incluye la comisión y el cambio.
      </p>

      <details className="group border-t border-linea px-5 py-3">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4">
          Ver el detalle: por dónde viaja y de dónde salen los números
        </summary>
        <div className="mt-2 grid gap-3 pb-2 text-[0.9375rem] leading-relaxed">
          <p>
            Tu envío viaja como dólares digitales (USDC) por <strong>{comparativa.redElegida}</strong>, una blockchain.
            Mover plata ahí cuesta «gas»: {elegida ? <>unos {dinero(elegida.usdPorTransferencia, "USD", 4)} por movimiento, </> : null}
            y lo paga un facilitador. Tú pagas <strong>US$0</strong> de gas.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[18rem] text-left">
              <caption className="pb-1 text-left text-sm text-tinta-2">Gas por movimiento en cada red (referencia)</caption>
              <thead>
                <tr className="border-b border-linea text-sm">
                  <th scope="col" className="py-1 pr-3 font-semibold">Red</th>
                  <th scope="col" className="py-1 text-right font-semibold">Costo</th>
                </tr>
              </thead>
              <tbody>
                {comparativa.gas.map((g) => (
                  <tr key={g.red} className="border-b border-linea-2">
                    <th scope="row" className="py-1 pr-3 font-normal">
                      {g.red}
                      {g.red === comparativa.redElegida && <span className="ml-1 font-semibold">(la que usamos)</span>}
                    </th>
                    <td className="py-1 text-right">{dinero(g.usdPorTransferencia, "USD", 4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-1">
            {comparativa.opciones.map((o) => (
              <li key={o.id}>
                <strong>{o.nombre}:</strong> comisión {dinero(o.comisionUsd)}, cambio {o.diferencialPct.replace(".", ",")} %,
                gas {dinero(o.gasUsd)}. Fuente: {o.fuente}.
              </li>
            ))}
          </ul>
          <p className="text-sm text-tinta-2">Cotizado a las {hora(comparativa.cotizadoEn)}.</p>
        </div>
      </details>
    </section>
  );
}
