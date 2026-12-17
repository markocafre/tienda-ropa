const CLAVE_PRODUCTOS = "tienda-productos";

function cargarProductos() {
  try {
    const guardado = localStorage.getItem(CLAVE_PRODUCTOS);
    if (guardado) return JSON.parse(guardado);
  } catch (error) {
    console.error("No se pudo leer el almacenamiento", error);
  }
  // Copia, para no modificar los datos de ejemplo originales
  return JSON.parse(JSON.stringify(productosIniciales));
}

function guardarProductos(lista) {
  localStorage.setItem(CLAVE_PRODUCTOS, JSON.stringify(lista));
}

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
const API_URL = "http://127.0.0.1:8000";