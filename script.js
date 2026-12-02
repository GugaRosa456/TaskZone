import { firebaseConfig } from "./firebase-config.js";

const $ = id => document.getElementById(id);
const localKey = "taskzone_tarefas";
let tasks = [], filter = "open", query = "", editing = null, ready = false, busy = false;
let dbApi, db, user, unsubscribe, pendingLocal = [], session = 0;
const uid = () => crypto.randomUUID();
const notice = message => { $("notice").textContent = message; };
const isDone = task => task.status === "concluida";

// ---------- Datas ----------
const pad = n => String(n).padStart(2, "0");
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayOffset = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
const fromIso = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const shortDate = s => s.split("-").reverse().slice(0, 2).join("/");
const weekday = s => new Intl.DateTimeFormat("pt-BR", { weekday: "long" }).format(fromIso(s));

function dueInfo(due) {
  if (!due) return null;
  const today = dayOffset(0), tomorrow = dayOffset(1), week = dayOffset(7);
  if (due < today) return { cls: "late", text: "Atrasada · " + shortDate(due) };
  if (due === today) return { cls: "today", text: "Hoje" };
  if (due === tomorrow) return { cls: "soon", text: "Amanhã" };
  if (due <= week) return { cls: "soon", text: weekday(due) };
  return { cls: "", text: shortDate(due) };
}

// ---------- Filtros ----------
const views = {
  open:    { title: "Todas abertas",   test: t => !t.arquivada && !isDone(t) },
  today:   { title: "Hoje",            test: t => !t.arquivada && !isDone(t) && t.vencimento && t.vencimento <= dayOffset(0) },
  week:    { title: "Próximos 7 dias", test: t => !t.arquivada && !isDone(t) && t.vencimento && t.vencimento >= dayOffset(0) && t.vencimento <= dayOffset(7) },
  late:    { title: "Atrasadas",       test: t => !t.arquivada && !isDone(t) && t.vencimento && t.vencimento < dayOffset(0) },
  done:    { title: "Concluídas",      test: t => !t.arquivada && isDone(t) },
  archive: { title: "Arquivo",         test: t => t.arquivada },
};
const empties = {
  open:    ["🎉", "Tudo em dia!", "Nenhuma tarefa aberta. Que tal planejar a próxima?"],
  today:   ["☀️", "Dia livre", "Nada vence hoje."],
  week:    ["🗓️", "Semana tranquila", "Nenhuma tarefa nos próximos 7 dias."],
  late:    ["👏", "Nada atrasado", "Você está em dia com os prazos."],
  done:    ["✅", "Nada concluído ainda", "Suas tarefas concluídas aparecem aqui."],
  archive: ["🗄️", "Arquivo vazio", "Tarefas arquivadas aparecem aqui."],
};
const priorityRank = { alta: 0, media: 1, baixa: 2 };
const priorityLabel = { alta: "🔴 Alta", media: "🟡 Média", baixa: "🟢 Baixa" };

function groupOf(t) {
  const d = t.vencimento;
  if (!d) return "Sem prazo";
  if (d < dayOffset(0)) return "Atrasadas";
  if (d === dayOffset(0)) return "Hoje";
  if (d === dayOffset(1)) return "Amanhã";
  if (d <= dayOffset(7)) return "Esta semana";
  return "Mais tarde";
}
const groupOrder = ["Atrasadas", "Hoje", "Amanhã", "Esta semana", "Mais tarde", "Sem prazo"];

// ---------- Dados ----------
function validate(data) {
  if (!Array.isArray(data) || data.some(t => !t || typeof t.nome !== "string" ||
      !t.nome.trim() || typeof t.id !== "string" || !t.id || t.id.includes("/") ||
      t.id === "." || t.id === "..")) throw Error("O arquivo contém tarefas inválidas.");
  return data;
}
function localTasks() {
  return validate(JSON.parse(localStorage.getItem(localKey) ?? "[]"));
}

