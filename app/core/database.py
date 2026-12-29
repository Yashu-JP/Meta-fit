from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings

_is_sqlite = settings.sqlalchemy_database_url.startswith("sqlite")

engine = create_engine(
    settings.sqlalchemy_database_url,
    connect_args={"check_same_thread": False} if _is_sqlite else {},
    pool_pre_ping=True,
    future=True,
)

if _is_sqlite:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):  # pragma: no cover - driver hook
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, class_=Session)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create tables for the MVP. Alembic migrations can replace this in production."""
    # Import model modules so SQLAlchemy registers every table on Base.metadata.
    from app.activity import models as _activity  # noqa: F401
    from app.nutrition import models as _nutrition  # noqa: F401
    from app.profiles import models as _profiles  # noqa: F401
    from app.users import models as _users  # noqa: F401
    from app.workouts import models as _workouts  # noqa: F401

    Base.metadata.create_all(bind=engine)
