"use server";

import { supaServer } from "@/lib/supabase-server";
import { getPostCampaignSignals } from "@/lib/marketing/post-campaign-signals";
import type {
  PostCampaignSignalRow,
  PostCampaignSignalsSummary,
} from "@/lib/marketing/post-campaign-signals";

const POST_CAMPAIGN_ALLOWED_ROLES = [
  "admin",
  "supervisor",
  "super_admin",
] as const;

export async function getPostCampaignSignalsAction(): Promise<{
  ok: boolean;
  error?: string;
  summary?: PostCampaignSignalsSummary;
  rows?: PostCampaignSignalRow[];
}> {
  const sb = await supaServer();

  const {
    data: { user },
    error: authError,
  } = await sb.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      error: "No autenticado.",
    };
  }

  const { data: currentUser, error: userError } = await sb
    .from("usuarios")
    .select("tenant_id, rol")
    .eq("user_id", user.id)
    .maybeSingle();

  if (userError || !currentUser) {
    return {
      ok: false,
      error: "No se pudo validar el usuario.",
    };
  }

  const role = String((currentUser as any).rol || "").toLowerCase();

  if (!POST_CAMPAIGN_ALLOWED_ROLES.includes(role as any)) {
    return {
      ok: false,
      error: "No tienes permisos para ver Post-campaña.",
    };
  }

  const includeAllTenants = role === "super_admin";

  const tenantId = (currentUser as any).tenant_id
    ? String((currentUser as any).tenant_id)
    : null;

  if (!includeAllTenants && !tenantId) {
    return {
      ok: false,
      error: "No se encontró empresa asociada al usuario.",
    };
  }

  try {
    const result = await getPostCampaignSignals(sb, {
      tenantId,
      includeAllTenants,
      limit: 120,
      daysBack: 30,
    });

    return {
      ok: true,
      summary: result.summary,
      rows: result.rows,
    };
  } catch (error: any) {
    console.error("[POST_CAMPAIGN_SIGNALS] Error:", error);

    return {
      ok: false,
      error: error?.message || "No se pudieron cargar señales post-campaña.",
    };
  }
}
export async function markPostCampaignSignalAttendedAction(
  signalId: string
): Promise<{
  ok: boolean;
  error?: string;
  updatedCount?: number;
}> {
  const sb = await supaServer();

  const {
    data: { user },
    error: authError,
  } = await sb.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      error: "No autenticado.",
    };
  }

  const { data: currentUser, error: userError } = await sb
    .from("usuarios")
    .select("tenant_id, rol")
    .eq("user_id", user.id)
    .maybeSingle();

  if (userError || !currentUser) {
    return {
      ok: false,
      error: "No se pudo validar el usuario.",
    };
  }

  const role = String((currentUser as any).rol || "").toLowerCase();

  if (!POST_CAMPAIGN_ALLOWED_ROLES.includes(role as any)) {
    return {
      ok: false,
      error: "No tienes permisos para marcar señales post-campaña.",
    };
  }

  const cleanSignalId = String(signalId || "").trim();

  if (!cleanSignalId) {
    return {
      ok: false,
      error: "Señal inválida.",
    };
  }

  const includeAllTenants = role === "super_admin";

  const tenantId = (currentUser as any).tenant_id
    ? String((currentUser as any).tenant_id)
    : null;

  if (!includeAllTenants && !tenantId) {
    return {
      ok: false,
      error: "No se encontró empresa asociada al usuario.",
    };
  }

  try {
    const { data: signal, error: signalError } = await sb
      .from("commerce_brain_campaign_events" as any)
      .select(
        `
        id,
        tenant_id,
        campana_id,
        contacto_id,
        cliente_id,
        ticket_id
      `
      )
      .eq("id", cleanSignalId)
      .maybeSingle();

    if (signalError) {
      return {
        ok: false,
        error: signalError.message,
      };
    }

    if (!signal) {
      return {
        ok: false,
        error: "La señal no existe.",
      };
    }

    const signalTenantId = String((signal as any).tenant_id || "");

    if (!includeAllTenants && signalTenantId !== tenantId) {
      return {
        ok: false,
        error: "No tienes permisos para actualizar esta señal.",
      };
    }

    const nowIso = new Date().toISOString();

    let updateQuery = sb
      .from("commerce_brain_campaign_events" as any)
      .update({
        status: "attended",
        attended_at: nowIso,
        attended_by: user.id,
        action_taken: "marked_attended",
        updated_at: nowIso,
      })
      .eq("tenant_id", signalTenantId)
      .eq("campana_id", String((signal as any).campana_id))
      .neq("status", "attended");

    if ((signal as any).contacto_id) {
      updateQuery = updateQuery.eq(
        "contacto_id",
        String((signal as any).contacto_id)
      );
    } else if ((signal as any).cliente_id) {
      updateQuery = updateQuery.eq(
        "cliente_id",
        String((signal as any).cliente_id)
      );
    } else if ((signal as any).ticket_id) {
      updateQuery = updateQuery.eq(
        "ticket_id",
        String((signal as any).ticket_id)
      );
    } else {
      updateQuery = updateQuery.eq("id", cleanSignalId);
    }

    const { data: updatedRows, error: updateError } =
      await updateQuery.select("id");

    if (updateError) {
      return {
        ok: false,
        error: updateError.message,
      };
    }

    const updatedCount = Array.isArray(updatedRows) ? updatedRows.length : 0;

    if (updatedCount === 0) {
      return {
        ok: false,
        error: "La señal ya fue atendida o no existe.",
      };
    }

    return {
      ok: true,
      updatedCount,
    };
  } catch (error: any) {
    console.error("[POST_CAMPAIGN_ATTENDED] Error:", error);

    return {
      ok: false,
      error: error?.message || "No se pudo marcar la señal como atendida.",
    };
  }
}

