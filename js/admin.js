const CLAVE_TOKEN = "token-gerente";
let productos = [];
let token = leerToken();

const lista = document.getElementById("lista-admin");
const formulario = document.getElementById("form-producto");
const mensaje = document.getElementById("mensaje");

const pantallaLogin = document.getElementById("pantalla-login");
const panelAdmin = document.getElementById("panel-admin");
const btnSalir = document.getElementById("btn-salir");
const formLogin = document.getElementById("form-login");
const inputPassword = document.getElementById("password");
const mensajeLogin = document.getElementById("mensaje-login");

function leerToken() {
  try { return sessionStorage.getItem(CLAVE_TOKEN); } catch (e) { return null; }
}

function guardarToken(valor) {
  try { sessionStorage.setItem(CLAVE_TOKEN, valor); } catch (e) { /* queda solo en memoria */ }
}

function borrarToken() {
  try { sessionStorage.removeItem(CLAVE_TOKEN); } catch (e) { /* nada */ }
}

// ---------- Mostrar una pantalla u otra ----------
function mostrarLogin(texto = "") {
  pantallaLogin.hidden = false;
  panelAdmin.hidden = true;
  btnSalir.hidden = true;
  mensajeLogin.textContent = texto;
}

function mostrarPanel() {
  pantallaLogin.hidden = true;
  panelAdmin.hidden = false;
  btnSalir.hidden = false;
}

function cerrarSesion(texto = "") {
  token = null;
  borrarToken();
  mostrarLogin(texto);
}

// ---------- Utilidades ----------
function avisar(texto) {
  mensaje.textContent = texto;
}

// Evita que un texto con símbolos como < o > rompa la página
function escapar(texto) {
  const div = document.createElement("div");
  div.textContent = texto;
  return div.innerHTML;
}

// Función central para hablar con el backend. Si hay pase, lo manda.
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

  // 401 fuera del login = el pase venció o no sirve
  if (respuesta.status === 401 && ruta !== "/login") {
    const texto = "Tu sesión venció. Volvé a iniciar sesión.";
    cerrarSesion(texto);
    throw new Error(texto);
  }

  if (!respuesta.ok) {
    let detalle = "Error " + respuesta.status;
    try {
      const datos = await respuesta.json();
      if (typeof datos.detail === "string") detalle = datos.detail;
      else detalle = "Revisá los datos ingresados.";
    } catch (e) { /* sin detalle */ }
    throw new Error(detalle);
  }
  return respuesta.json();
}

// Convierte "M:2, L:1" en [{talle:"M", stock:2}, ...]
// Devuelve null si el formato no es válido
function parsearTalles(texto) {
  const variantes = [];

  for (const parte of texto.split(",")) {
    const [talle, stock] = parte.split(":").map(s => s.trim());
    const cantidad = Number(stock);

    if (!talle || stock === undefined || stock === "" ||
        !Number.isInteger(cantidad) || cantidad < 0) {
      return null;
    }
    variantes.push({ talle: talle, stock: cantidad });
  }
  return variantes;
}

// ---------- Lista de prendas ----------
function crearFila(p) {
  const estado = calcularEstado(p);

  const variantes = p.variantes.map(v => `
    <div class="variante">
      <span class="talle-nombre">${escapar(v.talle)}</span>
      <span>Stock: ${v.stock} · Reservadas: ${v.reservadas}</span>
      <div class="acciones">
        <button data-accion="sumar" data-id="${p.id}" data-talle="${escapar(v.talle)}">+1 stock</button>
        <button data-accion="reservar" data-id="${p.id}" data-talle="${escapar(v.talle)}">Reservar</button>
        <button data-accion="liberar" data-id="${p.id}" data-talle="${escapar(v.talle)}">Liberar</button>
        <button data-accion="vender" data-id="${p.id}" data-talle="${escapar(v.talle)}">Vender</button>
        <button data-accion="entregar" data-id="${p.id}" data-talle="${escapar(v.talle)}">Entregar reserva</button>
      </div>
    </div>
  `).join("");

  return `
    <article class="fila">
      <div class="fila-cabecera">
        <div>
          <h3>${escapar(p.nombre)}</h3>
          <p>${escapar(p.drop || "Sin drop")} · $${p.precio.toLocaleString("es-AR")}</p>
        </div>
        <span class="estado ${estado}">${estado}</span>
      </div>
      ${variantes}
      <button class="btn-eliminar" data-accion="eliminar" data-id="${p.id}">Eliminar prenda</button>
    </article>
  `;
}

function mostrarLista() {
  if (productos.length === 0) {
    lista.innerHTML = "<p>No hay prendas cargadas.</p>";
    return;
  }
  lista.innerHTML = productos.map(crearFila).join("");
}

// Pide la lista actualizada al servidor y la dibuja
async function recargar() {
  productos = await cargarProductosDesdeAPI();
  mostrarLista();
}

// Un solo listener para todos los botones de la lista
lista.addEventListener("click", async (evento) => {
  const boton = evento.target.closest("button");
  if (!boton) return;

  const id = boton.dataset.id;
  const accion = boton.dataset.accion;

  try {
    if (accion === "eliminar") {
      const producto = productos.find(p => p.id === Number(id));
      if (!confirm(`¿Eliminar "${producto.nombre}"?`)) return;
      await llamarAPI(`/productos/${id}`, { method: "DELETE" });
    } else {
      const talle = encodeURIComponent(boton.dataset.talle);
      await llamarAPI(`/productos/${id}/variantes/${talle}/${accion}`, { method: "POST" });
    }
    avisar("");
    await recargar();
  } catch (error) {
    avisar(error.message);
  }
});

formulario.addEventListener("submit", async (evento) => {
  evento.preventDefault();

  const variantes = parsearTalles(document.getElementById("talles").value);
  if (!variantes) {
    avisar("Revisá los talles. Formato: M:2, L:1");
    return;
  }

  const archivo = document.getElementById("foto").files[0];
  if (!archivo) {
    avisar("Elegí una foto.");
    return;
  }
  if (archivo.size > 5 * 1024 * 1024) {
    avisar("La foto pesa más de 5 MB.");
    return;
  }

  try {
    // 1) Sube la foto y recibe la ruta donde quedó guardada
    avisar("Subiendo foto...");
    const datosFoto = new FormData();
    datosFoto.append("archivo", archivo);    // el nombre "archivo" tiene que coincidir con main.py
    const subida = await llamarAPI("/imagenes", { method: "POST", body: datosFoto });

    // 2) Crea la prenda con esa ruta
    await llamarAPI("/productos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: document.getElementById("nombre").value.trim(),
        drop: document.getElementById("drop").value.trim(),
        descripcion: document.getElementById("descripcion").value.trim(),
        precio: Number(document.getElementById("precio").value),
        imagen: subida.ruta,
        variantes: variantes,
      }),
    });

    formulario.reset();
    await recargar();
    avisar("Prenda agregada.");
  } catch (error) {
    avisar(error.message);
  }
});

// ---------- Login y salida ----------
async function entrar() {
  mostrarPanel();
  avisar("");
  try {
    await recargar();
  } catch (error) {
    avisar(error.message);
  }
}

formLogin.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  mensajeLogin.textContent = "";

  try {
    const datos = await llamarAPI("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: inputPassword.value }),
    });
    token = datos.token;
    guardarToken(token);
    formLogin.reset();
    await entrar();
  } catch (error) {
    mensajeLogin.textContent = error.message;
  }
});

btnSalir.addEventListener("click", () => cerrarSesion());

// ---------- Arranque ----------
if (token) {
  entrar();
} else {
  mostrarLogin();
}