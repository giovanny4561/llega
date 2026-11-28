import { describe, expect, it } from "vitest";
import type { Destinatario, NivelRiesgo } from "@/lib/tipos";
import type { Config, Deps } from "./deps";
import { depsFalsos, TESORERIA } from "./fakes";
import { saldoCentavos, saldoDe, VENTANA_FIRMA_MS } from "./libro";
import {
  barrer,
  cancelar,
  cobrar,
  confirmar,
  confirmarFamiliar,
  crearSesionDemo,
  obtenerEnvio,
  reclamoPublico,
  revisar,
  usuarioDeSesion,
  verificarOtp,
} from "./servicio";

const CARMEN: Destinatario = { nombre: "Carmen Rojas", telefono: "+584121234567", pais: "VE", relacion: "mamá" };
const CUENTA = { modo: "local" as const, riel: "pago_movil", cuenta: { telefono: "04121234567" } };
const HORA = 3600_000;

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

async function otpDe(d: Deps, codigo: string) {
  return (await reclamoPublico(d, codigo)).otpDemo!;
}

async function libroBalanceado(d: Deps) {
  const [g] = await d.db.query<{ debe: string; haber: string }>(
    "select coalesce(sum(debe), 0)::text as debe, coalesce(sum(haber), 0)::text as haber from asientos",
  );
  expect(g.debe).toBe(g.haber);
  expect(await d.db.query("select pata_id from asientos group by pata_id having sum(debe) <> sum(haber)")).toHaveLength(0);
  // Cada pata exitosa tiene exactamente sus dos asientos; las fallidas o inciertas, ninguno.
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

const enCadena = async (t: Prueba, dir: string) => Number(await t.cadena.saldoUsd(dir as `0x${string}`));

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
    expect(t.cadena.llamadas).toEqual([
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
    expect(await enCadena(t, TESORERIA)).toBe(inicial); // la rampa simulada le recompra los USDC a la garantía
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

  it("vencido a los 7 días → devolución al leerlo", async () => {
    const t = await preparar();
    const envio = await enviar(t);
    t.avanzar(7 * 24 * HORA + 1000);
    const leido = await obtenerEnvio(t.d, t.ctx, envio.id);
    expect(leido.estado).toBe("devuelto");
    expect(leido.patas.map((p) => p.tipo)).toEqual(["garantia", "devolucion"]);
    expect((await reclamoPublico(t.d, envio.codigo)).estado).toBe("devuelto");
    await libroBalanceado(t.d);
  });

  it("confirmar dos veces la misma revisión no mueve plata dos veces", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    const [a, b] = await Promise.all([
      confirmar(t.d, t.ctx, { revisionId: rev.revisionId }),
      confirmar(t.d, t.ctx, { revisionId: rev.revisionId }),
    ]);
    expect(a.id).toBe(b.id);
    expect(await patasOk(t.d, a.id)).toHaveLength(1);
    expect(await saldoCentavos(t.d.db, "comisiones")).toBe(1);
  });

  it("el envío del mes a mamá (150, como siempre) sale con el historial de demo", async () => {
    const t = await preparar();
    let entrada: Parameters<Deps["riesgo"]>[0] | undefined;
    const original = t.d.riesgo;
    t.d.riesgo = async (e) => ((entrada = e), original(e));
    await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "150" });
    expect(entrada!.historial.map((h) => h.montoUsd)).toEqual(["150.00", "140.00", "160.00"]);
    expect(entrada!.historial.every((h) => h.telefono === CARMEN.telefono)).toBe(true);
  });
});

