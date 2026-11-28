import { connection } from "next/server";
import { obtenerDeps } from "@/lib/contenedor";

// La IA va por Vercel AI Gateway: llave propia o el token OIDC que Vercel da a la función.
const hayIa = () => Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);

/** Estado sin secretos: base de datos, modo de la cadena, si hay IA y la escala de la demo. */
export async function GET() {
  await connection();
  try {
    const d = await obtenerDeps();
    const db = await d.db
      .query("select 1")
      .then(() => true)
      .catch(() => false);
    return Response.json(
      {
        ok: db,
        db: { ok: db, tipo: d.db.tipo },
        modo: d.cadena.modo,
        red: d.cadena.red,
        ia: hayIa(),
        demo: d.config.demo,
        escala: Number(d.config.escala),
      },
      { status: db ? 200 : 503 },
    );
  } catch (e) {
    console.error("[salud]", e);
    return Response.json({ ok: false, db: { ok: false }, ia: hayIa() }, { status: 503 });
  }
}
