// Funciones fetch tipadas hacia la API (docs/SPEC.md). Con NEXT_PUBLIC_MOCK=1 responden
// datos de ejemplo guardados en localStorage, para ver y probar las pantallas sin backend.
import type {
  Cobro,
  Comparativa,
  Destinatario,
  Envio,
  ModoCadena,
  Moneda,
  OpcionRuta,
  Pais,
  Pata,
  ReclamoPublico,
  Red,
  ResultadoRiesgo,
  Revision,
  Riel,
  TipoPata,
} from "./tipos";
import type { Panel } from "./panel";

export class ErrorApi extends Error {
  constructor(
    public status: number,
    mensaje: string,
    public problemas: string[] = [],
  ) {
    super(mensaje);
  }
}

export interface SesionDemo {
  nombre: string;
  saldoUsd?: string;
}

export interface Salud {
  ok?: boolean;
  modo?: ModoCadena;
  red?: Red;
  /** Cuánto USDC de prueba se mueve por cada US$1 mostrado (p. ej. 0.01). */
  escala?: number;
}

export interface PedidoRevision {
  destinatario: Destinatario;
  montoUsd: string;
  mensaje?: string;
}

export interface PedidoCobro {
  modo: "local" | "dolares";
  riel?: string;
  cuenta?: Record<string, string>;
}

const MOCK = process.env.NEXT_PUBLIC_MOCK === "1";

function mensajePorEstado(status: number): string {
  if (status === 401) return "Tu sesión de prueba se cerró. Vuelve al inicio y toca «Probar como María».";
  if (status === 404) return "No encontramos lo que buscas. Revisa que el link esté completo.";
  if (status === 409) return "Este envío cambió hace un momento. Recarga para ver cómo va.";
  if (status === 429) return "Fueron muchos intentos seguidos. Espera un minuto y vuelve a intentar.";
  if (status >= 500) return "Algo falló de nuestro lado. Intenta otra vez en un momento.";
  return "No pudimos completar esto. Revisa los datos e intenta otra vez.";
}

async function pedir<T>(ruta: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(ruta, {
      ...init,
      cache: "no-store",
      headers: { "content-type": "application/json", ...init?.headers },
    });
  } catch {
    throw new ErrorApi(0, "No hay conexión. Revisa tu internet e intenta otra vez.");
  }
  let cuerpo: unknown = null;
  try {
    cuerpo = await res.json();
  } catch {
    cuerpo = null;
  }
  if (!res.ok) {
    const c = (cuerpo ?? {}) as { mensaje?: unknown; error?: unknown; problemas?: unknown };
    const texto = typeof c.mensaje === "string" ? c.mensaje : typeof c.error === "string" ? c.error : "";
    const problemas = Array.isArray(c.problemas) ? c.problemas.filter((p): p is string => typeof p === "string") : [];
    // Un código interno ("limite_excedido") no le sirve a María; solo mostramos frases.
    throw new ErrorApi(res.status, texto.includes(" ") ? texto : mensajePorEstado(res.status), problemas);
  }
  return cuerpo as T;
}

/** Acepta `{clave: X}` o `X` directo: la forma exacta de cada respuesta se cierra al integrar. */
function sacar<T>(cuerpo: unknown, clave: string): T {
  if (cuerpo && typeof cuerpo === "object" && clave in cuerpo) return (cuerpo as Record<string, T>)[clave];
  return cuerpo as T;
}

const json = (cuerpo: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(cuerpo ?? {}) });

export async function crearSesion(): Promise<SesionDemo> {
  if (MOCK) return mock.crearSesion();
  const c = await pedir<Record<string, unknown>>("/api/demo/sesion", json({}));
  const persona = (c.remitente ?? c.usuario ?? c) as { nombre?: unknown; saldoUsd?: unknown };
  return {
    nombre: typeof persona.nombre === "string" ? persona.nombre : "María Fernanda",
    saldoUsd: typeof (c.saldoUsd ?? persona.saldoUsd) === "string" ? String(c.saldoUsd ?? persona.saldoUsd) : undefined,
  };
}