// ---------- Interface ----------
const icons = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  archive: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/></svg>',
  restore: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
};
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}
function iconButton(icon, label, action) {
  const b = el("button", "icon-btn");
  b.innerHTML = icons[icon];
  b.setAttribute("aria-label", label);
  b.title = label;
  b.onclick = action;
  return b;
}
function sortTasks(list) {
  if (filter === "done") return list.sort((a, b) => (b.concluidoEm || "").localeCompare(a.concluidoEm || ""));
  return list.sort((a, b) =>
    (priorityRank[a.prioridade] ?? 3) - (priorityRank[b.prioridade] ?? 3) ||
    (a.vencimento || "9999").localeCompare(b.vencimento || "9999") ||
    a.nome.localeCompare(b.nome, "pt-BR"));
}
function card(t) {
  const done = isDone(t);
  const row = el("article", (done ? "is-done " : "") + (t.prioridade ? "p-" + t.prioridade : ""));
  const check = el("button", "check");
  check.innerHTML = icons.check;
  check.setAttribute("aria-label", (done ? "Reabrir " : "Concluir ") + t.nome);
  check.onclick = () => run(() => patch(t.id, {
    status: done ? "afazer" : "concluida", concluidoEm: done ? null : new Date().toISOString(),
  }));

  const body = el("button", "task");
  body.onclick = () => openEditor(t);
  body.append(el("strong", "", t.nome));
  const desc = [t.descricao, t.observacao].filter(Boolean).join(" · ");
  if (desc) body.append(el("span", "desc", desc));
  const chips = el("span", "chips");
  const due = dueInfo(t.vencimento);
  if (done) chips.append(el("span", "chip done", "Concluída" + (t.concluidoEm ? " · " + shortDate(t.concluidoEm.slice(0, 10)) : "")));
  else if (due) chips.append(el("span", "chip " + due.cls, "📅 " + due.text));
  if (t.horario) chips.append(el("span", "chip", "🕒 " + t.horario));
  if (t.status === "andamento" && !done) chips.append(el("span", "chip soon", "Em andamento"));
  if (t.prioridade && priorityLabel[t.prioridade]) chips.append(el("span", "chip", priorityLabel[t.prioridade]));
  if (chips.childElementCount) body.append(chips);

  const actions = el("div", "row-actions");
  actions.append(
    iconButton("edit", "Editar " + t.nome, () => openEditor(t)),
    t.arquivada
      ? iconButton("restore", "Restaurar " + t.nome, () => run(() => patch(t.id, { arquivada: false })))
      : iconButton("archive", "Arquivar " + t.nome, () => run(() => patch(t.id, { arquivada: true }))),
  );
  row.append(check, body, actions);
  return row;
}
function render() {
  const view = views[filter];
  $("viewTitle").textContent = view.title;
  for (const [key, v] of Object.entries(views)) {
    const n = tasks.filter(v.test).length;
    const badge = document.querySelector(`[data-count="${key}"]`);
    badge.textContent = ready && n && key !== "archive" ? n : "";
  }

  const active = tasks.filter(t => !t.arquivada);
  const doneCount = active.filter(isDone).length;
  const pct = active.length ? Math.round(doneCount / active.length * 100) : 0;
  $("ring").style.setProperty("--p", pct);
  $("ringText").textContent = pct + "%";
  $("progressText").textContent = active.length ? `${doneCount} de ${active.length} concluídas` : "Nenhuma tarefa ainda";

  const q = query.trim().toLocaleLowerCase("pt-BR");
  const matches = sortTasks(tasks.filter(view.test).filter(t => !q ||
    (t.nome + " " + (t.descricao || "")).toLocaleLowerCase("pt-BR").includes(q)));

  const list = $("list");
  list.replaceChildren();
  if (!matches.length) {
    const box = el("div", "empty");
    if (!ready) box.append(el("span", "big", "⏳"), el("strong", "", "Carregando suas tarefas…"));
    else if (q) box.append(el("span", "big", "🔍"), el("strong", "", "Nada encontrado"), el("span", "", `Nenhuma tarefa corresponde a "${query.trim()}".`));
    else { const [i, h, s] = empties[filter]; box.append(el("span", "big", i), el("strong", "", h), el("span", "", s)); }
    list.append(box);
  } else if (filter === "done" || filter === "archive") {
    const wrap = el("div", "cards");
    wrap.append(...matches.map(card));
    list.append(wrap);
  } else {
    const groups = new Map();
    for (const t of matches) {
      const g = groupOf(t);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(t);
    }
    for (const g of groupOrder) {
      if (!groups.has(g)) continue;
      const section = el("section", "group" + (g === "Atrasadas" ? " late" : ""));
      const h = el("h3", "", g);
      h.append(el("span", "n", groups.get(g).length));
      const wrap = el("div", "cards");
      wrap.append(...groups.get(g).map(card));
      section.append(h, wrap);
      list.append(section);
    }
  }
  for (const b of document.querySelectorAll("#list button,#add,#import,#export,#save,#migrate,#quickSave,#quickName"))
    b.disabled = !ready || busy;
}
function setSync(text, state) {
  $("sync").textContent = text;
  $("syncDot").className = "dot" + (state ? " " + state : "");
}

