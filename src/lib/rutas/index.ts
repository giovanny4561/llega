import { z } from "zod";
import type { Comparativa, GasPorRed, Moneda, OpcionRuta, Pais } from "@/lib/tipos";

const BELO_URL = "https://api.belo.app/public/price";
const VES_URL = "https://ve.dolarapi.com/v1/dolares/oficial";
const CELO_URL = "https://api.coinbase.com/v2/prices/CELO-USD/spot";

/**
 * Gas de una transferWithAuthorization de USDC: mediana de 13 llamadas directas al contrato USDC
 * de Base medidas el 28-nov-2026 (rango 81.376–92.006 de gasUsed).
 */
export const GAS_TRANSFERENCIA = 86_500;
const COMISION_LLEGA = 0.01;
const COSTO_TRADICIONAL = 0.07;
const CACHE_MS = 60_000;

const MONEDA: Record<Pais, Moneda> = {
  CO: "COP", VE: "VES", MX: "MXN", BR: "BRL", AR: "ARS", PE: "PEN", CL: "CLP", US: "USD",
};

const NOMBRE: Record<Moneda, string> = {
  COP: "pesos colombianos", VES: "bolívares", MXN: "pesos mexicanos", BRL: "reales",
  ARS: "pesos argentinos", PEN: "soles", CLP: "pesos chilenos", USD: "dólares",
};

// Belo nombra el peso colombiano «COLt», el mexicano «MEXt», etc. Va primero USDC porque es lo que Carmen recibe.
const PARES: Partial<Record<Moneda, string[]>> = {
  COP: ["USDC/COLt", "USDT/COLt"],
  MXN: ["USDC/MEXt", "USDT/MEXt"],
  BRL: ["USDC/BRAt", "USDT/BRAt"],
  ARS: ["USDC/ARS", "USDT/ARS"],
  PEN: ["USDC/PERt", "USDT/PERt"],
  CLP: ["USDC/CHLt", "USDT/CHLt"],
};

const REDES = [
  { red: "Base", rpc: "https://mainnet.base.org", token: "ETH", l2: true },
  { red: "Celo", rpc: "https://forno.celo.org", token: "CELO", l2: true },
  { red: "Arbitrum", rpc: "https://arb1.arbitrum.io/rpc", token: "ETH", l2: true },
  { red: "Optimism", rpc: "https://mainnet.optimism.io", token: "ETH", l2: true },
  { red: "Ethereum", rpc: "https://ethereum-rpc.publicnode.com", token: "ETH", l2: false },
] as const;

type Par = { par: string; bid: number; ask: number };
type Precios = { pares: Map<string, Par>; en: string };
type Cambio = { moneda: Moneda; medio: number; bid: number; diferencial: number; fuente: string };

const filasBelo = z.array(z.object({ pairCode: z.string(), bid: z.string(), ask: z.string() }));

/** Memoriza la promesa 60 s; si falla, no se guarda para que el siguiente intento vuelva a consultar. */
function cada60s<T>(fn: () => Promise<T>): () => Promise<T> {
  let guardado: { hasta: number; p: Promise<T> } | undefined;
  return () => {
    if (guardado && guardado.hasta > Date.now()) return guardado.p;
    const p = fn();
    guardado = { hasta: Date.now() + CACHE_MS, p };
    p.catch(() => {
      if (guardado?.p === p) guardado = undefined;
    });
    return p;
  };
}

