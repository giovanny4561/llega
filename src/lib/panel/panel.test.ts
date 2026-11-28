import { describe, expect, it } from "vitest";
import { depsFalsos } from "@/lib/envios/fakes";
import {
  cancelar,
  cobrar,
  confirmar,
  crearSesionDemo,
  reclamoPublico,
  revisar,
  usuarioDeSesion,
  verificarOtp,
} from "@/lib/envios/servicio";
import type { Destinatario } from "@/lib/tipos";
import { calcularPanel, COSTO_IA_USD, GAS_RESPALDO_USD } from ".";

const CARMEN: Destinatario = { nombre: "Carmen Rojas", telefono: "+584121234567", pais: "VE", relacion: "mamá" };

describe("panel de métricas", () => {
  it("agrega volumen, escudo, economía y cadena sin exponer datos personales", async () => {
    const f = await depsFalsos();
    const sesion = await crearSesionDemo(f.d, { ip: "10.0.0.9" });
    const ctx = { usuarioId: (await usuarioDeSesion(f.d, sesion.token))!, ip: "10.0.0.9", origen: "https://llega.test" };
    const enviar = async (montoUsd: string) => {
      const rev = await revisar(f.d, ctx, { destinatario: CARMEN, montoUsd });
      return confirmar(f.d, ctx, { revisionId: rev.revisionId });
    };
    const verificar = async (codigo: string) => verificarOtp(f.d, codigo, (await reclamoPublico(f.d, codigo)).otpDemo!);

    const local = await enviar("20");
    await verificar(local.codigo);
    await cobrar(f.d, local.codigo, { modo: "local", riel: "pago_movil", cuenta: { telefono: "04121234567" } });

    const dolares = await enviar("30");
    await verificar(dolares.codigo);
    await cobrar(f.d, dolares.codigo, { modo: "dolares" });

    const devuelto = await enviar("10");
    await cancelar(f.d, ctx, devuelto.id);

    f.estado.nivel = "alto";
    const frenado = await enviar("50");
    expect(frenado.estado).toBe("frenado");

    const p = await calcularPanel(f.d);

    expect(p.volumen.porEstado).toMatchObject({ pagado: 1, guardado: 1, devuelto: 1, frenado: 1 });
    expect(p.volumen.enviosSalidos).toBe(3);
    expect(p.volumen.montoUsd).toBe(60);
    expect(p.volumen.porPais).toEqual([{ pais: "VE", envios: 3 }]);

    expect(p.escudo.revisiones).toBe(4);
    expect(p.escudo.porNivel).toEqual({ bajo: 3, medio: 0, alto: 1 });
    expect(p.escudo.plataProtegidaUsd).toBe(60);
    expect(p.escudo.conIaPct).toBe(0);

    // Los fakes no traen gas de Base: se usa el respaldo y se dice.
    expect(p.economia.gasEsRespaldo).toBe(true);
    expect(p.economia.gasPorMovimientoUsd).toBe(GAS_RESPALDO_USD);
    expect(p.economia.ingresosUsd).toBeCloseTo(0.03, 6);
    expect(p.economia.costoIaUsd).toBe(p.economia.revisionesConIa * COSTO_IA_USD);
    expect(p.economia.costoGasUsd).toBeCloseTo(p.economia.movimientos * GAS_RESPALDO_USD, 6);
    expect(p.economia.margenUsd).toBeCloseTo(0.03 - p.economia.costoGasUsd, 6);

    expect(p.ahorro).toEqual({ familiasUsd: 6, envios: 2 });
    expect(p.pasamanos).toMatchObject({ cobrosDolares: 1, cobrosLocal: 1, dolaresPct: 50, usdGuardados: 30 });

    const tipos = Object.fromEntries(p.cadena.porTipo.map((t) => [t.tipo, t.movimientos]));
    // Cobrar en moneda local sale directo de la garantía; guardar en dólares es el reclamo.
    expect(tipos).toEqual({ garantia: 3, reclamo: 1, pago_local: 1, devolucion: 1 });
    expect(p.cadena.ultimos.length).toBeGreaterThan(0);
    expect(p.cadena.ultimos.length).toBeLessThanOrEqual(10);
    expect(p.cadena.enGarantiasUsdc).toBe(0);
    expect(p.cadena.escala).toBe(0.01);
    expect(p.actividad).toHaveLength(24);
    expect(p.actividad.reduce((s, h) => s + h.envios, 0)).toBe(3);

    const json = JSON.stringify(p);
    for (const privado of ["Carmen", "María", "+584121234567", "04121234567", local.codigo, dolares.codigo, local.id, "llave", "otp"]) {
      expect(json).not.toContain(privado);
    }
  });

  it("con la base vacía responde ceros, no errores", async () => {
    const { d } = await depsFalsos();
    const p = await calcularPanel(d);
    expect(p.volumen.enviosSalidos).toBe(0);
    expect(p.economia.margenPct).toBeNull();
    expect(p.economia.costoPorEnvioUsd).toBeNull();
    expect(p.pasamanos.dolaresPct).toBeNull();
    expect(p.cadena.msMedio).toBeNull();
  });
});
