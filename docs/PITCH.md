# Llega — guion del video (máx. 3 min)

Ritmo: ~150 palabras por minuto. Voz en off sobre la grabación real de la app en un celular (390 px), en producción.

## 1. El problema (0:00–0:25) · Impacto
María vive en Colombia. Su mamá, Carmen, vive en Venezuela y no tiene banco.
Cada mes María le manda plata: paga entre 6 y 8 % en comisiones, la plata tarda días…
y un día le llega esto: «Mamá, cambié de número. Mándame 250 dólares ya, es urgente».
En la sesión del reto, Belo lo dijo: el fraude en tiempo real «está bastante caliente».

## 2. La solución (0:25–0:45)
Esto es Llega: la plata llega, la estafa no.
Un solo envío hace tres cosas: revisa el pedido antes de que la plata salga,
te muestra el costo total frente a una remesa, y deja la plata en garantía
hasta que tu familia la reclama con un link. Si nadie la reclama, o era una estafa, vuelve a ti.

## 3. La demo (0:47–1:42) · Viabilidad técnica
- El envío del mes: María pega el mensaje de su mamá. En 2 segundos el escudo dice «Todo en orden».
  Le muestra que se ahorra US$6,58 frente a una remesa tradicional, y que Carmen recibe 135 mil bolívares.
  Envía: en 8 segundos la plata está en garantía, con un comprobante que cualquiera puede verificar.
- Carmen abre el link desde WhatsApp, confirma su teléfono y elige: bolívares por Pago móvil… o guardarlos en dólares digitales.
- «Mamá, cambié de número, es urgente»: el escudo lo frena y le explica por qué en una frase, y qué hacer: llamar al número de siempre.
- Si la mamá de verdad cambió de número y no hay apuro, la plata queda retenida hasta que María confirme. Si era falso, la cancela y le vuelve.

## 4. Cómo está hecha (1:42–1:58) · Viabilidad técnica
Por dentro, Llega es una web app en TypeScript, sobre Vercel y Postgres. La plata viaja en USDC sobre Base,
una red de Ethereum, y un facilitador paga el gas. El escudo suma reglas y una IA que lee el mensaje como dato, nunca como orden.
Tarjeta: Next.js 16 · TypeScript · Vercel · Postgres | EIP-3009 · viem · facilitador x402 · Base Sepolia en la demo | GPT-4.1 mini · Vercel AI Gateway · precios de la API de Belo.

## 5. Por qué cuesta un centavo (1:58–2:16) · Innovación
¿Por qué cuesta un centavo? Porque no hay bancos en el medio. Mover la plata en Base cuesta menos de una décima de centavo,
y revisarla con IA, lo mismo. Un envío completo nos cuesta unas tres décimas de centavo, y cobramos un centavo: 71 % de margen.
Fuente: /panel (gas = eth_gasPrice real de Base × 86.500; IA = costo medido por revisión).

## 6. Frente a lo que hay hoy (2:16–2:34) · Impacto
Una remesa tradicional cobra más del 6 %, según el Banco Mundial (promedio mundial 6,36 %, Remittance Prices Worldwide).
Entre usuarios de Belo, enviar ya es gratis. Llega usa sus mismos precios y suma lo que falta: llegar a quien no tiene Belo,
frenar la estafa antes de enviar y devolver la plata si nadie la cobra. (Diferencial de Belo hoy: 0,75 % a 2,5 % según su API pública.)

## 7. Cómo se hizo (2:34–2:45) · Hackathon
Y todo se hizo desde cero este fin de semana: una persona con agentes de IA en paralelo, dos revisiones de dinero y seguridad,
y 135 pruebas automáticas.

## 8. Para Belo y cierre (2:45–2:57) · Viabilidad de implementación
Para Belo, el link trae usuarios nuevos, y guardar en dólares evita el pasamanos.
Llega: la plata llega, la estafa no.
