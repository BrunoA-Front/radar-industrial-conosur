(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // Configuración
  // ---------------------------------------------------------------------------

  const SECTORS = {
    oilgas: { label: "Oil & Gas", color: "#1D1F22" },
    mineria: { label: "Minería", color: "#B0301C" },
    energia: { label: "Energía", color: "#1257B8" },
  };
  // Marca de color + nombre de cada sector (el color nunca va solo)
  const sectorList = (sectors) => Object.keys(SECTORS).filter((s) => (Array.isArray(sectors) ? sectors.includes(s) : sectors[s]));
  const sectorMarks = (sectors) => sectorList(sectors).map((s) => `<span class="mark" style="--c:${SECTORS[s].color}">${SECTORS[s].label}</span>`).join("");
  const SIGNALS = { rigi: "Menciona RIGI", obra: "Obra o planta nueva", expansion: "Expansión", inversion: "Inversión anunciada" };
  // Pregunta inicial. rx: qué nombra una noticia que le puede servir a ese rubro (sin tildes, español y portugués).
  const RUBROS = {
    metalurgica: { label: "Taller metalúrgico", who: "un taller metalúrgico",
      rx: /planta|fabrica|refiner|refinar|ducto|duto|tanque|compresor|terminal|montaje|usina|eolic|estructura|concentradora|fpso|flng|modul|tuber|canier|perfora|pozo|poco/ },
    montaje: { label: "Construcción y montaje", who: "una empresa de montaje",
      rx: /constru|licita|adjudic|obra|ampli|montaje|planta|usina|instala|inici|piedra fundamental/ },
    ingenieria: { label: "Ingeniería", who: "una empresa de ingeniería",
      rx: /rigi|licita|estudio|factibilidad|ingenieria|engenharia|proyecto|projeto|present|aprob|aprov|evalua|fase|etapa|expan|ampli/ },
    transporte: { label: "Transporte y logística", who: "una empresa de transporte",
      rx: /constru|obra|logistic|transport|puerto|porto|ruta|camino|export|terminal|montaje|eolic|pozo|mina|ducto|duto/ },
    servicios: { label: "Servicios y mantenimiento", who: "una empresa de servicios",
      rx: /puesta en marcha|inaugur|opera|produc|planta|usina|yacimiento|pozo|poco|refiner|refinar|mina|manten|ampli/ },
    equipos: { label: "Venta de equipos", who: "un proveedor de equipos",
      rx: /planta|usina|compresor|bomba|parque|subesta|linea|linha|equip|bateria|turbina|solar|eolic|concentradora|ampli|fabrica|refiner|refinar/ },
    otro: { label: "Otro", who: "", rx: null },
  };
  // Etapa de la obra (la decide scraper/obras.py con la noticia que la prueba)
  const ETAPAS = {
    anunciada: { label: "Anunciada", n: 1 },
    aprobada: { label: "Aprobada", n: 2 },
    contratando: { label: "Contratando", n: 3 },
    construccion: { label: "En construcción", n: 4 },
    terminada: { label: "Terminada", n: 5 },
  };
  // En qué etapas conviene moverse según el rubro. Es un criterio, no un dato: se cambia acá.
  const MOMENTO = {
    ingenieria: ["anunciada", "aprobada", "contratando"],
    metalurgica: ["aprobada", "contratando", "construccion"],
    montaje: ["aprobada", "contratando", "construccion"],
    equipos: ["aprobada", "contratando", "construccion"],
    transporte: ["contratando", "construccion"],
    servicios: ["construccion", "terminada"],
    otro: ["aprobada", "contratando", "construccion"],
  };
  // A qué área conviene hablarle en cada empresa
  const AREA = { ingenieria: "proyectos", montaje: "contratos", transporte: "logística", servicios: "mantenimiento" };
  const RECIENTE = 30;  // días
  const PERIODS = [
    { days: 7, label: "Semana" },
    { days: 30, label: "Mes" },
    { days: 90, label: "3 meses" },
    { days: 0, label: "Todo" },
  ];
  const COUNTRIES = { AR: "Argentina", CL: "Chile", BO: "Bolivia", PY: "Paraguay", UY: "Uruguay", BR: "Brasil" };
  const COUNTRY_TONE = { AR: "#FFC20E", CL: "#F2B200", BO: "#FFCD3A", PY: "#F5B600", UY: "#FFD04A", BR: "#FABB05" };
  const PROV_TONES = ["#FFC20E", "#FFCF45", "#F2B200", "#FFC82A"];

  // Niveles de detalle según el zoom
  const PROV_Z = 4.3;
  const CITY_Z = 6.2;
  const LEVELS = [
    { id: "country", label: "Países", zoom: 2.95, hint: "Acercá para ver provincias." },
    { id: "prov", label: "Provincias", zoom: 5.1, hint: "Acercá más para ver ciudades y polos." },
    { id: "city", label: "Ciudades", zoom: 7.0, hint: "Tocá un punto para ver sus obras." },
  ];
  const DOT_KM = { country: 120, prov: 40, city: 9 };

  // Espesor del bloque y altura de los puntos (en metros) para cada zoom
  const LAND_STOPS = [[2, 300000], [4, 110000], [6, 30000], [8, 7000], [11, 1200]];
  const DOT_STOPS = [[2, 750000], [4, 270000], [6, 75000], [8, 17000], [11, 3000]];
  const LAND = ["interpolate", ["exponential", 1.3], ["zoom"], ...LAND_STOPS.flat()];
  const DOT_HEIGHT = ["interpolate", ["exponential", 1.3], ["zoom"],
    ...LAND_STOPS.flatMap(([z, land], i) => [z, ["+", land, ["*", ["get", "h"], DOT_STOPS[i][1]]]])];

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isMobile = () => matchMedia("(max-width: 860px)").matches;

  // ---------------------------------------------------------------------------
  // Estado y utilidades
  // ---------------------------------------------------------------------------

  const state = {
    items: [],
    places: { countries: {}, provinces: {} },
    updated: null,
    sectors: new Set(Object.keys(SECTORS)),
    period: 90,
    company: null,
    query: "",
    rubro: null,      // respuesta a la pregunta inicial (clave de RUBROS)
    rubroText: "",    // solo para "Otro"
    country: "",
    level: isMobile() ? "prov" : "country",
    view: { type: "ranking", tab: "proyectos" },   // o { type: "zone", level, key } / { type: "company", name }
    contacts: {},
    obras: {},        // ficha de cada obra: nombre, etapa, noticia que la prueba y monto
    groups: { country: [], prov: [], city: [] },
    hasProvinces: false,
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = (iso) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const fmtNum = (n) => n.toLocaleString("es-AR");
  const plural = (n, one, many) => `${fmtNum(n)} ${n === 1 ? one : many}`;
  const daysAgo = (iso) => (Date.now() - Date.parse(iso)) / 86400000;
  const NEW_DAYS = 2;  // "NUEVO" = últimas 48 horas
  const isNew = (it) => daysAgo(it.date) <= NEW_DAYS;
  const contractorsOf = (it) => it.contractors || [];
  // Un hecho contado por diez medios es una sola noticia: todo se cuenta así
  const facts = (items) => new Set(items.map((it) => it.hecho || it.id)).size;
  const countNews = (items) => plural(facts(items), "noticia", "noticias");

  async function getJSON(url) {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
  }

  const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const haystack = (it) => (it._h ??= plain([it.title, it.project, it.city, it.admin1, COUNTRIES[it.country],
    ...it.companies, ...contractorsOf(it), ...it.sectors.map((s) => SECTORS[s].label)].join(" ")));
  const matchesQuery = (it) => plain(state.query).split(/\s+/).every((w) => haystack(it).includes(w));

  // Búsqueda, país y rubro: valen para todas las pestañas y para el mapa
  function fits(it) {
    if (state.query && !matchesQuery(it)) return false;
    if (state.country && it.country !== state.country) return false;
    const rx = state.rubro && RUBROS[state.rubro].rx;
    return !rx || rx.test((it._t ??= plain(`${it.title} ${it.summary || ""}`)));
  }

  function passes(it) {
    if (!fits(it)) return false;
    if (!it.sectors.some((s) => state.sectors.has(s))) return false;
    if (state.period && daysAgo(it.date) > state.period) return false;
    if (state.company && !it.companies.includes(state.company) && !contractorsOf(it).includes(state.company)) return false;
    return true;
  }

  // ---------------------------------------------------------------------------
  // Agrupación por nivel
  // ---------------------------------------------------------------------------

  function newGroup(key, level, label, where, lat, lon) {
    return { key, level, label, where, lat, lon, items: [], sectors: {}, companies: {}, contractors: {}, rigi: 0, fresh: 0 };
  }
  function addTo(g, it) {
    g.items.push(it);
    it.sectors.forEach((s) => { g.sectors[s] = (g.sectors[s] || 0) + 1; });
    it.companies.forEach((c) => { g.companies[c] = (g.companies[c] || 0) + 1; });
    contractorsOf(it).forEach((c) => { g.contractors[c] = (g.contractors[c] || 0) + 1; });
    if (it.signals.includes("rigi")) g.rigi += 1;
    if (isNew(it)) g.fresh += 1;
  }

  function buildGroups() {
    const country = new Map(), prov = new Map(), city = new Map();
    const C = state.places.countries, P = state.places.provinces;
    for (const it of state.items) {
      if (!passes(it)) continue;
      const cn = COUNTRIES[it.country] || it.country;
      // país
      if (!country.has(it.country)) {
        const c = C[it.country] || { lat: it.lat, lon: it.lon };
        country.set(it.country, newGroup(it.country, "country", cn, "", c.lat, c.lon));
      }
      addTo(country.get(it.country), it);

      // provincia (las notas que solo nombran el país quedan en el centro del país)
      const pk = it.admin1 ? `${it.country}|${it.admin1}` : `${it.country}|*`;
      if (!prov.has(pk)) {
        const p = it.admin1 ? (P[pk] || [it.lat, it.lon]) : [C[it.country]?.lat ?? it.lat, C[it.country]?.lon ?? it.lon];
        prov.set(pk, newGroup(pk, "prov", it.admin1 || `${cn} (sin provincia precisa)`, it.admin1 ? cn : "", p[0], p[1]));
      }
      addTo(prov.get(pk), it);

      // ciudad (las que no nombran ciudad quedan en el centro de su provincia)
      const ck = it.city ? `${it.country}|${it.admin1}|${it.city}` : pk;
      if (!city.has(ck)) {
        const base = prov.get(pk);
        city.set(ck, it.city
          ? newGroup(ck, "city", it.city, `${it.admin1}, ${cn}`, it.lat, it.lon)
          : newGroup(ck, "city", it.admin1 ? `${it.admin1} (sin ciudad precisa)` : base.label, it.admin1 ? cn : "", base.lat, base.lon));
      }
      addTo(city.get(ck), it);
    }
    [country, prov, city].forEach((m) => m.forEach((g) => { g.n = facts(g.items); }));
    const sort = (m) => [...m.values()].sort((a, b) => b.n - a.n);
    state.groups = { country: sort(country), prov: sort(prov), city: sort(city) };
  }

  function topSector(g) {
    return Object.keys(SECTORS).filter((s) => state.sectors.has(s)).sort((a, b) => (g.sectors[b] || 0) - (g.sectors[a] || 0))[0];
  }
  function topCompanies(g, n = 4) {
    return Object.entries(g.companies).sort((a, b) => b[1] - a[1]).slice(0, n).map((e) => e[0]);
  }

  // ---------------------------------------------------------------------------
  // Pantalla de inicio
  // ---------------------------------------------------------------------------

  const ready = loadData();

  // lat/lon -> posición dentro del círculo del radar (0 a 100)
  const project = (lon, lat) => [50 + ((lon + 59) * 0.92 / 74) * 100, 50 - ((lat + 24) / 74) * 100];

  function drawScopeMap(geo) {
    const ring = (pts) => "M" + pts.map(([lon, lat]) => project(lon, lat).map((n) => n.toFixed(2)).join(" ")).join("L") + "Z";
    const paths = (geo?.features || []).map((f) => {
      const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      return `<path class="${f.properties.focus ? "focus" : ""}" d="${polys.map((q) => ring(q[0])).join("")}"/>`;
    }).join("");
    $("scope-map").innerHTML = `${paths}<g class="rings">${[12, 24, 36, 49.5].map((n) => `<circle cx="50" cy="50" r="${n}"/>`).join("")}
      <path d="M50 .5V99.5M.5 50H99.5"/></g>`;
  }

  function placeBlips(points) {
    const box = $("blips");
    box.innerHTML = "";
    points.slice(0, 60).forEach((p, i) => {
      const [x, y] = project(p.lon, p.lat);
      if (Math.hypot(x - 50, y - 50) > 49) return;
      const b = document.createElement("span");
      b.className = "blip";
      b.style.left = `${x}%`;
      b.style.top = `${y}%`;
      b.style.setProperty("--c", SECTORS[topSector(p)]?.color || "#1D1F22");
      // aparece cuando el barrido pasa por su ángulo
      const angle = (Math.atan2(x - 50, -(y - 50)) * 180 / Math.PI + 360) % 360;
      b.style.animationDelay = `${(angle / 360) * 2.2 + Math.floor(i / 20) * 2.2}s`;
      box.appendChild(b);
    });
  }

  function countUp(el, to, ms) {
    if (reducedMotion || to === 0) { el.textContent = fmtNum(to); return Promise.resolve(); }
    return new Promise((done) => {
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / ms);
        el.textContent = fmtNum(Math.round(to * (1 - Math.pow(1 - k, 3))));
        k < 1 ? requestAnimationFrame(step) : done();
      };
      requestAnimationFrame(step);
    });
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, reducedMotion ? Math.min(ms, 120) : ms));

  async function logLine(text, value, ms = 650) {
    const li = document.createElement("li");
    li.innerHTML = `<span>${esc(text)}</span><b>0</b>`;
    $("log").appendChild(li);
    await countUp(li.querySelector("b"), value, ms);
    li.classList.add("done");
    await wait(220);
  }

  // --- Pregunta inicial: qué oportunidades le sirven a quien entra ---------------

  const ask = { rubro: null, sectors: new Set(), country: "" };

  const RUBRO_VACIO = "elegí tu rubro";
  // Cada desplegable mide lo que mide su texto, para que la frase se lea de corrido
  function fitSelect(el) {
    const probe = document.createElement("span");
    probe.className = "probe";
    probe.textContent = el.options[el.selectedIndex]?.textContent || "";
    el.after(probe);
    el.style.width = `calc(${Math.ceil(probe.getBoundingClientRect().width)}px + 0.62em)`;
    probe.remove();
  }
  function renderAsk() {
    const rubro = $("ask-rubro"), pais = $("ask-pais");
    rubro.innerHTML = `<option value="">${RUBRO_VACIO}</option>` + Object.entries(RUBROS)
      .map(([k, v]) => `<option value="${k}">${v.who || "otra cosa:"}</option>`).join("");
    pais.innerHTML = `<option value="">toda la región</option>` + Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
    rubro.value = ask.rubro || "";
    pais.value = ask.country;
    $("ask-sector").replaceChildren(...Object.entries(SECTORS).map(([k, v]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pick";
      b.textContent = v.label;
      b.setAttribute("aria-pressed", String(ask.sectors.has(k)));
      b.addEventListener("click", () => {
        ask.sectors.has(k) ? ask.sectors.delete(k) : ask.sectors.add(k);
        b.setAttribute("aria-pressed", String(ask.sectors.has(k)));
        $("ask-error").hidden = true;
      });
      return b;
    }));
    $("ask-otro").hidden = ask.rubro !== "otro";
    [rubro, pais].forEach(fitSelect);
  }

  const joinY = (list) => list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} y ${list[list.length - 1]}`;
  const who = () => state.rubro === "otro" ? `“${state.rubroText}”` : RUBROS[state.rubro].who;
  // "un taller metalúrgico que apunta a oil & gas y minería en Argentina"
  function profileText() {
    const secs = Object.keys(SECTORS).filter((s) => state.sectors.has(s)).map((s) => SECTORS[s].label.toLowerCase());
    return `${who()} que apunta a ${joinY(secs)}${state.country ? ` en ${COUNTRIES[state.country]}` : ""}`;
  }
  const opportunities = () => buildProjects(state.items.filter(passes)).filter(isOpen);

  // Clarity se carga recién cuando la persona acepta los términos (ver terminos.html)
  const TERMS = "2026-12-28-2";  // cambiar la fecha si cambian los términos: se vuelve a pedir la aceptación
  const CLARITY_ID = "zni5vek9ne";  // el mismo proyecto que la web personal: filtrar por /radar-industrial-conosur/
  function hasAccepted() {
    try { return localStorage.getItem("radar-terminos") === TERMS; } catch { return false; }
  }
  function acceptTerms() {
    try { localStorage.setItem("radar-terminos", TERMS); } catch { /* sin almacenamiento: vale para esta visita */ }
    loadClarity();
  }
  function loadClarity() {
    if (window.clarity || location.hostname !== "brunoa-front.github.io") return;
    window.clarity = function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
    window.clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.clarity.ms/tag/${CLARITY_ID}`;
    document.head.appendChild(s);
  }
  function askError(text) {
    $("ask-error").textContent = text;
    $("ask-error").hidden = !text;
    return Boolean(text);
  }
  const NEED_TERMS = "Para seguir, aceptá los términos y condiciones.";

  function track(name, tags = {}) {
    if (typeof window.clarity !== "function") return;
    Object.entries(tags).forEach(([k, v]) => window.clarity("set", k, v));
    window.clarity("event", name);
  }

  function submitAsk(e) {
    e?.preventDefault();
    const text = $("ask-otro").value.trim();
    const missing = !ask.rubro ? "Elegí a qué se dedica tu empresa."
      : ask.rubro === "otro" && !text ? "Contanos qué hace tu empresa."
      : !ask.sectors.size ? "Elegí al menos un tipo de proyecto." : !$("accept").checked ? NEED_TERMS : "";
    if (askError(missing)) {
      (!ask.rubro ? $("ask-rubro") : ask.rubro === "otro" && !text ? $("ask-otro")
        : !ask.sectors.size ? $("ask-sector").firstElementChild : $("accept")).focus();
      return;
    }
    acceptTerms();
    Object.assign(state, { rubro: ask.rubro, rubroText: text, sectors: new Set(ask.sectors), country: ask.country, period: 90 });
    const params = new URLSearchParams({ sectores: [...ask.sectors].join(",") });
    if (ask.rubro !== "otro") params.set("soy", ask.rubro);
    if (ask.country) params.set("pais", ask.country);
    history.replaceState(null, "", ask.rubro === "otro" ? location.pathname : `?${params}`);
    track("busco_oportunidades", { rubro: ask.rubro, sectores: [...ask.sectors].sort().join(","), pais: ask.country || "region" });
    startRadar();
  }

  function clearProfile() {
    Object.assign(state, { rubro: null, rubroText: "", country: "", sectors: new Set(Object.keys(SECTORS)), period: 90 });
    history.replaceState(null, "", location.pathname);
  }

  function resetView() {
    showPane("list");
    state.company = null;
    state.query = "";
    $("q").value = "";
    state.view = { type: "ranking", tab: "proyectos" };
    update();
  }

  let run = 0;  // descarta la animación anterior si se sale o se vuelve a buscar
  async function startRadar() {
    const mine = ++run;
    $("ask").hidden = true;
    $("log").hidden = false;
    $("log").innerHTML = "";
    $("intro").classList.add("searching");
    $("scope").classList.add("scanning");
    $("blips").innerHTML = "";
    const skip = document.createElement("button");
    skip.type = "button";
    skip.className = "skip";
    skip.id = "skip";
    skip.textContent = "Saltar animación";
    skip.addEventListener("click", reveal);
    $("skip")?.remove();
    $("log").after(skip);

    await ready;
    if (mine !== run) return;
    // si en 3 meses no hay nada, se busca en todo el historial
    if (state.rubro && !opportunities().length) state.period = 0;
    resetView();
    placeBlips(state.groups.city);
    const items = state.items.filter(passes);
    await logLine("Noticias leídas", state.items.length, 500);
    if (mine !== run) return;
    await logLine("Repetidas que no cuento", state.items.length - facts(state.items), 500);
    if (mine !== run) return;
    await logLine(state.rubro ? "Noticias que te pueden servir" : "Noticias de los últimos 3 meses", facts(items), 500);
    if (mine !== run) return;
    const n = opportunities().length;
    const fin = document.createElement("li");
    fin.className = "final done";
    fin.innerHTML = state.rubro
      ? `<p class="result" data-clarity-mask="true">${n ? `El radar detectó ${plural(n, "oportunidad", "oportunidades")} para ${esc(profileText())}` : `Por ahora no hay oportunidades para ${esc(profileText())}`}</p>`
      : `<span>${state.items.length ? "Listo. Armando el mapa…" : "Todavía no hay noticias cargadas."}</span>`;
    $("log").appendChild(fin);
    await new Promise((r) => setTimeout(r, state.rubro ? 2600 : 500));
    if (mine === run) reveal();
  }

  function reopenAsk() {
    run++;
    revealed = false;
    ask.rubro = state.rubro;
    ask.country = state.country;
    ask.sectors = new Set(state.rubro ? state.sectors : []);
    $("ask").hidden = false;
    $("intro").classList.remove("searching");
    $("log").hidden = true;
    $("skip")?.remove();
    $("scope").classList.remove("scanning");
    renderAsk();
    $("intro").classList.remove("gone");
    $("app").setAttribute("aria-hidden", "true");
    $("app").inert = true;
    $("intro").scrollTop = 0;
    $("ask-rubro").focus();
  }

  // Link directo: ?soy=metalurgica&sectores=oilgas,mineria&pais=AR
  function askFromURL() {
    const q = new URLSearchParams(location.search);
    const secs = (q.get("sectores") || "").split(",").filter((s) => Object.hasOwn(SECTORS, s));
    const soy = q.get("soy");
    if (Object.hasOwn(RUBROS, soy || "") && soy !== "otro") ask.rubro = soy;
    ask.sectors = new Set(secs);
    if (Object.hasOwn(COUNTRIES, q.get("pais") || "")) ask.country = q.get("pais");
    renderAsk();
    // quien ya aceptó entra directo; si no, encuentra la frase completa y solo le falta aceptar
    $("accept").checked = hasAccepted();
    if (hasAccepted()) loadClarity();
    if (ask.rubro && secs.length && hasAccepted()) submitAsk();
  }

  let revealed = false;
  function flyHome() {
    map.resize();
    map.flyTo({ center: isMobile() ? [-61, -27] : [-60, -30], zoom: isMobile() ? 2.15 : 2.95, pitch: tilt(), bearing: -12, duration: reducedMotion ? 0 : 3200, essential: true });
  }
  function reveal() {
    if (revealed) return;
    revealed = true;
    $("intro").classList.add("gone");
    run++;
    $("app").setAttribute("aria-hidden", "false");
    $("app").inert = false;
    focusTitle();
    if (map && map.loaded()) flyHome();
    if (!state.items.length) {
      showNotice("Todavía no hay noticias", "La recolección automática corre todos los días. Volvé a entrar más tarde.");
    }
  }

  // ---------------------------------------------------------------------------
  // Mapa
  // ---------------------------------------------------------------------------

  let map = null;
  let makeMap = () => {};
  const tilt = () => (isMobile() ? 34 : 52);  // en pantallas altas, más inclinación corta el fondo del mapa

  // Celular: lista o mapa, uno por vez y a pantalla completa
  function showPane(pane) {
    const isMap = pane === "map";
    $("app").classList.toggle("show-map", isMap);
    $("pane-list").setAttribute("aria-pressed", String(!isMap));
    $("pane-map").setAttribute("aria-pressed", String(isMap));
    $("spot").hidden = true;
    toggleFilters(false);
    if (isMap) makeMap();
  }
  function toggleFilters(open) {
    $("top").classList.toggle("open", open);
    $("filters-open").setAttribute("aria-expanded", String(open));
  }
  // Al tocar una columna en el celular: resumen corto y botón para ver sus obras
  function showSpot(g) {
    $("spot").innerHTML = `<div><strong>${esc(g.label)}</strong><span>${plural(g.n, "noticia", "noticias")}</span></div>
      <button type="button" class="start" id="spot-go">Ver obras</button>`;
    $("spot").hidden = false;
    $("spot-go").addEventListener("click", () => { showPane("list"); focusTitle(); });
  }
  let hovered = null;
  const countryMarkers = [];

  function circle(lon, lat, km, steps = 28) {
    const coords = [];
    const dLat = km / 110.57;
    const dLon = km / (111.32 * Math.cos((lat * Math.PI) / 180));
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * 2 * Math.PI;
      coords.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
    }
    return [coords];
  }

  function dotsGeoJSON(level) {
    const groups = state.groups[level];
    const max = Math.max(1, ...groups.map((g) => g.n));
    return {
      type: "FeatureCollection",
      features: groups.map((g, id) => {
        const k = Math.sqrt(g.n / max);
        return {
          type: "Feature",
          id,
          properties: { h: 0.12 + 0.88 * k, color: SECTORS[topSector(g)].color },
          geometry: { type: "Polygon", coordinates: circle(g.lon, g.lat, DOT_KM[level] * (0.75 + 0.45 * k)) },
        };
      }),
    };
  }

  function initMap(paises, provincias) {
    try {
      map = new maplibregl.Map({
        container: "map",
        style: {
          version: 8,
          sources: {},
          layers: [{ id: "fondo", type: "background", paint: { "background-color": "#DDE1E2" } }],
        },
        center: [-62, -22],
        zoom: 1.9,
        pitch: 20,
        bearing: 0,
        minZoom: 1.3,
        maxZoom: 11,
        maxPitch: 70,
        maxBounds: [[-140, -70], [-10, 40]],
        attributionControl: false,
      });
    } catch (err) {
      showNotice("Tu navegador no puede mostrar el mapa 3D", "Hace falta WebGL. Probá con Chrome, Edge o Firefox actualizados.");
      console.error(err);
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "Mapa base: Natural Earth" }), "bottom-right");

    map.on("load", () => {
      map.setLight({ anchor: "viewport", color: "#ffffff", intensity: 0.5, position: [1.4, 200, 35] });

      if (paises) {
        map.addSource("paises", { type: "geojson", data: paises });
        map.addLayer({
          id: "paises-otros", type: "fill-extrusion", source: "paises",
          filter: ["!", ["get", "focus"]],
          paint: { "fill-extrusion-color": "#B9C0C2", "fill-extrusion-height": LAND, "fill-extrusion-base": 0, "fill-extrusion-vertical-gradient": true },
        });
        map.addLayer({
          id: "paises-foco", type: "fill-extrusion", source: "paises",
          filter: ["get", "focus"],
          ...(provincias ? { maxzoom: PROV_Z } : {}),
          paint: {
            "fill-extrusion-color": ["match", ["get", "iso"], ...Object.entries(COUNTRY_TONE).flat(), "#FFC20E"],
            "fill-extrusion-height": LAND, "fill-extrusion-base": 0, "fill-extrusion-vertical-gradient": true,
          },
        });
      }
      if (provincias) {
        map.addSource("provincias", { type: "geojson", data: provincias });
        map.addLayer({
          id: "provincias", type: "fill-extrusion", source: "provincias", minzoom: PROV_Z,
          paint: {
            "fill-extrusion-color": ["match", ["get", "tone"], 0, PROV_TONES[0], 1, PROV_TONES[1], 2, PROV_TONES[2], PROV_TONES[3]],
            "fill-extrusion-height": LAND, "fill-extrusion-base": 0, "fill-extrusion-vertical-gradient": true,
          },
        });
      }

      const ranges = { country: [0, PROV_Z], prov: [PROV_Z, CITY_Z], city: [CITY_Z, 24] };
      for (const level of ["country", "prov", "city"]) {
        map.addSource(`dots-${level}`, { type: "geojson", data: dotsGeoJSON(level) });
        map.addLayer({
          id: `dots-${level}`, type: "fill-extrusion", source: `dots-${level}`,
          minzoom: ranges[level][0], maxzoom: ranges[level][1],
          paint: {
            "fill-extrusion-color": ["case", ["boolean", ["feature-state", "hover"], false], "#FFFFFF", ["get", "color"]],
            "fill-extrusion-base": LAND,
            "fill-extrusion-height": DOT_HEIGHT,
            "fill-extrusion-vertical-gradient": true,
          },
        });
        map.on("mousemove", `dots-${level}`, (e) => onHover(level, e));
        map.on("mouseleave", `dots-${level}`, clearHover);
        map.on("click", `dots-${level}`, (e) => {
          if (isMobile()) return;  // en el celular lo resuelve onTap
          clearHover();
          const g = state.groups[level][e.features[0].id];
          if (g) openZone(level, g.key, true);
        });
      }

      // nombres de los 6 países en la vista lejana
      Object.entries(COUNTRIES).forEach(([iso, name]) => {
        const c = state.places.countries[iso];
        if (!c) return;
        const el = document.createElement("div");
        el.className = "country-label";
        el.textContent = name;
        countryMarkers.push(new maplibregl.Marker({ element: el, anchor: "top", offset: [0, 14] }).setLngLat([c.lon, c.lat]).addTo(map));
      });

      map.on("click", onTap);
      map.on("zoom", onZoom);
      map.on("movestart", (e) => { if (e.originalEvent === undefined) clearHover(); });
      onZoom();
      refreshNewPins();
      if (revealed) flyHome();
    });
  }

  function refreshDots() {
    if (!map || !map.getSource("dots-country")) return;
    clearHover();
    for (const level of ["country", "prov", "city"]) map.getSource(`dots-${level}`).setData(dotsGeoJSON(level));
    refreshNewPins();
  }

  const newPins = [];
  function refreshNewPins() {
    newPins.splice(0).forEach((m) => m.remove());
    refreshNames();
    if (!map) return;
    for (const g of state.groups[state.level]) {
      if (!g.fresh) continue;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "new-pin";
      el.textContent = `${plural(g.fresh, "nueva", "nuevas")}`;
      el.title = `${g.label}: ${plural(g.fresh, "noticia nueva", "noticias nuevas")} en 48 h`;
      el.addEventListener("click", () => openZone(state.level, g.key, true));
      newPins.push(new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -10] }).setLngLat([g.lon, g.lat]).addTo(map));
      el.setAttribute("aria-label", `${el.textContent} en ${g.label}`);  // el mapa pone "Map marker" si no
    }
  }

  // Con el dedo no hace falta acertarle justo: toma la columna más cercana al toque
  // En el celular no hay cursor para averiguar qué es cada columna: las principales llevan su nombre
  const names = [];
  function refreshNames() {
    names.splice(0).forEach((m) => m.remove());
    if (!map || !isMobile() || state.level === "country") return;
    for (const g of state.groups[state.level].filter((x) => !x.label.includes("(sin ")).slice(0, 14)) {
      const el = document.createElement("div");
      el.className = "country-label";
      el.textContent = g.label;
      names.push(new maplibregl.Marker({ element: el, anchor: "top", offset: [0, 12] }).setLngLat([g.lon, g.lat]).addTo(map));
    }
  }

  function onTap(e) {
    if (!isMobile()) return;
    const level = state.level, src = `dots-${level}`;
    let best = null, dist = 46;
    for (const g of state.groups[level]) {
      const p = map.project([g.lon, g.lat]);
      const d = Math.hypot(p.x - e.point.x, p.y - e.point.y);
      if (d < dist) { best = g; dist = d; }
    }
    if (!best) {
      const f = map.queryRenderedFeatures(e.point, { layers: [src] })[0];
      if (f) best = state.groups[level][f.id];
    }
    if (best) openZone(level, best.key, true); else $("spot").hidden = true;
  }

  function onZoom() {
    const z = map.getZoom();
    const level = z < PROV_Z ? "country" : z < CITY_Z ? "prov" : "city";
    countryMarkers.forEach((m) => { m.getElement().style.display = level === "country" ? "" : "none"; });
    if (level !== state.level) {
      state.level = level;
      refreshNewPins();
      renderLevels();
      if (state.view.type === "ranking") renderDrawer();
    }
  }

  // --- Tooltip -----------------------------------------------------------------

  function onHover(level, e) {
    const f = e.features[0];
    if (!f) return;
    map.getCanvas().style.cursor = "pointer";
    const src = `dots-${level}`;
    if (!hovered || hovered.src !== src || hovered.id !== f.id) {
      clearHover(false);
      hovered = { src, id: f.id };
      map.setFeatureState({ source: src, id: f.id }, { hover: true });
      const g = state.groups[level][f.id];
      if (g) $("tip").innerHTML = tipHTML(g);
    }
    if (isMobile()) return;
    const tip = $("tip");
    tip.hidden = false;
    const { x, y } = e.point;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    const W = map.getContainer().clientWidth;
    tip.style.left = `${Math.min(x + 16, W - w - 12)}px`;
    tip.style.top = `${Math.max(12, y - h - 14)}px`;
  }

  function clearHover(hideTip = true) {
    if (hovered && map.getSource(hovered.src)) map.setFeatureState({ source: hovered.src, id: hovered.id }, { hover: false });
    hovered = null;
    if (hideTip !== false) {
      $("tip").hidden = true;
      if (map) map.getCanvas().style.cursor = "";
    }
  }

  function sectorRows(g) {
    return Object.keys(SECTORS).filter((s) => g.sectors[s] && state.sectors.has(s))
      .sort((a, b) => g.sectors[b] - g.sectors[a])
      .map((s) => `<div style="--c:${SECTORS[s].color}"><i></i>${SECTORS[s].label}<b>${g.sectors[s]}</b></div>`).join("");
  }

  function tipHTML(g) {
    const cos = topCompanies(g);
    const more = Object.keys(g.companies).length - cos.length;
    return `<h3>${esc(g.label)}</h3>
      ${g.where ? `<div class="where">${esc(g.where)}</div>` : ""}
      <div class="sec">${sectorRows(g)}</div>
      <div class="co">${cos.length ? `Empresas: <strong>${esc(cos.join(", "))}</strong>${more > 0 ? ` y ${more} más` : ""}` : "Empresas: no identificadas en las notas"}</div>
      ${Object.keys(g.contractors).length ? `<div class="co">Contratistas: <strong>${esc(Object.keys(g.contractors).slice(0, 3).join(", "))}</strong></div>` : ""}
      ${g.fresh ? `<div class="co fresh">${plural(g.fresh, "nueva en 48 h", "nuevas en 48 h")}</div>` : ""}
      ${g.rigi ? `<div class="co">${plural(g.rigi, "noticia menciona", "noticias mencionan")} RIGI</div>` : ""}
      <div class="cta">${plural(g.n, "noticia", "noticias")}. Clic para ver proyectos y contactos.</div>`;
  }

  // ---------------------------------------------------------------------------
  // Controles
  // ---------------------------------------------------------------------------

  function renderFilters() {
    $("f-sector").replaceChildren(...Object.entries(SECTORS).map(([k, v]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.style.setProperty("--c", v.color);
      b.setAttribute("aria-pressed", String(state.sectors.has(k)));
      b.innerHTML = `<i></i>${esc(v.label)}`;
      b.addEventListener("click", () => {
        if (state.sectors.has(k) && state.sectors.size === 1) return; // siempre al menos uno
        state.sectors.has(k) ? state.sectors.delete(k) : state.sectors.add(k);
        update();
      });
      return b;
    }));
    $("f-period").replaceChildren(...PERIODS.map((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = p.label;
      b.setAttribute("aria-pressed", String(state.period === p.days));
      b.addEventListener("click", () => { state.period = p.days; update(); });
      return b;
    }));
  }

  function renderLevels() {
    $("levels").replaceChildren(...LEVELS.map((l) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = l.label;
      b.setAttribute("aria-pressed", String(state.level === l.id));
      b.addEventListener("click", () => {
        if (!map) return;
        // al bajar de nivel, centrar en la zona más activa del nivel actual
        const order = LEVELS.map((x) => x.id);
        const deeper = order.indexOf(l.id) > order.indexOf(state.level);
        const top = state.groups[state.level][0];
        const opts = { zoom: l.zoom, pitch: tilt(), duration: reducedMotion ? 0 : 1400 };
        if (l.id === "country") { opts.center = [-60, -30]; if (isMobile()) opts.zoom = 2.15; }
        else if (deeper && top) opts.center = [top.lon, top.lat];
        map.easeTo(opts);
      });
      return b;
    }));
    $("level-hint").textContent = LEVELS.find((l) => l.id === state.level).hint;
  }

  function renderStatus() {
    const n = facts(state.items.filter(passes));
    $("updated").textContent = `${plural(n, "noticia", "noticias")}${state.updated ? `, actualizado el ${fmtDate(state.updated)}` : ""}`;
  }

  // ---------------------------------------------------------------------------
  // Panel lateral
  // ---------------------------------------------------------------------------

  function splitBar(sectors) {
    const total = Object.values(sectors).reduce((a, b) => a + b, 0) || 1;
    return `<span class="sector-split">${Object.keys(SECTORS).filter((s) => sectors[s])
      .map((s) => `<i style="--c:${SECTORS[s].color};width:${(100 * sectors[s] / total).toFixed(1)}%"></i>`).join("")}</span>`;
  }

  function newsList(items) {
    if (!items.length) return `<p class="note">No hay noticias con estos filtros.</p>`;
    const byFact = new Map();
    [...items].sort((a, b) => (a.date < b.date ? 1 : -1)).forEach((it) => {
      const k = it.hecho || it.id;
      byFact.set(k, [...(byFact.get(k) || []), it]);
    });
    const rows = [...byFact.values()].map((list) => {
      const it = list[0];
      const rest = new Set(list.map((x) => x.source)).size - 1;
      return `<li>
      <div class="meta"><span>${fmtDate(it.date)}</span><span>${esc(it.source)}${rest ? ` y ${plural(rest, "medio más", "medios más")}` : ""}</span><span>${esc([it.city, it.admin1, COUNTRIES[it.country]].filter(Boolean).join(", "))}</span></div>
      <a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>
      <div class="tags">${sectorMarks(it.sectors)}${it.signals.map((s) => `<span>${SIGNALS[s]}</span>`).join("")}</div></li>`;
    });
    const FIRST = 8;
    return `<ul class="news">${rows.slice(0, FIRST).join("")}</ul>${rows.length > FIRST
      ? `<details class="more"><summary>Ver ${plural(rows.length - FIRST, "noticia más", "noticias más")}</summary><ul class="news">${rows.slice(FIRST).join("")}</ul></details>` : ""}`;
  }

  // --- Proyectos y contactos ---------------------------------------------------

  const placeOf = (it) => it.city || it.admin1 || COUNTRIES[it.country] || it.country;
  const shortUrl = (u) => u.replace(/^https?:\/\//, "").replace(/\/$/, "");

  function buildProjects(items) {
    const byKey = new Map();
    for (const it of items) {
      const key = it.obra || "";
      if (!byKey.has(key)) {
        const f = state.obras[key] || {};
        byKey.set(key, {
          key, name: f.nombre || "", general: !key, etapa: f.etapa || null, prueba: f.prueba, medios: f.medios || 0,
          previa: f.previa, monto: f.monto || null, varias: f.varias,
          items: [], owners: {}, contractors: {}, sectors: {}, places: {}, rigi: 0, last: it.date, fresh: 0,
        });
      }
      const p = byKey.get(key);
      p.items.push(it);
      it.sectors.forEach((s) => { p.sectors[s] = (p.sectors[s] || 0) + 1; });
      const pl = [it.city, it.admin1, COUNTRIES[it.country]].filter(Boolean).join(", ");
      p.places[pl] = (p.places[pl] || 0) + 1;
      if (it.signals.includes("rigi")) p.rigi += 1;
      if (isNew(it)) p.fresh += 1;
      if (it.date > p.last) p.last = it.date;
    }
    // Quién es la dueña y quién la ejecuta no dependen de los filtros
    for (const it of state.items) {
      const p = it.obra && byKey.get(it.obra);
      if (!p || p.general) continue;
      it.companies.forEach((c) => { p.owners[c] = (p.owners[c] || 0) + 1; });
      contractorsOf(it).forEach((c) => { p.contractors[c] = (p.contractors[c] || 0) + 1; });
    }
    const list = [...byKey.values()];
    list.forEach(judge);
    return list.sort(byChance);
  }

  const topOwner = (p) => Object.entries(p.owners).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  // Para ordenar no se usa cuánta prensa tuvo la obra: se usan tres preguntas, y después la fecha
  const usefulStages = () => MOMENTO[state.rubro] || MOMENTO.otro;
  function judge(p) {
    const who = Object.keys(p.contractors)[0] || topOwner(p);
    p.checks = [
      { ok: usefulStages().includes(p.etapa), yes: "Está en una etapa en la que te pueden contratar", no: p.etapa ? "No está en la etapa que más le sirve a tu rubro" : "" },
      { ok: daysAgo(p.last) <= RECIENTE, yes: "Tuvo noticias en los últimos 30 días", no: "Hace más de un mes que no tiene noticias" },
      { ok: hasContact(who), yes: `Hay un contacto publicado de ${who}`, no: who ? `No encontré un contacto publicado de ${who}` : "Las noticias no nombran a la empresa" },
    ];
    p.score = p.checks.filter((c) => c.ok).length;
  }
  const byChance = (a, b) => (b.score - a.score) || (a.last < b.last ? 1 : -1);
  // Oportunidad: obra con etapa conocida y sin terminar (las terminadas solo le sirven a mantenimiento)
  const isOpen = (p) => Boolean(!p.general && p.etapa && (p.etapa !== "terminada" || usefulStages().includes("terminada")));

  function amountText(p) {
    if (!p.monto) return "";
    const [moneda, millones] = p.monto.split("|");
    return `${moneda} ${fmtNum(Number(millones))} M`;
  }

  // Por dónde empezar: a quién hablarle y qué preguntarle, según la etapa y quién aparece en las noticias
  function firstStep(p) {
    const owner = topOwner(p);
    const builder = Object.keys(p.contractors)[0];
    if (builder && p.etapa !== "terminada") return { name: builder, text: `Hablá con ${builder}: las noticias la nombran como contratista. Preguntale qué piensa subcontratar.` };
    if (!owner) return { name: "", text: "Las noticias no nombran a la empresa. Abrí la que prueba la etapa y buscá quién está detrás." };
    const text = {
      anunciada: `Anotate como proveedor de ${owner}. Todavía no hay obra: sirve para que te conozcan, no para cotizar.`,
      aprobada: `Preguntale a ${owner} qué contratista va a hacer la obra. Es quien después reparte el trabajo.`,
      contratando: `Preguntale a ${owner} quiénes cotizan o quién ganó, y ofrecete como subcontratista.`,
      construccion: `Preguntale a ${owner} quién construye. Las noticias no lo dicen, y es quien subcontrata ahora.`,
      terminada: `Ofrecele mantenimiento a ${owner}: la obra ya funciona.`,
    }[p.etapa] || `Antes de ofrecer algo, averiguá con ${owner} en qué etapa está.`;
    return { name: owner, text };
  }
  function bestContact(name) {
    const c = state.contacts[name];
    if (!hasContact(name)) return "";
    const mail = (c.emails || []).find((e) => e.tipo === "compras") || (c.emails || [])[0];
    if (c.portal) return `<a href="${esc(c.portal)}" target="_blank" rel="noopener">Portal de proveedores de ${esc(name)}</a>`;
    if (mail) return `<a href="mailto:${esc(mail.email)}">${esc(mail.email)}</a>`;
    return `<a href="tel:${esc(c.telefonos[0].replace(/[^\d+]/g, ""))}">${esc(c.telefonos[0])}</a>`;
  }
  function linkedinSearch(name) {
    const area = AREA[state.rubro] || "compras";
    return `<a href="https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${area} ${name}`)}" target="_blank" rel="noopener">Buscar gente de ${area} en LinkedIn</a>`;
  }

  const contractorRole = (name) =>
    state.items.some((it) => contractorsOf(it).includes(name)) && !state.items.some((it) => it.companies.includes(name));

  function hasContact(name) {
    const c = state.contacts[name];
    return Boolean(c && (c.portal || (c.emails && c.emails.length) || (c.telefonos && c.telefonos.length)));
  }

  function contactCard(name, role, big = false) {
    const c = state.contacts[name];
    const roleTag = role === "contratista"
      ? `<span class="role">Contratista</span>`
      : `<span class="role">Empresa</span>`;
    let body;
    if (!hasContact(name)) {
      body = `<p class="none">Sin contacto todavía.${c && c.web
        ? ` Web: <a href="${esc(c.web)}" target="_blank" rel="noopener">${esc(shortUrl(c.web))}</a>`
        : " El robot lo busca en la próxima actualización."}</p>`;
    } else {
      const rows = [];
      if (c.portal) rows.push(`<li><span>Proveedores</span><a href="${esc(c.portal)}" target="_blank" rel="noopener">Portal de la empresa</a></li>`);
      (c.emails || []).forEach((e) => rows.push(`<li><span>${e.tipo === "compras" ? "Compras" : "Mail"}</span><a href="mailto:${esc(e.email)}">${esc(e.email)}</a></li>`));
      (c.telefonos || []).forEach((t) => rows.push(`<li><span>Teléfono</span><a href="tel:${esc(t.replace(/[^\d+]/g, ""))}">${esc(t)}</a></li>`));
      if (c.web) rows.push(`<li><span>Web</span><a href="${esc(c.web)}" target="_blank" rel="noopener">${esc(shortUrl(c.web))}</a></li>`);
      const src = (c.fuentes || [])[0];
      const badge = c.metodo === "web oficial"
        ? `<span class="badge ok">Datos de su web oficial</span>`
        : `<span class="badge warn">Sin verificar (búsqueda automática)</span>`;
      body = `<ul class="contact">${rows.join("")}</ul>
        <p class="src">${badge}${src ? ` <a href="${esc(src)}" target="_blank" rel="noopener">Ver fuente</a>` : ""}${
          c.revisado ? `. Revisado el ${fmtDate(c.revisado + "T12:00:00Z")}` : ""}</p>`;
    }
    return `<div class="ccard${role === "contratista" ? " ring" : ""}${big ? " big" : ""}"><div class="chead"><strong>${esc(name)}</strong>${roleTag}</div>${body}</div>`;
  }

  function stageMark(p) {
    const e = ETAPAS[p.etapa];
    return e ? `<span class="etapa" style="--n:${e.n}"><i></i>${e.label}</span>` : "";
  }
  function stageProof(p) {
    const it = state.items.find((x) => x.id === p.prueba);
    if (!it) return "";
    return `<small>Lo dice <a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.source)}</a>, ${fmtDate(it.date)}. ${p.medios > 1
      ? `${fmtNum(p.medios)} medios la ubican en esta etapa.` : "Es un solo medio: confirmalo antes de llamar."}</small>`;
  }
  function projectCard(p, open) {
    const owners = Object.keys(p.owners);
    const contractors = Object.keys(p.contractors);
    const place = Object.entries(p.places).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    const amount = amountText(p);
    const companyButtons = (list) => list.map((c) => `<button type="button" class="tag link" data-company="${esc(c)}">${esc(c)}</button>`).join(" ");
    const contacts = [
      ...contractors.map((c) => contactCard(c, "contratista")),
      ...owners.map((c) => contactCard(c, "dueño")),
    ].join("");
    const step = firstStep(p);
    return `<details class="proj"${open ? " open" : ""}>
      <summary>
        <span class="ptitle">${esc(p.name)}</span>
        ${amount ? `<span class="pamount">${esc(amount)}</span>` : ""}
        <span class="pmeta">${stageMark(p)}${p.fresh ? `<span class="new">Nuevo</span>` : ""}${sectorMarks(p.sectors)}</span>
        <span class="pmeta">${esc(place)}. ${countNews(p.items)}, la última del ${fmtDate(p.last)}</span>
      </summary>
      <div class="pbody">
        <div class="paso"><h3>Por dónde empezar</h3><p>${esc(step.text)}</p>
          ${step.name ? `<p class="canales">${bestContact(step.name)}${linkedinSearch(step.name)}</p>` : ""}</div>
        <ul class="checks">${p.checks.filter((c) => c.ok || c.no).map((c) => `<li class="${c.ok ? "si" : "no"}"><b>${c.ok ? "Sí" : "No"}</b>${esc(c.ok ? c.yes : c.no)}</li>`).join("")}</ul>
        <dl class="cartel">
          <div><dt>Etapa</dt><dd>${p.etapa ? ETAPAS[p.etapa].label : "Las noticias no la dejan clara"}${p.previa ? ". Una parte anterior ya se terminó" : ""}${stageProof(p)}</dd></div>
          <div><dt>Empresas</dt><dd>${owners.length ? companyButtons(owners) : "Las noticias no las nombran"}</dd></div>
          <div><dt>Contratistas</dt><dd>${contractors.length ? companyButtons(contractors) : "Todavía no aparecen en las noticias"}</dd></div>
          ${amount ? `<div><dt>Monto</dt><dd>${esc(amount)}, el que más citan las noticias</dd></div>` : p.varias ? `<div><dt>Monto</dt><dd>Son varios proyectos con montos distintos: mirá cada noticia</dd></div>` : ""}
          ${p.rigi ? `<div><dt>RIGI</dt><dd>Lo mencionan sus noticias</dd></div>` : ""}
        </dl>
        ${contacts ? `<h3>Contactos</h3>${contacts}` : ""}
        <h3>Noticias</h3>${newsList(p.items)}
      </div>
    </details>`;
  }

  // Aviso de Ingenera: una sola vez, entre las oportunidades, y solo para los rubros a los que les sirve.
  // No aparece mientras falte el número en ingenera-config.js.
  const AD_RUBROS = ["metalurgica", "montaje", "servicios", "equipos"];
  const adHTML = () => (AD_RUBROS.includes(state.rubro) && window.INGENERA_WHATSAPP ? `<aside class="ad" aria-label="Publicidad">
      <small>Publicidad</small>
      <h3>¿Te pidieron ingeniería o montaje y no te alcanzaron las horas?</h3>
      <p>Las obras grandes suelen pedir planos, documentación y montaje. Ingenera te suma ese equipo.</p>
      <a class="start" href="ingenera.html">Quiero estar más preparado</a>
    </aside>` : "");

  function projectList(items, main = false) {
    if (!items.length) return `<p class="note">No hay noticias con estos filtros. Probá con un período más largo.</p>`;
    const all = buildProjects(items);
    const projects = all.filter((p) => !p.general);
    // Notas que no nombran ni proyecto ni empresa: van aparte, para no mostrarlas como una obra
    const loose = all.filter((p) => p.general).flatMap((p) => p.items);
    const fold = (title, sub, html, open = false) => `<details class="proj loose"${open ? " open" : ""}><summary><span class="ptitle">${title}</span>
        <span class="pmeta">${sub}</span></summary><div class="pbody">${html}</div></details>`;
    const cards = (list) => list.map((p) => projectCard(p, projects.length === 1)).join("");
    const others = loose.length ? fold("Otras noticias del sector",
      `${plural(facts(loose), "noticia que no nombra", "noticias que no nombran")} una empresa conocida`, newsList(loose), !projects.length) : "";
    if (!main) return cards(projects) + others;

    const open = projects.filter(isOpen);
    const now = open.filter((p) => p.score === 3), later = open.filter((p) => p.score < 3);
    const done = projects.filter((p) => p.etapa && !isOpen(p)), unknown = projects.filter((p) => !p.etapa);
    const block = (title, sub, list, ad) => (list.length ? `<h3 class="bloque">${title} <span>${fmtNum(list.length)}</span></h3><p class="note small">${sub}</p>`
      + list.map((p, i) => projectCard(p, projects.length === 1) + (ad && i === Math.min(1, list.length - 1) ? adHTML() : "")).join("") : "");
    return block("Empezá por estas", "Están en una etapa en la que te pueden contratar, tuvieron noticias en el último mes y hay un contacto publicado.", now, true)
      + block(now.length ? "Seguilas de cerca" : "Obras abiertas", now.length ? "Les falta alguna de esas tres cosas. Abrí la obra para ver cuál." : "A todas les falta algo: la etapa justa, noticias del último mes o un contacto. Abrí la obra para ver qué.", later, !now.length)
      + (!open.length && projects.length ? `<p class="note">No hay obras abiertas con estos filtros. Probá con un período más largo.</p>` : "")
      + (unknown.length ? fold("Etapa sin confirmar", `${plural(unknown.length, "obra", "obras")}. Las noticias no dicen en qué etapa están`, cards(unknown)) : "")
      + (done.length ? fold("Ya terminadas", `${plural(done.length, "obra", "obras")}. Pueden servir para ofrecer mantenimiento`, cards(done)) : "")
      + others;
  }

  function newsFeed() {
    const base = state.items.filter((it) => fits(it) && it.sectors.some((s) => state.sectors.has(s))
      && (!state.company || it.companies.includes(state.company) || contractorsOf(it).includes(state.company)));
    let items = base.filter(isNew);
    let note = "";
    if (!items.length) {
      items = base.filter((it) => daysAgo(it.date) <= 7);
      note = `<p class="note">No hubo novedades en las últimas 48 horas. Te muestro las de la última semana.</p>`;
    }
    if (!items.length) return `<p class="note">No hay novedades en la última semana.</p>`;
    return note + projectList(items);
  }


  function periodText() {
    return state.period ? `últimos ${state.period} días` : "todo el historial";
  }

  function renderDrawer() {
    const head = $("drawer-head"), body = $("drawer-body");
    const v = state.view;

    if (v.type === "zone") {
      const g = state.groups[v.level].find((x) => x.key === v.key);
      head.innerHTML = `<button type="button" class="back" id="back">Volver al ranking</button>
        <h2>${esc(g ? g.label : "Sin noticias")}</h2>
        <p>${g ? `${esc(g.where ? g.where + ". " : "")}${plural(g.n, "noticia", "noticias")}, ${periodText()}` : "No quedan noticias con estos filtros."}</p>
        ${g ? splitBar(g.sectors) : ""}`;
      body.innerHTML = g ? projectList(g.items) : "";
    } else if (v.type === "company") {
      const items = state.items.filter((it) => passes(it));
      const sectors = {};
      items.forEach((it) => it.sectors.forEach((s) => { sectors[s] = (sectors[s] || 0) + 1; }));
      head.innerHTML = `<button type="button" class="back" id="back">Volver al ranking</button>
        <h2>${esc(v.name)}</h2>
        <p>${contractorRole(v.name) ? "Contratista: ejecuta obras. " : ""}${countNews(items)}, ${periodText()}. El mapa muestra solo sus proyectos.</p>
        ${splitBar(sectors)}`;
      body.innerHTML = contactCard(v.name, contractorRole(v.name) ? "contratista" : "dueño", true) + projectList(items);
    } else {
      const found = state.rubro ? opportunities().length : 0;
      const lvl = LEVELS.find((l) => l.id === state.level);
      head.innerHTML = (state.rubro ? `<div class="match" data-clarity-mask="true">
          <p>${found ? `El radar detectó ${plural(found, "oportunidad", "oportunidades")} para` : "No hay oportunidades con estos filtros para"} ${esc(profileText())}</p>
          ${state.rubro === "otro" ? `<p class="small">Ese rubro todavía no tiene filtro propio: ves todas las obras de los sectores que elegiste.</p>` : ""}
          <button type="button" id="ask-again">Cambiar</button><button type="button" id="ask-clear">Ver todas las obras</button>
        </div>` : `<div class="match empty"><button type="button" id="ask-again">Buscar oportunidades para mi empresa</button></div>`)
        + `<h2>${{ proyectos: state.rubro ? "Tus oportunidades" : "Obras en el radar", novedades: "Novedades", zonas: "Dónde hay más obras", empresas: "Empresas más nombradas" }[v.tab]}</h2>
        <p>${v.tab === "novedades" ? "Con noticias de las últimas 48 horas." : esc(periodText().replace(/^./, (c) => c.toUpperCase())) + { proyectos: ". El orden no depende de cuánta prensa tuvo cada obra.", zonas: ". Tocá una zona para ver sus obras.", empresas: ". Tocá una para ver sus obras y contactos." }[v.tab]}</p>
        <div class="tabs" role="group" aria-label="Qué ver en la lista">
          <button type="button" data-tab="proyectos" aria-pressed="${v.tab === "proyectos"}">Obras</button>
          <button type="button" data-tab="novedades" aria-pressed="${v.tab === "novedades"}">Novedades</button>
          <button type="button" data-tab="zonas" aria-pressed="${v.tab === "zonas"}">${esc(lvl.label)}</button>
          <button type="button" data-tab="empresas" aria-pressed="${v.tab === "empresas"}">Empresas</button>
        </div>`;
      $("ask-again").addEventListener("click", reopenAsk);
      $("ask-clear")?.addEventListener("click", () => { clearProfile(); resetView(); });
      head.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { state.view.tab = b.dataset.tab; keepingFocus(renderDrawer); }));
      body.innerHTML = v.tab === "proyectos" ? projectList(state.items.filter(passes), true) : v.tab === "novedades" ? newsFeed() : v.tab === "zonas" ? zoneRanking() : companyRanking();
      body.querySelectorAll("[data-zone]").forEach((b) => b.addEventListener("click", () => openZone(state.level, b.dataset.zone, true)));
      body.querySelectorAll("[data-company]").forEach((b) => b.addEventListener("click", () => openCompany(b.dataset.company)));
    }
    body.querySelectorAll(".proj [data-company]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); openCompany(b.dataset.company); }));
    const back = $("back");
    if (back) back.addEventListener("click", goBack);
    body.scrollTop = 0;
    $("drawer").scrollTop = 0;
  }

  function zoneRanking() {
    const groups = state.groups[state.level].slice(0, 40);
    if (!groups.length) return `<p class="note">No hay zonas con noticias para estos filtros. Probá con un período más largo.</p>`;
    return `<ol class="rank">${groups.map((g) => {
      const cos = topCompanies(g, 3);
      const sub = [g.where, cos.join(", ")].filter(Boolean).join(". ");
      return `<li><button type="button" data-zone="${esc(g.key)}">
        <span class="name">${esc(g.label)}</span><span class="n">${fmtNum(g.n)}</span>
        <span class="sub">${esc(sub || " ")}</span>${splitBar(g.sectors)}</button></li>`;
    }).join("")}</ol>`;
  }

  function companyRanking() {
    const agg = new Map();
    for (const it of state.items) {
      if (!it.sectors.some((s) => state.sectors.has(s))) continue;
      if (state.period && daysAgo(it.date) > state.period) continue;
      if (!fits(it)) continue;
      for (const c of [...it.companies, ...contractorsOf(it)]) {
        if (!agg.has(c)) agg.set(c, { name: c, ids: new Set(), sectors: {}, places: {}, rigi: 0 });
        const g = agg.get(c);
        g.ids.add(it.hecho || it.id);
        if (it.signals.includes("rigi")) g.rigi += 1;
        it.sectors.forEach((s) => { g.sectors[s] = (g.sectors[s] || 0) + 1; });
        const p = it.admin1 || COUNTRIES[it.country];
        g.places[p] = (g.places[p] || 0) + 1;
      }
    }
    const rows = [...agg.values()].map((g) => ({ ...g, n: g.ids.size })).sort((a, b) => b.n - a.n).slice(0, 50);
    if (!rows.length) return `<p class="note">No se identificaron empresas para estos filtros.</p>`;
    return `<ol class="rank">${rows.map((g) => {
      const places = Object.entries(g.places).sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => e[0]).join(", ");
      const sub = (contractorRole(g.name) ? "Contratista. " : "") + places + (hasContact(g.name) ? ". Con contacto" : "");
      return `<li><button type="button" data-company="${esc(g.name)}">
        <span class="name">${esc(g.name)}</span><span class="n">${fmtNum(g.n)}</span>
        <span class="sub">${esc(sub)}</span>${splitBar(g.sectors)}</button></li>`;
    }).join("")}</ol>`;
  }

  function openZone(level, key, fly) {
    state.view = { type: "zone", level, key, fromTab: state.view.tab || state.view.fromTab };
    renderDrawer();
    focusTitle();
    const g = state.groups[level].find((x) => x.key === key);
    rememberDetail();
    const onMap = isMobile() && $("app").classList.contains("show-map");
    if (onMap && g) showSpot(g);
    if (fly && g && map && (onMap || !isMobile())) {
      const next = level === "country" ? (isMobile() ? 4.4 : 4.9) : level === "prov" ? 6.9 : Math.max(map.getZoom(), 7.2);
      map.flyTo({ center: [g.lon, g.lat], zoom: next, pitch: tilt(), duration: reducedMotion ? 0 : 1600, essential: true });
    }
  }

  // El botón "atrás" del teléfono cierra la ficha en vez de salir de la página
  function rememberDetail() {
    if (!history.state?.detail) history.pushState({ detail: true }, "");
  }
  const goBack = () => (history.state?.detail ? history.back() : closeDetail());
  addEventListener("popstate", () => { if (state.view.type !== "ranking") closeDetail(); });

  function openCompany(name) {
    rememberDetail();
    state.company = name;
    state.view = { type: "company", name, fromTab: state.view.tab || state.view.fromTab };
    update();
    focusTitle();
  }

  function closeDetail() {
    const wasCompany = state.view.type === "company";
    state.view = { type: "ranking", tab: state.view.fromTab || (wasCompany ? "empresas" : "zonas") };
    if (wasCompany) { state.company = null; update(); } else renderDrawer();
    focusTitle();
  }

  function showNotice(title, text) {
    const n = $("notice");
    n.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p>`;
    n.hidden = false;
  }

  // ---------------------------------------------------------------------------
  // Ciclo
  // ---------------------------------------------------------------------------

  // Al redibujar botones, el teclado sigue parado en el mismo lugar
  function keepingFocus(draw) {
    const el = document.activeElement;
    const box = el?.closest?.("#f-sector, #f-period, #levels, .tabs");
    const pos = box ? [...box.children].indexOf(el) : -1;
    draw();
    if (pos >= 0) (box.id ? $(box.id) : document.querySelector(".tabs"))?.children[pos]?.focus({ preventScroll: true });
  }
  const focusTitle = () => {
    const h = $("drawer-head").querySelector("h2");
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  };

  function update() { keepingFocus(draw); }
  function draw() {
    buildGroups();
    renderFilters();
    renderLevels();
    renderStatus();
    renderDrawer();
    refreshDots();
  }

  async function loadData() {
    const [news, places, paises, provincias, contacts, obras] = await Promise.allSettled([
      getJSON("data/news.json"),
      getJSON("data/lugares.json"),
      getJSON("data/paises.geojson"),
      getJSON("data/provincias.geojson"),
      getJSON("data/contactos.json"),
      getJSON("data/obras.json"),
    ]);
    if (contacts.status === "fulfilled") state.contacts = contacts.value;
    if (obras.status === "fulfilled") state.obras = obras.value;
    if (news.status === "fulfilled") {
      state.items = news.value.items || [];
      state.updated = news.value.updated;
    }
    if (places.status === "fulfilled") state.places = places.value;
    state.hasProvinces = provincias.status === "fulfilled";
    buildGroups();
    renderFilters();
    renderLevels();
    renderStatus();
    renderDrawer();
    makeMap = () => {
      if (map) return;
      initMap(paises.status === "fulfilled" ? paises.value : null, state.hasProvinces ? provincias.value : null);
    };
    if (!isMobile() || $("app").classList.contains("show-map")) makeMap();
    drawScopeMap(paises.value);
    placeBlips(state.groups.city);
    if (paises.status !== "fulfilled") {
      showNotice("El mapa base todavía se está generando", "Se crea en la próxima actualización automática. Mientras tanto podés ver el ranking y las noticias en el panel.");
    }
    if (news.status !== "fulfilled") console.error(news.reason);
  }

  $("ask").addEventListener("submit", submitAsk);
  $("accept").addEventListener("change", () => askError(""));
  $("all").addEventListener("click", () => {
    if (askError($("accept").checked ? "" : NEED_TERMS)) { $("accept").focus(); return; }
    acceptTerms();
    clearProfile(); track("ver_todas"); startRadar(); });
  $("app").inert = true;
  $("ask-rubro").addEventListener("change", (e) => {
    ask.rubro = e.target.value || null;
    $("ask-error").hidden = true;
    $("ask-otro").hidden = ask.rubro !== "otro";
    fitSelect(e.target);
    if (ask.rubro === "otro") $("ask-otro").focus();
  });
  $("ask-pais").addEventListener("change", (e) => { ask.country = e.target.value; fitSelect(e.target); });
  const refit = () => { if (!$("ask").hidden) ["ask-rubro", "ask-pais"].forEach((id) => fitSelect($(id))); };
  document.fonts?.ready.then(refit);
  addEventListener("resize", refit);
  askFromURL();
  $("drawer-body").addEventListener("click", (e) => {
    const link = e.target.closest("a");
    if (link?.closest(".ad")) track("clic_aviso_ingenera", { aviso_rubro: state.rubro });
    else if (link) track(link.closest(".contact") ? "clic_contacto" : "clic_fuente");
    else if (e.target.closest(".proj:not([open]) > summary")) track("abre_obra");
  });
  $("pane-list").addEventListener("click", () => showPane("list"));
  $("pane-map").addEventListener("click", () => showPane("map"));
  $("filters-open").addEventListener("click", () => toggleFilters(!$("top").classList.contains("open")));
  matchMedia("(max-width: 860px)").addEventListener("change", (e) => { if (!e.matches) { makeMap(); map?.resize(); } });
  let typing;
  $("q").addEventListener("input", (e) => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      state.query = e.target.value.trim();
      if (isMobile()) showPane("list");
      if (state.view.type !== "ranking") { state.company = null; state.view = { type: "ranking", tab: "proyectos" }; }
      update();
    }, 200);
  });
  $("about-open").addEventListener("click", () => $("about").showModal());
  $("about").addEventListener("click", (e) => { if (e.target === $("about") || e.target.closest("[data-close]")) $("about").close(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("about").open && state.view.type !== "ranking") goBack();
  });
})();
