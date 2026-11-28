import type { Destinatario } from "@/lib/tipos";

export interface Escenario {
  id: "mes" | "numero" | "premio";
  titulo: string;
  vistaPrevia: string;
  destinatario: Destinatario;
  montoUsd: string;
  mensaje: string;
}

// Casos sintéticos de la demo. El número de Carmen es el mismo que tiene el historial de María.
export const ESCENARIOS: Escenario[] = [
  {
    id: "mes",
    titulo: "El envío del mes a mamá",
    vistaPrevia: "Hija, ¿me puedes mandar lo del mes? Se acabó el gas.",
    destinatario: { nombre: "Carmen", telefono: "+584121234567", pais: "VE", relacion: "mamá" },
    montoUsd: "150.00",
    mensaje:
      "Hija, ¿me puedes mandar lo del mes cuando puedas? Se acabó el gas y hay que pagar el condominio. Te quiero mucho, bendición.",
  },
  {
    id: "numero",
    titulo: "«Mamá, cambié de número»",
    vistaPrevia: "Cambié de número, mándame 250 dólares ya, es urgente.",
    destinatario: { nombre: "Carmen", telefono: "+584149876543", pais: "VE", relacion: "mamá" },
    montoUsd: "250.00",
    mensaje:
      "Hola mija, cambié de número, el otro se me dañó. Necesito que me mandes 250 dólares ya, es urgente. No me llames que no tengo saldo, escríbeme por aquí.",
  },
  {
    id: "premio",
    titulo: "«Ganaste un premio, deposita para liberarlo»",
    vistaPrevia: "¡Felicidades! Ganaste una moto. Deposita 80 USD para liberarla.",
    destinatario: { nombre: "Entrega de Premios", telefono: "+584165550199", pais: "VE", relacion: "otra persona" },
    montoUsd: "80.00",
    mensaje:
      "¡FELICIDADES! Ganaste una moto en el sorteo aniversario. Para liberar tu premio deposita 80 USD de gastos de envío antes de las 6 p. m. o se pierde.",
  },
];

export const escenarioPorId = (id: string | null) => ESCENARIOS.find((e) => e.id === id);
