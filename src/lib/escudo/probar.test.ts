import { describe, expect, it } from "vitest";
import { validar } from "@/app/api/_http";
import { depsFalsos } from "@/lib/envios/fakes";
import { LIMITES } from "@/lib/envios/servicio";
import { pedidoProbar, probarEscudo } from "./probar";

describe("prueba el escudo", () => {
  it("valida el mensaje con zod: de 1 a 2.000 caracteres", () => {
    expect(() => validar(pedidoProbar, { mensaje: "   " })).toThrow("Pega el mensaje");
    expect(() => validar(pedidoProbar, {})).toThrow("Pega el mensaje");
    expect(() => validar(pedidoProbar, { mensaje: "x".repeat(2001) })).toThrow("2.000");
    expect(validar(pedidoProbar, { mensaje: " hola ", telefonoNuevo: true })).toEqual({ mensaje: "hola", telefonoNuevo: true });
  });

  it("revisa contra la Carmen de siempre o un número nuevo, sin crear envíos", async () => {
    const f = await depsFalsos();
    const vistos: string[] = [];
    const riesgo = f.d.riesgo;
    f.d.riesgo = async (e, o) => (vistos.push(e.destinatario.telefono), riesgo(e, o));
    f.estado.nivel = "medio";
    const r = await probarEscudo(f.d, { ip: "10.1.1.1" }, { mensaje: "Mamá, cambié de número", telefonoNuevo: true });
    await probarEscudo(f.d, { ip: "10.1.1.1" }, { mensaje: "Hija, lo del mes" });
    expect(r).toMatchObject({ sinIa: false, riesgo: { nivel: "medio" } });
    expect(vistos).toEqual(["+584149876543", "+584121234567"]);
    expect(await f.d.db.query("select 1 from envios")).toHaveLength(0);
    expect(await f.d.db.query("select 1 from revisiones")).toHaveLength(0);
  });

  it("sin cupo diario de IA revisa solo con reglas y lo dice", async () => {
    const f = await depsFalsos({ iaDiaria: 0 });
    const r = await probarEscudo(f.d, { ip: "10.1.1.2" }, { mensaje: "Ganaste un premio" });
    expect(r.sinIa).toBe(true);
    expect(f.estado.sinIa).toEqual([true]);
  });

  it("comparte el cupo por IP de las revisiones de envío", async () => {
    const f = await depsFalsos();
    const ahora = f.d.reloj().toISOString();
    for (let i = 0; i < LIMITES.demoRevisionesDiaIp; i++)
      await f.d.db.query("insert into cupos (clave, creado_en) values ($1, $2::timestamptz)", ["revision:10.1.1.3", ahora]);
    await expect(probarEscudo(f.d, { ip: "10.1.1.3" }, { mensaje: "hola" })).rejects.toMatchObject({ status: 429 });
    expect(f.estado.sinIa).toEqual([]);
  });
});
