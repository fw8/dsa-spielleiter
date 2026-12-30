/** Die beiden eigenen Seiten des Vermittlers. Ohne Bausatz, damit er ohne die Oberfläche des Spiels auskommt. */

const kopf = (titel: string, mehr = "") => `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#1c1814">
${mehr}<title>${titel}</title>
<style>
  html, body { height: 100%; margin: 0; }
  body { background: #1c1814; color: #e8dcc6; font-family: Georgia, "Times New Roman", serif; display: flex; align-items: center; justify-content: center; text-align: center; }
  main { padding: 2rem; max-width: 40rem; }
  h1 { font-weight: normal; font-size: clamp(1.4rem, 3vw, 2.4rem); margin: 0 0 1.5rem; }
  p { color: #b3a58c; font-size: clamp(1rem, 1.6vw, 1.4rem); line-height: 1.5; }
  .code { font-family: ui-monospace, Menlo, monospace; font-size: clamp(4rem, 16vw, 12rem); letter-spacing: 0.15em; margin: 1rem 0 1.5rem 0.15em; color: #f3e3bf; }
  a { color: #e0b46a; }
</style>
</head>
<body><main>`;

export const pausenseite = `${kopf("Spiel unterbrochen", '<meta http-equiv="refresh" content="5">\n')}
<h1>Das Spiel ist kurz unterbrochen</h1>
<p>Der Spielserver ist gerade nicht erreichbar. Diese Seite versucht es alle paar Sekunden von selbst wieder.</p>
</main></body></html>`;

/** Die Wurzel: Ein Bildschirm zeigt hier einen Code, mit dem die Leitung ihn zur Bühne ihres Spiels macht. */
export const koppelseite = `${kopf("Bühne koppeln")}
<h1>Diesen Bildschirm als Bühne benutzen</h1>
<div class="code" id="code">····</div>
<p id="text">Diesen Code in der Leitung unter „Bühne koppeln“ eingeben.</p>
<p id="zuletzt" hidden><a id="zurueck" href="#">Zur zuletzt gezeigten Bühne</a></p>
</main>
<script>
  const merk = "dsa-buehne";
  try {
    const zuletzt = localStorage.getItem(merk);
    // Nur Adressen dieses Vermittlers, die zu einem Spiel führen.
    if (zuletzt && /^\\/s\\/[a-z0-9]+\\/\\?t=[0-9a-f]+$/.test(zuletzt)) {
      document.getElementById("zurueck").href = zuletzt;
      document.getElementById("zuletzt").hidden = false;
    }
  } catch {}
  function verbinde() {
    const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/koppeln");
    let fertig = false;
    ws.onmessage = (e) => {
      const n = JSON.parse(e.data);
      if (n.code) document.getElementById("code").textContent = n.code;
      if (typeof n.ziel === "string" && n.ziel.startsWith("/s/")) {
        fertig = true;
        try { localStorage.setItem(merk, n.ziel); } catch {}
        location.href = n.ziel;
      }
    };
    ws.onclose = () => {
      if (fertig) return;
      document.getElementById("code").textContent = "····";
      setTimeout(verbinde, 2000);
    };
  }
  verbinde();
</script>
</body></html>`;
