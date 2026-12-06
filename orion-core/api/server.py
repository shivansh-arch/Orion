import hmac
import os
from typing import Literal

from dotenv import load_dotenv
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Path, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from src.client import OrionClient
from src.llm_check import check_model
from src.llm_errors import ProviderError
from src.agents.orchestrator import Orchestrator
from src.memory import build_memory
from src.mentor.db import ensure_indexes, get_db
from src.mentor.profile import build_profile
from src.mentor.sessions import (
    MAX_TEXT_CHARS,
    MentorUnavailable,
    NotEnoughHistory,
    SessionNotFound,
    SessionStateError,
    answer as answer_session,
    revise as revise_session,
    start_session,
)
from src.mentor.sync import claim_sync, run_sync

load_dotenv()

INTERNAL_KEY = os.getenv("ORION_INTERNAL_KEY")
if not INTERNAL_KEY:
    raise RuntimeError("ORION_INTERNAL_KEY is missing. Set the same value in orion-core/.env and orion-backend-node/.env.")
# Fail at start, like the Node server, instead of on the first sync or mentor request.
if not os.getenv("MONGO_URI"):
    raise RuntimeError("MONGO_URI is missing. Use the same value as the Node backend (ending in /orion).")

MAX_QUERY_CHARS = 2000
MAX_HISTORY_MESSAGES = 20
MAX_HISTORY_CHARS = 20000


class LlmConfig(BaseModel):
    # The user's own provider, model and key, sent by Node for this request
    # only. Never stored, never logged, never echoed back.
    provider: Literal["groq", "openai", "openrouter"]
    model: str = Field(pattern=r"^\S{1,200}$")
    apiKey: str = Field(pattern=r"^\S{8,500}$")


class HistoryMessage(BaseModel):
    # Only real chat turns; callers cannot inject system or tool messages.
    role: Literal["user", "assistant"]
    content: str = Field(max_length=MAX_HISTORY_CHARS)


class QueryRequest(BaseModel):
    query: str = Field(min_length=1, max_length=MAX_QUERY_CHARS)
    history: list[HistoryMessage] = Field(default_factory=list, max_length=MAX_HISTORY_MESSAGES)
    llm: LlmConfig


class SyncRequest(BaseModel):
    userId: str = Field(min_length=1, max_length=64)
    # Used for this sync only; never stored by the Python side.
    githubToken: str = Field(min_length=1, max_length=255)
    githubLogin: str = Field(min_length=1, max_length=39)
    llm: LlmConfig


class SessionStart(BaseModel):
    userId: str = Field(min_length=1, max_length=64)
    llm: LlmConfig


class SessionStep(BaseModel):
    userId: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    llm: LlmConfig


class CheckRequest(BaseModel):
    llm: LlmConfig


SESSION_ID = Path(pattern=r"^[0-9a-f]{32}$")

# Each mentor error becomes a status the frontend can explain.
MENTOR_ERRORS = (
    (NotEnoughHistory, 409),
    (SessionNotFound, 404),
    (SessionStateError, 409),
    (MentorUnavailable, 503),
    (ValueError, 422),
)


def require_internal_key(x_orion_internal_key: str = Header(default="")):
    if not hmac.compare_digest(x_orion_internal_key.encode(), INTERNAL_KEY.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized.")


app = FastAPI(
    title="Orion API",
    version="1.0.0",
    # Only Node calls this API; no public schema or docs pages.
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


@app.exception_handler(RequestValidationError)
def invalid_request(request: Request, exc: RequestValidationError):
    # FastAPI's default answer echoes the input, which can hold a user's API key.
    return JSONResponse(status_code=422, content={"error": "Invalid request."})


@app.exception_handler(ProviderError)
def provider_failed(request: Request, exc: ProviderError):
    return JSONResponse(status_code=424, content={"error": exc.message, "code": exc.code})


def llm_client(cfg: LlmConfig) -> OrionClient:
    """A client for this request only, on the caller's own provider and key."""
    return OrionClient(cfg.provider, cfg.model, cfg.apiKey)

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
    client = llm_client(request.llm)
    orchestrator = Orchestrator(client)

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
    client = llm_client(request.llm)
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


def mentor_step(step, llm, *args):
    try:
        return step(mentor_db(), *args, llm_client(llm))
    except ProviderError:
        raise
    except Exception as exc:
        for kind, status in MENTOR_ERRORS:
            if isinstance(exc, kind):
                return JSONResponse(status_code=status, content={"error": str(exc)})
        raise


@app.post("/mentor/sessions", dependencies=[Depends(require_internal_key)])
def start_mentor_session(request: SessionStart):
    return mentor_step(start_session, request.llm, request.userId)


@app.post("/mentor/sessions/{session_id}/answer", dependencies=[Depends(require_internal_key)])
def answer_mentor_session(request: SessionStep, session_id: str = SESSION_ID):
    return mentor_step(answer_session, request.llm, session_id, request.userId, request.text)


@app.post("/mentor/sessions/{session_id}/revise", dependencies=[Depends(require_internal_key)])
def revise_mentor_session(request: SessionStep, session_id: str = SESSION_ID):
    return mentor_step(revise_session, request.llm, session_id, request.userId, request.text)


@app.post("/llm/check", dependencies=[Depends(require_internal_key)])
def check_llm(request: CheckRequest):
    check_model(llm_client(request.llm))
    return {"ok": True}