export async function assignPostCampaignSignalAction(
  signalId: string,
  assigneeId: string,
  mode: "self" | "user" = "user"
): Promise<{
  ok: boolean;
  error?: string;
  ticketId?: string;
  updatedCount?: number;
}> {
  const sb = await supaServer();

  const {
    data: { user },
    error: authError,
  } = await sb.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: "No autenticado." };
  }

  const { data: currentUser, error: userError } = await sb
    .from("usuarios")
    .select("tenant_id, rol")
    .eq("user_id", user.id)
    .maybeSingle();

  if (userError || !currentUser) {
    return { ok: false, error: "No se pudo validar el usuario." };
  }

  const role = String((currentUser as any).rol || "").toLowerCase();

  if (!POST_CAMPAIGN_ALLOWED_ROLES.includes(role as any)) {
    return { ok: false, error: "No tienes permisos para asignar señales post-campaña." };
  }

  const cleanSignalId = String(signalId || "").trim();
  const cleanAssigneeId = String(assigneeId || "").trim();

  if (!cleanSignalId) return { ok: false, error: "Señal inválida." };
  if (!cleanAssigneeId) return { ok: false, error: "Usuario destino inválido." };

  const includeAllTenants = role === "super_admin";

  const tenantId = (currentUser as any).tenant_id
    ? String((currentUser as any).tenant_id)
    : null;

  if (!includeAllTenants && !tenantId) {
    return { ok: false, error: "No se encontró empresa asociada al usuario." };
  }

  try {
    const { data: signal, error: signalError } = await sb
      .from("commerce_brain_campaign_events" as any)
      .select("id, tenant_id, campana_id, contacto_id, cliente_id, ticket_id")
      .eq("id", cleanSignalId)
      .maybeSingle();

    if (signalError) return { ok: false, error: signalError.message };
    if (!signal) return { ok: false, error: "La señal no existe." };

    const signalTenantId = String((signal as any).tenant_id || "");
    const ticketId = (signal as any).ticket_id
      ? String((signal as any).ticket_id)
      : null;

    if (!includeAllTenants && signalTenantId !== tenantId) {
      return { ok: false, error: "No tienes permisos para actualizar esta señal." };
    }

    if (!ticketId) {
      return { ok: false, error: "Esta señal no tiene ticket asociado." };
    }

    const { data: destino, error: destinoError } = await sb
      .from("usuarios")
      .select("user_id, rol, tenant_id, estado_presencia")
      .eq("tenant_id", signalTenantId)
      .eq("user_id", cleanAssigneeId)
      .maybeSingle();

    if (destinoError || !destino) {
      return { ok: false, error: "Usuario destino no encontrado." };
    }

    const destinoRol = String((destino as any).rol || "").toLowerCase();

    if (!["asesor", "supervisor", "admin"].includes(destinoRol)) {
      return { ok: false, error: "Solo puedes asignar atención a asesor, supervisor o admin." };
    }

    const destinoPresencia = String((destino as any).estado_presencia || "").toLowerCase();

    if (destinoRol === "asesor" && destinoPresencia !== "activo") {
      return { ok: false, error: "Solo puedes asignar a asesores En línea." };
    }

    const nowIso = new Date().toISOString();

    const { error: ticketUpdateError } = await sb
      .from("tickets")
      .update({
        asesor_id: cleanAssigneeId,
        estado: "en_curso",
        ia_activa: false,
        reactivado: false,
        updated_at: nowIso,
      })
      .eq("tenant_id", signalTenantId)
      .eq("id", ticketId);

    if (ticketUpdateError) {
      return { ok: false, error: ticketUpdateError.message };
    }

    let updateQuery = sb
      .from("commerce_brain_campaign_events" as any)
      .update({
        status: "assigned",
        attended_at: nowIso,
        attended_by: user.id,
        action_taken: mode === "self" ? "assigned_to_self" : "assigned_to_user",
        updated_at: nowIso,
      })
      .eq("tenant_id", signalTenantId)
      .eq("campana_id", String((signal as any).campana_id))
      .neq("status", "assigned");

    if ((signal as any).contacto_id) {
      updateQuery = updateQuery.eq("contacto_id", String((signal as any).contacto_id));
    } else if ((signal as any).cliente_id) {
      updateQuery = updateQuery.eq("cliente_id", String((signal as any).cliente_id));
    } else if ((signal as any).ticket_id) {
      updateQuery = updateQuery.eq("ticket_id", ticketId);
    } else {
      updateQuery = updateQuery.eq("id", cleanSignalId);
    }

    const { data: updatedRows, error: signalUpdateError } = await updateQuery.select("id");

    if (signalUpdateError) {
      return { ok: false, error: signalUpdateError.message };
    }

    return {
      ok: true,
      ticketId,
      updatedCount: Array.isArray(updatedRows) ? updatedRows.length : 0,
    };
  } catch (error: any) {
    console.error("[POST_CAMPAIGN_ASSIGN] Error:", error);
    return { ok: false, error: error?.message || "No se pudo asignar la señal post-campaña." };
  }
}

