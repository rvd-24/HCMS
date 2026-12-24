from fastapi import APIRouter

from .routes import admin, appointments, auth, connections, dashboard, doctors, documents, forms, messaging, notifications, patients, scans, visits, webhooks

api_router = APIRouter(prefix="/api")
for module in (auth, dashboard, appointments, patients, scans, visits, documents, doctors, connections, messaging, forms, notifications, webhooks, admin):
    api_router.include_router(module.router)
