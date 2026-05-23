"use server";

import { supaAdmin, supaServer } from "@/lib/supabase-server";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export type CourseOffering = {
  id: string;
  tenant_id: string;
  nombre: string;
  ciclo: string | null;
  fecha_inicio: string | null;
  duracion_texto: string | null;
  descripcion_corta: string | null;
  precio_total: number | null;
  moneda: string;
  cupos_totales: number;
  permite_pago_parcial: boolean;
  porcentaje_reserva: number | null;
  monto_reserva: number | null;
  reserva_expira_horas: number;
  fecha_limite_saldo: string | null;
  metodos_pago: string[];
  knowledge_scope_id: string | null;
  activo: boolean;
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
};

export type CourseProspect = {
  id: string;
  tenant_id: string;
  offering_id: string | null;
  nombre: string | null;
  telefono: string;
  estado: string;
  asesor_id: string | null;
  origen: string | null;
  canal_seguimiento: string | null;
  notas: string | null;
  saldo_pendiente: number | null;
  ultimo_mensaje_cliente: string | null;
  handoff_required: boolean;
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
  offering?: {
    id: string;
    nombre: string;
    ciclo: string | null;
    fecha_inicio: string | null;
  } | null;
};

export type CourseSeatHold = {
  id: string;
  tenant_id: string;
  offering_id: string;
  prospect_id: string;
  estado: string;
  expires_at: string | null;
  monto_reserva: number | null;
  monto_total: number | null;
  saldo_pendiente: number | null;
  metodo_pago: string | null;
  comprobante_url: string | null;
  validado_por: string | null;
  validado_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ActionResult<T = null> =
  | { ok: true; error: null; data: T }
  | { ok: false; error: string; data: null };

// ─────────────────────────────────────────────
// Guard Interno
// ─────────────────────────────────────────────

type GuardOk = { ok: true; tenantId: string; rol: string; userId: string };
type GuardFail = { ok: false; error: string };

async function guardCourseTenant(): Promise<GuardOk | GuardFail> {
  const sb = await supaServer();
  const {
    data: { user },
    error: authErr,
  } = await sb.auth.getUser();

  if (authErr || !user) return { ok: false, error: "No autenticado" };

  const { data: urow, error: uErr } = await (sb as any)
    .from("usuarios")
    .select("tenant_id, rol")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();

  if (uErr || !urow) return { ok: false, error: "Usuario no encontrado en la plataforma" };

  const rol = cleanStr(urow.rol);
  if (rol === "super_admin") {
    return { ok: false, error: "Super admin no opera en este módulo" };
  }

  const allowedRoles = new Set(["admin", "supervisor", "asesor"]);
  if (!allowedRoles.has(rol)) {
    return { ok: false, error: "Sin permisos para acceder a esta sección" };
  }

  const tenantId = cleanStr(urow.tenant_id);
  if (!tenantId) return { ok: false, error: "Sin tenant asociado" };

  // Leer empresa para validar tipo_operacion y business_vertical
  const { data: erow, error: eErr } = await (sb as any)
    .from("empresas")
    .select("tipo_operacion, business_vertical")
    .eq("id", tenantId)
    .limit(1)
    .maybeSingle();

  if (eErr || !erow) return { ok: false, error: "Información de empresa no encontrada" };

  const tipoOperacion = cleanStr(erow.tipo_operacion);
  const businessVertical = cleanStr(erow.business_vertical);

  if (tipoOperacion === "productos_fisicos") {
    return { ok: false, error: "Módulo no disponible para verticales de productos físicos" };
  }

  if (tipoOperacion !== "servicios_agendables" && tipoOperacion !== "hibrido") {
    return { ok: false, error: "Tipo de operación no compatible" };
  }

  if (businessVertical && businessVertical !== "academia_cursos") {
    return { ok: false, error: "Este módulo solo aplica para academia/cursos" };
  }

  return { ok: true, tenantId, rol, userId: user.id };
}

// ─────────────────────────────────────────────
// Helpers Internos
// ─────────────────────────────────────────────

function cleanStr(v: unknown): string {
  return String(v ?? "").trim();
}

function toPositiveInt(v: unknown): number | null {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toNonNegFloat(v: unknown): number | null {
  if (v === null || v === undefined || cleanStr(v) === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normalizePhone(v: unknown): string {
  return cleanStr(v).replace(/\s+/g, " ");
}

function normalizeMoneda(v: unknown): string {
  const m = cleanStr(v).toUpperCase();
  return m || "PEN";
}

function isValidProspectStatus(v: unknown): boolean {
  const valid = [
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
  return valid.includes(cleanStr(v).toLowerCase());
}

function normalizeProspectStatus(v: unknown): string | null {
  const s = cleanStr(v).toLowerCase();
  if (isValidProspectStatus(s)) return s;
  return null;
}

// ─────────────────────────────────────────────
// Actions — Offerings (Ofertas / Ciclos)
// ─────────────────────────────────────────────

/**
 * Devuelve todas las ofertas del tenant ordenadas según prioridades comerciales.
 */
export async function getCourseOfferingsAction(): Promise<ActionResult<CourseOffering[]>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  const db = supaAdmin() as any;
  const { data, error } = await db
    .from("course_offerings")
    .select("*")
    .eq("tenant_id", guard.tenantId)
    .order("activo", { ascending: false })
    .order("fecha_inicio", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (error) return { ok: false, error: error.message, data: null };
  return { ok: true, error: null, data: data as CourseOffering[] };
}

/**
 * Crea una nueva oferta de curso para el tenant. (Solo admin y supervisor)
 */
export async function createCourseOfferingAction(input: {
  nombre: string;
  ciclo?: string | null;
  fecha_inicio?: string | null;
  duracion_texto?: string | null;
  descripcion_corta?: string | null;
  precio_total?: number | null;
  moneda?: string | null;
  cupos_totales?: number | null;
  permite_pago_parcial?: boolean | null;
  porcentaje_reserva?: number | null;
  monto_reserva?: number | null;
  reserva_expira_horas?: number | null;
  fecha_limite_saldo?: string | null;
  metodos_pago?: string[] | null;
  knowledge_scope_id?: string | null;
}): Promise<ActionResult<CourseOffering>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  if (guard.rol !== "admin" && guard.rol !== "supervisor") {
    return { ok: false, error: "No autorizado para crear ofertas", data: null };
  }

  const nombre = cleanStr(input.nombre);
  if (!nombre) return { ok: false, error: "El nombre es requerido", data: null };
  if (nombre.length > 160) return { ok: false, error: "El nombre excede el límite de 160 caracteres", data: null };

  const precioTotal = toNonNegFloat(input.precio_total);
  if (input.precio_total !== undefined && input.precio_total !== null && precioTotal === null) {
    return { ok: false, error: "El precio total no puede ser negativo o inválido", data: null };
  }

  let cuposTotales = 0;
  if (input.cupos_totales !== undefined && input.cupos_totales !== null) {
    const rawCupos = Number(input.cupos_totales);
    if (isNaN(rawCupos) || !Number.isInteger(rawCupos) || rawCupos < 0) {
      return { ok: false, error: "Los cupos totales deben ser un entero mayor o igual a 0", data: null };
    }
    cuposTotales = rawCupos;
  } else if (input.cupos_totales === null) {
    return { ok: false, error: "Los cupos totales deben ser un entero mayor o igual a 0", data: null };
  }

  const permitePagoParcial = !!input.permite_pago_parcial;

  let porcentajeReserva: number | null = null;
  let montoReserva: number | null = null;

  if (permitePagoParcial) {
    if (input.porcentaje_reserva !== undefined && input.porcentaje_reserva !== null) {
      const pct = Number(input.porcentaje_reserva);
      if (isNaN(pct) || pct <= 0 || pct > 100) {
        return { ok: false, error: "El porcentaje de reserva debe estar entre 0 y 100", data: null };
      }
      porcentajeReserva = pct;
    }
    if (input.monto_reserva !== undefined && input.monto_reserva !== null) {
      const amt = toNonNegFloat(input.monto_reserva);
      if (amt === null) {
        return { ok: false, error: "El monto de reserva no puede ser negativo", data: null };
      }
      montoReserva = amt;
    }
  }

  const expHours = Number(input.reserva_expira_horas ?? 24);
  if (isNaN(expHours) || expHours < 1 || expHours > 720) {
    return { ok: false, error: "El plazo de reserva debe estar entre 1 y 720 horas", data: null };
  }

  const db = supaAdmin() as any;
  const row = {
    tenant_id: guard.tenantId,
    nombre,
    ciclo: cleanStr(input.ciclo) || null,
    fecha_inicio: input.fecha_inicio || null,
    duracion_texto: cleanStr(input.duracion_texto) || null,
    descripcion_corta: cleanStr(input.descripcion_corta) || null,
    precio_total: precioTotal,
    moneda: normalizeMoneda(input.moneda),
    cupos_totales: cuposTotales,
    permite_pago_parcial: permitePagoParcial,
    porcentaje_reserva: porcentajeReserva,
    monto_reserva: montoReserva,
    reserva_expira_horas: expHours,
    fecha_limite_saldo: input.fecha_limite_saldo || null,
    metodos_pago: Array.isArray(input.metodos_pago) ? input.metodos_pago.map(cleanStr) : [],
    knowledge_scope_id: input.knowledge_scope_id || null,
    activo: true,
  };

  const { data, error } = await db
    .from("course_offerings")
    .insert(row)
    .select("*")
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? "Error al guardar la oferta", data: null };
  }
  return { ok: true, error: null, data: data as CourseOffering };
}

/**
 * Modifica los datos de una oferta de curso. (Solo admin y supervisor)
 */
export async function updateCourseOfferingAction(
  offeringId: string,
  input: {
    nombre?: string;
    ciclo?: string | null;
    fecha_inicio?: string | null;
    duracion_texto?: string | null;
    descripcion_corta?: string | null;
    precio_total?: number | null;
    moneda?: string | null;
    cupos_totales?: number | null;
    permite_pago_parcial?: boolean | null;
    porcentaje_reserva?: number | null;
    monto_reserva?: number | null;
    reserva_expira_horas?: number | null;
    fecha_limite_saldo?: string | null;
    metodos_pago?: string[] | null;
    knowledge_scope_id?: string | null;
  }
): Promise<ActionResult<CourseOffering>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  if (guard.rol !== "admin" && guard.rol !== "supervisor") {
    return { ok: false, error: "No autorizado para modificar ofertas", data: null };
  }

  const id = cleanStr(offeringId);
  if (!id) return { ok: false, error: "ID de oferta no válido", data: null };

  const db = supaAdmin() as any;

  // Validar ownership
  const { data: existing, error: findErr } = await db
    .from("course_offerings")
    .select("id, tenant_id, permite_pago_parcial")
    .eq("id", id)
    .eq("tenant_id", guard.tenantId)
    .limit(1)
    .maybeSingle();

  if (findErr) return { ok: false, error: findErr.message, data: null };
  if (!existing) return { ok: false, error: "Oferta no encontrada o sin acceso", data: null };

  const updates: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  if (input.nombre !== undefined) {
    const nombre = cleanStr(input.nombre);
    if (!nombre) return { ok: false, error: "El nombre es requerido", data: null };
    if (nombre.length > 160) return { ok: false, error: "El nombre excede el límite de 160 caracteres", data: null };
    updates.nombre = nombre;
  }

  if (input.ciclo !== undefined) updates.ciclo = cleanStr(input.ciclo) || null;
  if (input.fecha_inicio !== undefined) updates.fecha_inicio = input.fecha_inicio || null;
  if (input.duracion_texto !== undefined) updates.duracion_texto = cleanStr(input.duracion_texto) || null;
  if (input.descripcion_corta !== undefined) updates.descripcion_corta = cleanStr(input.descripcion_corta) || null;

  if (input.precio_total !== undefined) {
    const precioTotal = toNonNegFloat(input.precio_total);
    if (input.precio_total !== null && precioTotal === null) {
      return { ok: false, error: "El precio total no puede ser negativo o inválido", data: null };
    }
    updates.precio_total = precioTotal;
  }

  if (input.moneda !== undefined) updates.moneda = normalizeMoneda(input.moneda);

  if (input.cupos_totales !== undefined) {
    if (input.cupos_totales === null) {
      return { ok: false, error: "Los cupos totales deben ser un entero mayor o igual a 0", data: null };
    }
    const rawCupos = Number(input.cupos_totales);
    if (isNaN(rawCupos) || !Number.isInteger(rawCupos) || rawCupos < 0) {
      return { ok: false, error: "Los cupos totales deben ser un entero mayor o igual a 0", data: null };
    }
    updates.cupos_totales = rawCupos;
  }

  if (input.permite_pago_parcial !== undefined || input.porcentaje_reserva !== undefined || input.monto_reserva !== undefined) {
    const permitePagoParcial = input.permite_pago_parcial !== undefined ? !!input.permite_pago_parcial : existing.permite_pago_parcial;
    updates.permite_pago_parcial = permitePagoParcial;

    if (permitePagoParcial) {
      if (input.porcentaje_reserva !== undefined) {
        if (input.porcentaje_reserva !== null) {
          const pct = Number(input.porcentaje_reserva);
          if (isNaN(pct) || pct <= 0 || pct > 100) {
            return { ok: false, error: "El porcentaje de reserva debe estar entre 0 y 100", data: null };
          }
          updates.porcentaje_reserva = pct;
        } else {
          updates.porcentaje_reserva = null;
        }
      }
      if (input.monto_reserva !== undefined) {
        if (input.monto_reserva !== null) {
          const amt = toNonNegFloat(input.monto_reserva);
          if (amt === null) {
            return { ok: false, error: "El monto de reserva no puede ser negativo", data: null };
          }
          updates.monto_reserva = amt;
        } else {
          updates.monto_reserva = null;
        }
      }
    } else {
      updates.porcentaje_reserva = null;
      updates.monto_reserva = null;
    }
  }

  if (input.reserva_expira_horas !== undefined) {
    const expHours = Number(input.reserva_expira_horas ?? 24);
    if (isNaN(expHours) || expHours < 1 || expHours > 720) {
      return { ok: false, error: "El plazo de reserva debe estar entre 1 y 720 horas", data: null };
    }
    updates.reserva_expira_horas = expHours;
  }

  if (input.fecha_limite_saldo !== undefined) updates.fecha_limite_saldo = input.fecha_limite_saldo || null;
  if (input.metodos_pago !== undefined) {
    updates.metodos_pago = Array.isArray(input.metodos_pago) ? input.metodos_pago.map(cleanStr) : [];
  }
  if (input.knowledge_scope_id !== undefined) updates.knowledge_scope_id = input.knowledge_scope_id || null;

  const { data, error } = await db
    .from("course_offerings")
    .update(updates)
    .eq("id", id)
    .eq("tenant_id", guard.tenantId)
    .select("*")
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? "Error al actualizar la oferta", data: null };
  }
  return { ok: true, error: null, data: data as CourseOffering };
}

