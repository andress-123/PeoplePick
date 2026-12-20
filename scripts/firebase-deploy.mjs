// Publica firestore.rules y da de alta a los administradores, desde GitHub Actions.
// Usa el secreto FIREBASE_SERVICE_ACCOUNT (JSON de una cuenta de servicio del proyecto).
// El repositorio es público: por eso los correos de admin van como huella SHA-256 y nunca se imprimen.
import { initializeApp, cert } from "firebase-admin/app";
import { getSecurityRules } from "firebase-admin/security-rules";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Huellas SHA-256 de los correos que deben ser admin (en minúsculas)
const ADMIN_EMAIL_HASHES = [
  "094ba7aa19258b7a2fce09231848bdd064d2d5391539e1284ec8182a27792ccc",
];

const key = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
if (!key.project_id) { console.error("✗ Falta el secreto FIREBASE_SERVICE_ACCOUNT"); process.exit(1); }
initializeApp({ credential: cert(key) });

// 1) Reglas
const source = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
const rs = await getSecurityRules().releaseFirestoreRulesetFromSource(source);
console.log(`✓ Reglas de Firestore publicadas (${rs.name.split("/").pop()})`);

// 2) Admins
const db = getFirestore();
const sha = s => createHash("sha256").update(s.trim().toLowerCase()).digest("hex");
let added = 0, checked = 0, filled = 0, token;
do {
  const page = await getAuth().listUsers(1000, token);
  for (const u of page.users) {
    checked++;
    // Correos de cuentas anteriores al panel: se apuntan una vez en /accounts (no se imprimen)
    if (u.email && u.providerData.some(p => p.providerId === "google.com")) {
      const acc = db.doc(`accounts/${u.uid}`);
      if (!(await acc.get()).exists) { await acc.set({ email: u.email, at: new Date(u.metadata.creationTime) }); filled++; }
    }
    if (u.email && ADMIN_EMAIL_HASHES.includes(sha(u.email))) {
      const ref = db.doc(`admins/${u.uid}`);
      if (!(await ref.get()).exists) { await ref.set({ at: FieldValue.serverTimestamp() }); added++; }
      else console.log("· Una cuenta de admin ya estaba dada de alta");
    }
  }
  token = page.pageToken;
} while (token);
console.log(added ? `✓ ${added} cuenta(s) de admin dadas de alta` : `· Ninguna cuenta nueva de admin (revisadas ${checked}). Si aún no has entrado con Google en peoplepick.app, entra y vuelve a lanzar esta tarea.`);
if (filled) console.log(`✓ ${filled} correo(s) de cuentas anteriores copiados para el panel`);
process.exit(0);
