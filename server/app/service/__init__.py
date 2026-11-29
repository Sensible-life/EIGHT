"""Account, sync, media, community and mission routers."""

from fastapi import APIRouter
from . import accounts, admin, community, media, missions
from .database import initialize

initialize()
router = APIRouter(prefix="/service")
for module in (accounts, media, community, missions, admin):
    router.include_router(module.router)
