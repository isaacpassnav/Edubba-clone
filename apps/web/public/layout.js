const MODULE_NAV_ITEMS = [
  {
    id: "home",
    label: "Inicio",
    href: "/",
    icon: '<path d="M3 10.5 12 3l9 7.5" /><path d="M5 10v10h14V10" />',
  },
  {
    id: "interactions",
    label: "Interacciones",
    href: "/#interacciones",
    icon: '<path d="M7 7h10" /><path d="M7 17h10" /><path d="m8 7 8 10" />',
  },
  {
    id: "calculators",
    label: "Calculadoras",
    href: "/#calculadoras",
    icon:
      '<rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8" /><path d="M8 11h2" /><path d="M14 11h2" /><path d="M8 15h2" /><path d="M14 15h2" />',
  },
  {
    id: "scales",
    label: "Escalas",
    href: "/#escalas",
    icon:
      '<path d="M8 4h8" /><path d="M9 4 5 20" /><path d="m15 4 4 16" /><path d="M6 16h12" />',
  },
];

const USER_SUMMARY = {
  initials: "IP",
  name: "Isaac Pasapera",
  plan: "Student demo",
};

function iconSvg(paths) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24">${paths}</svg>`;
}

function renderNavItems(activeModule) {
  return MODULE_NAV_ITEMS.map((item) => {
    const active = item.id === activeModule ? " is-active" : "";
    const current = item.id === activeModule ? ' aria-current="page"' : "";
    return `
      <a class="module-link${active}" href="${item.href}"${current}>
        ${iconSvg(item.icon)}
        <span>${item.label}</span>
      </a>
    `;
  }).join("");
}

function renderHeader(activeModule = "home") {
  return `
    <header class="app-header">
      <a class="brand-link" href="/" aria-label="Edubba inicio">
        <span class="brand-mark">E</span>
        <span>Edubba</span>
      </a>

      <nav class="desktop-module-nav" aria-label="Modulos principales">
        ${renderNavItems(activeModule)}
      </nav>

      <div class="desktop-user-card" aria-label="Usuario actual">
        <span class="user-avatar">${USER_SUMMARY.initials}</span>
        <span>
          <strong>${USER_SUMMARY.name}</strong>
          <small>${USER_SUMMARY.plan}</small>
        </span>
      </div>

      <div class="header-menu">
        <button
          id="module-menu-toggle"
          class="menu-toggle"
          type="button"
          aria-label="Abrir menu de modulos"
          aria-expanded="false"
          aria-controls="module-menu"
        >
          ${iconSvg('<path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h16" />')}
        </button>

        <div id="module-menu" class="module-menu" hidden>
          <nav class="module-nav" aria-label="Modulos principales">
            ${renderNavItems(activeModule)}
          </nav>

          <div class="user-card" aria-label="Usuario actual">
            <span class="user-avatar">${USER_SUMMARY.initials}</span>
            <span>
              <strong>${USER_SUMMARY.name}</strong>
              <small>${USER_SUMMARY.plan}</small>
            </span>
          </div>
        </div>
      </div>
    </header>
  `;
}

function renderFooter() {
  const currentYear = new Date().getFullYear();

  return `
    <footer class="site-footer">
      <div>
        <strong>Edubba Clone</strong>
        <span>Referencia educativa. No reemplaza criterio clinico.</span>
      </div>
      <nav aria-label="Footer">
        ${MODULE_NAV_ITEMS.map(
          (item) => `<a href="${item.href}">${item.label}</a>`,
        ).join("")}
      </nav>
      <span>© ${currentYear} Edubba Clone · CSE 310 Module 2</span>
    </footer>
  `;
}

function bindMenu() {
  const toggle = document.querySelector("#module-menu-toggle");
  const menu = document.querySelector("#module-menu");

  if (!toggle || !menu) {
    return;
  }

  function setMenuOpen(open) {
    menu.toggleAttribute("hidden", !open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Cerrar menu de modulos" : "Abrir menu de modulos");
    document.body.classList.toggle("menu-open", open);
  }

  toggle.addEventListener("click", () => {
    setMenuOpen(menu.hasAttribute("hidden"));
  });

  menu.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      setMenuOpen(false);
    }
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest(".header-menu")) {
      setMenuOpen(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      setMenuOpen(false);
    }
  });
}

function renderAppChrome() {
  const headerTarget = document.querySelector("#app-header");
  const footerTarget = document.querySelector("#app-footer");
  const activeModule = headerTarget?.dataset.activeModule ?? "home";

  if (headerTarget) {
    headerTarget.innerHTML = renderHeader(activeModule);
  }

  if (footerTarget) {
    footerTarget.innerHTML = renderFooter();
  }

  bindMenu();
}

window.EdubbaLayout = {
  MODULE_NAV_ITEMS,
  renderAppChrome,
};

renderAppChrome();
