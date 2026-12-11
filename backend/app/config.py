from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://painel:painel@db:5432/painel"
    db_sem_pool: bool = False  # testes: conexões novas a cada uso (sem vínculo com o event loop)
    jwt_segredo: str  # obrigatório, vem do ambiente
    jwt_horas_usuario: int = 12
    bcrypt_custo: int = 12
    jwt_dias_dispositivo: int = 30
    fuso: str = "America/Sao_Paulo"
    # Domínios autorizados a incorporar a aplicação em iframe (CSP frame-ancestors), separados por espaço.
    frame_ancestors: str = "'self'"
    # Login pelo Gestcom: token HMAC-SHA256. Vazio = desabilitado.
    gestcom_sso_segredo: str = ""
    # Origens que podem enviar o token do Gestcom por postMessage (lidas pelo front em /api/config-publica).
    gestcom_origens: str = ""
    # Administrador criado na primeira inicialização (somente se não houver usuários).
    admin_login_inicial: str = ""
    admin_senha_inicial: str = ""
    # Carrega dados de demonstração (unidade Sede, setores, serviços, guichês) na primeira inicialização.
    carregar_demo: bool = False
    demo_acesso_direto: bool = False
    app_porta: str = "8090"
    demo_chave_totem: str = ""
    demo_chave_painel: str = ""
    diretorio_estatico: str = "/app/static"


@lru_cache
def settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
