// Panel de métricas: peoplepick.app/metricas (solo cuentas en /admins).
// Lee los votos reales de Firestore (la base de arranque no cuenta) y calcula todo en el navegador.
import React, { useEffect, useMemo, useState } from "react";
import { collection, getDocs, doc, getDoc, query, orderBy, limit, getCountFromServer } from "firebase/firestore";
import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { db, auth, googleProvider, firebaseReady } from "./firebase.js";
import PEOPLE from "../data/people.json";
import { ANON_LIMIT } from "./voteOps.js";

const BLUE = "#2563eb", INK = "#09090b", MUTED = "#64748b", LINE = "#e5e9f0", UP = "#16a34a", DOWN = "#dc2626";
const NAMES = Object.fromEntries(PEOPLE.map(p => [p.id, p.name.replace(/\s*\(.*?\)/g, "")]));
const dayKey = d => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
const fmt = n => n.toLocaleString("es-ES");
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)} %` : "—");

const S = {
  page: { minHeight: "100vh", background: "#f6f7fb", fontFamily: "Inter, system-ui, sans-serif", color: INK, padding: "28px 18px 60px" },
  wrap: { maxWidth: 980, margin: "0 auto" },
  card: { background: "#fff", border: `1px solid ${LINE}`, borderRadius: 18, padding: 20, marginTop: 16 },
  h2: { fontSize: 15, fontWeight: 700, margin: "0 0 4px" },
  note: { fontSize: 13, color: MUTED, margin: "0 0 14px", lineHeight: 1.45 },
  btn: { background: BLUE, color: "#fff", border: 0, borderRadius: 999, padding: "12px 20px", fontWeight: 700, fontSize: 15, cursor: "pointer" },
  link: { color: BLUE, fontWeight: 600, textDecoration: "none" },
};

function Tile({ label, value, sub }) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${LINE}`, borderRadius: 16, padding: "14px 16px" }}>
      <div style={{ fontSize: 12.5, color: MUTED, fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: -1, marginTop: 4 }}>{value}</div>
      {sub && <div style={{ fontSize: 12.5, color: MUTED, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

// Barras por día (una sola serie, un solo eje). Pasar el dedo o el ratón enseña el valor.
function DailyBars({ days, label }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...days.map(d => d.v));
  const h = hover != null ? days[hover] : days[days.length - 1];
  const fmtDay = d => new Date(d).toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
  return (
    <div>
      <div style={{ fontSize: 13, color: MUTED, marginBottom: 8 }}>
        <b style={{ color: INK, fontSize: 15 }}>{fmt(h.v)}</b> {label} · {fmtDay(h.d)}{hover == null ? " (hoy)" : ""}
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 150, borderBottom: `1px solid ${LINE}` }} onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <div key={d.d} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} title={`${d.v} ${label} · ${fmtDay(d.d)}`}
            style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end", cursor: "default" }}>
            <div style={{ width: "100%", height: `${(d.v / max) * 100}%`, minHeight: d.v ? 2 : 0, background: BLUE, borderRadius: "4px 4px 0 0", opacity: hover == null || hover === i ? 1 : 0.45 }} />
          </div>))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#94a3b8", marginTop: 6 }}>
        <span>{new Date(days[0].d).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}</span>
        <span>máx. {fmt(max)} al día</span>
        <span>hoy</span>
      </div>
    </div>
  );
}

