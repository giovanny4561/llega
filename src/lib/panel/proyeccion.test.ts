import { describe, expect, it } from "vitest";
import { comparativaFalsa } from "@/lib/envios/fakes";
import { ahorroFamilia, proyectar } from "./proyeccion";

describe("proyección a escala", () => {
  it("calcula ingresos, costos, margen, plata protegida y dólares guardados", () => {
    const p = proyectar({ enviosMes: 100_000, montoUsd: 150, estafaPct: 2, frenaPct: 95, dolaresPct: 38, gasUsd: 0.00085 });
    expect(p.ingresosUsd).toBeCloseTo(1000, 6);
    expect(p.costoIaUsd).toBeCloseTo(74, 6);
    expect(p.costoGasUsd).toBeCloseTo(170, 6);
    expect(p.margenUsd).toBeCloseTo(756, 6);
    expect(p.margenPct).toBeCloseTo(75.6, 6);
    expect(p.plataProtegidaUsd).toBeCloseTo(285_000, 6);
    expect(p.dolaresGuardadosUsd).toBeCloseTo(5_700_000, 6);
  });

  it("no inventa con entradas vacías o fuera de rango", () => {
    const p = proyectar({ enviosMes: 0, montoUsd: Number.NaN, estafaPct: 150, frenaPct: -5, dolaresPct: 38, gasUsd: 0.00085 });
    expect(p).toMatchObject({ ingresosUsd: 0, margenPct: null, plataProtegidaUsd: 0, dolaresGuardadosUsd: 0 });
    expect(proyectar({ enviosMes: 10, montoUsd: 100, estafaPct: 150, frenaPct: 100, dolaresPct: 0, gasUsd: 0 }).plataProtegidaUsd).toBe(1000);
  });
});

describe("ahorro de una familia", () => {
  it("multiplica por 12 el ahorro por envío y lo que recibe de más", () => {
    const c = comparativaFalsa("150.00", "VE");
    c.opciones[2] = { ...c.opciones[2], costoTotalUsd: "10.50" };
    const a = ahorroFamilia(c)!;
    expect(a.ahorroEnvioUsd).toBeCloseTo(10.49, 6);
    expect(a.ahorroAnualUsd).toBeCloseTo(125.88, 6);
    expect(a.recibeDeMasAnual).toBeCloseTo((30000 - 27900) * 12, 6);
    expect(a.moneda).toBe("VES");
  });

  it("sin la opción tradicional no hay cuenta", () => {
    const c = comparativaFalsa("150.00", "VE");
    c.opciones = c.opciones.filter((o) => o.id !== "tradicional");
    expect(ahorroFamilia(c)).toBeNull();
  });
});
