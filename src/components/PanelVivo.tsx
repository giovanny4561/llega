"use client";

import { useCallback, useEffect, useState } from "react";
import { obtenerPanel } from "@/lib/cliente";
import type { Panel } from "@/lib/panel";
import type { TipoPata } from "@/lib/tipos";
import { dinero, hora, PAISES } from "./formato";
import { HazLaCuenta } from "./HazLaCuenta";
import { IconoExterno } from "./Iconos";
import { mensajeDe } from "./sesion";

const CADA_MS = 15_000;

const TIPO: Record<TipoPata | "barrido", string> = {
  carga: "Carga de saldo",
  garantia: "A la garantía",
  comision: "Comisión",
  reclamo: "Guardado en dólares",
  pago_local: "Cobro en moneda local",
  devolucion: "Devolución",
  barrido: "Regreso a tesorería",
};

const entero = (n: number) => new Intl.NumberFormat("es-CO").format(n);
const usdc = (n: number | string) =>
  `${new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(Number(n))} USDC`;
const segundos = (ms: number | null) =>
  ms === null ? "—" : `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(ms / 1000)} s`;
const corta = (d: string) => `${d.slice(0, 6)}…${d.slice(-4)}`;

export function PanelVivo() {
  const [p, setP] = useState<Panel | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(
    () =>
      obtenerPanel().then(
        (x) => {
          setP(x);
          setError(null);
        },
        (e) => setError(mensajeDe(e)),
      ),
    [],
  );

  useEffect(() => {
    cargar();
    const t = setInterval(cargar, CADA_MS);
    return () => clearInterval(t);
  }, [cargar]);

  if (!p) {
    return error ? (
      <div role="alert" className="rounded-2xl bg-rojo-2 p-5">
        <p className="font-semibold text-rojo">{error}</p>
        <button type="button" className="boton boton-primario mt-4" onClick={cargar}>
          Intentar otra vez
        </button>
      </div>
    ) : (
      <div className="grid gap-4" aria-busy="true" aria-label="Cargando métricas">
        <div className="esqueleto h-40" />
        <div className="esqueleto h-64" />
      </div>
    );
  }

  return (
    <div className="grid gap-10">
      <p className="text-sm text-tinta-2" aria-live="polite">
        Actualizado a las {hora(p.generadoEn)} · se refresca cada 15 s
        {error && <span className="ml-2 font-semibold text-ambar">· sin conexión, mostrando lo último</span>}
      </p>
      <Impacto p={p} />
      <HazLaCuenta panel={p} />
      <div className="grid gap-10 lg:grid-cols-2">
        <Escudo p={p} />
        <Economia p={p} />
      </div>
      <Cadena p={p} />
      <Actividad p={p} />
    </div>
  );
}

