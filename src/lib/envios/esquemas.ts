import { z } from "zod";

const PAISES = ["CO", "VE", "MX", "BR", "AR", "PE", "CL", "US"] as const;

const texto = (max: number, mensaje: string) => z.string({ error: mensaje }).trim().min(1, mensaje).max(max, mensaje);

/** Acepta 25, "25" o "25.50"; siempre devuelve texto con máximo 2 decimales. */
export const montoUsd = z
  .union([z.string(), z.number()], { error: "Escribe el monto en dólares." })
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) > 0, "El monto debe ser mayor que cero y con máximo 2 decimales.");

export const destinatario = z.object({
  nombre: texto(80, "Escribe el nombre de quien recibe."),
  telefono: z
    .string({ error: "Escribe el WhatsApp de quien recibe." })
    .transform((t) => t.replace(/[\s()-]/g, ""))
    .refine((t) => /^\+[1-9]\d{7,14}$/.test(t), "El WhatsApp debe ir con el código del país, por ejemplo +58 412 123 4567."),
  pais: z.enum(PAISES, { error: "Elige el país de quien recibe." }),
  relacion: texto(40, "Cuéntanos quién es para ti (mamá, hermano...)."),
});

export const pedidoRevision = z.object({
  destinatario,
  montoUsd,
  mensaje: z.string().max(2000, "El mensaje pegado es muy largo (máximo 2.000 caracteres).").optional(),
});

export const pedidoEnvio = z.object({
  revisionId: z.string({ error: "Falta la revisión del envío." }).min(1).max(100),
  insistir: z.boolean().optional(),
  confirmacionTexto: z.string().max(500, "La confirmación es muy larga.").optional(),
});

export const pedidoOtp = z.object({
  codigoOtp: z
    .string({ error: "Escribe el código de 6 dígitos." })
    .transform((c) => c.replace(/\D/g, ""))
    .refine((c) => c.length === 6, "El código tiene 6 dígitos."),
});

export const pedidoCobro = z
  .object({
    modo: z.enum(["local", "dolares"], { error: "Elige cómo quieres recibir la plata." }),
    riel: z.string().max(40).optional(),
    cuenta: z.record(z.string(), z.string().max(100)).optional(),
  })
  .refine((p) => p.modo === "dolares" || !!p.riel, "Elige el medio de cobro.");

export const consultaRutas = z.object({
  montoUsd,
  destino: z.enum(PAISES, { error: "Elige el país de destino." }),
});

/** Un código de reclamo válido: 22 caracteres base62 (evita consultar la base con basura). */
export const codigoReclamo = z.string().regex(/^[0-9A-Za-z]{22}$/);
