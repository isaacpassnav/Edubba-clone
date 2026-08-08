-- Migración 0027: columna captcha_renewals para el "CAPTCHA step-up" de cuota.
--
-- CONTEXTO:
--   En vez de cortar con 429 cuando el usuario agota su cuota diaria de búsqueda,
--   se le ofrece resolver un CAPTCHA (Cloudflare Turnstile). Cada CAPTCHA válido
--   RENUEVA la cuota: sube el techo efectivo en un bloque (= límite base del usuario)
--   hasta un tope de renovaciones por día (CAPTCHA_RENEWAL_MAX, env, default 5).
--   Un humano resuelve el desafío y sigue; un bot que no pasa Turnstile queda frenado.
--
-- DISEÑO:
--   daily_usage.captcha_renewals INTEGER (y su espejo en ip_daily_usage):
--     Número de renovaciones por CAPTCHA concedidas hoy a esa (cuenta) o (cuenta+IP).
--     El techo efectivo de tryConsumeSearch pasa a ser:
--         limite_base * (1 + captcha_renewals)
--     El contador search_count NO se resetea: el techo crece por bloque (auditable).
--     Reset implícito cada día (la fila es nueva por (user_id, day) / (user_id, ip, day)).
--
-- IDEMPOTENTE: ADD COLUMN IF NOT EXISTS → seguro de correr varias veces.

ALTER TABLE "daily_usage"
  ADD COLUMN IF NOT EXISTS captcha_renewals INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ip_daily_usage"
  ADD COLUMN IF NOT EXISTS captcha_renewals INTEGER NOT NULL DEFAULT 0;
