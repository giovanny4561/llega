import { crearSesion, type SesionDemo } from "@/lib/cliente";

const CLAVE = "llega_maria";

export function leerSesion(): SesionDemo | null {
  try {
    const crudo = sessionStorage.getItem(CLAVE);
    return crudo ? (JSON.parse(crudo) as SesionDemo) : null;
  } catch {
    return null;
  }
}

/** Crea a María en el servidor (billetera + saldo de prueba) y recuerda su nombre en esta pestaña. */
export async function iniciarSesion(): Promise<SesionDemo> {
  const s = await crearSesion();
  try {
    sessionStorage.setItem(CLAVE, JSON.stringify(s));
  } catch {
    // sin almacenamiento solo perdemos el saludo
  }
  return s;
}

export function mensajeDe(e: unknown): string {
  return e instanceof Error && e.message ? e.message : "Algo falló. Intenta otra vez.";
}
