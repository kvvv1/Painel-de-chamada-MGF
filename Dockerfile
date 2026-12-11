# Imagem única: front-end (React) compilado + API (FastAPI) servindo ambos na mesma porta.
FROM node:22-bookworm-slim AS front
WORKDIR /front
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
# Piper gera a fala localmente com a voz brasileira Faber.
RUN pip install piper-tts==1.4.1
ADD --checksum=sha256:858555e3a064209c57088fe6bd70c4c3dc54d03eaa00c45d5ecaf43a33f95aa7 https://huggingface.co/rhasspy/piper-voices/resolve/375a0fe641dea077c2a47b4e9a056d6da521eed3/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx /opt/painel-voz/
ADD --checksum=sha256:7e694de195ae3fc36dd732c445eb04fb49b649854893cb5506b978f0d50a1d6f https://huggingface.co/rhasspy/piper-voices/resolve/375a0fe641dea077c2a47b4e9a056d6da521eed3/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx.json /opt/painel-voz/
RUN chmod a+r /opt/painel-voz/*
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install -r requirements.txt
COPY backend/alembic.ini ./
COPY backend/migrations ./migrations
COPY backend/app ./app
COPY --from=front /front/dist /app/static
RUN useradd --system --uid 10001 painel && chown -R painel /app
USER painel
ENV DIRETORIO_ESTATICO=/app/static
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s \
  CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health', timeout=4)"
# Um único worker: o hub de tempo real (WebSocket) fica em memória do processo.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips='*'"]
