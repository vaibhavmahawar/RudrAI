"""Twelve-factor config for ai-engine, validated at boot (Level 3 §1, §2).

ai-engine is internal-only; it is reached via api-gateway and calls out to mcp-runtime
and model providers. Env is loaded via pydantic-settings and fails fast if invalid.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Repo root .env (…/RudraAI/.env). config.py is at apps/ai-engine/app/core/config.py, so the
# monorepo root is parents[4]. Missing file is fine in prod (real env vars take over).
_ROOT_ENV = Path(__file__).resolve().parents[4] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(_ROOT_ENV), extra="ignore")

    node_env: str = Field(default="development", alias="NODE_ENV")
    log_level: str = Field(default="info", alias="LOG_LEVEL")
    ai_engine_port: int = Field(default=8000, alias="AI_ENGINE_PORT")

    database_url: str = Field(alias="DATABASE_URL")
    redis_url: str = Field(alias="REDIS_URL")
    neo4j_uri: str = Field(default="bolt://localhost:7687", alias="NEO4J_URI")
    neo4j_user: str = Field(default="neo4j", alias="NEO4J_USER")
    neo4j_password: str = Field(default="rudra_dev_password", alias="NEO4J_PASSWORD")
    internal_token: str = Field(alias="INTERNAL_TOKEN")

    # Root holding each project's working tree the graph sync parses: WORKSPACE_ROOT/{projectId}
    # (shared with mcp-runtime's M10 sandbox). Cloning into it is deferred (Milestone 12 D4).
    workspace_root: str = Field(default=".rudra-workspaces", alias="WORKSPACE_ROOT")

    # Internal base URL of the TS mcp-runtime tool executor (Milestone 9). Reached over the Compose
    # network with X-Internal-Token; the multi-role orchestrator (M14) drives tools through it.
    mcp_runtime_url: str = Field(default="http://localhost:4100", alias="MCP_RUNTIME_URL")

    # Model providers (optional; at least one path should be configured in real use).
    openai_api_key: str | None = Field(default=None, alias="OPENAI_API_KEY")
    # Override the OpenAI base URL to target any OpenAI-compatible endpoint (Groq, OpenRouter, …).
    openai_base_url: str | None = Field(default=None, alias="OPENAI_BASE_URL")
    anthropic_api_key: str | None = Field(default=None, alias="ANTHROPIC_API_KEY")
    local_model_base_url: str | None = Field(default=None, alias="LOCAL_MODEL_BASE_URL")
    # Amazon Bedrock via the Converse API + API-key bearer token. Wired as an automatic fallback so
    # runs survive a rate-limited primary provider.
    aws_bearer_token_bedrock: str | None = Field(default=None, alias="AWS_BEARER_TOKEN_BEDROCK")
    bedrock_region: str | None = Field(default=None, alias="BEDROCK_REGION")
    bedrock_model_id: str | None = Field(default=None, alias="BEDROCK_MODEL_ID")
    bedrock_agent_model_id: str | None = Field(default=None, alias="BEDROCK_AGENT_MODEL_ID")
    # Provider used when a requested model id matches no known prefix. Defaults to the offline mock.
    default_model_provider: str = Field(default="mock", alias="DEFAULT_MODEL_PROVIDER")


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
