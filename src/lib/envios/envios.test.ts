import { describe, expect, it } from "vitest";
import type { Destinatario, NivelRiesgo } from "@/lib/tipos";
import type { Config, Deps } from "./deps";
import { depsFalsos, TESORERIA } from "./fakes";
import { saldoCentavos, saldoDe, VENTANA_FIRMA_MS } from "./libro";
import { resolverPendientes } from "./movimientos";
import {
  barrer,
  cancelar,
  cobrar,
  confirmar,
  confirmarFamiliar,
  crearSesionDemo,
  LIMITES,
  obtenerEnvio,
  reclamoPublico,
  revisar,
  usuarioDeSesion,
  verificarOtp,
} from "./servicio";

const CARMEN: Destinatario = { nombre: "Carmen Rojas", telefono: "+584121234567", pais: "VE", relacion: "mamá" };
const CUENTA = { modo: "local" as const, riel: "pago_movil", cuenta: { telefono: "04121234567" } };
const HORA = 3600_000;
const DESPUES_DE_LA_FIRMA = VENTANA_FIRMA_MS + 1000;

async function preparar(nivel: NivelRiesgo = "bajo", config: Partial<Config> = {}) {
  const f = await depsFalsos(config);
  f.estado.nivel = nivel;
  const sesion = await crearSesionDemo(f.d, { ip: "10.0.0.1" });
  const usuarioId = (await usuarioDeSesion(f.d, sesion.token))!;
  return { ...f, sesion, ctx: { usuarioId, ip: "10.0.0.1", origen: "https://llega.test" } };
}

type Prueba = Awaited<ReturnType<typeof preparar>>;

async function enviar(t: Prueba, montoUsd = "20", extra: { insistir?: boolean; confirmacionTexto?: string } = {}) {
  const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd });
  return confirmar(t.d, t.ctx, { revisionId: rev.revisionId, ...extra });
}

const otpDe = async (d: Deps, codigo: string) => (await reclamoPublico(d, codigo)).otpDemo!;
const enCadena = async (t: Prueba, dir: string) => Number(await t.cadena.saldoUsd(dir as `0x${string}`));

async function verificado(t: Prueba, montoUsd = "20") {
  const envio = await enviar(t, montoUsd);
  await verificarOtp(t.d, envio.codigo, await otpDe(t.d, envio.codigo));
  return envio;
}

async function libroBalanceado(d: Deps) {
  const [g] = await d.db.query<{ debe: string; haber: string }>(
    "select coalesce(sum(debe), 0)::text as debe, coalesce(sum(haber), 0)::text as haber from asientos",
  );
  expect(g.debe).toBe(g.haber);
  expect(await d.db.query("select pata_id from asientos group by pata_id having sum(debe) <> sum(haber)")).toHaveLength(0);
  // Cada pata exitosa tiene exactamente sus dos asientos; las fallidas o pendientes, ninguno.
  expect(
    await d.db.query(
      `select p.id from patas p where (select count(*) from asientos a where a.pata_id = p.id) <> (case when p.ok then 2 else 0 end)`,
    ),
  ).toHaveLength(0);
}

const patasOk = (d: Deps, envioId: string) =>
  d.db.query<{ tipo: string; monto_cadena: string }>(
    "select tipo, monto_cadena::text from patas where envio_id = $1 and ok order by orden",
    [envioId],
  );

/** Simula que la función muere después de transferir y antes del commit que cierra la pata. */
function romperCierre(t: Prueba) {
  const transferir = t.cadena.transferir;
  const transaccion = t.d.db.transaccion;
  t.cadena.transferir = async (...args) => {
    const r = await transferir(...args);
    t.cadena.transferir = transferir;
    t.d.db.transaccion = () => {
      t.d.db.transaccion = transaccion;
      return Promise.reject(new Error("Connection terminated unexpectedly"));
    };
    return r;
  };
}

