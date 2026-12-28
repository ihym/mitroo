# Changesets

Each file here is a pending release note, added with `pnpm changeset`.

On every push to main, `.github/workflows/release.yml` gathers them into a
"chore: version packages" pull request. Merge it with rebase or squash. While
`apps/mitroo` is `private`, that only bumps the version and the changelog.

To start publishing to npm: remove `private`, publish the first version by
hand, take the note about it out of the README, then add the trusted publisher on npmjs.com (repository `ihym/mitroo`,
workflow `release.yml`, environment `npm`). Its first publish must follow
within two days or npm drops it.

Then list mitroo in the MCP Registry: `server.json` is its entry, and
`mcp-publisher login github` and `mcp-publisher publish` send it. The registry
checks `mcpName` in the published package, so npm comes first. Repeat after each
release; `pnpm version-packages` keeps the versions in step.
