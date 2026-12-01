# Contributing

Use Node.js 24 and Docker for local development. See docs/DEVELOPMENT.md for the original development setup and docs/DOCKER.md for container deployment.

Run `npm ci`, `npm run typecheck` and the scripts/test-*.mjs checks relevant to your change. Incident and certificate integration tests require DATABASE_URL and create uniquely named temporary schemas. Never point test scripts at an untrusted shared database account.

Use mock endpoints and test credentials in examples. Do not include personal hostnames, server inventories, tokens, .env files, database dumps or screenshots of private infrastructure in a pull request. Keep TLS verification enabled and preserve explicit confirmation before destructive infrastructure actions.

Open an issue describing the problem and expected behaviour before proposing a large new integration. Submit changes through pull requests and include validation results. Contributions are under the MIT licence.