export async function revisar(pedido: PedidoRevision): Promise<Revision> {
  if (MOCK) return mock.revisar(pedido);
  const r = await pedir<Revision & { rutas?: Comparativa }>("/api/envios/revisar", json(pedido));
  return { revisionId: r.revisionId, riesgo: r.riesgo, comparativa: r.comparativa ?? r.rutas! };
}

export async function crearEnvio(pedido: {
  revisionId: string;
  insistir?: boolean;
  confirmacionTexto?: string;
}): Promise<Envio> {
  if (MOCK) return mock.crearEnvio(pedido);
  return sacar<Envio>(await pedir("/api/envios", json(pedido)), "envio");
}

export async function obtenerEnvio(id: string): Promise<Envio> {
  if (MOCK) return mock.obtenerEnvio(id);
  const c = await pedir<{ envio?: Envio; patas?: Pata[] }>(`/api/envios/${encodeURIComponent(id)}`);
  const envio = sacar<Envio>(c, "envio");
  return { ...envio, patas: c.patas ?? envio.patas ?? [] };
}

export async function confirmarFamiliar(id: string): Promise<void> {
  if (MOCK) return mock.confirmarFamiliar(id);
  await pedir(`/api/envios/${encodeURIComponent(id)}/confirmar-familiar`, json({}));
}

export async function cancelarEnvio(id: string): Promise<void> {
  if (MOCK) return mock.cancelar(id);
  await pedir(`/api/envios/${encodeURIComponent(id)}/cancelar`, json({}));
}

export async function obtenerReclamo(codigo: string): Promise<ReclamoPublico> {
  if (MOCK) return mock.obtenerReclamo(codigo);
  return sacar<ReclamoPublico>(await pedir(`/api/reclamo/${encodeURIComponent(codigo)}`), "reclamo");
}

export async function verificarTelefono(codigo: string, codigoOtp: string): Promise<void> {
  if (MOCK) return mock.verificar(codigo, codigoOtp);
  await pedir(`/api/reclamo/${encodeURIComponent(codigo)}/verificar`, json({ codigoOtp }));
}

export async function cobrar(codigo: string, pedido: PedidoCobro): Promise<Cobro | undefined> {
  if (MOCK) return mock.cobrar(codigo, pedido);
  const c = await pedir<{ cobro?: Cobro; envio?: Envio }>(`/api/reclamo/${encodeURIComponent(codigo)}/cobrar`, json(pedido));
  return c.cobro ?? c.envio?.cobro;
}

export async function cotizar(montoUsd: string, destino: Pais): Promise<Comparativa> {
  if (MOCK) return mock.comparativa(montoUsd, destino);
  const q = new URLSearchParams({ montoUsd, destino });
  return sacar<Comparativa>(await pedir(`/api/rutas?${q}`), "comparativa");
}

/** «Prueba el escudo»: revisa un mensaje sin crear envíos ni mover plata. */
export async function probarEscudo(pedido: {
  mensaje: string;
  relacion?: string;
  telefonoNuevo?: boolean;
}): Promise<{ riesgo: ResultadoRiesgo; sinIa: boolean }> {
  if (MOCK) {
    await esperar(900);
    const tel = pedido.telefonoNuevo ? "+584149876543" : TEL_MAMA;
    return { riesgo: mock.riesgo({ nombre: "Carmen", telefono: tel, pais: "VE", relacion: pedido.relacion ?? "mamá" }, pedido.mensaje), sinIa: false };
  }
  return pedir("/api/escudo/probar", json(pedido));
}

/** Agregados públicos del panel. Sin modo de ejemplo: la ruta no pide sesión y funciona también en local. */
export async function obtenerPanel(): Promise<Panel> {
  return pedir<Panel>("/api/panel");
}

export async function salud(): Promise<Salud> {
  if (MOCK) return { ok: true, modo: "simulado", red: "base-sepolia", escala: 0.01 };
  return pedir<Salud>("/api/salud");
}

