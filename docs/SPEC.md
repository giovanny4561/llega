# Llega — especificación (hackathon 30X, reto Belo «Plata sin fronteras»)

> «La plata llega, la estafa no.»

## Para quién y por qué
María es venezolana, vive en Colombia y le manda plata a su mamá Carmen, que no tiene banco ni Belo.
Hoy: comisiones de 6–8 % (dato de Belo), envíos que tardan, y estafas como «mamá, cambié de número, mándame ya».
Belo pidió: más barato, más rápido, más seguro; fraude en tiempo real (tema «caliente»); no ser un «pasamanos»;
nada complejo («si es complejo no es Belo»); la persona no tiene que aprender de cripto.

## El flujo (una sola historia, de punta a punta)
1. María escribe a quién (nombre, WhatsApp, país, relación) y cuánto. Puede pegar el mensaje con el que le pidieron la plata.
2. **Escudo**: reglas + IA leen el contexto y explican el riesgo en palabras simples.
   - bajo → envía sin fricción.
   - medio → la plata queda en garantía y el link de reclamo se activa cuando María confirma que habló con su familiar por el número de siempre.
   - alto → «Frenamos este envío»; María puede insistir (es su plata), con confirmación escrita y retención de 24 h.
3. **Ruta más barata**: compara el costo TOTAL (comisión + diferencial de cambio + gas) entre: Llega (USDC + pago local),
   Llega guardando en dólares, y remesa tradicional (6–8 %). Muestra en qué blockchain va y cuánto gas absorbe el facilitador.
4. **Garantía**: el dinero (USDC real de prueba, Base Sepolia) va a una dirección de garantía propia del envío. Carmen recibe un link.
5. **Reclamo**: Carmen verifica su teléfono (código; en modo demo se muestra en pantalla), elige cobrar en moneda local
   (Pago móvil, Bre-B, Pix, SPEI, CVU, Yape — simulado con validación real del formato) o **guardar en dólares digitales** (anti-pasamanos).
6. Si nadie reclama en 7 días, o María cancela/denuncia antes del reclamo → **devolución** a María.
7. **Comisión: US$0,01 por envío**, visible en el recibo y movida on-chain a tesorería.

## Reglas del hackathon que el código respeta
- Código escrito este fin de semana. Ideas de terceros sí; código copiado no. Créditos SOLO en el README (sección «Créditos y referencias»).
- Nada de datos reales de usuarios: todo es sintético. Dinero: USDC de prueba en red de prueba.
- Ningún agente mueve plata solo: cada envío lo decide la persona. La IA solo revisa y explica.
- No se evaden controles: identidad del remitente (simulada), límites (500 USD por envío, 2.000 al mes), teléfono verificado para reclamar.

## Arquitectura
Next.js 16 (App Router, TypeScript) en Vercel · Postgres (`postgres`) · viem · zod · vitest (+ PGlite en pruebas).
Billeteras custodiales generadas por el servidor; llave privada cifrada con AES-256-GCM (`LLAVE_MAESTRA`).
Cada movimiento = autorización EIP-3009 (`transferWithAuthorization`) firmada por la billetera origen y liquidada por un
facilitador x402 público que paga el gas (Ultravioleta: `FACILITADOR_URL`; respaldo `https://x402.org/facilitator`).
Si la cadena falla, el módulo de cadena tiene **modo simulado** y la UI lo dice con honestidad.

### Patas on-chain de un envío
| Pata | Origen → destino | Cuándo |
|---|---|---|
| carga | tesorería → billetera de María | sesión demo (simula su saldo en pesos ya convertido) |
| garantia | María → dirección de garantía del envío | al confirmar |
| comision | María → tesorería (0,01) | al confirmar |
| reclamo | garantía → billetera de Carmen | Carmen reclama |
| pago_local | Carmen → tesorería | Carmen cobra en moneda local (rampa de salida simulada) |
| devolucion | garantía → María | vence o María cancela |

### Estados del envío
`revisado → en_garantia → (reclamado → pagado | guardado) | devuelto` y `revisado → frenado`.
`en_garantia` lleva `retencion: ninguna | confirmar_familiar | 24h`. El reclamo solo procede si la retención se levantó.

## Módulos (carpetas disjuntas; contratos en `src/lib/tipos.ts`)
- `src/lib/cadena/` — billeteras, firma EIP-3009, liquidación vía facilitador, saldos, enlaces al explorador, modo simulado.
- `src/lib/riesgo/` — reglas deterministas + IA (OpenRouter, `LLM_MODELO`); conjunto de casos sintéticos y evaluación.
- `src/lib/rutas/` — precios públicos de Belo (`https://api.belo.app/public/price`), gas real por red (RPC públicas de mainnet), comparativa.
- `src/lib/rieles/` — validadores de cuentas de cobro por país.
- `src/lib/db/`, `src/lib/envios/` — esquema SQL, máquina de estados, libro de doble partida, límites; rutas `src/app/api/**`.
- `src/app/**` (páginas) + `src/components/**` — UI móvil primero, en español, tuteo.

### API (route handlers)
- `POST /api/demo/sesion` → crea a María (billetera + carga) y deja cookie `llega_sesion`.
- `POST /api/envios/revisar` `{destinatario, montoUsd, mensaje?}` → `{revisionId, riesgo, rutas}` (no mueve plata).
- `POST /api/envios` `{revisionId, insistir?, confirmacionTexto?}` → `{envio}` (mueve a garantía + comisión).
- `GET /api/envios/:id` → `{envio, patas}`.
- `POST /api/envios/:id/confirmar-familiar` → levanta la retención media.
- `POST /api/envios/:id/cancelar` → devolución.
- `GET /api/reclamo/:codigo` → datos mínimos públicos del envío.
- `POST /api/reclamo/:codigo/verificar` `{codigoOtp}`.
- `POST /api/reclamo/:codigo/cobrar` `{modo: "local"|"dolares", riel?, cuenta?}`.
- `GET /api/rutas?montoUsd=&destino=` · `GET /api/salud`.

## Variables de entorno
`RED, USDC_DIRECCION, FACILITADOR_URL, TESORERIA_LLAVE, TESORERIA_DIRECCION, LLAVE_MAESTRA, OPENROUTER_API_KEY, LLM_MODELO, DATABASE_URL, DEMO_CARGA_USD (default 300), DEMO_ESCALA (default 0.01: cada US$1 mostrado viaja como US$0,01 de prueba; el faucet da 20 USDC cada 2 h), CADENA_MODO (real|simulado)`.
