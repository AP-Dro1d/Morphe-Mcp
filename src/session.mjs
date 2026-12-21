import {login} from './account.mjs';
import {apiClient, guard} from './api.mjs';
import {extended, fullSpecs} from './extended.mjs';
import {createClient, specs as compactSpecs, accountSpec} from './github.mjs';
import {createProject, previewSpec, projectSpecs} from './project.mjs';
import {releasePreview} from './release.mjs';

const fullNames = new Set(fullSpecs.map(spec => spec.name));

function open(config) {
  const client = createClient(config);
  const project = createProject(config);
  const extra = config.full ? extended(config) : undefined;
  return {
    call(name, args, signal, confirm) {
      if (extra?.has(name)) return extra.call(name, args, signal, confirm);
      if (name.startsWith('morphe_')) return project.call(name, args, signal, confirm);
      return client.call(name, args, signal);
    },
    close() {
      project.close();
      client.close();
      extra?.close();
    }
  };
}

export function createSession(config) {
  const {env, full, owner, autoOwner} = config;
  const specs = [
    ...compactSpecs.filter(spec => !full || !fullNames.has(spec.name)),
    ...(full ? fullSpecs : owner ? [accountSpec] : []),
    previewSpec, ...(env.PACED_PROJECT && env.PACED_TARGET ? projectSpecs : [])
  ];
  if (!autoOwner) return {specs, ...open(config)};

  // Authenticate on first use, not during MCP discovery. The owner must come
  // from GitHub, never from a tool argument or a user-supplied destination.
  const api = apiClient(config);
  let session, connecting = false;
  async function call(name, args = {}, signal = new AbortController().signal, confirm) {
    if (session) return session.call(name, args, signal, confirm);
    guard(specs.some(spec => spec.name === name), 'Unknown tool.');
    if (name === 'rate_status' || name === 'morphe_release_preview' || name === 'get_user_login') {
      const allowed = name === 'morphe_release_preview' ? ['messages', 'stableVersion'] : [];
      guard(args && typeof args === 'object' && !Array.isArray(args) &&
        Object.keys(args).every(key => allowed.includes(key)), 'Invalid tool arguments.');
    }
    if (name === 'rate_status') {
      return {...api.budget.inspect(Date.now()), authenticated: false, repositoryFilter: true,
        authentication: 'pending', uploadTarget: env.PACED_TARGET || null};
    }
    if (name === 'morphe_release_preview') return releasePreview(args.messages, args.stableVersion);
    guard(!connecting, 'Account verification in progress. Wait for the first call to finish.');
    connecting = true;
    try {
      const user = await api.context(signal).get('/user');
      signal.throwIfAborted();
      const verifiedOwner = login(user.login);
      if (env.PACED_TARGET) {
        guard(env.PACED_TARGET.split('/')[0].toLowerCase() === verifiedOwner,
          'The upload destination must belong to the authenticated GitHub account.');
      }
      session = open({...config, autoOwner: false, owner: verifiedOwner});
      if (name === 'get_user_login') return {login: user.login};
      return session.call(name, args, signal, confirm);
    } finally {
      connecting = false;
    }
  }
  return {specs, call, close() { session?.close(); api.close(); }};
}
