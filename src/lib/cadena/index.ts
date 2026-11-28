import { randomBytes } from "node:crypto";
import {
  createPublicClient,
  getAddress,
  http,
  isAddress,
  keccak256,
  parseAbi,
  parseEventLogs,
  toHex,
  type LocalAccount,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import type { Billetera, Cadena, EstadoAutorizacion, ResultadoTransferencia } from "@/lib/tipos";
import { cifrar, descifrar } from "./cifrado";
import { armarCuerpo, liquidar } from "./facilitador";
import { firmarAutorizacion, type Autorizacion, type DominioToken } from "./firma";
import { aUnidades, deUnidades } from "./montos";

export { cifrar, descifrar } from "./cifrado";
export { aUnidades, deUnidades } from "./montos";

const RPC_URL = "https://sepolia.base.org";
const EXPLORADOR = "https://sepolia.basescan.org";
const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const FACILITADOR_PRINCIPAL = "https://facilitator.ultravioletadao.xyz";
const FACILITADOR_RESPALDO = "https://x402.org/facilitator";
// Ventana en la que el facilitador puede liquidar la firma; corta para que un fallo deje de ser reintentable pronto.
const VIGENCIA_SEG = 300;

export const ABI_USDC = parseAbi([
  "function name() view returns (string)",
  "function version() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)",
]);

const MSJ = {
  monto: "El monto no es válido. Usa un número mayor que cero.",
  destino: "La dirección de destino no es válida.",
  billetera: "No pudimos abrir la billetera de origen.",
  saldo: "No hay saldo suficiente para hacer este movimiento.",
  red: "No pudimos completar el movimiento en la red. Intenta de nuevo en un momento.",
  incierto: "Estamos confirmando tu movimiento en la red. No lo intentes de nuevo: en unos minutos se aclara solo.",
};

const log = (msg: string, detalle?: unknown) => console.error(`[cadena] ${msg}`, detalle ?? "");

function mensajePara(motivo: string): string {
  return /insufficient|balance/i.test(motivo) ? MSJ.saldo : MSJ.red;
}

const enlaceTx = (txHash: `0x${string}`) => `${EXPLORADOR}/tx/${txHash}`;
const enlaceDireccion = (direccion: `0x${string}`) => `${EXPLORADOR}/address/${direccion}`;

function conPrefijo(llave: string): `0x${string}` {
  return (llave.startsWith("0x") ? llave : `0x${llave}`) as `0x${string}`;
}

export function crearCadena(): Cadena {
  const e = process.env;
  if (e.RED && e.RED !== "base-sepolia") throw new Error(`RED=${e.RED} no está soportada; solo base-sepolia`);
  if (e.CADENA_MODO === "simulado") return crearSimulada();
  if (e.TESORERIA_LLAVE && e.LLAVE_MAESTRA) return crearReal();
  // En producción, simular por llaves faltantes escondería un error de configuración.
  if (e.NODE_ENV === "production") {
    throw new Error("Faltan TESORERIA_LLAVE o LLAVE_MAESTRA. Para simular en producción usa CADENA_MODO=simulado.");
  }
  log("Faltan llaves: la cadena corre en modo simulado");
  return crearSimulada();
}

// ---------- real ----------

const publico = createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) });
let dominioCache: Promise<DominioToken> | undefined;

function dominioToken(usdc: `0x${string}`): Promise<DominioToken> {
  // El contrato USDC de Base Sepolia no implementa eip712Domain(); name()/version() sí ("USDC", "2").
  dominioCache ??= Promise.all([
    publico.readContract({ address: usdc, abi: ABI_USDC, functionName: "name" }),
    publico.readContract({ address: usdc, abi: ABI_USDC, functionName: "version" }),
  ]).then(([name, version]) => ({ name, version, chainId: baseSepolia.id, verifyingContract: usdc }));
  dominioCache.catch(() => (dominioCache = undefined));
  return dominioCache;
}

