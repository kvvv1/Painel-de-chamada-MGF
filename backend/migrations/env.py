import asyncio

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine

from app import models  # noqa: F401  (registra as tabelas)
from app.config import settings
from app.db import Base

target_metadata = Base.metadata


def executar(conexao) -> None:
    context.configure(connection=conexao, target_metadata=target_metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


async def online() -> None:
    engine = create_async_engine(settings().database_url)
    async with engine.connect() as conexao:
        await conexao.run_sync(executar)
    await engine.dispose()


asyncio.run(online())
