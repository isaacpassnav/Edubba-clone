-- Migración 0028: notas internas de curación para el calendario de vacunación.
--
-- CONTEXTO:
--   El campo `notes` de vaccine_schedule_entries es PÚBLICO (se muestra al usuario
--   final como "Observaciones"). Se detectó que contenía detalle interno de curación
--   (IDs de catálogo, decisiones de mapeo, tareas del equipo, referencias a la marca
--   anterior). Eso JAMÁS debe verlo el usuario.
--
--   Esta migración añade `internal_notes`: campo SOLO interno (equipo + revisor médico),
--   nunca expuesto en la API pública. El detalle de curación se mueve de `notes` a
--   `internal_notes` por el seed; `notes` queda limpio (clínico, nivel usuario).
--
-- IDEMPOTENTE: ADD COLUMN IF NOT EXISTS → seguro de correr varias veces.

ALTER TABLE "vaccine_schedule_entries"
  ADD COLUMN IF NOT EXISTS internal_notes TEXT NULL;
