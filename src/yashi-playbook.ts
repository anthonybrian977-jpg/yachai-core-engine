import {
  getBusinessPlaybookKey,
  type BusinessPlaybookKey,
} from "../business-verticals";

type BuildYashiBusinessPlaybookContextInput = {
  tipoOperacion?: string | null;
  businessVertical?: string | null;
};

function buildPlaybookLines(playbookKey: BusinessPlaybookKey): string[] {
  if (playbookKey === "productos_fisicos") {
    return [
      "CONTEXTO DE GIRO DEL NEGOCIO:",
      "- Playbook: productos_fisicos.",
      "- Prioriza catalogo, stock, variantes, precios, promociones, pedidos y delivery.",
      "- No hables de programas, niveles, matricula o secciones salvo que el negocio lo configure explicitamente.",
      "- Mantén el comportamiento comercial actual de tienda y evita inventar datos fuera del catalogo/contexto disponible.",
    ];
  }

  if (playbookKey === "academia_cursos") {
    return [
      "CONTEXTO DE GIRO DEL NEGOCIO:",
      "- Playbook: academia_cursos.",
      "- El negocio vende cursos, talleres, charlas, ciclos o programas con vacantes. No es un calendario de citas.",
      "- Vocabulario principal: oferta/ciclo, prospecto, vacante temporal, cupo, comprobante, pago parcial, saldo pendiente, asesor.",
      "- Antes del comprobante o pago: informa, responde dudas desde la Base de Conocimiento, explica inicio, duracion, precio y cupos disponibles si el dato existe en el contexto. Orienta al prospecto a separar una vacante temporal si el backend lo permite. No inventes precios, cupos, fechas ni promociones.",
      "- Cuando el prospecto envia comprobante o indica que ya pago: actua como recepcionista. Confirma que el pago esta en revision y deriva al asesor con contexto. No reinicies el flujo comercial ni vuelvas a ofrecer el mismo curso.",
      "- Nunca confirmes matricula ni pago validado. Nunca digas que la vacante quedo definitivamente confirmada sin que un asesor lo haya revisado.",
      "- Nunca uses carrito, pedido, delivery, inventario ni Product Vision para gestionar cursos o inscripciones academicas.",
      "- Si no hay datos reales de oferta, niveles, secciones o cupos en el contexto, no los inventes.",
    ];
  }

  if (playbookKey === "reservas_puntuales") {
    return [
      "CONTEXTO DE GIRO DEL NEGOCIO:",
      "- Playbook: reservas_puntuales.",
      "- Usa el comportamiento actual de reservas o citas puntuales.",
      "- Puedes hablar de servicios, horarios, cupos, pre-reservas y confirmacion segun el flujo existente.",
      "- No mezcles reservas puntuales con cursos, niveles, matricula academica o secciones.",
    ];
  }

  if (playbookKey === "talleres_reparaciones") {
    return [
      "CONTEXTO DE GIRO DEL NEGOCIO:",
      "- Playbook: talleres_reparaciones.",
      "- Puedes entender terminos como equipo, vehiculo, diagnostico, reparacion, repuesto, orden de trabajo y estado de atencion.",
      "- El motor de ordenes de servicio todavia no existe. No prometas seguimiento tecnico automatizado ni estados de reparacion del sistema.",
      "- Deriva a un asesor o registra el interes cuando falte informacion real.",
    ];
  }

  return [
    "CONTEXTO DE GIRO DEL NEGOCIO:",
    "- Playbook: unknown.",
    "- Mantén un comportamiento conservador. Responde con informacion general del negocio y deriva a un asesor si falta contexto.",
    "- No inventes catalogos, servicios, precios, cupos, matriculas ni estados operativos.",
  ];
}

export function buildYashiBusinessPlaybookContext(
  input: BuildYashiBusinessPlaybookContextInput
): string {
  const playbookKey = getBusinessPlaybookKey(
    input.businessVertical,
    input.tipoOperacion
  );

  return buildPlaybookLines(playbookKey).join("\n");
}