function Seccion({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="condensada text-3xl font-extrabold">
        {titulo}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Cifra({ valor, etiqueta, nota }: { valor: string; etiqueta: string; nota?: string }) {
  return (
    <div className="p-5">
      <p className="condensada text-[2.75rem] leading-none font-extrabold md:text-[3.5rem]">{valor}</p>
      <p className="mt-2 font-semibold">{etiqueta}</p>
      {nota && <p className="text-[0.9375rem] text-tinta-2">{nota}</p>}
    </div>
  );
}

function Impacto({ p }: { p: Panel }) {
  const { volumen: v, ahorro, escudo, pasamanos } = p;
  return (
    <Seccion id="impacto" titulo="Impacto">
      <div className="boleto grid overflow-hidden md:grid-cols-3">
        <div className="bg-canario">
          <Cifra
            valor={dinero(ahorro.familiasUsd)}
            etiqueta="Ahorro para las familias"
            nota={`En ${entero(ahorro.envios)} envíos, frente a una remesa del 7 %.`}
          />
        </div>
        <div className="border-t-2 border-dashed border-linea md:border-t-0 md:border-l-2">
          <Cifra
            valor={dinero(escudo.plataProtegidaUsd)}
            etiqueta="Plata protegida"
            nota={`Envíos frenados (${entero(v.porEstado.frenado ?? 0)}) o devueltos a tiempo (${entero(v.porEstado.devuelto ?? 0)}).`}
          />
        </div>
        <div className="border-t-2 border-dashed border-linea md:border-t-0 md:border-l-2">
          <Cifra
            valor={entero(v.enviosSalidos)}
            etiqueta="Envíos que salieron"
            nota={`${dinero(v.montoUsd)} en total · ${usdc(v.usdcEnCadena)} viajaron en la red de prueba.`}
          />
        </div>
      </div>
      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        <Dato
          termino="Se quedan en dólares"
          valor={pasamanos.dolaresPct === null ? "—" : `${pasamanos.dolaresPct} %`}
          nota={`${entero(pasamanos.cobrosDolares)} de ${entero(pasamanos.cobrosDolares + pasamanos.cobrosLocal)} cobros · ${dinero(pasamanos.usdGuardados)} guardados`}
        />
        <Dato
          termino="En camino"
          valor={entero((v.porEstado.en_garantia ?? 0) + (v.porEstado.reclamado ?? 0))}
          nota="Esperando que la familia cobre"
        />
        <Dato
          termino="Destinos"
          valor={v.porPais.length ? entero(v.porPais.length) : "—"}
          nota={v.porPais.map((x) => `${PAISES[x.pais]?.nombre ?? x.pais} ${entero(x.envios)}`).join(" · ") || "Todavía sin envíos"}
        />
      </dl>
    </Seccion>
  );
}

function Dato({ termino, valor, nota }: { termino: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-2xl bg-papel p-4">
      <dt className="text-[0.9375rem] font-semibold">{termino}</dt>
      <dd className="condensada text-3xl font-extrabold">{valor}</dd>
      {nota && <dd className="text-sm text-tinta-2">{nota}</dd>}
    </div>
  );
}

function Escudo({ p }: { p: Panel }) {
  const e = p.escudo;
  const partes = [
    { id: "bajo", nombre: "Todo en orden", n: e.porNivel.bajo, color: "bg-verde" },
    { id: "medio", nombre: "Confírmalo primero", n: e.porNivel.medio, color: "bg-ambar" },
    { id: "alto", nombre: "Frenado", n: e.porNivel.alto, color: "bg-rojo" },
  ];
  return (
    <Seccion id="escudo" titulo="Escudo">
      <div className="boleto p-5">
        <p className="condensada text-[2.75rem] leading-none font-extrabold">{entero(e.revisiones)}</p>
        <p className="mt-1 font-semibold">pedidos revisados por el escudo</p>
        <div className="mt-5 flex h-5 overflow-hidden rounded-full bg-linea-2" aria-hidden="true">
          {partes.map((x) =>
            x.n ? <span key={x.id} className={x.color} style={{ width: `${(x.n / Math.max(e.revisiones, 1)) * 100}%` }} /> : null,
          )}
        </div>
        <ul className="mt-3 grid gap-1.5">
          {partes.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className={`size-3 rounded-full ${x.color}`} />
                {x.nombre}
              </span>
              <span className="font-semibold">
                {entero(x.n)}
                {e.revisiones ? <span className="font-normal text-tinta-2"> · {Math.round((x.n / e.revisiones) * 100)} %</span> : null}
              </span>
            </li>
          ))}
        </ul>
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-linea pt-4">
          <div>
            <dt className="text-sm text-tinta-2">Revisadas también con IA</dt>
            <dd className="condensada text-2xl font-bold">{e.conIaPct} %</dd>
          </div>
          <div>
            <dt className="text-sm text-tinta-2">Tiempo medio del escudo</dt>
            <dd className="condensada text-2xl font-bold">{segundos(e.latenciaMediaMs)}</dd>
          </div>
        </dl>
      </div>
    </Seccion>
  );
}

// Centavos exactos con 2 decimales; fracciones de centavo (IA, gas, margen) con 5, para que se vean.
const fino = (n: number) => dinero(n, "USD", Math.abs(Math.round(n * 1e6) % 1e4) === 0 ? 2 : 5);

