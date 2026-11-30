# Build context: repository root (see docker-compose.yml).
# The runtime stage comes FIRST: Rider's fast mode (debugging from the IDE) builds only the first stage and runs the
# locally built bin/Debug DLL in it, so that stage must contain the .NET runtime.
# Base images are pinned to patch versions (update: docs/DEPLOYMENT.md "Updating pinned images").
FROM mcr.microsoft.com/dotnet/aspnet:10.0.15 AS base
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080
# Hospital CA: trust every certificate file (*.crt/*.pem) in /certs on top of the system roots, so ARIA over https,
# SMTP TLS and SQL Server with Encrypt=True work against an internal CA. Mount a folder there (compose.yml
# mounts ./certs); an empty or missing /certs changes nothing. Needs no root: .NET reads the folder itself.
ENV SSL_CERT_DIR=/etc/ssl/certs:/certs
EXPOSE 8080

# The web and .NET build stages always run on the build machine's own architecture (--platform=$BUILDPLATFORM): the
# published app is architecture-independent, so a multi-arch release build (amd64 + arm64) does not emulate them.
FROM --platform=$BUILDPLATFORM node:22.23.5-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# false = production login page without the demo accounts and password (release image, .github/workflows/release.yml)
ARG VITE_DEMO_LOGIN=true
ENV VITE_DEMO_LOGIN=$VITE_DEMO_LOGIN
# Anything but "on" = no AI assistant in the UI at all (the release workflow sets it per image variant)
ARG VITE_AI=on
ENV VITE_AI=$VITE_AI
# Seconds the assistant waits for the model's first output before giving up (default 45; a local model on CPU needs more)
ARG VITE_AI_IDLE_SECONDS=
ENV VITE_AI_IDLE_SECONDS=$VITE_AI_IDLE_SECONDS
# "local" = dictation only through the local Whisper server (/api/ai/transcribe); empty = browser speech service / Gemini
# (the -ai-local image)
ARG VITE_DICTATION=
ENV VITE_DICTATION=$VITE_DICTATION
RUN npx vite build --outDir /out/wwwroot --emptyOutDir

FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0.404 AS build
WORKDIR /src
COPY global.json RtCareFlow.sln ./
COPY src/RtCareFlow.App/RtCareFlow.App.csproj src/RtCareFlow.App/
RUN dotnet restore src/RtCareFlow.App/RtCareFlow.App.csproj
COPY src/RtCareFlow.App/ src/RtCareFlow.App/
RUN dotnet publish src/RtCareFlow.App/RtCareFlow.App.csproj -c Release -o /out/app --no-restore -p:OpenApiGenerateDocuments=false

# The app without any demo data: the stage compose.yml (--build) and the release workflow build (the default target).
FROM base AS runtime
COPY --from=build /out/app ./
COPY --from=web /out/wwwroot ./wwwroot
RUN apt-get update \
    && apt-get install -y --no-install-recommends mdbtools \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data/access \
    && chown -R 1654:1654 /data

# Demo image for hosts without a repo checkout to bind-mount (Coolify, docker-compose.rpi.yml): the MOÚ pack and the
# full ARIA export baked in. Build with `--target demo`. Never use it for a real hospital.
FROM runtime AS demo
COPY ["07-rt-careflow/2. migrace do mssql", "/pack/2. migrace do mssql"]
COPY ["07-rt-careflow/6. pacienti LU", "/pack/6. pacienti LU"]
COPY demo-data/ /demo-data/
USER app
ENTRYPOINT ["dotnet", "RtCareFlow.App.dll"]

# Not root: the aspnet image's built-in user `app` (uid 1654). /data (intake, keys, aria-out) is created for it; a bind
# mount over it must be writable for uid 1654: `mkdir -p data && chown 1654:1654 data`. compose.yml uses a named volume, which
# Docker initialises with this ownership.
# Last stage = default target: the production image has no pack and no demo data.
FROM runtime AS final
USER app
ENTRYPOINT ["dotnet", "RtCareFlow.App.dll"]
