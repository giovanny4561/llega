import { connection, type NextRequest } from "next/server";
import type { ZodType } from "zod";
import { obtenerDeps } from "@/lib/contenedor";
import { ErrorLlega, type Deps } from "@/lib/envios/deps";
import { codigoReclamo } from "@/lib/envios/esquemas";
import { ipDe as ipDeEncabezados } from "@/lib/envios/peticion";
import { usuarioDeSesion, type Contexto } from "@/lib/envios/servicio";

export const COOKIE = "llega_sesion";

export const cookieSesion = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 7 * 24 * 3600,
};

export const ipDe = (req: NextRequest): string => ipDeEncabezados(req.headers);

export async function sesion(req: NextRequest, d: Deps): Promise<Contexto> {
  const usuarioId = await usuarioDeSesion(d, req.cookies.get(COOKIE)?.value);
  if (!usuarioId) throw new ErrorLlega("Tu sesión de prueba se cerró. Vuelve al inicio y empieza de nuevo.", 401);
  return { usuarioId, ip: ipDe(req), origen: req.nextUrl.origin };
}

// Los mensajes por defecto de zod salen en inglés; esos se cambian por uno genérico en español.
const enIngles = /^(Invalid|Too (small|big)|Unrecognized|Expected)/;

export function validar<T>(esquema: ZodType<T>, datos: unknown): T {
  const r = esquema.safeParse(datos);
  if (r.success) return r.data;
  const problemas = [...new Set(r.error.issues.map((i) => (enIngles.test(i.message) ? "Revisa los datos enviados." : i.message)))];
  throw new ErrorLlega(problemas[0], 400, problemas);
}

export async function leerJson<T>(req: Request, esquema: ZodType<T>): Promise<T> {
  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    throw new ErrorLlega("No pudimos leer los datos enviados.");
  }
  return validar(esquema, cuerpo);
}

export function respuestaError(e: unknown): Response {
  if (e instanceof ErrorLlega)
    return Response.json(e.problemas.length > 1 ? { error: e.message, problemas: e.problemas } : { error: e.message }, {
      status: e.status,
    });
  console.error("[api]", e);
  return Response.json({ error: "Algo falló de nuestro lado. Intenta otra vez en un momento." }, { status: 500 });
}

/** Envuelve un handler: dependencias reales y errores como `{ error }` con su código HTTP. */
export function manejar<C>(fn: (req: NextRequest, d: Deps, ctx: C) => Promise<Response>) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    // Toda ruta de la API es dinámica: sin esto Next la prerenderiza en el build (precios congelados, deps abiertas al compilar).
    // Va fuera del try: durante el build connection() rechaza a propósito y Next necesita ver ese rechazo.
    await connection();
    try {
      return await fn(req, await obtenerDeps(), ctx);
    } catch (e) {
      return respuestaError(e);
    }
  };
}

/** Un código mal formado ni se busca: responde igual que uno inexistente. */
export function codigoValido(codigo: string): string {
  if (!codigoReclamo.safeParse(codigo).success) throw new ErrorLlega("Este link no existe o ya no está activo.", 404);
  return codigo;
}
