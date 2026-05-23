# Estación de Trabajo - Asesores

## Resumen

Dashboard de 3 columnas para usuarios con rol **asesor**, accesible en `/dashboard/agent`.

---

## Características

### 1. Header (Control)
- **Semáforo de estado:** Activo / Break / Offline (clic para cambiar)
- **KPI:** "Mis Ventas Hoy" (opcional, solo visible si hay ventas)
- **Salir:** Cierra sesión y redirige a /ingresar

### 2. Columna izquierda – 4 acordeones

| Sección | Tipo | Badge | Descripción |
|---------|------|-------|-------------|
| Por Validar | `cierre` | Rojo | Ya pagaron / Voucher |
| Atención Requiere Humano | `soporte` | Naranja | Dudas técnicas o pidió asesor |
| Recuperación / Seguimiento | `rescate` | Amarillo | Bot vendió pero cliente no concretó |
| IA en Vivo / Info | `monitoreo` | Azul | IA respondiendo activamente |

- Cada acordeón es colapsable
- Badge con contador de tickets
- Clic en un ticket para abrirlo en la columna central
- En **monitoreo**, botón "Tomar Chat" para asignar el ticket al asesor

### 3. Columna central – Chat y acciones

- **Tabs:** Múltiples chats abiertos (hasta 5)
- **Mensajes:**
  - Cliente: izquierda, fondo blanco
  - IA: derecha, gris
  - Asesor: derecha, indigo
- **Si el asesor tomó el chat:**
  - Barra de acciones: [Confirmar Yape/Plin], [Enviar Link Pago], [Devolver a IA]
  - Campo de mensaje y botón enviar
- **Si es monitoreo sin asignar:**
  - Botón "Tomar Chat (Interrumpir IA)"

### 4. Columna derecha – Inteligencia

- **Promos vigentes:** Campañas de marketing conectadas a `campanas_marketing`
- **Historial:** Tickets cerrados (placeholder)
- **Notas:** Notas internas del ticket seleccionado (guardado al perder foco)

---

## Base de datos

### Migración 010

Ejecuta en Supabase SQL Editor:

```sql
-- migrations/010_tickets_estacion_trabajo.sql
```

Crea:

- **`tickets`:** id, tenant_id, channel_id, customer_id, tipo, asesor_id, estado, cliente_nombre, ultimo_mensaje_preview, ultimo_mensaje_at, notas  
- **`ticket_messages`:** id, ticket_id, role (user/assistant/asesor), content, asesor_id  
- RLS para asesores del mismo tenant

### Realtime

Para recibir actualizaciones en vivo:

1. Supabase Dashboard → Database → Replication
2. Activar Realtime para la tabla `tickets`

---

## Flujo de roles

1. Asesor entra a `/`, `/admin` o `/dashboard/agent` → redirige a `/dashboard/agent`
2. Usuario sin sesión → redirige a `/ingresar`
3. Admin/super_admin → accede a `/admin` sin redirección

---

## Datos de prueba

Para probar con tickets de ejemplo:

```sql
-- Reemplaza TENANT_ID y CHANNEL_ID con tus valores reales
INSERT INTO tickets (tenant_id, channel_id, customer_id, tipo, cliente_nombre, ultimo_mensaje_preview)
VALUES 
  ('tu-tenant-id', 'tu-channel-id', '+51987654321', 'cierre', 'Juan Pérez', 'Ya transferí a Yape'),
  ('tu-tenant-id', 'tu-channel-id', '+51987654322', 'soporte', 'María López', 'Necesito hablar con un asesor'),
  ('tu-tenant-id', 'tu-channel-id', '+51987654323', 'rescate', 'Carlos Ruiz', 'Me interesa el TRAVEL250'),
  ('tu-tenant-id', 'tu-channel-id', '+51987654324', 'monitoreo', 'Ana García', 'Cuánto cuesta el casco?');
```

---

## Integración con chat-external

Para que los tickets se creen/actualicen automáticamente desde el webhook:

1. En `chat-external/route.ts`, tras procesar cada mensaje:
2. Crear o actualizar un ticket en `tickets` con `channel_id`, `customer_id`, `tenant_id`
3. Clasificar el tipo según la intención (cierre, soporte, rescate, monitoreo)
4. Insertar el mensaje en `ticket_messages`

---

## Archivos creados

```
migrations/010_tickets_estacion_trabajo.sql
src/app/dashboard/agent/page.tsx
src/app/dashboard/agent/actions.ts
docs/ESTACION_TRABAJO_ASESORES.md
```

## Archivos modificados

```
middleware.ts  -- Redirige asesores a /dashboard/agent (incluyendo /)
```
