import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Regression: cloud-saves.js wrote stats.treeCount/villagersCount while
// firestore.rules isValidSaveStats rejected them via hasOnly, so every
// cloud save was denied silently. Keep client keys ⊆ rules keys.
test('stats keys written by cloud-saves are allowed by firestore.rules', () => {
  const client = readFileSync(new URL('../src/services/cloud-saves.js', import.meta.url), 'utf8');
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const statsBlock = client.match(/stats:\s*\{([^}]*)\}/)[1];
  const clientKeys = [...statsBlock.matchAll(/(\w+):/g)].map((m) => m[1]);
  const hasOnly = rules.match(/function isValidSaveStats[\s\S]*?hasOnly\(\[([\s\S]*?)\]\)/)[1];
  const allowed = [...hasOnly.matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.ok(clientKeys.length > 0);
  for (const key of clientKeys) assert.ok(allowed.includes(key), `rules reject stats.${key}`);
});
