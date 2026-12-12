// Servidor WebSocket para jogo-presentes.html em ws://localhost:8080
// Uso: node .\server-presentes.js [--user @usuario] [--simular]

const { WebSocket, WebSocketServer } = require("ws");

const SIMULATE = process.argv.includes("--simular");
const DEFAULT_USERNAME = "lourencci";
const RECONNECT_DELAY_MS = 5000;
const port = Number(process.env.PORT || 8080);

function getUsername(args) {
  let commandLineUsername;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--user" || arg === "--usuario") {
      if (!args[i + 1] || args[i + 1].startsWith("--")) {
        throw new Error(`Informe o usuário após ${arg}. Exemplo: --user @lourencci`);
      }
      commandLineUsername = args[i + 1];
      i += 1;
    } else if (arg.startsWith("--user=") || arg.startsWith("--usuario=")) {
      commandLineUsername = arg.slice(arg.indexOf("=") + 1);
    }
  }

  const username = (commandLineUsername || process.env.TIKTOK_USERNAME || DEFAULT_USERNAME)
    .trim()
    .replace(/^@+/, "");

  if (!username) {
    throw new Error("O usuário da live está vazio. Use --user @usuario ou TIKTOK_USERNAME.");
  }

  return username;
}

let username;
if (!SIMULATE) {
  try {
    username = getUsername(process.argv.slice(2));
  } catch (error) {
    console.error(`Configuração inválida: ${error.message}`);
    process.exit(1);
  }
}

const wss = new WebSocketServer({ port });

wss.on("listening", () => {
  console.log(`Servidor WebSocket disponível em ws://localhost:${port}`);
});
wss.on("connection", () => console.log("Jogo conectado."));
wss.on("error", (error) => console.error("Erro no servidor WebSocket:", error));

function send(event) {
  const message = JSON.stringify(event);

  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message, (error) => {
        if (error) console.error("Falha ao enviar evento pelo WebSocket:", error);
      });
    }
  });
}

function getUserName(event) {
  const user = event.user;
  if (typeof user === "string") return user;

  return String(
    user?.nickname ||
    user?.displayId ||
    event.nickname ||
    event.uniqueId ||
    "Anônimo"
  );
}

function positiveCount(value) {
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 1;
}

if (SIMULATE) {
  const names = ["Maria", "José", "Ana", "Carlos", "Lúcia", "Antônio", "Helena", "Paulo"];
  const gifts = ["Rosa", "Rosa", "Rosa", "Coração", "Rosquinha"];
  const pick = (items) => items[Math.floor(Math.random() * items.length)];

  setInterval(() => send({
    type: "chat",
    user: pick(names),
    text: String(1 + Math.floor(Math.random() * 2))
  }), 1200);
  setInterval(() => send({ type: "like", user: pick(names), count: 8 }), 1000);
  setInterval(() => send({ type: "gift", user: pick(names), name: pick(gifts), count: 1 }), 3000);
  console.log("Modo simulação ligado (--simular); nenhuma conexão com TikTok será iniciada.");
} else {
  const { TikTokLiveConnection } = require("tiktok-live-connector");
  const live = new TikTokLiveConnection(username);
  let connecting = false;
  let reconnectTimer;

  live.on("error", (error) => console.error("Erro da conexão TikTok Live:", error));
  live.on("disconnected", (event) => {
    console.warn("Conexão TikTok Live encerrada:", event);
    scheduleReconnect();
  });

  live.on("chat", (event) => send({
    type: "chat",
    user: getUserName(event),
    text: String(event.content ?? event.comment ?? event.text ?? "")
  }));
  live.on("like", (event) => send({
    type: "like",
    user: getUserName(event),
    count: positiveCount(event.count ?? event.likeCount)
  }));
  live.on("follow", (event) => send({ type: "follow", user: getUserName(event) }));
  live.on("share", (event) => send({ type: "share", user: getUserName(event) }));
  live.on("gift", (event) => {
    const giftType = Number(event.gift?.type ?? event.giftType);
    const streakInProgress = giftType === 1 &&
      (event.repeatEnd === false || Number(event.repeatEnd) === 0);

    if (streakInProgress) return;

    send({
      type: "gift",
      user: getUserName(event),
      name: String(event.gift?.name || event.giftName || event.extendedGiftInfo?.name || "Presente"),
      count: positiveCount(event.repeatCount || event.comboCount || event.groupCount)
    });
  });

  function scheduleReconnect() {
    if (reconnectTimer) return;

    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      connectToLive();
    }, RECONNECT_DELAY_MS);
    console.warn(`Nova tentativa de conexão em ${RECONNECT_DELAY_MS / 1000} segundos.`);
  }

  async function connectToLive() {
    if (connecting || live.isConnected) return;
    connecting = true;

    try {
      await live.connect();
      console.log(`Conectado à live de @${username}.`);
    } catch (error) {
      console.error(`Não foi possível conectar à live de @${username}:`, error);
      scheduleReconnect();
    } finally {
      connecting = false;
    }
  }

  console.log(`Conectando à live de @${username}...`);
  connectToLive();
}
