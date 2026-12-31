import { auth, db, connectBoy } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const OWNER_UID = "k6XdgvYhNSU8eTiDkpWIrr7YXCt1";
const OWNER_DEVICE_ANON_UID = "bnnkI3TheEVzMWCx274hcGgYEoh2";
let approved = false;
let latest = null;
let queue = Promise.resolve();

async function registerBoy(user) {
  if (!user || !user.isAnonymous || user.uid === OWNER_DEVICE_ANON_UID) return false;
  const slot = doc(db, "deviceSlots", "boy");
  try {
    const current = await getDoc(slot);
    if (current.exists()) return current.data().uid === user.uid;
    await setDoc(slot, { uid: user.uid, createdAt: serverTimestamp() });
    return true;
  } catch (e) {
    try {
      const current = await getDoc(slot);
      return current.exists() && current.data().uid === user.uid;
    } catch (_) { return false; }
  }
}

async function uploadAll() {
  const user = auth.currentUser;
  if (!approved || !user || user.uid === OWNER_UID || !user.isAnonymous || !navigator.onLine || !latest) return;
  const rows = [...(latest.entries || []), ...(latest.issues || []), ...(latest.shifts || [])];
  const dates = [...new Set(rows.map(x => String(x.date || "")).filter(x => /^\\d{4}-\\d{2}-\\d{2}$/.test(x)))].sort();
  for (const date of dates) {
    const payload = {
      date,
      entries: (latest.entries || []).filter(x => x.date === date),
      issues: (latest.issues || []).filter(x => x.date === date),
      shifts: (latest.shifts || []).filter(x => x.date === date),
      uploaderUid: user.uid,
      updatedAt: serverTimestamp()
    };
    await setDoc(doc(db, "dailySubmissions", date), payload);
  }
}

function schedule(snapshot) {
  if (snapshot) latest = snapshot;
  queue = queue.then(uploadAll).catch(error => {
    // Deliberately silent in the boy's interface; retry when connectivity returns.
    console.warn("Background Firestore sync will retry when the app is online.", error);
  });
}
window.addEventListener("gb-cloud-sync", event => schedule(event.detail || null));
window.addEventListener("online", () => schedule());
window.dispatchEvent(new Event("gb-cloud-sync-request"));

onAuthStateChanged(auth, async user => {
  if (!user) {
    try { await connectBoy(); } catch (e) {
      console.warn("Background Firestore connection unavailable.", e);
    }
    return;
  }
  if (user.uid === OWNER_UID || user.uid === OWNER_DEVICE_ANON_UID) {
    approved = false;
    return;
  }
  if (user.isAnonymous) {
    approved = await registerBoy(user);
    if (approved) schedule();
  }
});