function crearReal(): Cadena {
  const e = process.env;
  const llaveMaestra = e.LLAVE_MAESTRA!;
  const usdc = getAddress(e.USDC_DIRECCION || USDC_BASE_SEPOLIA);
  const tesoreria = privateKeyToAccount(conPrefijo(e.TESORERIA_LLAVE!));
  if (e.TESORERIA_DIRECCION && getAddress(e.TESORERIA_DIRECCION) !== tesoreria.address) {
    log("TESORERIA_DIRECCION no coincide con TESORERIA_LLAVE; se usa la de la llave", tesoreria.address);
  }
  const principal = e.FACILITADOR_URL || FACILITADOR_PRINCIPAL;
  const facilitadores = [...new Set([principal, FACILITADOR_RESPALDO])];

  function cuentaDe(origen: Billetera | "tesoreria"): LocalAccount {
    if (origen === "tesoreria") return tesoreria;
    const cuenta = privateKeyToAccount(descifrar(origen.llaveCifrada, llaveMaestra) as `0x${string}`);
    if (cuenta.address !== getAddress(origen.direccion)) throw new Error("La llave no corresponde a la dirección");
    return cuenta;
  }

  /** "ok": minado y con nuestro nonce; "fallo": revertido (el nonce sigue libre); "incierto": sin recibo. */
  async function confirmar(tx: `0x${string}`, a: Autorizacion): Promise<"ok" | "fallo" | "incierto"> {
    try {
      const recibo = await publico.waitForTransactionReceipt({ hash: tx, timeout: 60_000 });
      if (recibo.status !== "success") return "fallo";
      const usados = parseEventLogs({ abi: ABI_USDC, eventName: "AuthorizationUsed", logs: recibo.logs });
      const nuestro = usados.some(
        (l) => getAddress(l.address) === usdc && l.args.authorizer === a.from && l.args.nonce === a.nonce,
      );
      if (!nuestro) log("El recibo no contiene nuestra autorización", { tx, nonce: a.nonce });
      return nuestro ? "ok" : "fallo";
    } catch (err) {
      log("Sin recibo de la transacción", { tx, err: String(err) });
      return "incierto";
    }
  }

  const autorizacionUsada = (desde: `0x${string}`, nonce: `0x${string}`) =>
    publico.readContract({ address: usdc, abi: ABI_USDC, functionName: "authorizationState", args: [getAddress(desde), nonce] });

  /** La cadena es la fuente de verdad: si el nonce ya se usó, el movimiento se hizo. */
  async function reconciliar(a: Autorizacion, desdeBloque: bigint, esperarMs: number) {
    const limite = Date.now() + esperarMs;
    for (;;) {
      if (await autorizacionUsada(a.from, a.nonce)) {
        const logs = await publico.getLogs({
          address: usdc,
          event: ABI_USDC.find((x) => x.type === "event" && x.name === "AuthorizationUsed")!,
          args: { authorizer: a.from, nonce: a.nonce },
          fromBlock: desdeBloque,
        });
        return { usada: true, tx: logs[0]?.transactionHash ?? undefined };
      }
      if (Date.now() >= limite) return { usada: false };
      await new Promise((r) => setTimeout(r, 2_000));
    }
  }

  return {
    modo: "real",
    red: "base-sepolia",
    crearBilletera() {
      const llave = generatePrivateKey();
      return { direccion: privateKeyToAccount(llave).address, llaveCifrada: cifrar(llave, llaveMaestra) };
    },
    direccionDe: (b) => getAddress(b.direccion),
    async transferir(origen, destino, montoUsd): Promise<ResultadoTransferencia> {
      const inicio = Date.now();
      let a: Autorizacion | undefined;
      // Desde que hay firma, todo resultado lleva desde+nonce para poder resolverlo en la cadena.
      const fin = (r: Partial<ResultadoTransferencia>): ResultadoTransferencia => ({
        ok: false,
        modo: "real",
        red: "base-sepolia",
        ...(a && { desde: a.from, nonce: a.nonce }),
        ...r,
        ms: Date.now() - inicio,
      });

      let valor: bigint;
      try {
        valor = aUnidades(montoUsd);
      } catch (err) {
        log("Monto inválido", String(err));
        return fin({ error: MSJ.monto });
      }
      if (!isAddress(destino)) return fin({ error: MSJ.destino });
      let cuenta: LocalAccount;
      try {
        cuenta = cuentaDe(origen);
      } catch (err) {
        log("No se pudo descifrar la billetera", String(err));
        return fin({ error: MSJ.billetera });
      }

      let desdeBloque = BigInt(0);
      let ambiguo = false;
      try {
        const [dominio, bloque] = await Promise.all([dominioToken(usdc), publico.getBlockNumber()]);
        desdeBloque = bloque;
        const firmado = await firmarAutorizacion(cuenta, dominio, getAddress(destino), valor, VIGENCIA_SEG);
        a = firmado.autorizacion;
        // Una sola firma por transferencia: el respaldo recibe el MISMO cuerpo, así el nonce impide un doble cobro.
        const cuerpo = armarCuerpo(a, firmado.firma, dominio, VIGENCIA_SEG);
        let motivo = "";
        for (const url of facilitadores) {
          const r = await liquidar(url, cuerpo);
          if (r.tx) {
            const estado = await confirmar(r.tx, a);
            if (estado === "ok") return fin({ ok: true, txHash: r.tx, enlace: enlaceTx(r.tx) });
            ambiguo ||= estado === "incierto";
            motivo = r.motivo ?? `tx ${estado}`;
          } else {
            ambiguo ||= r.ambiguo;
            motivo = r.motivo ?? "";
          }
          log(`Facilitador ${url} no liquidó`, { motivo, detalle: r.detalle, tx: r.tx, nonce: a.nonce });
        }
        const rec = await reconciliar(a, desdeBloque, ambiguo ? 20_000 : 0);
        if (rec.usada) return fin({ ok: true, txHash: rec.tx, enlace: rec.tx && enlaceTx(rec.tx) });
        return fin(ambiguo ? { error: MSJ.incierto, incierto: true } : { error: mensajePara(motivo) });
      } catch (err) {
        log("Error de red al transferir", { err: String(err), nonce: a?.nonce });
        // Si ya firmamos, no podemos afirmar que falló sin mirar la cadena.
        return fin(a ? { error: MSJ.incierto, incierto: true } : { error: MSJ.red });
      }
    },
    async saldoUsd(direccion) {
      const unidades = await publico.readContract({
        address: usdc,
        abi: ABI_USDC,
        functionName: "balanceOf",
        args: [getAddress(direccion)],
      });
      return deUnidades(unidades);
    },
    enlaceTx,
    enlaceDireccion,
    async estadoAutorizacion(desde, nonce): Promise<EstadoAutorizacion> {
      try {
        return (await autorizacionUsada(desde, nonce)) ? "usada" : "libre";
      } catch (err) {
        log("No se pudo leer authorizationState", { desde, nonce, err: String(err) });
        return "desconocido";
      }
    },
  };
}

