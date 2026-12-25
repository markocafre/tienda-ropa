import os
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Literal, get_args

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from database import Base, Drop, Imagen, Producto, SessionLocal, Variante, engine
from seguridad import SECRETOS, crear_token, requiere_admin, verificar_password

# Crea las tablas si todavía no existen
Base.metadata.create_all(engine)

app = FastAPI()

ORIGENES = os.environ.get(
    "ORIGENES_PERMITIDOS",
    "http://localhost:63342,http://127.0.0.1:63342",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in ORIGENES if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- Fotos ----------
CARPETA_FOTOS = Path(__file__).parent / "subidas"
CARPETA_FOTOS.mkdir(exist_ok=True)
MAX_BYTES = 5 * 1024 * 1024    # 5 MB

app.mount("/fotos", StaticFiles(directory=CARPETA_FOTOS), name="fotos")


def detectar_extension(datos: bytes):
    # Mira los primeros bytes: cada formato de imagen tiene una "firma" propia
    if datos.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if datos.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return ".webp"
    return None


def borrar_foto(ruta: str):
    # Solo borra fotos que subió el panel (no las de la carpeta img)
    if ruta.startswith("/fotos/"):
        (CARPETA_FOTOS / Path(ruta).name).unlink(missing_ok=True)


# Entrega una sesión de base de datos a cada pedido y la cierra al terminar
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------- Valores permitidos (una sola fuente de verdad) ----------
Categoria = Literal["remeras", "pantalones", "medias", "gorras"]
CATEGORIAS = list(get_args(Categoria))
Etiqueta = Literal["frente", "espalda", "estampado", "detalle", "modelo"]
EstadoDrop = Literal["proximo", "actual", "pasado"]


# ---------- Formato de los datos que se aceptan ----------
class DropNuevo(BaseModel):
    nombre: str = Field(min_length=1, max_length=60)
    fecha: datetime | None = None
    estado: EstadoDrop = "proximo"


class VarianteNueva(BaseModel):
    talle: str = Field(min_length=1, max_length=20)
    color: str = Field(default="", max_length=30)
    stock: int = Field(ge=0)


class ImagenNueva(BaseModel):
    ruta: str = Field(pattern=r"^(/fotos/|img/|https://)")
    etiqueta: Etiqueta = "frente"
    color: str = Field(default="", max_length=30)


class DatosProducto(BaseModel):
    nombre: str = Field(min_length=1, max_length=100)
    descripcion: str = Field(default="", max_length=1000)
    materiales: str = Field(default="", max_length=500)
    detalles: str = Field(default="", max_length=1000)
    categoria: Categoria
    estilo: str = Field(default="", max_length=40)
    precio: int = Field(ge=0)
    drop_id: int | None = None


class ProductoNuevo(DatosProducto):
    imagenes: list[ImagenNueva] = Field(min_length=1)
    variantes: list[VarianteNueva] = Field(min_length=1)


class Credenciales(BaseModel):
    password: str


# ---------- Funciones auxiliares ----------
def drop_a_dict(d: Drop | None):
    if d is None:
        return None
    return {
        "id": d.id,
        "nombre": d.nombre,
        "fecha": d.fecha.isoformat() if d.fecha else None,
        "estado": d.estado,
    }


# Convierte un objeto de la base en el diccionario que viaja como JSON
def a_dict(p: Producto):
    return {
        "id": p.id,
        "nombre": p.nombre,
        "descripcion": p.descripcion,
        "materiales": p.materiales,
        "detalles": p.detalles,
        "categoria": p.categoria,
        "estilo": p.estilo,
        "precio": p.precio,
        "drop": drop_a_dict(p.drop),
        "es_nuevo": p.drop is not None and p.drop.estado == "actual",
        "imagen": p.imagenes[0].ruta if p.imagenes else "",    # foto de portada
        "imagenes": [
            {"ruta": i.ruta, "etiqueta": i.etiqueta, "color": i.color}
            for i in p.imagenes
        ],
        "variantes": [
            {"id": v.id, "talle": v.talle, "color": v.color,
             "stock": v.stock, "reservadas": v.reservadas}
            for v in p.variantes
        ],
    }


def campos(datos: DatosProducto) -> dict:
    return {
        "nombre": datos.nombre.strip(),
        "descripcion": datos.descripcion.strip(),
        "materiales": datos.materiales.strip(),
        "detalles": datos.detalles.strip(),
        "categoria": datos.categoria,
        "estilo": datos.estilo.strip().lower(),
        "precio": datos.precio,
        "drop_id": datos.drop_id,
    }


def buscar_producto(db: Session, producto_id: int) -> Producto:
    producto = db.get(Producto, producto_id)
    if producto is None:
        raise HTTPException(status_code=404, detail="Prenda no encontrada.")
    return producto


def buscar_drop(db: Session, drop_id: int) -> Drop:
    drop = db.get(Drop, drop_id)
    if drop is None:
        raise HTTPException(status_code=404, detail="Drop no encontrado.")
    return drop


def validar_drop(db: Session, drop_id: int | None):
    if drop_id is not None and db.get(Drop, drop_id) is None:
        raise HTTPException(status_code=400, detail="El drop elegido no existe.")


def validar_variantes(variantes: list[VarianteNueva]):
    vistos = set()
    for v in variantes:
        clave = (v.talle.strip().lower(), v.color.strip().lower())
        if clave in vistos:
            raise HTTPException(status_code=400, detail="Hay un talle repetido con el mismo color.")
        vistos.add(clave)


# ---------- Login ----------
@app.post("/login")
def login(datos: Credenciales):
    if not SECRETOS.get("password_hash") or not SECRETOS.get("clave_token"):
        raise HTTPException(status_code=500, detail="El servidor no tiene contraseña configurada.")
    if not verificar_password(datos.password, SECRETOS["password_hash"]):
        time.sleep(1)    # frena un poco a quien prueba contraseñas al azar
        raise HTTPException(status_code=401, detail="Contraseña incorrecta.")
    return {"token": crear_token()}


# ---------- Endpoints públicos ----------
@app.get("/categorias")
def listar_categorias():
    return CATEGORIAS


@app.get("/drops")
def listar_drops(db: Session = Depends(get_db)):
    drops = db.scalars(select(Drop).order_by(Drop.id.desc())).all()
    return [drop_a_dict(d) for d in drops]


@app.get("/productos")
def listar_productos(db: Session = Depends(get_db)):
    productos = db.scalars(select(Producto).order_by(Producto.id)).all()
    return [a_dict(p) for p in productos]


@app.get("/productos/{producto_id}")
def ver_producto(producto_id: int, db: Session = Depends(get_db)):
    return a_dict(buscar_producto(db, producto_id))


# ---------- Endpoints solo para el gerente: drops ----------
@app.post("/drops", status_code=201, dependencies=[Depends(requiere_admin)])
def crear_drop(datos: DropNuevo, db: Session = Depends(get_db)):
    drop = Drop(nombre=datos.nombre.strip(), fecha=datos.fecha, estado=datos.estado)
    db.add(drop)
    db.commit()
    db.refresh(drop)
    return drop_a_dict(drop)


@app.put("/drops/{drop_id}", dependencies=[Depends(requiere_admin)])
def editar_drop(drop_id: int, datos: DropNuevo, db: Session = Depends(get_db)):
    drop = buscar_drop(db, drop_id)
    drop.nombre = datos.nombre.strip()
    drop.fecha = datos.fecha
    drop.estado = datos.estado
    db.commit()
    return drop_a_dict(drop)


@app.delete("/drops/{drop_id}", dependencies=[Depends(requiere_admin)])
def eliminar_drop(drop_id: int, db: Session = Depends(get_db)):
    drop = buscar_drop(db, drop_id)
    if drop.productos:
        raise HTTPException(status_code=400, detail="Este drop tiene prendas. Movelas o eliminalas primero.")
    db.delete(drop)
    db.commit()
    return {"ok": True}


# ---------- Endpoints solo para el gerente: fotos y prendas ----------
@app.post("/imagenes", status_code=201, dependencies=[Depends(requiere_admin)])
async def subir_imagen(archivo: UploadFile = File(...)):
    # Lee como mucho 1 byte más que el máximo: alcanza para saber si se pasó
    datos = await archivo.read(MAX_BYTES + 1)
    if len(datos) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="La foto pesa más de 5 MB.")

    extension = detectar_extension(datos)
    if extension is None:
        raise HTTPException(status_code=400, detail="Formato no válido. Usá JPG, PNG o WEBP.")

    nombre = uuid.uuid4().hex + extension    # nombre aleatorio, nunca el original
    (CARPETA_FOTOS / nombre).write_bytes(datos)
    return {"ruta": f"/fotos/{nombre}"}


