-- ============================================================
-- YachAI: MOTOR COMERCIAL DE CURSOS / TALLERES / VACANTES
-- Migración 036
-- ============================================================
-- Esta migración introduce la estructura para gestionar vacantes
-- temporales, prospectos e inscripciones comerciales de forma aislada
-- del inventario físico y del motor de citas / agendamientos individuales.
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. Tablas principales
-- ─────────────────────────────────────────────────────────────

-- 1.1 course_offerings
-- Representa una oferta o ciclo de cursos/talleres que comercializa el negocio.
CREATE TABLE IF NOT EXISTS public.course_offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  ciclo text,
  fecha_inicio date,
  duracion_texto text,
  descripcion_corta text,
  precio_total numeric(10,2) CONSTRAINT chk_offering_precio CHECK (precio_total IS NULL OR precio_total >= 0),
  moneda text NOT NULL DEFAULT 'PEN',
  cupos_totales integer NOT NULL DEFAULT 0 CONSTRAINT chk_offering_cupos CHECK (cupos_totales >= 0),
  permite_pago_parcial boolean NOT NULL DEFAULT false,
  porcentaje_reserva numeric(5,2) CONSTRAINT chk_offering_porcentaje CHECK (porcentaje_reserva IS NULL OR (porcentaje_reserva > 0 AND porcentaje_reserva <= 100)),
  monto_reserva numeric(10,2) CONSTRAINT chk_offering_monto_reserva CHECK (monto_reserva IS NULL OR monto_reserva >= 0),
  reserva_expira_horas integer NOT NULL DEFAULT 24 CONSTRAINT chk_offering_expiracion CHECK (reserva_expira_horas > 0 AND reserva_expira_horas <= 720),
  fecha_limite_saldo date,
  metodos_pago text[] NOT NULL DEFAULT array[]::text[],
  knowledge_scope_id uuid,
  activo boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_offerings_tenant_activo ON public.course_offerings(tenant_id, activo);
CREATE INDEX IF NOT EXISTS idx_course_offerings_tenant_inicio ON public.course_offerings(tenant_id, fecha_inicio);

COMMENT ON TABLE public.course_offerings IS 'Representa una oferta o ciclo comercial de cursos/talleres. No es inventario físico ni agendamiento de slots individuales.';

-- 1.2 course_prospects
-- Representa a un prospecto (lead) interesado en una oferta/curso específico.
CREATE TABLE IF NOT EXISTS public.course_prospects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  offering_id uuid REFERENCES public.course_offerings(id) ON DELETE SET NULL,
  nombre text,
  telefono text NOT NULL,
  estado text NOT NULL DEFAULT 'interesado' CONSTRAINT chk_prospect_estado CHECK (
    estado IN (
      'interesado',
      'seguimiento_pendiente',
      'vacante_temporal',
      'pago_pendiente',
      'comprobante_recibido',
      'pago_en_revision',
      'vacante_confirmada',
      'pago_completo',
      'confirmado',
      'vencido',
      'desistio'
    )
  ),
  asesor_id uuid REFERENCES public.usuarios(user_id) ON DELETE SET NULL,
  origen text,
  canal_seguimiento text,
  notas text,
  saldo_pendiente numeric(10,2) CONSTRAINT chk_prospect_saldo CHECK (saldo_pendiente IS NULL OR saldo_pendiente >= 0),
  ultimo_mensaje_cliente text,
  handoff_required boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_prospects_tenant_estado ON public.course_prospects(tenant_id, estado);
CREATE INDEX IF NOT EXISTS idx_course_prospects_tenant_telefono ON public.course_prospects(tenant_id, telefono);
CREATE INDEX IF NOT EXISTS idx_course_prospects_tenant_offering ON public.course_prospects(tenant_id, offering_id);

-- Un número telefónico sólo puede estar en un proceso comercial activo por oferta
CREATE UNIQUE INDEX IF NOT EXISTS uidx_course_prospects_tenant_phone_offering 
  ON public.course_prospects (tenant_id, telefono, offering_id) 
  WHERE offering_id IS NOT NULL;

