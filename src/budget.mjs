// One rolling budget per local OS user, shared by all instances of this package.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';

const minute = 60_000, hour = 60 * minute;
export class Notice extends Error {}
function limit(value, maximum) {
  if (value === undefined) return maximum;
  if (!/^\d+$/.test(value) || +value < 1 || +value > maximum)
    throw new Notice('Invalid local limit. Use a whole number from 1 to ' + maximum);
  return +value;
}
export function limits(env) {
  const rpm = limit(env.PACED_RPM, 6);
  const hourly = limit(env.PACED_HOURLY, env.PACED_GITHUB_TOKEN?.trim() ? 120 : 40);
  return { rpm, hourly, gap: Math.ceil(minute / rpm) };
}
export function cooldown(response, now, previous) {
  const { status, headers } = response;
  const until = Number(headers['x-ratelimit-reset']) * 1000;
  const after = headers['retry-after'];
  const retry = after == null ? 0 : /^\d+$/.test(after) ? now + Number(after)*1000 : Date.parse(after);
  const empty = headers['x-ratelimit-remaining'] === '0';
  const limited = status === 403 || status === 429 || empty || after != null;
  if (limited) {
    const strikes = Math.min(previous + 1, 7);
    const wait = Math.max(now + minute * 2 ** (strikes - 1),
      Number.isFinite(retry) ? retry : 0, empty && Number.isFinite(until) && until > now ? until+2000 : empty ? now+hour : 0);
    return { wait, strikes };
  }
  if (status === 401) return { wait: now + 15*minute, strikes: previous };
  if (status < 200 || status >= 300) return { wait: now + minute, strikes: previous };
  return { wait: 0, strikes: 0 };
}

export class Budget {
  constructor(caps, folder=join(homedir(), '.github-paced-mcp')) {
    this.caps = caps;
    mkdirSync(folder, { recursive:true, mode:0o700 });
    this.db = new DatabaseSync(join(folder, 'budget.sqlite'));
    this.db.exec(`
      PRAGMA busy_timeout=1500;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS hits (t INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS gate (id INTEGER PRIMARY KEY, pause INTEGER, strikes INTEGER, lease TEXT, expires INTEGER);
      INSERT OR IGNORE INTO gate VALUES (1,0,0,'',0);
    `);
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const answer = fn(); this.db.exec('COMMIT'); return answer; }
    catch(e) { this.db.exec('ROLLBACK'); throw e; }
  }
  inspect(now) {
    const { rpm, hourly, gap } = this.caps;
    const hits = this.db.prepare('SELECT t FROM hits WHERE t > ? ORDER BY t DESC').all(now-hour).map(x=>x.t);
    const gate = this.db.prepare('SELECT * FROM gate WHERE id=1').get();
    const hard = Math.max(gate.pause, hits.length >= hourly ? hits[hourly-1]+hour : 0);
    const next = Math.max(hard, hits.length ? hits[0]+gap : 0, hits.length >= rpm ? hits[rpm-1]+minute : 0);
    return { perMinute:rpm, perHour:hourly, usedLastMinute:hits.filter(t=>t>now-minute).length,
      usedLastHour:hits.length, busy:gate.expires>now, paused:hard>now,
      waitMs:Math.max(0,next-now), cooldownSeconds:Math.max(0,Math.ceil((gate.pause-now)/1000)) };
  }
  // Commit the reservation before any network I/O. A crash still counts the request.
  reserve(clock=Date.now, leaseMs=90_000, maxDelay=10500) {
    return this.tx(()=>{
      const now = clock(), s = this.inspect(now);
      if (s.busy) throw new Notice('Another request is in progress. No request sent. Do not retry automatically.');
      if (s.paused || s.waitMs>maxDelay)
        throw new Notice('Local limit or GitHub cooldown. Wait at least '+Math.ceil(s.waitMs/1000)+' seconds. Do not retry automatically.');
      if (s.waitMs) return { delay:s.waitMs };
      const id = randomUUID();
      this.db.prepare('DELETE FROM hits WHERE t <= ?').run(now-hour);
      this.db.prepare('INSERT INTO hits VALUES (?)').run(now);
      this.db.prepare('UPDATE gate SET lease=?, expires=? WHERE id=1').run(id, now + leaseMs);
      return { id };
    });
  }
  finish(id,response,clock=Date.now) {
    return this.tx(()=>{
      const gate = this.db.prepare('SELECT * FROM gate WHERE id=1').get();
      const now = clock();
      const {wait,strikes} = cooldown(response,now,gate.strikes);
      if (gate.lease !== id) {
        this.db.prepare('UPDATE gate SET pause=max(pause,?),strikes=max(strikes,?) WHERE id=1').run(wait,strikes);
      } else {
        this.db.prepare("UPDATE gate SET pause=max(pause,?),strikes=?,lease='',expires=0 WHERE id=1").run(wait,strikes);
      }
      return Math.max(0, Math.ceil((Math.max(wait, gate.pause)-now)/1000));
    });
  }
  close() { this.db.close(); }
}