async function run(action) {
  if (!ready || busy) return;
  busy = true;
  notice("");
  render();
  try { await action(); }
  catch (error) { notice("Operação não concluída. " + error.message); }
  finally { busy = false; render(); }
}
function localWrite(change) {
  const list = localTasks();
  change(list);
  localStorage.setItem(localKey, JSON.stringify(list));
  tasks = list;
}
function ref(id) { return dbApi.doc(db, "users", user.uid, "tasks", id); }
async function patch(id, fields) {
  if (user) await dbApi.updateDoc(ref(id), fields);
  else localWrite(list => {
    const t = list.find(t => t.id === id);
    if (!t) throw Error("Tarefa ausente.");
    Object.assign(t, fields);
  });
}
async function create(fields) {
  const task = { ...fields, id: uid(), status: "afazer", arquivada: false, criadoEm: new Date().toISOString() };
  if (user) await dbApi.setDoc(ref(task.id), task);
  else localWrite(list => list.push(task));
  if (filter === "done" || filter === "archive") selectFilter("open");
}
async function merge(incoming) {
  if (!user) {
    localWrite(list => {
      const ids = new Set(list.map(t => t.id));
      for (const t of incoming) if (!ids.has(t.id)) { list.push(t); ids.add(t.id); }
    });
    return;
  }
  const originalSession = session;
  for (const t of incoming) {
    if (session !== originalSession) throw Error("A conta mudou. Repita a importação na conta desejada.");
    const dest = ref(t.id);
    await dbApi.runTransaction(db, async tx => {
      if (!(await tx.get(dest)).exists()) tx.set(dest, t);
    });
  }
}

// ---------- Editor ----------
function openEditor(t) {
  editing = t || null;
  $("dialogTitle").textContent = t ? "Editar tarefa" : "Nova tarefa";
  $("save").textContent = t ? "Salvar alterações" : "Criar tarefa";
  $("name").value = t?.nome ?? "";
  $("description").value = t?.descricao ?? "";
  $("due").value = t?.vencimento ?? (filter === "today" ? dayOffset(0) : "");
  $("priority").value = t?.prioridade ?? "";
  $("editor").showModal();
}
$("add").onclick = () => openEditor(null);
$("cancel").onclick = $("close").onclick = () => $("editor").close();
$("form").onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const fields = {
      nome: $("name").value.trim(), descricao: $("description").value.trim(),
      vencimento: $("due").value, prioridade: $("priority").value,
    };
    if (!fields.nome) throw Error("Digite o nome da tarefa.");
    if (editing) await patch(editing.id, fields);
    else await create(fields);
    $("editor").close();
  });
};
$("quick").onsubmit = event => {
  event.preventDefault();
  const nome = $("quickName").value.trim();
  if (!nome) return;
  run(async () => {
    await create({ nome, descricao: "", prioridade: "", vencimento: filter === "today" || filter === "week" ? dayOffset(0) : "" });
    $("quickName").value = "";
  }).then(() => $("quickName").focus());
};
$("search").oninput = e => { query = e.target.value; render(); };
document.addEventListener("keydown", e => {
  if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
    e.preventDefault(); $("search").focus();
  }
});

