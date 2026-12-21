import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { ChevronUp, ChevronDown, Search, Plus, X, ArrowUpDown, ArrowUp, CheckCircle2, AlertCircle, Shield, Check, Trash2, Share2, Download, ListChecks, Heart } from "lucide-react";
import PEOPLE_DATA from "../data/people.json";
import SEED_BASE from "../data/seed.json"; // base de arranque simulada (scripts/seed-base.py); se suma a los votos reales
import SEED_DRIFT from "../data/seed-drift.json"; // movimientos de arranque (bot de TikTok, mientras no hay tráfico)
import { db, auth, googleProvider, firebaseReady } from "./firebase.js";
import { applyVote, nextValue, VALUE, ANON_LIMIT } from "./voteOps.js";
import { CATEGORIES, fineCat, catLabel, catIcon, broadFor, countryName, COUNTRY_ES, filtersFromPath, pathForFilters, rankPeople, withVotes, mergeSeed, ALL, DEFAULT_COUNTRY, CATEGORY_PRIORITY, COUNTRY_PRIORITY, byPriority } from "./ranking.js";
import { makeVoteImage } from "./voteCard.js";
import { CONTACT_EMAIL, DONATE_URL } from "./site.js";
import { doc, onSnapshot, collection, query, where, getDocs, getDoc, setDoc, deleteDoc, addDoc, serverTimestamp } from "firebase/firestore";
import { onAuthStateChanged, signInWithPopup, signInAnonymously, linkWithPopup, signInWithCredential, GoogleAuthProvider, signOut } from "firebase/auth";

// Votos mostrados = base de arranque simulada (data/seed.json) + votos reales de Firestore (stats/votes).

// ── Base de datos: una sola lista general con filtros de categoría y país ─────
const SEED_VOTES = mergeSeed(SEED_BASE, SEED_DRIFT);
const BASE_PEOPLE = PEOPLE_DATA.map(p => ({ ...p, noWiki: !p.wiki }));
const slugify = s => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const PERSON_PATH = /^\/p\/([a-z0-9-]{1,80})\/?$/;

// Flag usando React directamente con SVG inline via country codes
// Funciona en todos los sistemas incluyendo Windows
const FLAG_SVG_URL = (code) =>
  `https://cdn.jsdelivr.net/npm/country-flag-icons@1.5.7/3x2/${code.toUpperCase()}.svg`;

const COUNTRY_ISO = {
  "Argentina":"AR","Australia":"AU","Austria":"AT","Belgium":"BE",
  "Brazil":"BR","Canada":"CA","Chile":"CL","China":"CN",
  "Colombia":"CO","Cuba":"CU","Czech Republic":"CZ","Denmark":"DK",
  "Egypt":"EG","Finland":"FI","France":"FR","Germany":"DE",
  "Greece":"GR","Hungary":"HU","India":"IN","Ireland":"IE",
  "Israel":"IL","Italy":"IT","Japan":"JP","Mexico":"MX",
  "Netherlands":"NL","Norway":"NO","Pakistan":"PK","Peru":"PE",
  "Poland":"PL","Portugal":"PT","Russia":"RU","Serbia":"RS",
  "South Africa":"ZA","Spain":"ES","Sweden":"SE","Switzerland":"CH",
  "Turkey":"TR","UK":"GB","Ukraine":"UA","USA":"US","Venezuela":"VE",
  "Jamaica":"JM","Barbados":"BB","Puerto Rico":"PR","Trinidad and Tobago":"TT",
  "New Zealand":"NZ","South Korea":"KR","Nigeria":"NG","Senegal":"SN",
  "Kenya":"KE","Ghana":"GH","Ethiopia":"ET","Cameroon":"CM",
  "Congo":"CD","Burkina Faso":"BF","Tanzania":"TZ","Zimbabwe":"ZW",
  "Algeria":"DZ","Tunisia":"TN","Morocco":"MA","Egypt":"EG",
  "Palestine":"PS","Saudi Arabia":"SA","Iran":"IR","Iraq":"IQ",
  "Turkey":"TR","Myanmar":"MM","Vietnam":"VN","Cambodia":"KH",
  "Indonesia":"ID","Philippines":"PH","Singapore":"SG","Taiwan":"TW",
  "Nepal":"NP","Tibet":"CN","Mongolia":"MN","Kazakhstan":"KZ",
  "Slovenia":"SI","Croatia":"HR","Slovakia":"SK","Bolivia":"BO",
  "Guatemala":"GT","Albania":"AL","Finland":"FI",
  "Belarus":"BY","Bulgaria":"BG","Dominican Republic":"DO","El Salvador":"SV","Gabon":"GA",
  "Georgia":"GE","Iceland":"IS","Ivory Coast":"CI","Monaco":"MC","Panama":"PA","Qatar":"QA",
  "Romania":"RO","Thailand":"TH","Uruguay":"UY",
};

function Flag({ country, size=15 }) {
  const iso = COUNTRY_ISO[country];
  const [err, setErr] = useState(false);
  if (!iso || err) return <span style={{fontSize:size}}>🌐</span>;
  return (
    <img
      src={FLAG_SVG_URL(iso)}
      alt={country}
      onError={()=>setErr(true)}
      style={{width:size*1.5,height:size,objectFit:"cover",borderRadius:2,display:"inline-block",verticalAlign:"middle",flexShrink:0}}
    />
  );
}

const flag = c => COUNTRY_ISO[c] ? c : "?";

const padRank   = n => n < 10 ? `0${n}` : `${n}`;
const fmtFull   = n => n.toLocaleString("es-ES");
const titleCase = s => s.trim().replace(/\b\w/g, c => c.toUpperCase());
function lev(a,b){const m=a.length,n=b.length,d=Array.from({length:m+1},(_,i)=>Array.from({length:n+1},(_,j)=>i===0?j:j===0?i:0));for(let i=1;i<=m;i++)for(let j=1;j<=n;j++)d[i][j]=a[i-1]===b[j-1]?d[i-1][j-1]:1+Math.min(d[i-1][j],d[i][j-1],d[i-1][j-1]);return d[m][n];}
const sim=(a,b)=>{const mx=Math.max(a.length,b.length);return mx===0?1:1-lev(a.toLowerCase().trim(),b.toLowerCase().trim())/mx;};

// rank medal config
const RANK_STYLE = {
  1: { color:"#b45309", bg:"#fef3c7", border:"#fcd34d", size:28, medal:"🥇" },
  2: { color:"#475569", bg:"#f1f5f9", border:"#cbd5e1", size:22, medal:"🥈" },
  3: { color:"#92400e", bg:"#fff7ed", border:"#fed7aa", size:20, medal:"🥉" },
};

// ── Wikipedia photo ───────────────────────────────────────────────────────────
const photoCache = {};
function usePhoto(name, wiki, lang="en", noWiki=false) {
  const [url, setUrl] = useState(()=> photoCache[name] !== undefined ? photoCache[name] : undefined);
  useEffect(()=>{
    if (!name || photoCache[name] !== undefined) { if (photoCache[name]!==undefined) setUrl(photoCache[name]); return; }
    if (noWiki) { photoCache[name]=null; setUrl(null); return; }
    let dead = false;
    const api = wiki
      ? `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(wiki)}&redirects=1&prop=pageimages&pithumbsize=300&format=json&origin=*`
      : `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(name.split(" (")[0])}&gsrlimit=1&prop=pageimages&pithumbsize=300&format=json&origin=*`;
    fetch(api)
      .then(r=>r.json()).then(data=>{
        if (dead) return;
        const page = data.query && Object.values(data.query.pages||{})[0];
        const found = page?.thumbnail?.source ?? null;
        photoCache[name]=found; setUrl(found);
      }).catch(()=>{ if(!dead){photoCache[name]=null;setUrl(null);} });
    return ()=>{dead=true;};
  },[name]);
  return url;
}

/** Crédito de la foto de Wikipedia (autor · licencia), que exigen sus licencias. */
const creditCache = {};
async function photoCreditFor(p) {
  if (creditCache[p.id] !== undefined) return creditCache[p.id];
  if (p.noWiki || !p.wiki) return (creditCache[p.id] = null);
  const lang = p.wikiLang || "en";
  try {
    const j = await (await fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(p.wiki)}&redirects=1&prop=pageimages&piprop=name&format=json&formatversion=2&origin=*`)).json();
    const file = j.query?.pages?.[0]?.pageimage;
    if (!file) return (creditCache[p.id] = null);
    const info = await (await fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&titles=File:${encodeURIComponent(file)}&prop=imageinfo&iiprop=extmetadata&format=json&formatversion=2&origin=*`)).json();
    const md = info.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata || {};
    const artist = (md.Artist?.value || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
    const lic = (md.LicenseShortName?.value || "").trim();
    return (creditCache[p.id] = { text: [artist, lic].filter(Boolean).join(" · ") || "Wikimedia Commons", href: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}` });
  } catch { return (creditCache[p.id] = null); }
}
function usePhotoCredit(p) {
  const [c, setC] = useState(() => creditCache[p.id] ?? null);
  useEffect(() => { let dead = false; photoCreditFor(p).then(v => !dead && setC(v)); return () => { dead = true; }; }, [p.id]);
  return c;
}

/** URL de la foto de Wikipedia (para la imagen de "Mi top 5"). */
async function photoUrlFor(p) {
  if (photoCache[p.name] !== undefined) return photoCache[p.name];
  if (p.noWiki || !p.wiki) return null;
  try {
    const r = await fetch(`https://${p.wikiLang||"en"}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(p.wiki)}&redirects=1&prop=pageimages&pithumbsize=300&format=json&origin=*`);
    const page = Object.values((await r.json()).query?.pages||{})[0];
    return (photoCache[p.name] = page?.thumbnail?.source ?? null);
  } catch { return null; }
}

// ── Avatar ────────────────────────────────────────────────────────────────────
const AV_COLORS = ["#dbeafe|#1d4ed8","#f3e8ff|#7c3aed","#dcfce7|#15803d","#fef9c3|#a16207","#fee2e2|#b91c1c","#e0f2fe|#0369a1","#fce7f3|#be185d","#f1f5f9|#475569"];
function Avatar({ name, wiki, lang, noWiki, size=52 }) {
  const url = usePhoto(name, wiki, lang, noWiki);
  const [err, setErr] = useState(false);
  const initials = name.split(" ").slice(0,2).map(w=>w[0]).join("").toUpperCase();
  let hash=0; for(let i=0;i<name.length;i++) hash=name.charCodeAt(i)+((hash<<5)-hash);
  const [bg,fg] = AV_COLORS[Math.abs(hash)%AV_COLORS.length].split("|");
  if (url && !err)
    return <img src={url} alt={name} onError={()=>setErr(true)} loading="lazy"
      style={{width:size,height:size,borderRadius:"50%",objectFit:"cover",flexShrink:0,background:"#f1f5f9"}}/>;
  return <div style={{width:size,height:size,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,fontSize:size*0.25,flexShrink:0,background:bg,color:fg}}>{initials}</div>;
}

