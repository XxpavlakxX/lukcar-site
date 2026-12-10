// LukCar | Estética Automotiva — servidor (Node.js + Express)
// Banco de dados em arquivo JSON (data/db.json) com escrita atômica.
// Sem dependências nativas: hash de senha com scrypt do crypto nativo.

const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');
const DATA_DIR = path.join(__dirname, 'data');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Banco de dados (JSON, escrita atômica)
// ---------------------------------------------------------------------------
function loadDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch {
    return { clients: {}, owner: { passwordHash: null } };
  }
}

function saveDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_PATH); // escrita atômica
}

let db = loadDb();

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function normalizeWhatsapp(raw) {
  return String(raw || '').replace(/\D/g, '');
}

function publicClient(c) {
  return {
    name: c.name,
    whatsapp: c.whatsapp,
    washes: c.washes,
    freeReady: c.freeReady,
    completedCards: c.completedCards,
    remaining: c.freeReady ? 0 : 10 - c.washes,
  };
}

// Senha do dono: scrypt (crypto nativo). Formato: saltHex:hashHex
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function checkPassword(password, stored) {
  if (!stored) return false;
  const [saltHex, hashHex] = stored.split(':');
  const hash = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

function validOwnerPassword(pw) {
  return (
    typeof pw === 'string' &&
    pw.length >= 6 &&
    /[a-zA-Z]/.test(pw) &&
    /\d/.test(pw)
  );
}

function randomToken() {
  return crypto.randomBytes(24).toString('hex');
}

// ---------------------------------------------------------------------------
// Verificação de robô ("Não sou um robô") — desafio gerado e conferido no servidor
// ---------------------------------------------------------------------------
const challenges = new Map(); // challengeId -> { answer, attempts, expiresAt }
const humanTokens = new Map(); // token -> expiresAt (10 min)
const ownerSessions = new Map(); // token -> expiresAt (12h)

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const HUMAN_TOKEN_TTL_MS = 10 * 60 * 1000;
const OWNER_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function newChallenge() {
  const a = 2 + Math.floor(Math.random() * 19); // 2..20
  const b = 2 + Math.floor(Math.random() * 19);
  const minus = Math.random() < 0.5;
  const question = minus
    ? `Quanto é ${Math.max(a, b)} - ${Math.min(a, b)}?`
    : `Quanto é ${a} + ${b}?`;
  const answer = minus ? Math.max(a, b) - Math.min(a, b) : a + b;
  const id = randomToken();
  challenges.set(id, { answer, attempts: 0, expiresAt: Date.now() + CHALLENGE_TTL_MS });
  return { challengeId: id, question };
}

function consumeHumanToken(token) {
  const exp = humanTokens.get(token);
  if (!exp) return false;
  if (Date.now() > exp) {
    humanTokens.delete(token);
    return false;
  }
  return true;
}

function requireHuman(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!consumeHumanToken(token)) {
    return res.status(403).json({ error: "Faça a verificação 'Não sou um robô' para continuar." });
  }
  next();
}

function requireOwner(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const exp = ownerSessions.get(token);
  if (!exp || Date.now() > exp) {
    ownerSessions.delete(token);
    return res.status(401).json({ error: 'Sessão do dono expirada ou inválida. Entre novamente.' });
  }
  next();
}

// Limpeza periódica de desafios/tokens expirados
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of challenges) if (now > v.expiresAt) challenges.delete(k);
  for (const [k, v] of humanTokens) if (now > v) humanTokens.delete(k);
  for (const [k, v] of ownerSessions) if (now > v) ownerSessions.delete(k);
}, 60 * 1000);

// ---------------------------------------------------------------------------
// API — verificação de robô
// ---------------------------------------------------------------------------
app.post('/api/challenge', (req, res) => {
  res.json(newChallenge());
});

app.post('/api/verify', (req, res) => {
  const { challengeId, answer } = req.body || {};
  const ch = challenges.get(challengeId);
  if (!ch || Date.now() > ch.expiresAt) {
    return res.status(400).json({ error: 'Pergunta expirada. Marque a caixinha novamente.' });
  }
  if (ch.attempts >= 1) {
    challenges.delete(challengeId);
    return res.status(400).json({ error: 'Só vale uma tentativa por pergunta. Peça uma nova pergunta.' });
  }
  ch.attempts += 1;
  if (Number(answer) !== ch.answer) {
    challenges.delete(challengeId);
    return res.status(400).json({ error: 'Resposta errada. Tente outra pergunta.' });
  }
  challenges.delete(challengeId);
  const token = randomToken();
  humanTokens.set(token, Date.now() + HUMAN_TOKEN_TTL_MS);
  res.json({ token, validMinutes: 10 });
});

// ---------------------------------------------------------------------------
// API — cartão fidelidade do cliente
// ---------------------------------------------------------------------------
function maybeCelebrate(client) {
  // Quando o cliente abre um cartão já completo, mostra fogos uma vez por cartão.
  if (client.freeReady && !client.celebrated) {
    client.celebrated = true;
    saveDb(db);
    return true;
  }
  return false;
}

