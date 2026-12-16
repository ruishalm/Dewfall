/**
 * Firebase Web client initialization for DewKeeper (play-dewfall).
 */
import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

export const FIREBASE_CONFIG = {
  projectId: 'play-dewfall',
  appId: '1:68489179958:web:27089cfee4d0ada4143997',
  storageBucket: 'play-dewfall.firebasestorage.app',
  apiKey: 'AIzaSyB7C9DjNFP4nV1LOsnIFnJSHzckYsQ9ZrQ',
  authDomain: 'play-dewfall.firebaseapp.com',
  messagingSenderId: '68489179958',
  measurementId: 'G-7BX9QE7LM6'
};

let cached = null;

export function getFirebaseServices() {
  if (cached) return cached;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
  const auth = getAuth(app);
  const db = getFirestore(app);
  cached = { app, auth, db };
  return cached;
}
