import base64
import binascii
import re
from fastapi import APIRouter, Cookie, HTTPException, Depends
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select
from app.database import get_session
from app.models import User
from app.utils.profile_defaults import default_avatar, profile_permissions
from app.utils.user_lookup import get_user_by_slug_or_404
from pydantic import BaseModel, Field, field_validator
from typing import Dict, Optional
from app.response_message import UserSettingsResponse, UserUpdateResponse

RESERVED_SLUGS = ["admin", "settings", "dashboard", "api", "auth", "login"]

# Images acceptées pour l'avatar et la bannière : jamais de SVG (scripts possibles s'il est ouvert hors d'une balise <img>)
MAX_IMAGE_BYTES = 2 * 1024 * 1024
_DATA_URL = re.compile(r"^data:image/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$")

def validate_image_url(v: Optional[str]) -> Optional[str]:
    if v is None or v == "": return None
    if v.startswith("https://") and len(v) <= 2048 and not any(c.isspace() for c in v): return v
    match = _DATA_URL.match(v)
    if not match: raise ValueError("Image invalide : formats acceptés PNG, JPEG, WebP et GIF (ou une URL https).")
    try: raw = base64.b64decode(match.group(2), validate=True)
    except (binascii.Error, ValueError): raise ValueError("Image invalide : données illisibles.")
    if len(raw) > MAX_IMAGE_BYTES: raise ValueError("Image trop lourde (2 Mo maximum).")
    return v

class UserUpdate(BaseModel):
    display_name: Optional[str] = None
    bio: Optional[str] = Field(default=None, max_length=500)
    slug: Optional[str] = None
    avatar_url: Optional[str] = None
    banner_url: Optional[str] = None
    perms: Optional[Dict[str, bool]] = None

    @field_validator("display_name", "perms")
    @classmethod
    def reject_null(cls, value):
        if value is None:
            raise ValueError("Ce champ ne peut pas être nul.")
        return value

    @field_validator("avatar_url", "banner_url")
    @classmethod
    def validate_images(cls, v: Optional[str]):
        return validate_image_url(v)

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, v: str):
        if v is None: return v
        if len(v) > 30: raise ValueError("Le slug ne doit pas dépasser 30 caractères.")
        if not re.match(r"^[a-z0-9-]+$", v): raise ValueError("Le slug ne peut contenir que des minuscules, chiffres et tirets.")
        if v.isdigit(): raise ValueError("Le slug ne peut pas être composé uniquement de chiffres.")
        if v.lower() in RESERVED_SLUGS: raise ValueError("Ce nom d'utilisateur est réservé.")
        return v.lower()

def verify_owner(slug: str, session_id: str, db: Session):
    if not session_id: raise HTTPException(status_code=401, detail="Non connecté")
    # On cherche l'utilisateur qui possède ce session_id
    current_user = db.exec(select(User).where(User.session_id == session_id)).first()
    if not current_user: raise HTTPException(status_code=401, detail="Session invalide")

    # Profil visé : par identifiant numérique ou par slug
    target = get_user_by_slug_or_404(db, slug, detail="Profil introuvable")
    # Seul le propriétaire du profil peut le lire ou le modifier
    if target.id != current_user.id: raise HTTPException(status_code=403, detail="Action non autorisée sur ce profil")
    return target

router = APIRouter()


def _settings(user: User) -> UserSettingsResponse:
    return UserSettingsResponse(
        display_name=user.display_name, bio=user.bio, slug=user.slug,
        avatar_url=user.avatar_url, banner_url=user.banner_url, perms=profile_permissions(user),
        default_avatar_url=default_avatar(user),
    )


@router.patch(
    "/{slug}",
    summary="Mettre à jour le profil utilisateur",
    response_model=UserUpdateResponse,
    responses={
        200: {"description": "Profil mis à jour avec succès."},
        400: {"description": "Slug déjà utilisé ou données invalides."},
        401: {"description": "Non connecté."},
        402: {"description": "Nom d'affichage trop long."},
        403: {"description": "Action non autorisée sur ce profil."},
        404: {"description": "Profil introuvable."}
    }
)
def update_user_profile(
    slug: str, 
    user_data: UserUpdate,
    session_id: Optional[str] = Cookie(None),
    session: Session = Depends(get_session)
):
    """
    Permet de modifier les détails du profil (bio, avatar, bannières) et les permissions.
    
    **Processus :**
    1. Identification de l'utilisateur via le cookie de session.
    2. Correspondance avec le slug demandé.
    3. Application des modifications uniquement sur les champs fournis.
    """
    db_user = verify_owner(slug, session_id, session)
    update_data = user_data.model_dump(exclude_unset=True)

    new_slug = update_data.get("slug")
    changes_slug = new_slug is not None and new_slug != db_user.slug
    if changes_slug:
        is_taken = session.exec(select(User.id).where(User.slug == new_slug)).first()
        if is_taken: raise HTTPException(status_code=400, detail="Cet url personnalisé est déjà pris.")
    if "display_name" in update_data and len(update_data["display_name"]) > 20:
        raise HTTPException(status_code=402, detail="Nom d'affichage trop long.")

    for key, value in update_data.items():
        if key == "perms" and isinstance(value, dict):
            db_user.perms = {**profile_permissions(db_user), **value}
        else: setattr(db_user, key, value)
    session.add(db_user)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        if changes_slug and session.exec(select(User.id).where(User.slug == new_slug)).first() is not None:
            raise HTTPException(status_code=400, detail="Cet url personnalisé est déjà pris.")
        raise
    session.refresh(db_user)

    return UserUpdateResponse(user=_settings(db_user))

@router.get("/{slug}", response_model=UserSettingsResponse)
def get_user_settings(
    slug: str,
    session_id: Optional[str] = Cookie(None),
    session: Session = Depends(get_session)
):
    """
    Récupère l'intégralité des informations de compte pour l'édition.

    **Sécurité stricte :**
    Contrairement à une route de profil publique, cette route utilise la fonction `verify_owner`. 
    Elle compare le `session_id` stocké dans les cookies avec le propriétaire du `slug` demandé. 
    Si les deux ne correspondent pas, une erreur **403 Forbidden** est renvoyée.

    **Champs sensibles :**
    Cette route expose l'objet `perms`, qui contient les réglages de confidentialité (ex: `dashboard: private/public`) que seul l'utilisateur doit pouvoir consulter et modifier.
    """
    return _settings(verify_owner(slug, session_id, session))
