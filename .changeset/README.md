# Changesets

Each file here is a pending release note, added with `pnpm changeset`.

On every push to main, `.github/workflows/release.yml` gathers them into a
"chore: version packages" pull request. GitHub runs its checks only after
someone approves them on the pull request. Merge it with rebase or squash, and
the same workflow publishes the new version to npm.

The package is `@ihym/mitroo`, since npm refuses `mitroo` as too close to
`metro` and `micro`. npm trusts the workflow `release.yml` of `ihym/mitroo` in
the environment `npm`, so there is no token to keep; renaming any of these
breaks publishing until `npm trust github` is run again.

To list mitroo in the MCP Registry: `server.json` is its entry, and
`mcp-publisher login github` and `mcp-publisher publish` send it. The registry
checks `mcpName` in the published package, so npm comes first. Repeat after each
release; `pnpm version-packages` keeps the versions in step.
