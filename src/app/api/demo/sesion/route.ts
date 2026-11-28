import { NextResponse } from "next/server";
import { crearSesionDemo } from "@/lib/envios/servicio";
import { COOKIE, cookieSesion, ipDe, manejar } from "../../_http";

export const POST = manejar(async (req, d) => {
  const s = await crearSesionDemo(d, { ip: ipDe(req), token: req.cookies.get(COOKIE)?.value });
  const res = NextResponse.json({ usuario: s.usuario, saldoUsd: s.saldoUsd });
  res.cookies.set(COOKIE, s.token, cookieSesion);
  return res;
});
