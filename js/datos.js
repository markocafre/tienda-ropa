// Dirección del servidor. En tu PC es esta; al publicar se cambia por la real.
const API_URL = "http://127.0.0.1:8000";
const NUMERO_WHATSAPP = "543454331463";

// ---------- Pedidos al servidor ----------
async function pedir(ruta) {
  const respuesta = await fetch(API_URL + ruta);
  if (!respuesta.ok) {
    const error = new Error("Error del servidor: " + respuesta.status);
    error.estado = respuesta.status;
    throw error;
  }
  return await respuesta.json();
}

function cargarProductosDesdeAPI() { return pedir("/productos"); }
function cargarCategoriasDesdeAPI() { return pedir("/categorias"); }
function cargarDropsDesdeAPI() { return pedir("/drops"); }

// Devuelve null si la prenda no existe
async function cargarProductoDesdeAPI(id) {
  try {
    return await pedir("/productos/" + encodeURIComponent(id));
  } catch (error) {
    if (error.estado === 404) return null;
    throw error;
  }
}

// ---------- Utilidades compartidas ----------
// Estado de una prenda según el stock de todas sus variantes (talle + color)
function calcularEstado(producto) {
  let disponibles = 0;
  let reservadas = 0;

  for (const variante of producto.variantes) {
    disponibles += variante.stock - variante.reservadas;
    reservadas += variante.reservadas;
  }

  if (disponibles > 0) return "disponible";
  if (reservadas > 0) return "reservado";
  return "agotado";
}

// Las fotos subidas desde el panel viven en el servidor; las de la carpeta img, en el sitio
function urlImagen(ruta) {
  if (ruta && ruta.startsWith("/fotos/")) return API_URL + ruta;
  return ruta;
}

// Nombre del color (como se guarda en la base) -> código para dibujar el círculo
const COLORES = {
  negro: "#111111", blanco: "#ffffff", gris: "#9a9a9a", "gris oscuro": "#4a4a4a",
  beige: "#d8c8a8", azul: "#2f5fb3", marino: "#1c2a4a", verde: "#2f7d4f",
  marron: "#6b4a2f", "marrón": "#6b4a2f", rojo: "#c8201e", bordo: "#6e1a2a",
  rosa: "#e58aa8", camuflado: "#5c6b3a",
};

function colorHex(nombre) {
  return COLORES[String(nombre).toLowerCase()] || "#cccccc";
}

// ---------- Redes sociales ----------
// Los links vacíos no se muestran. Pegá acá los que falten.
const REDES = {
  instagram: "https://www.instagram.com/zigzag.culture/",
  tiktok: "",
  discord: "",
};

// ---------- Cuenta regresiva del próximo drop ----------
// Convierte "2026-12-20" (solo fecha) o "2026-12-20T20:00:00" en una fecha de tu zona horaria.
// Una fecha sola se arma a mano porque, si no, el navegador la toma como hora UTC y se corre un día.
function fechaLocal(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(texto);
}

function activarAviso(id) {
  const aviso = document.getElementById(id);
  if (!aviso) return;

  cargarDropsDesdeAPI().then(drops => {
    const ahora = new Date();
    const proximos = drops
      .filter(d => d.estado === "proximo" && d.fecha)
      .map(d => ({ nombre: d.nombre, fecha: fechaLocal(d.fecha) }))
      .filter(d => d.fecha > ahora)          // también descarta fechas inválidas
      .sort((a, b) => a.fecha - b.fecha);
    if (!proximos.length) return;            // sin próximo drop, queda el texto fijo del HTML

    const drop = proximos[0];
    const dos = (n) => String(n).padStart(2, "0");
    let reloj;

    function actualizar() {
      const falta = drop.fecha - new Date();
      if (falta <= 0) {
        aviso.textContent = drop.nombre + " · ya disponible";
        clearInterval(reloj);
        return;
      }
      const seg = Math.floor(falta / 1000);
      const dias = Math.floor(seg / 86400);
      const horas = Math.floor((seg % 86400) / 3600);
      const min = Math.floor((seg % 3600) / 60);
      aviso.textContent =
        `${drop.nombre} · ${dias}d ${dos(horas)}h ${dos(min)}m ${dos(seg % 60)}s`;
    }

    actualizar();
    reloj = setInterval(actualizar, 1000);
  }).catch(() => {});                        // si falla, queda el texto fijo
}