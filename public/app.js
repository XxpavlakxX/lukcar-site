// LukCar — lógica do site (cartão fidelidade, agendamento, área do Lucas, fogos)
const WHATSAPP_NUMBER = '5551992435957';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

let humanToken = sessionStorage.getItem('lukcar_human_token') || null;
let ownerToken = sessionStorage.getItem('lukcar_owner_token') || null;

async function api(path, { method = 'GET', body = null, token = null } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo deu errado. Tente novamente.');
  return data;
}

function setMsg(el, text, kind = '') {
  if (!el) return;
  el.textContent = text || '';
  el.className = 'form-msg' + (kind ? ' ' + kind : '');
}

// ---------------------------------------------------------------------------
// Verificação de robô ("Não sou um robô") — pergunta gerada e conferida no servidor
// ---------------------------------------------------------------------------
function createRobotBox(container, { onVerified, buttonToEnable }) {
  container.innerHTML = `
    <div class="robot-box">
      <label class="robot-check">
        <input type="checkbox" class="robot-checkbox"> <span>Não sou um robô</span>
      </label>
      <div class="robot-challenge hidden">
        <p class="robot-q"></p>
        <div class="robot-question">
          <input type="number" class="robot-answer" placeholder="Sua resposta" inputmode="numeric">
          <button type="button" class="btn btn-gold robot-verify">Verificar</button>
        </div>
        <p class="robot-error hidden"></p>
      </div>
      <p class="robot-done hidden">✔ Verificação feita — pode continuar.</p>
    </div>`;

  const checkbox = $('.robot-checkbox', container);
  const challengeBox = $('.robot-challenge', container);
  const questionEl = $('.robot-q', container);
  const answerInput = $('.robot-answer', container);
  const verifyBtn = $('.robot-verify', container);
  const doneEl = $('.robot-done', container);
  const errorEl = $('.robot-error', container);
  let challengeId = null;

  async function loadChallenge() {
    try {
      const data = await api('/api/challenge', { method: 'POST' });
      challengeId = data.challengeId;
      questionEl.textContent = data.question;
      challengeBox.classList.remove('hidden');
      errorEl.classList.add('hidden');
      answerInput.value = '';
      answerInput.focus();
    } catch (e) {
      errorEl.textContent = e.message;
      errorEl.classList.remove('hidden');
    }
  }

  checkbox.addEventListener('change', () => {
    if (checkbox.checked) loadChallenge();
    else {
      challengeBox.classList.add('hidden');
      doneEl.classList.add('hidden');
    }
  });

  verifyBtn.addEventListener('click', async () => {
    const answer = answerInput.value.trim();
    if (answer === '') return;
    verifyBtn.disabled = true;
    try {
      const data = await api('/api/verify', {
        method: 'POST',
        body: { challengeId, answer: Number(answer) },
      });
      humanToken = data.token;
      sessionStorage.setItem('lukcar_human_token', humanToken);
      challengeBox.classList.add('hidden');
      doneEl.classList.remove('hidden');
      if (buttonToEnable) buttonToEnable.disabled = false;
      if (onVerified) onVerified();
    } catch (e) {
      errorEl.textContent = e.message + ' Marque a caixinha de novo para outra pergunta.';
      errorEl.classList.remove('hidden');
      checkbox.checked = false;
      challengeBox.classList.add('hidden');
    } finally {
      verifyBtn.disabled = false;
    }
  });

  return {
    reset() {
      checkbox.checked = false;
      challengeBox.classList.add('hidden');
      doneEl.classList.add('hidden');
      if (buttonToEnable) buttonToEnable.disabled = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Cartão fidelidade
// ---------------------------------------------------------------------------
const clientForm = $('#client-form');
const btnViewCard = $('#btn-view-card');
const clientMsg = $('#client-msg');

// Máscara do WhatsApp enquanto digita: (51) 99243-5957.
// O servidor guarda só os dígitos, então a máscara não muda o cadastro.
const clientWhatsapp = $('#client-whatsapp');
if (clientWhatsapp) {
  clientWhatsapp.addEventListener('input', () => {
    const d = clientWhatsapp.value.replace(/\D/g, '').slice(0, 11);
    if (d.length > 7) clientWhatsapp.value = `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    else if (d.length > 2) clientWhatsapp.value = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    else if (d.length > 0) clientWhatsapp.value = `(${d}`;
    else clientWhatsapp.value = '';
  });
}

createRobotBox($('#robot-client'), { buttonToEnable: btnViewCard });

function renderCard(client) {
  const card = $('#stamp-card');
  card.classList.remove('hidden');
  $('#card-owner').textContent = `Cartão de ${client.name}`;
  const stamps = $('#stamps');
  stamps.innerHTML = '';
  for (let i = 1; i <= 10; i++) {
    const s = document.createElement('div');
    const done = i <= client.washes;
    const isFree = i === 10;
    s.className = 'stamp' + (done ? ' done' : '') + (isFree ? ' free' : '');
    s.textContent = isFree ? (done ? '🎁' : '10') : (done ? '✓' : i);
    stamps.appendChild(s);
  }
  $('#card-status').textContent = client.freeReady
    ? 'Cartão completo! 🎉'
    : client.washes === 0
      ? 'Você ainda não tem lavagens registradas. Agende sua primeira!'
      : `Você já fez ${client.washes} ${client.washes === 1 ? 'lavagem' : 'lavagens'} — ${client.remaining} ${client.remaining === 1 ? 'falta' : 'faltam'} para a grátis!`;
  $('#card-free').classList.toggle('hidden', !client.freeReady);
}

clientForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#client-name').value.trim();
  const whatsapp = $('#client-whatsapp').value.trim();
  if (!humanToken) {
    setMsg(clientMsg, "Marque a caixinha 'Não sou um robô' primeiro.", 'error');
    return;
  }
  setMsg(clientMsg, 'Buscando seu cartão…');
  try {
    const data = await api('/api/clients', {
      method: 'POST',
      body: { name, whatsapp },
      token: humanToken,
    });
    renderCard(data.client);
    setMsg(clientMsg, '', '');
    if (data.fireworks) showCongrats('Você ganhou a 10ª lavagem GRÁTIS!', 'Mostre este cartão na LukCar para resgatar.');
    $('#stamp-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (err) {
    if (err.message.includes('robô')) {
      setMsg(clientMsg, 'Sua verificação expirou. Marque a caixinha de novo.', 'error');
      btnViewCard.disabled = true;
    } else {
      setMsg(clientMsg, err.message, 'error');
    }
  }
});

// ---------------------------------------------------------------------------
// Agendamento pelo WhatsApp (data + hora)
// ---------------------------------------------------------------------------
const bookModal = $('#book-modal');
const bookDate = $('#book-date');
const bookSlots = $('#book-slots');
const btnConfirmBook = $('#btn-confirm-book');
const bookMsg = $('#book-msg');
let selectedDate = '';
let selectedTime = '';

const TIMES = [];
for (let h = 8; h <= 18; h++) TIMES.push(String(h).padStart(2, '0') + ':00');

function openModal(id) {
  $('#' + id).classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeModal(id) {
  $('#' + id).classList.add('hidden');
  document.body.style.overflow = '';
}

$$('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
$$('.modal').forEach((m) => m.addEventListener('click', (e) => {
  if (e.target === m) closeModal(m.id);
}));

function openBooking() {
  const today = new Date();
  const iso = today.toISOString().slice(0, 10);
  bookDate.min = iso;
  if (!bookDate.value) bookDate.value = iso;
  selectedDate = bookDate.value;
  renderSlots();
  setMsg(bookMsg, '');
  btnConfirmBook.disabled = true;
  openModal('book-modal');
}

function renderSlots() {
  bookSlots.innerHTML = '';
  TIMES.forEach((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'slot' + (t === selectedTime ? ' selected' : '');
    b.textContent = t;
    b.addEventListener('click', () => {
      selectedTime = t;
      $$('.slot', bookSlots).forEach((s) => s.classList.remove('selected'));
      b.classList.add('selected');
      btnConfirmBook.disabled = !(selectedDate && selectedTime);
    });
    bookSlots.appendChild(b);
  });
}

bookDate.addEventListener('change', () => {
  selectedDate = bookDate.value;
  btnConfirmBook.disabled = !(selectedDate && selectedTime);
});

$$('[data-book]').forEach((b) => b.addEventListener('click', openBooking));

btnConfirmBook.addEventListener('click', () => {
  if (!selectedDate || !selectedTime) return;
  const [y, m, d] = selectedDate.split('-');
  const dateBr = `${d}/${m}/${y}`;
  const service = ($('#book-service') || {}).value || '';
  const text =
    `*Olá! Vim pelo site da LukCar e quero agendar uma lavagem.*\n` +
    (service ? `🛠️ ${service}\n` : '') +
    `📅 ${dateBr}\n` +
    `⏰ ${selectedTime}\n` +
    `✅ Pode confirmar esse horário, se está disponível?`;
  window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`, '_blank');
  closeModal('book-modal');
});

// ---------------------------------------------------------------------------
// Área do Lucas
// ---------------------------------------------------------------------------
const ownerModal = $('#owner-modal');
const ownerSetup = $('#owner-setup');
const ownerLogin = $('#owner-login');
const ownerPanel = $('#owner-panel');

let robotSetup, robotLogin;

function showOwnerSection(which) {
  [ownerSetup, ownerLogin, ownerPanel].forEach((el) => el.classList.add('hidden'));
  $(which).classList.remove('hidden');
}

async function openOwner() {
  openModal('owner-modal');
  try {
    const { hasPassword } = await api('/api/owner/status');
    if (ownerToken) {
      showOwnerSection('#owner-panel');
      await loadOwnerClients();
    } else if (!hasPassword) {
      showOwnerSection('#owner-setup');
      if (!robotSetup) {
        robotSetup = createRobotBox($('#robot-owner-setup'), { buttonToEnable: $('#btn-setup') });
      } else robotSetup.reset();
    } else {
      showOwnerSection('#owner-login');
      if (!robotLogin) {
        robotLogin = createRobotBox($('#robot-owner-login'), { buttonToEnable: $('#btn-login') });
      } else robotLogin.reset();
    }
  } catch (e) {
    setMsg($('#login-msg'), e.message, 'error');
    showOwnerSection('#owner-login');
  }
}

$('#open-owner').addEventListener('click', openOwner);

$('#btn-setup').addEventListener('click', async () => {
  const p1 = $('#setup-pass').value;
  const p2 = $('#setup-pass2').value;
  const msg = $('#setup-msg');
  if (p1 !== p2) return setMsg(msg, 'As senhas não são iguais.', 'error');
  try {
    await api('/api/owner/setup', { method: 'POST', body: { password: p1 }, token: humanToken });
    setMsg(msg, 'Senha criada! Agora entre com ela abaixo.', 'ok');
    $('#setup-pass').value = '';
    $('#setup-pass2').value = '';
    setTimeout(openOwner, 1200);
  } catch (e) {
    setMsg(msg, e.message, 'error');
  }
});

$('#btn-login').addEventListener('click', async () => {
  const pass = $('#login-pass').value;
  const msg = $('#login-msg');
  if (!humanToken) return setMsg(msg, "Marque a caixinha 'Não sou um robô' primeiro.", 'error');
  try {
    const data = await api('/api/owner/login', {
      method: 'POST',
      body: { password: pass },
      token: humanToken,
    });
    ownerToken = data.token;
    sessionStorage.setItem('lukcar_owner_token', ownerToken);
    $('#login-pass').value = '';
    setMsg(msg, '', '');
    showOwnerSection('#owner-panel');
    await loadOwnerClients();
  } catch (e) {
    setMsg(msg, e.message, 'error');
  }
});

$('#btn-owner-logout').addEventListener('click', () => {
  ownerToken = null;
  sessionStorage.removeItem('lukcar_owner_token');
  closeModal('owner-modal');
});

$('#btn-show-change-pass').addEventListener('click', () => {
  $('#change-pass').classList.toggle('hidden');
});

$('#btn-change-pass').addEventListener('click', async () => {
  const msg = $('#change-pass-msg');
  try {
    await api('/api/owner/change-password', {
      method: 'POST',
      body: {
        currentPassword: $('#current-pass').value,
        newPassword: $('#new-pass').value,
      },
      token: ownerToken,
    });
    setMsg(msg, 'Senha alterada com sucesso!', 'ok');
    $('#current-pass').value = '';
    $('#new-pass').value = '';
  } catch (e) {
    setMsg(msg, e.message, 'error');
  }
});

$('#btn-refresh-clients').addEventListener('click', loadOwnerClients);

async function loadOwnerClients() {
  const box = $('#owner-clients');
  const msg = $('#owner-msg');
  try {
    const { clients } = await api('/api/owner/clients', { token: ownerToken });
    if (!clients.length) {
      box.innerHTML = '<p>Nenhum cliente cadastrado ainda.</p>';
      return;
    }
    box.innerHTML = '';
    clients.forEach((c) => {
      const div = document.createElement('div');
      div.className = 'owner-client';
      div.innerHTML = `
        <div class="oc-head">
          <span class="oc-name">${escapeHtml(c.name)}</span>
          <span class="oc-wa">${escapeHtml(c.whatsapp)}</span>
        </div>
        <p class="oc-stamps">${c.freeReady ? '<span class="oc-free">🎁 Cartão completo — lavagem grátis!</span>' : `${c.washes}/10 carimbos — ${c.remaining} para a grátis`}</p>
        <div class="oc-actions">
          <button class="btn btn-gold" data-act="confirm">✓ Confirmar lavagem</button>
          <button class="btn btn-outline" data-act="undo">Desfazer carimbo</button>
          ${c.freeReady ? '<button class="btn btn-gold" data-act="redeem">Resgatar grátis</button>' : ''}
        </div>`;
      div.querySelector('[data-act="confirm"]').addEventListener('click', () => ownerAction('confirm-wash', c.whatsapp, true));
      div.querySelector('[data-act="undo"]').addEventListener('click', () => ownerAction('undo', c.whatsapp, false));
      const redeemBtn = div.querySelector('[data-act="redeem"]');
      if (redeemBtn) redeemBtn.addEventListener('click', () => ownerAction('redeem', c.whatsapp, false));
      box.appendChild(div);
    });
    setMsg(msg, '', '');
  } catch (e) {
    setMsg(msg, e.message, 'error');
    if (e.message.includes('Sessão')) {
      ownerToken = null;
      sessionStorage.removeItem('lukcar_owner_token');
      setTimeout(openOwner, 800);
    }
  }
}

async function ownerAction(action, whatsapp, mayCelebrate) {
  try {
    const data = await api(`/api/owner/${action}`, {
      method: 'POST',
      body: { whatsapp },
      token: ownerToken,
    });
    await loadOwnerClients();
    if (mayCelebrate && data.fireworks) {
      showCongrats('10ª lavagem confirmada!', 'O cliente ganhou a lavagem grátis! 🎉');
    }
  } catch (e) {
    setMsg($('#owner-msg'), e.message, 'error');
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// ---------------------------------------------------------------------------
// Fogos de artifício
// ---------------------------------------------------------------------------
const fwCanvas = $('#fireworks');
const congratsBox = $('#congrats');
let fwTimer = null;

function showCongrats(title, text) {
  $('#congrats-title').textContent = title;
  $('#congrats-text').textContent = text;
  congratsBox.classList.remove('hidden');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduceMotion) launchFireworks();
  clearTimeout(fwTimer);
  fwTimer = setTimeout(hideCongrats, 8000);
}

function hideCongrats() {
  congratsBox.classList.add('hidden');
  fwCanvas.classList.add('hidden');
}

$('#btn-close-congrats').addEventListener('click', hideCongrats);

function launchFireworks() {
  const ctx = fwCanvas.getContext('2d');
  fwCanvas.width = window.innerWidth;
  fwCanvas.height = window.innerHeight;
  fwCanvas.classList.remove('hidden');
  const colors = ['#d4af37', '#f0d060', '#ff5a5a', '#5aa9ff', '#ffffff', '#25d366'];
  const particles = [];
  const start = Date.now();

  function burst(x, y) {
    const n = 70;
    for (let i = 0; i < n; i++) {
      const angle = (Math.PI * 2 * i) / n + Math.random() * 0.3;
      const speed = 2 + Math.random() * 6;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: 2 + Math.random() * 3,
      });
    }
  }

  let bursts = 0;
  const burstTimer = setInterval(() => {
    burst(Math.random() * fwCanvas.width * 0.8 + fwCanvas.width * 0.1, Math.random() * fwCanvas.height * 0.4 + 40);
    if (++bursts >= 7) clearInterval(burstTimer);
  }, 450);

  (function tick() {
    if (Date.now() - start > 5000) {
      ctx.clearRect(0, 0, fwCanvas.width, fwCanvas.height);
      fwCanvas.classList.add('hidden');
      return;
    }
    ctx.clearRect(0, 0, fwCanvas.width, fwCanvas.height);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05;
      p.life -= 0.012;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(tick);
  })();
}
