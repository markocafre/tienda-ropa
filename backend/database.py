from sqlalchemy import ForeignKey, create_engine
from sqlalchemy.orm import (
    DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker,
)

# El archivo tienda.db se crea solo en la carpeta backend
engine = create_engine(
    "sqlite:///tienda.db",
    connect_args={"check_same_thread": False},
)
SessionLocal = sessionmaker(bind=engine)


class Base(DeclarativeBase):
    pass


class Producto(Base):
    __tablename__ = "productos"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str]
    drop: Mapped[str] = mapped_column(default="")
    descripcion: Mapped[str] = mapped_column(default="")
    precio: Mapped[int]
    imagen: Mapped[str] = mapped_column(default="")

    variantes: Mapped[list["Variante"]] = relationship(
        back_populates="producto",
        cascade="all, delete-orphan",
        order_by="Variante.id",
    )


class Variante(Base):
    __tablename__ = "variantes"

    id: Mapped[int] = mapped_column(primary_key=True)
    producto_id: Mapped[int] = mapped_column(ForeignKey("productos.id"))
    talle: Mapped[str]
    stock: Mapped[int]
    reservadas: Mapped[int] = mapped_column(default=0)

    producto: Mapped["Producto"] = relationship(back_populates="variantes")