// ---------------------------------------------------------------------------
// Modo de ejemplo (NEXT_PUBLIC_MOCK=1). Datos sintéticos; nada sale de este navegador.
// ---------------------------------------------------------------------------

const TASAS: Record<Moneda, number> = {
  VES: 236.4,
  COP: 3920,
  MXN: 18.2,
  BRL: 5.35,
  ARS: 1180,
  PEN: 3.72,
  CLP: 940,
  USD: 1,
};
const MONEDA: Record<Pais, Moneda> = {
  VE: "VES",
  CO: "COP",
  MX: "MXN",
  BR: "BRL",
  AR: "ARS",
  PE: "PEN",
  CL: "CLP",
  US: "USD",
};
const TEL_MAMA = "+584121234567";
const OTP_DEMO = "482913";
const ESCALA_DEMO = 0.01;
const CLAVE = "llega_mock_v1";

interface BaseMock {
  envios: Record<string, Envio>;
  revisiones: Record<string, { revision: Revision; destinatario: Destinatario; montoUsd: string }>;
  verificados: string[];
}

function leer(): BaseMock {
  try {
    const crudo = localStorage.getItem(CLAVE);
    if (crudo) return JSON.parse(crudo) as BaseMock;
  } catch {
    // almacenamiento bloqueado: seguimos con una base vacía
  }
  return { envios: {}, revisiones: {}, verificados: [] };
}

