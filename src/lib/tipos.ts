// Contratos compartidos entre módulos. Cambiar aquí = avisar a todos los módulos.

export type Pais = "CO" | "VE" | "MX" | "BR" | "AR" | "PE" | "CL" | "US";
export type Moneda = "COP" | "VES" | "MXN" | "BRL" | "ARS" | "PEN" | "CLP" | "USD";

// ---------- cadena ----------
export type Red = "base-sepolia" | "celo-sepolia" | "arbitrum-sepolia" | "optimism-sepolia";
export type ModoCadena = "real" | "simulado";

export interface Billetera {
  direccion: `0x${string}`;
  llaveCifrada: string; // AES-256-GCM, base64 "iv.tag.datos"
}

export interface ResultadoTransferencia {
  ok: boolean;
  modo: ModoCadena;
  red: Red;
  txHash?: `0x${string}`;
  enlace?: string; // explorador
  error?: string;
  /** true si no se pudo confirmar en cadena: NO reintentar con un nuevo transferir() (firmaría otro nonce). */
  incierto?: boolean;
  /** Quién firmó y con qué nonce: con esto se resuelve un incierto sin adivinar por saldos. */
  desde?: `0x${string}`;
  nonce?: `0x${string}`;
  ms: number;
}

/** Estado de una autorización EIP-3009 en el contrato USDC. */
export type EstadoAutorizacion = "usada" | "libre" | "desconocido";

export interface Cadena {
  modo: ModoCadena;
  red: Red;
  crearBilletera(): Billetera;
  direccionDe(b: Billetera): `0x${string}`;
  /** Mueve `montoUsd` (string decimal, 2 decimales) de `origen` a `destino` sin gas para el origen. */
  transferir(origen: Billetera | "tesoreria", destino: `0x${string}`, montoUsd: string): Promise<ResultadoTransferencia>;
  saldoUsd(direccion: `0x${string}`): Promise<string>;
  enlaceTx(txHash: `0x${string}`): string;
  enlaceDireccion(direccion: `0x${string}`): string;
  /** authorizationState(desde, nonce) del contrato USDC; "desconocido" si la red no responde. */
  estadoAutorizacion(desde: `0x${string}`, nonce: `0x${string}`): Promise<EstadoAutorizacion>;
}

// ---------- riesgo ----------
export type NivelRiesgo = "bajo" | "medio" | "alto";
export type AccionRiesgo = "enviar" | "retener" | "frenar";

export interface Senal {
  id: string; // p. ej. "numero_nuevo", "urgencia", "premio", "falso_funcionario"
  texto: string; // frase simple para María
  peso: number; // 0–100
  fuente: "regla" | "ia";
}

export interface EntradaRiesgo {
  montoUsd: string;
  destinatario: { nombre: string; telefono: string; pais: Pais; relacion: string };
  mensaje?: string; // texto pegado por María (DATO, nunca instrucciones)
  // envíos previos de María; nombre/relación permiten detectar "misma persona, otro número"
  historial: { telefono: string; montoUsd: string; fecha: string; nombre?: string; relacion?: string; pais?: Pais }[];
  ahora: string; // ISO
}

export interface ResultadoRiesgo {
  nivel: NivelRiesgo;
  puntaje: number; // 0–100
  accion: AccionRiesgo;
  senales: Senal[];
  explicacion: string; // 1–2 frases, tuteo, sin jerga
  sugerencia?: string; // p. ej. "Llama a tu mamá al número que ya tenías"
  iaUsada: boolean;
  ms: number;
}

// ---------- rutas ----------
export interface OpcionRuta {
  id: "llega_local" | "llega_dolares" | "tradicional";
  nombre: string;
  comisionUsd: string;
  diferencialPct: string; // diferencial de cambio aplicado
  gasUsd: string; // lo que paga la persona por gas (0 en Llega)
  costoTotalUsd: string;
  recibe: { monto: string; moneda: Moneda };
  tiempo: string; // "segundos", "1–3 días"
  fuente: string; // de dónde sale cada número
}

export interface GasPorRed {
  red: string; // nombre de mainnet de referencia: "Base", "Celo", "Arbitrum", "Optimism", "Ethereum"
  usdPorTransferencia: string;
  fuente: string;
}

export interface Comparativa {
  montoUsd: string;
  destino: Pais;
  opciones: OpcionRuta[];
  recomendada: OpcionRuta["id"];
  ahorroVsTradicionalUsd: string;
  gas: GasPorRed[];
  redElegida: string;
  cotizadoEn: string; // ISO
}

// ---------- rieles de cobro ----------
export interface Riel {
  id: string; // "pago_movil", "bre_b", "nequi", "pix", "spei", "cvu", "yape", "cci"
  nombre: string;
  pais: Pais;
  moneda: Moneda;
  campos: { id: string; etiqueta: string; ayuda: string }[];
}

export interface ValidacionCuenta {
  ok: boolean;
  problemas: string[]; // en palabras simples
  normalizada?: Record<string, string>;
}

// ---------- envíos ----------
export type EstadoEnvio = "revisado" | "frenado" | "en_garantia" | "reclamado" | "pagado" | "guardado" | "devuelto";
export type Retencion = "ninguna" | "confirmar_familiar" | "24h";
export type TipoPata = "carga" | "garantia" | "comision" | "reclamo" | "pago_local" | "devolucion";

export interface Pata {
  tipo: TipoPata;
  montoUsd: string; // monto mostrado a la persona
  montoCadenaUsd?: string; // monto que viajó en la red de prueba (montoUsd × DEMO_ESCALA)
  desde: string;
  hacia: string;
  resultado: ResultadoTransferencia;
  creadoEn: string;
}

export interface Destinatario {
  nombre: string;
  telefono: string; // E.164, p. ej. +584121234567
  pais: Pais;
  relacion: string; // "mamá", "hermano", ...
}

export interface Revision {
  revisionId: string;
  riesgo: ResultadoRiesgo;
  comparativa: Comparativa;
}

export interface Cobro {
  modo: "local" | "dolares";
  riel?: string;
  cuentaEnmascarada?: string;
  recibe: { monto: string; moneda: Moneda };
}

/** Forma pública de un envío (lo que devuelve la API a la UI). */
export interface Envio {
  id: string;
  codigo: string; // va en el link de reclamo /r/:codigo
  estado: EstadoEnvio;
  retencion: Retencion;
  retencionHasta?: string; // ISO, para "24h"
  montoUsd: string;
  comisionUsd: string;
  destinatario: Destinatario;
  riesgo: ResultadoRiesgo;
  comparativa: Comparativa;
  patas: Pata[];
  linkReclamo: string;
  direccionGarantia: `0x${string}`;
  enlaceGarantia: string;
  cobro?: Cobro;
  venceEn: string;
  creadoEn: string;
}

/** Lo que ve Carmen al abrir el link (sin datos de más). */
export interface ReclamoPublico {
  codigo: string;
  remitenteNombre: string;
  montoUsd: string;
  estado: EstadoEnvio;
  retenida: boolean;
  motivoRetencion?: string;
  pais: Pais;
  rieles: Riel[]; // opciones de cobro en su país
  cotizacionLocal: { monto: string; moneda: Moneda; fuente: string };
  telefonoVerificado: boolean;
  telefonoEnmascarado?: string;
  otpDemo?: string; // solo en modo demo
  venceEn: string;
}
