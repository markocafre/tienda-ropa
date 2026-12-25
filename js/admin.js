// ---------- Constantes ----------
const CLAVE_TOKEN = "token-gerente";
const MAX_BYTES = 5 * 1024 * 1024;
const TIPOS_FOTO = ["image/jpeg", "image/png", "image/webp"];
const FOTOS = [
  ["frente", "foto-frente"],
  ["espalda", "foto-espalda"],
  ["estampado", "foto-estampado"],
  ["detalle", "foto-detalle"],
  ["modelo", "foto-modelo"],
];
const ACCIONES = [
  ["sumar", "+1 stock"],
  ["reservar", "Reservar"],
  ["liberar", "Liberar"],
  ["vender", "Vender"],
  ["entregar", "Entregar reserva"],
];
// Los mismos colores que sabe dibujar la tienda
const COLORES_PANEL = Object.keys(COLORES).filter(c => c !== "marrón");

// ---------- Estado ----------
let token = leerToken();
let productos = [];
let drops = [];
let categorias = [];
let editandoId = null;
let enviando = false;

const $ = (id) => document.getElementById(id);
const formulario = $("form-producto");

// ---------- Utilidades ----------
function escapar(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function capitalizar(texto) {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function textoFecha(iso) {
  if (!iso) return "sin fecha";
  const f = new Date(iso);
  return Number.isNaN(f.getTime())
    ? "sin fecha"
    : f.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
}

function enJson(metodo, datos) {
  return { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos) };
}

function avisar(texto) { $("mensaje").textContent = texto; }
function avisarDrops(texto) { $("mensaje-drops").textContent = texto; }

// ---------- El pase (token) ----------
// sessionStorage se borra al cerrar la pestaña: cada vez que se abre el panel se pide la contraseña.
function leerToken() {
  try { return sessionStorage.getItem(CLAVE_TOKEN); } catch (e) { return null; }
}
function guardarToken(valor) {
  try { sessionStorage.setItem(CLAVE_TOKEN, valor); } catch (e) { /* queda solo en memoria */ }
}
function borrarToken() {
  try { sessionStorage.removeItem(CLAVE_TOKEN); } catch (e) { /* nada */ }
}

// ---------- Pantallas ----------
function mostrarLogin(texto = "") {
  $("pantalla-login").hidden = false;
  $("panel-admin").hidden = true;
  $("btn-salir").hidden = true;
  $("mensaje-login").textContent = texto;
}

function mostrarPanel() {
  $("pantalla-login").hidden = true;
  $("panel-admin").hidden = false;
  $("btn-salir").hidden = false;
}

function cerrarSesion(texto = "") {
  token = null;
  borrarToken();
  salirEdicion();
  mostrarLogin(texto);
}

// ---------- Hablar con el servidor ----------
// Manda el pase en cada pedido. Si el servidor responde 401, la sesión venció.
async function llamarAPI(ruta, opciones = {}) {
  const headers = { ...(opciones.headers || {}) };
  if (token) headers["Authorization"] = "Bearer " + token;

  let respuesta;
  try {
    respuesta = await fetch(API_URL + ruta, { ...opciones, headers });
  } catch (error) {
    console.error("Falló el pedido:", error);
    throw new Error("No se pudo conectar con el servidor.");
  }

  if (respuesta.status === 401 && ruta !== "/login") {
    const texto = "Tu sesión venció. Volvé a iniciar sesión.";
    cerrarSesion(texto);
    throw new Error(texto);
  }

  if (!respuesta.ok) {
    let detalle = "Error " + respuesta.status;
    try {
      const datos = await respuesta.json();
      detalle = typeof datos.detail === "string" ? datos.detail : "Revisá los datos ingresados.";
    } catch (e) { /* sin detalle */ }
    throw new Error(detalle);
  }
  return respuesta.json();
}

// Pide todo de nuevo al servidor y vuelve a dibujar
async function cargarTodo() {
  try {
    [productos, drops, categorias] = await Promise.all([
      cargarProductosDesdeAPI(),
      cargarDropsDesdeAPI(),
      cargarCategoriasDesdeAPI(),
    ]);
  } catch (error) {
    console.error(error);
    throw new Error("No se pudo cargar la información del servidor.");
  }
  pintarSelects();
  mostrarDrops();
  mostrarLista();
}

// ---------- Selectores del formulario ----------
function pintarSelects() {
  const previo = {
    categoria: $("categoria").value,
    color: $("color").value,
    drop: $("drop-prenda").value,
  };

  $("categoria").innerHTML = categorias
    .map(c => `<option value="${escapar(c)}">${escapar(capitalizar(c))}</option>`).join("");
  $("color").innerHTML = COLORES_PANEL
    .map(c => `<option value="${escapar(c)}">${escapar(capitalizar(c))}</option>`).join("");
  $("drop-prenda").innerHTML = `<option value="">Sin drop</option>` + drops
    .map(d => `<option value="${d.id}">${escapar(d.nombre)}</option>`).join("");

  if (previo.categoria) $("categoria").value = previo.categoria;
  if (previo.color) $("color").value = previo.color;
  if (previo.drop) $("drop-prenda").value = previo.drop;
}

// ---------- Drops ----------
function mostrarDrops() {
  if (!drops.length) {
    $("lista-drops").innerHTML = "<p>Todavía no hay drops.</p>";
    return;
  }
  const nombresEstado = { proximo: "Próximo", actual: "Actual", pasado: "Pasado" };

  $("lista-drops").innerHTML = drops.map(d => `
    <div class="fila-drop">
      <strong>${escapar(d.nombre)}</strong>
      <label class="sr" for="d-estado-${d.id}">Estado de ${escapar(d.nombre)}</label>
      <select id="d-estado-${d.id}" data-id="${d.id}" data-campo="estado">
        ${Object.entries(nombresEstado)
          .map(([valor, texto]) => `<option value="${valor}"${d.estado === valor ? " selected" : ""}>${texto}</option>`)
          .join("")}
      </select>
      <label class="sr" for="d-fecha-${d.id}">Fecha y hora de ${escapar(d.nombre)}</label>
      <input type="datetime-local" id="d-fecha-${d.id}" data-id="${d.id}" data-campo="fecha"
             value="${d.fecha ? escapar(d.fecha.slice(0, 16)) : ""}">
      <button type="button" class="btn-eliminar" data-accion="eliminar-drop" data-id="${d.id}">Eliminar</button>
    </div>
  `).join("");
}

// Cambiar el estado o la fecha de un drop lo guarda al instante
$("lista-drops").addEventListener("change", async (evento) => {
  const campo = evento.target.dataset.campo;
  if (!campo) return;
  const drop = drops.find(d => d.id === Number(evento.target.dataset.id));
  if (!drop) return;

  const fila = evento.target.closest(".fila-drop");
  const datos = {
    nombre: drop.nombre,
    estado: fila.querySelector('[data-campo="estado"]').value,
    fecha: fila.querySelector('[data-campo="fecha"]').value || null,
  };

  try {
    await llamarAPI(`/drops/${drop.id}`, enJson("PUT", datos));
    await cargarTodo();
    avisarDrops("Drop actualizado.");
  } catch (error) {
    avisarDrops(error.message);
    cargarTodo().catch(() => {});   // vuelve a mostrar lo que realmente está guardado
  }
});

$("lista-drops").addEventListener("click", async (evento) => {
  const boton = evento.target.closest('[data-accion="eliminar-drop"]');
  if (!boton) return;
  const drop = drops.find(d => d.id === Number(boton.dataset.id));
  if (!drop || !confirm(`¿Eliminar el drop "${drop.nombre}"?`)) return;

  try {
    await llamarAPI(`/drops/${drop.id}`, { method: "DELETE" });
    await cargarTodo();
    avisarDrops("Drop eliminado.");
  } catch (error) {
    avisarDrops(error.message);
  }
});

$("form-drop").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const datos = {
    nombre: $("drop-nombre").value.trim(),
    fecha: $("drop-fecha").value || null,
    estado: $("drop-estado").value,
  };

  try {
    await llamarAPI("/drops", enJson("POST", datos));
    $("form-drop").reset();
    await cargarTodo();
    avisarDrops("Drop agregado.");
  } catch (error) {
    avisarDrops(error.message);
  }
});

