import type { Moneda, Pais } from "@/lib/tipos";

const SIMBOLO: Record<Moneda, string> = {
  USD: "US$",
  VES: "Bs. ",
  COP: "$ ",
  MXN: "MX$",
  BRL: "R$ ",
  ARS: "AR$",
  PEN: "S/ ",
  CLP: "CLP$",
};

const SIN_DECIMALES: Moneda[] = ["COP", "CLP"];

/** «US$150,00», «Bs. 35.144,61». `decimales` sirve para el gas, que se mide en milésimas. */
export function dinero(monto: string | number, moneda: Moneda = "USD", decimales?: number): string {
  const n = typeof monto === "string" ? Number(monto) : monto;
  if (!Number.isFinite(n)) return "—";
  const d = decimales ?? (SIN_DECIMALES.includes(moneda) ? 0 : 2);
  const cifra = new Intl.NumberFormat("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
  return `${SIMBOLO[moneda]}${cifra}`;
}

export const PAISES: Record<Pais, { nombre: string; prefijo: string; moneda: Moneda; local: string }> = {
  VE: { nombre: "Venezuela", prefijo: "+58", moneda: "VES", local: "bolívares" },
  CO: { nombre: "Colombia", prefijo: "+57", moneda: "COP", local: "pesos colombianos" },
  MX: { nombre: "México", prefijo: "+52", moneda: "MXN", local: "pesos mexicanos" },
  BR: { nombre: "Brasil", prefijo: "+55", moneda: "BRL", local: "reales" },
  AR: { nombre: "Argentina", prefijo: "+54", moneda: "ARS", local: "pesos argentinos" },
  PE: { nombre: "Perú", prefijo: "+51", moneda: "PEN", local: "soles" },
  CL: { nombre: "Chile", prefijo: "+56", moneda: "CLP", local: "pesos chilenos" },
  US: { nombre: "Estados Unidos", prefijo: "+1", moneda: "USD", local: "dólares" },
};

/** «+584121234567» → «+58 412 123 4567». */
export function telefonoLegible(e164: string): string {
  const p = Object.values(PAISES).find((x) => e164.startsWith(x.prefijo));
  if (!p) return e164;
  const resto = e164.slice(p.prefijo.length);
  return `${p.prefijo} ${resto.replace(/^(\d{3})(\d{3})(\d+)$/, "$1 $2 $3")}`;
}

export function hora(iso: string): string {
  return new Intl.DateTimeFormat("es-CO", { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function fecha(iso: string): string {
  return new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(
    new Date(iso),
  );
}

export function dia(iso: string): string {
  return new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
}

/** Cuándo vence algo, dicho como lo diría una persona: «hoy a las 3:40 p. m.», «mañana a las…» o «el sábado, 5 de diciembre». */
export function limite(iso: string, ahora: Date = new Date()): string {
  const d = new Date(iso);
  const clave = (x: Date) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  const manana = new Date(ahora.getTime() + 86_400_000);
  if (clave(d) === clave(ahora)) return `hoy a las ${hora(iso)}`;
  if (clave(d) === clave(manana)) return `mañana a las ${hora(iso)}`;
  return `el ${dia(iso)}`;
}

/** Convierte lo que escribe la persona («150», «150,5», «1.200») al decimal que pide la API. */
export function montoDesdeTexto(texto: string): string | null {
  const limpio = texto.replace(/\s|US\$|\$/g, "");
  if (!limpio) return null;
  // Con coma decimal, los puntos son miles; sin coma, un punto con 3 cifras detrás también es de miles.
  const normal = limpio.includes(",")
    ? limpio.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(limpio)
      ? limpio.replace(/\./g, "")
      : limpio;
  const n = Number(normal);
  if (!Number.isFinite(n) || n <= 0) return null;
  return (Math.round(n * 100) / 100).toFixed(2);
}

/** Quita tildes y mayúsculas para comparar una frase escrita a mano. */
export function sinTildes(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