describe("sesión demo", () => {
  it("crea a María con saldo solo en el libro y la reutiliza con la misma cookie", async () => {
    const t = await preparar();
    expect(t.sesion.usuario).toEqual({ nombre: "María Fernanda Rojas" });
    expect(t.sesion.saldoUsd).toBe("300.00");
    const otra = await crearSesionDemo(t.d, { ip: "10.0.0.1", token: t.sesion.token });
    expect(otra.token).toBe(t.sesion.token);
    expect(t.cadena.llamadas).toHaveLength(0); // su plata vive en custodia de tesorería
    await libroBalanceado(t.d);
  });
});

describe("flujos de envío: un solo movimiento en cadena por paso", () => {
  it("bajo → garantía → pago local", async () => {
    const t = await preparar("bajo");
    const inicial = await enCadena(t, TESORERIA);
    const envio = await enviar(t, "20");
    expect(envio).toMatchObject({ estado: "en_garantia", retencion: "ninguna", montoUsd: "20.00", comisionUsd: "0.01" });
    expect(envio.linkReclamo).toBe(`https://llega.test/r/${envio.codigo}`);
    expect(envio.codigo).toMatch(/^[0-9A-Za-z]{22}$/);
    expect(t.cadena.llamadas).toMatchObject([
      { desde: TESORERIA.toLowerCase(), hacia: envio.direccionGarantia.toLowerCase(), monto: "0.200000" },
    ]);

    const publico = await reclamoPublico(t.d, envio.codigo);
    expect(publico).toMatchObject({ remitenteNombre: "María R.", retenida: false, telefonoVerificado: false });
    expect(publico.telefonoEnmascarado).toBe("+58 ••• ••• 4567");
    expect(publico.otpDemo).toMatch(/^\d{6}$/);

    await expect(cobrar(t.d, envio.codigo, CUENTA)).rejects.toMatchObject({ status: 403 });
    await verificarOtp(t.d, envio.codigo, publico.otpDemo!);
    await expect(cobrar(t.d, envio.codigo, { ...CUENTA, cuenta: { telefono: "123" } })).rejects.toMatchObject({
      status: 400,
    });
    const r = await cobrar(t.d, envio.codigo, CUENTA);
    expect(r.reclamo.estado).toBe("pagado");
    expect(r.cobro).toEqual({
      modo: "local",
      riel: "pago_movil",
      cuentaEnmascarada: "•••• 4567",
      recibe: { monto: "4000.00", moneda: "VES" },
    });
    expect(r.patas.map((p) => p.tipo)).toEqual(["pago_local"]);
    expect(await patasOk(t.d, envio.id)).toEqual([
      { tipo: "garantia", monto_cadena: "0.200000" },
      { tipo: "pago_local", monto_cadena: "0.200000" },
    ]);
    expect(await enCadena(t, TESORERIA)).toBe(inicial);
    expect(await saldoCentavos(t.d.db, `garantia:${envio.id}`)).toBe(0);
    expect(await saldoDe(t.d.db, `remitente:${t.ctx.usuarioId}`)).toBe(30000 - 2001);
    expect(await saldoCentavos(t.d.db, "comisiones")).toBe(1); // la comisión solo vive en el libro
    await libroBalanceado(t.d);
  });

  it("medio → retención → confirmar familiar → guardar en dólares", async () => {
    const t = await preparar("medio");
    const envio = await enviar(t);
    expect(envio).toMatchObject({ estado: "en_garantia", retencion: "confirmar_familiar" });
    const publico = await reclamoPublico(t.d, envio.codigo);
    expect(publico.retenida).toBe(true);
    expect(publico.motivoRetencion).toContain("María R.");
    await verificarOtp(t.d, envio.codigo, publico.otpDemo!);
    await expect(cobrar(t.d, envio.codigo, { modo: "dolares" })).rejects.toMatchObject({ status: 409 });

    expect((await confirmarFamiliar(t.d, t.ctx, envio.id)).retencion).toBe("ninguna");
    const r = await cobrar(t.d, envio.codigo, { modo: "dolares" });
    expect(r.reclamo.estado).toBe("guardado");
    expect(r.cobro).toEqual({ modo: "dolares", recibe: { monto: "20.00", moneda: "USD" } });
    expect((await patasOk(t.d, envio.id)).map((p) => p.tipo)).toEqual(["garantia", "reclamo"]);
    const [carmen] = await t.d.db.query<{ billetera_dir: string }>("select billetera_dir from destinatarios");
    expect(await enCadena(t, carmen.billetera_dir)).toBe(0.2);
    await libroBalanceado(t.d);
  });

  it("alto → frenado, sin mover plata ni link activo", async () => {
    const t = await preparar("alto");
    const envio = await enviar(t);
    expect(envio.estado).toBe("frenado");
    expect(envio.patas).toHaveLength(0);
    expect(t.cadena.llamadas).toHaveLength(0);
    await expect(reclamoPublico(t.d, envio.codigo)).rejects.toMatchObject({ status: 404 });
    await expect(cancelar(t.d, t.ctx, envio.id)).rejects.toMatchObject({ status: 409 });
  });

  it("alto + insistir → retención de 24 h; no se puede cobrar antes", async () => {
    const t = await preparar("alto");
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId, insistir: true })).rejects.toMatchObject({
      status: 400,
    });
    expect((await confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).estado).toBe("frenado");
    const envio = await confirmar(t.d, t.ctx, {
      revisionId: rev.revisionId,
      insistir: true,
      confirmacionTexto: "Hablé con mi mamá y es ella",
    });
    expect(envio).toMatchObject({ estado: "en_garantia", retencion: "24h" });
    expect(envio.retencionHasta).toBe(new Date(t.d.reloj().getTime() + 24 * HORA).toISOString());

    await verificarOtp(t.d, envio.codigo, await otpDe(t.d, envio.codigo));
    await expect(cobrar(t.d, envio.codigo, CUENTA)).rejects.toMatchObject({ status: 409 });
    expect(await confirmarFamiliar(t.d, t.ctx, envio.id).catch((e) => e.status)).toBe(409);
    t.avanzar(24 * HORA + 1000);
    expect((await reclamoPublico(t.d, envio.codigo)).retenida).toBe(false);
    expect((await cobrar(t.d, envio.codigo, CUENTA)).reclamo.estado).toBe("pagado");
    await libroBalanceado(t.d);
  });

  it("cancelar → devolución a tesorería; el saldo de María sube (idempotente)", async () => {
    const t = await preparar();
    const inicial = await enCadena(t, TESORERIA);
    const envio = await enviar(t);
    expect(await saldoDe(t.d.db, `remitente:${t.ctx.usuarioId}`)).toBe(30000 - 2001);
    const devuelto = await cancelar(t.d, t.ctx, envio.id);
    expect(devuelto.estado).toBe("devuelto");
    expect(devuelto.patas.map((p) => p.tipo)).toEqual(["garantia", "devolucion"]);
    expect((await cancelar(t.d, t.ctx, envio.id)).patas.filter((p) => p.tipo === "devolucion")).toHaveLength(1);
    expect(await saldoDe(t.d.db, `remitente:${t.ctx.usuarioId}`)).toBe(30000 - 1);
    expect(await enCadena(t, TESORERIA)).toBe(inicial);
    await verificarOtp(t.d, envio.codigo, await otpDe(t.d, envio.codigo));
    await expect(cobrar(t.d, envio.codigo, CUENTA)).rejects.toMatchObject({ status: 409 });
    await libroBalanceado(t.d);
  });

  it("vencido: las lecturas no mueven plata; el barrido lo devuelve", async () => {
    const t = await preparar();
    const envio = await verificado(t);
    t.avanzar(7 * 24 * HORA + 1000);
    const llamadas = t.cadena.llamadas.length;
    for (let i = 0; i < 3; i++) {
      expect((await obtenerEnvio(t.d, t.ctx, envio.id)).estado).toBe("en_garantia");
      await reclamoPublico(t.d, envio.codigo);
    }
    expect(t.cadena.llamadas.length).toBe(llamadas);
    await expect(cobrar(t.d, envio.codigo, CUENTA)).rejects.toThrow(/venció/);
    expect((await barrer(t.d)).devueltas).toBe(1);
    const leido = await obtenerEnvio(t.d, t.ctx, envio.id);
    expect(leido.estado).toBe("devuelto");
    expect(leido.patas.map((p) => p.tipo)).toEqual(["garantia", "devolucion"]);
    await libroBalanceado(t.d);
  });

  it("la vigencia de la garantía sale de la configuración (demo: 2 horas)", async () => {
    const t = await preparar("bajo", { vigenciaMs: 120 * 60_000 });
    const envio = await enviar(t);
    expect(envio.venceEn).toBe(new Date(t.d.reloj().getTime() + 2 * HORA).toISOString());
  });

  it("el envío del mes a mamá (150, como siempre) sale con el historial de demo", async () => {
    const t = await preparar();
    let entrada: Parameters<Deps["riesgo"]>[0] | undefined;
    const original = t.d.riesgo;
    t.d.riesgo = async (e, o) => ((entrada = e), original(e, o));
    await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "150" });
    expect(entrada!.historial.map((h) => h.montoUsd)).toEqual(["150.00", "140.00", "160.00"]);
    expect(entrada!.historial.every((h) => h.telefono === CARMEN.telefono)).toBe(true);
  });
});