// ---------- simulado ----------

// Libro en memoria compartido por todo el proceso, para que los saldos persistan entre peticiones.
const saldosSim = new Map<string, bigint>();
const noncesSim = new Set<string>();
let contadorSim = 0;
const TESORERIA_SIM_SALDO = aUnidades("1000000");

function crearSimulada(): Cadena {
  const e = process.env;
  // Sin LLAVE_MAESTRA las billeteras simuladas se cifran con una llave efímera: nunca se descifran en este modo.
  const llaveMaestra = e.LLAVE_MAESTRA || randomBytes(32).toString("hex");
  const tesoreria = getAddress(
    e.TESORERIA_DIRECCION ||
      (e.TESORERIA_LLAVE ? privateKeyToAccount(conPrefijo(e.TESORERIA_LLAVE)).address : "0x000000000000000000000000000000000000dEaD"),
  );
  if (!saldosSim.has(tesoreria)) saldosSim.set(tesoreria, TESORERIA_SIM_SALDO);
  const saldo = (d: string) => saldosSim.get(getAddress(d)) ?? BigInt(0);

  return {
    modo: "simulado",
    red: "base-sepolia",
    crearBilletera() {
      const llave = generatePrivateKey();
      return { direccion: privateKeyToAccount(llave).address, llaveCifrada: cifrar(llave, llaveMaestra) };
    },
    direccionDe: (b) => getAddress(b.direccion),
    async transferir(origen, destino, montoUsd) {
      const inicio = Date.now();
      const fin = (r: Partial<ResultadoTransferencia>): ResultadoTransferencia =>
        ({ ok: false, modo: "simulado", red: "base-sepolia", ...r, ms: Date.now() - inicio });
      let valor: bigint;
      try {
        valor = aUnidades(montoUsd);
      } catch {
        return fin({ error: MSJ.monto });
      }
      if (!isAddress(destino)) return fin({ error: MSJ.destino });
      const desde = origen === "tesoreria" ? tesoreria : getAddress(origen.direccion);
      if (saldo(desde) < valor) return fin({ error: MSJ.saldo });
      saldosSim.set(desde, saldo(desde) - valor);
      saldosSim.set(getAddress(destino), saldo(destino) + valor);
      const txHash = keccak256(toHex(`llega-simulado|${++contadorSim}|${desde}|${getAddress(destino)}|${valor}`));
      const nonce = toHex(randomBytes(32));
      noncesSim.add(`${desde}|${nonce}`);
      // Sin enlace: un hash simulado no existe en el explorador.
      return fin({ ok: true, txHash, desde, nonce });
    },
    saldoUsd: async (direccion) => deUnidades(saldo(direccion)),
    enlaceTx,
    enlaceDireccion,
    estadoAutorizacion: async (desde, nonce) =>
      noncesSim.has(`${getAddress(desde)}|${nonce.toLowerCase()}`) ? "usada" : "libre",
  };
}
