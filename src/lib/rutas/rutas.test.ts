import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import preciosBelo from "./__fixtures__/belo-price.json";

type Modulo = typeof import("./index");

// gasPrice por host; null = la RPC falla.
const GAS: Record<string, string | null> = {
  "mainnet.base.org": "0x5b8d80",
  "forno.celo.org": "0x2f25f0c900",
  "arb1.arbitrum.io": null,
  "mainnet.optimism.io": "0x10ad8b",
  "ethereum-rpc.publicnode.com": "0x1", // la más barata, pero no es elegible
};

let beloFalla = false;
let llamadasBelo = 0;

function respuesta(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
}

async function fetchSimulado(entrada: string | URL | Request): Promise<Response> {
  const url = new URL(String(entrada instanceof Request ? entrada.url : entrada));
  if (url.host === "api.belo.app") {
    llamadasBelo++;
    return beloFalla ? respuesta({ error: "caído" }, 503) : respuesta(preciosBelo);
  }
  if (url.host === "ve.dolarapi.com") {
    return respuesta({ moneda: "USD", fuente: "oficial", promedio: 926.3592, fechaActualizacion: "2026-11-27T00:00:00-04:00" });
  }
  if (url.host === "api.coinbase.com") return respuesta({ data: { amount: "0.0585", base: "CELO", currency: "USD" } });
  if (url.host in GAS) {
    const g = GAS[url.host];
    return g ? respuesta({ jsonrpc: "2.0", id: 1, result: g }) : respuesta({ error: "no" }, 500);
  }
  throw new Error(`URL no simulada: ${url}`);
}

let rutas: Modulo;
beforeEach(async () => {
  beloFalla = false;
  llamadasBelo = 0;
  vi.stubGlobal("fetch", vi.fn(fetchSimulado));
  vi.resetModules(); // caché en memoria limpia en cada prueba
  rutas = await import("./index");
});
afterEach(() => vi.unstubAllGlobals());

const opcion = (c: Awaited<ReturnType<Modulo["compararRutas"]>>, id: string) => c.opciones.find((o) => o.id === id)!;