/**
 * Activa o desactiva una oferta. (Solo admin y supervisor)
 */
export async function toggleCourseOfferingAction(
  offeringId: string,
  activo: boolean
): Promise<ActionResult<null>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  if (guard.rol !== "admin" && guard.rol !== "supervisor") {
    return { ok: false, error: "No autorizado para modificar ofertas", data: null };
  }

  const id = cleanStr(offeringId);
  if (!id) return { ok: false, error: "ID de oferta no válido", data: null };

  const db = supaAdmin() as any;

  const { error } = await db
    .from("course_offerings")
    .update({ activo, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("tenant_id", guard.tenantId);

  if (error) return { ok: false, error: error.message, data: null };
  return { ok: true, error: null, data: null };
}

// ─────────────────────────────────────────────
// Actions — Prospects (Prospectos / Leads)
// ─────────────────────────────────────────────

/**
 * Devuelve prospectos del tenant con filtros opcionales.
 */
export async function getCourseProspectsAction(filters?: {
  offeringId?: string;
  estado?: string;
  search?: string;
}): Promise<ActionResult<CourseProspect[]>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  if (filters?.estado !== undefined && filters?.estado !== null) {
    if (!isValidProspectStatus(filters.estado)) {
      return { ok: false, error: "Estado de prospecto no válido", data: null };
    }
  }

  const db = supaAdmin() as any;

  // Query con relación simple a course_offerings
  let query = db
    .from("course_prospects")
    .select("*, offering:course_offerings(id, nombre, ciclo, fecha_inicio)")
    .eq("tenant_id", guard.tenantId);

  if (filters?.offeringId) {
    query = query.eq("offering_id", filters.offeringId);
  }

  if (filters?.estado) {
    query = query.eq("estado", normalizeProspectStatus(filters.estado));
  }

  if (filters?.search) {
    const term = `%${cleanStr(filters.search)}%`;
    query = query.or(`nombre.ilike.${term},telefono.ilike.${term},notas.ilike.${term}`);
  }

  query = query.order("created_at", { ascending: false });

  const { data, error } = await query;

  if (error) {
    // Fallback simple si la relación da problemas por falta de tipos generados
    let fallbackQuery = db
      .from("course_prospects")
      .select("*")
      .eq("tenant_id", guard.tenantId);

    if (filters?.offeringId) {
      fallbackQuery = fallbackQuery.eq("offering_id", filters.offeringId);
    }

    if (filters?.estado) {
      fallbackQuery = fallbackQuery.eq("estado", normalizeProspectStatus(filters.estado));
    }

    if (filters?.search) {
      const term = `%${cleanStr(filters.search)}%`;
      fallbackQuery = fallbackQuery.or(`nombre.ilike.${term},telefono.ilike.${term},notas.ilike.${term}`);
    }

    const { data: fbData, error: fbError } = await fallbackQuery.order("created_at", { ascending: false });
    if (fbError) return { ok: false, error: fbError.message, data: null };
    return { ok: true, error: null, data: fbData as CourseProspect[] };
  }

  return { ok: true, error: null, data: data as CourseProspect[] };
}

