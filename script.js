const MIN_SEARCH_LENGTH = 2;

const state = {
  medications: [],
  diagnoses: [],
  fuse: null,
  searchTerm: "",
  selectedClass: "all",
  selectedMedicationId: null,
};

const elements = {
  apiStatus: document.querySelector("#api-status"),
  searchInput: document.querySelector("#search-input"),
  classFilter: document.querySelector("#class-filter"),
  results: document.querySelector("#results"),
  resultCount: document.querySelector("#result-count"),
  interactionCount: document.querySelector("#interaction-count"),
  diagnosisCount: document.querySelector("#diagnosis-count"),
  diagnosisTree: document.querySelector("#diagnosis-tree"),
  drugDetail: document.querySelector("#drug-detail"),
  filterToggle: document.querySelector("#filter-toggle"),
  filterPanel: document.querySelector("#filter-panel"),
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

function firstText(value, fallback = "No disponible") {
  const text = String(value ?? "").trim();
  return text.length > 0 ? text : fallback;
}

function truncateText(value, maxLength = 180) {
  const text = firstText(value, "");
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength).trim()}...`;
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function setStatus(label, variant) {
  if (!elements.apiStatus) {
    return;
  }
  elements.apiStatus.textContent = label;
  elements.apiStatus.className = `status-pill ${variant}`;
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
    medication.drugClass,
    medication.mechanism,
    medication.posology,
    medication.interactionsText,
    medication.lactationSafety,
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
          .map((medication) => ({ item: medication }));
      },
    };
  }

  return new Fuse(medications, {
    threshold: 0.32,
    ignoreLocation: true,
    ignoreDiacritics: true,
    keys: [
      "genericName",
      "sourceNameEn",
      "medDrugId",
      "atcCode",
      "rxnormId",
      "ndcCode",
      "drugClass",
      "brandNames",
      "routeOfAdministration",
      "indications",
      "contraindications",
      "mechanism",
      "posology",
      "interactionsText",
      "relatedInteractions",
    ],
  });
}

function uniqueDrugClasses(medications) {
  return [...new Set(medications.map((medication) => medication.drugClass))]
    .filter(Boolean)
    .sort();
}

function populateClassFilter(medications) {
  elements.classFilter.replaceChildren(
    Object.assign(document.createElement("option"), {
      value: "all",
      textContent: "Todas las clases",
    }),
  );

  const options = uniqueDrugClasses(medications).map((drugClass) => {
    const option = document.createElement("option");
    option.value = drugClass;
    option.textContent = drugClass;
    return option;
  });

  elements.classFilter.append(...options);
}

function medicationMatchesClass(medication) {
  return state.selectedClass === "all" || medication.drugClass === state.selectedClass;
}

function searchMedications() {
  if (!state.fuse || state.searchTerm.length < MIN_SEARCH_LENGTH) {
    return [];
  }

  return state.fuse
    .search(state.searchTerm)
    .map((result) => result.item)
    .filter((medication) => medicationMatchesClass(medication));
}

function findMedicationById(id) {
  return state.medications.find((medication) => medication.id === id);
}

function findMedicationByName(name) {
  const normalized = normalizeText(name);
  return state.medications.find(
    (medication) => normalizeText(medication.genericName) === normalized,
  );
}

function renderPills(items, emptyLabel = "Sin datos") {
  const safeItems = asArray(items);
  if (safeItems.length === 0) {
    return `<li class="muted-pill">${escapeHtml(emptyLabel)}</li>`;
  }
  return safeItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
}

function renderPreviewList(items, limit = 2) {
  const safeItems = asArray(items);
  if (safeItems.length === 0) {
    return "Sin datos principales.";
  }

  const visible = safeItems.slice(0, limit).join(" ");
  return truncateText(visible, 210);
}

function renderMedicationCard(medication) {
  const brands = asArray(medication.brandNames).join(", ") || "Sin marcas en muestra";
  const routes = asArray(medication.routeOfAdministration).join(", ") || "n/a";

  return `
    <button class="med-card" type="button" data-medication-id="${escapeHtml(medication.id)}">
      <span class="med-card-topline">
        <span class="class-badge">${escapeHtml(medication.drugClass)}</span>
        <span class="code-pill">${escapeHtml(medication.atcCode ?? "ATC n/a")}</span>
      </span>
      <span class="med-card-title">${escapeHtml(medication.genericName)}</span>
      <span class="med-card-brand">${escapeHtml(brands)}</span>
      <span class="med-card-route">Via: ${escapeHtml(routes)}</span>
      <span class="med-card-preview">${escapeHtml(renderPreviewList(medication.indications))}</span>
    </button>
  `;
}

function renderInteractionList(medication) {
  const interactions = asArray(medication.relatedInteractions);
  if (interactions.length === 0) {
    return "<li class=\"muted-pill\">Sin interacciones curadas</li>";
  }

  return interactions
    .map((interaction) => {
      const matchedMedication = findMedicationByName(interaction);
      const detail = matchedMedication ? ` - ${matchedMedication.drugClass}` : "";
      return `<li>${escapeHtml(interaction)}${escapeHtml(detail)}</li>`;
    })
    .join("");
}

function renderAdverseEffects(effects) {
  const safeEffects = asArray(effects);
  if (safeEffects.length === 0) {
    return "<li>No hay eventos adversos en la muestra.</li>";
  }

  return safeEffects
    .map(
      (effect) =>
        `<li><strong>${escapeHtml(effect.classification ?? "event")}:</strong> ${escapeHtml(
          firstText(effect.description),
        )}</li>`,
    )
    .join("");
}

function renderBooleanFlag(label, active) {
  return `<li class="${active ? "flag-on" : "flag-off"}">${escapeHtml(label)}: ${
    active ? "si" : "no"
  }</li>`;
}

function renderListSection(title, items, emptyLabel = "No disponible") {
  return `
    <section class="detail-section">
      <h3>${escapeHtml(title)}</h3>
      <ul class="detail-list">${renderPills(items, emptyLabel)}</ul>
    </section>
  `;
}

function renderExpandableText(title, value, key, maxLength = 520) {
  const text = firstText(value, "");
  if (!text) {
    return `
      <section class="detail-section">
        <h3>${escapeHtml(title)}</h3>
        <p class="muted-text">No disponible.</p>
      </section>
    `;
  }

  const isLong = text.length > maxLength;
  const preview = isLong ? text.slice(0, maxLength).trim() : text;
  const rest = isLong ? text.slice(maxLength) : "";

  return `
    <section class="detail-section expandable-section" data-section-key="${escapeHtml(key)}">
      <h3>${escapeHtml(title)}</h3>
      <p>
        <span>${escapeHtml(preview)}</span><span class="preview-ellipsis">${
          isLong ? "..." : ""
        }</span><span class="more-text">${escapeHtml(rest)}</span>
      </p>
      ${
        isLong
          ? '<button class="show-more-button" type="button" aria-expanded="false">Mostrar mas</button>'
          : ""
      }
    </section>
  `;
}

function renderMedicationDetail(medication) {
  if (!medication) {
    elements.drugDetail.classList.remove("is-visible");
    elements.drugDetail.innerHTML = "";
    return;
  }

  const source = medication.source?.file ?? "medications.json";
  elements.drugDetail.classList.add("is-visible");

  elements.drugDetail.innerHTML = `
    <article class="drug-profile">
      <button class="back-button" type="button" data-clear-detail>Volver a resultados</button>

      <header class="profile-header">
        <div>
          <p class="eyebrow dark">Ficha clinica</p>
          <h2>${escapeHtml(medication.genericName)}</h2>
          <p>${escapeHtml(asArray(medication.brandNames).join(", ") || "Sin marcas en muestra")}</p>
        </div>
        <span class="class-badge strong">${escapeHtml(medication.drugClass)}</span>
      </header>

      <ul class="profile-codes">
        <li><strong>Medex ID</strong><span>${escapeHtml(medication.medDrugId)}</span></li>
        <li><strong>ATC</strong><span>${escapeHtml(medication.atcCode ?? "n/a")}</span></li>
        <li><strong>RxNorm</strong><span>${escapeHtml(medication.rxnormId ?? "n/a")}</span></li>
        <li><strong>NDC</strong><span>${escapeHtml(medication.ndcCode ?? "n/a")}</span></li>
      </ul>

      <ul class="meta-list">
        ${renderBooleanFlag("WHO essential", medication.isEssentialWho)}
        ${renderBooleanFlag("Margen terapeutico estrecho", medication.therapeuticMarginNarrow)}
        <li>Via: ${escapeHtml(asArray(medication.routeOfAdministration).join(", ") || "n/a")}</li>
      </ul>

      ${renderListSection("Indicaciones", medication.indications, "Sin indicaciones")}
      ${renderExpandableText("Mecanismo", medication.mechanism, "mechanism")}
      ${renderExpandableText("Posologia", medication.posology, "posology")}
      ${renderListSection("Contraindicaciones", medication.contraindications, "Sin contraindicaciones")}

      <section class="detail-section">
        <h3>Eventos adversos</h3>
        <ul class="adverse-list">${renderAdverseEffects(medication.adverseEffects)}</ul>
      </section>

      <section class="detail-section warning-section">
        <h3>Interacciones relacionadas</h3>
        <ul class="detail-list">${renderInteractionList(medication)}</ul>
      </section>

      ${renderExpandableText("Texto de interacciones", medication.interactionsText, "interactions")}
      ${renderExpandableText("Embarazo y lactancia", medication.lactationSafety, "lactation")}

      <footer class="source-note">
        Fuente local: ${escapeHtml(source)}
      </footer>
    </article>
  `;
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

function renderEmptyResults() {
  if (state.searchTerm.length < MIN_SEARCH_LENGTH) {
    return "";
  }

  return `
    <div class="empty-state">
      No se encontraron medicamentos con ese texto.
    </div>
  `;
}

function renderResults(results) {
  elements.results.innerHTML =
    results.length > 0
      ? results.map((medication) => renderMedicationCard(medication)).join("")
      : renderEmptyResults();
}

function render() {
  try {
    const results = searchMedications();
    const selectedMedication = findMedicationById(state.selectedMedicationId);
    const interactionTotal = results.reduce(
      (total, medication) => total + asArray(medication.relatedInteractions).length,
      0,
    );

    elements.resultCount.textContent = results.length;
    elements.interactionCount.textContent = interactionTotal;
    elements.diagnosisCount.textContent = countDiagnosisNodes(state.diagnoses);

    renderResults(results);
    renderMedicationDetail(selectedMedication);
    elements.diagnosisTree.innerHTML = renderDiagnosisTree(state.diagnoses);
  } catch (error) {
    console.error(error);
    setStatus("Render error", "error");
    elements.results.innerHTML =
      '<div class="empty-state">No se pudieron renderizar los medicamentos.</div>';
  }
}

function bindEvents() {
  elements.searchInput.addEventListener("input", (event) => {
    state.searchTerm = event.target.value.trim();
    state.selectedMedicationId = null;
    render();
  });

  elements.classFilter.addEventListener("change", (event) => {
    state.selectedClass = event.target.value;
    state.selectedMedicationId = null;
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
      state.selectedMedicationId = null;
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

  elements.results.addEventListener("click", (event) => {
    const card = event.target.closest("[data-medication-id]");
    if (!card) {
      return;
    }

    state.selectedMedicationId = card.dataset.medicationId;
    render();
    elements.drugDetail.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  elements.drugDetail.addEventListener("click", (event) => {
    const clearButton = event.target.closest("[data-clear-detail]");
    if (clearButton) {
      state.selectedMedicationId = null;
      render();
      elements.searchInput.focus();
      return;
    }

    const showMoreButton = event.target.closest(".show-more-button");
    if (!showMoreButton) {
      return;
    }

    const section = showMoreButton.closest(".expandable-section");
    const isExpanded = section.classList.toggle("is-expanded");
    showMoreButton.textContent = isExpanded ? "Mostrar menos" : "Mostrar mas";
    showMoreButton.setAttribute("aria-expanded", String(isExpanded));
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
    setStatus("Ready", "ready");
  } catch (error) {
    console.error(error);
    setStatus("Error", "error");
    elements.results.innerHTML =
      '<div class="empty-state">No se pudo cargar la API local. Revisa la terminal donde corre npm.cmd run module2.</div>';
  }
}

void init();