// ---------- Lista de prendas ----------
function crearFila(p) {
  const estado = calcularEstado(p);
  const unica = p.variantes.length === 1;
  const textoEstado = estado === "agotado" && unica ? "vendida" : estado;

  const variantes = p.variantes.map(v => `
    <div class="variante">
      <span class="talle-nombre">${escapar(v.talle)}</span>
      <span class="punto" style="background:${colorHex(v.color)}" title="${escapar(v.color)}"></span>
      <span>${escapar(capitalizar(v.color || "sin color"))} · Stock: ${v.stock} · Reservadas: ${v.reservadas}</span>
      <div class="acciones">
        ${ACCIONES.map(([accion, texto]) =>
          `<button type="button" data-accion="${accion}" data-vid="${v.id}">${texto}</button>`).join("")}
      </div>
    </div>
  `).join("");

  return `
    <article class="fila">
      <div class="fila-cabecera">
        <div class="prenda-datos">
          <img class="mini" src="${escapar(urlImagen(p.imagen))}" alt="">
          <div>
            <h3>${escapar(p.nombre)}</h3>
            <p>${escapar(capitalizar(p.categoria))}${p.estilo ? " · " + escapar(p.estilo) : ""} ·
               ${escapar(p.drop ? p.drop.nombre : "Sin drop")} · $${p.precio.toLocaleString("es-AR")}</p>
          </div>
        </div>
        <span class="estado ${estado}">${textoEstado}</span>
      </div>
      ${variantes}
      <div class="botones-fila">
        <button type="button" class="btn-secundario" data-accion="editar" data-id="${p.id}">Editar datos</button>
        <button type="button" class="btn-eliminar" data-accion="eliminar" data-id="${p.id}">Eliminar prenda</button>
      </div>
    </article>
  `;
}

