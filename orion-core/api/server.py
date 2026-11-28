import hmac
import os
from typing import Literal

from dotenv import load_dotenv
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from src.client import OrionClient
from src.agents.orchestrator import Orchestrator
from src.memory import build_memory
from src.mentor.db import ensure_indexes, get_db
from src.mentor.profile import build_profile
from src.mentor.sync import claim_sync, run_sync

load_dotenv()

INTERNAL_KEY = os.getenv("ORION_INTERNAL_KEY")
if not INTERNAL_KEY:
    raise RuntimeError("ORION_INTERNAL_KEY is missing. Set the same value in orion-core/.env and orion-backend-node/.env.")

MAX_QUERY_CHARS = 2000
MAX_HISTORY_MESSAGES = 20
MAX_HISTORY_CHARS = 20000


class HistoryMessage(BaseModel):
    # Only real chat turns; callers cannot inject system or tool messages.
    role: Literal["user", "assistant"]
    content: str = Field(max_length=MAX_HISTORY_CHARS)


class QueryRequest(BaseModel):
    query: str = Field(min_length=1, max_length=MAX_QUERY_CHARS)
    history: list[HistoryMessage] = Field(default_factory=list, max_length=MAX_HISTORY_MESSAGES)


class SyncRequest(BaseModel):
    userId: str = Field(min_length=1, max_length=64)
    # Used for this sync only; never stored by the Python side.
    githubToken: str = Field(min_length=1, max_length=255)
    githubLogin: str = Field(min_length=1, max_length=39)


def require_internal_key(x_orion_internal_key: str = Header(default="")):
    if not hmac.compare_digest(x_orion_internal_key.encode(), INTERNAL_KEY.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized.")


app = FastAPI(
    title="Orion API",
    version="1.0.0",
)

client = OrionClient()
orchestrator = Orchestrator(client)

_indexes_ready = False


def mentor_db():
    """The shared database, with the mentor indexes created on first use."""
    global _indexes_ready
    db = get_db()
    if not _indexes_ready:
        ensure_indexes(db)
        _indexes_ready = True
    return db


@app.get("/")
def root():
    return {
        "message": "Orion API is running."
    }


@app.post("/agent/run", dependencies=[Depends(require_internal_key)])
def run_agent(request: QueryRequest):

    # Determine which agent should handle the request
    route = orchestrator.route(request.query)

    # Get the correct persona/system prompt for that route
    system_prompt = orchestrator.get_system_prompt(route)

    # Build request-scoped memory
    memory = build_memory(
        client=client,
        system_prompt=system_prompt,
        history=[msg.model_dump() for msg in request.history],
        max_messages=10,
    )

    # Execute using the selected agent
    result = orchestrator.run_route(
        route=route,
        query=request.query,
        memory=memory,
    )

    return {
        "response": result
    }


@app.post("/mentor/sync", dependencies=[Depends(require_internal_key)])
def start_sync(request: SyncRequest, background_tasks: BackgroundTasks):
    db = mentor_db()
    if not claim_sync(db, request.userId):
        return JSONResponse(status_code=409, content={"error": "A sync is already running."})

    background_tasks.add_task(
        run_sync,
        db,
        request.userId,
        request.githubToken,
        request.githubLogin,
        build_profile=lambda database, user_id: build_profile(database, user_id, llm=client),
    )
    return JSONResponse(status_code=202, content={"status": "syncing"})