describe("concurrencia", () => {
  it("confirmar dos veces la misma revisión mueve la plata una sola vez", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    const r = await Promise.allSettled([
      confirmar(t.d, t.ctx, { revisionId: rev.revisionId }),
      confirmar(t.d, t.ctx, { revisionId: rev.revisionId }),
    ]);
    expect(r.some((x) => x.status === "fulfilled" && x.value.estado === "en_garantia")).toBe(true);
    for (const x of r) if (x.status === "rejected") expect(x.reason).toMatchObject({ status: 409 });
    expect(t.cadena.llamadas).toHaveLength(1);
    expect(await saldoCentavos(t.d.db, "comisiones")).toBe(1);
    await libroBalanceado(t.d);
  });

  it("doble cobro concurrente: solo una vez se mueve la plata", async () => {
    const t = await preparar();
    const envio = await verificado(t);
    const antes = t.cadena.llamadas.length;
    const r = await Promise.allSettled([cobrar(t.d, envio.codigo, CUENTA), cobrar(t.d, envio.codigo, CUENTA)]);
    expect(r.some((x) => x.status === "fulfilled")).toBe(true);
    for (const x of r) if (x.status === "rejected") expect(x.reason).toMatchObject({ status: 409 });
    expect((await cobrar(t.d, envio.codigo, CUENTA)).reclamo.estado).toBe("pagado"); // otro toque: idempotente
    await expect(cobrar(t.d, envio.codigo, { modo: "dolares" })).rejects.toMatchObject({ status: 409 });
    expect(t.cadena.llamadas.length - antes).toBe(1);
    expect((await patasOk(t.d, envio.id)).map((p) => p.tipo)).toEqual(["garantia", "pago_local"]);
    await libroBalanceado(t.d);
  });

  it("cancelar y cobrar a la vez: gana uno solo", async () => {
    const t = await preparar();
    const envio = await verificado(t);
    await Promise.allSettled([cobrar(t.d, envio.codigo, CUENTA), cancelar(t.d, t.ctx, envio.id)]);
    const tipos = (await patasOk(t.d, envio.id)).map((p) => p.tipo);
    expect(tipos.includes("pago_local") !== tipos.includes("devolucion")).toBe(true);
    expect(await saldoCentavos(t.d.db, `garantia:${envio.id}`)).toBe(0);
    await libroBalanceado(t.d);
  });

  it("dos resolvedores a la vez no asientan dos veces la misma pata", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("incierto_si");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    const [a, b] = await Promise.all([resolverPendientes(t.d), resolverPendientes(t.d)]);
    expect(a.resueltas + b.resueltas).toBe(1);
    expect(await saldoCentavos(t.d.db, "comisiones")).toBe(1);
    await libroBalanceado(t.d);
  });
});

