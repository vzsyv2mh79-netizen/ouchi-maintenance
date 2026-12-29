// Manual Preview build step only. No API route, writes, activation flags or generic DB fallback.
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {createHomeHandoffAuthVersionReader} from '../lib/home-handoff-auth-version.mjs';
import {createStrictHomeHandoffPolicyReader} from '../lib/home-handoff-policy.mjs';

const projectID = 'hphifiqyypwyxkzfanod';
const host = 'aws-0-ap-northeast-1.pooler.supabase.com';
const targets = [
  ['ACCOUNT_REVIEW', 'closure_review', 'executor'],
  ['CLOSURE_PROGRESS', 'closure_progress', 'reader'],
  ['CLOSURE_READ_CUSTODY_REGISTER', 'closure_receipt_register', 'registrar'],
  ['CLOSURE_READ_CUSTODY_READ', 'closure_receipt_read', 'reader'],
  ['HOME_MANAGEMENT', 'home_management', 'executor'],
];

function connection(env, [key, name]) {
  const url = new URL(env['OUCHI_' + key + '_DATABASE_URL']);
  const caKey = key.startsWith('CLOSURE_READ_CUSTODY_') ? 'CLOSURE_READ_CUSTODY' : key;
  const ca = env['OUCHI_' + caKey + '_DATABASE_CA'];
  const user = 'ouchi_' + name + '_runtime.' + projectID;
  const password = decodeURIComponent(url.password);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== host ||
      (url.port && url.port !== '5432') || url.pathname !== '/postgres' || url.search || url.hash ||
      decodeURIComponent(url.username) !== user || !password || password.length > 2000 ||
      !ca?.startsWith('-----BEGIN CERTIFICATE-----') || ca.length > 65536 ||
      !ca.trimEnd().endsWith('-----END CERTIFICATE-----')) throw Error('Invalid connection');
  return {user, host, password, port:5432, database:'postgres', ssl:{ca, rejectUnauthorized:true},
    connectionTimeoutMillis:9000, query_timeout:7000, application_name:'ouchi-preview-readonly'};
}

async function checkDatabase(config, [, name, suffix], Client) {
  const principal = 'ouchi_' + name + '_runtime';
  const role = 'ouchi_' + name.replace(/_register$|_read$/, '') + '_' + suffix;
  const client = new Client(config);
  client.on('error', () => {});
  let phase = 'connection';
  try {
    await client.connect();
    phase = 'tls';
    if (client.connection.stream.authorized !== true) return phase;
    phase = 'identity';
    await client.query('BEGIN READ ONLY');
    const identity = (await client.query('SELECT session_user AS principal, current_database() AS db')).rows[0];
    if (identity.principal !== principal || identity.db !== 'postgres') return phase;
    phase = 'permissions';
    // Only constants from targets may be interpolated. No reads of user rows.
    await client.query('SET LOCAL ROLE ' + role);
    const row = (await client.query(`SELECT current_user AS active, current_setting('transaction_read_only') AS ro,
      pg_has_role(current_user,'service_role','MEMBER') OR
      has_table_privilege(current_user,(SELECT c.oid FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
        WHERE s.nspname='auth' AND c.relname='users'),'SELECT') OR
      has_schema_privilege(current_user,'public','CREATE') AS excess`)).rows[0];
    await client.query('ROLLBACK');
    return row.active === role && row.ro === 'on' && row.excess === false ? 'ok' : phase;
  } catch { return phase; }
  finally { await client.end(); } // Disconnect also rolls back any unfinished transaction.
}

export async function checkPreview(env, mode, {Client=pg.Client, fetcher=fetch, report=console.log}={}) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview' ||
      env.VERCEL_GIT_COMMIT_REF !== 'prep/japan-tips-integration-20261224' ||
      !['--database', '--with-policy'].includes(mode) ||
      !['https://'+projectID+'.supabase.co','https://'+projectID+'.supabase.co/'].includes(env.NEXT_PUBLIC_SUPABASE_URL)) {
    report('preflight: scope refused');
    return false;
  }
  try {
    const configs = targets.map(target => connection(env, target));
    const accessToken = env.OUCHI_ACCOUNT_REVIEW_AUTH_CONFIG_READ_TOKEN;
    if (mode === '--with-policy' && (!accessToken || accessToken !== env.OUCHI_HOME_MANAGEMENT_AUTH_CONFIG_READ_TOKEN ||
      !/^sbp_[a-zA-Z0-9_.-]+$/.test(accessToken))) {
      report('preflight: token pair missing or inconsistent');
      return false;
    }
    const authVersionReader = createHomeHandoffAuthVersionReader({
      projectID, publishableKey:env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, fetcher, timeoutMS:8000,
    });
    let ok = true;
    for (const [index, target] of targets.entries()) {
      const status = await checkDatabase(configs[index], target, Client);
      report('preflight: ' + target[0] + ' ' + status);
      if (status !== 'ok') ok = false;
    }
    const signal = AbortSignal.timeout(20000);
    const version = await authVersionReader(signal);
    if (!authVersionReader.isCurrent(version)) {
      report('preflight: auth health unavailable');
      return false;
    }
    report('preflight: auth health ' + version.authVersion);
    if (mode === '--database') {
      report('preflight: policy not tested');
      return ok;
    }
    if (!ok) return false;
    const reader = createStrictHomeHandoffPolicyReader({projectID, accessToken, authVersionReader, fetcher, timeoutMS:12000});
    const policy = await reader(signal);
    const verified = reader.isCurrent(policy);
    report('preflight: policy ' + (verified ? 'ok' : 'unverified'));
    return verified;
  } catch {
    report('preflight: invalid configuration or check failed');
    return false;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await checkPreview(process.env, process.argv[2]) ? 0 : 1;
}
