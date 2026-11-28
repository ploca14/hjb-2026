namespace RtCareFlow.FakeAria;

/// <summary>Live request console at "/": polls /api/requests and /api/state every 1.5 s.</summary>
public static class ConsolePage
{
    public const string Html = """
<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fake ARIA – konzole</title>
<link rel="icon" href="data:,">
<style>
  :root { --action:#007fc8; --ink:#0f172a; --muted:#475569; --line:#e2e8f0; --canvas:#f7f8fa;
          --warn:#c2410c; --warn-bg:#ffedd5; --ok:#15803d; --ok-bg:#dcfce7; --brand:#f26b43; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:Arial, Helvetica, sans-serif; background:var(--canvas); color:var(--ink); }
  header { background:#fff; border-bottom:3px solid var(--brand); padding:14px 24px; display:flex; gap:16px; align-items:center; flex-wrap:wrap; }
  h1 { font-size:20px; margin:0; } h2 { font-size:15px; margin:0 0 8px; }
  .sub { color:var(--muted); font-size:13px; }
  main { padding:16px 24px; display:grid; grid-template-columns: minmax(0,3fr) minmax(260px,1fr); gap:16px; }
  @media (max-width: 900px) { main { grid-template-columns: 1fr; } }
  .card { background:#fff; border:1px solid var(--line); border-radius:8px; padding:12px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { color:var(--muted); font-weight:600; }
  tr.req { cursor:pointer; } tr.req:hover { background:#f1f5f9; }
  tr.new { animation: flash 2s ease-out; }
  @keyframes flash { from { background:#e0f2fe; } to { background:transparent; } }
  .badge { display:inline-block; padding:1px 8px; border-radius:10px; font-size:12px; font-weight:600; }
  .ok { background:var(--ok-bg); color:var(--ok); } .err { background:var(--warn-bg); color:var(--warn); }
  pre { white-space:pre-wrap; word-break:break-all; background:#f8fafc; border:1px solid var(--line); padding:8px; margin:4px 0 0; font-size:12px; }
  button { font:inherit; border:0; border-radius:6px; padding:8px 14px; cursor:pointer; color:#fff; background:var(--action); }
  button.on { background:var(--warn); }
  .spacer { flex:1; }
  .mono { font-family: ui-monospace, Menlo, monospace; font-size:12px; }
  .muted { color:var(--muted); }
</style>
</head>
<body>
<header>
  <div>
    <h1>Fake ARIA Access – konzole požadavků</h1>
    <div class="sub">POST /Gateway/Service.svc/interop/rest/Process · ApiKey + Basic · <span id="seed"></span></div>
  </div>
  <div class="spacer"></div>
  <span id="live" class="sub">●</span>
  <button id="fail" title="Simulovaný výpadek: všechny požadavky vrací 503">Výpadek: VYP</button>
</header>
<main>
  <section class="card">
    <h2>Příchozí požadavky <span class="muted" id="count"></span></h2>
    <table>
      <thead><tr><th>Čas</th><th>Požadavek</th><th>HTTP</th><th>Výsledek</th><th>ms</th></tr></thead>
      <tbody id="rows"><tr><td colspan="5" class="muted">Zatím žádné požadavky.</td></tr></tbody>
    </table>
  </section>
  <aside>
    <section class="card">
      <h2>Přiřazení lékařů (stav ARIA)</h2>
      <table><thead><tr><th>Pacient</th><th>Lékař</th><th></th></tr></thead><tbody id="assign"></tbody></table>
    </section>
  </aside>
</main>
<script>
const rows = document.getElementById('rows');
let lastId = 0, all = [], open = new Set();
const fmt = iso => new Date(iso).toLocaleTimeString('cs-CZ');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function pretty(body) { try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return body; } }
function render(fresh) {
  if (!all.length) return;
  rows.innerHTML = all.map(r => {
    const cls = r.statusCode < 300 ? 'ok' : 'err';
    const detail = open.has(r.id) ? `<tr><td colspan="5"><pre>${esc(pretty(r.body))}</pre></td></tr>` : '';
    return `<tr class="req ${fresh.has(r.id) ? 'new' : ''}" data-id="${r.id}"><td class="mono">${fmt(r.at)}</td>` +
      `<td>${esc(r.requestType)}${r.failMode ? ' <span class="badge err">výpadek</span>' : ''}</td>` +
      `<td><span class="badge ${cls}">${r.statusCode}</span></td><td>${esc(r.result)}</td><td class="mono">${r.latencyMs}</td></tr>${detail}`;
  }).join('');
  document.getElementById('count').textContent = `(${all.length})`;
}
rows.addEventListener('click', e => {
  const tr = e.target.closest('tr.req'); if (!tr) return;
  const id = +tr.dataset.id; open.has(id) ? open.delete(id) : open.add(id); render(new Set());
});
async function poll() {
  try {
    const fresh = await (await fetch('/api/requests?after=' + lastId)).json();
    if (fresh.length) { lastId = Math.max(lastId, ...fresh.map(r => r.id)); all = [...fresh, ...all].slice(0, 300); render(new Set(fresh.map(r => r.id))); }
    const s = await (await fetch('/api/state')).json();
    document.getElementById('seed').textContent = s.seed;
    const btn = document.getElementById('fail');
    btn.textContent = 'Výpadek: ' + (s.failMode ? 'ZAP' : 'VYP'); btn.classList.toggle('on', s.failMode);
    document.getElementById('assign').innerHTML = s.assignments.length ? s.assignments.map(a =>
      `<tr><td class="mono">${esc(a.patientId)}</td><td class="mono">${esc(a.doctorId)}</td><td>${a.isOncologist ? 'onkolog' : 'odesílající'}${a.isPrimary ? ', primární' : ''}</td></tr>`).join('')
      : '<tr><td colspan="3" class="muted">Zatím nic.</td></tr>';
    document.getElementById('live').textContent = '● živě ' + new Date().toLocaleTimeString('cs-CZ');
  } catch { document.getElementById('live').textContent = '○ odpojeno'; }
}
document.getElementById('fail').addEventListener('click', async () => { await fetch('/api/fail-mode', { method: 'POST' }); poll(); });
poll(); setInterval(poll, 1500);
</script>
</body>
</html>
""";
}