// ── Filter Picker ─────────────────────────────────────────────────────────────
const norm = t => String(t).normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase();

/**
 * Filtro: una pastilla que abre un selector a pantalla completa (en móvil) con buscador.
 * options: [{ value, label, icon, count, group }]  ·  allOption: { label, icon, count }
 */
function FilterPicker({ label, title, value, isActive, activeIcon, activeLabel, options, allOption, groups, layout="list", searchPlaceholder, onSelect, onClear, onOpenChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [wide, setWide] = useState(()=>typeof window!=="undefined" && window.innerWidth>=640);
  const inputRef = useRef(null);
  const toggle = v => { setOpen(v); onOpenChange?.(v); if(!v) setQ(""); };

  useEffect(()=>{
    if(!open) return;
    const onKey = e => { if(e.key==="Escape") toggle(false); };
    const onResize = () => setWide(window.innerWidth>=640);
    document.addEventListener("keydown", onKey); window.addEventListener("resize", onResize);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    if(window.innerWidth>=640) setTimeout(()=>inputRef.current?.focus(), 60);
    return ()=>{ document.removeEventListener("keydown", onKey); window.removeEventListener("resize", onResize); document.body.style.overflow = prev; };
  },[open]);

  const pick = v => { onSelect(v); toggle(false); };
  const shown = q.trim() ? options.filter(o=>norm(o.label).includes(norm(q.trim()))) : options;
  const sections = groups && !q.trim()
    ? groups.map(g=>({ label:g.label, items: shown.filter(o=>o.group===g.label) })).filter(g=>g.items.length)
    : [{ label:null, items: shown }];

  const Item = ({ o, all }) => {
    const sel = all ? value===ALL : value===o.value;
    const base = {border:`1.5px solid ${sel?"#2563eb":"#eef2f7"}`,background:sel?"#eff6ff":"#fff",cursor:"pointer",display:"flex",alignItems:"center",gap:10,color:"#09090b",textAlign:"left",transition:"background .1s, border-color .1s"};
    return layout==="grid" && !all ? (
      <button onClick={()=>pick(o.value)} style={{...base,padding:"12px 12px",borderRadius:14,minHeight:56}}>
        <span style={{fontSize:20,lineHeight:1,flexShrink:0}}>{o.icon}</span>
        <span style={{minWidth:0,flex:1}}>
          <span style={{display:"block",fontSize:14,fontWeight:sel?700:600,lineHeight:1.2}}>{o.label}</span>
          <span style={{display:"block",fontSize:11,color:"#94a3b8",marginTop:2}}>{o.count} {o.count===1?"persona":"personas"}</span>
        </span>
      </button>
    ) : (
      <button onClick={()=>pick(all?ALL:o.value)} style={{...base,width:"100%",padding:"12px 14px",borderRadius:14}}>
        <span style={{fontSize:18,lineHeight:1,width:24,display:"flex",justifyContent:"center",flexShrink:0}}>{o.icon}</span>
        <span style={{flex:1,fontSize:15,fontWeight:sel?700:500}}>{o.label}</span>
        <span style={{fontSize:12,color:"#94a3b8",fontVariantNumeric:"tabular-nums"}}>{o.count}</span>
        {sel && <Check size={16} style={{color:"#2563eb"}}/>}
      </button>
    );
  };

  return (
    <>
      <button onClick={()=>toggle(true)}
        style={{display:"flex",alignItems:"center",gap:6,padding:"6px 12px",borderRadius:999,
          border:`1.5px solid ${isActive ? "#2563eb" : "#e2e8f0"}`,background:isActive ? "#2563eb" : "#fff",
          color:isActive ? "#fff" : "#475569",fontWeight:600,fontSize:12.5,cursor:"pointer",transition:"all .15s",whiteSpace:"nowrap",
          boxShadow:isActive?"0 2px 8px #2563eb40":"none"}}>
        {isActive ? <>{activeIcon}<span>{activeLabel}</span></> : <span>{label}</span>}
        {isActive && onClear
          ? <span role="button" aria-label="Quitar filtro" onClick={e=>{e.stopPropagation();onClear();}} style={{marginLeft:2,opacity:.85,fontSize:10,padding:"0 2px"}}>✕</span>
          : <ChevronDown size={13} style={{opacity:.7}}/>}
      </button>
      {open && createPortal(
        <div onClick={e=>e.target===e.currentTarget&&toggle(false)}
          style={{position:"fixed",inset:0,zIndex:300,background:wide?"rgba(0,0,0,0.3)":"#fff",backdropFilter:wide?"blur(4px)":"none",display:"flex",alignItems:"center",justifyContent:"center",padding:wide?24:0}}>
          <div className="fu" role="dialog" aria-label={title}
            style={{background:"#fff",width:"100%",maxWidth:wide?620:"none",height:wide?"min(760px, 88vh)":"100%",borderRadius:wide?24:0,boxShadow:wide?"0 8px 40px rgba(0,0,0,0.14)":"none",display:"flex",flexDirection:"column",overflow:"hidden"}}>
            <div style={{padding:"18px 18px 12px",borderBottom:"1px solid #f1f5f9"}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:12}}>
                <h2 style={{fontSize:20,fontWeight:800,margin:0,letterSpacing:-.4}}>{title}</h2>
                <button onClick={()=>toggle(false)} aria-label="Cerrar" style={{padding:8,borderRadius:"50%",border:"none",background:"#f1f5f9",cursor:"pointer",display:"flex"}}><X size={18} style={{color:"#475569"}}/></button>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:8,background:"#f1f5f9",borderRadius:14,padding:"0 12px",height:44}}>
                <Search size={16} style={{color:"#94a3b8",flexShrink:0}}/>
                <input ref={inputRef} value={q} onChange={e=>setQ(e.target.value)} placeholder={searchPlaceholder}
                  style={{flex:1,border:"none",background:"transparent",fontSize:16,outline:"none",color:"#09090b",minWidth:0}}/>
                {q && <button onClick={()=>setQ("")} aria-label="Borrar búsqueda" style={{border:"none",background:"transparent",cursor:"pointer",display:"flex",padding:2}}><X size={14} style={{color:"#94a3b8"}}/></button>}
              </div>
            </div>
            <div style={{flex:1,overflowY:"auto",padding:"14px 16px 28px"}}>
              {!q.trim() && allOption && <div style={{marginBottom:14}}><Item o={allOption} all/></div>}
              {sections.map((sec,i)=>(
                <div key={sec.label||i} style={{marginBottom:18}}>
                  {sec.label && <p style={{fontSize:11,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".06em",margin:"0 2px 8px"}}>{sec.label}</p>}
                  <div style={layout==="grid"?{display:"grid",gridTemplateColumns:`repeat(${wide?3:2}, minmax(0,1fr))`,gap:8}:{display:"flex",flexDirection:"column",gap:6}}>
                    {sec.items.map(o=><Item key={o.value} o={o}/>)}
                  </div>
                </div>
              ))}
              {shown.length===0 && <p style={{textAlign:"center",color:"#94a3b8",fontSize:14,marginTop:40}}>No hay nada con "{q}".</p>}
            </div>
          </div>
        </div>, document.body
      )}
    </>
  );
}

