# Build context: repository root (see docker-compose.yml).
# The runtime stage comes FIRST: Rider's fast mode (debugging from the IDE) builds only the first stage and runs the
# locally built bin/Debug DLL in it, so that stage must contain the .NET runtime.
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080

FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# false = production login page without the demo accounts and password (docker-compose.prod.yml)
ARG VITE_DEMO_LOGIN=true
ENV VITE_DEMO_LOGIN=$VITE_DEMO_LOGIN
# Anything but "on" = no AI assistant in the UI at all (docker-compose.prod.yml sets it from AI_API_KEY)
ARG VITE_AI=on
ENV VITE_AI=$VITE_AI
# Seconds the assistant waits for the model's first output before giving up (default 45; a local model on CPU needs more)
ARG VITE_AI_IDLE_SECONDS=
ENV VITE_AI_IDLE_SECONDS=$VITE_AI_IDLE_SECONDS
# "local" = dictation only through the local Whisper server (/api/ai/transcribe); empty = browser speech service / Gemini
# (docker-compose.prod.yml sets it from TRANSCRIBE_URL)
ARG VITE_DICTATION=
ENV VITE_DICTATION=$VITE_DICTATION
RUN npx vite build --outDir /out/wwwroot --emptyOutDir

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY global.json RtCareFlow.sln ./
COPY src/RtCareFlow.App/RtCareFlow.App.csproj src/RtCareFlow.App/
RUN dotnet restore src/RtCareFlow.App/RtCareFlow.App.csproj
COPY src/RtCareFlow.App/ src/RtCareFlow.App/
RUN dotnet publish src/RtCareFlow.App/RtCareFlow.App.csproj -c Release -o /out/app --no-restore -p:OpenApiGenerateDocuments=false

FROM base AS final
COPY --from=build /out/app ./
COPY --from=web /out/wwwroot ./wwwroot
# Seed data in the image, so a host without the repo checkout (Coolify) still imports the pack. Compose mounts
# ./07-rt-careflow over /pack locally, which wins.
COPY ["07-rt-careflow/2. migrace do mssql", "/pack/2. migrace do mssql"]
COPY ["07-rt-careflow/6. pacienti LU", "/pack/6. pacienti LU"]
COPY demo-data/ /demo-data/
# Not root: the aspnet image's built-in user `app` (uid 1654). /data (intake, keys, aria-out) is created for it; a bind
# mount over it must be writable for uid 1654: `mkdir -p data && chown 1654:1654 data` (docs/NASAZENI.md).
RUN mkdir -p /data && chown 1654:1654 /data
USER app
ENTRYPOINT ["dotnet", "RtCareFlow.App.dll"]
