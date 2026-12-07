"""FastAPI composition root. Run with uvicorn app.main:app."""

import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from .config import DATA_DIR
from .jobs.routes import router as jobs_router
from .jobs.layer_rhythm import router as layer_rhythm_router
from .jobs.descriptors import router as descriptors_router
from .jobs.mood_refresh import router as mood_refresh_router
from .routes.health import router as health_router
from .projection import router as projection_router
from .service import router as service_router
from .mock_explore import router as mock_explore_router
from .choreography import router as choreography_router
from .display.evidence import router as evidence_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)

app = FastAPI(title="Choreo Music Analysis")
for router in (
    projection_router,
    service_router,
    mock_explore_router,
    choreography_router,
    evidence_router,
    health_router,
    jobs_router,
    layer_rhythm_router,
    descriptors_router,
    mood_refresh_router,
):
    app.include_router(router)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.mount("/files", StaticFiles(directory=DATA_DIR), name="files")
