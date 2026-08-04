const TABLES = ["drugs", "dosage_guides", "drug_interactions"];

export function tableCounts(database) {
  const counts = {};
  for (const table of TABLES) {
    counts[table] = database.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total;
  }
  return counts;
}

export function foreignKeyViolations(database) {
  return database.prepare("PRAGMA foreign_key_check").all();
}

export function listPublishedDrugs(database) {
  return database
    .prepare(`
      SELECT med_drug_id, generic_name, drug_class
      FROM drugs
      WHERE review_status = 'published'
      ORDER BY generic_name ASC
    `)
    .all();
}

export function searchDrugs(database, term, limit = 5) {
  const normalized = term.trim().toLowerCase();
  if (normalized.length === 0) {
    return [];
  }

  const safeLimit = Math.max(1, Math.min(limit, 25));
  const pattern = `%${normalized}%`;

  return database
    .prepare(`
      SELECT
        id,
        med_drug_id,
        generic_name,
        drug_class,
        indications,
        (
          CASE WHEN lower(generic_name) = ? THEN 100 ELSE 0 END +
          CASE WHEN lower(generic_name) LIKE ? THEN 40 ELSE 0 END +
          CASE WHEN lower(drug_class) LIKE ? THEN 20 ELSE 0 END +
          CASE WHEN lower(indications) LIKE ? THEN 10 ELSE 0 END
        ) AS match_score
      FROM drugs
      WHERE review_status = 'published'
        AND (
             lower(generic_name) LIKE ?
          OR lower(drug_class) LIKE ?
          OR lower(indications) LIKE ?
        )
      ORDER BY match_score DESC, generic_name ASC
      LIMIT ?
    `)
    .all(normalized, pattern, pattern, pattern, pattern, pattern, pattern, safeLimit);
}

export function dosageGuidesForDrug(database, drugId) {
  return database
    .prepare(`
      SELECT population, dose_min, dose_max, unit, frequency, route, special_notes
      FROM dosage_guides
      WHERE drug_id = ?
      ORDER BY population ASC
    `)
    .all(drugId);
}

export function safetyJoin(database, drugId) {
  return database
    .prepare(`
      SELECT
        source.med_drug_id AS source_med_drug_id,
        source.generic_name AS source_generic_name,
        other.med_drug_id AS interacting_med_drug_id,
        other.generic_name AS interacting_generic_name,
        interaction.severity,
        interaction.clinical_effect,
        interaction.management
      FROM drugs AS source
      JOIN drug_interactions AS interaction
        ON interaction.drug_a_id = source.id
        OR interaction.drug_b_id = source.id
      JOIN drugs AS other
        ON other.id = CASE
          WHEN interaction.drug_a_id = source.id THEN interaction.drug_b_id
          ELSE interaction.drug_a_id
        END
      WHERE source.id = ?
        AND source.review_status = 'published'
        AND other.review_status = 'published'
      ORDER BY
        CASE interaction.severity
          WHEN 'contraindicated' THEN 1
          WHEN 'severe' THEN 2
          WHEN 'moderate' THEN 3
          ELSE 4
        END,
        other.generic_name ASC
    `)
    .all(drugId);
}

export function countDemoRows(database, medDrugId) {
  return database
    .prepare("SELECT COUNT(*) AS total FROM drugs WHERE med_drug_id = ?")
    .get(medDrugId).total;
}
