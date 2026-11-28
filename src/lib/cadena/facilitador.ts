import type { Autorizacion, DominioToken } from "./firma";

// Formato x402 v2, esquema "exact" (EIP-3009). Ambos facilitadores lo anuncian en GET /supported.
export const RED_CAIP2 = "eip155:84532";

export interface CuerpoFacilitador {
  x402Version: 2;
  paymentPayload: {
    x402Version: 2;
    accepted: Requisitos;
    payload: { signature: `0x${string}`; authorization: Record<keyof Autorizacion, string> };
  };
  paymentRequirements: Requisitos;
}

interface Requisitos {
  scheme: "exact";
  network: string;
  amount: string;
  asset: `0x${string}`;
  payTo: `0x${string}`;
  maxTimeoutSeconds: number;
  extra: { name: string; version: string };
}

export function armarCuerpo(a: Autorizacion, firma: `0x${string}`, dominio: DominioToken, vigenciaSeg: number): CuerpoFacilitador {
  const requisitos: Requisitos = {
    scheme: "exact",
    network: RED_CAIP2,
    amount: a.value.toString(),
    asset: dominio.verifyingContract,
    payTo: a.to,
    maxTimeoutSeconds: vigenciaSeg,
    extra: { name: dominio.name, version: dominio.version },
  };
  return {
    x402Version: 2,
    paymentPayload: {
      x402Version: 2,
      accepted: requisitos,
      payload: {
        signature: firma,
        authorization: {
          from: a.from,
          to: a.to,
          value: a.value.toString(),
          validAfter: a.validAfter.toString(),
          validBefore: a.validBefore.toString(),
          nonce: a.nonce,
        },
      },
    },
    paymentRequirements: requisitos,
  };
}

async function publicar(url: string, ruta: string, cuerpo: CuerpoFacilitador, timeoutMs: number) {
  const res = await fetch(`${url.replace(/\/$/, "")}${ruta}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const texto = await res.text();
  let datos: Record<string, unknown> = {};
  try {
    datos = JSON.parse(texto);
  } catch {
    // cuerpo no JSON (HTML de error, proxy): se conserva el texto para el log
  }
  return { status: res.status, ok: res.ok, datos, texto: texto.slice(0, 500) };
}

export interface Verificacion {
  isValid: boolean;
  invalidReason?: string;
  invalidMessage?: string;
  payer?: string;
  status: number;
  texto: string;
}

/** POST /verify: solo lectura, no mueve plata. */
export async function verificar(url: string, cuerpo: CuerpoFacilitador): Promise<Verificacion> {
  const r = await publicar(url, "/verify", cuerpo, 20_000);
  return {
    isValid: r.datos.isValid === true,
    invalidReason: r.datos.invalidReason as string | undefined,
    invalidMessage: r.datos.invalidMessage as string | undefined,
    payer: r.datos.payer as string | undefined,
    status: r.status,
    texto: r.texto,
  };
}

export interface Liquidacion {
  tx?: `0x${string}`;
  motivo?: string;
  /** true si el movimiento pudo haber salido aunque no tengamos confirmación (timeout, 5xx). */
  ambiguo: boolean;
  detalle?: string;
}

function hashDe(d: Record<string, unknown>): `0x${string}` | undefined {
  const t = d.transaction as unknown;
  const candidatos = [t, (t as { hash?: unknown } | null)?.hash, d.txHash, d.tx_hash, d.transaction_hash];
  const hash = candidatos.find((c) => typeof c === "string" && /^0x[0-9a-fA-F]{64}$/.test(c));
  return hash as `0x${string}` | undefined;
}

/** POST /settle. Nunca lanza: devuelve el hash si el facilitador lo transmitió, o el motivo del fallo. */
export async function liquidar(url: string, cuerpo: CuerpoFacilitador): Promise<Liquidacion> {
  try {
    const r = await publicar(url, "/settle", cuerpo, 30_000);
    const tx = hashDe(r.datos);
    const motivo = (r.datos.errorReason ?? r.datos.invalidReason ?? r.datos.error ?? `HTTP ${r.status}`) as string;
    // Un hash, aun dentro de un error, significa que se transmitió: hay que mirarlo en la cadena.
    if (tx) return { tx, ambiguo: !(r.ok && r.datos.success === true), motivo, detalle: r.texto };
    return { motivo, ambiguo: r.status >= 500, detalle: r.texto };
  } catch (e) {
    return { motivo: e instanceof Error ? `${e.name}: ${e.message}` : String(e), ambiguo: true };
  }
}
