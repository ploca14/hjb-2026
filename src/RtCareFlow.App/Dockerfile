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
ENTRYPOINT ["dotnet", "RtCareFlow.App.dll"]