/**
 * Registra un nuevo prospecto / lead comercial.
 */
export async function createCourseProspectAction(input: {
  offering_id?: string | null;
  nombre?: string | null;
  telefono: string;
  estado?: string | null;
  asesor_id?: string | null;
  origen?: string | null;
  canal_seguimiento?: string | null;
  notas?: string | null;
  ultimo_mensaje_cliente?: string | null;
}): Promise<ActionResult<CourseProspect>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  const telefono = normalizePhone(input.telefono);
  if (!telefono) return { ok: false, error: "El teléfono es requerido", data: null };

  const db = supaAdmin() as any;

  let offeringId: string | null = null;
  if (input.offering_id) {
    const offId = cleanStr(input.offering_id);
    const { data: offering, error: offErr } = await db
      .from("course_offerings")
      .select("id")
      .eq("id", offId)
      .eq("tenant_id", guard.tenantId)
      .limit(1)
      .maybeSingle();

    if (offErr) return { ok: false, error: offErr.message, data: null };
    if (!offering) return { ok: false, error: "La oferta seleccionada no existe o no pertenece a este tenant", data: null };
    offeringId = offId;
  }

  if (input.estado !== undefined && input.estado !== null) {
    if (!isValidProspectStatus(input.estado)) {
      return { ok: false, error: "Estado de prospecto no válido", data: null };
    }
  }

  const estado = normalizeProspectStatus(input.estado) || "interesado";

  const row = {
    tenant_id: guard.tenantId,
    offering_id: offeringId,
    nombre: cleanStr(input.nombre) || null,
    telefono,
    estado,
    asesor_id: input.asesor_id || null,
    origen: cleanStr(input.origen) || "manual",
    canal_seguimiento: cleanStr(input.canal_seguimiento) || null,
    notas: cleanStr(input.notas) || null,
    ultimo_mensaje_cliente: cleanStr(input.ultimo_mensaje_cliente) || null,
    handoff_required: false,
  };

  const { data, error } = await db
    .from("course_prospects")
    .insert(row)
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "Este prospecto ya existe para esta oferta", data: null };
    }
    return { ok: false, error: error.message, data: null };
  }

  return { ok: true, error: null, data: data as CourseProspect };
}

