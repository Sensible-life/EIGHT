"""Display API composition. Room state is exported for diagnostics and tests."""

from fastapi import APIRouter
from .display import pages, recordings, relay, speech
from .display.state import rooms as rooms
from .personalization.routes import router as personas_router

router = APIRouter()
for module in (recordings, pages, relay, speech):
    router.include_router(module.router)
router.include_router(personas_router)