COMMENT ON TABLE public.course_prospects IS 'Prospectos comerciales de cursos y talleres gestionados por el chat o asesores.';

-- 1.3 course_seat_holds
-- Bloqueos temporales de vacantes en proceso de validación o pago.
CREATE TABLE IF NOT EXISTS public.course_seat_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  offering_id uuid NOT NULL REFERENCES public.course_offerings(id) ON DELETE CASCADE,
  prospect_id uuid NOT NULL REFERENCES public.course_prospects(id) ON DELETE CASCADE,
  estado text NOT NULL DEFAULT 'temporal' CONSTRAINT chk_hold_estado CHECK (
    estado IN (
      'temporal',
      'comprobante_recibido',
      'en_revision',
      'validada',
      'vencida',
      'cancelada',
      'rechazada'
    )
  ),
  expires_at timestamptz,
  monto_reserva numeric(10,2) CONSTRAINT chk_hold_monto_reserva CHECK (monto_reserva IS NULL OR monto_reserva >= 0),
  monto_total numeric(10,2) CONSTRAINT chk_hold_monto_total CHECK (monto_total IS NULL OR monto_total >= 0),
  saldo_pendiente numeric(10,2) CONSTRAINT chk_hold_saldo_pendiente CHECK (saldo_pendiente IS NULL OR saldo_pendiente >= 0),
  metodo_pago text,
  comprobante_url text,
  comprobante_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  validado_por uuid REFERENCES public.usuarios(user_id) ON DELETE SET NULL,
  validado_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_seat_holds_tenant_offering_estado ON public.course_seat_holds(tenant_id, offering_id, estado);
CREATE INDEX IF NOT EXISTS idx_course_seat_holds_tenant_prospect ON public.course_seat_holds(tenant_id, prospect_id);
CREATE INDEX IF NOT EXISTS idx_course_seat_holds_expires_temporal ON public.course_seat_holds(expires_at) WHERE estado = 'temporal';

COMMENT ON TABLE public.course_seat_holds IS 'Bloqueos temporales y comprobantes de vacantes asociadas a un prospecto.';


-- ─────────────────────────────────────────────────────────────
-- 2. Configuración de RLS (Seguridad a nivel de fila)
-- ─────────────────────────────────────────────────────────────