app.post('/api/clients', requireHuman, (req, res) => {
  const { name, whatsapp } = req.body || {};
  const wa = normalizeWhatsapp(whatsapp);
  if (!name || !String(name).trim() || wa.length < 10) {
    return res.status(400).json({ error: 'Informe seu nome e um WhatsApp válido.' });
  }
  let client = db.clients[wa];
  if (!client) {
    client = {
      name: String(name).trim(),
      whatsapp: wa,
      washes: 0,
      freeReady: false,
      celebrated: false,
      completedCards: 0,
    };
    db.clients[wa] = client;
    saveDb(db);
  }
  const fireworks = maybeCelebrate(client);
  res.json({ client: publicClient(client), fireworks });
});

app.get('/api/clients/:whatsapp', requireHuman, (req, res) => {
  const wa = normalizeWhatsapp(req.params.whatsapp);
  const client = db.clients[wa];
  if (!client) return res.status(404).json({ error: 'Cliente não encontrado. Cadastre-se primeiro.' });
  const fireworks = maybeCelebrate(client);
  res.json({ client: publicClient(client), fireworks });
});

// ---------------------------------------------------------------------------
// API — área do dono (Lucas)
// ---------------------------------------------------------------------------
const loginAttempts = new Map(); // ip -> { count, resetAt }
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

app.get('/api/owner/status', (req, res) => {
  res.json({ hasPassword: !!db.owner.passwordHash });
});

app.post('/api/owner/setup', requireHuman, (req, res) => {
  if (db.owner.passwordHash) {
    return res.status(400).json({ error: 'A senha já foi criada. Use a área de alteração de senha.' });
  }
  const { password } = req.body || {};
  if (!validOwnerPassword(password)) {
    return res.status(400).json({ error: 'A senha precisa ter no mínimo 6 caracteres, com letras e números.' });
  }
  db.owner.passwordHash = hashPassword(password);
  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/owner/login', requireHuman, (req, res) => {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (rec && now < rec.resetAt && rec.count >= LOGIN_MAX_ATTEMPTS) {
    return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' });
  }
  const { password } = req.body || {};
  if (!db.owner.passwordHash) {
    return res.status(400).json({ error: 'Nenhuma senha criada ainda.', needsSetup: true });
  }
  if (!password || !checkPassword(password, db.owner.passwordHash)) {
    const next = rec && now < rec.resetAt ? rec : { count: 0, resetAt: now + LOGIN_WINDOW_MS };
    next.count += 1;
    loginAttempts.set(ip, next);
    return res.status(401).json({ error: 'Senha incorreta.' });
  }
  loginAttempts.delete(ip);
  const token = randomToken();
  ownerSessions.set(token, Date.now() + OWNER_SESSION_TTL_MS);
  res.json({ token });
});

app.post('/api/owner/change-password', requireOwner, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!checkPassword(currentPassword, db.owner.passwordHash)) {
    return res.status(401).json({ error: 'Senha atual incorreta.' });
  }
  if (!validOwnerPassword(newPassword)) {
    return res.status(400).json({ error: 'A nova senha precisa ter no mínimo 6 caracteres, com letras e números.' });
  }
  db.owner.passwordHash = hashPassword(newPassword);
  saveDb(db);
  res.json({ ok: true });
});

app.get('/api/owner/clients', requireOwner, (req, res) => {
  const list = Object.values(db.clients)
    .map(publicClient)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  res.json({ clients: list });
});

app.post('/api/owner/confirm-wash', requireOwner, (req, res) => {
  const wa = normalizeWhatsapp(req.body?.whatsapp);
  const client = db.clients[wa];
  if (!client) return res.status(404).json({ error: 'Cliente não encontrado.' });
  if (client.freeReady) {
    return res.status(400).json({ error: 'O cartão já está completo. Resgate a lavagem grátis para começar um novo cartão.' });
  }
  client.washes += 1;
  let fireworks = false;
  if (client.washes >= 10) {
    client.washes = 10;
    client.freeReady = true;
    client.celebrated = false;
    fireworks = true;
  }
  saveDb(db);
  res.json({ client: publicClient(client), fireworks });
});

app.post('/api/owner/undo', requireOwner, (req, res) => {
  const wa = normalizeWhatsapp(req.body?.whatsapp);
  const client = db.clients[wa];
  if (!client) return res.status(404).json({ error: 'Cliente não encontrado.' });
  if (client.freeReady) {
    client.washes = 9;
    client.freeReady = false;
    client.celebrated = false;
  } else if (client.washes > 0) {
    client.washes -= 1;
  } else {
    return res.status(400).json({ error: 'Não há carimbo para desfazer.' });
  }
  saveDb(db);
  res.json({ client: publicClient(client) });
});

app.post('/api/owner/redeem', requireOwner, (req, res) => {
  const wa = normalizeWhatsapp(req.body?.whatsapp);
  const client = db.clients[wa];
  if (!client) return res.status(404).json({ error: 'Cliente não encontrado.' });
  if (!client.freeReady) {
    return res.status(400).json({ error: 'O cartão ainda não está completo.' });
  }
  client.washes = 0;
  client.freeReady = false;
  client.celebrated = false;
  client.completedCards += 1;
  saveDb(db);
  res.json({ client: publicClient(client) });
});

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------
app.listen(PORT, () => {
  console.log(`LukCar rodando em http://localhost:${PORT}`);
});
