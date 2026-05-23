# YachAI Core Engine (WhatsApp Sales & Temporal Holds Engine)

Welcome to the **YachAI Core Engine** repository. This is a production-ready, highly optimized B2C backend automation engine designed to handle WhatsApp sales pipelines, temporal payment reservations (holds), advisor workstations, and local e-commerce workflows.

This repository serves as a code showcase highlighting backend architecture, relational database design (PostgreSQL with RLS & timezone-aware expiration), unit testing, and AI-driven conversational commerce.

---

## 📂 Repository Structure

The core engine is structured logically to separate business areas:

*   **`database/`**
    *   [`036_course_vacancy_sales.sql`](file:///c:/Users/PC/Desktop/yachai-core-engine/database/036_course_vacancy_sales.sql): Relational database schema featuring Row Level Security (RLS) policies, indexes, and the atomic temporal reservation RPC (`create_course_seat_hold`).
*   **`src/`**
    *   [`course-vacancy-actions.ts`](file:///c:/Users/PC/Desktop/yachai-core-engine/src/course-vacancy-actions.ts): Next.js Server Actions implementing strict input validation, multi-tenant checks, and fallback mechanisms for data query isolation.
    *   [`course-vacancy-sales-flow.ts`](file:///c:/Users/PC/Desktop/yachai-core-engine/src/course-vacancy-sales-flow.ts): Clean, pure helper functions for lead classification, status normalization, regex-based intent detection, and WhatsApp message formatting.
    *   [`yashi-playbook.ts`](file:///c:/Users/PC/Desktop/yachai-core-engine/src/yashi-playbook.ts): Context builder and prompts that structure how the LLM chatbot (Yashi) interacts with prospective clients based on the business rules.
*   **`scripts/`**
    *   [`remaster_yashi_motion.py`](file:///c:/Users/PC/Desktop/yachai-core-engine/scripts/remaster_yashi_motion.py): A Python script that utilizes PIL (Pillow), trigonometry, and subprocess handling (`ffmpeg`) to clean background pixels, ease frame transitions, and remaster animations to high-performance WebP/GIF/MP4 formats.
*   **`tests/`**
    *   [`course-vacancy-sales-flow.test.ts`](file:///c:/Users/PC/Desktop/yachai-core-engine/tests/course-vacancy-sales-flow.test.ts): Unit tests written with Vitest ensuring 100% logic reliability for intent detection, calculations, and normalizations.

---

## 🛠️ Key Architectural Highlights

### 1. Advisor Workstation & Ticket Queues (Estación de Trabajo - Asesores)
We designed a 3-column dashboard for commercial agents to handle customer interactions:
*   **Smart Ticket Queuing:** Tickets are automatically categorized by interest and action required:
    *   *Por Validar:* Customers who already completed payments and uploaded vouchers.
    *   *Atención Humana:* Technical doubts or users explicitly asking for human assistance.
    *   *Recuperación / Seguimiento:* Automated cart recovery for clients who started the flow but didn't finish.
    *   *IA en Vivo / Info:* Live monitoring of the active AI conversations.
*   **Takeover Mechanism:** Advisors can click a button to stop the AI chatbot and take over the chat manually.
*   **POS Quick Actions:** Integration of actions like `[Confirmar Pago / Yape / Plin]` and `[Enviar Link de Pago]` directly in the chat panel.

### 2. Temporal 10-Minute holds & Expiration (PostgreSQL)
*   **10-Minute Window:** When a customer requests a reservation/order, the system holds the item/seat for 10 minutes. If no proof of payment is uploaded within that time, the hold expires automatically, and the stock is released.
*   **Peruvian Timezone Alignment:** All expiration checks are executed at the database level adjusted to Peruvian time (`America/Lima`) to avoid server discrepancies.

### 3. Local E-commerce Context & Chatbot Variations (IA)
*   **Slang & Size Mapping:** The AI chatbot is tuned to map local Peruvian product variations. For example, if a product has two presentations, it interprets "Grande" as the primary/larger SKU and "Menor" as the secondary SKU, streamlining checkout.

### 4. Pragmatic Billing Integration Strategy (SUNAT)
*   Instead of coding custom digital signatures, XML construction, and SOAP communication with SUNAT from scratch, the system is designed to call a third-party PSE (Proveedor de Servicios Electrónicos) via a clean REST API.
*   Advisors can trigger a billing action from their panel, which sends a JSON to the PSE, generates the invoice/boleta in SUNAT, and returns the PDF link for S/. 0.20 per document, reducing risk and time-to-market.