function compute(votes) {
  const now = new Date(), today = dayKey(now);
  const byUser = new Map(), firstDay = new Map();
  const perDay = new Map(), newPerDay = new Map(), votersPerDay = new Map();
  const week = new Map();
  let up = 0, down = 0;
  const weekAgo = now.getTime() - 7 * 864e5;
  for (const v of votes) {
    const t = v.at?.toDate ? v.at.toDate() : null;
    byUser.set(v.uid, (byUser.get(v.uid) || 0) + 1);
    v.value > 0 ? up++ : down++;
    if (!t) continue;
    const k = dayKey(t);
    perDay.set(k, (perDay.get(k) || 0) + 1);
    if (!votersPerDay.has(k)) votersPerDay.set(k, new Set());
    votersPerDay.get(k).add(v.uid);
    if (!firstDay.has(v.uid) || k < firstDay.get(v.uid)) firstDay.set(v.uid, k);
    if (t.getTime() >= weekAgo) {
      const w = week.get(v.personId) || { up: 0, down: 0 };
      v.value > 0 ? w.up++ : w.down++;
      week.set(v.personId, w);
    }
  }
  for (const k of firstDay.values()) newPerDay.set(k, (newPerDay.get(k) || 0) + 1);
  const last30 = [...Array(30)].map((_, i) => dayKey(new Date(now.getTime() - (29 - i) * 864e5)));
  const counts = [...byUser.values()];
  const reach = n => counts.filter(c => c >= n).length;
  return {
    total: votes.length, up, down, voters: byUser.size,
    today: perDay.get(today) || 0, votersToday: votersPerDay.get(today)?.size || 0, newToday: newPerDay.get(today) || 0,
    google: reach(ANON_LIMIT + 1),            // más votos que el límite sin cuenta = ha entrado con Google
    funnel: [1, 3, ANON_LIMIT, ANON_LIMIT + 1].map(n => ({ n, users: reach(n) })),
    avg: byUser.size ? (votes.length / byUser.size).toFixed(1) : "0",
    votesDays: last30.map(d => ({ d, v: perDay.get(d) || 0 })),
    newDays: last30.map(d => ({ d, v: newPerDay.get(d) || 0 })),
    week: [...week.entries()].map(([id, w]) => ({ id, ...w, n: w.up + w.down })).sort((a, b) => b.n - a.n).slice(0, 15),
  };
}