function mostrarLista() {
  $("lista-admin").innerHTML = productos.length
    ? productos.map(crearFila).join("")
    : "<p>No hay prendas cargadas.</p>";
}

// Un solo listener para todos los botones de la lista
$("lista-admin").addEventListener("click", async (evento) => {
  const boton = evento.target.closest("button");
  if (!boton) return;
  const accion = boton.dataset.accion;

  try {
    if (accion === "editar") {
      const p = productos.find(x => x.id === Number(boton.dataset.id));
      if (p) entrarEdicion(p);
      return;
    }

    if (accion === "eliminar") {
      const p = productos.find(x => x.id === Number(boton.dataset.id));
      if (!p || !confirm(`¿Eliminar "${p.nombre}"? Se borran también sus fotos.`)) return;
      await llamarAPI(`/productos/${p.id}`, { method: "DELETE" });
      if (editandoId === p.id) salirEdicion();
    } else {
      await llamarAPI(`/variantes/${boton.dataset.vid}/${accion}`, { method: "POST" });
    }
    avisar("");
    await cargarTodo();
  } catch (error) {
    avisar(error.message);
  }
});

// ---------- Formulario: agregar y editar ----------
function ponerBloques(visibles) {
  for (const id of ["bloque-pieza", "bloque-fotos"]) {
    $(id).hidden = !visibles;
    $(id).disabled = !visibles;   // un bloque deshabilitado no se valida ni se envía
  }
}