describe("seguridad del reclamo", () => {
  it("OTP: 5 intentos cada 15 minutos; después de la ventana se puede volver a intentar", async () => {
    const t = await preparar();
    const envio = await enviar(t);
    const bueno = await otpDe(t.d, envio.codigo);
    const malo = bueno === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) await expect(verificarOtp(t.d, envio.codigo, malo)).rejects.toMatchObject({ status: 400 });
    await expect(verificarOtp(t.d, envio.codigo, malo)).rejects.toMatchObject({ status: 429 });
    await expect(verificarOtp(t.d, envio.codigo, bueno)).rejects.toMatchObject({ status: 429 });
    t.avanzar(14 * 60_000);
    await expect(verificarOtp(t.d, envio.codigo, bueno)).rejects.toMatchObject({ status: 429 });
    t.avanzar(60_000);
    expect((await verificarOtp(t.d, envio.codigo, bueno)).telefonoVerificado).toBe(true);
    await expect(verificarOtp(t.d, envio.codigo, "12ab")).rejects.toMatchObject({ status: 400 });
  });

  it("un código de otro envío no sirve", async () => {
    const t = await preparar();
    const a = await enviar(t);
    const b = await enviar(t);
    const otp = await otpDe(t.d, a.codigo);
    if (otp !== (await otpDe(t.d, b.codigo)))
      await expect(verificarOtp(t.d, b.codigo, otp)).rejects.toMatchObject({ status: 400 });
  });

  it("cada María tiene su propia billetera de Carmen, aunque usen el mismo teléfono", async () => {
    const t = await preparar();
    const otra = await crearSesionDemo(t.d, { ip: "10.0.0.2" });
    const ctx2 = { usuarioId: (await usuarioDeSesion(t.d, otra.token))!, ip: "10.0.0.2", origen: "https://llega.test" };
    for (const ctx of [t.ctx, ctx2]) {
      const rev = await revisar(t.d, ctx, { destinatario: CARMEN, montoUsd: "20" });
      const e = await confirmar(t.d, ctx, { revisionId: rev.revisionId });
      await verificarOtp(t.d, e.codigo, await otpDe(t.d, e.codigo));
      await cobrar(t.d, e.codigo, { modo: "dolares" });
    }
    const filas = await t.d.db.query<{ billetera_dir: string }>("select billetera_dir from destinatarios");
    expect(new Set(filas.map((f) => f.billetera_dir)).size).toBe(2);
  });
});

