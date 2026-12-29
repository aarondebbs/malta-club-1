// Downloads the listed models from Sketchfab, checks each licence, and writes the convert config. The proxy adds the key; it is never stored here.
// usage: NODE_USE_ENV_PROXY=1 node fetch.mjs <download dir>   (a <name>.glb already in that folder is used as it is)
import fs from 'fs'; import path from 'path'; const dir = path.resolve(process.argv[2]), L = JSON.parse(fs.readFileSync(new URL('list.json', import.meta.url))), H = { headers: { 'user-agent': 'model-research/1.0' } }, cfg = {};
fs.mkdirSync(dir, { recursive: true });
for (const [k, m] of Object.entries(L)) { const f = `${dir}/${k}.glb`; try { const i = await (await fetch(`https://api.sketchfab.com/v3/models/${m.uid}`, H)).json(); if (!/^CC Attribution$|CC0/.test(i.license?.label || '')) { console.log(k, 'SKIPPED, licence is', i.license?.label); continue; }
  if (!fs.existsSync(f)) { const r = await fetch(`https://api.sketchfab.com/v3/models/${m.uid}/download`, H); if (!r.ok) { console.log(k, 'no download', r.status); continue; } const u = (await r.json()).glb?.url; if (!u) { console.log(k, 'no glb'); continue; } fs.writeFileSync(f, Buffer.from(await (await fetch(u)).arrayBuffer())); }
  cfg[k] = { ...m, src: f, credit: { t: i.name, a: i.user.displayName, u: i.viewerUrl, l: i.license.label } }; console.log(k, 'ok', fs.statSync(f).size >> 10, 'KB', i.name, '/', i.user.displayName); } catch (e) { console.log(k, 'failed', e.message); } }
fs.writeFileSync(dir + '/config.json', JSON.stringify(cfg, null, 1));