@app.post("/productos", status_code=201, dependencies=[Depends(requiere_admin)])
def crear_producto(datos: ProductoNuevo, db: Session = Depends(get_db)):
    validar_drop(db, datos.drop_id)
    validar_variantes(datos.variantes)

    producto = Producto(
        **campos(datos),
        imagenes=[
            Imagen(ruta=i.ruta, etiqueta=i.etiqueta, color=i.color.strip().lower(), orden=n)
            for n, i in enumerate(datos.imagenes)
        ],
        variantes=[
            Variante(talle=v.talle.strip(), color=v.color.strip().lower(), stock=v.stock)
            for v in datos.variantes
        ],
    )
    db.add(producto)
    db.commit()
    db.refresh(producto)
    return a_dict(producto)


# Edita los datos de la prenda (precio, texto, categoría, drop...). No toca fotos ni stock.
@app.put("/productos/{producto_id}", dependencies=[Depends(requiere_admin)])
def editar_producto(producto_id: int, datos: DatosProducto, db: Session = Depends(get_db)):
    producto = buscar_producto(db, producto_id)
    validar_drop(db, datos.drop_id)
    for clave, valor in campos(datos).items():
        setattr(producto, clave, valor)
    db.commit()
    return a_dict(producto)


# Ahora cada variante (talle + color) tiene su propio id
@app.post("/variantes/{variante_id}/{accion}", dependencies=[Depends(requiere_admin)])
def modificar_stock(variante_id: int, accion: str, db: Session = Depends(get_db)):
    variante = db.get(Variante, variante_id)
    if variante is None:
        raise HTTPException(status_code=404, detail="Variante no encontrada.")

    libres = variante.stock - variante.reservadas

    if accion == "sumar":
        variante.stock += 1
    elif accion == "reservar":
        if libres <= 0:
            raise HTTPException(status_code=400, detail="No hay unidades libres para reservar.")
        variante.reservadas += 1
    elif accion == "liberar":
        if variante.reservadas <= 0:
            raise HTTPException(status_code=400, detail="No hay reservas para liberar.")
        variante.reservadas -= 1
    elif accion == "vender":
        if libres <= 0:
            raise HTTPException(status_code=400, detail="No hay unidades libres para vender.")
        variante.stock -= 1
    elif accion == "entregar":
        if variante.reservadas <= 0:
            raise HTTPException(status_code=400, detail="No hay reservas para entregar.")
        variante.reservadas -= 1
        variante.stock -= 1
    else:
        raise HTTPException(status_code=404, detail="Acción desconocida.")

    db.commit()
    return a_dict(variante.producto)


@app.delete("/productos/{producto_id}", dependencies=[Depends(requiere_admin)])
def eliminar_producto(producto_id: int, db: Session = Depends(get_db)):
    producto = buscar_producto(db, producto_id)
    rutas = [i.ruta for i in producto.imagenes]
    db.delete(producto)
    db.commit()
    for ruta in rutas:    # recién ahora, con la prenda ya borrada de la base
        borrar_foto(ruta)
    return {"ok": True}