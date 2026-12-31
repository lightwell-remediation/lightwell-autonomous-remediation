#!/usr/bin/env node
// Mint a GitHub App installation token restricted to one repository and print
// it on stdout, nothing else. Errors go to stderr; the token never does.
//
//   node github-token.js <owner/repo>
//
// Reads GH_APP_ID and GH_APP_PRIVATE_KEY_FILE from the environment. The
// installation is looked up from the repository, so one App installed on
// several organisations works without naming the installation.
//
// renovate-trigger.spec.md — The Run Brings Its Own Credential.
// docs/adr/0021-renovate-pull-request-trigger.md — the credential.
'use strict';

const crypto = require('crypto');
const fs = require('fs');

const API = process.env.GITHUB_API_URL || 'https://api.github.com';
// What the run does with the token: clone and push (contents), read the pull
// request, edit its body, label it and comment on it (pull_requests).
const PERMISSIONS = { contents: 'write', pull_requests: 'write', metadata: 'read' };

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

// The App JWT: RS256, issued a minute in the past for clock drift, valid for
// nine minutes (GitHub accepts at most ten).
function appJwt(appId, key, now = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) }));
  const signature = crypto.createSign('RSA-SHA256').update(`${header}.${payload}`).sign(key);
  return `${header}.${payload}.${b64url(signature)}`;
}

async function call(method, path, jwt, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${jwt}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'lightwell-remediation',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await response.json(); } catch { /* empty body */ }
  return { status: response.status, data };
}

async function mint(repository, appId, key) {
  const [owner, repo] = repository.split('/');
  if (!owner || !repo) throw new Error(`not owner/repo: ${repository}`);
  const jwt = appJwt(appId, key);

  const installation = await call('GET', `/repos/${owner}/${repo}/installation`, jwt);
  if (installation.status === 404) {
    throw new Error(`the GitHub App is not installed on ${repository}`);
  }
  if (installation.status !== 200) {
    throw new Error(`cannot look up the App installation on ${repository} (HTTP ${installation.status}: ${installation.data.message || ''})`);
  }

  const token = await call('POST', `/app/installations/${installation.data.id}/access_tokens`, jwt,
    { repositories: [repo], permissions: PERMISSIONS });
  if (token.status !== 201 || !token.data.token) {
    throw new Error(`installation token refused for ${repository} (HTTP ${token.status}: ${token.data.message || ''})`);
  }
  const granted = token.data.permissions || {};
  for (const [name, level] of Object.entries(PERMISSIONS)) {
    if (level === 'write' && granted[name] !== 'write') {
      throw new Error(`the App was not granted ${name}: write on ${repository}`);
    }
  }
  return token.data;
}

async function main() {
  const repository = process.argv[2];
  const appId = process.env.GH_APP_ID;
  const keyFile = process.env.GH_APP_PRIVATE_KEY_FILE;
  if (!repository || !appId || !keyFile) {
    console.error('usage: GH_APP_ID=… GH_APP_PRIVATE_KEY_FILE=… github-token.js <owner/repo>');
    process.exit(2);
  }
  const key = fs.readFileSync(keyFile, 'utf8');
  const token = await mint(repository, appId, key);
  console.error(`github-token: token for ${repository}, expires ${token.expires_at}`);
  process.stdout.write(token.token);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`github-token: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { appJwt, mint, PERMISSIONS };