async function pedirJson(url: string, ms: number, init?: RequestInit): Promise<unknown> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${new URL(url).host} respondió ${r.status}`);
  return r.json();
}

const es = (n: number, digitos = 2) => n.toLocaleString("es-CO", { maximumFractionDigits: digitos });
const medio = (p: Par) => (p.bid + p.ask) / 2;

const preciosBelo = cada60s(async (): Promise<Precios> => {
  let filas: z.infer<typeof filasBelo>;
  try {
    filas = filasBelo.parse(await pedirJson(BELO_URL, 5000));
  } catch (e) {
    throw new Error(`No pudimos consultar los precios públicos de Belo (${BELO_URL}): ${(e as Error).message}`);
  }
  const pares = new Map<string, Par>();
  for (const f of filas) {
    const bid = Number(f.bid);
    const ask = Number(f.ask);
    // La API repite algunos pares con valores idénticos: se queda el primero que tenga sentido.
    if (!pares.has(f.pairCode) && bid > 0 && ask >= bid) pares.set(f.pairCode, { par: f.pairCode, bid, ask });
  }
  return { pares, en: new Date().toISOString() };
});

const tasaVes = cada60s(async () => {
  try {
    const j = z
      .object({ promedio: z.number().positive(), fechaActualizacion: z.string() })
      .parse(await pedirJson(VES_URL, 5000));
    return { tasa: j.promedio, fecha: j.fechaActualizacion.slice(0, 10) };
  } catch (e) {
    throw new Error(`No pudimos consultar la tasa oficial del bolívar (${VES_URL}): ${(e as Error).message}`);
  }
});

async function gasPrecioWei(rpc: string): Promise<number> {
  const j = z.object({ result: z.string().regex(/^0x[0-9a-f]+$/i) }).parse(
    await pedirJson(rpc, 3000, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_gasPrice", params: [] }),
    }),
  );
  return Number(BigInt(j.result));
}

const gasRedes = cada60s(async (): Promise<GasPorRed[]> => {
  const precioEth = preciosBelo().then(({ pares }) => {
    const p = pares.get("ETH/USDC") ?? pares.get("ETH/USDT");
    if (!p) throw new Error("Belo no publica ETH");
    return { usd: medio(p), fuente: `Belo ${p.par}, precio medio` };
  });
  const precioCelo = pedirJson(CELO_URL, 3000).then((j) => ({
    usd: Number(z.object({ data: z.object({ amount: z.string() }) }).parse(j).data.amount),
    fuente: "Coinbase CELO-USD",
  }));
  // Evita un "unhandled rejection" si ninguna red alcanza a esperar estas promesas.
  precioEth.catch(() => {});
  precioCelo.catch(() => {});

  const resultados = await Promise.allSettled(
    REDES.map(async (r): Promise<GasPorRed> => {
      const [wei, precio] = await Promise.all([gasPrecioWei(r.rpc), r.token === "ETH" ? precioEth : precioCelo]);
      if (!(precio.usd > 0)) throw new Error(`precio de ${r.token} inválido`);
      const usd = (wei * GAS_TRANSFERENCIA * precio.usd) / 1e18;
      const gwei = (wei / 1e9).toLocaleString("es-CO", { maximumSignificantDigits: 3 });
      return {
        red: r.red,
        usdPorTransferencia: usd.toFixed(6),
        fuente:
          `eth_gasPrice ${gwei} gwei (${new URL(r.rpc).host}) × ${es(GAS_TRANSFERENCIA, 0)} de gas × ` +
          `${r.token} a ${es(precio.usd, precio.usd < 1 ? 4 : 2)} USD (${precio.fuente}).` +
          (r.l2 ? " Aproximado: en esta L2 falta el costo de publicar los datos en Ethereum, que eth_gasPrice no incluye." : ""),
      };
    }),
  );
  return resultados.flatMap((x) => (x.status === "fulfilled" ? [x.value] : []));
});

function cambioBelo(pares: Map<string, Par>, moneda: Moneda): (Par & { medio: number; diferencial: number }) | undefined {
  const p = PARES[moneda]?.map((c) => pares.get(c)).find(Boolean);
  if (!p) return undefined;
  const m = medio(p);
  return { ...p, medio: m, diferencial: (m - p.bid) / m };
}

async function cambioPara(destino: Pais, precios: Precios, ves?: Promise<{ tasa: number; fecha: string }>): Promise<Cambio> {
  const moneda = MONEDA[destino];
  if (moneda === "USD") {
    return { moneda, medio: 1, bid: 1, diferencial: 0, fuente: "Se cobra en dólares: no hay cambio de moneda." };
  }
  if (moneda === "VES") {
    const { tasa, fecha } = await ves!;
    // Sin bid/ask para VES, se aplica el diferencial más alto que Belo cobra hoy en la región: estimado prudente.
    const peor = Object.keys(PARES)
      .map((m) => cambioBelo(precios.pares, m as Moneda))
      .filter((c) => c !== undefined)
      .sort((a, b) => b.diferencial - a.diferencial)[0];
    if (!peor) throw new Error("Belo no publicó hoy precios latinoamericanos para estimar el diferencial del bolívar.");
    return {
      moneda,
      medio: tasa,
      bid: tasa * (1 - peor.diferencial),
      diferencial: peor.diferencial,
      fuente:
        `Belo no cotiza bolívares. Usamos la tasa oficial del BCV publicada por DolarApi (${es(tasa)} Bs por dólar, ${fecha}) ` +
        `y le restamos el diferencial más alto que Belo cobra hoy en la región (${es(peor.diferencial * 100)} %, ${peor.par}) como estimado prudente.`,
    };
  }
  const c = cambioBelo(precios.pares, moneda);
  if (!c) throw new Error(`Belo no publica hoy un precio para ${NOMBRE[moneda]} (${PARES[moneda]?.join(" ni ")}).`);
  const codigo = c.par.split("/")[1];
  return {
    moneda,
    medio: c.medio,
    bid: c.bid,
    diferencial: c.diferencial,
    fuente:
      `Precio público de Belo ${c.par}${codigo === moneda ? "" : ` (${codigo} es el código de Belo para ${NOMBRE[moneda]})`}` +
      `${c.par.startsWith("USDT/") ? `; Belo no publica USDC/${codigo}, usamos USDT, que vale casi lo mismo` : ""}. ` +
      `Quien vende dólares digitales por ${NOMBRE[moneda]} recibe el bid (${es(c.bid)}), no el precio medio (${es(c.medio)}): ` +
      `diferencial = (medio − bid) / medio = ${es(c.diferencial * 100)} %.`,
  };
}

/** Compara el costo total (comisión + diferencial de cambio + gas) de mandar `montoUsd` a `destino`. */
export async function compararRutas(p: { montoUsd: string; destino: Pais }): Promise<Comparativa> {
  const monto = Number(p.montoUsd);
  if (!/^\d+(\.\d+)?$/.test(p.montoUsd.trim()) || !(monto > 0)) {
    throw new Error("El monto debe ser un número mayor que 0, en dólares.");
  }
  if (!(p.destino in MONEDA)) throw new Error(`No enviamos a ${p.destino}.`);

  const ves = p.destino === "VE" ? tasaVes() : undefined;
  ves?.catch(() => {});
  const [precios, gas] = await Promise.all([preciosBelo(), gasRedes()]);
  const cambio = await cambioPara(p.destino, precios, ves);

  const gasFacilitador = " El gas lo paga el facilitador: tú pagas 0.";
  const comision = `Comisión fija de Llega: ${es(COMISION_LLEGA)} USD, aparte del envío, así que llega el monto completo.`;
  const costoLocal = COMISION_LLEGA + monto * cambio.diferencial;
  const costoTradicional = monto * COSTO_TRADICIONAL;
  const opciones: OpcionRuta[] = [
    {
      id: "llega_local",
      nombre: "Llega, cobro en moneda local",
      comisionUsd: COMISION_LLEGA.toFixed(2),
      diferencialPct: (cambio.diferencial * 100).toFixed(2),
      gasUsd: "0",
      costoTotalUsd: costoLocal.toFixed(2),
      recibe: { monto: (monto * cambio.bid).toFixed(2), moneda: cambio.moneda },
      tiempo: "segundos",
      fuente: `${comision} ${cambio.fuente}${gasFacilitador}`,
    },
    {
      id: "llega_dolares",
      nombre: "Llega, guardar en dólares digitales",
      comisionUsd: COMISION_LLEGA.toFixed(2),
      diferencialPct: "0.00",
      gasUsd: "0",
      costoTotalUsd: COMISION_LLEGA.toFixed(2),
      recibe: { monto: monto.toFixed(2), moneda: "USD" },
      tiempo: "segundos",
      fuente: `${comision} Recibe dólares digitales (USDC) 1 a 1, sin cambio de moneda.${gasFacilitador}`,
    },
    {
      id: "tradicional",
      nombre: "Remesa tradicional",
      comisionUsd: costoTradicional.toFixed(2),
      diferencialPct: "0.00",
      gasUsd: "0",
      costoTotalUsd: costoTradicional.toFixed(2),
      recibe: { monto: ((monto - costoTradicional) * cambio.medio).toFixed(2), moneda: cambio.moneda },
      tiempo: "1–3 días",
      fuente:
        `7 %: punto medio del 6–8 % que citó Belo para remesas tradicionales; ya incluye comisión y cambio. ` +
        `Lo que recibe se calcula sobre el precio medio (${es(cambio.medio)} ${NOMBRE[cambio.moneda]} por dólar).`,
    },
  ];

  // La red elegida es donde de verdad se mueve el envío (RED), no la más barata de la tabla:
  // decir otra cosa en el comprobante sería falso.
  const OPERATIVA: Record<string, string> = {
    "base-sepolia": "Base",
    "celo-sepolia": "Celo",
    "arbitrum-sepolia": "Arbitrum",
    "optimism-sepolia": "Optimism",
  };

  return {
    montoUsd: monto.toFixed(2),
    destino: p.destino,
    opciones,
    recomendada: "llega_local",
    ahorroVsTradicionalUsd: (costoTradicional - costoLocal).toFixed(2),
    gas,
    redElegida: OPERATIVA[process.env.RED ?? "base-sepolia"] ?? "Base",
    cotizadoEn: precios.en,
  };
}
