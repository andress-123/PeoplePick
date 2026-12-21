// Comprueba que los votos cuadran: cada voto guardado en /votes contra el marcador público stats/votes,
// y el contador de cada sesión (/users) contra sus votos. Solo imprime totales (el repositorio es público).
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const key = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
if (!key.project_id) { console.error("✗ Falta FIREBASE_SERVICE_ACCOUNT"); process.exit(1); }
initializeApp({ credential: cert(key) });
const db = getFirestore();

const [votesSnap, statsDoc, usersSnap] = await Promise.all([db.collection("votes").get(), db.doc("stats/votes").get(), db.collection("users").get()]);
const counts = statsDoc.data()?.counts || {};
const sum = {}, perUser = {};
let up = 0, down = 0, zero = 0, bad = 0, last24 = 0;
const now = Date.now();
for (const d of votesSnap.docs) {
  const v = d.data();
  if (d.id !== `${v.uid}_${v.personId}` || ![-1, 0, 1].includes(v.value)) {
    bad++;
    console.log(`  · formato raro: id ${d.id === `${v.uid}_${v.personId}` ? "ok" : "distinto"}, valor ${JSON.stringify(v.value)}, campos ${Object.keys(v).sort().join(",")}`);
  }
  sum[v.personId] = (sum[v.personId] || 0) + v.value;
  if (v.value) perUser[v.uid] = (perUser[v.uid] || 0) + 1;
  v.value > 0 ? up++ : v.value < 0 ? down++ : zero++;
  if (v.at?.toMillis && now - v.at.toMillis() < 864e5) last24++;
}
const ids = new Set([...Object.keys(sum), ...Object.keys(counts)]);
const mismatch = [...ids].filter(id => (sum[id] || 0) !== (counts[id] || 0));
let userMismatch = 0;
for (const u of usersSnap.docs) if ((u.data().n || 0) < (perUser[u.id] || 0)) userMismatch++;

console.log(`Votos guardados: ${votesSnap.size} (▲ ${up} · ▼ ${down} · retirados ${zero}) · últimas 24 h: ${last24}`);
console.log(`Personas distintas que han votado: ${Object.keys(perUser).length} · sesiones con contador: ${usersSnap.size}`);
console.log(`Personas con votos en el marcador: ${Object.keys(counts).length}`);
console.log(bad ? `✗ ${bad} votos con formato incorrecto` : "✓ Todos los votos tienen el formato correcto (un voto por cuenta y persona, valor -1/0/+1)");
console.log(mismatch.length ? `✗ El marcador no cuadra en ${mismatch.length} personas: ${mismatch.slice(0, 10).map(id => `${id} (votos ${sum[id] || 0}, marcador ${counts[id] || 0})`).join(", ")}` : "✓ El marcador público cuadra exactamente con los votos guardados");
console.log(userMismatch ? `✗ ${userMismatch} sesiones con el contador por debajo de sus votos` : "✓ Los contadores de sesión cuadran (el límite sin cuenta se aplica bien)");
process.exit(0);
