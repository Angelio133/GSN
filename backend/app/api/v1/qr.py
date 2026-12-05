"""QR codes signés : génération (admin), image PNG (admin), vérification (agent et admin)."""
import io
import uuid

import qrcode
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.deps import require_roles
from app.core.qr_signing import public_key_pem, sign_qr, verify_qr
from app.db.session import get_db
from app.models import RoleCode, User, Vehicle
from app.schemas.registry import QrOut, QrVerifyIn, QrVerifyOut
from app.services.registry import vehicle_detail

router = APIRouter(tags=["qr"])
admin_only = require_roles(RoleCode.admin)
admin_or_agent = require_roles(RoleCode.admin, RoleCode.agent)


def _vehicle(db: Session, vehicle_id: uuid.UUID) -> Vehicle:
    v = db.get(Vehicle, vehicle_id)
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Véhicule introuvable")
    return v


def _keys_missing() -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                         "Clés de signature des QR absentes : lancer infra/scripts/gen_qr_keys.py")


@router.get("/vehicles/{vehicle_id}/qr", response_model=QrOut)
def get_qr(vehicle_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(admin_only)):
    v = _vehicle(db, vehicle_id)
    try:
        return QrOut(payload=sign_qr(v.id, v.qr_serial), qr_serial=v.qr_serial)
    except FileNotFoundError:
        raise _keys_missing() from None


@router.post("/vehicles/{vehicle_id}/qr/regenerate", response_model=QrOut)
def regenerate_qr(vehicle_id: uuid.UUID, request: Request, db: Session = Depends(get_db),
                  admin: User = Depends(admin_only)):
    """Nouveau QR (perte, vol, falsification) : l'ancien devient immédiatement invalide."""
    v = _vehicle(db, vehicle_id)
    v.qr_serial += 1
    audit(db, action="vehicle.qr_regenerate", user_id=admin.id, entity="vehicle", entity_id=v.id,
          before={"qr_serial": v.qr_serial - 1}, after={"qr_serial": v.qr_serial}, request=request)
    db.commit()
    try:
        return QrOut(payload=sign_qr(v.id, v.qr_serial), qr_serial=v.qr_serial)
    except FileNotFoundError:
        raise _keys_missing() from None


@router.get("/vehicles/{vehicle_id}/qr.png")
def qr_png(vehicle_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(admin_only)):
    v = _vehicle(db, vehicle_id)
    try:
        payload = sign_qr(v.id, v.qr_serial)
    except FileNotFoundError:
        raise _keys_missing() from None
    img = qrcode.make(payload, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png",
                    headers={"Cache-Control": "no-store",
                             "Content-Disposition": f'inline; filename="qr-{v.plate.replace(" ", "_")}.png"'})


@router.get("/qr/public-key", response_class=Response)
def qr_public_key(_: User = Depends(admin_or_agent)):
    """Clé publique pour la vérification hors ligne dans l'application agent."""
    try:
        return Response(content=public_key_pem(), media_type="application/x-pem-file")
    except FileNotFoundError:
        raise _keys_missing() from None


@router.post("/qr/verify", response_model=QrVerifyOut)
def verify(body: QrVerifyIn, db: Session = Depends(get_db), _: User = Depends(admin_or_agent)):
    try:
        claims = verify_qr(body.payload)
    except FileNotFoundError:
        raise _keys_missing() from None
    if claims is None:
        return QrVerifyOut(valid=False, reason="QR non authentique : signature invalide")
    v = db.get(Vehicle, claims.vehicle_id)
    if v is None:
        return QrVerifyOut(valid=False, reason="Véhicule inconnu du registre")
    if claims.qr_serial != v.qr_serial:
        return QrVerifyOut(valid=False, reason="QR révoqué : un nouveau QR a été émis pour ce véhicule",
                           vehicle=vehicle_detail(db, v))
    return QrVerifyOut(valid=True, vehicle=vehicle_detail(db, v))