describe("límites y cupos", () => {
  it("demo: hasta 300 por envío y saldo suficiente con comisión", async () => {
    const t = await preparar();
    await expect(revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "300.01" })).rejects.toMatchObject({
      status: 400,
    });
    // María tiene 300: un envío de 300 necesita 300,01 con la comisión.
    await expect(enviar(t, "300")).rejects.toThrow(/No te alcanza/);
    expect((await enviar(t, "299.99")).estado).toBe("en_garantia");
  });

  it("demo: cupo de envíos por IP al día (los devueltos también cuentan)", async () => {
    const t = await preparar();
    const primero = await enviar(t, "1");
    await cancelar(t.d, t.ctx, primero.id);
    for (let i = 1; i < LIMITES.demoEnviosDiaIp; i++) await enviar(t, "1");
    await expect(enviar(t, "1")).rejects.toMatchObject({ status: 429 });
    t.avanzar(24 * HORA + 1000);
    expect((await enviar(t, "1")).estado).toBe("en_garantia");
  });

  it("cupos atómicos: 40 sesiones en paralelo desde una IP pasan exactamente las del cupo", async () => {
    const f = await depsFalsos();
    const r = await Promise.allSettled(Array.from({ length: 40 }, () => crearSesionDemo(f.d, { ip: "10.9.9.9" })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(LIMITES.demoSesionesDiaIp);
    for (const x of r) if (x.status === "rejected") expect(x.reason).toMatchObject({ status: 429 });
  });

  it("tope diario de IA: al pasarlo, el escudo revisa sin IA (y sin mensaje no gasta cupo)", async () => {
    const t = await preparar("bajo", { iaDiaria: 1 });
    await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20", mensaje: "Mamá, cambié de número" });
    await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20", mensaje: "Otra vez" });
    expect(t.estado.sinIa).toEqual([false, false, true]);
  });

  it("tope global de garantías abiertas: la demo espera a que se cobren", async () => {
    const t = await preparar("bajo", { topeGarantiasUsdc: "0.5" });
    const primero = await verificado(t, "30"); // 0,30 USDC afuera
    await expect(enviar(t, "30")).rejects.toMatchObject({ status: 503, message: expect.stringMatching(/La demo está ocupada/) });
    await cobrar(t.d, primero.codigo, CUENTA);
    expect((await enviar(t, "30")).estado).toBe("en_garantia");
  });

  it("fuera de demo: 500 por envío y 2.000 en 30 días", async () => {
    const t = await preparar("bajo", { demo: false, cargaUsd: "5000" });
    await expect(revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "500.01" })).rejects.toThrow(/500/);
    for (let i = 0; i < 4; i++) await enviar(t, "500");
    await expect(enviar(t, "1")).rejects.toThrow(/2\.000/);
    t.avanzar(31 * 24 * HORA);
    expect((await enviar(t, "1")).estado).toBe("en_garantia");
  });

  it("si a tesorería se le acaba el USDC de prueba, lo dice tal cual", async () => {
    const t = await preparar();
    t.cadena.vaciar(TESORERIA);
    await expect(enviar(t, "20")).rejects.toThrow(/se quedó sin dólares de prueba/);
  });
});

