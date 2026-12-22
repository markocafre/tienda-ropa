(function () {
  const $ = (id) => document.getElementById(id);

  let producto = null;
  let colorActual = "";
  let talleActual = "";

  // ---------- Utilidades ----------
  function escapar(texto) {
    return String(texto ?? "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function capitalizar(texto) {
    return texto.charAt(0).toUpperCase() + texto.slice(1);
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

  // ---------- Menú lateral ----------
  function abrirMenu(abrir) {
    const menu = $("menu");
    const estabaAbierto = menu.classList.contains("abierto");
    menu.classList.toggle("abierto", abrir);
    menu.inert = !abrir;
    $("velo").hidden = !abrir;
    $("btn-menu").setAttribute("aria-expanded", String(abrir));
    if (abrir) $("btn-cerrar-menu").focus();
    else if (estabaAbierto) $("btn-menu").focus();
  }

  $("btn-menu").addEventListener("click", () => abrirMenu(true));
  $("btn-cerrar-menu").addEventListener("click", () => abrirMenu(false));
  $("velo").addEventListener("click", () => abrirMenu(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") abrirMenu(false); });

  $("btn-cuenta").addEventListener("click", () => avisar("Próximamente"));
  $("btn-carrito").addEventListener("click", () => avisar("Próximamente"));

  // ---------- Navegación: los links llevan a la tienda ----------
  function construirNavegacion(categorias, activa) {
    const items = [["todo", "Todo"], ["novedades", "Novedades"], ...categorias.map(c => [c, capitalizar(c)])];
    const html = items
      .map(([valor, texto]) =>
        `<a href="index.html#${escapar(valor)}"${valor === activa ? ' class="activo"' : ""}>${escapar(texto)}</a>`)
      .join("");
    $("barra-categorias").innerHTML = html;
    $("menu-links").innerHTML = html;
  }

  // ---------- Datos de la prenda ----------
  // Una pieza única tiene una sola variante: su talle y su color no se eligen
  function esUnica() {
    return producto.variantes.length === 1;
  }

  function colores() {
    return [...new Set(producto.variantes.map(v => v.color))].filter(Boolean);
  }

  // Las fotos de ese color, más las que sirven para todos (sin color)
  function fotosActuales() {
    const todas = producto.imagenes;
    const delColor = todas.filter(i => !i.color || i.color === colorActual);
    return delColor.length ? delColor : todas;
  }

  function mensajeWhatsApp() {
    const color = colorActual ? ` en ${colorActual}` : "";
    const talle = talleActual ? `, talle ${talleActual}` : "";
    return `Hola! Me interesa "${producto.nombre}"${color}${talle}. ¿Sigue disponible?\n${location.href}`;
  }

  // ---------- Dibujo ----------
  function pintar() {
    const unica = esUnica();

    // Fotos
    $("galeria").innerHTML = fotosActuales()
      .map((f, i) =>
        `<img src="${escapar(urlImagen(f.ruta))}" alt="${escapar(producto.nombre)} - ${escapar(f.etiqueta)}"${i > 1 ? ' loading="lazy"' : ""}>`)
      .join("");
    $("galeria").scrollLeft = 0;

    // Color
    const lista = colores();
    $("bloque-color").hidden = lista.length === 0;
    $("nombre-color").textContent = capitalizar(colorActual);
    $("colores").innerHTML = lista
      .map(c => unica
        ? `<span class="sel-color fijo activo" title="${escapar(capitalizar(c))}"><span style="background:${colorHex(c)}"></span></span>`
        : `<button type="button" class="sel-color${c === colorActual ? " activo" : ""}"
                   data-color="${escapar(c)}" aria-pressed="${c === colorActual}" aria-label="${escapar(capitalizar(c))}">
             <span style="background:${colorHex(c)}"></span>
           </button>`)
      .join("");

    // Talle
    if (unica) {
      talleActual = producto.variantes[0].talle;
      $("talles").innerHTML = `<span class="sel-talle fijo activo">${escapar(talleActual)}</span>`;
    } else {
      const variantes = producto.variantes
        .filter(v => v.color === colorActual)
        .sort((a, b) => ordenTalle(a.talle) - ordenTalle(b.talle));
      if (talleActual && !variantes.some(v => v.talle === talleActual && libres(v) > 0)) talleActual = "";
      $("talles").innerHTML = variantes
        .map(v => `
          <button type="button" class="sel-talle${v.talle === talleActual ? " activo" : ""}"
                  data-talle="${escapar(v.talle)}" aria-pressed="${v.talle === talleActual}"
                  ${libres(v) > 0 ? "" : "disabled"}>${escapar(v.talle)}</button>`)
        .join("");
    }

    // Botón de consulta y nota
    const estado = calcularEstado(producto);
    const boton = $("btn-consultar");
    if (estado === "agotado") {
      boton.textContent = unica ? "Vendida" : "Agotado";
      boton.disabled = true;
    } else if (estado === "reservado") {
      boton.textContent = "Consultar disponibilidad";
      boton.disabled = false;
    } else if (!talleActual) {
      boton.textContent = "Seleccioná un talle";
      boton.disabled = true;
    } else {
      boton.textContent = "Consultar por WhatsApp";
      boton.disabled = false;
    }

    let nota = "";
    if (estado === "reservado") nota = unica
      ? "Esta pieza está reservada. Consultanos por si se libera."
      : "Esta prenda está reservada. Consultanos por si se libera.";
    else if (estado === "disponible" && unica) nota = "Pieza única.";
    $("nota-estado").textContent = nota;
  }

  function pintarDatos() {
    document.title = producto.nombre + " · zigzag.culture";
    $("nombre-prenda").textContent = producto.nombre;
    $("precio").textContent = "$" + producto.precio.toLocaleString("es-AR");
    $("miga-categoria").textContent = capitalizar(producto.categoria);
    $("miga-categoria").href = "index.html#" + encodeURIComponent(producto.categoria);

    const lineas = (producto.detalles || "").split("\n").map(s => s.trim()).filter(Boolean);
    const partes = [];
    if (producto.descripcion) partes.push(`<p>${escapar(producto.descripcion)}</p>`);
    if (producto.materiales) partes.push(`<p><strong>Materiales:</strong> ${escapar(producto.materiales)}</p>`);
    if (lineas.length) partes.push(`<ul>${lineas.map(l => `<li>${escapar(l)}</li>`).join("")}</ul>`);
    $("detalle").innerHTML = partes.join("") || "<p>Sin detalles cargados.</p>";
  }

  // ---------- Eventos ----------
  $("colores").addEventListener("click", (e) => {
    const boton = e.target.closest("[data-color]");
    if (!boton) return;
    colorActual = boton.dataset.color;
    pintar();
  });

  $("talles").addEventListener("click", (e) => {
    const boton = e.target.closest("[data-talle]");
    if (!boton || boton.disabled) return;
    talleActual = boton.dataset.talle;
    pintar();
  });

  $("btn-consultar").addEventListener("click", () => {
    const url = `https://wa.me/${NUMERO_WHATSAPP}?text=${encodeURIComponent(mensajeWhatsApp())}`;
    window.open(url, "_blank", "noopener");
  });

  // ---------- Arranque ----------
  async function iniciar() {
    activarAviso("aviso");

    const id = new URLSearchParams(location.search).get("id");
    const carga = $("estado-carga");

    if (!id) {
      carga.innerHTML = 'No indicaste qué prenda ver. <a href="index.html">Volver a la tienda</a>';
      return;
    }

    let categorias;
    try {
      [producto, categorias] = await Promise.all([
        cargarProductoDesdeAPI(id),
        cargarCategoriasDesdeAPI(),
      ]);
    } catch (error) {
      console.error(error);
      carga.innerHTML = 'No se pudo cargar la prenda. <a href="index.html">Volver a la tienda</a>';
      return;
    }

    if (producto === null) {
      carga.innerHTML = 'Esta prenda no existe. <a href="index.html">Volver a la tienda</a>';
      return;
    }

    construirNavegacion(categorias, producto.categoria);

    // Arranca en el primer color que tenga stock
    const lista = colores();
    colorActual = lista.find(c => producto.variantes.some(v => v.color === c && libres(v) > 0)) || lista[0] || "";

    pintarDatos();
    pintar();
    carga.hidden = true;
    $("prenda").hidden = false;
  }

  iniciar();
})();