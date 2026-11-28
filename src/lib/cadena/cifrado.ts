import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function llaveDe(llaveHex: string): Buffer {
  const limpia = llaveHex.replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(limpia)) throw new Error("LLAVE_MAESTRA debe ser hex de 32 bytes");
  return Buffer.from(limpia, "hex");
}

/** AES-256-GCM; salida base64 "iv.tag.datos". */
export function cifrar(texto: string, llaveHex: string): string {
  const iv = randomBytes(12);
  const cifrador = createCipheriv("aes-256-gcm", llaveDe(llaveHex), iv, { authTagLength: 16 });
  const datos = Buffer.concat([cifrador.update(texto, "utf8"), cifrador.final()]);
  return [iv, cifrador.getAuthTag(), datos].map((b) => b.toString("base64")).join(".");
}

export function descifrar(cifrado: string, llaveHex: string): string {
  const partes = cifrado.split(".");
  if (partes.length !== 3) throw new Error("Formato cifrado inválido");
  const [iv, tag, datos] = partes.map((p) => Buffer.from(p, "base64"));
  // Sin authTagLength, Node acepta etiquetas truncadas y debilita la autenticación.
  const descifrador = createDecipheriv("aes-256-gcm", llaveDe(llaveHex), iv, { authTagLength: 16 });
  descifrador.setAuthTag(tag);
  return Buffer.concat([descifrador.update(datos), descifrador.final()]).toString("utf8");
}
