import { describe, expect, test } from "vitest";
import {
  normalizeCourseProspectStatus,
  shouldHandoffCourseProspect,
  getCourseYashiModeForProspect,
  canYashiSellCourseVacancy,
  calculateCourseReservationPayment,
  hasCourseVacancySeparationIntent,
  hasCoursePaymentProofIntent,
  buildCourseHandoffContext
} from "./course-vacancy-sales-flow";

describe("course-vacancy-sales-flow", () => {
  // Test 1: interesado y seguimiento_pendiente permiten vender.
  test("1. interesado y seguimiento_pendiente permiten vender", () => {
    expect(canYashiSellCourseVacancy("interesado")).toBe(true);
    expect(canYashiSellCourseVacancy("seguimiento_pendiente")).toBe(true);
    expect(canYashiSellCourseVacancy("SEGUIMIENTO PENDIENTE")).toBe(true); // normalizado tolerante
    expect(getCourseYashiModeForProspect("interesado")).toBe("seller");
    expect(getCourseYashiModeForProspect("seguimiento_pendiente")).toBe("seller");
  });

  // Test 2: vacante_temporal y pago_pendiente devuelven payment_reminder.
  test("2. vacante_temporal y pago_pendiente devuelven payment_reminder", () => {
    expect(getCourseYashiModeForProspect("vacante_temporal")).toBe("payment_reminder");
    expect(getCourseYashiModeForProspect("pago_pendiente")).toBe("payment_reminder");
    expect(canYashiSellCourseVacancy("vacante_temporal")).toBe(false);
  });

  // Test 3: comprobante_recibido, pago_en_revision, vacante_confirmada, pago_completo y confirmado obligan handoff.
  test("3. comprobante_recibido, pago_en_revision, vacante_confirmada, pago_completo y confirmado obligan handoff", () => {
    const statuses = [
      "comprobante_recibido",
      "pago_en_revision",
      "vacante_confirmada",
      "pago_completo",
      "confirmado"
    ];
    for (const status of statuses) {
      expect(shouldHandoffCourseProspect(status)).toBe(true);
      expect(getCourseYashiModeForProspect(status)).toBe("receptionist_handoff");
      expect(canYashiSellCourseVacancy(status)).toBe(false);
    }
  });

  // Test 4: vencido devuelve reactivation.
  test("4. vencido devuelve reactivation", () => {
    expect(getCourseYashiModeForProspect("vencido")).toBe("reactivation");
    expect(canYashiSellCourseVacancy("vencido")).toBe(false);
  });

  // Test 5: desistio devuelve do_not_insist.
  test("5. desistio devuelve do_not_insist", () => {
    expect(getCourseYashiModeForProspect("desistio")).toBe("do_not_insist");
    expect(canYashiSellCourseVacancy("desistio")).toBe(false);
  });

  // Test 6: precioTotal 400 + porcentajeReserva 40 devuelve 160 y 240.
  test("6. precioTotal 400 + porcentajeReserva 40 devuelve 160 y 240", () => {
    const result = calculateCourseReservationPayment({
      precioTotal: 400,
      permitePagoParcial: true,
      porcentajeReserva: 40
    });
    expect(result.montoReserva).toBe(160);
    expect(result.saldoPendiente).toBe(240);
    expect(result.requierePagoCompleto).toBe(false);
  });

  // Test 7: montoReserva fijo tiene prioridad sobre porcentaje.
  test("7. montoReserva fijo tiene prioridad sobre porcentaje", () => {
    const result = calculateCourseReservationPayment({
      precioTotal: 400,
      permitePagoParcial: true,
      montoReserva: 150,
      porcentajeReserva: 40 // Debe ignorar este 40% (160)
    });
    expect(result.montoReserva).toBe(150);
    expect(result.saldoPendiente).toBe(250);
    expect(result.requierePagoCompleto).toBe(false);
  });

  // Test 8: pago completo sin parcial devuelve montoReserva 400, saldo 0.
  test("8. pago completo sin parcial devuelve montoReserva 400, saldo 0", () => {
    const result = calculateCourseReservationPayment({
      precioTotal: 400,
      permitePagoParcial: false
    });
    expect(result.montoReserva).toBe(400);
    expect(result.saldoPendiente).toBe(0);
    expect(result.requierePagoCompleto).toBe(true);
  });

  // Test 8.1: montoReserva fijo no puede superar precioTotal.
  test("8.1. montoReserva fijo no puede superar precioTotal", () => {
    const result = calculateCourseReservationPayment({
      precioTotal: 400,
      permitePagoParcial: true,
      montoReserva: 500
    });
    expect(result.montoReserva).toBe(400);
    expect(result.saldoPendiente).toBe(0);
    expect(result.requierePagoCompleto).toBe(true);
  });

  // Test 8.2: porcentajeReserva mayor a 100 no genera montoReserva mayor a precioTotal.
  test("8.2. porcentajeReserva mayor a 100 no genera montoReserva mayor a precioTotal", () => {
    const result = calculateCourseReservationPayment({
      precioTotal: 400,
      permitePagoParcial: true,
      porcentajeReserva: 150
    });
    expect(result.montoReserva).toBe(400);
    expect(result.saldoPendiente).toBe(0);
    expect(result.requierePagoCompleto).toBe(true);
  });

  // Test 9: detecta intención de separar vacante.
  test("9. detecta intención de separar vacante", () => {
    expect(hasCourseVacancySeparationIntent("Quiero separar mi vacante por favor")).toBe(true);
    expect(hasCourseVacancySeparationIntent("separar cupo ya")).toBe(true);
    expect(hasCourseVacancySeparationIntent("me quiero matricular al curso de ingles")).toBe(true);
    expect(hasCourseVacancySeparationIntent("deseo reservar vacante")).toBe(true);
    expect(hasCourseVacancySeparationIntent("hola, buenos dias")).toBe(false);
  });

  // Test 10: detecta intención de comprobante/pago.
  test("10. detecta intención de comprobante/pago", () => {
    expect(hasCoursePaymentProofIntent("ya pagué")).toBe(true);
    expect(hasCoursePaymentProofIntent("te envío el comprobante")).toBe(true);
    expect(hasCoursePaymentProofIntent("aquí está mi yape")).toBe(true);
    expect(hasCoursePaymentProofIntent("pago realizado")).toBe(true);
    expect(hasCoursePaymentProofIntent("hola adjunto el voucher", 1)).toBe(true);
  });

  // Test 11: no trata cualquier imagen como comprobante si el texto no habla de pago.
  test("11. no trata cualquier imagen como comprobante si el texto no habla de pago", () => {
    // Si mediaCount > 0 pero el texto es casual o irrelevante
    expect(hasCoursePaymentProofIntent("mira esta foto del temario", 1)).toBe(false);
    expect(hasCoursePaymentProofIntent("hola esta es mi foto de perfil", 2)).toBe(false);
  });

  // Test 12: buildCourseHandoffContext incluye oferta, estado, monto pagado, saldo y último mensaje.
  test("12. buildCourseHandoffContext incluye oferta, estado, monto pagado, saldo y último mensaje", () => {
    const context = buildCourseHandoffContext({
      prospectName: "Maria Perez",
      phone: "+51999999999",
      offeringName: "Grupo San Marcos",
      cycle: "Julio 2026",
      status: "vacante_confirmada",
      paidAmount: 160,
      pendingBalance: 240,
      expiresAt: "2026-05-24T12:00:00Z",
      proofUrl: "https://storage.yachai.com/comprobante.jpg",
      lastCustomerMessage: "Hola, ya pague, que falta?"
    });

    expect(context).toContain("Maria Perez");
    expect(context).toContain("+51999999999");
    expect(context).toContain("Grupo San Marcos - Julio 2026");
    expect(context).toContain("vacante_confirmada");
    expect(context).toContain("S/ 160");
    expect(context).toContain("S/ 240");
    expect(context).toContain("2026-05-24T12:00:00Z");
    expect(context).toContain("https://storage.yachai.com/comprobante.jpg");
    expect(context).toContain('"Hola, ya pague, que falta?"');
  });

  // Tests de normalización de estados
  test("Normalización de estados", () => {
    expect(normalizeCourseProspectStatus("Pago En Revisión")).toBe("pago_en_revision");
    expect(normalizeCourseProspectStatus("  desistió ")).toBe("desistio");
    expect(normalizeCourseProspectStatus("Vacante-Temporal")).toBe("vacante_temporal");
    expect(normalizeCourseProspectStatus("desconocido")).toBeNull();
  });
});
