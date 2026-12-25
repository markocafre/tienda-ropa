import os
from datetime import datetime
from typing import Optional

from sqlalchemy import ForeignKey, create_engine
from sqlalchemy.orm import (
    DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker,
)

# En tu PC no existe DATABASE_URL y se usa el archivo tienda.db.
# En el servidor se define DATABASE_URL con la dirección de la base online.
URL_BD = os.environ.get("DATABASE_URL", "sqlite:///tienda.db")

if URL_BD.startswith("postgres://"):
    URL_BD = URL_BD.replace("postgres://", "postgresql+psycopg://", 1)
elif URL_BD.startswith("postgresql://"):
    URL_BD = URL_BD.replace("postgresql://", "postgresql+psycopg://", 1)

argumentos = {"check_same_thread": False} if URL_BD.startswith("sqlite") else {}

engine = create_engine(URL_BD, connect_args=argumentos, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine)


class Base(DeclarativeBase):
    pass


class Drop(Base):
    __tablename__ = "drops"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str]
    fecha: Mapped[Optional[datetime]] = mapped_column(default=None)
    estado: Mapped[str] = mapped_column(default="proximo")   # proximo, actual o pasado

    productos: Mapped[list["Producto"]] = relationship(back_populates="drop")


class Producto(Base):
    __tablename__ = "productos"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str]
    descripcion: Mapped[str] = mapped_column(default="")
    materiales: Mapped[str] = mapped_column(default="")
    detalles: Mapped[str] = mapped_column(default="")     # una línea por detalle
    categoria: Mapped[str]
    estilo: Mapped[str] = mapped_column(default="")       # oversize, clásica, estampada...
    precio: Mapped[int]
    drop_id: Mapped[Optional[int]] = mapped_column(ForeignKey("drops.id"), default=None)

    drop: Mapped[Optional["Drop"]] = relationship(back_populates="productos")
    imagenes: Mapped[list["Imagen"]] = relationship(
        back_populates="producto",
        cascade="all, delete-orphan",
        order_by="Imagen.orden",
    )
    variantes: Mapped[list["Variante"]] = relationship(
        back_populates="producto",
        cascade="all, delete-orphan",
        order_by="Variante.id",
    )


class Imagen(Base):
    __tablename__ = "imagenes"

    id: Mapped[int] = mapped_column(primary_key=True)
    producto_id: Mapped[int] = mapped_column(ForeignKey("productos.id"))
    ruta: Mapped[str]
    etiqueta: Mapped[str] = mapped_column(default="frente")
    color: Mapped[str] = mapped_column(default="")        # vacío = sirve para todos los colores
    orden: Mapped[int] = mapped_column(default=0)

    producto: Mapped["Producto"] = relationship(back_populates="imagenes")


class Variante(Base):
    __tablename__ = "variantes"

    id: Mapped[int] = mapped_column(primary_key=True)
    producto_id: Mapped[int] = mapped_column(ForeignKey("productos.id"))
    talle: Mapped[str]
    color: Mapped[str] = mapped_column(default="")
    stock: Mapped[int]
    reservadas: Mapped[int] = mapped_column(default=0)

    producto: Mapped["Producto"] = relationship(back_populates="variantes")