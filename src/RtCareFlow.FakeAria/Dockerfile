# Build context: repository root (see docker-compose.yml).
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY global.json ./
COPY src/RtCareFlow.FakeAria/RtCareFlow.FakeAria.csproj src/RtCareFlow.FakeAria/
RUN dotnet restore src/RtCareFlow.FakeAria/RtCareFlow.FakeAria.csproj
COPY src/RtCareFlow.FakeAria/ src/RtCareFlow.FakeAria/
COPY src/RtCareFlow.App/Legacy/DemoNames.json src/RtCareFlow.App/Legacy/
RUN dotnet publish src/RtCareFlow.FakeAria/RtCareFlow.FakeAria.csproj -c Release -o /out --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /out ./
# The pack folders it seeds from, so a host without the repo checkout (Coolify) still has them.
COPY ["07-rt-careflow/2. migrace do mssql", "/pack/2. migrace do mssql"]
COPY ["07-rt-careflow/5. pacienti z externich systemu", "/pack/5. pacienti z externich systemu"]
COPY ["07-rt-careflow/6. pacienti LU", "/pack/6. pacienti LU"]
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "RtCareFlow.FakeAria.dll"]