describe("fallas de la cadena", () => {
  it("si la garantía falla, el estado no avanza, queda el error y se puede reintentar", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("falla");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 502 });
    const [f] = await t.d.db.query<{ estado: string; ultimo_error: string }>(
      "select estado, ultimo_error from envios where revision_id = $1",
      [rev.revisionId],
    );
    expect(f).toEqual({ estado: "revisado", ultimo_error: "La red no respondió." });
    expect(await saldoCentavos(t.d.db, "comisiones")).toBe(0); // sin garantía no se cobra comisión
    expect((await confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).estado).toBe("en_garantia");
    expect(t.cadena.llamadas).toHaveLength(2);
    await libroBalanceado(t.d);
  });

  it("incierto que sí se movió: se confirma por el nonce, sin volver a firmar", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("incierto_si");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toThrow(/Estamos confirmando/);
    t.cadena.control.desconocido = true; // la red no responde: se espera
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    t.cadena.control.desconocido = false;
    const envio = await confirmar(t.d, t.ctx, { revisionId: rev.revisionId });
    expect(envio.estado).toBe("en_garantia");
    expect(t.cadena.llamadas).toHaveLength(1);
    expect((await patasOk(t.d, envio.id)).map((p) => p.tipo)).toEqual(["garantia"]);
    await libroBalanceado(t.d);
  });

  it("incierto que no se movió: se espera a que venza la firma y recién ahí se vuelve a intentar", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("incierto_no");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    expect(t.cadena.llamadas).toHaveLength(1);
    t.avanzar(DESPUES_DE_LA_FIRMA);
    const envio = await confirmar(t.d, t.ctx, { revisionId: rev.revisionId });
    expect(envio.estado).toBe("en_garantia");
    expect(t.cadena.llamadas).toHaveLength(2);
    expect(await enCadena(t, envio.direccionGarantia)).toBe(0.2);
    await libroBalanceado(t.d);
  });

  it("si la cadena dice «falló» sin marcar incierto pero el nonce se usó, no se paga dos veces", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("miente");
    const envio = await confirmar(t.d, t.ctx, { revisionId: rev.revisionId });
    expect(envio.estado).toBe("en_garantia");
    expect(t.cadena.llamadas).toHaveLength(1);
    expect(await enCadena(t, envio.direccionGarantia)).toBe(0.2);
    await libroBalanceado(t.d);
  });

  it("incierto en el reclamo: la devolución espera y, si el reclamo salió, ya no se devuelve", async () => {
    const t = await preparar();
    const envio = await verificado(t);
    t.cadena.cola.push("incierto_si");
    await expect(cobrar(t.d, envio.codigo, { modo: "dolares" })).rejects.toMatchObject({ status: 503 });
    t.cadena.control.desconocido = true;
    await expect(cancelar(t.d, t.ctx, envio.id)).rejects.toMatchObject({ status: 503 });
    t.cadena.control.desconocido = false;
    await expect(cancelar(t.d, t.ctx, envio.id)).rejects.toMatchObject({ status: 409 }); // Carmen ya la tiene
    const leido = await obtenerEnvio(t.d, t.ctx, envio.id);
    expect(leido.estado).toBe("guardado");
    expect(leido.cobro).toEqual({ modo: "dolares", recibe: { monto: "20.00", moneda: "USD" } });
    expect(t.cadena.llamadas).toHaveLength(2);
    await libroBalanceado(t.d);
  });

  it("un depósito ajeno en la garantía no traba nada: el incierto se decide por nonce", async () => {
    const t = await preparar();
    const envio = await verificado(t);
    t.cadena.cola.push("incierto_no");
    await expect(cobrar(t.d, envio.codigo, { modo: "dolares" })).rejects.toMatchObject({ status: 503 });
    await t.cadena.transferir("tesoreria", envio.direccionGarantia, "0.01"); // cualquiera puede mandarle USDC
    t.avanzar(DESPUES_DE_LA_FIRMA);
    expect((await cobrar(t.d, envio.codigo, { modo: "dolares" })).reclamo.estado).toBe("guardado");
    expect(await enCadena(t, envio.direccionGarantia)).toBeCloseTo(0.01); // lo ajeno se queda; lo nuestro salió una vez
    await libroBalanceado(t.d);
  });
});

