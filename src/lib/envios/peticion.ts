import { createHash, timingSafeEqual } from "node:crypto";

/**
 * IP de quien pide, para los cupos. Primero lo que pone Vercel (el cliente no lo puede falsear),
 * después x-real-ip y por último el primer valor de x-forwarded-for.
 */
export function ipDe(h: Headers): string {
  const cruda =
    h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim() ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  return agruparIp(cruda);
}

/** IPv6 se agrupa por /64: una sola conexión doméstica puede rotar millones de direcciones dentro de su prefijo. */
export function agruparIp(ip: string): string {
  const limpia = ip.replace(/^\[|\]$/g, "").split("%")[0];
  if (!limpia.includes(":")) return limpia;
  const mapeada = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(limpia);
  if (mapeada) return mapeada[1];
  const [izq, der] = limpia.split("::");
  const a = izq ? izq.split(":") : [];
  const b = der ? der.split(":") : [];
  const grupos = der === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return `${grupos
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(":")}::/64`;
}

/** Compara secretos en tiempo constante (se comparan los hashes: el largo tampoco se filtra). */
export function igualesSeguros(dado: string, esperado: string): boolean {
  const h = (t: string) => createHash("sha256").update(t).digest();
  return timingSafeEqual(h(dado), h(esperado));
}
