from fastapi import HTTPException, status


class MetaFitError(HTTPException):
    """Base API error with a stable machine-readable code."""

    def __init__(self, status_code: int, code: str, message: str, details: dict | None = None):
        super().__init__(status_code=status_code, detail={"code": code, "message": message, "details": details or {}})


class NotFoundError(MetaFitError):
    def __init__(self, message: str = "Resource not found"):
        super().__init__(status.HTTP_404_NOT_FOUND, "not_found", message)


class ValidationError(MetaFitError):
    def __init__(self, message: str, details: dict | None = None):
        super().__init__(status.HTTP_422_UNPROCESSABLE_ENTITY, "validation_error", message, details)


class IntegrationNotConfigured(MetaFitError):
    def __init__(self, provider: str, env_keys: list[str]):
        super().__init__(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "integration_not_configured",
            f"{provider} is integration-ready but not configured on this server.",
            {"provider": provider, "env": env_keys},
        )
