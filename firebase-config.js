
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getAuth,
  signInAnonymously
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  getFirestore
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCdlPrRZNLI2UxazpBOU-K4y0FAk7iM2fc",
  authDomain: "geo-bag-register.firebaseapp.com",
  projectId: "geo-bag-register",
  storageBucket: "geo-bag-register.firebasestorage.app",
  messagingSenderId: "508750996230",
  appId: "1:508750996230:web:7c43f934d0d00d6d0bf487"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export async function connectBoy() {
  return await signInAnonymously(auth);
}