/**
 * Actualiza los datos de un prospecto comercial.
 */
export async function updateCourseProspectAction(
  prospectId: string,
  input: {
    nombre?: string | null;
    telefono?: string;
    estado?: string;
    asesor_id?: string | null;
    canal_seguimiento?: string | null;
    notas?: string | null;
    ultimo_mensaje_cliente?: string | null;
    handoff_required?: boolean;
    saldo_pendiente?: number | null;
  }
): Promise<ActionResult<CourseProspect>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  const id = cleanStr(prospectId);
  if (!id) return { ok: false, error: "ID de prospecto no válido", data: null };

  const db = supaAdmin() as any;

  // Validar ownership
  const { data: existing, error: ownErr } = await db
    .from("course_prospects")
    .select("id")
    .eq("id", id)
    .eq("tenant_id", guard.tenantId)
    .limit(1)
    .maybeSingle();

  if (ownErr) return { ok: false, error: ownErr.message, data: null };
  if (!existing) return { ok: false, error: "Prospecto no encontrado o sin acceso", data: null };

  const updates: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  if (input.nombre !== undefined) updates.nombre = cleanStr(input.nombre) || null;
  if (input.telefono !== undefined) {
    const tel = normalizePhone(input.telefono);
    if (!tel) return { ok: false, error: "El teléfono es requerido", data: null };
    updates.telefono = tel;
  }
  if (input.estado !== undefined) {
    if (!isValidProspectStatus(input.estado)) {
      return { ok: false, error: "Estado de prospecto no válido", data: null };
    }
    updates.estado = normalizeProspectStatus(input.estado);
  }
  if (input.asesor_id !== undefined) updates.asesor_id = input.asesor_id || null;
  if (input.canal_seguimiento !== undefined) updates.canal_seguimiento = cleanStr(input.canal_seguimiento) || null;
  if (input.notas !== undefined) updates.notas = cleanStr(input.notas) || null;
  if (input.ultimo_mensaje_cliente !== undefined) updates.ultimo_mensaje_cliente = cleanStr(input.ultimo_mensaje_cliente) || null;
  if (input.handoff_required !== undefined) updates.handoff_required = !!input.handoff_required;

  if (input.saldo_pendiente !== undefined) {
    const bal = toNonNegFloat(input.saldo_pendiente);
    if (input.saldo_pendiente !== null && bal === null) {
      return { ok: false, error: "El saldo pendiente no puede ser negativo", data: null };
    }
    updates.saldo_pendiente = bal;
  }

  const { data, error } = await db
    .from("course_prospects")
    .update(updates)
    .eq("id", id)
    .eq("tenant_id", guard.tenantId)
    .select("*")
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? "Error al actualizar prospecto", data: null };
  }

  return { ok: true, error: null, data: data as CourseProspect };
}

