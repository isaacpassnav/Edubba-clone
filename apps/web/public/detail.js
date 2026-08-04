const detailElement = document.querySelector("#drug-detail");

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

function renderPills(items, emptyLabel = "Sin datos") {
  const safeItems = asArray(items);
  if (safeItems.length === 0) {
    return `<li class="muted-pill">${escapeHtml(emptyLabel)}</li>`;
  }

  return safeItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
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

function renderInteractionList(medication, medications) {
  const interactions = asArray(medication.relatedInteractions);
  if (interactions.length === 0) {
    return "<li class=\"muted-pill\">Sin interacciones curadas</li>";
  }

  return interactions
    .map((interaction) => {
      const matchedMedication = medications.find(
        (item) => item.genericName.toLowerCase() === interaction.toLowerCase(),
      );
      const detail = matchedMedication ? ` - ${matchedMedication.drugClass}` : "";
      return `<li>${escapeHtml(interaction)}${escapeHtml(detail)}</li>`;
    })
    .join("");
}

function renderMedicationDetail(medication, medications) {
  const source = medication.source?.file ?? "medications.json";

  detailElement.innerHTML = `
    <article class="drug-profile">
      <header class="profile-header">
        <div>
          <p class="eyebrow">Ficha clinica</p>
          <h1>${escapeHtml(medication.genericName)}</h1>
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
        <ul class="detail-list">${renderInteractionList(medication, medications)}</ul>
      </section>

      ${renderExpandableText("Texto de interacciones", medication.interactionsText, "interactions")}
      ${renderExpandableText("Embarazo y lactancia", medication.lactationSafety, "lactation")}

      <footer class="source-note">Fuente local: ${escapeHtml(source)}</footer>
    </article>
  `;
}

function bindExpanders() {
  detailElement.addEventListener("click", (event) => {
    const button = event.target.closest(".show-more-button");
    if (!button) {
      return;
    }

    const section = button.closest(".expandable-section");
    const isExpanded = section.classList.toggle("is-expanded");
    button.textContent = isExpanded ? "Mostrar menos" : "Mostrar mas";
    button.setAttribute("aria-expanded", String(isExpanded));
  });
}

async function init() {
  try {
    const medicationId = new URLSearchParams(window.location.search).get("id");
    const medications = await fetchJson("/api/medications");
    const medication = medications.find((item) => item.id === medicationId);

    if (!medication) {
      detailElement.innerHTML =
        '<div class="empty-state">No se encontro la ficha solicitada.</div>';
      return;
    }

    renderMedicationDetail(medication, medications);
    bindExpanders();
  } catch (error) {
    console.error(error);
    detailElement.innerHTML =
      '<div class="empty-state">No se pudo cargar la ficha del medicamento.</div>';
  }
}

void init();
