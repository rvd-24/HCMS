from fastapi import APIRouter

from .routes import admin, appointments, auth, connections, dashboard, doctors, documents, patients, scans, visits

api_router = APIRouter(prefix="/api")
for module in (auth, dashboard, appointments, patients, scans, visits, documents, doctors, connections, admin):
    api_router.include_router(module.router)
