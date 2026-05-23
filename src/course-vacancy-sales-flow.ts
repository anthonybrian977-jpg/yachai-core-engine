export type CourseProspectStatus =
  | "interesado"
  | "seguimiento_pendiente"
  | "vacante_temporal"
  | "pago_pendiente"
  | "comprobante_recibido"
  | "pago_en_revision"
  | "vacante_confirmada"
  | "pago_completo"
  | "confirmado"
  | "vencido"
  | "desistio";

export type CourseYashiMode =
  | "seller"
  | "payment_reminder"
  | "receptionist_handoff"
  | "reactivation"
  | "do_not_insist";

/**
 * Normaliza un estado de prospecto tolerando mayúsculas, espacios, guiones y tildes.
 */
export function normalizeCourseProspectStatus(value: string | null | undefined): CourseProspectStatus | null {
  if (!value) return null;
  
  const clean = value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // elimina tildes
    .replace(/[\s-]+/g, "_")         // convierte espacios/guiones en guión bajo
    .replace(/[^a-z0-9_]/g, "");

  const validStatuses: CourseProspectStatus[] = [
    "interesado",
    "seguimiento_pendiente",
    "vacante_temporal",
    "pago_pendiente",
    "comprobante_recibido",
    "pago_en_revision",
    "vacante_confirmada",
    "pago_completo",
    "confirmado",
    "vencido",
    "desistio"
  ];

  if (validStatuses.includes(clean as CourseProspectStatus)) {
    return clean as CourseProspectStatus;
  }
  return null;
}

/**
 * Determina si el prospecto debe ser derivado (handoff) a un asesor humano.
 */
export function shouldHandoffCourseProspect(status: CourseProspectStatus | string | null | undefined): boolean {
  const norm = typeof status === "string" ? normalizeCourseProspectStatus(status) : status;
  if (!norm) return false;
  
  const handoffStatuses: CourseProspectStatus[] = [
    "comprobante_recibido",
    "pago_en_revision",
    "vacante_confirmada",
    "pago_completo",
    "confirmado"
  ];
  
  return handoffStatuses.includes(norm);
}

/**
 * Determina el modo en el que opera Yashi para un prospecto dado su estado.
 */
export function getCourseYashiModeForProspect(status: CourseProspectStatus | string | null | undefined): CourseYashiMode {
  const norm = typeof status === "string" ? normalizeCourseProspectStatus(status) : status;
  if (!norm) return "seller";

  switch (norm) {
    case "comprobante_recibido":
    case "pago_en_revision":
    case "vacante_confirmada":
    case "pago_completo":
    case "confirmado":
      return "receptionist_handoff";
    case "vacante_temporal":
    case "pago_pendiente":
      return "payment_reminder";
    case "vencido":
      return "reactivation";
    case "desistio":
      return "do_not_insist";
    case "interesado":
    case "seguimiento_pendiente":
    default:
      return "seller";
  }
}

/**
 * Determina si Yashi puede continuar el flujo de venta activa para el prospecto.
 */
export function canYashiSellCourseVacancy(status: CourseProspectStatus | string | null | undefined): boolean {
  return getCourseYashiModeForProspect(status) === "seller";
}

export interface CoursePaymentConfig {
  precioTotal?: number | null;
  permitePagoParcial?: boolean | null;
  porcentajeReserva?: number | null;
  montoReserva?: number | null;
}

export interface CoursePaymentResult {
  montoReserva: number;
  saldoPendiente: number | null;
  requierePagoCompleto: boolean;
}

/**
 * Calcula el monto a pagar para la reserva y el saldo pendiente.
 */
export function calculateCourseReservationPayment(config: CoursePaymentConfig): CoursePaymentResult {
  const precioTotal = typeof config.precioTotal === "number" && !isNaN(config.precioTotal) ? config.precioTotal : null;
  const permitePagoParcial = config.permitePagoParcial ?? false;

  const formatAmount = (val: number): number => {
    const positiveVal = Math.max(0, val);
    return Math.round(positiveVal * 100) / 100;
  };

  // Regla: Si permitePagoParcial es false y precioTotal existe
  if (!permitePagoParcial && precioTotal !== null) {
    return {
      montoReserva: formatAmount(precioTotal),
      saldoPendiente: 0,
      requierePagoCompleto: true
    };
  }

  if (permitePagoParcial) {
    // Regla: Si permitePagoParcial es true y montoReserva existe: usar montoReserva
    if (typeof config.montoReserva === "number" && !isNaN(config.montoReserva)) {
      const rawReserva = config.montoReserva;
      const cappedReserva = precioTotal !== null ? Math.min(rawReserva, precioTotal) : rawReserva;
      const mReserva = formatAmount(cappedReserva);
      const saldo = precioTotal !== null ? formatAmount(precioTotal - mReserva) : null;
      return {
        montoReserva: mReserva,
        saldoPendiente: saldo,
        requierePagoCompleto: precioTotal !== null && mReserva >= precioTotal
      };
    }

    // Regla: Si permitePagoParcial es true y porcentajeReserva existe: calcular porcentaje sobre precioTotal
    if (precioTotal !== null && typeof config.porcentajeReserva === "number" && !isNaN(config.porcentajeReserva)) {
      const pct = Math.max(0, config.porcentajeReserva);
      const rawReserva = (precioTotal * pct) / 100;
      const cappedReserva = Math.min(rawReserva, precioTotal);
      const mReserva = formatAmount(cappedReserva);
      const saldo = formatAmount(precioTotal - mReserva);
      return {
        montoReserva: mReserva,
        saldoPendiente: saldo,
        requierePagoCompleto: pct >= 100 || mReserva >= precioTotal
      };
    }
  }

  // Fallback si no hay precioTotal ni configuración completa
  const rawFallback = typeof config.montoReserva === "number" && !isNaN(config.montoReserva) ? config.montoReserva : 0;
  const cappedFallback = precioTotal !== null ? Math.min(rawFallback, precioTotal) : rawFallback;
  const fallbackMonto = formatAmount(cappedFallback);
  return {
    montoReserva: fallbackMonto,
    saldoPendiente: precioTotal !== null ? formatAmount(precioTotal - fallbackMonto) : null,
    requierePagoCompleto: precioTotal !== null && fallbackMonto >= precioTotal
  };
}

