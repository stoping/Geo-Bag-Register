import { auth, db, connectBoy } from "./firebase-config.js";
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  doc, getDoc, setDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const OWNER_UID = "k6XdgvYhNSU8eTiDkpWIrr7YXCt1";
// Anonymous account created when the owner first tested the normal app link.
const OWNER_DEVICE_ANON_UID = "bnnkI3TheEVzMWCx274hcGgYEoh2";
const $ = id => document.getElementById(id);
let latestSnapshot = null;
let syncing = Promise.resolve();
let authReady = false;

const ownerLinkMode = location.hash === "#owner" || new URLSearchParams(location.search).get("owner") === "1";
const OWNER_DEVICE_FLAG = "gbRegisterOwnerDevice";
if (ownerLinkMode) {
  try { localStorage.setItem(OWNER_DEVICE_FLAG, "1"); } catch (e) {}
}
function isOwnerDevice() {
  let marked = false;
  try { marked = localStorage.getItem(OWNER_DEVICE_FLAG) === "1"; } catch (e) {}
  return marked || (auth.currentUser && auth.currentUser.uid === OWNER_DEVICE_ANON_UID);
}
let boyDeviceApproved = false;
async function registerBoyDevice(user) {
  if (!user || !user.isAnonymous || isOwnerDevice() || user.uid === OWNER_DEVICE_ANON_UID) return false;
  const slot = doc(db, "deviceSlots", "boy");
  try {
    const current = await getDoc(slot);
    if (current.exists()) {
      boyDeviceApproved = current.data().uid === user.uid;
      return boyDeviceApproved;
    }
    await setDoc(slot, { uid: user.uid, createdAt: serverTimestamp() });
    boyDeviceApproved = true;
    return true;
  } catch (e) {
    // If another device claimed the slot first, verify whether this is that device.
    try {
      const current = await getDoc(slot);
      boyDeviceApproved = current.exists() && current.data().uid === user.uid;
      return boyDeviceApproved;
    } catch (readError) {
      status("Device registration is protected. Cloud upload is not enabled.", true);
      return false;
    }
  }
}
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
  if (!user || user.uid === OWNER_UID || !user.isAnonymous || !navigator.onLine || !latestSnapshot || !boyDeviceApproved || isOwnerDevice()) return;

  // Build the upload list from every saved record in the full snapshot.
  // This prevents older dates being skipped if the event's dates list is incomplete.
  const allDates = [
    ...(dates || []),
    ...(latestSnapshot.entries || []).map(x => x.date),
    ...(latestSnapshot.issues || []).map(x => x.date),
    ...(latestSnapshot.shifts || []).map(x => x.date)
  ];
  const unique = [...new Set(allDates.filter(d => /^\\d{4}-\\d{2}-\\d{2}$/.test(String(d || ""))))].sort();
  if (!unique.length) {
    status("Cloud backup connected. No dated records found on this device.");
    return;
  }

  let uploaded = 0;
  const failed = [];
  status("Cloud backup: uploading " + unique.length + " saved dates…");
  for (const date of unique) {
    const payload = snapshotForDate(date);
    try {
      await setDoc(doc(db, "dailySubmissions", date), {
        ...payload, uploaderUid: user.uid, updatedAt: serverTimestamp()
      });
      uploaded++;
    } catch (e) {
      console.error("Cloud upload failed for " + date, e);
      failed.push(date + " (" + (e.code || e.message || "error") + ")");
    }
  }
  if (failed.length) {
    status("Cloud backup: " + uploaded + "/" + unique.length + " dates uploaded. Failed: " + failed.slice(0, 3).join(", "), true);
  } else {
    status("Cloud backup complete: " + uploaded + " dates uploaded, from " + unique[0] + " to " + unique[unique.length - 1] + ".");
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
  if (!user) {
    try { await connectBoy(); }
    catch (e) { status("Cloud backup not connected. Check internet.", true); }
    return;
  }
  if (user.uid === OWNER_UID) {
    boyDeviceApproved = false;
    showOwnerPanel(true);
    status("Owner account signed in. Choose a date to download.");
  } else if (user.isAnonymous) {
    showOwnerPanel(ownerLinkMode);
    if (isOwnerDevice() || user.uid === OWNER_DEVICE_ANON_UID) {
      boyDeviceApproved = false;
      status("This is the registered owner device. Boy uploads are disabled here.");
    } else {
      const approved = await registerBoyDevice(user);
      if (approved) {
        status("Boy device registered and locked. Automatic cloud backup is ready.");
        if (latestSnapshot) queueSync(latestSnapshot.dates || []);
      } else {
        status("This device is not registered for uploads. The boy device slot may already be locked.", true);
      }
    }
  } else {
    boyDeviceApproved = false;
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
    if (typeof window.exportCloudBackupXlsx !== "function") {
      status("Excel export is still loading. Please wait a moment and try again.", true); return;
    }
    await window.exportCloudBackupXlsx(backup);
    if ((backup.issues.length || backup.shifts.length) && typeof window.exportCloudIssueXlsx === "function") {
      await window.exportCloudIssueXlsx(backup);
    }
    status("Downloaded separate Excel files for " + date + ": " + backup.entries.length + " bag entries" +
      ((backup.issues.length || backup.shifts.length) ? " and issue/return/shift records." : ". No issue/return/shift records for this date."));
  } catch (e) { status("Download failed: " + (e.message || "check internet"), true); }
});
