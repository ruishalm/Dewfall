/**
 * Hybrid 3-slot Cloud + Local Save service for DewKeeper (users/{uid}/saves/slot1..slot3).
 */
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { getFirebaseServices } from './firebase-client.js';
import { SAVE_SLOTS, serializeWorldPacked, rehydrateWorldPacked } from './save-store.js';

export async function listProfileSaves(user, localStore) {
  const localSlots = localStore.listSlots();
  if (!user) return localSlots;
  const { db } = getFirebaseServices();
  const merged = await Promise.all(
    SAVE_SLOTS.map(async (slotId, idx) => {
      const local = localSlots[idx];
      try {
        const snap = await getDoc(doc(db, 'users', user.uid, 'saves', slotId));
        if (!snap.exists()) return local;
        const d = snap.data();
        const remoteTime = Date.parse(d.updatedAt || '') || 0;
        const localTime = Date.parse(local.updatedAt || '') || 0;
        if (!local.empty && localTime > remoteTime) return local;
        return {
          slot: slotId,
          empty: false,
          name: d.name || `Vale #${idx + 1}`,
          day: d.day || 1,
          generation: d.generation || 1,
          villagersCount: d.stats?.villagersCount ?? 0,
          treeCount: d.stats?.treeCount ?? 0,
          updatedAt: d.updatedAt || null,
          source: 'cloud'
        };
      } catch {
        return local;
      }
    })
  );
  return merged;
}

export async function saveProfileSlot(user, localStore, slotId, world, name) {
  const rec = localStore.saveSlot(slotId, world, { name });
  if (!rec) return rec;
  if (!user) return { ...rec, cloudSync: 'local-only' };
  try {
    const { db } = getFirebaseServices();
    const packedStr = JSON.stringify(serializeWorldPacked(world));
    await setDoc(doc(db, 'users', user.uid, 'saves', slotId), {
      ownerUid: user.uid,
      slot: slotId,
      name: rec.name,
      day: Math.max(1, Math.round(world.day || 1)),
      generation: Math.max(1, Math.round(world.generation || 1)),
      size: world.size || 64,
      updatedAt: rec.updatedAt,
      createdAt: rec.updatedAt,
      stats: {
        treeCount: world.stats?.treeCount ?? 0,
        villagersCount: Array.isArray(world.villagers) ? world.villagers.length : 0
      },
      payload: packedStr
    });
    return { ...rec, cloudSync: 'synced' };
  } catch (err) {
    console.warn('Cloud save sync failed, kept locally:', err?.message || err);
    return { ...rec, cloudSync: 'failed', cloudSyncError: err?.message || String(err) };
  }
}

export async function loadProfileSlot(user, localStore, slotId) {
  let cloudWorld = null;
  let cloudUpdated = 0;
  if (user) {
    try {
      const { db } = getFirebaseServices();
      const snap = await getDoc(doc(db, 'users', user.uid, 'saves', slotId));
      if (snap.exists()) {
        const d = snap.data();
        if (d.payload) {
          cloudWorld = rehydrateWorldPacked(d.payload);
          cloudUpdated = Date.parse(d.updatedAt || '') || 0;
        }
      }
    } catch {}
  }
  const localSlots = localStore.listSlots();
  const localMeta = localSlots.find((s) => s.slot === slotId);
  const localUpdated = Date.parse(localMeta?.updatedAt || '') || 0;
  if (cloudWorld && cloudUpdated >= localUpdated) return cloudWorld;
  return localStore.loadSlot(slotId) || cloudWorld;
}

export async function deleteProfileSlot(user, localStore, slotId) {
  localStore.deleteSlot(slotId);
  if (!user) return true;
  try {
    const { db } = getFirebaseServices();
    await deleteDoc(doc(db, 'users', user.uid, 'saves', slotId));
  } catch {}
  return true;
}
