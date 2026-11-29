import os
from fastapi import APIRouter
from ..separation import pick_device

router = APIRouter()


@router.get("/health")
def health():
    return {
        "ok": True,
        "device": pick_device(),
        "models": ["htdemucs", "htdemucs_ft", "htdemucs_6s"],
        "providers": {
            "demucs": {"ready": True},
            "lalal": {"ready": bool(os.environ.get("LALAL_API_KEY", "").strip())},
        },
    }