/**
 * Detecta si el texto del cliente indica intención de separar una vacante.
 */
export function hasCourseVacancySeparationIntent(text: string | null | undefined): boolean {
  if (!text) return false;
  
  const clean = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const patterns = [
    /quiero\s+separar\s+(mi\s+)?vacante/i,
    /separar\s+cupo/i,
    /reservar\s+vacante/i,
    /me\s+quiero\s+matricular/i,
    /quiero\s+inscribirme/i,
    /apartar\s+(mi\s+)?vacante/i,
    /separa\s+(mi\s+)?vacante/i,
    /separa\s+cupo/i,
    /reserva\s+vacante/i,
    /apartar\s+cupo/i,
    /matricularme/i,
    /inscripcion/i,
    /separar\s+una\s+vacante/i
  ];

  return patterns.some(pattern => pattern.test(clean));
}

/**
 * Detecta si el texto del cliente sugiere que ha enviado o adjuntado un comprobante de pago.
 */
export function hasCoursePaymentProofIntent(text: string | null | undefined, mediaCount = 0): boolean {
  if (!text) return false;

  const clean = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const paymentProofKeywords = [
    /ya\s+pague/i,
    /envio\s+(el\s+)?comprobante/i,
    /mando\s+voucher/i,
    /adjunto\s+comprobante/i,
    /aqui\s+esta\s+my\s+yape/i,
    /aqui\s+esta\s+mi\s+yape/i,
    /aqui\s+esta\s+mi\s+plin/i,
    /aqui\s+esta\s+el\s+yape/i,
    /aqui\s+esta\s+el\s+plin/i,
    /pago\s+realizado/i,
    /te\s+mando\s+el\s+pago/i,
    /comprobante/i,
    /voucher/i,
    /captura\s+de\s+pantalla/i,
    /yape/i,
    /plin/i,
    /transferencia/i,
    /foto\s+del\s+pago/i,
    /deposito/i,
    /ya\s+deposite/i,
    /ya\s+le\s+yapee/i,
    /ya\s+yapee/i,
    /aqui\s+esta\s+la\s+captura/i
  ];

  // Si mediaCount > 0, solo es comprobante si el texto explícitamente sugiere keywords de comprobante
  return paymentProofKeywords.some(pattern => pattern.test(clean));
}

export interface CourseHandoffInput {
  prospectName?: string | null;
  phone?: string | null;
  offeringName?: string | null;
  cycle?: string | null;
  status?: string | null;
  paidAmount?: number | null;
  pendingBalance?: number | null;
  expiresAt?: Date | string | null;
  proofUrl?: string | null;
  lastCustomerMessage?: string | null;
}

/**
 * Construye el bloque de contexto para el handoff al asesor.
 */
export function buildCourseHandoffContext(input: CourseHandoffInput): string {
  const pName = input.prospectName || "No especificado";
  const phone = input.phone || "No especificado";
  const offering = input.offeringName ? (input.cycle ? `${input.offeringName} - ${input.cycle}` : input.offeringName) : "No especificada";
  const status = input.status || "No especificado";
  const paid = input.paidAmount !== null && input.paidAmount !== undefined ? `S/ ${input.paidAmount}` : "No especificado";
  const pending = input.pendingBalance !== null && input.pendingBalance !== undefined ? `S/ ${input.pendingBalance}` : "No especificado";

  let expires = "No aplica";
  if (input.expiresAt) {
    if (input.expiresAt instanceof Date) {
      expires = input.expiresAt.toISOString();
    } else {
      expires = String(input.expiresAt);
    }
  }

  const proof = input.proofUrl || "No enviado";
  const lastMsg = input.lastCustomerMessage ? `"${input.lastCustomerMessage}"` : "Ninguno";

  return `[Handoff Yashi]
Prospecto: ${pName}
Telefono: ${phone}
Oferta: ${offering}
Estado: ${status}
Monto pagado: ${paid}
Saldo pendiente: ${pending}
Vence: ${expires}
Comprobante: ${proof}
Ultimo mensaje: ${lastMsg}
Accion sugerida: revisar el caso y confirmar el siguiente paso con el prospecto.`;
}