describe("concurrencia y seguridad", () => {
  it("doble cobro concurrente: solo una vez se mueve la plata", async () => {
    const t = await preparar();
    const envio = await enviar(t);
    await verificarOtp(t.d, envio.codigo, await otpDe(t.d, envio.codigo));
    const antes = t.cadena.llamadas.length;
    const [a, b] = await Promise.all([cobrar(t.d, envio.codigo, CUENTA), cobrar(t.d, envio.codigo, CUENTA)]);
    expect(a.cobro).toEqual(b.cobro); // el segundo toque es idempotente
    await expect(cobrar(t.d, envio.codigo, { modo: "dolares" })).rejects.toMatchObject({ status: 409 });
    expect(t.cadena.llamadas.length - antes).toBe(1);
    expect((await patasOk(t.d, envio.id)).map((p) => p.tipo)).toEqual(["garantia", "pago_local"]);
    expect(await saldoCentavos(t.d.db, `garantia:${envio.id}`)).toBe(0);
    await libroBalanceado(t.d);
  });

  it("cancelar y cobrar a la vez: gana uno solo", async () => {
    const t = await preparar();
    const envio = await enviar(t);
    await verificarOtp(t.d, envio.codigo, await otpDe(t.d, envio.codigo));
    await Promise.allSettled([cobrar(t.d, envio.codigo, CUENTA), cancelar(t.d, t.ctx, envio.id)]);
    const tipos = (await patasOk(t.d, envio.id)).map((p) => p.tipo);
    expect(tipos.includes("pago_local") !== tipos.includes("devolucion")).toBe(true);
    expect(await saldoCentavos(t.d.db, `garantia:${envio.id}`)).toBe(0);
    await libroBalanceado(t.d);
  });

  it("OTP: máximo 5 intentos, después ni el código correcto sirve", async () => {
    const t = await preparar();
    const envio = await enviar(t);
    const bueno = await otpDe(t.d, envio.codigo);
    const malo = bueno === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) await expect(verificarOtp(t.d, envio.codigo, malo)).rejects.toMatchObject({ status: 400 });
    await expect(verificarOtp(t.d, envio.codigo, malo)).rejects.toMatchObject({ status: 429 });
    await expect(verificarOtp(t.d, envio.codigo, bueno)).rejects.toMatchObject({ status: 429 });
    expect((await reclamoPublico(t.d, envio.codigo)).telefonoVerificado).toBe(false);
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
});

describe("límites", () => {
  it("demo: hasta 300 por envío y saldo suficiente con comisión", async () => {
    const t = await preparar();
    await expect(revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "300.01" })).rejects.toMatchObject({
      status: 400,
    });
    // María tiene 300: un envío de 300 necesita 300,01 con la comisión.
    await expect(enviar(t, "300")).rejects.toThrow(/No te alcanza/);
    expect((await enviar(t, "299.99")).estado).toBe("en_garantia");
  });

  it("demo: cupo de 10 envíos por sesión al día", async () => {
    const t = await preparar();
    for (let i = 0; i < 10; i++) await enviar(t, "1");
    await expect(enviar(t, "1")).rejects.toMatchObject({ status: 429 });
    t.avanzar(24 * HORA + 1000);
    expect((await enviar(t, "1")).estado).toBe("en_garantia");
  });

  it("fuera de demo: 500 por envío y 2.000 en 30 días", async () => {
    const t = await preparar("bajo", { demo: false, cargaUsd: "5000" });
    await expect(revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "500.01" })).rejects.toThrow(/500/);
    for (let i = 0; i < 4; i++) await enviar(t, "500");
    await expect(enviar(t, "1")).rejects.toThrow(/2\.000/);
    t.avanzar(31 * 24 * HORA);
    // Los de hace más de 30 días ya no cuentan.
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

  it("incierto: no vuelve a firmar; pasada la vigencia lo resuelve por saldo (sí se movió)", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("incierto_si");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toThrow(/Estamos confirmando/);
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    expect(t.cadena.llamadas).toHaveLength(1);

    t.avanzar(VENTANA_FIRMA_MS + 1000);
    const envio = await confirmar(t.d, t.ctx, { revisionId: rev.revisionId });
    expect(envio.estado).toBe("en_garantia");
    expect(t.cadena.llamadas).toHaveLength(1); // la garantía no se volvió a firmar
    expect((await patasOk(t.d, envio.id)).map((p) => p.tipo)).toEqual(["garantia"]);
    await libroBalanceado(t.d);
  });

  it("incierto que no se movió: pasada la vigencia se vuelve a intentar", async () => {
    const t = await preparar();
    const rev = await revisar(t.d, t.ctx, { destinatario: CARMEN, montoUsd: "20" });
    t.cadena.cola.push("incierto_no");
    await expect(confirmar(t.d, t.ctx, { revisionId: rev.revisionId })).rejects.toMatchObject({ status: 503 });
    t.avanzar(VENTANA_FIRMA_MS + 1000);
    const envio = await confirmar(t.d, t.ctx, { revisionId: rev.revisionId });
    expect(envio.estado).toBe("en_garantia");
    expect(t.cadena.llamadas).toHaveLength(2);
    expect(await saldoCentavos(t.d.db, `garantia:${envio.id}`)).toBe(2000);
    expect(await enCadena(t, envio.direccionGarantia)).toBe(0.2);
    await libroBalanceado(t.d);
  });

  it("incierto en el reclamo bloquea la devolución hasta resolverlo", async () => {
    const t = await preparar();
    const envio = await enviar(t);
    await verificarOtp(t.d, envio.codigo, await otpDe(t.d, envio.codigo));
    t.cadena.cola.push("incierto_si");
    await expect(cobrar(t.d, envio.codigo, { modo: "dolares" })).rejects.toMatchObject({ status: 503 });
    await expect(cancelar(t.d, t.ctx, envio.id)).rejects.toMatchObject({ status: 503 });
    t.avanzar(VENTANA_FIRMA_MS + 1000);
    expect((await cobrar(t.d, envio.codigo, { modo: "dolares" })).reclamo.estado).toBe("guardado");
    await libroBalanceado(t.d);
  });

  it("si la pata incierta resultó hecha, el estado se pone al día y no se firma otro movimiento", async () => {
    const t = await preparar();
    const envio = await enviar(t);
    await verificarOtp(t.d, envio.codigo, await otpDe(t.d, envio.codigo));
    t.cadena.cola.push("incierto_si");
    await expect(cobrar(t.d, envio.codigo, { modo: "dolares" })).rejects.toMatchObject({ status: 503 });
    t.avanzar(VENTANA_FIRMA_MS + 1000);
    const llamadas = t.cadena.llamadas.length;
    // María intenta cancelar: la cadena dice que Carmen ya tiene la plata.
    await expect(cancelar(t.d, t.ctx, envio.id)).rejects.toThrow(/pendiente/);
    expect(t.cadena.llamadas.length).toBe(llamadas);
    const leido = await obtenerEnvio(t.d, t.ctx, envio.id);
    expect(leido.estado).toBe("guardado");
    expect(leido.cobro).toEqual({ modo: "dolares", recibe: { monto: "20.00", moneda: "USD" } });
    await expect(cancelar(t.d, t.ctx, envio.id)).rejects.toMatchObject({ status: 409 });
    expect((await cobrar(t.d, envio.codigo, { modo: "dolares" })).reclamo.estado).toBe("guardado");
    await libroBalanceado(t.d);
  });
});

