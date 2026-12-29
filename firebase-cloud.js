import { auth, db, connectBoy } from "./firebase-config.js";
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  doc, getDoc, setDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const OWNER_UID = "k6XdgvYhNSU8eTiDkpWIrr7YXCt1";
const $ = id => document.getElementById(id);
let latestSnapshot = null;
let syncing = Promise.resolve();
let authReady = false;

const ownerLinkMode = location.hash === "#owner" || new URLSearchParams(location.search).get("owner") === "1";
function showOwnerPanel(show) {
  const panel = $("cloudOwnerPanel");
  if (panel) panel.style.display = show ? "block" : "none";
}
if (ownerLinkMode) showOwnerPanel(true);

function status(message, error = false) {
  const el = $("cloudStatus");
  if (el) { el.textContent = message; el.style.color = error ? "#b42318" : "#176b3a"; }
}
function snapshotForDate(date) {
  const s = latestSnapshot || { entries: [], issues: [], shifts: [] };
  return {
    date,
    entries: s.entries.filter(x => x.date === date),
    issues: s.issues.filter(x => x.date === date),
    shifts: s.shifts.filter(x => x.date === date)
  };
}
async function uploadDates(dates) {
  const user = auth.currentUser;
  if (!user || user.uid === OWNER_UID || !user.isAnonymous || !navigator.onLine || !latestSnapshot) return;
  const unique = [...new Set((dates || []).filter(Boolean))];
  for (const date of unique) {
    const payload = snapshotForDate(date);
    await setDoc(doc(db, "dailySubmissions", date), {
      ...payload, uploaderUid: user.uid, updatedAt: serverTimestamp()
    });
  }
}
function queueSync(dates) {
  syncing = syncing.then(() => uploadDates(dates)).catch(err => {
    console.error("Firebase upload failed", err);
    status("Cloud backup waiting: " + (err.message || "connection problem"), true);
  });
  return syncing;
}
window.addEventListener("gb-cloud-sync", event => {
  latestSnapshot = event.detail || latestSnapshot;
  queueSync(latestSnapshot?.dates || []);
});
window.addEventListener("online", () => {
  if (latestSnapshot) queueSync(latestSnapshot.dates || []);
});

onAuthStateChanged(auth, async user => {
  authReady = true;
  if (!user) {
    try { await connectBoy(); }
    catch (e) { status("Cloud backup not connected. Check internet.", true); }
    return;
  }
  if (user.uid === OWNER_UID) {
    showOwnerPanel(true);
    status("Owner account signed in. Choose a date to download.");
  } else if (user.isAnonymous) {
    showOwnerPanel(ownerLinkMode);
    status("Automatic cloud backup is ready.");
    if (latestSnapshot) queueSync(latestSnapshot.dates || []);
  } else {
    showOwnerPanel(ownerLinkMode);
    status("Signed in, but this account is not the registered owner.", true);
  }
});

$("cloudLogin")?.addEventListener("click", async () => {
  const email = $("cloudEmail").value.trim();
  const password = $("cloudPassword").value;
  if (!email || !password) { status("Enter your owner email and password.", true); return; }
  try {
    status("Signing in…");
    const credential = await signInWithEmailAndPassword(auth, email, password);
    if (credential.user.uid !== OWNER_UID) {
      await signOut(auth);
      status("This is not the registered owner account.", true);
      return;
    }
    $("cloudPassword").value = "";
    showOwnerPanel(true);
    status("Owner signed in. Choose a date to download.");
  } catch (e) { status("Sign-in failed: " + (e.message || "check email and password"), true); }
});
$("cloudLogout")?.addEventListener("click", async () => {
  try { await signOut(auth); showOwnerPanel(ownerLinkMode); status("Signed out. Automatic uploader will reconnect."); }
  catch (e) { status("Could not sign out: " + e.message, true); }
});
$("cloudDownload")?.addEventListener("click", async () => {
  const date = $("cloudDate").value;
  if (!date) { status("Select a date first.", true); return; }
  if (!auth.currentUser || auth.currentUser.uid !== OWNER_UID) {
    status("Only the owner account can download. Sign in first.", true); return;
  }
  try {
    status("Checking cloud data…");
    const snap = await getDoc(doc(db, "dailySubmissions", date));
    if (!snap.exists()) { status("No cloud data found for " + date + ".", true); return; }
    const data = snap.data();
    const backup = {
      format: "GeoBagCloudBackupV1", date,
      entries: Array.isArray(data.entries) ? data.entries : [],
      issues: Array.isArray(data.issues) ? data.issues : [],
      shifts: Array.isArray(data.shifts) ? data.shifts : []
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "GBregister-cloud-" + date + ".json"; a.click();
    URL.revokeObjectURL(url);
    status("Downloaded " + date + ": " + backup.entries.length + " entries.");
  } catch (e) { status("Download failed: " + (e.message || "check internet"), true); }
});