describe("si la función muere a mitad", () => {
  it("confirmar: la llave de la garantía ya estaba guardada y la pata se cierra después, sin pagar dos veces", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    romperCierre(t);
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toThrow(/Connection terminated/);
    const garantia = t.cadena.llamadas[0].hacia;
    const [e] = await t.d.db.query<{ id: string; garantia_llave_cifrada: string }>(
      "select id, garantia_llave_cifrada from envios where lower(garantia_dir) = $1",
      [garantia],
    );
    expect(e.garantia_llave_cifrada).toBeTruthy();
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 409 }); // en curso
    expect((await obtenerEnvio(t.d, t.ctx, e.id)).estado).toBe("revisado");

    t.avanzar(DESPUES_DE_LA_FIRMA);
    const envio = await confirmar(t.d, t.ctx, { revisionId: rev.revisionId });
    expect(envio.estado).toBe("en_garantia");
    expect(t.cadena.llamadas).toHaveLength(1);
    expect(await saldoDe(t.d.db, `remitente:${t.ctx.usuarioId}`)).toBe(30000 - 2001);
    await libroBalanceado(t.d);
  });

  it("cobrar en dólares: la billetera de Carmen ya existía; el barrido cierra el cobro", async () => {
    const t = await preparar();
    const envio = await verificado(t);
    romperCierre(t);
    await expect(cobrar(t.d, envio.codigo, { modo: "dolares" })).rejects.toThrow(/Connection terminated/);
    const carmen = t.cadena.llamadas.at(-1)!.hacia;
    expect(await t.d.db.query("select id from destinatarios where lower(billetera_dir) = $1", [carmen])).toHaveLength(1);
    await expect(cancelar(t.d, t.ctx, envio.id)).rejects.toMatchObject({ status: 409 });

    t.avanzar(DESPUES_DE_LA_FIRMA);
    const llamadas = t.cadena.llamadas.length;
    expect((await barrer(t.d)).resueltas).toBe(1);
    expect((await obtenerEnvio(t.d, t.ctx, envio.id)).estado).toBe("guardado");
    expect(t.cadena.llamadas.length).toBe(llamadas);
    await libroBalanceado(t.d);
  });

  it("si transferir revienta sin devolver nada, se trata como incierto", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("muere");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    t.avanzar(DESPUES_DE_LA_FIRMA);
    expect((await confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).estado).toBe("en_garantia");
    expect(t.cadena.llamadas).toHaveLength(1);
    await libroBalanceado(t.d);
  });
});

