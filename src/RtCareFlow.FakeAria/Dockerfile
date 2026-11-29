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
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "RtCareFlow.FakeAria.dll"]
