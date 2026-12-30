# Changesets

Each file here is a pending release note, added with `pnpm changeset`.

On every push to main, `.github/workflows/release.yml` gathers them into a
"chore: version packages" pull request. GitHub runs its checks only after
someone approves them on the pull request. Merge it with rebase or squash, and
the same workflow publishes the new version to npm.

The package is `@potmlabs/mitroo`, since npm refuses `mitroo` as too close to
`metro` and `micro`. npm trusts the workflow `release.yml` of `potmlabs/mitroo` in
the environment `npm`, so there is no token to keep; renaming any of these
breaks publishing until `npm trust github` is run again.

After npm, `.github/workflows/mcp-registry.yml` lists the version in the MCP
Registry. `server.json` is the entry, and `pnpm version-packages` keeps its
version in step. If only that part fails, run the workflow by hand.