function selectFilter(next) {
  filter = next;
  for (const b of document.querySelectorAll("[data-filter]")) b.setAttribute("aria-pressed", b.dataset.filter === filter);
  render();
}
for (const b of document.querySelectorAll("[data-filter]")) b.onclick = () => selectFilter(b.dataset.filter);

// ---------- Backup ----------
$("import").onclick = () => $("file").click();
$("file").onchange = event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) run(async () => { await merge(validate(JSON.parse(await file.text()).tarefas)); notice("Backup importado."); });
};
$("export").onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ versao: 3, tarefas: tasks }, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url; link.download = "taskzone-backup.json"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$("migrate").onclick = () => run(async () => {
  await merge(pendingLocal);
  localStorage.setItem("taskzone_migrado_" + user.uid, JSON.stringify(pendingLocal));
  $("migration").hidden = true;
  notice("Tarefas deste navegador copiadas para a conta.");
});

// ---------- Conta Google ----------
function showLocal(message) {
  tasks = localTasks(); ready = true;
  setSync(message, "");
  render();
}
function showProfile(account) {
  $("profile").hidden = !account;
  $("login").hidden = !!account || !firebaseConfig;
  if (!account) return;
  const name = account.displayName || account.email || "Conta Google";
  $("displayName").textContent = name;
  $("identity").textContent = account.email || "";
  $("initial").textContent = name.trim()[0]?.toUpperCase() || "?";
  $("avatar").hidden = !account.photoURL;
  $("initial").hidden = !!account.photoURL;
  if (account.photoURL) $("avatar").src = account.photoURL;
}
window.addEventListener("storage", event => {
  if (!user && ready && (event.key === localKey || event.key === null)) {
    try { tasks = localTasks(); render(); } catch (error) { notice(error.message); }
  }
});
async function start() {
  $("today").textContent = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  render();
  if (!firebaseConfig) return showLocal("Salvo só neste navegador. O login com Google ainda não foi configurado.");
  const sdk = "https://www.gstatic.com/firebasejs/10.14.1/";
  const [app, authApi, store] = await Promise.all(["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"].map(path => import(sdk + path)));
  const instance = app.initializeApp(firebaseConfig);
  const auth = authApi.getAuth(instance);
  dbApi = store; db = store.getFirestore(instance);
  $("login").onclick = () => {
    const provider = new authApi.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    authApi.signInWithPopup(auth, provider).catch(e => {
      if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") notice(e.message);
    });
  };
  $("logout").onclick = () => authApi.signOut(auth).catch(e => notice(e.message));
  authApi.onAuthStateChanged(auth, account => {
    const current = ++session;
    unsubscribe?.(); user = account; tasks = []; ready = false; notice("");
    $("editor").close(); $("migration").hidden = true;
    showProfile(account);
    render();
    if (!account) {
      try { showLocal("Salvo só neste navegador. Entre com Google para acessar suas tarefas em qualquer lugar."); }
      catch (e) { notice(e.message); }
      return;
    }
    setSync("Conectando à sua conta…", "");
    unsubscribe = store.onSnapshot(store.collection(db, "users", account.uid, "tasks"), { includeMetadataChanges: true }, snapshot => {
      if (current !== session) return;
      tasks = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      ready = !snapshot.metadata.fromCache;
      if (!ready) setSync("Aguardando conexão com o Google…", "");
      else if (snapshot.metadata.hasPendingWrites) setSync("Salvando…", "");
      else setSync("Sincronizado com sua conta Google", "ok");
      render();
      try {
        pendingLocal = localTasks();
        $("migration").hidden = !ready || !pendingLocal.length || localStorage.getItem("taskzone_migrado_" + account.uid) === JSON.stringify(pendingLocal);
        $("migrationText").textContent = pendingLocal.length + " tarefa(s) salvas só neste navegador.";
      } catch (e) { notice("Não foi possível ler a lista antiga. " + e.message); }
    }, error => {
      if (current !== session) return;
      ready = false; render(); setSync("Falha ao sincronizar. Recarregue a página.", "err"); notice(error.message);
    });
  });
}
start().catch(error => { notice("Falha ao abrir o TaskZone. " + error.message); setSync("Erro ao iniciar", "err"); });