describe("barrido", () => {
  it("resuelve una garantía incierta de un envío que María nunca reintentó", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("incierto_si");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    expect((await barrer(t.d)).resueltas).toBe(1);
    const [e] = await t.d.db.query<{ id: string; estado: string }>("select id, estado from envios");
    expect(e.estado).toBe("en_garantia");
    expect(await saldoDe(t.d.db, `remitente:${t.ctx.usuarioId}`)).toBe(30000 - 2001);
    await libroBalanceado(t.d);
  });

  it("cancelar resuelve la garantía incierta antes de decir que no hay nada que devolver", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("incierto_si");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    const [e] = await t.d.db.query<{ id: string; garantia_dir: string }>("select id, garantia_dir from envios");
    t.avanzar(30 * 24 * HORA);
    expect((await cancelar(t.d, t.ctx, e.id)).estado).toBe("devuelto");
    expect(await enCadena(t, e.garantia_dir)).toBe(0);
    expect(await saldoDe(t.d.db, `remitente:${t.ctx.usuarioId}`)).toBe(30000 - 1);
    await libroBalanceado(t.d);
  });

  it("devuelve las garantías vencidas a tesorería y al saldo de María", async () => {
    const t = await preparar();
    const inicial = await enCadena(t, TESORERIA);
    const envio = await enviar(t);
    t.avanzar(8 * 24 * HORA);
    expect(await barrer(t.d)).toEqual({ resueltas: 0, devueltas: 1, barridas: 0, montoCadenaUsd: "0.200000", pendientes: 0 });
    expect(await enCadena(t, envio.direccionGarantia)).toBe(0);
    expect(await enCadena(t, TESORERIA)).toBe(inicial);
    expect(await saldoDe(t.d.db, `remitente:${t.ctx.usuarioId}`)).toBe(30000 - 1);
    expect((await barrer(t.d)).devueltas).toBe(0);
    await libroBalanceado(t.d);
  });

  it("los dólares guardados de Carmen se barren pasado un rato y siguen siendo suyos", async () => {
    const t = await preparar();
    const envio = await verificado(t);
    await cobrar(t.d, envio.codigo, { modo: "dolares" });
    const [carmen] = await t.d.db.query<{ id: string; billetera_dir: string }>("select id, billetera_dir from destinatarios");
    expect((await barrer(t.d)).barridas).toBe(0); // recién cobrado: se queda un rato a la vista
    t.avanzar(11 * 60_000);
    expect(await barrer(t.d)).toEqual({ resueltas: 0, devueltas: 0, barridas: 1, montoCadenaUsd: "0.200000", pendientes: 0 });
    expect(await enCadena(t, carmen.billetera_dir)).toBe(0);
    expect(await saldoDe(t.d.db, `destinatario:${carmen.id}`)).toBe(2000);
    expect((await barrer(t.d)).barridas).toBe(0);
    await libroBalanceado(t.d);
  });

  it("barre lo que de verdad viajó, aunque la escala redondee cada envío", async () => {
    const t = await preparar("bajo", { escala: "0.00001" });
    for (let i = 0; i < 2; i++) {
      const e = await verificado(t, "0.14"); // cada uno viaja como 1 micro-USDC
      await cobrar(t.d, e.codigo, { modo: "dolares" });
    }
    t.avanzar(11 * 60_000);
    expect(await barrer(t.d)).toMatchObject({ barridas: 1, pendientes: 0, montoCadenaUsd: "0.000002" });
    await libroBalanceado(t.d);
  });
});