-- 2.1 RLS course_offerings
ALTER TABLE public.course_offerings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant lee course_offerings" ON public.course_offerings;
CREATE POLICY "Tenant lee course_offerings" ON public.course_offerings
  FOR SELECT TO authenticated USING (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant inserta course_offerings" ON public.course_offerings;
CREATE POLICY "Tenant inserta course_offerings" ON public.course_offerings
  FOR INSERT TO authenticated WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant actualiza course_offerings" ON public.course_offerings;
CREATE POLICY "Tenant actualiza course_offerings" ON public.course_offerings
  FOR UPDATE TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant elimina course_offerings" ON public.course_offerings;
CREATE POLICY "Tenant elimina course_offerings" ON public.course_offerings
  FOR DELETE TO authenticated USING (tenant_id = public.current_tenant_id());

-- 2.2 RLS course_prospects
ALTER TABLE public.course_prospects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant lee course_prospects" ON public.course_prospects;
CREATE POLICY "Tenant lee course_prospects" ON public.course_prospects
  FOR SELECT TO authenticated USING (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant inserta course_prospects" ON public.course_prospects;
CREATE POLICY "Tenant inserta course_prospects" ON public.course_prospects
  FOR INSERT TO authenticated WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant actualiza course_prospects" ON public.course_prospects;
CREATE POLICY "Tenant actualiza course_prospects" ON public.course_prospects
  FOR UPDATE TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant elimina course_prospects" ON public.course_prospects;
CREATE POLICY "Tenant elimina course_prospects" ON public.course_prospects
  FOR DELETE TO authenticated USING (tenant_id = public.current_tenant_id());

-- 2.3 RLS course_seat_holds
ALTER TABLE public.course_seat_holds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant lee course_seat_holds" ON public.course_seat_holds;
CREATE POLICY "Tenant lee course_seat_holds" ON public.course_seat_holds
  FOR SELECT TO authenticated USING (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant inserta course_seat_holds" ON public.course_seat_holds;
CREATE POLICY "Tenant inserta course_seat_holds" ON public.course_seat_holds
  FOR INSERT TO authenticated WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant actualiza course_seat_holds" ON public.course_seat_holds;
CREATE POLICY "Tenant actualiza course_seat_holds" ON public.course_seat_holds
  FOR UPDATE TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "Tenant elimina course_seat_holds" ON public.course_seat_holds;
CREATE POLICY "Tenant elimina course_seat_holds" ON public.course_seat_holds
  FOR DELETE TO authenticated USING (tenant_id = public.current_tenant_id());


-- ─────────────────────────────────────────────────────────────
-- 3. Función RPC atómica para reserva segura de vacantes
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.create_course_seat_hold(
  p_tenant_id uuid,
  p_offering_id uuid,
  p_prospect_id uuid,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_offering record;
  v_prospect record;
  v_duplicate_hold record;
  v_blocked_seats integer;
  v_monto_reserva numeric(10,2);
  v_saldo_pendiente numeric(10,2);
  v_new_hold_id uuid;
  v_reserva_expira_horas integer;
  v_expires_at timestamptz;
BEGIN
  -- 0. Guard de seguridad para tenant (solo aplica a usuarios autenticados)
  IF auth.role() = 'authenticated'
     AND public.current_tenant_id() IS DISTINCT FROM p_tenant_id
  THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;

  -- 1. Buscar offering activo por tenant_id + offering_id con FOR UPDATE
  SELECT * INTO v_offering
  FROM public.course_offerings
  WHERE tenant_id = p_tenant_id 
    AND id = p_offering_id 
    AND activo = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'offering_not_found');
  END IF;

  -- 2. Buscar prospect por tenant_id + prospect_id con FOR UPDATE
  SELECT * INTO v_prospect
  FROM public.course_prospects
  WHERE tenant_id = p_tenant_id 
    AND id = p_prospect_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'prospect_not_found');
  END IF;

  -- 3. Expirar holds temporales vencidos de esa oferta
  UPDATE public.course_seat_holds
  SET estado = 'vencida', 
      updated_at = p_now
  WHERE tenant_id = p_tenant_id 
    AND offering_id = p_offering_id 
    AND estado = 'temporal' 
    AND expires_at IS NOT NULL
    AND expires_at <= p_now;

  -- 4. Detectar duplicado:
  --    Si el mismo prospecto ya tiene hold activo para esa oferta con:
  --    - temporal no vencido
  --    - comprobante_recibido
  --    - en_revision
  --    - validada
  SELECT id, estado, expires_at, monto_reserva, saldo_pendiente INTO v_duplicate_hold
  FROM public.course_seat_holds
  WHERE tenant_id = p_tenant_id 
    AND offering_id = p_offering_id 
    AND prospect_id = p_prospect_id
    AND (
      (estado = 'temporal' AND (expires_at IS NULL OR expires_at > p_now)) 
      OR estado IN ('comprobante_recibido', 'en_revision', 'validada')
    )
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'duplicate',
      'hold_id', v_duplicate_hold.id,
      'estado', v_duplicate_hold.estado,
      'expires_at', to_char(v_duplicate_hold.expires_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'monto_reserva', v_duplicate_hold.monto_reserva,
      'saldo_pendiente', v_duplicate_hold.saldo_pendiente
    );
  END IF;

  -- 5. Si cupos_totales <= 0
  IF v_offering.cupos_totales <= 0 THEN
    RETURN jsonb_build_object('status', 'capacity_not_configured');
  END IF;

  -- 6. Calcular cupos bloqueados:
  --    - validada
  --    - comprobante_recibido
  --    - en_revision
  --    - temporal no vencido
  SELECT coalesce(count(*), 0) INTO v_blocked_seats
  FROM public.course_seat_holds
  WHERE tenant_id = p_tenant_id
    AND offering_id = p_offering_id
    AND (
      estado IN ('validada', 'comprobante_recibido', 'en_revision') 
      OR (estado = 'temporal' AND (expires_at IS NULL OR expires_at > p_now))
    );

  -- 7. Si no hay cupo
  IF v_blocked_seats >= v_offering.cupos_totales THEN
    RETURN jsonb_build_object(
      'status', 'no_capacity',
      'available', 0
    );
  END IF;

  -- 8. Calcular monto_reserva:
  --    - si no permite pago parcial, usar precio_total
  --    - si permite pago parcial y montoReserva existe: usarlo (pero nunca mayor a precio_total si precio_total existe)
  --    - si permite pago parcial y porcentajeReserva existe y precio_total existe: calcular porcentaje (limitado a precio_total)
  --    - nunca devolver monto negativo, redondear a 2 decimales
  IF NOT v_offering.permite_pago_parcial THEN
    v_monto_reserva := coalesce(v_offering.precio_total, 0.00);
  ELSE
    IF v_offering.monto_reserva IS NOT NULL THEN
      v_monto_reserva := v_offering.monto_reserva;
      IF v_offering.precio_total IS NOT NULL THEN
        v_monto_reserva := least(v_monto_reserva, v_offering.precio_total);
      END IF;
    ELSIF v_offering.porcentaje_reserva IS NOT NULL AND v_offering.precio_total IS NOT NULL THEN
      v_monto_reserva := (v_offering.precio_total * v_offering.porcentaje_reserva) / 100.00;
      v_monto_reserva := least(v_monto_reserva, v_offering.precio_total);
    ELSE
      v_monto_reserva := 0.00;
    END IF;
  END IF;

  v_monto_reserva := greatest(0.00, round(v_monto_reserva, 2));

  -- 9. Calcular saldo_pendiente:
  --    - si precio_total existe: precio_total - monto_reserva, mínimo 0
  --    - si precio_total no existe: null
  IF v_offering.precio_total IS NOT NULL THEN
    v_saldo_pendiente := greatest(0.00, round(v_offering.precio_total - v_monto_reserva, 2));
  ELSE
    v_saldo_pendiente := null;
  END IF;

  -- 10. Crear hold:
  --     estado = 'temporal'
  --     expires_at = p_now + reserva_expira_horas
  v_reserva_expira_horas := coalesce(v_offering.reserva_expira_horas, 24);
  v_expires_at := p_now + (v_reserva_expira_horas || ' hours')::interval;

  INSERT INTO public.course_seat_holds (
    tenant_id,
    offering_id,
    prospect_id,
    estado,
    expires_at,
    monto_reserva,
    monto_total,
    saldo_pendiente,
    metadata
  ) VALUES (
    p_tenant_id,
    p_offering_id,
    p_prospect_id,
    'temporal',
    v_expires_at,
    v_monto_reserva,
    v_offering.precio_total,
    v_saldo_pendiente,
    jsonb_build_object('created_from', 'create_course_seat_hold')
  ) 
  RETURNING id INTO v_new_hold_id;

  -- 11. Actualizar prospect:
  --     - offering_id = p_offering_id
  --     - estado = 'vacante_temporal'
  --     - saldo_pendiente = saldo calculado
  --     - handoff_required = false
  --     - updated_at = p_now
  UPDATE public.course_prospects
  SET offering_id = p_offering_id,
      estado = 'vacante_temporal',
      saldo_pendiente = v_saldo_pendiente,
      handoff_required = false,
      updated_at = p_now
  WHERE id = p_prospect_id
    AND tenant_id = p_tenant_id;

  -- 12. Devolver info
  RETURN jsonb_build_object(
    'status', 'created',
    'hold_id', v_new_hold_id,
    'expires_at', to_char(v_expires_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'monto_reserva', v_monto_reserva,
    'monto_total', v_offering.precio_total,
    'saldo_pendiente', v_saldo_pendiente,
    'available_after_hold', greatest(0, v_offering.cupos_totales - v_blocked_seats - 1)
  );
END;
$$;

-- 13. Dar permisos
GRANT EXECUTE ON FUNCTION public.create_course_seat_hold(uuid, uuid, uuid, timestamptz)
TO authenticated, service_role;
