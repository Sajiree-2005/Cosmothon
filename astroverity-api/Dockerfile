# syntax=docker/dockerfile:1.7
# Build:  docker build --target cpu  -t astroverity-api:cpu  .
#         docker build --target cuda -t astroverity-api:cuda .
# Run (read-only root fs, only /data writable):
#   docker run --read-only --tmpfs /tmp -v av_data:/data -v /path/to/project:/project:ro -p 8000:8000 astroverity-api:cpu

ARG PYTHON_VERSION=3.12

# ---------- builder: wheels for the shared dependencies ----------
FROM python:${PYTHON_VERSION}-slim AS builder
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
COPY requirements.txt /tmp/requirements.txt
RUN python -m venv /opt/venv && /opt/venv/bin/pip install -r /tmp/requirements.txt

# ---------- CPU variant: CPU-only PyTorch wheel (much smaller) ----------
FROM builder AS builder-cpu
RUN /opt/venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
ARG WITH_ONNX=0
COPY requirements-onnx.txt /tmp/requirements-onnx.txt
RUN if [ "$WITH_ONNX" = "1" ]; then /opt/venv/bin/pip install -r /tmp/requirements-onnx.txt; fi

# ---------- CUDA variant: default PyTorch wheel bundles the CUDA runtime ----------
FROM builder AS builder-cuda
RUN /opt/venv/bin/pip install torch

# ---------- runtime base ----------
FROM python:${PYTHON_VERSION}-slim AS runtime-base
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 curl && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home /nonexistent --shell /usr/sbin/nologin astro \
 && mkdir /data && chown astro /data
ENV PATH=/opt/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    ASTROVERITY_PROJECT=/project PYTHONPATH=/project/src:/app/src \
    AV_DATA_DIR=/data AV_ENV=production MPLCONFIGDIR=/tmp OMP_NUM_THREADS=4
WORKDIR /app
COPY src /app/src
USER astro
EXPOSE 8000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD curl -fs http://127.0.0.1:8000/api/v1/health | grep -q '"model_loaded":true' || exit 1
CMD ["uvicorn", "av_api.main:app_factory", "--factory", "--host", "0.0.0.0", "--port", "8000", \
     "--workers", "1", "--timeout-graceful-shutdown", "40", "--proxy-headers"]

FROM runtime-base AS cpu
COPY --from=builder-cpu /opt/venv /opt/venv

FROM runtime-base AS cuda
COPY --from=builder-cuda /opt/venv /opt/venv
# run with: docker run --gpus all ...  (needs the NVIDIA container toolkit on the host)
