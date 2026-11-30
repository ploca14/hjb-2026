# AI asistent, lokální model a diktování

[← Nasazení](../NASAZENI.md)

V ostré verzi AI asistent není a v aplikaci ho neuvidíte. Tlačítko pro webové rozhraní je **zapečené v obrazu**, proto
existují tři varianty obrazu; vyberete ji řádkem `RTCF_VERSION` v `.env`:

| `RTCF_VERSION` | Co dostanete |
| --- | --- |
| `1.0.1` (výchozí) | Bez AI asistenta. |
| `1.0.1-ai` | Asistent v rozhraní; model Google Gemini (`AI_API_KEY`) nebo vlastní proxy s Gemini API (`AI_BASE_URL`). |
| `1.0.1-ai-local` | Asistent nastavený pro lokální model (delší čekání na odpověď) a diktování jen přes lokální Whisper. |

Pak v `.env` zapněte server a spusťte `docker compose pull && docker compose up -d`.

- **Google Gemini:** `RTCF_VERSION=1.0.1-ai` a `AI_API_KEY=<klíč ke Gemini>`. Data z obrazovky pak odcházejí do Googlu.
- **Lokální model**, data neopustí nemocnici: viz níže.

Bez klíče a bez lokálního modelu je AI vypnuté úplně: server nemá žádné AI adresy (404), v databázi nevznikne schéma
`ai`/`widgets` a v aplikaci není žádný asistent. Zapomenutý starý `AI_API_KEY` v `.env` nechává asistenta zapnutý na
straně serveru: pro vypnutí ho smažte. Podrobnosti a skript pro úklid schémat:
[DEPLOYMENT.md](../DEPLOYMENT.md#ai-assistant-featuresai).

## Lokální model

Profil `local-ai` v `compose.yml` spustí [Ollama](https://ollama.com/) s modelem a proxy
[LiteLLM](https://docs.litellm.ai/), která aplikaci převede Gemini API na lokální model. V `.env`:

```text
COMPOSE_PROFILES=local-ai          # se SQL kontejnerem: db,local-ai
RTCF_VERSION=1.0.1-ai-local
AI_BASE_URL=http://llm-proxy:4000/
AI_API_KEY=sk-rtcareflow-local
```

Potom `docker compose pull && docker compose up -d`.

**NVIDIA grafika.** Na serveru musí být ovladač NVIDIA a
[NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/). Vedle `compose.yml`
vytvořte soubor `compose.override.yml` (Compose ho načte sám):

```yaml
services:
  ollama:
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all
              capabilities: [gpu]
```

Bez grafiky se model spustí taky, ale pomalu, viz níže. Kombinace profilů jsme ověřili jen přes `docker compose config -q`;
model jsme na serveru nespouštěli.

Poprvé se stáhne model (výchozí má 19 GB, potřebuje to internet), průběh uvidíte přes `docker compose logs -f llm-pull`.
Model zůstane v Docker svazku `ollama-models`, příště už se nestahuje. Aplikace běží hned, asistent začne odpovídat, až je
model stažený. Po stažení už nic na internet nechodí.

**Hardware.** Výchozí model je `qwen3:30b-a3b-instruct-2507-q4_K_M` (Qwen3 30B, jen 3 miliardy parametrů aktivních
najednou, z otevřených modelů patří k lepším ve volání nástrojů a česky umí). Potřebuje asi 20 GB paměti grafiky
(nebo RAM) plus pár GB na kontext. Jedna žádost asistenta má kolem 15 000 tokenů (popis nástrojů a obsah stránky), takže
**bez grafiky je asistent v praxi nepoužitelný**: procesor je zpracovává rychlostí jednotek tokenů za sekundu, odpověď by
trvala minuty.

| Velikost | `LLM_MODEL` | Paměť | Poznámka |
| --- | --- | --- | --- |
| Menší | `qwen3:4b-instruct-2507-q4_K_M` | asi 4 GB | Jen na vyzkoušení. Volání nástrojů nezvládá spolehlivě, odpovídá zmateně. |
| Výchozí | `qwen3:30b-a3b-instruct-2507-q4_K_M` | asi 20 GB | Jedna grafika 24 GB (RTX 3090/4090, L4) nebo víc RAM. |
| Větší | `gpt-oss:120b` | asi 65 GB | Jedna grafika 80 GB (A100/H100). Tuto variantu jsme nezkoušeli. |

**Změna modelu.** Do `.env` přidejte např. `LLM_MODEL=gpt-oss:20b` a spusťte `docker compose up -d` znovu. Model musí
umět volání nástrojů (tool calling), jinak asistent na stránce nic neudělá. Stejný model slouží pro asistenta, rychlé
úlohy i tvorbu widgetů. Další volitelné proměnné (`LLM_CONTEXT`, `LLM_OLLAMA_URL`, `LLM_PROXY_KEY`) jsou v
[DEPLOYMENT.md](../DEPLOYMENT.md#ai-assistant-featuresai).

**Buďte realisté: lokální model je slabší než Gemini.** Vyzkoušeno na ukázkové databázi (Mac s Apple GPU, ne s NVIDIA):
výchozí model zvládl tvorbu widgetu na nástěnce a jednoduchou akci v aplikaci (otevření stránky). Na dotaz „Kdo začíná
ozařování do tří dnů?“ ale odpověděl špatně: opsal číslo z jiné dlaždice místo toho, aby sérii vyhledal nástrojem.
Je pomalejší, občas si vymýšlí a česky píše hůř (menší modely občas sklouznou do slovenštiny). Údaje, podle kterých se
rozhodujete, si vždy ověřte v aplikaci. Pro ostrý provoz asistenta to zatím berte jako pokus.

## Diktování

Diktování je součást asistenta. Bez dalšího nastavení přepisuje řeč rozpoznávání vestavěné v prohlížeči (Chrome, Edge,
Safari), které posílá zvuk výrobci prohlížeče (Google, Microsoft, Apple); ve Firefoxu se zvuk posílá přes aplikaci do
Gemini. Nemocnice, kde zvuk nesmí ven, může zapnout **lokální diktování**: přepis dělá Whisper na vašem serveru a
prohlížeč ani aplikace neposílají zvuk nikam jinak.

1. Použijte obraz `RTCF_VERSION=1.0.1-ai-local` (diktování jen přes lokální server je v něm zapečené).
2. Spusťte přepisovací server. Nejjednodušší je profil `whisper` v `compose.yml` (CPU, model `large-v3-turbo`, při prvním
   startu se stáhne asi 1,6 GB do svazku `whisper-cache`). V `.env`: `COMPOSE_PROFILES=whisper` (případně
   `db,whisper`) a `TRANSCRIBE_URL=http://whisper:8000`.
3. Máte už vlastní server? Stačí jakýkoli s OpenAI API pro přepis (`POST /v1/audio/transcriptions`: speaches, whisper.cpp
   server, LocalAI, vLLM). Do `.env` dejte jeho adresu bez `/v1` jako `TRANSCRIBE_URL` a název modelu jako
   `TRANSCRIBE_MODEL`.
4. Když je `TRANSCRIBE_URL` nastavená, diktování používá **jen** tenhle server: žádné rozpoznávání v prohlížeči, žádný
   Gemini, a když server neodpovídá, diktování ohlásí chybu místo odeslání zvuku jinam. Adresa `/api/ai/transcribe`
   existuje jen s `TRANSCRIBE_URL`; bez ní vrací 404.

Rychlost: na CPU trvá přepis několik sekund, během mluvení se text průběžně aktualizuje po 2–3 s, po skončení se přepíše
celá nahrávka. Je-li to pomalé, nastavte menší `TRANSCRIBE_MODEL=Systran/faster-whisper-small` (rychlejší, méně
přesný), nebo server s GPU. Port Whisperu se ven nepublikuje, volá ho jen aplikace.

Co dál odchází ven: úklid přepsaného textu (běží přes model asistenta, tedy lokální, pokud jste nastavili
`AI_BASE_URL`). Do logů se zvuk ani přepis nezapisují.
