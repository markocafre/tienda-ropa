let productos = [];
let categorias = [];
let seccion = "todo";          // "todo", "novedades" o el nombre de una categoría
let estiloActual = "";
let textoBusqueda = "";
let ordenActual = "recientes";
const tallesElegidos = new Set();
const coloresElegidos = new Set();

const $ = (id) => document.getElementById(id);

// ---------- Utilidades ----------
// Evita que un texto con símbolos (< > " ') rompa la página
function escapar(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function capitalizar(texto) {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// Para buscar sin importar mayúsculas ni tildes
function normalizar(texto) {
  return String(texto).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function libres(variante) {
  return variante.stock - variante.reservadas;
}

const ORDEN_TALLES = ["XXS", "XS", "S", "M", "L", "XL", "XXL"];
function ordenTalle(talle) {
  const i = ORDEN_TALLES.indexOf(String(talle).toUpperCase());
  if (i >= 0) return i;
  const n = Number(talle);
  return Number.isNaN(n) ? 1000 : 100 + n;
}

let temporizador;
function avisar(texto) {
  const aviso = $("toast");
  aviso.textContent = texto;
  aviso.classList.add("visible");
  clearTimeout(temporizador);
  temporizador = setTimeout(() => aviso.classList.remove("visible"), 2200);
}

// ---------- Tarjeta de una prenda ----------
// Una prenda con una sola variante es una pieza única: se "vende", no se "agota"
function etiquetaDe(p, estado) {
  const unica = p.variantes.length === 1;
  if (estado === "agotado") return unica ? "VENDIDA" : "AGOTADO";
  if (estado === "reservado") return "RESERVADA";
  return p.es_nuevo ? "NUEVO" : "";
}

function crearTarjeta(p) {
  const estado = calcularEstado(p);
  const foto = urlImagen(p.imagen);
  const segunda = p.imagenes && p.imagenes[1] ? urlImagen(p.imagenes[1].ruta) : "";
  const etiqueta = etiquetaDe(p, estado);
  const enlace = `prenda.html?id=${p.id}`;

  // Un talle figura disponible si alguna de sus variantes (de cualquier color) tiene unidades libres
  const talles = new Map();
  for (const v of p.variantes) {
    talles.set(v.talle, talles.get(v.talle) || libres(v) > 0);
  }
  const htmlTalles = [...talles]
    .sort((a, b) => ordenTalle(a[0]) - ordenTalle(b[0]))
    .map(([talle, hay]) => `<span class="talla${hay ? "" : " agotada"}">${escapar(talle)}</span>`)
    .join("");

  const htmlColores = [...new Set(p.variantes.map(v => v.color).filter(Boolean))]
    .map(c => `<span class="color" title="${escapar(c)}" style="background:${colorHex(c)}"></span>`)
    .join("");

  return `
    <article class="tarjeta ${estado}">
      <div class="foto">
        ${etiqueta ? `<span class="etiqueta">${etiqueta}</span>` : ""}
        <img src="${escapar(foto)}" alt="${escapar(p.nombre)}" loading="lazy">
        ${segunda ? `<img class="alt" src="${escapar(segunda)}" alt="" loading="lazy">` : ""}
        <a class="foto-link" href="${enlace}" tabindex="-1" aria-hidden="true"></a>
        <button type="button" class="mas" aria-expanded="false" aria-label="Ver talles de ${escapar(p.nombre)}">
          <svg class="ic" aria-hidden="true"><use href="#i-mas"/></svg>
        </button>
        <div class="tallas">${htmlTalles}</div>
      </div>
      <div class="info">
        <h3><a href="${enlace}">${escapar(p.nombre)}</a></h3>
        <div class="precio">$${p.precio.toLocaleString("es-AR")}</div>
        ${htmlColores ? `<div class="colores">${htmlColores}</div>` : ""}
      </div>
    </article>
  `;
}

// ---------- Filtros ----------
function deSeccion(p) {
  if (seccion === "todo") return true;
  if (seccion === "novedades") return p.es_nuevo;
  return p.categoria === seccion;
}

function pasaFiltros(p) {
  if (estiloActual && p.estilo !== estiloActual) return false;
  if (textoBusqueda && !normalizar(p.nombre).includes(textoBusqueda)) return false;

  if (tallesElegidos.size || coloresElegidos.size) {
    const hay = p.variantes.some(v =>
      libres(v) > 0 &&
      (!tallesElegidos.size || tallesElegidos.has(v.talle)) &&
      (!coloresElegidos.size || coloresElegidos.has(v.color))
    );
    if (!hay) return false;
  }
  return true;
}

// Dibuja botones tipo "chip". Solo rehace el HTML si cambiaron las opciones,
// así no se pierde el foco al navegar con el teclado.
function pintarChips(contenedor, opciones, estaActivo) {
  const firma = opciones.map(o => o.valor + ":" + o.texto).join("|");
  if (contenedor.dataset.firma !== firma) {
    contenedor.dataset.firma = firma;
    contenedor.innerHTML = opciones
      .map(o => `<button type="button" class="chip" data-valor="${escapar(o.valor)}">${escapar(o.texto)}</button>`)
      .join("");
  }
  contenedor.querySelectorAll("[data-valor]").forEach(boton => {
    const activo = estaActivo(boton.dataset.valor);
    boton.classList.toggle("activo", activo);
    boton.setAttribute("aria-pressed", String(activo));
  });
}

function render() {
  const base = productos.filter(deSeccion);

  $("titulo").textContent =
    seccion === "todo" ? "Todo" : seccion === "novedades" ? "Novedades" : capitalizar(seccion);

  // Chips de estilo (oversize, clásica...) de esta sección
  const estilos = [...new Set(base.map(p => p.estilo).filter(Boolean))];
  if (estiloActual && !estilos.includes(estiloActual)) estiloActual = "";
  pintarChips(
    $("chips"),
    estilos.length ? [{ valor: "", texto: "Ver todo" }, ...estilos.map(e => ({ valor: e, texto: capitalizar(e) }))] : [],
    (valor) => valor === estiloActual
  );

  // Filtros de talle y color, con lo que hay en esta sección
  const talles = [...new Set(base.flatMap(p => p.variantes.map(v => v.talle)))]
    .sort((a, b) => ordenTalle(a) - ordenTalle(b));
  const colores = [...new Set(base.flatMap(p => p.variantes.map(v => v.color)).filter(Boolean))].sort();
  [...tallesElegidos].forEach(t => { if (!talles.includes(t)) tallesElegidos.delete(t); });
  [...coloresElegidos].forEach(c => { if (!colores.includes(c)) coloresElegidos.delete(c); });
  pintarChips($("f-talles"), talles.map(t => ({ valor: t, texto: t })), (v) => tallesElegidos.has(v));
  pintarChips($("f-colores"), colores.map(c => ({ valor: c, texto: capitalizar(c) })), (v) => coloresElegidos.has(v));

  const lista = base.filter(pasaFiltros);
  if (ordenActual === "menor") lista.sort((a, b) => a.precio - b.precio);
  else if (ordenActual === "mayor") lista.sort((a, b) => b.precio - a.precio);
  else lista.sort((a, b) => b.id - a.id);

  $("contador").textContent = lista.length === 1 ? "1 prenda" : `${lista.length} prendas`;
  $("grilla").innerHTML = lista.length
    ? lista.map(crearTarjeta).join("")
    : `<p class="vacio">${productos.length === 0
        ? "Todavía no hay prendas cargadas. Volvé pronto."
        : "No encontramos prendas con esos filtros."}</p>`;
}

// ---------- Navegación entre secciones (se guarda en la dirección: #remeras) ----------
function leerSeccion() {
  const h = decodeURIComponent(location.hash.slice(1)).toLowerCase();
  return h === "novedades" || categorias.includes(h) ? h : "todo";
}

function construirNavegacion() {
  const items = [["todo", "Todo"], ["novedades", "Novedades"], ...categorias.map(c => [c, capitalizar(c)])];
  const html = items
    .map(([valor, texto]) => `<a href="#${escapar(valor)}" data-seccion="${escapar(valor)}">${escapar(texto)}</a>`)
    .join("");
  $("barra-categorias").innerHTML = html;
  $("menu-links").innerHTML = html;
}

function marcarActiva() {
  document.querySelectorAll("[data-seccion]").forEach(enlace => {
    const activa = enlace.dataset.seccion === seccion;
    enlace.classList.toggle("activo", activa);
    if (activa) enlace.setAttribute("aria-current", "page");
    else enlace.removeAttribute("aria-current");
  });
}

window.addEventListener("hashchange", () => {
  seccion = leerSeccion();
  estiloActual = "";
  marcarActiva();
  abrirMenu(false);
  render();
});

// ---------- Menú lateral ----------
function abrirMenu(abrir) {
  const menu = $("menu");
  const estabaAbierto = menu.classList.contains("abierto");
  menu.classList.toggle("abierto", abrir);
  menu.inert = !abrir;          // "inert" impide que el teclado entre al menú cuando está cerrado
  $("velo").hidden = !abrir;
  $("btn-menu").setAttribute("aria-expanded", String(abrir));
  if (abrir) $("btn-cerrar-menu").focus();
  else if (estabaAbierto) $("btn-menu").focus();
}

$("btn-menu").addEventListener("click", () => abrirMenu(true));
$("btn-cerrar-menu").addEventListener("click", () => abrirMenu(false));
$("velo").addEventListener("click", () => abrirMenu(false));

// ---------- Buscador, orden y filtros ----------
function mostrarBuscador(mostrar) {
  $("buscador").hidden = !mostrar;
  $("btn-buscar").setAttribute("aria-expanded", String(mostrar));
  if (mostrar) $("q").focus();
}

$("btn-buscar").addEventListener("click", () => mostrarBuscador($("buscador").hidden));

$("q").addEventListener("input", (e) => {
  textoBusqueda = normalizar(e.target.value.trim());
  render();
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  abrirMenu(false);
  if (!$("buscador").hidden) mostrarBuscador(false);
});

$("orden").addEventListener("change", (e) => {
  ordenActual = e.target.value;
  render();
});

$("btn-filtrar").addEventListener("click", () => {
  const panel = $("panel-filtros");
  panel.hidden = !panel.hidden;
  $("btn-filtrar").setAttribute("aria-expanded", String(!panel.hidden));
});

$("btn-limpiar").addEventListener("click", () => {
  tallesElegidos.clear();
  coloresElegidos.clear();
  render();
});

function alternar(conjunto, valor) {
  if (conjunto.has(valor)) conjunto.delete(valor);
  else conjunto.add(valor);
  render();
}

$("chips").addEventListener("click", (e) => {
  const boton = e.target.closest("[data-valor]");
  if (!boton) return;
  estiloActual = boton.dataset.valor;
  render();
});

$("f-talles").addEventListener("click", (e) => {
  const boton = e.target.closest("[data-valor]");
  if (boton) alternar(tallesElegidos, boton.dataset.valor);
});

$("f-colores").addEventListener("click", (e) => {
  const boton = e.target.closest("[data-valor]");
  if (boton) alternar(coloresElegidos, boton.dataset.valor);
});

// El "+" de cada tarjeta muestra los talles (en el celular no hay "pasar el mouse")
$("grilla").addEventListener("click", (e) => {
  const boton = e.target.closest(".mas");
  if (!boton) return;
  const abierta = boton.closest(".tarjeta").classList.toggle("abierto");
  boton.setAttribute("aria-expanded", String(abierta));
});

// Todavía no existen: cuenta y carrito llegan con la etapa de pagos
$("btn-cuenta").addEventListener("click", () => avisar("Próximamente"));
$("btn-carrito").addEventListener("click", () => avisar("Próximamente"));

// ---------- Banda de contacto ----------
function construirBanda() {
  const nombres = { instagram: "Instagram", tiktok: "TikTok", discord: "Discord" };
  const redes = Object.entries(nombres)
    .filter(([clave]) => REDES[clave])
    .map(([clave, texto]) =>
      `<a class="btn-red" href="${escapar(REDES[clave])}" target="_blank" rel="noopener">${texto}</a>`)
    .join("");

  $("banda").innerHTML = `
    <div>
      <h2>¿Te interesa alguna prenda?</h2>
      <p>Contactanos por nuestras redes.</p>
    </div>
    <div class="banda-botones">
      ${redes}
      <a class="btn-wsp-banda" href="https://wa.me/${NUMERO_WHATSAPP}" target="_blank" rel="noopener">Consultanos por WhatsApp</a>
    </div>
  `;
}

// ---------- Arranque ----------
async function iniciar() {
  construirBanda();
  activarAviso("aviso");

  try {
    [productos, categorias] = await Promise.all([
      cargarProductosDesdeAPI(),
      cargarCategoriasDesdeAPI(),
    ]);
  } catch (error) {
    console.error(error);
    $("grilla").innerHTML = `<p class="vacio">No se pudo cargar la tienda. Probá de nuevo en unos minutos.</p>`;
    return;
  }

  seccion = leerSeccion();
  construirNavegacion();
  marcarActiva();
  render();
  if (new URLSearchParams(location.search).get("buscar")) mostrarBuscador(true);
}

iniciar();