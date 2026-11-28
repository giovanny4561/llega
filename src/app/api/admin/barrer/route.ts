import { ErrorLlega } from "@/lib/envios/deps";
import { igualesSeguros } from "@/lib/envios/peticion";
import { barrer } from "@/lib/envios/servicio";
import { manejar } from "../../_http";

export const maxDuration = 300; // la cadena puede tardar: espera de recibo + reconciliación + respaldo

// Vercel Cron llama con GET y `Authorization: Bearer ${CRON_SECRET}`.
export const GET = manejar(async (req, d) => {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) throw new ErrorLlega("Esta función no está habilitada.", 404);
  if (!igualesSeguros(req.headers.get("authorization") ?? "", `Bearer ${secreto}`))
    throw new ErrorLlega("No tienes permiso para hacer esto.", 401);
  return Response.json(await barrer(d));
});

// A mano, con `x-admin-token`.
export const POST = manejar(async (req, d) => {
  const esperado = process.env.ADMIN_TOKEN;
  if (!esperado) throw new ErrorLlega("Esta función no está habilitada.", 404);
  if (!igualesSeguros(req.headers.get("x-admin-token") ?? "", esperado))
    throw new ErrorLlega("No tienes permiso para hacer esto.", 401);
  return Response.json(await barrer(d));
});