// ── Person Detail Panel ───────────────────────────────────────────────────────
function DetailPanel({ person, rank, voteState, onVote, onClose, onShare, onShareVote, shareBusy }) {
  const rs = rank ? RANK_STYLE[rank] : undefined;
  const credit = usePhotoCredit(person);
  return (
    <div style={{position:"fixed",inset:0,zIndex:150,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.4)",backdropFilter:"blur(6px)",padding:"0 16px"}}
      onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div style={{background:"#fff",width:"100%",maxWidth:420,borderRadius:24,padding:"28px 24px 28px",boxShadow:"0 8px 48px rgba(0,0,0,0.18)",animation:"fu .2s cubic-bezier(.4,0,.2,1)"}}>
        {/* close */}
        <div style={{display:"flex",justifyContent:"flex-end",marginBottom:16}}>
          <button onClick={onClose} style={{padding:8,borderRadius:"50%",border:"none",background:"#f8fafc",cursor:"pointer",display:"flex"}}><X size={16} style={{color:"#94a3b8"}}/></button>
        </div>

        {/* rank badge + avatar */}
        <div style={{display:"flex",alignItems:"center",gap:16,marginBottom:20}}>
          <div style={{position:"relative",flexShrink:0}}>
            <Avatar name={person.name} wiki={person.wiki} lang={person.wikiLang} noWiki={person.noWiki} size={72}/>
            {rs && <div style={{position:"absolute",bottom:-4,right:-4,fontSize:20,lineHeight:1}}>{rs.medal}</div>}
          </div>
          <div style={{flex:1,minWidth:0}}>
            <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
              {rs
                ? <span style={{fontSize:13,fontWeight:800,color:rs.color,background:rs.bg,border:`1px solid ${rs.border}`,borderRadius:6,padding:"2px 8px"}}>#{rank}</span>
                : rank ? <span style={{fontSize:13,fontWeight:700,color:"#94a3b8"}}>#{rank}</span> : null
              }
              <span style={{fontSize:11,color:"#94a3b8"}}>{catIcon(fineCat(person))} {catLabel(fineCat(person))}</span>
            </div>
            <h2 style={{fontSize:22,fontWeight:800,margin:0,letterSpacing:-.5,lineHeight:1.1}}>{person.name}</h2>
            <p style={{fontSize:13,color:"#64748b",margin:"4px 0 0",display:"flex",alignItems:"center",gap:5}}><Flag country={person.country}/> {countryName(person.country)}</p>
          </div>
        </div>

        {/* vote score */}
        <div style={{background:"#f8fafc",borderRadius:16,padding:"16px 20px",marginBottom:16}}>
          <div style={{display:"flex",alignItems:"baseline",justifyContent:"space-between"}}>
            <span style={{fontSize:13,color:"#64748b",fontWeight:500}}>Votos</span>
            <span style={{fontSize:28,fontWeight:800,letterSpacing:-1,color:"#09090b"}}>{fmtFull(person.votes)}</span>
          </div>
        </div>

        {/* big vote buttons — Up first, Down second */}
        <div style={{display:"flex",gap:12}}>
          <button onClick={()=>onVote(person.id,"up")} aria-label="Votar hacia arriba"
            style={{flex:1,padding:"14px 0",borderRadius:16,border:`2px solid ${voteState==="up"?"#16a34a":"#e2e8f0"}`,background:voteState==="up"?"#f0fdf4":"#fff",color:voteState==="up"?"#16a34a":"#94a3b8",fontWeight:700,fontSize:15,cursor:"pointer",transition:"all .15s",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
            <ChevronUp size={26} strokeWidth={2.6}/>
          </button>
          <button onClick={()=>onVote(person.id,"down")} aria-label="Votar hacia abajo"
            style={{flex:1,padding:"14px 0",borderRadius:16,border:`2px solid ${voteState==="down"?"#dc2626":"#e2e8f0"}`,background:voteState==="down"?"#fef2f2":"#fff",color:voteState==="down"?"#dc2626":"#94a3b8",fontWeight:700,fontSize:15,cursor:"pointer",transition:"all .15s",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
            <ChevronDown size={26} strokeWidth={2.6}/>
          </button>
        </div>
        {voteState && (
          <button onClick={()=>onShareVote(person,voteState)} disabled={shareBusy}
            style={{marginTop:12,width:"100%",padding:"12px 0",borderRadius:16,border:"none",background:voteState==="up"?"#16a34a":"#dc2626",color:"#fff",fontWeight:700,fontSize:14,cursor:shareBusy?"wait":"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
            <Share2 size={16}/> {shareBusy ? "Creando imagen…" : <>Comparte tu voto {voteState==="up"?<ChevronUp size={18} strokeWidth={3}/>:<ChevronDown size={18} strokeWidth={3}/>}</>}
          </button>
        )}
        <p style={{textAlign:"center",fontSize:12,color:"#94a3b8",margin:"14px 0 0"}}>Un voto por persona. Puedes cambiarlo cuando quieras.{" "}
          <button onClick={onShare} style={{border:"none",background:"none",color:"#2563eb",fontWeight:600,fontSize:12,cursor:"pointer",padding:0}}>Copiar enlace</button>
        </p>
        {credit && <p style={{textAlign:"center",fontSize:10,color:"#cbd5e1",margin:"10px 0 0"}}>Foto: <a href={credit.href} target="_blank" rel="noopener noreferrer" style={{color:"#cbd5e1"}}>{credit.text}</a></p>}
      </div>
    </div>
  );
}

// ── Row ───────────────────────────────────────────────────────────────────────
const ROW_H   = 116;
const OVERSCAN = 8;

function Row({ person, rank, voteState, pulse, onVote, highlighted, onTap }) {
  const rs = person.votes>0 && !person.tied ? RANK_STYLE[rank] : undefined; // sin votos o empatado: sin medalla

  return (
    <li
      onClick={onTap}
      style={{height:ROW_H,display:"flex",alignItems:"center",padding:"0 16px 0 16px",
        borderBottom:"1px solid #f1f5f9",
        borderTop: rank > 1 && rank % 10 === 1 ? "2px solid #f1f5f9" : "none",
        background: highlighted ? (rs===RANK_STYLE[1]?"#fffbeb":"#eff6ff") : rs===RANK_STYLE[1] ? "#fffdf0" : "#fff",
        transition:"background .2s",cursor:"pointer",boxSizing:"border-box",listStyle:"none"}}>

      {/* rank — always readable */}
      <div style={{width:44,flexShrink:0,textAlign:"center"}}>
        {rs ? (
          <div style={{fontSize:20,lineHeight:1}}>{rs.medal}</div>
        ) : (
          <span style={{fontSize:15,fontWeight:700,color:"#94a3b8",fontVariantNumeric:"tabular-nums"}}>{padRank(rank)}</span>
        )}
      </div>

      {/* avatar */}
      <div style={{marginRight:14,flexShrink:0}}>
        <Avatar name={person.name} wiki={person.wiki} lang={person.wikiLang} noWiki={person.noWiki} size={56}/>
      </div>

      {/* info */}
      <div style={{flex:1,minWidth:0,paddingRight:8}}>
        <p style={{fontSize:13,fontWeight:700,color:"#09090b",margin:0,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",lineHeight:1.25}}>{person.name}</p>
        <p style={{fontSize:11,fontWeight:500,color:"#6b7280",margin:"5px 0 0",display:"flex",alignItems:"center",gap:5,lineHeight:1}}>
          <span>{catIcon(fineCat(person))} {catLabel(fineCat(person))}</span>
          <span style={{opacity:.35}}>·</span>
          <span style={{display:"flex",alignItems:"center",gap:3}}><Flag country={person.country}/> {countryName(person.country)}</span>
        </p>
      </div>

      {/* vote */}
      <div style={{display:"flex",flexDirection:"column",alignItems:"center",flexShrink:0,minWidth:52,gap:6}}>
        <button
          onClick={e=>{e.stopPropagation();onVote(person.id,"up");}}
          style={{width:30,height:30,borderRadius:10,border:`1.5px solid ${voteState==="up"?"#16a34a":"#e2e8f0"}`,background:voteState==="up"?"#f0fdf4":"transparent",color:voteState==="up"?"#16a34a":"#cbd5e1",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",transition:"all .15s",transform:pulse?"scale(1.2)":"scale(1)"}}>
          <ChevronUp size={14}/>
        </button>
        <span style={{fontSize:13,fontWeight:800,fontVariantNumeric:"tabular-nums",letterSpacing:-.3,color:voteState==="up"?"#16a34a":voteState==="down"?"#dc2626":"#111827",lineHeight:1}}>
          {fmtFull(person.votes)}
        </span>
        <button
          onClick={e=>{e.stopPropagation();onVote(person.id,"down");}}
          style={{width:30,height:30,borderRadius:10,border:`1.5px solid ${voteState==="down"?"#dc2626":"#e2e8f0"}`,background:voteState==="down"?"#fef2f2":"transparent",color:voteState==="down"?"#dc2626":"#cbd5e1",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",transition:"all .15s"}}>
          <ChevronDown size={14}/>
        </button>
      </div>
    </li>
  );
}



const COUNTRIES = Object.keys(COUNTRY_ES).sort((a,b)=>countryName(a).localeCompare(countryName(b),"es"));

function AdminPanel({ people, pending, onClose, onAdd, onDelete, onReject }) {
  const [tab, setTab]       = useState("people"); // "people" | "add" | "pending"
  const [name, setName]     = useState("");
  const [cat, setCat]       = useState("futbol");
  const [country, setCountry] = useState("Spain");
  const [msg, setMsg]       = useState("");
  const [search, setSearch] = useState("");

  const add = () => {
    if (!name.trim()) return;
    const c = titleCase(name);
    onAdd(c, cat, country);
    setName(""); setMsg(`"${c}" añadido ✓`);
    setTimeout(()=>setMsg(""), 2500);
  };

  const approve = p => { onAdd(p.name, fineCat({category:p.category,tags:[]}), p.country||"Spain"); onReject(p.id); };

  const filteredPeople = people
    .filter(p => !search.trim() || p.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b) => b.votes - a.votes);

  const tabStyle = active => ({
    padding:"7px 16px", borderRadius:999, fontSize:12, fontWeight:600,
    border:"none", cursor:"pointer", transition:"all .15s",
    background: active ? "#09090b" : "transparent",
    color: active ? "#fff" : "#94a3b8",
  });

  return (
    <div style={{position:"fixed",inset:0,zIndex:200,background:"#fff",display:"flex",flexDirection:"column"}}>
      {/* header */}
      <div style={{padding:"20px 20px 0",borderBottom:"1px solid #f1f5f9",flexShrink:0}}>
        <div style={{maxWidth:560,margin:"0 auto"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16}}>
            <div style={{display:"flex",alignItems:"center",gap:8}}>
              <Shield size={16} style={{color:"#2563eb"}}/>
              <h1 style={{fontSize:18,fontWeight:700,margin:0}}>Admin</h1>
            </div>
            <button onClick={onClose} style={{padding:8,borderRadius:"50%",border:"none",background:"transparent",cursor:"pointer"}}>
              <X size={18} style={{color:"#94a3b8"}}/>
            </button>
          </div>
          {/* tabs */}
          <div style={{display:"flex",gap:4,paddingBottom:16}}>
            <button style={tabStyle(tab==="people")} onClick={()=>setTab("people")}>
              Ranking ({people.length})
            </button>
            <button style={tabStyle(tab==="add")} onClick={()=>setTab("add")}>
              + Añadir
            </button>
            <button style={tabStyle(tab==="pending")} onClick={()=>setTab("pending")}>
              Pendientes {pending.length>0&&<span style={{background:"#2563eb",color:"#fff",borderRadius:999,padding:"1px 5px",fontSize:10,marginLeft:4}}>{pending.length}</span>}
            </button>
          </div>
        </div>
      </div>

      {/* content */}
      <div style={{flex:1,overflowY:"auto"}}>
        <div style={{maxWidth:560,margin:"0 auto",padding:"20px"}}>

          {/* ── TAB: PEOPLE ── */}
          {tab==="people" && (
            <>
              <input
                placeholder="Buscar persona..."
                value={search} onChange={e=>setSearch(e.target.value)}
                style={{width:"100%",border:"1px solid #e2e8f0",borderRadius:12,padding:"9px 14px",fontSize:13,outline:"none",marginBottom:16,boxSizing:"border-box",background:"#f8fafc"}}
              />
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                {filteredPeople.map((p,i)=>(
                  <div key={p.id} style={{display:"flex",alignItems:"center",gap:12,background:"#f8fafc",borderRadius:14,padding:"10px 14px"}}>
                    <span style={{fontSize:12,fontWeight:700,color:"#94a3b8",width:24,flexShrink:0}}>#{i+1}</span>
                    <div style={{flex:1,minWidth:0}}>
                      <p style={{fontWeight:600,fontSize:13,margin:0,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{p.name}</p>
                      <p style={{fontSize:11,color:"#94a3b8",margin:"2px 0 0"}}>{catIcon(fineCat(p))} {catLabel(fineCat(p))} · <Flag country={p.country} size={11}/> {countryName(p.country)}</p>
                    </div>
                    <span style={{fontSize:12,fontWeight:700,color:"#64748b",flexShrink:0}}>{fmtFull(p.votes)}</span>
                    <button
                      onClick={()=>{ if(window.confirm(`¿Eliminar a "${p.name}"?`)) onDelete(p.id); }}
                      style={{padding:"5px 10px",borderRadius:8,border:"1px solid #fecaca",background:"#fef2f2",color:"#dc2626",fontSize:11,fontWeight:700,cursor:"pointer",flexShrink:0,display:"flex",alignItems:"center",gap:3}}>
                      <Trash2 size={11}/>
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* ── TAB: ADD ── */}
          {tab==="add" && (
            <div style={{display:"flex",flexDirection:"column",gap:14}}>
              <div>
                <label style={{fontSize:11,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".5px",display:"block",marginBottom:6}}>Nombre</label>
                <input
                  autoFocus value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>e.key==="Enter"&&add()}
                  placeholder="Nombre completo"
                  style={{width:"100%",border:"1px solid #e2e8f0",borderRadius:12,padding:"10px 14px",fontSize:14,outline:"none",background:"#f8fafc",boxSizing:"border-box"}}
                />
              </div>
              <div>
                <label style={{fontSize:11,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".5px",display:"block",marginBottom:6}}>Categoría</label>
                <select value={cat} onChange={e=>setCat(e.target.value)}
                  style={{width:"100%",border:"1px solid #e2e8f0",borderRadius:12,padding:"10px 14px",fontSize:13,outline:"none",background:"#f8fafc",boxSizing:"border-box"}}>
                  {CATEGORIES.map(c=><option key={c.slug} value={c.slug}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label style={{fontSize:11,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:".5px",display:"block",marginBottom:6}}>País</label>
                <select value={country} onChange={e=>setCountry(e.target.value)}
                  style={{width:"100%",border:"1px solid #e2e8f0",borderRadius:12,padding:"10px 14px",fontSize:13,outline:"none",background:"#f8fafc",boxSizing:"border-box"}}>
                  {COUNTRIES.map(c=><option key={c} value={c}>{countryName(c)}</option>)}
                </select>
              </div>
              <button onClick={add} disabled={!name.trim()}
                style={{padding:"13px 0",borderRadius:12,border:"none",background:name.trim()?"#2563eb":"#e2e8f0",color:name.trim()?"#fff":"#94a3b8",fontSize:14,fontWeight:700,cursor:name.trim()?"pointer":"not-allowed",transition:"all .15s"}}>
                Añadir al ranking
              </button>
              {msg && <p style={{textAlign:"center",fontSize:13,color:"#16a34a",fontWeight:600,margin:0}}>{msg}</p>}
            </div>
          )}

          {/* ── TAB: PENDING ── */}
          {tab==="pending" && (
            pending.length===0
              ? <div style={{textAlign:"center",padding:"48px 0",color:"#cbd5e1"}}>
                  <CheckCircle2 size={36} style={{margin:"0 auto 10px"}}/>
                  <p style={{fontSize:13}}>Sin sugerencias pendientes</p>
                </div>
              : <div style={{display:"flex",flexDirection:"column",gap:8}}>
                  {pending.map(p=>(
                    <div key={p.id} style={{display:"flex",alignItems:"center",gap:10,background:"#f8fafc",borderRadius:14,padding:"12px 16px"}}>
                      <div style={{flex:1,minWidth:0}}>
                        <p style={{fontWeight:700,fontSize:13,margin:0}}>{p.name}</p>
                        <p style={{fontSize:11,color:"#94a3b8",margin:"2px 0 0"}}>{catIcon(fineCat(p))} {catLabel(fineCat(p))} · <Flag country={p.country} size={11}/> {countryName(p.country)}</p>
                      </div>
                      <button onClick={()=>approve(p)} style={{display:"flex",alignItems:"center",gap:4,background:"#f0fdf4",color:"#15803d",border:"1px solid #bbf7d0",borderRadius:10,padding:"6px 12px",fontSize:12,fontWeight:700,cursor:"pointer"}}>
                        <Check size={12}/>Aprobar
                      </button>
                      <button onClick={()=>onReject(p.id)} style={{display:"flex",alignItems:"center",gap:4,background:"#fef2f2",color:"#dc2626",border:"1px solid #fecaca",borderRadius:10,padding:"6px 12px",fontSize:12,fontWeight:700,cursor:"pointer"}}>
                        <Trash2 size={12}/>Rechazar
                      </button>
                    </div>
                  ))}
                </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [counts,        setCounts]        = useState({});   // marcador público: stats/votes
  const [extra,         setExtra]         = useState([]);   // personas añadidas desde el panel
  const [hidden,        setHidden]        = useState({});   // personas ocultadas desde el panel
  const [user,          setUser]          = useState(null);
  const [isAdmin,       setIsAdmin]       = useState(false);
  const [pending,       setPending]       = useState([]);
  const [loginOpen,     setLoginOpen]     = useState(false); // false | "limit" | "suggest"
  const [myCount,       setMyCount]       = useState(0);     // personas votadas por esta sesión
  const [toast,         setToast]         = useState("");
  // Una persona añadida desde el panel que ya está en la base (mismo id o mismo nombre) no se repite
  const people = useMemo(()=>{
    const baseIds = new Set(BASE_PEOPLE.map(p=>p.id)), baseNames = new Set(BASE_PEOPLE.map(p=>slugify(p.name)));
    const ex = extra.filter(p=>!baseIds.has(p.id) && !baseNames.has(slugify(p.name||"")));
    return withVotes([...BASE_PEOPLE, ...ex].filter(p=>!hidden[p.id]), SEED_VOTES, counts);
  }, [extra, hidden, counts]);
  const vkey = id => id;
  const initialFilters = useMemo(()=>filtersFromPath(typeof window!=="undefined"?window.location.pathname:"/", [...new Set(PEOPLE_DATA.map(p=>p.country))]),[]);
  const [votes,         setVotes]         = useState({});
  const [pulse,         setPulse]         = useState({});
  const [filterCat,     setFilterCat]     = useState(initialFilters.cat);
  const [filterCountry, setFilterCountry] = useState(initialFilters.country);
  const [sortOrder,     setSortOrder]     = useState("most_voted");
  const [isSearch,      setIsSearch]      = useState(false);
  const [searchQ,       setSearchQ]       = useState("");
  const [hlId,          setHlId]          = useState(null);
  const [suggest,       setSuggest]       = useState(false);
  const [sugName,       setSugName]       = useState("");
  const [sugCat,        setSugCat]        = useState("otros");
  const [dupWarn,       setDupWarn]       = useState(null);
  const [sugDone,       setSugDone]       = useState(false);
  const [detailPerson,  setDetailPerson]  = useState(null);
  const [adminOpen,     setAdminOpen]     = useState(false);
  const [infoOpen,      setInfoOpen]      = useState(false);
  const [donateOpen,    setDonateOpen]    = useState(false);
  const [myVotesOpen,   setMyVotesOpen]   = useState(false);
  const [myVotesTab,    setMyVotesTab]    = useState("up");
  const [myVotesSnap,   setMyVotesSnap]   = useState({}); // votos al abrir: las filas no saltan de pestaña mientras cambias
  const [shareImg,      setShareImg]      = useState(null); // { url, blob, person, dir } imagen del voto para compartir
  const [shareBusy,     setShareBusy]     = useState(false);
  const [justVoted,     setJustVoted]     = useState(null); // { id, dir } para el aviso "Comparte tu voto"
  const justVotedTimer = useRef(null);
  const [scrollTop,     setScrollTop]     = useState(0);
  const [showUp,        setShowUp]        = useState(false);
  const [navHidden,     setNavHidden]     = useState(false);
  const anyPickerOpen = useRef(false);
  const listRef       = useRef(null);
  const searchRef     = useRef(null);
  const lastScrollY   = useRef(0);
  const hideTimer     = useRef(null);

  const HEADER_H   = 166;
  const containerH = typeof window !== "undefined" ? window.innerHeight - HEADER_H : 500;

  const catOptions = useMemo(()=>{
    const inCountry = filterCountry===ALL ? people : people.filter(p=>p.country===filterCountry);
    const n = {}; inCountry.forEach(p=>{ const c=fineCat(p); n[c]=(n[c]||0)+1; });
    const opts = CATEGORIES.filter(c=>n[c.slug]).map(c=>({ value:c.slug, label:c.label, icon:c.icon, count:n[c.slug] }));
    return byPriority(opts, CATEGORY_PRIORITY, o=>o.value, o=>o.count);
  },[people,filterCountry]);
  const countryOptions = useMemo(()=>{
    const inCat = filterCat===ALL ? people : people.filter(p=>fineCat(p)===filterCat);
    const n = {}; inCat.forEach(p=>{ if(p.country && p.country!=="—") n[p.country]=(n[p.country]||0)+1; });
    const opts = Object.entries(n).map(([c,count])=>({ value:c, label:countryName(c), icon:<Flag country={c} size={18}/>, count }));
    return byPriority(opts, COUNTRY_PRIORITY, o=>o.value, o=>o.count);
  },[people,filterCat]);
  const allCats      = useMemo(()=>{ const used=new Set(people.map(fineCat)); return [ALL,...CATEGORIES.map(c=>c.slug).filter(s=>used.has(s))]; },[people]);
  const allCountries = useMemo(()=>[ALL,...[...new Set(people.map(p=>p.country).filter(Boolean))].sort((a,b)=>countryName(a).localeCompare(countryName(b),"es"))],[people]);

  const ranked = useMemo(()=>rankPeople(people,{cat:filterCat,country:filterCountry,order:sortOrder}),[people,filterCat,filterCountry,sortOrder]);

  // Cada combinación de filtros tiene su dirección: /futbol, /futbol/espana, /todos/espana
  useEffect(()=>{
    if (window.location.pathname.startsWith("/p/")) return;
    const path = pathForFilters({cat:filterCat,country:filterCountry});
    if (window.location.pathname !== path) window.history.replaceState(null,"",path);
  },[filterCat,filterCountry]);

  const searchRes = useMemo(()=>{
    if(!searchQ.trim()) return [];
    const q = searchQ.toLowerCase();
    // search globally across ALL people, not just current filter
    return [...people]
      .sort((a,b)=>b.votes-a.votes)
      .filter(p=>p.name.toLowerCase().includes(q))
      .slice(0,6);
  },[searchQ,people]);

  const scrollToItem = useCallback(id=>{
    const idx=ranked.findIndex(p=>p.id===id);
    if(idx<0||!listRef.current) return;
    listRef.current.scrollTo({top:Math.max(0,HEADER_H+idx*ROW_H-containerH/2+ROW_H/2),behavior:"smooth"});
    setHlId(id); setTimeout(()=>setHlId(null),2000);
  },[ranked,containerH]);

  const scrollRef = useRef(()=>{}); scrollRef.current = scrollToItem;

  // ── Firebase: marcador, personas extra, ocultas, sesión ─────────────────
  const votesRef = useRef({}); votesRef.current = votes;
  const userRef  = useRef(null); userRef.current = user;
  const myCountRef = useRef(0); myCountRef.current = myCount;
  const inFlight = useRef({});
  const pendingVote = useRef(null);
  const toastTimer = useRef(null);
  const showToast = useCallback(msg=>{ setToast(msg); clearTimeout(toastTimer.current); toastTimer.current=setTimeout(()=>setToast(""),3200); },[]);

  // ── Compartir un voto: imagen vertical con la flecha verde (arriba) o roja (abajo) ──
  const openShareVote = useCallback(async(person, dir)=>{
    if(shareBusy || !person || !dir) return;
    setShareBusy(true); setJustVoted(null);
    try {
      const host = window.location.host.replace(/^www\./,"");
      const inCat = rankPeople(people,{cat:fineCat(person)});
      const pos = inCat.findIndex(p=>p.id===person.id)+1;
      const rank = pos ? { pos, total: inCat.length } : null;
      const [photoUrl, credit] = await Promise.all([photoUrlFor(person).catch(()=>null), photoCreditFor(person).catch(()=>null)]);
      let blob;
      try { blob = await makeVoteImage({person, dir, rank, photoUrl, credit, host}); }
      catch { blob = await makeVoteImage({person, dir, rank, photoUrl:null, credit:null, host}); } // si la foto no deja exportar, sin foto
      if(!blob) throw new Error("sin imagen");
      setShareImg(prev=>{ if(prev) URL.revokeObjectURL(prev.url); return { blob, url: URL.createObjectURL(blob), person, dir }; });
    } catch { showToast("No se pudo crear la imagen."); }
    finally { setShareBusy(false); }
  },[people,shareBusy,showToast]);
  const shareVote = useCallback(async()=>{
    if(!shareImg) return;
    const { person, dir } = shareImg;
    const file = new File([shareImg.blob], `voto-${person.id}-peoplepick.png`, { type:"image/png" });
    const text = `${dir==="up"?"⬆️":"⬇️"} ${person.name} · PeoplePick. ¿Y tú?`;
    const url = `${window.location.origin}/p/${person.id}`;
    if(navigator.canShare?.({files:[file]})){ try { await navigator.share({files:[file], text:`${text} ${url}`}); } catch {} return; }
    const a=document.createElement("a"); a.href=shareImg.url; a.download=file.name; a.click();
  },[shareImg]);

  useEffect(()=>{
    if(!firebaseReady) return;
    const offs = [
      onSnapshot(doc(db,"stats","votes"), d=>setCounts(d.data()?.counts||{}), ()=>{}),
      onSnapshot(collection(db,"extraPeople"), q=>setExtra(q.docs.map(d=>({id:d.id, votes:0, noWiki:false, ...d.data()}))), ()=>{}),
      onSnapshot(doc(db,"config","people"), d=>setHidden(d.data()?.hidden||{}), ()=>{}),
      onAuthStateChanged(auth, u=>setUser(u)),
    ];
    return ()=>offs.forEach(f=>f());
  },[]);

  // Al entrar con Google: guardar el correo una sola vez (solo lo ven los admins en /metricas)
  useEffect(()=>{
    if(!firebaseReady || !user || user.isAnonymous || !user.email) return;
    const ref = doc(db,"accounts",user.uid);
    getDoc(ref).then(d=>{ if(!d.exists()) return setDoc(ref,{ email:user.email, at:serverTimestamp() }); }).catch(()=>{});
  },[user?.uid, user?.isAnonymous]);

  // Al entrar: cargar mis votos y si soy admin
  useEffect(()=>{
    if(!firebaseReady) return;
    if(!user){ setVotes({}); setIsAdmin(false); setMyCount(0); return; }
    let dead=false;
    getDocs(query(collection(db,"votes"), where("uid","==",user.uid))).then(q=>{
      if(dead) return;
      const mine={}; q.docs.forEach(d=>{ const v=d.data(); mine[v.personId]= v.value===1?"up":"down"; });
      setVotes(mine); votesRef.current=mine;
      if(pendingVote.current){ const {id,dir}=pendingVote.current; pendingVote.current=null; voteRef.current(id,dir); }
    }).catch(()=>{});
    getDoc(doc(db,"admins",user.uid)).then(d=>!dead&&setIsAdmin(d.exists())).catch(()=>{});
    const offCount = onSnapshot(doc(db,"users",user.uid), d=>!dead&&setMyCount(d.data()?.n||0), ()=>{});
    return ()=>{dead=true; offCount();};
  },[user]);

  useEffect(()=>{
    if(!isAdmin) { setPending([]); return; }
    return onSnapshot(collection(db,"pending"), q=>setPending(q.docs.map(d=>({id:d.id,...d.data()}))), ()=>{});
  },[isAdmin]);

  // Entrar con Google. Si ya votaba sin cuenta, se vincula esa misma sesión y conserva sus votos.
  const login = useCallback(async()=>{
    try {
      const cur = auth.currentUser;
      if (cur?.isAnonymous) {
        try { await linkWithPopup(cur, googleProvider); await cur.getIdToken(true); setUser({...cur}); }
        catch(e){
          if (e?.code !== "auth/credential-already-in-use") throw e;
          // Esa cuenta de Google ya existía: se entra con ella (los votos anónimos se quedan en el marcador)
          await signInWithCredential(auth, GoogleAuthProvider.credentialFromError(e));
        }
      } else {
        await signInWithPopup(auth, googleProvider);
      }
      setLoginOpen(false);
      if (pendingVote.current && auth.currentUser && !auth.currentUser.isAnonymous && userRef.current?.uid === auth.currentUser.uid) {
        const {id,dir}=pendingVote.current; pendingVote.current=null; setTimeout(()=>voteRef.current(id,dir),0);
      }
    }
    catch(e){ if(e?.code!=="auth/popup-closed-by-user" && e?.code!=="auth/cancelled-popup-request") showToast("No se pudo iniciar sesión. Inténtalo de nuevo."); }
  },[showToast]);

  // Un voto por cuenta y persona. La misma flecha quita el voto; la otra lo cambia.
  const handleVote = useCallback(async (id,dir)=>{
    if(!firebaseReady){ showToast("La votación todavía no está conectada."); return; }
    if(inFlight.current[id]) return;
    let u = auth.currentUser;
    if(!u){
      try { inFlight.current[id]=true; u = (await signInAnonymously(auth)).user; userRef.current = u; setUser(u); }
      catch(e){ showToast("No se pudo votar. Inténtalo de nuevo."); return; }
      finally { inFlight.current[id]=false; }
    }
    const uid=u.uid;
    const curDir=votesRef.current[id]||null;
    const cur=curDir?VALUE[curDir]:0;
    const nxt=nextValue(cur,dir);
    // Sin cuenta: hasta ANON_LIMIT personas. Cambiar o quitar un voto no gasta.
    if(u.isAnonymous && cur===0 && myCountRef.current>=ANON_LIMIT){ pendingVote.current={id,dir}; setLoginOpen("limit"); return; }
    const nxtDir= nxt===1?"up":nxt===-1?"down":null;
    inFlight.current[id]=true;
    setVotes(v=>{ const n={...v}; if(nxtDir) n[id]=nxtDir; else delete n[id]; votesRef.current=n; return n; });
    setPulse(prev=>({...prev,[id]:true}));
    setTimeout(()=>setPulse(prev=>({...prev,[id]:false})),350);
    if(cur===0 && nxt!==0) { myCountRef.current+=1; setMyCount(c=>c+1); }
    try {
      await applyVote(db,uid,id,cur,nxt);
      clearTimeout(justVotedTimer.current);
      if(nxtDir){ setJustVoted({id,dir:nxtDir}); justVotedTimer.current=setTimeout(()=>setJustVoted(null),7000); }
      else setJustVoted(null);
    }
    catch(e){
      setVotes(v=>{ const n={...v}; if(curDir) n[id]=curDir; else delete n[id]; votesRef.current=n; return n; });
      if(cur===0 && nxt!==0) { myCountRef.current-=1; setMyCount(c=>Math.max(0,c-1)); }
      showToast("No se pudo guardar el voto. Inténtalo de nuevo.");
    }
    finally { inFlight.current[id]=false; }
  },[showToast]);
  const voteRef = useRef(handleVote); voteRef.current = handleVote;

  const handleSuggest = useCallback(()=>{
    if(!sugName.trim()) return;
    const clean=titleCase(sugName);
    const dupe=people.find(p=>sim(p.name,clean)>0.75);
    if(dupe){setDupWarn(dupe.name);return;}
    if(!firebaseReady){ showToast("Las sugerencias todavía no están conectadas."); return; }
    (auth.currentUser ? Promise.resolve(auth.currentUser) : signInAnonymously(auth).then(r=>r.user))
      .then(u=>addDoc(collection(db,"pending"),{name:clean,category:sugCat,uid:u.uid,at:serverTimestamp()}))
      .catch(()=>showToast("No se pudo enviar la sugerencia."));
    setSugDone(true);
    setTimeout(()=>{setSuggest(false);setSugDone(false);setSugName("");setDupWarn(null);},2000);
  },[sugName,sugCat,people,showToast]);

  // Panel admin: escribe en Firestore (las reglas solo lo permiten a cuentas en /admins)
  const handleAdd = useCallback((name,cat,country)=>{
    const id=slugify(name); if(!id) return;
    if(hidden[id]) setDoc(doc(db,"config","people"),{hidden:{[id]:false}},{merge:true}).catch(()=>{});
    if(BASE_PEOPLE.some(p=>p.id===id)) return;
    setDoc(doc(db,"extraPeople",id),{name,category:broadFor(cat),cat,country:country||"—",sub:"",tags:[],at:serverTimestamp()})
      .catch(()=>showToast("No se pudo añadir."));
  },[hidden,showToast]);

  const handleDelete = useCallback((id)=>{
    setDoc(doc(db,"config","people"),{hidden:{[id]:true}},{merge:true}).catch(()=>showToast("No se pudo ocultar."));
  },[showToast]);

  const handleReject = useCallback((id)=>{ deleteDoc(doc(db,"pending",id)).catch(()=>{}); },[]);

  // ── Ficha enlazable: /p/{id} abre la persona destacada con su voto a mano ──
  const openedFromUrl = useRef(false);
  useEffect(()=>{
    if(openedFromUrl.current) return;
    const m = window.location.pathname.match(PERSON_PATH);
    if(!m){ openedFromUrl.current=true; return; }
    const p = ranked.find(x=>x.id===m[1]);
    if(!p){ if(!firebaseReady || Object.keys(counts).length) { openedFromUrl.current=true; window.history.replaceState(null,"",pathForFilters({cat:filterCat,country:filterCountry})); } return; }
    openedFromUrl.current=true;
    setTimeout(()=>{ scrollToItem(p.id); setDetailPerson({...p}); },300);
  },[ranked,counts,scrollToItem]);
  const openPerson = useCallback(p=>{ setDetailPerson(p); window.history.replaceState(null,"",`/p/${p.id}`); },[]);
  const closePerson = useCallback(()=>{ setDetailPerson(null); window.history.replaceState(null,"",pathForFilters({cat:filterCat,country:filterCountry})); },[filterCat,filterCountry]);

  const handleScroll = useCallback(e=>{
    const y=e.currentTarget.scrollTop;
    const prev=lastScrollY.current;
    lastScrollY.current=y;
    setScrollTop(y);
    setShowUp(y>200);
    clearTimeout(hideTimer.current);
    if(anyPickerOpen.current) return;
    if(y<60){setNavHidden(false);return;}
    if(y>prev){
      hideTimer.current=setTimeout(()=>setNavHidden(true),1200);
    } else {
      setNavHidden(false);
      hideTimer.current=setTimeout(()=>setNavHidden(true),2500);
    }
  },[]);

  const totalH     = ranked.length * ROW_H;
  const visibleTop = Math.max(0, scrollTop - HEADER_H);
  const startIdx   = Math.max(0, Math.floor(visibleTop / ROW_H) - OVERSCAN);
  const endIdx     = Math.min(ranked.length - 1, Math.ceil((visibleTop + containerH) / ROW_H) + OVERSCAN);

  const glass = {background:"rgba(255,255,255,0.88)",backdropFilter:"blur(20px)",WebkitBackdropFilter:"blur(20px)"};

  return (
    <div style={{height:"100vh",overflow:"hidden",fontFamily:"Inter,system-ui,sans-serif",background:"#fff",color:"#09090b"}}>
      <style>{`
        @keyframes fu{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}.fu{animation:fu .15s ease}
        @keyframes slideUp{from{transform:translateY(100%)}to{transform:translateY(0)}}
        button:focus{outline:none}
        li:hover{background:#fafafa}
      `}</style>

      {/* ── FIXED HEADER ── */}
      <div style={{position:"fixed",top:0,left:0,right:0,zIndex:100,...glass,borderBottom:"1px solid rgba(226,232,240,0.8)",transition:"transform .35s cubic-bezier(.4,0,.2,1)",transform:navHidden?"translateY(-100%)":"translateY(0)"}}>

        {/* NAV PILL */}
        <div style={{maxWidth:672,margin:"0 auto",padding:"14px 16px 8px"}}>
          <div style={{border:"1px solid rgba(226,232,240,0.9)",borderRadius:999,padding:"0 22px",height:58,display:"flex",alignItems:"center",justifyContent:"space-between",background:"rgba(255,255,255,0.7)",boxShadow:"0 2px 16px rgba(0,0,0,0.06)"}}>
            {!isSearch ? (
              <>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <div style={{width:10,height:10,borderRadius:"50%",background:"#2563eb",flexShrink:0}}/>
                  <span style={{fontSize:16,fontWeight:700,letterSpacing:-.4}}>PeoplePick</span>
                </div>
                <div style={{display:"flex",alignItems:"center",gap:2}}>
                  <button onClick={()=>{setIsSearch(true);setTimeout(()=>searchRef.current?.focus(),80);}} style={{padding:9,borderRadius:"50%",border:"none",background:"transparent",cursor:"pointer",color:"#64748b",display:"flex"}}><Search size={16}/></button>
                  {Object.keys(votes).length>0 && (
                    <button onClick={()=>{setMyVotesSnap({...votes});setMyVotesOpen(true);}} aria-label="Mis votos" title="Mis votos"
                      style={{position:"relative",padding:9,borderRadius:"50%",border:"none",background:"transparent",cursor:"pointer",color:"#64748b",display:"flex"}}>
                      <ListChecks size={17}/>
                      <span style={{position:"absolute",top:3,right:1,minWidth:16,height:16,padding:"0 4px",borderRadius:999,background:"#2563eb",color:"#fff",fontSize:10,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center"}}>{Object.keys(votes).length}</span>
                    </button>
                  )}
                  <button onClick={()=>setSuggest(true)} style={{padding:9,borderRadius:"50%",border:"none",background:"transparent",cursor:"pointer",color:"#09090b",display:"flex"}}><Plus size={18}/></button>
                </div>
              </>
            ):(
              <div style={{display:"flex",alignItems:"center",width:"100%",gap:10}}>
                <div style={{width:10,height:10,borderRadius:"50%",background:"#2563eb",flexShrink:0}}/>
                <input ref={searchRef} type="text" placeholder="Buscar persona…" value={searchQ} onChange={e=>setSearchQ(e.target.value)}
                  style={{flex:1,fontSize:15,fontWeight:500,border:"none",outline:"none",background:"transparent",color:"#09090b"}}/>
                <button onClick={()=>{setIsSearch(false);setSearchQ("");}} style={{padding:9,borderRadius:"50%",border:"none",background:"transparent",cursor:"pointer",color:"#94a3b8",display:"flex"}}><X size={16}/></button>
              </div>
            )}
          </div>

          {/* search dropdown */}
          {isSearch && searchQ.trim() && (
            <div className="fu" style={{marginTop:6,background:"#fff",border:"1px solid #e2e8f0",borderRadius:16,overflow:"hidden",boxShadow:"0 8px 32px rgba(0,0,0,0.1)"}}>
              {searchRes.length>0 ? searchRes.map(p=>(
                <button key={p.id} onClick={()=>{setIsSearch(false);setSearchQ("");if(filterCat!==ALL||filterCountry!==ALL){setFilterCat(ALL);setFilterCountry(ALL);setTimeout(()=>scrollRef.current(p.id),80);}else scrollToItem(p.id);}}
                  style={{width:"100%",textAlign:"left",padding:"12px 18px",border:"none",borderBottom:"1px solid #f8fafc",background:"transparent",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                  <span style={{fontWeight:600,fontSize:14}}>{p.name}</span>
                  <span style={{fontSize:12,fontWeight:700,color:"#2563eb"}}>Ver →</span>
                </button>
              )):(
                <div style={{padding:"16px 20px",textAlign:"center"}}>
                  <p style={{color:"#94a3b8",fontSize:13,marginBottom:8}}>No encontrado</p>
                  <button onClick={()=>{setSugName(searchQ);setIsSearch(false);setSearchQ("");setSuggest(true);}} style={{color:"#2563eb",fontWeight:700,fontSize:13,border:"none",background:"transparent",cursor:"pointer"}}>+ Sugerir "{searchQ}"</button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* FILTROS: una sola lista general (sin pestañas de eventos) */}
        <div style={{maxWidth:672,margin:"0 auto",padding:"4px 16px 8px",display:"flex",alignItems:"center",gap:8,minHeight:34}}>
          <>
          <button onClick={()=>setSortOrder(o=>o==="most_voted"?"least_voted":"most_voted")}
            style={{padding:"4px 6px",borderRadius:"50%",border:"1px solid #e2e8f0",background:"transparent",cursor:"pointer",color:"#94a3b8",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",transition:"all .15s"}}>
            <ArrowUpDown size={12}/>
          </button>
          <FilterPicker label="Categoría" title="Categorías" searchPlaceholder="Buscar categoría…"
            value={filterCat} isActive={filterCat!==ALL} activeIcon={<span>{catIcon(filterCat)}</span>} activeLabel={catLabel(filterCat)}
            options={catOptions} layout="grid"
            allOption={{label:"Todas las categorías",icon:"🏷",count:catOptions.reduce((t,o)=>t+o.count,0)}}
            onSelect={setFilterCat} onClear={()=>setFilterCat(ALL)}
            onOpenChange={v=>{anyPickerOpen.current=v;if(v){setNavHidden(false);clearTimeout(hideTimer.current);}}}/>
          <FilterPicker label="🌍 Todo el mundo" title="País" searchPlaceholder="Buscar país…"
            value={filterCountry} isActive={filterCountry!==ALL} activeIcon={<Flag country={filterCountry} size={14}/>} activeLabel={countryName(filterCountry)}
            options={countryOptions}
            allOption={{label:"Todo el mundo",icon:"🌍",count:countryOptions.reduce((t,o)=>t+o.count,0)}}
            onSelect={setFilterCountry} onClear={()=>setFilterCountry(ALL)}
            onOpenChange={v=>{anyPickerOpen.current=v;if(v){setNavHidden(false);clearTimeout(hideTimer.current);}}}/>
          {(filterCat!==ALL||filterCountry!==ALL) && (
            <button onClick={()=>{setFilterCat(ALL);setFilterCountry(ALL);}}
              style={{marginLeft:"auto",fontSize:11,fontWeight:600,color:"#94a3b8",border:"none",background:"transparent",cursor:"pointer",whiteSpace:"nowrap"}}>
              Restablecer
            </button>
          )}
          </>
        </div>
      </div>

      {/* ── LIST ── */}
      <div style={{position:"fixed",top:0,left:0,right:0,bottom:0,overflow:"hidden"}}>
        <div ref={listRef} onScroll={handleScroll} style={{height:"100%",overflowY:"auto",maxWidth:672,margin:"0 auto"}}>
          {ranked.length===0 ? (
            /* ── EMPTY STATE ── */
            <div style={{paddingTop:HEADER_H+60,textAlign:"center",padding:`${HEADER_H+60}px 32px 40px`}}>
              <div style={{fontSize:48,marginBottom:16}}>🔍</div>
              <h3 style={{fontSize:18,fontWeight:700,margin:"0 0 8px",color:"#09090b"}}>Sin resultados</h3>
              <p style={{fontSize:14,color:"#94a3b8",marginBottom:24,lineHeight:1.6}}>
                No hay nadie{filterCat!==ALL?` en ${catLabel(filterCat)}`:""}
                {filterCountry!==ALL?` de ${countryName(filterCountry)}`:""}.<br/>
                ¿Conoces a alguien que debería estar aquí?
              </p>
              <button onClick={()=>setSuggest(true)}
                style={{padding:"12px 24px",borderRadius:999,background:"#2563eb",color:"#fff",border:"none",fontWeight:700,fontSize:14,cursor:"pointer",boxShadow:"0 4px 16px #2563eb40"}}>
                + Sugerir persona
              </button>
              <button onClick={()=>{setFilterCat("All");setFilterCountry("All");}}
                style={{marginLeft:12,padding:"12px 24px",borderRadius:999,background:"transparent",color:"#94a3b8",border:"1px solid #e2e8f0",fontWeight:600,fontSize:14,cursor:"pointer"}}>
                Restablecer
              </button>
            </div>
          ) : (
            <ul style={{position:"relative",height:totalH+HEADER_H,margin:0,padding:0}}>
              {ranked.slice(startIdx,endIdx+1).map((p,i)=>(
                <div key={p.id} style={{position:"absolute",top:HEADER_H+(startIdx+i)*ROW_H,left:0,right:0}}>
                  <Row
                    person={p} rank={p.rank}
                    voteState={votes[vkey(p.id)]||null}
                    pulse={!!pulse[p.id]}
                    onVote={handleVote}
                    highlighted={hlId===p.id}
                    onTap={()=>openPerson({...p,rank:p.rank})}
                  />
                </div>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* ── FAB scroll to top ── */}
      <div style={{position:"fixed",bottom:56,right:20,zIndex:500,opacity:showUp?1:0,pointerEvents:showUp?"auto":"none",transition:"opacity .25s"}}>
        <button onClick={()=>listRef.current?.scrollTo({top:0,behavior:"smooth"})}
          style={{width:44,height:44,borderRadius:"50%",background:"#09090b",color:"#fff",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",boxShadow:"0 4px 20px rgba(0,0,0,0.22)"}}>
          <ArrowUp size={17}/>
        </button>
      </div>

      {/* ── FOOTER ── */}
      <div style={{position:"fixed",bottom:0,left:0,right:0,zIndex:90,height:36,display:"flex",alignItems:"center",justifyContent:"space-between",padding:"0 20px",borderTop:"1px solid #f1f5f9",background:"rgba(255,255,255,0.9)",backdropFilter:"blur(12px)",WebkitBackdropFilter:"blur(12px)"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontSize:11,color:"#c4c9d4",fontWeight:400}}>© 2026 PeoplePick</span>
          <button onClick={()=>setInfoOpen(true)} style={{fontSize:11,color:"#94a3b8",fontWeight:600,border:"none",background:"transparent",cursor:"pointer",padding:"4px 0"}}>Cómo funciona</button>
          <button onClick={()=>setDonateOpen(true)} style={{fontSize:11,color:"#e11d48",fontWeight:700,border:"none",background:"transparent",cursor:"pointer",padding:"4px 0",display:"flex",alignItems:"center",gap:4}}><Heart size={11} fill="#e11d48"/> Apoyar</button>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:14}}>
        {user?.isAnonymous && firebaseReady && (
          <button onClick={()=>setLoginOpen("save")} style={{fontSize:11,color:"#c4c9d4",fontWeight:500,border:"none",background:"transparent",cursor:"pointer",padding:"4px 0"}}>
            Guardar mis votos con Google
          </button>
        )}
        {user && !user.isAnonymous && (
          <button onClick={()=>signOut(auth)} style={{fontSize:11,color:"#c4c9d4",fontWeight:500,border:"none",background:"transparent",cursor:"pointer",padding:"4px 0"}}>
            Salir ({user.displayName?.split(" ")[0] || "cuenta"})
          </button>
        )}
        {isAdmin && <button
          onClick={()=>setAdminOpen(true)}
          style={{fontSize:11,color:"#c4c9d4",fontWeight:500,border:"none",background:"transparent",cursor:"pointer",display:"flex",alignItems:"center",gap:4,padding:"4px 0",transition:"color .15s"}}
          onMouseEnter={e=>e.currentTarget.style.color="#94a3b8"}
          onMouseLeave={e=>e.currentTarget.style.color="#c4c9d4"}
        >
          <Shield size={11}/> Admin
        </button>}
        </div>
      </div>

      {/* ── DETAIL PANEL ── */}
      {detailPerson && (()=>{
        // always read live data from people array
        const live = people.find(p=>p.id===detailPerson.id) || detailPerson;
        const generalRank = (()=>{ const sorted=[...people].sort((a,b)=>b.votes-a.votes); const i=sorted.findIndex(p=>p.id===live.id); return i<0?detailPerson.rank:sorted.findIndex(p=>p.votes===live.votes)+1; })();
        return (
          <DetailPanel
            person={live}
            rank={live.votes===0?null:generalRank}
            voteState={votes[vkey(detailPerson.id)]||null}
            onVote={handleVote}
            onClose={closePerson}
            onShareVote={openShareVote}
            shareBusy={shareBusy}
            onShare={()=>{
              const url=`${window.location.origin}/p/${live.id}`;
              (navigator.clipboard?.writeText(url)||Promise.reject()).then(()=>showToast("Enlace copiado")).catch(()=>showToast(url));
            }}
          />
        );
      })()}

      {/* ── SUGGEST MODAL ── */}
      {suggest && (
        <div style={{position:"fixed",inset:0,zIndex:100,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.3)",backdropFilter:"blur(4px)",padding:"0 16px"}} onClick={e=>e.target===e.currentTarget&&setSuggest(false)}>
          <div className="fu" style={{background:"#fff",width:"100%",maxWidth:420,borderRadius:24,padding:28,boxShadow:"0 8px 40px rgba(0,0,0,0.14)"}}>
            {sugDone ? (
              <div style={{padding:"28px 0",textAlign:"center"}}>
                <CheckCircle2 size={40} style={{color:"#22c55e",margin:"0 auto 12px"}}/>
                <h2 style={{fontSize:20,fontWeight:700,marginBottom:6}}>¡Sugerencia enviada!</h2>
                <p style={{color:"#94a3b8",fontSize:13}}>Será revisada antes de aparecer.</p>
              </div>
            ):(
              <>
                <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:20}}>
                  <div><h2 style={{fontSize:20,fontWeight:700,margin:0}}>Sugerir persona</h2><p style={{color:"#94a3b8",fontSize:13,marginTop:4}}>Bajo revisión antes de publicarse</p></div>
                  <button onClick={()=>{setSuggest(false);setSugName("");setDupWarn(null);}} style={{padding:8,borderRadius:"50%",border:"none",background:"transparent",cursor:"pointer"}}><X size={18} style={{color:"#94a3b8"}}/></button>
                </div>
                <input autoFocus type="text" value={sugName} onChange={e=>{setSugName(e.target.value);setDupWarn(null);}} onKeyDown={e=>e.key==="Enter"&&handleSuggest()} placeholder="Nombre completo..."
                  style={{width:"100%",fontSize:20,fontWeight:600,border:"none",borderBottom:"2px solid #e2e8f0",padding:"10px 0",outline:"none",marginBottom:16,background:"transparent",boxSizing:"border-box"}}/>
                {dupWarn && <div style={{display:"flex",gap:8,background:"#fef2f2",color:"#dc2626",padding:"10px 14px",borderRadius:12,fontSize:13,marginBottom:14}}><AlertCircle size={15} style={{flexShrink:0,marginTop:2}}/><div><b>Ya existe</b> — "{dupWarn}" ya está en el ranking.</div></div>}
                <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:20}}>
                  {CATEGORIES.map(({slug:c,label,icon})=>(
                    <button key={c} onClick={()=>setSugCat(c)} style={{padding:"5px 12px",borderRadius:999,fontSize:12,fontWeight:600,border:"none",cursor:"pointer",background:sugCat===c?"#2563eb":"#f1f5f9",color:sugCat===c?"#fff":"#64748b",transition:"all .12s"}}>
                      {icon} {label}
                    </button>
                  ))}
                </div>
                <button onClick={handleSuggest} disabled={!sugName.trim()} style={{width:"100%",padding:"13px 0",borderRadius:999,fontWeight:700,fontSize:15,border:"none",cursor:sugName.trim()?"pointer":"not-allowed",background:sugName.trim()?"#2563eb":"#f1f5f9",color:sugName.trim()?"#fff":"#94a3b8",transition:"all .15s"}}>
                  Enviar sugerencia
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── LOGIN PARA VOTAR ── */}
      {loginOpen && (
        <div style={{position:"fixed",inset:0,zIndex:160,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.3)",backdropFilter:"blur(4px)",padding:"0 16px"}} onClick={e=>{if(e.target===e.currentTarget){setLoginOpen(false);pendingVote.current=null;}}}>
          <div className="fu" style={{background:"#fff",borderRadius:24,padding:28,width:"100%",maxWidth:360,boxShadow:"0 8px 40px rgba(0,0,0,0.12)"}}>
            <div style={{width:10,height:10,borderRadius:"50%",background:"#2563eb",marginBottom:14}}/>
            <h2 style={{fontSize:20,fontWeight:800,margin:"0 0 6px",letterSpacing:-.4}}>{loginOpen==="limit" ? "Sigue votando con Google" : "Guarda tus votos"}</h2>
            <p style={{color:"#64748b",fontSize:14,lineHeight:1.5,margin:"0 0 20px"}}>{loginOpen==="limit"
              ? `Ya has votado a ${ANON_LIMIT} personas sin cuenta. Entra con Google para seguir: los votos que has hecho se guardan y nadie más los ve.`
              : "Entra con Google para conservar tus votos en cualquier dispositivo y votar sin límite. Nadie más ve a quién votas."}</p>
            <button onClick={login} style={{width:"100%",padding:"13px 0",borderRadius:999,border:"1px solid #e2e8f0",background:"#fff",fontSize:15,fontWeight:700,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:10,color:"#09090b"}}>
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              Continuar con Google
            </button>
            <button onClick={()=>{setLoginOpen(false);pendingVote.current=null;}} style={{width:"100%",marginTop:10,padding:"10px 0",border:"none",background:"transparent",color:"#94a3b8",fontSize:13,fontWeight:600,cursor:"pointer"}}>Ahora no</button>
          </div>
        </div>
      )}

      {/* ── COMPARTIR VOTO ── */}
      {justVoted && !shareImg && !detailPerson && (()=>{ const p=people.find(x=>x.id===justVoted.id); return p && (
        <button onClick={()=>openShareVote(p,justVoted.dir)} disabled={shareBusy} className="fu"
          style={{position:"fixed",left:"50%",transform:"translateX(-50%)",bottom:52,zIndex:95,display:"flex",alignItems:"center",gap:8,padding:"10px 18px",borderRadius:999,border:"none",background:justVoted.dir==="up"?"#16a34a":"#dc2626",color:"#fff",fontSize:13,fontWeight:700,cursor:shareBusy?"wait":"pointer",boxShadow:"0 6px 24px rgba(0,0,0,.18)",whiteSpace:"nowrap"}}>
          <Share2 size={15}/> {shareBusy ? "Creando…" : <>Comparte tu voto {justVoted.dir==="up"?<ChevronUp size={16} strokeWidth={3}/>:<ChevronDown size={16} strokeWidth={3}/>} {p.name.split(" ")[0]}</>}
        </button>
      ); })()}
      {shareImg && (
        <div style={{position:"fixed",inset:0,zIndex:170,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.45)",backdropFilter:"blur(6px)",padding:16}} onClick={e=>e.target===e.currentTarget&&setShareImg(null)}>
          <div className="fu" style={{background:"#fff",borderRadius:24,padding:20,width:"100%",maxWidth:360,boxShadow:"0 8px 40px rgba(0,0,0,0.18)"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
              <h2 style={{fontSize:18,fontWeight:800,margin:0}}>Comparte tu voto</h2>
              <button onClick={()=>setShareImg(null)} style={{padding:8,borderRadius:"50%",border:"none",background:"#f8fafc",cursor:"pointer",display:"flex"}}><X size={16} style={{color:"#94a3b8"}}/></button>
            </div>
            <img src={shareImg.url} alt={`Tu voto sobre ${shareImg.person.name}`} style={{width:"100%",aspectRatio:"9/16",objectFit:"cover",borderRadius:16,border:"1px solid #e2e8f0",display:"block",maxHeight:"58vh"}}/>
            <div style={{display:"flex",gap:10,marginTop:14}}>
              <button onClick={shareVote} style={{flex:1,padding:"12px 0",borderRadius:999,border:"none",background:"#2563eb",color:"#fff",fontWeight:700,fontSize:14,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}><Share2 size={15}/> Compartir</button>
              <a href={shareImg.url} download={`voto-${shareImg.person.id}-peoplepick.png`} style={{flex:1,padding:"12px 0",borderRadius:999,border:"1px solid #e2e8f0",color:"#09090b",fontWeight:700,fontSize:14,textDecoration:"none",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}><Download size={15}/> Descargar</a>
            </div>
          </div>
        </div>
      )}

      {/* ── MIS VOTOS ── */}
      {myVotesOpen && (()=>{
        const group = id => myVotesSnap[id] || votes[id];
        const mine = people.filter(p=>group(p.id)).sort((a,b)=>b.votes-a.votes);
        const ups = mine.filter(p=>group(p.id)==="up"), downs = mine.filter(p=>group(p.id)==="down");
        const list = myVotesTab==="up" ? ups : downs;
        const tabBtn = (key,label,n,color) => (
          <button onClick={()=>setMyVotesTab(key)} aria-label={key==="up"?"Votos hacia arriba":"Votos hacia abajo"} style={{flex:1,padding:"8px 0",borderRadius:999,border:"none",cursor:"pointer",fontSize:14,fontWeight:800,background:myVotesTab===key?color:"transparent",color:myVotesTab===key?"#fff":color,transition:"all .12s",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>{label} {n}</button>
        );
        return (
          <div style={{position:"fixed",inset:0,zIndex:160,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.3)",backdropFilter:"blur(4px)",padding:16}} onClick={e=>e.target===e.currentTarget&&setMyVotesOpen(false)}>
            <div className="fu" style={{background:"#fff",borderRadius:24,width:"100%",maxWidth:460,height:"min(640px, 86vh)",display:"flex",flexDirection:"column",boxShadow:"0 8px 40px rgba(0,0,0,0.12)",overflow:"hidden"}}>
              <div style={{padding:"22px 22px 12px"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
                  <h2 style={{fontSize:20,fontWeight:800,margin:0,letterSpacing:-.4}}>Mis votos</h2>
                  <button onClick={()=>setMyVotesOpen(false)} style={{padding:8,borderRadius:"50%",border:"none",background:"#f8fafc",cursor:"pointer",display:"flex"}}><X size={16} style={{color:"#94a3b8"}}/></button>
                </div>
                <div style={{display:"flex",gap:4,padding:4,borderRadius:999,background:"#f1f5f9"}}>
                  {tabBtn("up",<ChevronUp size={18} strokeWidth={3}/>,ups.length,"#16a34a")}
                  {tabBtn("down",<ChevronDown size={18} strokeWidth={3}/>,downs.length,"#dc2626")}
                </div>
              </div>
              <div style={{flex:1,overflowY:"auto",padding:"4px 14px 18px"}}>
                {list.length===0 ? (
                  <p style={{textAlign:"center",color:"#94a3b8",fontSize:14,margin:"40px 0"}}>Todavía no hay nadie aquí.</p>
                ) : list.map(p=>{
                  const v=votes[p.id];
                  const small=(dir,Icon,color,bg)=>(
                    <button onClick={()=>handleVote(p.id,dir)} aria-label={dir==="up"?"Votar hacia arriba":"Votar hacia abajo"}
                      style={{width:34,height:34,borderRadius:"50%",border:`1.5px solid ${v===dir?color:"#e2e8f0"}`,background:v===dir?bg:"#fff",color:v===dir?color:"#94a3b8",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>
                      <Icon size={17}/>
                    </button>
                  );
                  return (
                    <div key={p.id} style={{display:"flex",alignItems:"center",gap:12,padding:"10px 8px",borderBottom:"1px solid #f1f5f9"}}>
                      <button onClick={()=>{setMyVotesOpen(false);openPerson(p);}} style={{display:"flex",alignItems:"center",gap:12,flex:1,minWidth:0,border:"none",background:"transparent",cursor:"pointer",textAlign:"left",padding:0}}>
                        <Avatar name={p.name} wiki={p.wiki} lang={p.wikiLang} noWiki={p.noWiki} size={42}/>
                        <span style={{minWidth:0}}>
                          <span style={{display:"block",fontSize:14,fontWeight:700,color:"#09090b",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{p.name}</span>
                          <span style={{display:"block",fontSize:12,color:"#94a3b8"}}>{catIcon(fineCat(p))} {catLabel(fineCat(p))} · {fmtFull(p.votes)}</span>
                        </span>
                      </button>
                      {small("up",ChevronUp,"#16a34a","#f0fdf4")}
                      {small("down",ChevronDown,"#dc2626","#fef2f2")}
                    </div>
                  );
                })}
              </div>
              <p style={{margin:0,padding:"10px 22px 16px",fontSize:12,color:"#94a3b8",borderTop:"1px solid #f1f5f9"}}>Pulsa la otra flecha para cambiar tu voto, o la misma para quitarlo.</p>
            </div>
          </div>
        );
      })()}

      {/* ── APOYAR EL PROYECTO ── */}
      {donateOpen && (
        <div style={{position:"fixed",inset:0,zIndex:170,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.3)",backdropFilter:"blur(4px)",padding:16}} onClick={e=>e.target===e.currentTarget&&setDonateOpen(false)}>
          <div className="fu" style={{background:"#fff",borderRadius:24,padding:28,width:"100%",maxWidth:420,boxShadow:"0 8px 40px rgba(0,0,0,0.12)",maxHeight:"88vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16}}>
              <div style={{width:44,height:44,borderRadius:14,background:"#fff1f2",display:"flex",alignItems:"center",justifyContent:"center"}}><Heart size={22} fill="#e11d48" style={{color:"#e11d48"}}/></div>
              <button onClick={()=>setDonateOpen(false)} aria-label="Cerrar" style={{padding:8,borderRadius:"50%",border:"none",background:"#f8fafc",cursor:"pointer",display:"flex"}}><X size={16} style={{color:"#94a3b8"}}/></button>
            </div>
            <h2 style={{fontSize:22,fontWeight:800,margin:"0 0 12px",letterSpacing:-.5}}>Un ranking independiente</h2>
            <div style={{color:"#334155",fontSize:14.5,lineHeight:1.6,display:"flex",flexDirection:"column",gap:10}}>
              <p style={{margin:0}}>PeoplePick es un proyecto sin ánimo de lucro. Queremos construir un listado independiente que muestre, en tiempo real, lo que piensa la gente sobre quienes marcan la conversación.</p>
              <p style={{margin:0}}>Nadie puede pagar para subir ni para bajar: el orden lo decide solo el voto de cada persona.</p>
              <p style={{margin:0}}>Mantenerlo cuesta dinero y horas: servidores, dominio, desarrollo y moderación. Si te gusta la idea, puedes ayudar a que siga con un donativo.</p>
            </div>
            {DONATE_URL ? (
              <a href={DONATE_URL} target="_blank" rel="noopener noreferrer"
                style={{marginTop:22,width:"100%",padding:"14px 0",borderRadius:999,background:"#e11d48",color:"#fff",fontWeight:800,fontSize:15,textDecoration:"none",display:"flex",alignItems:"center",justifyContent:"center",gap:8,boxShadow:"0 6px 20px #e11d4840"}}>
                <Heart size={16} fill="#fff"/> Hacer un donativo
              </a>
            ) : (
              <div style={{marginTop:22,width:"100%",padding:"14px 0",borderRadius:999,background:"#f1f5f9",color:"#94a3b8",fontWeight:700,fontSize:14,textAlign:"center"}}>Los donativos estarán disponibles muy pronto</div>
            )}
            <p style={{margin:"12px 0 0",fontSize:12,color:"#94a3b8",textAlign:"center"}}>Todo lo que se recibe se destina a mantener y mejorar PeoplePick.</p>
          </div>
        </div>
      )}

      {/* ── CÓMO FUNCIONA ── */}
      {infoOpen && (
        <div style={{position:"fixed",inset:0,zIndex:170,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.3)",backdropFilter:"blur(4px)",padding:16}} onClick={e=>e.target===e.currentTarget&&setInfoOpen(false)}>
          <div className="fu" style={{background:"#fff",borderRadius:24,padding:28,width:"100%",maxWidth:420,boxShadow:"0 8px 40px rgba(0,0,0,0.12)",maxHeight:"85vh",overflowY:"auto"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
              <h2 style={{fontSize:20,fontWeight:800,margin:0,letterSpacing:-.4}}>Cómo funciona</h2>
              <button onClick={()=>setInfoOpen(false)} style={{padding:8,borderRadius:"50%",border:"none",background:"#f8fafc",cursor:"pointer",display:"flex"}}><X size={16} style={{color:"#94a3b8"}}/></button>
            </div>
            <ul style={{margin:0,padding:"0 0 0 18px",color:"#334155",fontSize:14,lineHeight:1.55,display:"flex",flexDirection:"column",gap:10}}>
              <li style={{listStyle:"disc",background:"none"}}>Tienes un voto por persona: flecha arriba o flecha abajo. Puedes cambiarlo o quitarlo cuando quieras.</li>
              <li style={{listStyle:"disc",background:"none"}}>Nadie ve a quién votas, salvo que tú lo compartas.</li>
              <li style={{listStyle:"disc",background:"none"}}>El ranking parte de una estimación inicial de votos que se va diluyendo con los votos de la gente.</li>
              <li style={{listStyle:"disc",background:"none"}}>¿Echas de menos a alguien? Sugiérelo con el botón +.</li>
              <li style={{listStyle:"disc",background:"none"}}>PeoplePick es un proyecto sin ánimo de lucro. <button onClick={()=>{setInfoOpen(false);setDonateOpen(true);}} style={{border:"none",background:"none",padding:0,color:"#e11d48",fontWeight:700,cursor:"pointer",fontSize:14}}>Apóyalo</button>.</li>
            </ul>
            <p style={{margin:"20px 0 0",fontSize:12,color:"#94a3b8",display:"flex",gap:14,flexWrap:"wrap"}}>
              {CONTACT_EMAIL && <a href={`mailto:${CONTACT_EMAIL}`} style={{color:"#64748b"}}>Contacto</a>}
              <a href="/aviso-legal.html" style={{color:"#64748b"}}>Aviso legal</a>
              <a href="/privacidad.html" style={{color:"#64748b"}}>Privacidad</a>
            </p>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" style={{position:"fixed",left:"50%",bottom:52,transform:"translateX(-50%)",zIndex:600,background:"#09090b",color:"#fff",fontSize:13,fontWeight:600,padding:"10px 16px",borderRadius:999,boxShadow:"0 6px 24px rgba(0,0,0,.2)",maxWidth:"calc(100vw - 32px)",textAlign:"center"}}>{toast}</div>
      )}

      {adminOpen && isAdmin && <AdminPanel people={people} pending={pending} onClose={()=>setAdminOpen(false)} onAdd={handleAdd} onDelete={handleDelete} onReject={handleReject}/>}
    </div>
  );
}