// ─────────────────────────────────────────────
// Actions — Holds / Vacantes Temporales
// ─────────────────────────────────────────────

/**
 * Separa una vacante temporal para un prospecto ejecutando el RPC seguro.
 */
export async function createCourseSeatHoldAction(input: {
  offeringId: string;
  prospectId: string;
}): Promise<ActionResult<any>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  const offeringId = cleanStr(input.offeringId);
  const prospectId = cleanStr(input.prospectId);

  if (!offeringId || !prospectId) {
    return { ok: false, error: "ID de oferta e ID de prospecto son requeridos", data: null };
  }

  const db = supaAdmin() as any;

  const { data, error } = await db.rpc("create_course_seat_hold", {
    p_tenant_id: guard.tenantId,
    p_offering_id: offeringId,
    p_prospect_id: prospectId,
  });

  if (error) return { ok: false, error: error.message, data: null };

  const status = cleanStr(data?.status);

  if (status === "created" || status === "duplicate") {
    return { ok: true, error: null, data };
  }

  const errorMessages: Record<string, string> = {
    no_capacity: "No hay vacantes disponibles para esta oferta",
    capacity_not_configured: "La oferta no tiene cupos configurados",
    offering_not_found: "Oferta no encontrada",
    prospect_not_found: "Prospecto no encontrado",
    forbidden: "Sin permisos para operar este tenant",
  };

  const errorMsg = errorMessages[status] || `Error al separar vacante (${status})`;
  return { ok: false, error: errorMsg, data: null };
}

