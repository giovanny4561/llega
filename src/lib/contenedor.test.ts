import { describe, expect, it } from "vitest";
import { configDesdeEntorno } from "./contenedor";
import { cadenaFalsa } from "./envios/fakes";

const base = { TESORERIA_DIRECCION: "0x000000000000000000000000000000000000dEaD" };

describe("configuración desde el entorno", () => {
  it("en producción, sin LLAVE_MAESTRA, falla con un error claro", () => {
    expect(() => configDesdeEntorno(cadenaFalsa(), { ...base, NODE_ENV: "production" })).toThrow(/LLAVE_MAESTRA/);
  });

  it("demo: garantías de 2 horas, tope de 12 USDC y 1.500 revisiones con IA al día", () => {
    const c = configDesdeEntorno(cadenaFalsa(), { ...base, NODE_ENV: "production", LLAVE_MAESTRA: "x" });
    expect(c).toMatchObject({ demo: true, vigenciaMs: 120 * 60_000, topeGarantiasUsdc: "12", iaDiaria: 1500, escala: "0.01" });
  });

  it("fuera de demo la garantía dura 7 días; en demo se puede ajustar", () => {
    const e = { ...base, NODE_ENV: "test" as const, LLAVE_MAESTRA: "x" };
    expect(configDesdeEntorno(cadenaFalsa(), { ...e, LLEGA_DEMO: "0" }).vigenciaMs).toBe(7 * 24 * 3600_000);
    expect(configDesdeEntorno(cadenaFalsa(), { ...e, DEMO_VIGENCIA_MIN: "30" }).vigenciaMs).toBe(30 * 60_000);
  });
});
