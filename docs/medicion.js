// Medición del radar: Google Analytics y Microsoft Clarity, los mismos de la web de Bruno Marketing Lab.
// Se avisa en la portada y se puede desactivar en terminos.html.
(() => {
  const GA_ID = "G-TTEDHLNQV5";
  const CLARITY_ID = "zni5vek9ne";
  const OFF = "radar-sin-medir";

  // medir(nombre, datos): registra una acción en las dos herramientas. Si no se mide, no hace nada.
  window.medir = () => {};

  let off = false;
  try { off = localStorage.getItem(OFF) === "1"; } catch { /* sin almacenamiento */ }
  if (off || location.hostname !== "brunoa-front.github.io") return;
  // En Europa estas herramientas piden permiso previo: ahí directamente no se mide
  try { if (/^(Europe\/|Atlantic\/(Canary|Madeira|Azores|Reykjavik|Faroe))/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) return; } catch { /* sigue */ }

  const load = (src) => {
    const s = document.createElement("script");
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  };

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" });
  window.gtag("js", new Date());
  window.gtag("config", GA_ID, { content_group: "Radar de obras" });
  load(`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`);

  window.clarity = function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
  window.clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
  load(`https://www.clarity.ms/tag/${CLARITY_ID}`);

  window.medir = (name, data = {}) => {
    window.gtag("event", name, data);
    Object.entries(data).forEach(([k, v]) => window.clarity("set", k, String(v)));
    window.clarity("event", name);
  };
})();
