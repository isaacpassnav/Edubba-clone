const MIN_SEARCH_LENGTH = 2;

const state = {
  medications: [],
  diagnoses: [],
  fuse: null,
  searchTerm: "",
  selectedClass: "all",
};

const elements = {
  searchInput: document.querySelector("#search-input"),
  classFilter: document.querySelector("#class-filter"),
  filterToggle: document.querySelector("#filter-toggle"),
  filterPanel: document.querySelector("#filter-panel"),
  results: document.querySelector("#results"),
  resultCount: document.querySelector("#result-count"),
  interactionCount: document.querySelector("#interaction-count"),
  diagnosisCount: document.querySelector("#diagnosis-count"),
  diagnosisTree: document.querySelector("#diagnosis-tree"),
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function asArray(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, " ")
    .trim()
    .toLowerCase();
}

function truncateText(value, maxLength = 180) {
  const text = String(value ?? "").trim();
  return text.length > maxLength ? `${text.slice(0, maxLength).trim()}...` : text;
}

async function fetchJson(path) {
  let response;
  try {
    response = await fetch(path);
  } catch (error) {
    throw new Error(`Network error while loading ${path}: ${error.message}`);
  }

  if (!response.ok) {
    throw new Error(`Request failed: ${path} (${response.status})`);
  }

  try {
    return await response.json();
  } catch (error) {
    throw new Error(`Invalid JSON from ${path}: ${error.message}`);
  }
}

function buildSearchText(medication) {
  return [
    medication.genericName,
    medication.sourceNameEn,
    medication.medDrugId,
    medication.atcCode,
    medication.rxnormId,
    medication.ndcCode,
    medication.digemidId,
    medication.drugClass,
    ...asArray(medication.brandNames),
    ...asArray(medication.routeOfAdministration),
    ...asArray(medication.indications),
    ...asArray(medication.contraindications),
    ...asArray(medication.relatedInteractions),
  ]
    .filter(Boolean)
    .join(" ");
}

function buildFuseIndex(medications) {
  if (typeof Fuse === "undefined") {
    return {
      search(term) {
        const normalized = normalizeText(term);
        return medications
          .filter((medication) => normalizeText(buildSearchText(medication)).includes(normalized))
          .map((medication) => ({ item: medication, score: 0.3 }));
      },
    };
  }

  return new Fuse(medications, {
    includeScore: true,
    ignoreDiacritics: true,
    ignoreLocation: true,
    threshold: 0.34,
    keys: [
      { name: "genericName", weight: 0.36 },
      { name: "sourceNameEn", weight: 0.18 },
      { name: "brandNames", weight: 0.18 },
      { name: "medDrugId", weight: 0.1 },
      { name: "atcCode", weight: 0.08 },
      { name: "digemidId", weight: 0.06 },
      { name: "drugClass", weight: 0.04 },
    ],
  });
}

function levenshteinDistance(left, right) {
  const rows = Array.from({ length: left.length + 1 }, (_, index) => [index]);

  for (let column = 1; column <= right.length; column += 1) {
    rows[0][column] = column;
  }

  for (let row = 1; row <= left.length; row += 1) {
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      rows[row][column] = Math.min(
        rows[row - 1][column] + 1,
        rows[row][column - 1] + 1,
        rows[row - 1][column - 1] + cost,
      );
    }
  }

  return rows[left.length][right.length];
}

function fuzzyFieldScore(term, value, baseScore) {
  const normalized = normalizeText(value);
  if (!normalized) {
    return Number.POSITIVE_INFINITY;
  }

  if (normalized === term) {
    return baseScore;
  }

  if (normalized.includes(term)) {
    return baseScore + 0.04;
  }

  const candidates = [normalized, ...normalized.split(" ").filter((token) => token.length >= 3)];
  const maxDistance = Math.max(1, Math.floor(term.length * 0.34));
  const bestDistance = Math.min(
    ...candidates.map((candidate) => levenshteinDistance(term, candidate)),
  );

  return bestDistance <= maxDistance
    ? baseScore + bestDistance / Math.max(term.length, 1)
    : Number.POSITIVE_INFINITY;
}

function scoreMedication(medication, term) {
  const nameScores = [
    fuzzyFieldScore(term, medication.genericName, 0),
    fuzzyFieldScore(term, medication.sourceNameEn, 0.02),
    ...asArray(medication.brandNames).map((brand) => fuzzyFieldScore(term, brand, 0.03)),
  ];

  const identifierScores = [
    medication.medDrugId,
    medication.atcCode,
    medication.rxnormId,
    medication.ndcCode,
    medication.digemidId,
  ].map((value) => fuzzyFieldScore(term, value, 0.12));

  return Math.min(...nameScores, ...identifierScores);
}

function medicationMatchesClass(medication) {
  return state.selectedClass === "all" || medication.drugClass === state.selectedClass;
}

function smartSearchMedications() {
  const term = normalizeText(state.searchTerm);
  const scoredResults = state.medications
    .map((medication) => ({ medication, score: scoreMedication(medication, term) }))
    .filter(({ medication, score }) => Number.isFinite(score) && medicationMatchesClass(medication))
    .sort((left, right) => left.score - right.score);

  if (scoredResults.length === 0) {
    return [];
  }

  const bestScore = scoredResults[0].score;
  return scoredResults
    .filter(({ score }) => score <= Math.min(0.42, bestScore + 0.14))
    .map(({ medication }) => medication);
}

