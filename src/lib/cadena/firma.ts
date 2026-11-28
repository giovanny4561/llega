import { randomBytes } from "node:crypto";
import { toHex, type LocalAccount } from "viem";

export const TIPOS_AUTORIZACION = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export interface DominioToken {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: `0x${string}`;
}

export interface Autorizacion {
  from: `0x${string}`;
  to: `0x${string}`;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: `0x${string}`;
}

/** Firma EIP-3009 TransferWithAuthorization con un nonce aleatorio nuevo. */
export async function firmarAutorizacion(
  cuenta: LocalAccount,
  dominio: DominioToken,
  to: `0x${string}`,
  value: bigint,
  vigenciaSeg: number,
  ahoraSeg = Math.floor(Date.now() / 1000),
): Promise<{ autorizacion: Autorizacion; firma: `0x${string}` }> {
  const autorizacion: Autorizacion = {
    from: cuenta.address,
    to,
    value,
    // Margen hacia atrás por si el reloj del servidor va adelantado respecto al bloque.
    validAfter: BigInt(ahoraSeg - 600),
    validBefore: BigInt(ahoraSeg + vigenciaSeg),
    nonce: toHex(randomBytes(32)),
  };
  const firma = await cuenta.signTypedData({
    domain: dominio,
    types: TIPOS_AUTORIZACION,
    primaryType: "TransferWithAuthorization",
    message: autorizacion,
  });
  return { autorizacion, firma };
}