describe("barrido", () => {
  it("devuelve las garantías vencidas a tesorería y al saldo de María", async () => {
    const t = await preparar();
    const inicial = await enCadena(t, TESORERIA);
    const envio = await enviar(t);
    t.avanzar(8 * 24 * HORA);
    expect(await barrer(t.d)).toEqual({ devueltas: 1, barridas: 0, montoCadenaUsd: "0.200000", pendientes: 0 });
    expect(await enCadena(t, envio.direccionGarantia)).toBe(0);
    expect(await enCadena(t, TESORERIA)).toBe(inicial);
    expect(await saldoDe(t.d.db, `remitente:${t.ctx.usuarioId}`)).toBe(30000 - 1);
    expect((await barrer(t.d)).devueltas).toBe(0);
    await libroBalanceado(t.d);
  });

  it("los dólares guardados de Carmen se barren pasado un rato y siguen siendo suyos", async () => {
    const t = await preparar();
    const envio = await enviar(t);
    await verificarOtp(t.d, envio.codigo, await otpDe(t.d, envio.codigo));
    await cobrar(t.d, envio.codigo, { modo: "dolares" });
    const [carmen] = await t.d.db.query<{ id: string; billetera_dir: string }>(
      "select id, billetera_dir from destinatarios where telefono = $1",
      [CARMEN.telefono],
    );
    expect((await barrer(t.d)).barridas).toBe(0); // recién cobrado: se queda un rato a la vista
    t.avanzar(11 * 60_000);
    expect(await barrer(t.d)).toEqual({ devueltas: 0, barridas: 1, montoCadenaUsd: "0.200000", pendientes: 0 });
    expect(await enCadena(t, carmen.billetera_dir)).toBe(0);
    expect(await saldoDe(t.d.db, `destinatario:${carmen.id}`)).toBe(2000);
    expect((await barrer(t.d)).barridas).toBe(0);
    await libroBalanceado(t.d);
  });
});
