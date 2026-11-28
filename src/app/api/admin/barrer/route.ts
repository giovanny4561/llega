import { createHash, timingSafeEqual } from "node:crypto";
import { ErrorLlega } from "@/lib/envios/deps";
import { barrer } from "@/lib/envios/servicio";
import { manejar } from "../../_http";

// Se comparan los hashes para que el tiempo no dependa ni del contenido ni del largo del token.
const huella = (t: string) => createHash("sha256").update(t).digest();

export const POST = manejar(async (req, d) => {
  const esperado = process.env.ADMIN_TOKEN;
  if (!esperado) throw new ErrorLlega("Esta función no está habilitada.", 404);
  if (!timingSafeEqual(huella(req.headers.get("x-admin-token") ?? ""), huella(esperado)))
    throw new ErrorLlega("No tienes permiso para hacer esto.", 401);
  return Response.json(await barrer(d));
});