describe("compararRutas con el snapshot real de Belo", () => {
  it("Colombia: recibe con el bid de USDC/COLt y calcula el diferencial contra el precio medio", async () => {
    const c = await rutas.compararRutas({ montoUsd: "100", destino: "CO" });
    const local = opcion(c, "llega_local");
    expect(local.recibe).toEqual({ monto: "343862.08", moneda: "COP" });
    expect(local.diferencialPct).toBe("1.28");
    expect(local.comisionUsd).toBe("0.01");
    expect(local.gasUsd).toBe("0");
    expect(local.costoTotalUsd).toBe("1.29");
    expect(local.tiempo).toBe("segundos");
    expect(local.fuente).toContain("USDC/COLt");
    expect(local.fuente).toContain("COLt es el código de Belo para pesos colombianos");

    expect(opcion(c, "llega_dolares")).toMatchObject({ costoTotalUsd: "0.01", recibe: { monto: "100.00", moneda: "USD" } });
    expect(opcion(c, "tradicional")).toMatchObject({
      comisionUsd: "7.00",
      costoTotalUsd: "7.00",
      tiempo: "1–3 días",
      recibe: { monto: "323922.69", moneda: "COP" },
    });
    expect(c.recomendada).toBe("llega_local");
    expect(c.ahorroVsTradicionalUsd).toBe("5.71");
    expect(c.montoUsd).toBe("100.00");
    expect(Date.parse(c.cotizadoEn)).not.toBeNaN();
  });

  it("quien vende dólares recibe menos que el precio medio, en todos los países con par de Belo", async () => {
    const esperados = { MX: "1928.95", BR: "554.58", AR: "172868.33", PE: "339.74", CL: "102044.27" } as const;
    for (const [pais, monto] of Object.entries(esperados)) {
      const c = await rutas.compararRutas({ montoUsd: "100", destino: pais as keyof typeof esperados });
      const local = opcion(c, "llega_local");
      expect(local.recibe.monto).toBe(monto);
      expect(Number(local.diferencialPct)).toBeGreaterThan(0);
      expect(Number(local.recibe.monto)).toBeGreaterThan(Number(opcion(c, "tradicional").recibe.monto));
    }
  });

  it("Venezuela: Belo no cotiza VES; usa la tasa del BCV y el mayor diferencial regional, y lo dice", async () => {
    const c = await rutas.compararRutas({ montoUsd: "100", destino: "VE" });
    const local = opcion(c, "llega_local");
    expect(local.recibe).toEqual({ monto: "90218.66", moneda: "VES" });
    expect(local.diferencialPct).toBe("2.61");
    expect(local.costoTotalUsd).toBe("2.62");
    expect(local.fuente).toContain("Belo no cotiza bolívares");
    expect(local.fuente).toContain("USDC/PERt");
    expect(opcion(c, "tradicional").recibe.monto).toBe("86151.41");
  });

  it("EE. UU.: sin cambio de moneda", async () => {
    const c = await rutas.compararRutas({ montoUsd: "20", destino: "US" });
    expect(opcion(c, "llega_local")).toMatchObject({ diferencialPct: "0.00", recibe: { monto: "20.00", moneda: "USD" } });
  });

  it("gas por red: omite la RPC caída y elige la más barata entre las L2, sin contar Ethereum", async () => {
    const c = await rutas.compararRutas({ montoUsd: "50", destino: "CO" });
    const gas = Object.fromEntries(c.gas.map((g) => [g.red, g.usdPorTransferencia]));
    expect(gas).toEqual({ Base: "0.000852", Celo: "0.001025", Optimism: "0.000155", Ethereum: "0.000000" });
    expect(c.redElegida).toBe("Optimism");
    expect(c.gas.find((g) => g.red === "Base")!.fuente).toContain("Aproximado");
    expect(c.gas.find((g) => g.red === "Ethereum")!.fuente).not.toContain("Aproximado");
    expect(c.gas.find((g) => g.red === "Celo")!.fuente).toContain("Coinbase");
  });

  it("guarda los precios 60 s en memoria", async () => {
    await rutas.compararRutas({ montoUsd: "10", destino: "CO" });
    await rutas.compararRutas({ montoUsd: "30", destino: "MX" });
    expect(llamadasBelo).toBe(1);
  });

  it("si Belo falla, lo dice claro y no guarda el error", async () => {
    beloFalla = true;
    await expect(rutas.compararRutas({ montoUsd: "10", destino: "CO" })).rejects.toThrow(/precios públicos de Belo/);
    beloFalla = false;
    await expect(rutas.compararRutas({ montoUsd: "10", destino: "CO" })).resolves.toBeTruthy();
  });

  it("rechaza montos que no son números positivos", async () => {
    for (const m of ["0", "-5", "abc", "1e3", ""]) {
      await expect(rutas.compararRutas({ montoUsd: m, destino: "CO" })).rejects.toThrow(/monto/);
    }
  });
});

describe.skipIf(!process.env.INTEGRACION)("integración real (INTEGRACION=1)", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("cotiza Colombia y Venezuela con precios y gas reales", async () => {
    vi.resetModules();
    const real: Modulo = await import("./index");
    for (const destino of ["CO", "VE"] as const) {
      const c = await real.compararRutas({ montoUsd: "100", destino });
      const local = opcion(c, "llega_local");
      expect(Number(local.recibe.monto)).toBeGreaterThan(0);
      expect(Number(local.diferencialPct)).toBeGreaterThan(0);
      expect(c.gas.length).toBeGreaterThan(0);
      console.log(destino, local.recibe, local.diferencialPct, c.redElegida, c.gas.map((g) => `${g.red}=${g.usdPorTransferencia}`));
    }
  });
});