function searchMedications() {
  if (!state.fuse || normalizeText(state.searchTerm).length < MIN_SEARCH_LENGTH) {
    return [];
  }

  const smartResults = smartSearchMedications();
  if (smartResults.length > 0) {
    return smartResults;
  }

  return state.fuse
    .search(state.searchTerm)
    .filter((result) => (result.score ?? 1) <= 0.38)
    .map((result) => result.item)
    .filter((medication) => medicationMatchesClass(medication));
}

function renderMedicationCard(medication) {
  const brands = asArray(medication.brandNames).join(", ") || "Sin marcas en muestra";
  const routes = asArray(medication.routeOfAdministration).join(", ") || "n/a";

  return `
    <a class="med-card" href="medication.html?id=${encodeURIComponent(medication.id)}">
      <span class="med-card-main">
        <span class="med-card-title">${escapeHtml(medication.genericName)}</span>
        <span class="med-card-brand">${escapeHtml(brands)}</span>
        <span class="med-card-preview">${escapeHtml(truncateText(asArray(medication.indications).join(" "), 170))}</span>
      </span>
      <span class="med-card-meta">
        <span class="class-badge">${escapeHtml(medication.drugClass)}</span>
        <span class="code-pill">${escapeHtml(medication.atcCode ?? "ATC n/a")}</span>
        <span class="code-pill">${escapeHtml(routes)}</span>
      </span>
    </a>
  `;
}

function renderEmptyResults() {
  if (normalizeText(state.searchTerm).length < MIN_SEARCH_LENGTH) {
    return "";
  }

  return '<div class="empty-state">No se encontraron medicamentos con ese texto.</div>';
}

function countDiagnosisNodes(nodes) {
  return nodes.reduce(
    (total, node) => total + 1 + countDiagnosisNodes(node.children ?? []),
    0,
  );
}

function renderDiagnosisTree(nodes, level = 0) {
  return nodes
    .map(
      (node) => `
        <div class="diagnosis-node" style="--level: ${level}">
          <strong>${escapeHtml(node.code)}</strong>
          <span>${escapeHtml(node.title)}</span>
        </div>
        ${renderDiagnosisTree(node.children ?? [], level + 1)}
      `,
    )
    .join("");
}

function render() {
  try {
    const results = searchMedications();
    const interactionTotal = results.reduce(
      (total, medication) => total + asArray(medication.relatedInteractions).length,
      0,
    );

    elements.resultCount.textContent = results.length;
    elements.interactionCount.textContent = interactionTotal;
    elements.diagnosisCount.textContent = countDiagnosisNodes(state.diagnoses);
    elements.results.innerHTML =
      results.length > 0
        ? results.map((medication) => renderMedicationCard(medication)).join("")
        : renderEmptyResults();
    elements.diagnosisTree.innerHTML = renderDiagnosisTree(state.diagnoses);
  } catch (error) {
    console.error(error);
    elements.results.innerHTML =
      '<div class="empty-state">No se pudieron renderizar los medicamentos.</div>';
  }
}

function populateClassFilter(medications) {
  const classes = [...new Set(medications.map((medication) => medication.drugClass))]
    .filter(Boolean)
    .sort();

  elements.classFilter.replaceChildren(
    Object.assign(document.createElement("option"), {
      value: "all",
      textContent: "Todas las clases",
    }),
    ...classes.map((drugClass) => {
      const option = document.createElement("option");
      option.value = drugClass;
      option.textContent = drugClass;
      return option;
    }),
  );
}

function bindEvents() {
  elements.searchInput.addEventListener("input", (event) => {
    state.searchTerm = event.target.value;
    render();
  });

  elements.classFilter.addEventListener("change", (event) => {
    state.selectedClass = event.target.value;
    render();
  });

  elements.filterToggle.addEventListener("click", () => {
    const isHidden = elements.filterPanel.hasAttribute("hidden");
    elements.filterPanel.toggleAttribute("hidden", !isHidden);
    elements.filterToggle.classList.toggle("is-active", isHidden);
  });

  document.querySelectorAll("[data-recent-search]").forEach((button) => {
    button.addEventListener("click", () => {
      state.searchTerm = button.dataset.recentSearch;
      elements.searchInput.value = state.searchTerm;
      render();
    });
  });

  document.querySelectorAll("[data-future-action]").forEach((button) => {
    button.addEventListener("click", () => {
      button.classList.add("is-pulsing");
      window.setTimeout(() => button.classList.remove("is-pulsing"), 220);
    });
  });
}

function validateMedicationData(medications) {
  if (!Array.isArray(medications)) {
    throw new Error("Medication payload must be an array.");
  }

  const invalid = medications.find(
    (medication) => !medication.id || !medication.genericName || !medication.medDrugId,
  );
  if (invalid) {
    throw new Error("Medication payload has missing required fields.");
  }
}

async function init() {
  try {
    const [medications, diagnoses] = await Promise.all([
      fetchJson("/api/medications"),
      fetchJson("/api/diagnoses"),
    ]);

    validateMedicationData(medications);
    state.medications = medications;
    state.diagnoses = Array.isArray(diagnoses) ? diagnoses : [];
    state.fuse = buildFuseIndex(medications);

    populateClassFilter(medications);
    bindEvents();
    render();
  } catch (error) {
    console.error(error);
    elements.results.innerHTML =
      '<div class="empty-state">No se pudo cargar la API local. Revisa la terminal donde corre npm start.</div>';
  }
}

void init();
