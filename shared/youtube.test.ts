import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseYouTube } from './youtube.ts';

test('liens YouTube reconnus pour le lecteur intégré', () => {
  assert.deepEqual(parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { id: 'dQw4w9WgXcQ', start: 0, vertical: false });
  assert.deepEqual(parseYouTube('https://youtu.be/dQw4w9WgXcQ?t=90'), { id: 'dQw4w9WgXcQ', start: 90, vertical: false });
  assert.deepEqual(parseYouTube('https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s'), { id: 'dQw4w9WgXcQ', start: 90, vertical: false });
  assert.deepEqual(parseYouTube('https://youtube.com/shorts/dQw4w9WgXcQ?si=abc'), { id: 'dQw4w9WgXcQ', start: 0, vertical: true });
  assert.deepEqual(parseYouTube('https://www.youtube.com/embed/dQw4w9WgXcQ?start=12'), { id: 'dQw4w9WgXcQ', start: 12, vertical: false });
  assert.equal(parseYouTube('https://app.gowod.app/exercise/123'), null);
  assert.equal(parseYouTube('https://www.youtube.com/watch?v=trop-court'), null);
  assert.equal(parseYouTube('pas un lien'), null);
});