export default function Metrics() {
  const [user, setUser] = useState(undefined);
  const [isAdmin, setIsAdmin] = useState(null);
  const [votes, setVotes] = useState(null);
  const [err, setErr] = useState("");
  const [accounts, setAccounts] = useState(null);   // { total, last: [{email, at}] }

  const demo = import.meta.env.DEV && typeof location !== "undefined" && location.search.includes("demo");
  useEffect(() => { document.title = "Métricas · PeoplePick"; if (!firebaseReady || demo) return; return onAuthStateChanged(auth, u => setUser(u)); }, []);
  useEffect(() => {
    if (!user || user.isAnonymous || user.uid === "demo") return;
    getDoc(doc(db, "admins", user.uid)).then(d => setIsAdmin(d.exists())).catch(() => setIsAdmin(false));
  }, [user]);
  const load = () => {
    setErr(""); setVotes(null); setAccounts(null);
    Promise.all([
      getCountFromServer(collection(db, "accounts")),
      getDocs(query(collection(db, "accounts"), orderBy("at", "desc"), limit(50))),
    ]).then(([c, s]) => setAccounts({ total: c.data().count, last: s.docs.map(d => d.data()) }))
      .catch(() => setAccounts({ total: 0, last: [], error: true }));
    getDocs(collection(db, "votes")).then(s => setVotes(s.docs.map(d => d.data())))
      .catch(e => setErr(e?.code === "permission-denied" ? "Faltan por publicar las reglas nuevas de Firestore (ver abajo)." : "No se pudieron leer los votos."));
  };
  useEffect(() => { if (isAdmin && user?.uid !== "demo") load(); }, [isAdmin]);
  // Solo en desarrollo: /metricas?demo enseña el panel con votos inventados para revisar el diseño
  useEffect(() => {
    if (!import.meta.env.DEV || !location.search.includes("demo")) return;
    const ids = PEOPLE.slice(0, 40).map(p => p.id), fake = [];
    for (let u = 0; u < 260; u++) { const n = u % 9 === 0 ? 12 : 1 + (u % 4); const d0 = Date.now() - ((u * 7919) % 25) * 864e5;
      for (let k = 0; k < n; k++) fake.push({ uid: "u" + u, personId: ids[(u * 7 + k * 13) % 40], value: (u + k) % 3 ? 1 : -1, at: { toDate: () => new Date(d0 + k * 36e5) } }); }
    setUser({ uid: "demo", email: "demo" }); setIsAdmin(true); setVotes(fake);
    setAccounts({ total: 87, last: [...Array(6)].map((_, i) => ({ email: `persona${i + 1}@gmail.com`, at: { toDate: () => new Date(Date.now() - i * 5e6) } })) });
  }, []);
  const m = useMemo(() => (votes ? compute(votes) : null), [votes]);

  const head = (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <a href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", color: INK }}>
        <span style={{ width: 10, height: 10, borderRadius: 5, background: BLUE }} />
        <b style={{ fontSize: 20, letterSpacing: -0.5 }}>PeoplePick</b>
        <span style={{ color: MUTED, fontSize: 15, fontWeight: 600 }}>· Métricas</span>
      </a>
      {user && !user.isAnonymous && <button onClick={() => signOut(auth)} style={{ ...S.btn, background: "#eef2f7", color: INK, padding: "8px 14px", fontSize: 13 }}>Salir</button>}
    </div>
  );

  let body;
  if (user === undefined) body = <p style={S.note}>Cargando…</p>;
  else if (!user || user.isAnonymous) body = (
    <div style={S.card}><h2 style={S.h2}>Entra con tu cuenta de administrador</h2>
      <p style={S.note}>Solo las cuentas de administración pueden ver las métricas.</p>
      <button style={S.btn} onClick={() => signInWithPopup(auth, googleProvider).catch(() => {})}>Entrar con Google</button></div>);
  else if (isAdmin === null) body = <p style={S.note}>Comprobando permisos…</p>;
  else if (!isAdmin) body = (
    <div style={S.card}><h2 style={S.h2}>Esta cuenta aún no es administradora</h2>
      <p style={S.note}>En la consola de Firebase → Firestore Database → colección <b>admins</b> → «Añadir documento», pon como ID este código y guarda (puede quedarse sin campos):</p>
      <code style={{ display: "block", background: "#f1f5f9", padding: 12, borderRadius: 10, fontSize: 14, wordBreak: "break-all", userSelect: "all" }}>{user.uid}</code>
      <p style={{ ...S.note, marginTop: 12 }}>Luego recarga esta página. Cuenta: {user.email}</p></div>);
  else if (err) body = <div style={S.card}><h2 style={S.h2}>{err}</h2><button style={S.btn} onClick={load}>Reintentar</button></div>;
  else if (!m) body = <p style={S.note}>Leyendo votos…</p>;
  else body = (
    <>
      <p style={{ ...S.note, marginTop: 14 }}>Solo votos reales; la base de arranque no cuenta. <a href="#" style={S.link} onClick={e => { e.preventDefault(); load(); }}>Actualizar</a></p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
        <Tile label="Votos hoy" value={fmt(m.today)} sub={`${fmt(m.votersToday)} personas`} />
        <Tile label="Votantes nuevos hoy" value={fmt(m.newToday)} />
        <Tile label="Votos en total" value={fmt(m.total)} sub={<><span style={{ color: UP }}>▲ {fmt(m.up)}</span> · <span style={{ color: DOWN }}>▼ {fmt(m.down)}</span></>} />
        <Tile label="Personas que han votado" value={fmt(m.voters)} sub={`${m.avg} votos de media`} />
        <Tile label="Han entrado con Google" value={fmt(m.google)} sub={`${pct(m.google, m.voters)} de los votantes`} />
      </div>

      <div style={S.card}><h2 style={S.h2}>Votos por día</h2><p style={S.note}>Últimos 30 días.</p><DailyBars days={m.votesDays} label="votos" /></div>
      <div style={S.card}><h2 style={S.h2}>Votantes nuevos por día</h2><p style={S.note}>Personas que votan por primera vez. Es la mejor señal de si un vídeo trae gente.</p><DailyBars days={m.newDays} label="votantes nuevos" /></div>

      <div style={S.card}><h2 style={S.h2}>Hasta dónde llega la gente</h2>
        <p style={S.note}>Sin cuenta se puede votar {ANON_LIMIT} veces; el voto {ANON_LIMIT + 1} pide Google. La caída entre esas dos barras es la gente que se va al pedírselo.</p>
        {m.funnel.map(f => (
          <div key={f.n} style={{ margin: "12px 0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, marginBottom: 5 }}>
              <span style={{ fontWeight: 600 }}>{f.n === ANON_LIMIT + 1 ? `${f.n} votos o más (con Google)` : `${f.n} voto${f.n > 1 ? "s" : ""} o más`}</span>
              <span><b>{fmt(f.users)}</b> <span style={{ color: MUTED }}>{pct(f.users, m.voters)}</span></span>
            </div>
            <div style={{ background: "#f1f5f9", borderRadius: 6, height: 14 }}>
              <div style={{ width: `${m.voters ? (f.users / m.voters) * 100 : 0}%`, background: BLUE, height: 14, borderRadius: 6, minWidth: f.users ? 4 : 0 }} />
            </div>
          </div>))}
      </div>

      <div style={S.card}><h2 style={S.h2}>Lo más votado esta semana</h2><p style={S.note}>Votos reales de los últimos 7 días. Útil para elegir los próximos vídeos.</p>
        {m.week.length ? (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr style={{ color: MUTED, textAlign: "left" }}><th style={{ padding: "6px 0" }}>Persona</th><th style={{ textAlign: "right" }}>▲</th><th style={{ textAlign: "right" }}>▼</th><th style={{ textAlign: "right" }}>Votos</th></tr></thead>
            <tbody>{m.week.map(w => (
              <tr key={w.id} style={{ borderTop: `1px solid ${LINE}` }}>
                <td style={{ padding: "8px 0" }}><a style={{ ...S.link, color: INK }} href={`/p/${w.id}`}>{NAMES[w.id] || w.id}</a></td>
                <td style={{ textAlign: "right", color: UP }}>{fmt(w.up)}</td><td style={{ textAlign: "right", color: DOWN }}>{fmt(w.down)}</td><td style={{ textAlign: "right", fontWeight: 700 }}>{fmt(w.n)}</td>
              </tr>))}</tbody>
          </table>) : <p style={S.note}>Todavía no hay votos esta semana.</p>}
      </div>

      <div style={S.card}><h2 style={S.h2}>Últimos correos registrados{accounts ? ` · ${fmt(accounts.total)} en total` : ""}</h2>
        <p style={S.note}>Cuentas que han entrado con Google, de la más reciente a la más antigua (hasta 50). Las dieron para votar: para mandarles novedades hace falta su permiso.</p>
        {!accounts ? <p style={S.note}>Cargando…</p> : accounts.error ? <p style={S.note}>No se pudieron leer los correos.</p> : accounts.last.length ? (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <tbody>{accounts.last.map((a, i) => (
              <tr key={i} style={{ borderTop: i ? `1px solid ${LINE}` : "none" }}>
                <td style={{ padding: "8px 0", wordBreak: "break-all" }}>{a.email}</td>
                <td style={{ padding: "8px 0 8px 12px", textAlign: "right", color: MUTED, whiteSpace: "nowrap" }}>
                  {a.at?.toDate ? a.at.toDate().toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}</td>
              </tr>))}</tbody>
          </table>) : <p style={S.note}>Todavía no hay cuentas.</p>}
      </div>

      <div style={S.card}><h2 style={S.h2}>En otros sitios</h2>
        <p style={{ ...S.note, margin: 0 }}>
          <b>Visitas y de dónde vienen:</b> <a style={S.link} href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">Vercel → proyecto → Analytics</a><br />
          <b>Cuentas y correos:</b> <a style={S.link} href="https://console.firebase.google.com/project/peoplepick-d8937/authentication/users" target="_blank" rel="noreferrer">Firebase → Authentication</a><br />
          <b>Vídeos publicados:</b> <a style={S.link} href="https://github.com/andress-123/PeoplePick/actions/workflows/tiktok.yml" target="_blank" rel="noreferrer">GitHub → Actions → TikTok</a>
        </p>
      </div>
    </>
  );

  return <div style={S.page}><div style={S.wrap}>{head}{body}</div></div>;
}
