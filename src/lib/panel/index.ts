// Agregados públicos para el panel de métricas. Solo cifras: nunca teléfonos, nombres, códigos de reclamo ni llaves.
import type { Deps } from "@/lib/envios/deps";
import type { EstadoEnvio, NivelRiesgo, Pais, TipoPata } from "@/lib/tipos";

/** Costo medido por revisión con IA (gpt-4.1-mini, evaluación del escudo). */
export const COSTO_IA_USD = 0.00074;
/** Respaldo si no se puede consultar el gas de Base mainnet. */
export const GAS_RESPALDO_USD = 0.00085;

const SALIDOS = ["en_garantia", "reclamado", "pagado", "guardado", "devuelto"];
const EN_CAMINO_O_ENTREGADOS = ["en_garantia", "reclamado", "pagado", "guardado"];

export interface MovimientoPublico {
  tipo: TipoPata;
  hashCorto: string;
  montoCadena: string;
  enlace: string;
  ms: number | null;
  creadoEn: string;
}

export interface Panel {
  generadoEn: string;
  volumen: {
    porEstado: Partial<Record<EstadoEnvio, number>>;
    enviosSalidos: number;
    montoUsd: number;
    usdcEnCadena: number;
    porPais: { pais: Pais; envios: number }[];
  };
  escudo: {
    revisiones: number;
    porNivel: Record<NivelRiesgo, number>;
    plataProtegidaUsd: number;
    conIaPct: number;
    latenciaMediaMs: number;
  };
  economia: {
    ingresosUsd: number;
    costoIaUsd: number;
    costoGasUsd: number;
    gasPorMovimientoUsd: number;
    gasFuente: string;
    gasEsRespaldo: boolean;
    movimientos: number;
    revisionesConIa: number;
    margenUsd: number;
    margenPct: number | null;
    costoPorEnvioUsd: number | null;
  };
  ahorro: { familiasUsd: number; envios: number };
  pasamanos: { cobrosDolares: number; cobrosLocal: number; dolaresPct: number | null; usdGuardados: number };
  cadena: {
    modo: string;
    red: string;
    porTipo: { tipo: TipoPata; movimientos: number; msMedio: number | null }[];
    msMedio: number | null;
    ultimos: MovimientoPublico[];
    tesoreria: { direccion: string; enlace: string; saldoUsdc: string | null };
    enGarantiasUsdc: number;
    topeGarantiasUsdc: number;
    escala: number;
  };
  actividad: { hora: string; envios: number }[];
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const redondear = (n: number, d = 6) => Math.round(n * 10 ** d) / 10 ** d;

/** Gas real por transferencia en Base mainnet, del mismo comparador de rutas que ve María. */
async function gasBase(d: Deps): Promise<{ usd: number; fuente: string; respaldo: boolean }> {
  try {
    const c = await d.rutas({ montoUsd: "100.00", destino: "VE" });
    const base = c.gas.find((g) => g.red === "Base");
    const usd = Number(base?.usdPorTransferencia);
    if (base && Number.isFinite(usd) && usd > 0) return { usd, fuente: base.fuente, respaldo: false };
  } catch {
    // sin RPC pública: usamos el respaldo y lo decimos
  }
  return { usd: GAS_RESPALDO_USD, fuente: "Valor de respaldo: no se pudo consultar el gas de Base en este momento.", respaldo: true };
}

export async function calcularPanel(d: Deps): Promise<Panel> {
  const q = <T>(sql: string, p: unknown[] = []) => d.db.query<T>(sql, p);
  const ahora = d.reloj();

  const [estados, totales, paises, niveles, revs, patasTipo, ultimos, garantias, cobros, horas, gas, saldo] = await Promise.all([
    q<{ estado: EstadoEnvio; n: string }>("select estado, count(*)::text as n from envios group by estado"),
    q<{ monto: string; comision: string; ahorro: string; n_ahorro: string; protegida: string }>(
      `select
         coalesce(sum(monto) filter (where estado = any($1)), 0)::text as monto,
         coalesce(sum(comision) filter (where estado = any($1)), 0)::text as comision,
         coalesce(sum((comparativa->>'ahorroVsTradicionalUsd')::numeric) filter (where estado = any($2)), 0)::text as ahorro,
         count(*) filter (where estado = any($2))::text as n_ahorro,
         coalesce(sum(monto) filter (where estado in ('frenado','devuelto')), 0)::text as protegida
       from envios`,
      [SALIDOS, EN_CAMINO_O_ENTREGADOS],
    ),
    q<{ pais: Pais; n: string }>(
      `select destinatario->>'pais' as pais, count(*)::text as n from envios where estado = any($1)
       group by 1 order by count(*) desc`,
      [SALIDOS],
    ),
    q<{ nivel: NivelRiesgo; n: string }>("select riesgo->>'nivel' as nivel, count(*)::text as n from revisiones group by 1"),
    q<{ total: string; ia: string; ms: string | null }>(
      `select count(*)::text as total,
         count(*) filter (where (riesgo->>'iaUsada')::boolean)::text as ia,
         avg((riesgo->>'ms')::numeric)::text as ms
       from revisiones`,
    ),
    q<{ tipo: TipoPata; n: string; ms: string | null; usdc: string }>(
      `select tipo, count(*)::text as n, avg((resultado->>'ms')::numeric)::text as ms, sum(monto_cadena)::text as usdc
       from patas where ok and resultado->>'txHash' is not null group by tipo order by count(*) desc`,
    ),
    q<{ tipo: TipoPata; hash: string; monto: string; ms: string | null; creado: string }>(
      `select tipo, resultado->>'txHash' as hash, monto_cadena::text as monto, resultado->>'ms' as ms,
         to_char(creado_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as creado
       from patas where ok and resultado->>'txHash' is not null order by orden desc limit 10`,
    ),
    // Misma regla que el tope de la demo: garantías con plata adentro que aún no se cobran ni se devuelven.
    q<{ s: string }>(
      `select coalesce(sum(p.monto_cadena), 0)::text as s from patas p join envios e on e.id = p.envio_id
       where p.tipo = 'garantia' and (p.ok or p.incierto) and e.estado in ('revisado','frenado','en_garantia')`,
    ),
    q<{ modo: string; n: string; usd: string }>(
      `select cobro->>'modo' as modo, count(*)::text as n, coalesce(sum(monto), 0)::text as usd
       from envios where cobro is not null group by 1`,
    ),
    q<{ hora: string; n: string }>(
      `select to_char(date_trunc('hour', creado_en at time zone 'UTC'), 'YYYY-MM-DD"T"HH24:00:00"Z"') as hora, count(*)::text as n
       from envios where estado = any($1) and creado_en > $2::timestamptz group by 1`,
      [SALIDOS, new Date(ahora.getTime() - 24 * 3600_000).toISOString()],
    ),
    gasBase(d),
    d.cadena.saldoUsd(d.config.tesoreria).catch(() => null),
  ]);

  const porEstado = Object.fromEntries(estados.map((e) => [e.estado, num(e.n)])) as Panel["volumen"]["porEstado"];
  const enviosSalidos = SALIDOS.reduce((s, e) => s + (porEstado[e as EstadoEnvio] ?? 0), 0);
  const t = totales[0];
  const r = revs[0];
  const revisiones = num(r?.total);
  const revisionesConIa = num(r?.ia);
  const movimientos = patasTipo.reduce((s, p) => s + num(p.n), 0);
  const msPonderado = movimientos
    ? patasTipo.reduce((s, p) => s + num(p.ms) * num(p.n), 0) / movimientos
    : null;

  const ingresosUsd = num(t?.comision);
  const costoIaUsd = revisionesConIa * COSTO_IA_USD;
  const costoGasUsd = movimientos * gas.usd;
  const margenUsd = ingresosUsd - costoIaUsd - costoGasUsd;

  const cobroDe = (modo: string) => cobros.find((c) => c.modo === modo);
  const cobrosDolares = num(cobroDe("dolares")?.n);
  const cobrosLocal = num(cobroDe("local")?.n);

  const porHora = new Map(horas.map((h) => [h.hora, num(h.n)]));
  const inicio = new Date(ahora);
  inicio.setUTCMinutes(0, 0, 0);
  const actividad = Array.from({ length: 24 }, (_, i) => {
    const hora = new Date(inicio.getTime() - (23 - i) * 3600_000).toISOString().replace(".000Z", "Z");
    return { hora, envios: porHora.get(hora) ?? 0 };
  });

  return {
    generadoEn: ahora.toISOString(),
    volumen: {
      porEstado,
      enviosSalidos,
      montoUsd: num(t?.monto),
      usdcEnCadena: redondear(patasTipo.reduce((s, p) => s + num(p.usdc), 0)),
      porPais: paises.map((p) => ({ pais: p.pais, envios: num(p.n) })),
    },
    escudo: {
      revisiones,
      porNivel: {
        bajo: num(niveles.find((n) => n.nivel === "bajo")?.n),
        medio: num(niveles.find((n) => n.nivel === "medio")?.n),
        alto: num(niveles.find((n) => n.nivel === "alto")?.n),
      },
      plataProtegidaUsd: num(t?.protegida),
      conIaPct: revisiones ? Math.round((revisionesConIa / revisiones) * 100) : 0,
      latenciaMediaMs: Math.round(num(r?.ms)),
    },
    economia: {
      ingresosUsd,
      costoIaUsd: redondear(costoIaUsd),
      costoGasUsd: redondear(costoGasUsd),
      gasPorMovimientoUsd: gas.usd,
      gasFuente: gas.fuente,
      gasEsRespaldo: gas.respaldo,
      movimientos,
      revisionesConIa,
      margenUsd: redondear(margenUsd),
      margenPct: ingresosUsd > 0 ? Math.round((margenUsd / ingresosUsd) * 1000) / 10 : null,
      costoPorEnvioUsd: enviosSalidos ? redondear((costoIaUsd + costoGasUsd) / enviosSalidos) : null,
    },
    ahorro: { familiasUsd: num(t?.ahorro), envios: num(t?.n_ahorro) },
    pasamanos: {
      cobrosDolares,
      cobrosLocal,
      dolaresPct: cobrosDolares + cobrosLocal ? Math.round((cobrosDolares / (cobrosDolares + cobrosLocal)) * 100) : null,
      usdGuardados: num(cobroDe("dolares")?.usd),
    },
    cadena: {
      modo: d.cadena.modo,
      red: d.cadena.red,
      porTipo: patasTipo.map((p) => ({ tipo: p.tipo, movimientos: num(p.n), msMedio: p.ms === null ? null : Math.round(num(p.ms)) })),
      msMedio: msPonderado === null ? null : Math.round(msPonderado),
      ultimos: ultimos.map((u) => ({
        tipo: u.tipo,
        hashCorto: `${u.hash.slice(0, 8)}…${u.hash.slice(-6)}`,
        montoCadena: u.monto,
        enlace: d.cadena.enlaceTx(u.hash as `0x${string}`),
        ms: u.ms === null ? null : num(u.ms),
        creadoEn: u.creado,
      })),
      tesoreria: {
        direccion: d.config.tesoreria,
        enlace: d.cadena.enlaceDireccion(d.config.tesoreria),
        saldoUsdc: saldo,
      },
      enGarantiasUsdc: num(garantias[0]?.s),
      topeGarantiasUsdc: Number(d.config.topeGarantiasUsdc),
      escala: Number(d.config.escala),
    },
    actividad,
  };
}