function Economia({ p }: { p: Panel }) {
  const e = p.economia;
  const filas = [
    { c: "Ingresos", d: `${entero(p.volumen.enviosSalidos)} envíos × US$0,01`, v: fino(e.ingresosUsd), signo: "" },
    { c: "Costo de IA", d: `${entero(e.revisionesConIa)} revisiones × US$0,00074`, v: fino(e.costoIaUsd), signo: "−" },
    {
      c: "Costo de gas",
      d: `${entero(e.movimientos)} movimientos × ${fino(e.gasPorMovimientoUsd)}${e.gasEsRespaldo ? " (respaldo)" : " en Base"}`,
      v: fino(e.costoGasUsd),
      signo: "−",
    },
  ];
  return (
    <Seccion id="economia" titulo="Economía por envío">
      <div className="boleto overflow-hidden">
        <table className="w-full text-left">
          <caption className="sr-only">Ingresos y costos de Llega</caption>
          <tbody>
            {filas.map((f) => (
              <tr key={f.c} className="border-b border-linea-2">
                <th scope="row" className="px-5 py-3 font-normal">
                  <span className="block font-semibold">{f.c}</span>
                  <span className="block text-sm text-tinta-2">{f.d}</span>
                </th>
                <td className="px-5 py-3 text-right font-semibold whitespace-nowrap">
                  {f.signo}
                  {f.v}
                </td>
              </tr>
            ))}
            <tr className="bg-canario-2">
              <th scope="row" className="px-5 py-4">
                <span className="block font-bold">Margen bruto</span>
                <span className="block text-sm font-normal text-tinta-2">
                  {e.margenPct === null ? "Sin envíos todavía" : `${String(e.margenPct).replace(".", ",")} % de los ingresos`}
                </span>
              </th>
              <td className="condensada px-5 py-4 text-right text-3xl font-extrabold whitespace-nowrap">{fino(e.margenUsd)}</td>
            </tr>
          </tbody>
        </table>
        <p className="border-t border-linea px-5 py-3 text-[0.9375rem]">
          Costo por envío: <strong>{e.costoPorEnvioUsd === null ? "—" : fino(e.costoPorEnvioUsd)}</strong>
        </p>
        <p className="border-t border-linea px-5 py-3 text-sm text-tinta-2">
          En la red de prueba el gas lo paga el facilitador público. Estos son los costos que pagaría Llega en la red
          principal con su propio facilitador. {e.gasEsRespaldo ? "El gas usa un valor de respaldo: no se pudo consultar en vivo." : `Gas: ${e.gasFuente.replace(/\.$/, "")}.`}
        </p>
      </div>
    </Seccion>
  );
}

