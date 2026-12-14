/**
 * A public https link to this computer through a Cloudflare Quick Tunnel, for
 * `npm run try:tunnel`. No Cloudflare account or domain needed (Cloudflare's
 * docs: "for testing and development", up to 200 requests at a time, no uptime
 * guarantee, a new random *.trycloudflare.com name each run). The cloudflared
 * program is downloaded once from Cloudflare's GitHub releases by the
 * `cloudflared` npm package, unless it's already installed (for example with Homebrew).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { bin, install } from 'cloudflared';

function onPath(): string | null {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cloudflared'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split('\n')[0]!.trim() || null : null;
}

export async function openTunnel(localUrl: string): Promise<{ url: string; child: ChildProcess }> {
  let exe = onPath();
  if (!exe) {
    if (!existsSync(bin)) {
      console.log('  Downloading cloudflared from Cloudflare (once)…');
      await install(bin);
    }
    exe = bin;
  }
  const child = spawn(exe, ['tunnel', '--no-autoupdate', '--url', localUrl], { stdio: ['ignore', 'pipe', 'pipe'] });
  const url = await new Promise<string>((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('no link from Cloudflare after 45 s')), 45_000);
    const read = (chunk: Buffer) => {
      const m = chunk.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) { clearTimeout(timer); ok(m[0]); }
    };
    child.stdout!.on('data', read);
    child.stderr!.on('data', read);
    child.on('exit', (code) => { clearTimeout(timer); fail(new Error(`cloudflared stopped (${code})`)); });
  });
  return { url, child };
}
