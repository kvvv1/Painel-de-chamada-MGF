from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

from app.config import settings


def agora() -> datetime:
    return datetime.now(timezone.utc)


def fuso() -> ZoneInfo:
    return ZoneInfo(settings().fuso)


def hoje_local(momento: datetime | None = None) -> date:
    """Data de referência das senhas: o dia no fuso de São Paulo."""
    return (momento or agora()).astimezone(fuso()).date()


def local(momento: datetime) -> datetime:
    return momento.astimezone(fuso())