function Cadena({ p }: { p: Panel }) {
  const c = p.cadena;
  const ocupado = c.topeGarantiasUsdc ? Math.min(c.enGarantiasUsdc / c.topeGarantiasUsdc, 1) : 0;
  return (
    <Seccion id="cadena" titulo="Blockchain">
      <p className="-mt-2 mb-4 text-tinta-2">
        Red {c.red} · modo {c.modo === "real" ? "real" : "simulado"} · en esta demo, cada US$1 viaja como{" "}
        {dinero(c.escala, "USD", c.escala < 0.01 ? 4 : 2)} de prueba.
      </p>
      <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <div className="grid content-start gap-5">
          <div className="boleto p-5">
            <h3 className="condensada text-xl font-bold">Tesorería en vivo</h3>
            <p className="condensada mt-2 text-[2.25rem] leading-none font-extrabold">
              {c.tesoreria.saldoUsdc === null ? "—" : usdc(c.tesoreria.saldoUsdc)}
            </p>
            <a
              href={c.tesoreria.enlace}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-10 items-center gap-1 font-mono text-[0.9375rem] underline"
            >
              {corta(c.tesoreria.direccion)}
              <IconoExterno width={16} height={16} />
              <span className="sr-only">(ver en el explorador, se abre en otra pestaña)</span>
            </a>
            <p className="mt-4 text-[0.9375rem]">
              En garantías abiertas: <strong>{usdc(c.enGarantiasUsdc)}</strong> de {usdc(c.topeGarantiasUsdc)} de tope
            </p>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-linea-2" aria-hidden="true">
              <span className="block h-full bg-tinta" style={{ width: `${ocupado * 100}%` }} />
            </div>
          </div>
          <div className="boleto p-5">
            <h3 className="condensada text-xl font-bold">Movimientos por tipo</h3>
            <p className="mt-1 text-[0.9375rem] text-tinta-2">Confirmación media: {segundos(c.msMedio)}</p>
            <ul className="mt-3 grid gap-1.5">
              {c.porTipo.length ? (
                c.porTipo.map((t) => (
                  <li key={t.tipo} className="flex justify-between gap-3 border-b border-linea-2 pb-1.5 last:border-b-0">
                    <span>{TIPO[t.tipo] ?? t.tipo}</span>
                    <span className="font-semibold">
                      {entero(t.movimientos)} <span className="font-normal text-tinta-2">· {segundos(t.msMedio)}</span>
                    </span>
                  </li>
                ))
              ) : (
                <li className="text-tinta-2">Todavía no hay movimientos.</li>
              )}
            </ul>
          </div>
        </div>
        <div className="boleto overflow-hidden">
          <h3 className="condensada px-5 pt-5 text-xl font-bold">Últimos movimientos verificables</h3>
          {c.ultimos.length ? (
            <ol className="mt-3">
              {c.ultimos.map((m) => (
                <li key={m.hashCorto + m.creadoEn} className="grid grid-cols-[1fr_auto] gap-x-3 border-t border-linea-2 px-5 py-2.5">
                  <span className="font-semibold">{TIPO[m.tipo] ?? m.tipo}</span>
                  <span className="text-right font-semibold whitespace-nowrap">{usdc(m.montoCadena)}</span>
                  <a
                    href={m.enlace}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-8 items-center gap-1 font-mono text-sm underline"
                  >
                    {m.hashCorto}
                    <IconoExterno width={14} height={14} />
                    <span className="sr-only">(ver en BaseScan)</span>
                  </a>
                  <span className="text-right text-sm text-tinta-2">{hora(m.creadoEn)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="px-5 py-4 text-tinta-2">Cuando alguien envíe, aquí aparece cada movimiento con su comprobante.</p>
          )}
        </div>
      </div>
    </Seccion>
  );
}

function Actividad({ p }: { p: Panel }) {
  const max = Math.max(1, ...p.actividad.map((h) => h.envios));
  const total = p.actividad.reduce((s, h) => s + h.envios, 0);
  return (
    <Seccion id="actividad" titulo="Actividad">
      <div className="boleto p-5">
        <p className="font-semibold">
          {entero(total)} envíos en las últimas 24 horas
          <span className="font-normal text-tinta-2"> · máximo {entero(max === 1 && total === 0 ? 0 : max)} en una hora</span>
        </p>
        <ol className="mt-4 flex h-40 items-end gap-[3px]">
          {p.actividad.map((h) => (
            <li key={h.hora} className="flex h-full flex-1 flex-col justify-end">
              <span
                className={`block rounded-t-sm ${h.envios ? "bg-tinta" : "bg-linea-2"}`}
                style={{ height: h.envios ? `${Math.max((h.envios / max) * 100, 6)}%` : "3px" }}
                title={`${hora(h.hora)}: ${h.envios} envíos`}
              />
              <span className="sr-only">
                {hora(h.hora)}: {h.envios} envíos
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-2 flex justify-between text-xs text-tinta-2" aria-hidden="true">
          <span>{hora(p.actividad[0].hora)}</span>
          <span>{hora(p.actividad[12].hora)}</span>
          <span>ahora</span>
        </div>
      </div>
    </Seccion>
  );
}
