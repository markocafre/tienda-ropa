import getpass
import json
import secrets

from seguridad import ARCHIVO, hashear_password

password = getpass.getpass("Nueva contraseña del gerente: ")
repetida = getpass.getpass("Repetila: ")

if password != repetida:
    raise SystemExit("Las contraseñas no coinciden.")
if len(password) < 8:
    raise SystemExit("Usá al menos 8 caracteres.")

ARCHIVO.write_text(
    json.dumps({
        "clave_token": secrets.token_hex(32),
        "password_hash": hashear_password(password),
    }),
    encoding="utf-8",
)
print("Listo. Se creó secretos.json.")