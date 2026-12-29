// Weak on purpose (F-04). The key is fake.
const CONFIG = {
  api: 'http://internal-render.studio.local:8000/api',
  modelKey: 'FAKE-MODEL-KEY-for-demo-only',
  prompts: { hero: 'PROMPT-CONFIDENTIAL (fictional) slow push in, soft studio, brand colour grade' },
  pricing: { margin: 0.62, freeRetryLimit: 2 },
};
document.title = CONFIG.api ? document.title : '';