/**
 * Marca un prospecto como comprobante_recibido y asocia la url de la imagen al hold temporal activo.
 */
export async function markCourseProspectProofReceivedAction(input: {
  prospectId: string;
  holdId?: string | null;
  comprobanteUrl?: string | null;
  metodoPago?: string | null;
  ultimoMensajeCliente?: string | null;
}): Promise<ActionResult<null>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  const prospectId = cleanStr(input.prospectId);
  if (!prospectId) return { ok: false, error: "ID de prospecto es requerido", data: null };

  const db = supaAdmin() as any;

  // Validar ownership del prospecto
  const { data: prospect, error: pErr } = await db
    .from("course_prospects")
    .select("id")
    .eq("id", prospectId)
    .eq("tenant_id", guard.tenantId)
    .limit(1)
    .maybeSingle();

  if (pErr) return { ok: false, error: pErr.message, data: null };
  if (!prospect) return { ok: false, error: "Prospecto no encontrado o sin acceso", data: null };

  let holdId: string | null = null;

  if (input.holdId !== undefined && input.holdId !== null && cleanStr(input.holdId) !== "") {
    const targetHoldId = cleanStr(input.holdId);
    const { data: hold, error: hErr } = await db
      .from("course_seat_holds")
      .select("id")
      .eq("id", targetHoldId)
      .eq("tenant_id", guard.tenantId)
      .eq("prospect_id", prospectId)
      .limit(1)
      .maybeSingle();

    if (hErr) return { ok: false, error: hErr.message, data: null };
    if (!hold) return { ok: false, error: "Reserva no encontrada o no pertenece a este prospecto", data: null };
    holdId = targetHoldId;
  } else {
    // Si no se provee holdId, buscar el hold activo más reciente (temporal, comprobante_recibido o en_revision)
    const { data: hold, error: hErr } = await db
      .from("course_seat_holds")
      .select("id")
      .eq("tenant_id", guard.tenantId)
      .eq("prospect_id", prospectId)
      .in("estado", ["temporal", "comprobante_recibido", "en_revision"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (hErr) return { ok: false, error: hErr.message, data: null };
    if (hold) {
      holdId = String(hold.id);
    }
  }

  // Actualizar prospecto
  const prospectUpdates: Record<string, any> = {
    estado: "comprobante_recibido",
    handoff_required: true,
    updated_at: new Date().toISOString(),
  };
  if (input.ultimoMensajeCliente !== undefined && input.ultimoMensajeCliente !== null) {
    prospectUpdates.ultimo_mensaje_cliente = cleanStr(input.ultimoMensajeCliente);
  }

  const { error: upErr } = await db
    .from("course_prospects")
    .update(prospectUpdates)
    .eq("id", prospectId)
    .eq("tenant_id", guard.tenantId);

  if (upErr) return { ok: false, error: upErr.message, data: null };

  // Actualizar hold
  if (holdId) {
    const holdUpdates: Record<string, any> = {
      estado: "comprobante_recibido",
      updated_at: new Date().toISOString(),
    };
    if (input.comprobanteUrl !== undefined && input.comprobanteUrl !== null) {
      holdUpdates.comprobante_url = cleanStr(input.comprobanteUrl);
    }
    if (input.metodoPago !== undefined && input.metodoPago !== null) {
      holdUpdates.metodo_pago = cleanStr(input.metodoPago);
    }

    const { error: uhErr } = await db
      .from("course_seat_holds")
      .update(holdUpdates)
      .eq("id", holdId)
      .eq("tenant_id", guard.tenantId)
      .eq("prospect_id", prospectId);

    if (uhErr) return { ok: false, error: uhErr.message, data: null };
  }

  return { ok: true, error: null, data: null };
}

/**
 * Permite validar, rechazar, cancelar o vencer un hold. Modifica el estado del prospecto relacionado en consecuencia.
 */
export async function updateCourseSeatHoldStatusAction(input: {
  holdId: string;
  estado: string;
}): Promise<ActionResult<null>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  if (guard.rol !== "admin" && guard.rol !== "supervisor") {
    return { ok: false, error: "No autorizado para cambiar el estado de la reserva", data: null };
  }

  const holdId = cleanStr(input.holdId);
  const rawEstado = cleanStr(input.estado);
  if (!holdId || !rawEstado) {
    return { ok: false, error: "ID de reserva y estado son requeridos", data: null };
  }

  const validHoldStatuses = [
    "temporal",
    "comprobante_recibido",
    "en_revision",
    "validada",
    "vencida",
    "cancelada",
    "rechazada"
  ];
  if (!validHoldStatuses.includes(rawEstado)) {
    return { ok: false, error: `Estado de reserva no válido (${rawEstado})`, data: null };
  }

  const db = supaAdmin() as any;

  // Validar hold pertenece al tenant y obtener el prospect_id
  const { data: hold, error: hErr } = await db
    .from("course_seat_holds")
    .select("id, prospect_id")
    .eq("id", holdId)
    .eq("tenant_id", guard.tenantId)
    .limit(1)
    .maybeSingle();

  if (hErr) return { ok: false, error: hErr.message, data: null };
  if (!hold) return { ok: false, error: "Reserva no encontrada o sin acceso", data: null };

  const updates: Record<string, any> = {
    estado: rawEstado,
    updated_at: new Date().toISOString(),
  };

  if (rawEstado === "validada") {
    updates.validado_por = guard.userId;
    updates.validado_at = new Date().toISOString();
  }

  const { error: uhErr } = await db
    .from("course_seat_holds")
    .update(updates)
    .eq("id", holdId)
    .eq("tenant_id", guard.tenantId);

  if (uhErr) return { ok: false, error: uhErr.message, data: null };

  // Actualizar el estado del prospecto según la resolución comercial de la reserva
  let prospectEstado: string | null = null;
  let handoffRequired = false;

  if (rawEstado === "validada") {
    prospectEstado = "vacante_confirmada";
    handoffRequired = true;
  } else if (rawEstado === "rechazada" || rawEstado === "cancelada") {
    prospectEstado = "seguimiento_pendiente";
    handoffRequired = false;
  } else if (rawEstado === "vencida") {
    prospectEstado = "vencido";
    handoffRequired = false;
  }

  if (prospectEstado) {
    const { error: upErr } = await db
      .from("course_prospects")
      .update({
        estado: prospectEstado,
        handoff_required: handoffRequired,
        updated_at: new Date().toISOString(),
      })
      .eq("id", hold.prospect_id)
      .eq("tenant_id", guard.tenantId);

    if (upErr) return { ok: false, error: upErr.message, data: null };
  }

  return { ok: true, error: null, data: null };
}

/**
 * Devuelve el historial de holds asociados a un prospecto.
 */
export async function getCourseSeatHoldsForProspectAction(
  prospectId: string
): Promise<ActionResult<CourseSeatHold[]>> {
  const guard = await guardCourseTenant();
  if (!guard.ok) return { ok: false, error: guard.error, data: null };

  const pid = cleanStr(prospectId);
  if (!pid) return { ok: false, error: "ID de prospecto no válido", data: null };

  const db = supaAdmin() as any;

  // Validar prospecto pertenece al tenant
  const { data: prospect, error: pErr } = await db
    .from("course_prospects")
    .select("id")
    .eq("id", pid)
    .eq("tenant_id", guard.tenantId)
    .limit(1)
    .maybeSingle();

  if (pErr) return { ok: false, error: pErr.message, data: null };
  if (!prospect) return { ok: false, error: "Prospecto no encontrado o sin acceso", data: null };

  const { data, error } = await db
    .from("course_seat_holds")
    .select("*")
    .eq("prospect_id", pid)
    .eq("tenant_id", guard.tenantId)
    .order("created_at", { ascending: false });

  if (error) return { ok: false, error: error.message, data: null };
  return { ok: true, error: null, data: data as CourseSeatHold[] };
}
