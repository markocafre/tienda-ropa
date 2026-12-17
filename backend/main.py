import time

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from database import Base, Producto, SessionLocal, Variante, engine
from seguridad import SECRETOS, crear_token, requiere_admin, verificar_password

# Crea las tablas si todavía no existen
Base.metadata.create_all(engine)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:63342", "http://127.0.0.1:63342"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# Entrega una sesión de base de datos a cada pedido y la cierra al terminar
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------- Formato de los datos que se aceptan ----------
class VarianteNueva(BaseModel):
    talle: str = Field(min_length=1)
    stock: int = Field(ge=0)


class ProductoNuevo(BaseModel):
    nombre: str = Field(min_length=1)
    drop: str = ""
    descripcion: str = ""
    precio: int = Field(ge=0)
    imagen: str = ""
    variantes: list[VarianteNueva] = Field(min_length=1)


class Credenciales(BaseModel):
    password: str


# ---------- Funciones auxiliares ----------
def a_dict(p: Producto):
    return {
        "id": p.id,
        "nombre": p.nombre,
        "drop": p.drop,
        "descripcion": p.descripcion,
        "precio": p.precio,
        "imagen": p.imagen,
        "variantes": [
            {"talle": v.talle, "stock": v.stock, "reservadas": v.reservadas}
            for v in p.variantes
        ],
    }


def buscar_producto(db: Session, producto_id: int) -> Producto:
    producto = db.get(Producto, producto_id)
    if producto is None:
        raise HTTPException(status_code=404, detail="Prenda no encontrada.")
    return producto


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
@app.get("/productos")
def listar_productos(db: Session = Depends(get_db)):
    productos = db.scalars(select(Producto).order_by(Producto.id)).all()
    return [a_dict(p) for p in productos]


# ---------- Endpoints solo para el gerente ----------
@app.post("/productos", status_code=201, dependencies=[Depends(requiere_admin)])
def crear_producto(nuevo: ProductoNuevo, db: Session = Depends(get_db)):
    producto = Producto(
        nombre=nuevo.nombre.strip(),
        drop=nuevo.drop.strip(),
        descripcion=nuevo.descripcion.strip(),
        precio=nuevo.precio,
        imagen=nuevo.imagen,
        variantes=[
            Variante(talle=v.talle.strip(), stock=v.stock)
            for v in nuevo.variantes
        ],
    )
    db.add(producto)
    db.commit()
    db.refresh(producto)
    return a_dict(producto)


@app.post(
    "/productos/{producto_id}/variantes/{talle}/{accion}",
    dependencies=[Depends(requiere_admin)],
)
def modificar_stock(
    producto_id: int, talle: str, accion: str, db: Session = Depends(get_db)
):
    producto = buscar_producto(db, producto_id)

    variante = next((v for v in producto.variantes if v.talle == talle), None)
    if variante is None:
        raise HTTPException(status_code=404, detail="Talle no encontrado.")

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
    return a_dict(producto)


@app.delete("/productos/{producto_id}", dependencies=[Depends(requiere_admin)])
def eliminar_producto(producto_id: int, db: Session = Depends(get_db)):
    producto = buscar_producto(db, producto_id)
    db.delete(producto)
    db.commit()
    return {"ok": True}