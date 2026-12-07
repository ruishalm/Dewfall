/**
 * Asynchronous Community Forum service backed by Firestore (community_posts & replies).
 */
import {
  collection,
  doc,
  addDoc,
  deleteDoc,
  getDocs,
  query,
  orderBy,
  limit,
  where,
  updateDoc,
  increment
} from 'firebase/firestore';
import { getFirebaseServices } from './firebase-client.js';

export const FORUM_CATEGORIES = [
  { id: 'geral', label: 'Geral' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'ideia', label: 'Ideia' },
  { id: 'bug', label: 'Bug' },
  { id: 'seed', label: 'Seed' }
];

export async function listForumPosts(category = 'all', maxPosts = 20) {
  const { db } = getFirebaseServices();
  const col = collection(db, 'community_posts');
  const q = category !== 'all'
    ? query(col, where('category', '==', category), orderBy('createdAt', 'desc'), limit(maxPosts))
    : query(col, orderBy('createdAt', 'desc'), limit(maxPosts));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function createForumPost(user, authorName, { title, body, category = 'geral' }) {
  if (!user) throw new Error('Faça login para postar na comunidade.');
  const { db } = getFirebaseServices();
  const now = new Date().toISOString();
  const docData = {
    authorUid: user.uid,
    authorName: (authorName || user.displayName || 'Guardião').trim().slice(0, 40),
    title: title.trim().slice(0, 90),
    body: body.trim().slice(0, 1500),
    category,
    replyCount: 0,
    createdAt: now,
    updatedAt: now
  };
  const ref = await addDoc(collection(db, 'community_posts'), docData);
  return { id: ref.id, ...docData };
}

export async function deleteForumPost(postId) {
  const { db } = getFirebaseServices();
  await deleteDoc(doc(db, 'community_posts', postId));
}

export async function listPostReplies(postId, maxReplies = 40) {
  const { db } = getFirebaseServices();
  const col = collection(db, 'community_posts', postId, 'replies');
  const q = query(col, orderBy('createdAt', 'asc'), limit(maxReplies));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function createPostReply(postId, user, authorName, body) {
  if (!user) throw new Error('Faça login para responder.');
  const { db } = getFirebaseServices();
  const now = new Date().toISOString();
  const replyData = {
    authorUid: user.uid,
    authorName: (authorName || user.displayName || 'Guardião').trim().slice(0, 40),
    body: body.trim().slice(0, 800),
    createdAt: now
  };
  const ref = await addDoc(collection(db, 'community_posts', postId, 'replies'), replyData);
  try {
    await updateDoc(doc(db, 'community_posts', postId), {
      replyCount: increment(1),
      updatedAt: now
    });
  } catch {}
  return { id: ref.id, ...replyData };
}