function entrarEdicion(p) {
  editandoId = p.id;
  $("titulo-form").textContent = "Editar prenda";
  $("nombre").value = p.nombre;
  $("categoria").value = p.categoria;
  $("estilo").value = p.estilo;
  $("precio").value = p.precio;
  $("drop-prenda").value = p.drop ? String(p.drop.id) : "";
  $("descripcion").value = p.descripcion;
  $("materiales").value = p.materiales;
  $("detalles").value = p.detalles;
  ponerBloques(false);
  $("btn-guardar").textContent = "Guardar cambios";
  $("btn-cancelar").hidden = false;
  avisar("Las fotos y el talle no se editan: si hay un error, eliminá la prenda y cargala de nuevo. El stock se cambia con los botones de la lista.");
  formulario.scrollIntoView({ behavior: "smooth" });
  $("nombre").focus();
}

function salirEdicion() {
  editandoId = null;
  formulario.reset();
  ponerBloques(true);
  $("titulo-form").textContent = "Agregar prenda";
  $("btn-guardar").textContent = "Agregar prenda";
  $("btn-cancelar").hidden = true;
}

$("btn-cancelar").addEventListener("click", () => {
  salirEdicion();
  avisar("");
});

formulario.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (enviando) return;
  enviando = true;
  $("btn-guardar").disabled = true;

  try {
    const datos = {
      nombre: $("nombre").value.trim(),
      descripcion: $("descripcion").value.trim(),
      materiales: $("materiales").value.trim(),
      detalles: $("detalles").value.trim(),
      categoria: $("categoria").value,
      estilo: $("estilo").value.trim(),
      precio: Number($("precio").value),
      drop_id: $("drop-prenda").value ? Number($("drop-prenda").value) : null,
    };

    if (editandoId !== null) {
      await llamarAPI(`/productos/${editandoId}`, enJson("PUT", datos));
      salirEdicion();
      await cargarTodo();
      avisar("Cambios guardados.");
      return;
    }

    // Se valida todo ANTES de subir cualquier foto
    const talle = $("talle").value.trim();
    const cantidad = Number($("cantidad").value);
    if (!talle) throw new Error("Falta el talle.");
    if (!Number.isInteger(cantidad) || cantidad < 1) throw new Error("La cantidad tiene que ser 1 o más.");

    const archivos = [];
    for (const [etiqueta, id] of FOTOS) {
      const archivo = $(id).files[0];
      if (!archivo) continue;
      if (!TIPOS_FOTO.includes(archivo.type)) throw new Error(`La foto de ${etiqueta} tiene que ser JPG, PNG o WEBP.`);
      if (archivo.size > MAX_BYTES) throw new Error(`La foto de ${etiqueta} pesa más de 5 MB.`);
      archivos.push([etiqueta, archivo]);
    }
    if (!archivos.length) throw new Error("Falta la foto de frente.");

    const color = $("color").value;
    const imagenes = [];
    for (const [etiqueta, archivo] of archivos) {
      avisar(`Subiendo foto de ${etiqueta}...`);
      const cuerpo = new FormData();
      cuerpo.append("archivo", archivo);   // el nombre "archivo" tiene que coincidir con main.py
      const subida = await llamarAPI("/imagenes", { method: "POST", body: cuerpo });
      imagenes.push({ ruta: subida.ruta, etiqueta, color });
    }

    await llamarAPI("/productos", enJson("POST", {
      ...datos,
      imagenes,
      variantes: [{ talle, color, stock: cantidad }],
    }));

    formulario.reset();
    await cargarTodo();
    avisar("Prenda agregada.");
  } catch (error) {
    avisar(error.message);
  } finally {
    enviando = false;
    $("btn-guardar").disabled = false;
  }
});

// ---------- Login y salida ----------
async function entrar() {
  mostrarPanel();
  avisar("");
  avisarDrops("");
  try {
    await cargarTodo();
  } catch (error) {
    avisar(error.message);
  }
}

$("form-login").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("mensaje-login").textContent = "";

  try {
    const datos = await llamarAPI("/login", enJson("POST", { password: $("password").value }));
    token = datos.token;
    guardarToken(token);
    $("form-login").reset();
    await entrar();
  } catch (error) {
    $("mensaje-login").textContent = error.message;
  }
});

$("btn-salir").addEventListener("click", () => cerrarSesion());

// ---------- Arranque ----------
if (token) entrar();
else mostrarLogin();