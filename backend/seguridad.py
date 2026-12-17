import hashlib
import hmac
import json
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

ARCHIVO = Path(__file__).parent / "secretos.json"
ITERACIONES = 600_000     # hace lento adivinar contraseñas probando muchas
HORAS_SESION = 12


def hashear_password(password: str) -> str:
    salt = secrets.token_bytes(16)   # dato aleatorio: dos contraseñas iguales dan hashes distintos
    hash_ = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, ITERACIONES)
    return salt.hex() + ":" + hash_.hex()


def verificar_password(password: str, guardado: str) -> bool:
    try:
        salt_hex, hash_hex = guardado.split(":")
        salt = bytes.fromhex(salt_hex)
        esperado = bytes.fromhex(hash_hex)
    except ValueError:
        return False
    calculado = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, ITERACIONES)
    return hmac.compare_digest(calculado, esperado)


def cargar_secretos() -> dict:
    # En tu compu se leen de un archivo local. Al publicar se leen de variables de entorno.
    if ARCHIVO.exists():
        return json.loads(ARCHIVO.read_text(encoding="utf-8"))
    return {
        "clave_token": os.environ.get("CLAVE_TOKEN", ""),
        "password_hash": os.environ.get("PASSWORD_HASH", ""),
    }


SECRETOS = cargar_secretos()


def crear_token() -> str:
    vence = datetime.now(timezone.utc) + timedelta(hours=HORAS_SESION)
    return jwt.encode(
        {"sub": "gerente", "exp": vence},
        SECRETOS["clave_token"],
        algorithm="HS256",
    )


esquema = HTTPBearer(auto_error=False)


# Se usa como "guardia" en los endpoints que solo puede usar el gerente
def requiere_admin(credenciales: HTTPAuthorizationCredentials | None = Depends(esquema)):
    if credenciales is None:
        raise HTTPException(status_code=401, detail="Iniciá sesión para continuar.")
    try:
        jwt.decode(
            credenciales.credentials,
            SECRETOS["clave_token"],
            algorithms=["HS256"],
        )
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=401,
            detail="Sesión vencida o inválida. Volvé a iniciar sesión.",
        )