function guardar(db: BaseMock) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(db));
  } catch {
    // sin almacenamiento la demo funciona dentro de la misma pestaña
  }
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const aleatorio = (n: number, abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789") =>
  Array.from({ length: n }, () => abc[Math.floor(Math.random() * abc.length)]).join("");
const hex = (n: number) => `0x${aleatorio(n, "0123456789abcdef")}` as `0x${string}`;
const dos = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

function pata(tipo: TipoPata, montoUsd: string, desde: string, hacia: string): Pata {
  const txHash = hex(64);
  return {
    tipo,
    montoUsd,
    desde,
    hacia,
    creadoEn: new Date().toISOString(),
    resultado: {
      ok: true,
      modo: "simulado",
      red: "base-sepolia",
      txHash,
      enlace: `https://sepolia.basescan.org/tx/${txHash}`,
      ms: 800 + Math.floor(Math.random() * 900),
    },
  };
}

const escalado = (montoUsd: string) => (Number(montoUsd) * ESCALA_DEMO).toFixed(4);

function opcion(
  id: OpcionRuta["id"],
  nombre: string,
  m: number,
  comision: number,
  diferencialPct: number,
  moneda: Moneda,
  tiempo: string,
  fuente: string,
): OpcionRuta {
  const costo = comision + (m * diferencialPct) / 100;
  return {
    id,
    nombre,
    comisionUsd: dos(comision),
    diferencialPct: diferencialPct.toFixed(1),
    gasUsd: "0.00",
    costoTotalUsd: dos(costo),
    recibe: { monto: dos((m - costo) * TASAS[moneda]), moneda },
    tiempo,
    fuente,
  };
}

const mock = {
  async crearSesion(): Promise<SesionDemo> {
    await esperar(700);
    return { nombre: "María Fernanda", saldoUsd: "300.00" };
  },

  async comparativa(montoUsd: string, destino: Pais): Promise<Comparativa> {
    await esperar(350);
    const m = Number(montoUsd) || 0;
    const moneda = MONEDA[destino];
    const ejemplo = "Datos de ejemplo (modo demo)";
    const local = opcion("llega_local", "Llega a Pago móvil", m, 0.01, 0.9, moneda, "segundos", ejemplo);
    const dolares = opcion("llega_dolares", "Llega, guardado en dólares", m, 0.01, 0, "USD", "segundos", ejemplo);
    const tradicional = opcion("tradicional", "Remesa tradicional", m, m * 0.045, 2.5, moneda, "1 a 3 días", "Rango de 6 a 8 % informado por Belo");
    return {
      montoUsd: dos(m),
      destino,
      opciones: [local, dolares, tradicional],
      recomendada: "llega_local",
      ahorroVsTradicionalUsd: dos(Number(tradicional.costoTotalUsd) - Number(local.costoTotalUsd)),
      gas: [
        { red: "Base", usdPorTransferencia: "0.0021", fuente: ejemplo },
        { red: "Celo", usdPorTransferencia: "0.0009", fuente: ejemplo },
        { red: "Arbitrum", usdPorTransferencia: "0.0034", fuente: ejemplo },
        { red: "Optimism", usdPorTransferencia: "0.0028", fuente: ejemplo },
        { red: "Ethereum", usdPorTransferencia: "0.6200", fuente: ejemplo },
      ],
      redElegida: "Base",
      cotizadoEn: new Date().toISOString(),
    };
  },

  // shortcut: el riesgo del modo demo sale de 3 casos fijos; el escudo real vive en src/lib/riesgo.
  riesgo(d: Destinatario, mensaje = ""): ResultadoRiesgo {
    const t = mensaje.toLowerCase();
    const base = { iaUsada: true, ms: 1180 };
    if (/premio|ganaste|sorteo|liberar/.test(t)) {
      return {
        ...base,
        nivel: "alto",
        puntaje: 91,
        accion: "frenar",
        explicacion:
          "Nadie que regala un premio te pide plata para entregarlo. Este mensaje tiene la forma clásica de una estafa.",
        sugerencia: "No respondas ese mensaje. Si quieres, verifica el sorteo en la página oficial de la marca.",
        senales: [
          { id: "premio", texto: "Te piden pagar para liberar un premio", peso: 70, fuente: "regla" },
          { id: "urgencia", texto: "Te ponen una hora límite para que no lo pienses", peso: 45, fuente: "ia" },
          { id: "desconocido", texto: "Nunca le has enviado plata a este número", peso: 30, fuente: "regla" },
        ],
      };
    }
    if (/cambi[eé] de n[uú]mero|n[uú]mero nuevo/.test(t) || (d.relacion === "mamá" && d.telefono !== TEL_MAMA)) {
      return {
        ...base,
        nivel: "medio",
        puntaje: 64,
        accion: "retener",
        explicacion:
          "El mensaje dice que tu mamá cambió de número y te pide plata con apuro. Así empiezan muchas estafas.",
        sugerencia: "Llama a tu mamá al número que ya tenías guardado antes de enviar.",
        senales: [
          { id: "numero_nuevo", texto: "Es un número al que nunca le has enviado", peso: 40, fuente: "regla" },
          { id: "urgencia", texto: "Te pide la plata «ya», con apuro", peso: 30, fuente: "ia" },
          { id: "no_llamar", texto: "Te pide que no la llames", peso: 35, fuente: "ia" },
        ],
      };
    }
    return {
      ...base,
      nivel: "bajo",
      puntaje: 8,
      accion: "enviar",
      explicacion: "Todo se ve normal: es el número de siempre y un monto parecido al de otros meses.",
      senales: [{ id: "numero_conocido", texto: "Ya le has enviado a este número antes", peso: 0, fuente: "regla" }],
    };
  },

  async revisar(p: PedidoRevision): Promise<Revision> {
    const comparativa = await mock.comparativa(p.montoUsd, p.destinatario.pais);
    await esperar(900);
    const revision: Revision = { revisionId: `rev_${aleatorio(10)}`, riesgo: mock.riesgo(p.destinatario, p.mensaje), comparativa };
    const db = leer();
    db.revisiones[revision.revisionId] = { revision, destinatario: p.destinatario, montoUsd: p.montoUsd };
    guardar(db);
    return revision;
  },

  async crearEnvio(p: { revisionId: string; insistir?: boolean }): Promise<Envio> {
    await esperar(1400);
    const db = leer();
    const r = db.revisiones[p.revisionId];
    if (!r) throw new ErrorApi(404, "Esta revisión ya no existe. Vuelve a revisar el envío.");
    const { riesgo, comparativa } = r.revision;
    if (riesgo.accion !== "enviar" && !p.insistir) {
      throw new ErrorApi(409, "Este envío necesita que confirmes por escrito que quieres seguir.");
    }
    const codigo = aleatorio(6);
    const garantia = hex(40);
    const ahora = Date.now();
    const envio: Envio = {
      id: `env_${aleatorio(12, "abcdefghijkmnpqrstuvwxyz23456789")}`,
      codigo,
      estado: "en_garantia",
      retencion: riesgo.nivel === "bajo" ? "ninguna" : riesgo.nivel === "medio" ? "confirmar_familiar" : "24h",
      retencionHasta: riesgo.nivel === "alto" ? new Date(ahora + 24 * 3600e3).toISOString() : undefined,
      montoUsd: dos(Number(r.montoUsd)),
      comisionUsd: "0.01",
      destinatario: r.destinatario,
      riesgo,
      comparativa,
      patas: [
        pata("garantia", escalado(r.montoUsd), "María Fernanda", "Garantía del envío"),
        pata("comision", "0.0001", "María Fernanda", "Tesorería de Llega"),
      ],
      linkReclamo: `${location.origin}/r/${codigo}`,
      direccionGarantia: garantia,
      enlaceGarantia: `https://sepolia.basescan.org/address/${garantia}`,
      venceEn: new Date(ahora + 7 * 24 * 3600e3).toISOString(),
      creadoEn: new Date(ahora).toISOString(),
    };
    db.envios[envio.id] = envio;
    guardar(db);
    return envio;
  },

  async obtenerEnvio(id: string): Promise<Envio> {
    await esperar(250);
    const envio = leer().envios[id];
    if (!envio) throw new ErrorApi(404, "No encontramos este envío. Puede que se haya creado en otro navegador.");
    return envio;
  },

  async confirmarFamiliar(id: string) {
    await esperar(700);
    const db = leer();
    const e = db.envios[id];
    if (!e) throw new ErrorApi(404, mensajePorEstado(404));
    e.retencion = "ninguna";
    guardar(db);
  },

  async cancelar(id: string) {
    await esperar(1100);
    const db = leer();
    const e = db.envios[id];
    if (!e) throw new ErrorApi(404, mensajePorEstado(404));
    if (e.estado !== "en_garantia") throw new ErrorApi(409, "Carmen ya cobró este envío; no se puede cancelar.");
    e.estado = "devuelto";
    e.patas.push(pata("devolucion", escalado(e.montoUsd), "Garantía del envío", "María Fernanda"));
    guardar(db);
  },

  rieles(pais: Pais): Riel[] {
    if (pais === "VE") {
      return [
        {
          id: "pago_movil",
          nombre: "Pago móvil",
          pais,
          moneda: "VES",
          campos: [
            { id: "banco", etiqueta: "Banco", ayuda: "Los 4 números del banco. Ejemplo: 0102 es Banco de Venezuela." },
            { id: "telefono", etiqueta: "Teléfono del Pago móvil", ayuda: "El número afiliado. Ejemplo: 0412 123 4567." },
            { id: "cedula", etiqueta: "Cédula", ayuda: "Con la letra. Ejemplo: V12345678." },
          ],
        },
      ];
    }
    return [
      {
        id: "cuenta_local",
        nombre: "Cuenta local",
        pais,
        moneda: MONEDA[pais],
        campos: [{ id: "cuenta", etiqueta: "Número de cuenta", ayuda: "El número donde quieres recibir." }],
      },
    ];
  },

  async obtenerReclamo(codigo: string): Promise<ReclamoPublico> {
    await esperar(400);
    const db = leer();
    const e = Object.values(db.envios).find((x) => x.codigo === codigo.toUpperCase());
    if (!e) throw new ErrorApi(404, "No encontramos este envío. Revisa que el link esté completo.");
    const vencida = e.retencion === "24h" && e.retencionHasta && Date.parse(e.retencionHasta) < Date.now();
    const retenida = e.estado === "en_garantia" && e.retencion !== "ninguna" && !vencida;
    const local = e.comparativa.opciones.find((o) => o.id === "llega_local")!;
    return {
      codigo: e.codigo,
      remitenteNombre: "María Fernanda",
      montoUsd: e.montoUsd,
      estado: e.estado,
      retenida,
      motivoRetencion: !retenida
        ? undefined
        : e.retencion === "confirmar_familiar"
          ? "María está confirmando contigo que este envío es real. Apenas lo confirme, podrás cobrar."
          : "Por seguridad, este envío queda guardado 24 horas antes de que puedas cobrarlo.",
      pais: e.destinatario.pais,
      rieles: mock.rieles(e.destinatario.pais),
      cotizacionLocal: { ...local.recibe, fuente: local.fuente },
      telefonoVerificado: db.verificados.includes(e.codigo),
      otpDemo: OTP_DEMO,
      venceEn: e.venceEn,
    };
  },

  async verificar(codigo: string, otp: string) {
    await esperar(800);
    if (otp.replace(/\D/g, "") !== OTP_DEMO) {
      throw new ErrorApi(400, "Ese código no coincide. Revisa los 6 números e intenta otra vez.");
    }
    const db = leer();
    db.verificados = [...new Set([...db.verificados, codigo.toUpperCase()])];
    guardar(db);
  },

  async cobrar(codigo: string, p: PedidoCobro): Promise<Cobro> {
    await esperar(1500);
    const reclamo = await mock.obtenerReclamo(codigo);
    if (reclamo.retenida) throw new ErrorApi(409, "Este envío todavía está guardado por seguridad.");
    if (!reclamo.telefonoVerificado) throw new ErrorApi(403, "Primero confirma tu teléfono con el código.");
    if (reclamo.estado !== "en_garantia") throw new ErrorApi(409, "Este envío ya fue cobrado.");
    const db = leer();
    const e = Object.values(db.envios).find((x) => x.codigo === reclamo.codigo)!;
    const cuenta = p.cuenta ?? {};
    let cobro: Cobro;
    if (p.modo === "local") {
      const problemas: string[] = [];
      if (p.riel === "pago_movil") {
        if (!/^01\d{2}$/.test(cuenta.banco ?? "")) problemas.push("El banco son 4 números que empiezan por 01, como 0102.");
        if (!/^04(12|14|16|24|26)\d{7}$/.test((cuenta.telefono ?? "").replace(/\D/g, "")))
          problemas.push("El teléfono debe tener 11 números y empezar por 0412, 0414, 0416, 0424 o 0426.");
        if (!/^[VE]\d{6,9}$/i.test((cuenta.cedula ?? "").replace(/[\s.-]/g, "")))
          problemas.push("La cédula va con V o E y entre 6 y 9 números, como V12345678.");
      } else if (!Object.values(cuenta).some((v) => v.trim())) {
        problemas.push("Escribe el número de cuenta.");
      }
      if (problemas.length) throw new ErrorApi(400, "Revisa estos datos:", problemas);
      const tel = (cuenta.telefono ?? cuenta.cuenta ?? "").replace(/\D/g, "");
      cobro = {
        modo: "local",
        riel: p.riel,
        cuentaEnmascarada: `${cuenta.banco ? `${cuenta.banco} · ` : ""}•••• ${tel.slice(-4)}`,
        recibe: { monto: reclamo.cotizacionLocal.monto, moneda: reclamo.cotizacionLocal.moneda },
      };
      e.estado = "pagado";
      e.patas.push(pata("reclamo", escalado(e.montoUsd), "Garantía del envío", "Carmen"));
      e.patas.push(pata("pago_local", escalado(e.montoUsd), "Carmen", "Pago móvil (simulado)"));
    } else {
      cobro = { modo: "dolares", recibe: { monto: e.montoUsd, moneda: "USD" } };
      e.estado = "guardado";
      e.patas.push(pata("reclamo", escalado(e.montoUsd), "Garantía del envío", "Carmen"));
    }
    e.cobro = cobro;
    guardar(db);
    return cobro;
  },
};
