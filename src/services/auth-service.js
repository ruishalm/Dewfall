/**
 * DewKeeper Auth & Guardian Profile service (Google + Anonymous Guest).
 */
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInAnonymously,
  linkWithPopup,
  signOut,
  onAuthStateChanged,
  updateProfile
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { getFirebaseServices } from './firebase-client.js';

const googleProvider = new GoogleAuthProvider();

export function subscribeAuth(callback) {
  const { auth } = getFirebaseServices();
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle() {
  const { auth } = getFirebaseServices();
  if (auth.currentUser && auth.currentUser.isAnonymous) {
    try {
      const cred = await linkWithPopup(auth.currentUser, googleProvider);
      return cred.user;
    } catch {
      const cred = await signInWithPopup(auth, googleProvider);
      return cred.user;
    }
  }
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signInAsGuest() {
  const { auth } = getFirebaseServices();
  const cred = await signInAnonymously(auth);
  return cred.user;
}

export async function logoutUser() {
  const { auth } = getFirebaseServices();
  await signOut(auth);
}

export async function loadGuardianProfile(user) {
  if (!user) return null;
  const { db } = getFirebaseServices();
  const ref = doc(db, 'users', user.uid, 'profile', 'main');
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data();

  const now = new Date().toISOString();
  const fallbackName = (user.displayName || (user.isAnonymous ? 'Viajante' : 'Guardião')).slice(0, 40);
  const initial = {
    displayName: fallbackName,
    pace: 'jogo',
    createdAt: now,
    updatedAt: now
  };
  await setDoc(ref, initial);
  return initial;
}

export async function saveGuardianProfile(user, patch) {
  if (!user) return null;
  const { auth, db } = getFirebaseServices();
  const ref = doc(db, 'users', user.uid, 'profile', 'main');
  const now = new Date().toISOString();
  const cleanName = typeof patch.displayName === 'string' && patch.displayName.trim()
    ? patch.displayName.trim().slice(0, 40)
    : undefined;
  const payload = {
    ...(cleanName ? { displayName: cleanName } : {}),
    ...(patch.pace === 'lab' || patch.pace === 'jogo' ? { pace: patch.pace } : {}),
    ...(patch.playerAppearance && typeof patch.playerAppearance === 'object'
      ? { playerAppearance: patch.playerAppearance }
      : {}),
    ...(Array.isArray(patch.unlockedVillagers)
      ? { unlockedVillagers: patch.unlockedVillagers.slice(0, 300) }
      : {}),
    updatedAt: now
  };
  await setDoc(ref, payload, { merge: true });
  if (cleanName && auth.currentUser) {
    try { await updateProfile(auth.currentUser, { displayName: cleanName }); } catch {}
  }
  return payload;
}
