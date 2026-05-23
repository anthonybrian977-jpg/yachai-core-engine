# YachAI Core Engine (Motor de Ventas por WhatsApp y Reservas Temporales)

Bienvenido al repositorio **YachAI Core Engine**. Este es un motor de automatización backend B2C en producción, altamente optimizado y diseñado para gestionar embudos de venta por WhatsApp, reservas temporales de pago (holds), estaciones de trabajo para asesores y flujos de e-commerce local.

Este repositorio sirve como portafolio de código, destacando la arquitectura backend, el diseño de base de datos relacional (PostgreSQL con RLS y expiración controlada por zona horaria) e integración conversacional con Inteligencia Artificial.

---

## 📂 Estructura del Repositorio

El motor está estructurado de manera lógica para separar los componentes del sistema:

*   **`database/`**
    *   [`036_course_vacancy_sales.sql`](file:///c:/Users/PC/Desktop/yachai-core-engine/database/036_course_vacancy_sales.sql): Esquema de base de datos relacional que incluye políticas de seguridad a nivel de fila (RLS), índices, restricciones y la función RPC atómica para reservas temporales (`create_course_seat_hold`).
*   **`src/`**
    *   [`course-vacancy-actions.ts`](file:///c:/Users/PC/Desktop/yachai-core-engine/src/course-vacancy-actions.ts): Server Actions de Next.js que implementan validación estricta de datos de entrada, validaciones multi-tenant y mecanismos de fallback para aislamiento de consultas de datos.
    *   [`course-vacancy-sales-flow.ts`](file:///c:/Users/PC/Desktop/yachai-core-engine/src/course-vacancy-sales-flow.ts): Funciones puras de ayuda para clasificación de leads, normalización de estados y formateo de mensajes de WhatsApp.
    *   [`yashi-playbook.ts`](file:///c:/Users/PC/Desktop/yachai-core-engine/src/yashi-playbook.ts): Constructor de contextos y prompts estructurados que guían las interacciones del chatbot de IA (Yashi) con clientes potenciales según las reglas del negocio.
*   **`scripts/`**
    *   [`remaster_yashi_motion.py`](file:///c:/Users/PC/Desktop/yachai-core-engine/scripts/remaster_yashi_motion.py): Script en Python que utiliza PIL (Pillow), trigonometría y manejo de subprocesos (`ffmpeg`) para limpiar píxeles de fondo, suavizar transiciones de fotogramas y remasterizar animaciones a formatos de alto rendimiento como WebP, GIF y MP4.

---

## 🛠️ Aspectos Destacados de la Arquitectura

### 1. Flujo Conversacional y Handoff a Asesor (IA)
El chatbot Yashi interactúa 24/7 en WhatsApp, pero bajo una regla estricta: **no automatiza confirmaciones de pago**.
*   **Envío de Comprobante:** El bot guía al cliente hasta que este sube la foto de su comprobante de pago (voucher).
*   **Cese de la IA y Traspaso Humano:** En el instante en que el cliente envía la imagen, la IA cesa su automatización, envía el mensaje *"Listo muchas gracias, un asesor se comunicará contigo"*, marca el ticket como `comprobante_recibido` y activa la alerta de handoff para que un asesor valide el pago manualmente desde su panel.

### 2. Estación de Trabajo del Asesor y Colas de Tickets
Diseñamos un panel de control de 3 columnas para que los asesores comerciales gestionen las interacciones con los clientes:
*   **Clasificación Inteligente de Tickets:** Los tickets se categorizan automáticamente según el interés y la acción requerida:
    *   *Por Validar:* Clientes que ya pagaron o subieron comprobantes (vouchers).
    *   *Atención Humana:* Dudas técnicas o usuarios que solicitan hablar con un asesor.
    *   *Recuperación / Seguimiento:* Recuperación automatizada de leads que iniciaron el flujo de compra pero no completaron la transacción.
    *   *IA en Vivo / Info:* Monitoreo activo de las conversaciones gestionadas por el chatbot.
*   **Toma de Control (Takeover):** Los asesores pueden interrumpir la IA con un solo botón para pasar al modo de chat manual.
*   **Acciones Rápidas del POS:** Integración de acciones directas como `[Confirmar Pago / Yape / Plin]` y `[Enviar Link de Pago]` dentro del mismo panel de chat.

### 3. Reservas Temporales de 10 Minutos y Expiración (PostgreSQL)
*   **Ventana de Tiempo:** Cuando un cliente solicita un pedido o servicio, el sistema bloquea el stock/vacante durante 10 minutos. Si no se sube un comprobante de pago válido en ese lapso, la reserva expira automáticamente y el stock se libera.
*   **Alineación de Zona Horaria:** Toda la lógica de expiración se ejecuta a nivel de base de datos ajustada a la hora local peruana (`America/Lima`) para evitar discrepancias con servidores alojados en el extranjero.

### 4. Contexto de Comercio Local e Interpretación del Chatbot
*   **Mapeo de Jerga y Variaciones:** El chatbot de IA está configurado para entender variaciones coloquiales de productos en el mercado peruano. Por ejemplo, interpreta "Grande" como el SKU principal/mayor y "Menor" como el SKU secundario, agilizando la compra sin menús complejos.

### 5. Estrategia Pragmática de Integración con la SUNAT
*   En lugar de escribir firmas digitales complejas, construcción de archivos XML y comunicación SOAP con SUNAT desde cero, el sistema delega la emisión de boletas/facturas a un proveedor autorizado de servicios electrónicos (PSE) mediante una API REST limpia.
*   El asesor puede emitir comprobantes directamente desde su panel, enviando un JSON ligero al PSE, lo que minimiza riesgos de producción y reduce los tiempos de lanzamiento al mercado.

---

## 🚀 Cómo Ejecutar

### Ejecutar Script de Remasterización en Python
Asegúrate de tener Python 3 y Pillow instalados:
```bash
pip install Pillow
python scripts/remaster_yashi_motion.py --input <ruta_de_carpeta_o_gif> --output-dir public/images --background transparent
```
