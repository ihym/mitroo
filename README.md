# mitroo

[![mitroo on npm](https://img.shields.io/npm/v/%40ihym%2Fmitroo)](https://www.npmjs.com/package/@ihym/mitroo)
[![mitroo MCP on mcprush](https://mcprush.com/badge/mitroo-mcp/score.svg)](https://mcprush.com/to/mitroo-mcp?ref=badge)

An open-source MCP server for Greek company data from public registers: the
GEMI business register, KIMDIS public contracts, Diavgeia public payments and
AADE's published list of companies with large overdue debts. Ask your assistant
about a company by name or tax ID (ΑΦΜ). Hosts that support MCP Apps, such as
Claude and ChatGPT, also show an interactive widget, in Greek.

![A company overview in the mitroo widget, with invented data](.github/widget.png)

mitroo is unofficial: none of these registers runs or endorses it.

## What you can ask

- "What public contracts did the company with tax ID … sign this year?"
- "Who did the Municipality of … pay the most last year?"
- "Which tenders for cleaning services in Crete close this month?"
- "Compare these three companies: …"
- "Who owns …?"
- "Which companies is … involved in?"

Questions in Greek work too. On your own computer, the last two need a
[GEMI key](#gemi-key).

## Getting started

The simplest way is to add mitroo's address to your assistant. You can also
[run it on your own computer](#on-your-own-computer).

### Add the address

```
https://mitroo.potm.dev/mcp
```

It is free, with a daily limit, and needs no account or key. What it keeps is on
its [privacy page](https://potm.dev/mitroo/privacy).

**Claude, on the web and desktop**: under
[Connectors](https://claude.ai/customize/connectors), choose Add → Add custom
connector, paste the address, then Continue and Add. The free plan allows one
custom connector. On Team and Enterprise, an owner adds it.

**Claude Code**

```bash
claude mcp add --scope user --transport http mitroo https://mitroo.potm.dev/mcp
```

**ChatGPT on the web**: under [Plugins](https://chatgpt.com/plugins), choose + →
Add custom MCP server, paste the address, choose No authentication and create
the plugin. Install it, then type `@` in a chat to pick it. OpenAI offers this
on Business (to admins and owners), Enterprise and Edu plans.

**ChatGPT desktop app**: under Settings → MCP servers → Add server, choose
Streamable HTTP, paste the address, save and restart.

**Codex**

```bash
codex mcp add mitroo --url https://mitroo.potm.dev/mcp
```

**Cursor**, now called Grok Build: add this to `~/.cursor/mcp.json`.

```json
{
  "mcpServers": {
    "mitroo": { "url": "https://mitroo.potm.dev/mcp" }
  }
}
```

**VS Code**: [add it with one click](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522mitroo%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fmitroo.potm.dev%252Fmcp%2522%257D),
or run "MCP: Add Server" from the Command Palette, choose HTTP and paste the
address.

**Gemini CLI**, which now needs a company licence or a paid API key:

```bash
gemini mcp add --scope user --transport http mitroo https://mitroo.potm.dev/mcp
```

**Antigravity CLI**, which replaced it for personal Google accounts:

```bash
agy mcp add mitroo https://mitroo.potm.dev/mcp
```

### On your own computer

This has no daily limit. It needs [Node.js](https://nodejs.org/) 22.13 or later
and your own free [GEMI key](#gemi-key).

**Claude Code**

```bash
claude mcp add --scope user mitroo --env GEMI_API_KEY=your-key -- npx -y @ihym/mitroo@latest --stdio
```

**Codex**

```bash
codex mcp add mitroo --env GEMI_API_KEY=your-key -- npx -y @ihym/mitroo@latest --stdio
```

**ChatGPT desktop app**: it shares Codex's settings, so run the command above or
add this to `~/.codex/config.toml`, then restart ChatGPT.

```toml
[mcp_servers.mitroo]
command = "npx"
args = ["-y", "@ihym/mitroo@latest", "--stdio"]
env = { GEMI_API_KEY = "your-key" }
```

**VS Code**

```bash
code --add-mcp '{"name":"mitroo","command":"npx","args":["-y","@ihym/mitroo@latest","--stdio"],"env":{"GEMI_API_KEY":"your-key"}}'
```

**Claude Desktop, Cursor, Gemini CLI and most other clients**: add this to the
client's settings file. In Claude Desktop it opens from Settings → Developer →
Edit Config; in Cursor it is `~/.cursor/mcp.json`.

```json
{
  "mcpServers": {
    "mitroo": {
      "command": "npx",
      "args": ["-y", "@ihym/mitroo@latest", "--stdio"],
      "env": { "GEMI_API_KEY": "your-key" }
    }
  }
}
```

Without a GEMI key yet, leave out the part that sets `GEMI_API_KEY`.

**Clients that connect over HTTP**: `npx @ihym/mitroo@latest` serves
`http://127.0.0.1:3001/mcp`, reachable only from your machine.

### GEMI key

To run mitroo on your own computer, you need a free API key for the GEMI
business register, which each person gets for themselves:

1. Apply at https://opendata.businessportal.gr/register.
2. GEMI sends you the key once it approves your application.
3. Set it as `GEMI_API_KEY` in your client's settings, as above, and restart the
   client.

| Without a key                                              | With a key                                   |
| ---------------------------------------------------------- | -------------------------------------------- |
| Public contracts, payments and tenders                     | The same                                     |
| AADE's published debts                                     | The same                                     |
| Name search finds only companies named in public contracts | Name search covers the whole register        |
| –                                                          | Registration, people, ownership and branches |
| –                                                          | Search by a person's name                    |
| –                                                          | Financial statements and other GEMI filings  |

A key may make 8 requests a minute, so some lookups take a while. Keep the key
private: do not commit it or paste it in a chat.

## Tools

| Tool                | What it gives                                                         |
| ------------------- | --------------------------------------------------------------------- |
| `company_overview`  | A company's registration, public contracts, payments and debts        |
| `find_company`      | Companies by name                                                     |
| `search_companies`  | Companies by place, activity, legal form, status and founding date    |
| `find_person`       | Companies that name a person                                          |
| `company_ownership` | Who owns a company, up to three levels                                |
| `compare_companies` | 2 to 4 companies side by side                                         |
| `public_body`       | Who a public body paid                                                |
| `search_contracts`  | Awards, contracts and tenders, with the price of each item            |
| `search_decisions`  | Any decision of a public body, also by the words inside it            |
| `open_tenders`      | Tenders that still accept offers                                      |
| `contract_chain`    | One procurement, from the request to the payment                      |
| `read_document`     | The text of a decision, a contract or a company's financial statement |

[docs/tools.md](https://github.com/ihym/mitroo/blob/main/docs/tools.md) lists
every parameter.

### Searching for a person

GEMI cannot search by person. The hosted mitroo looks in its own copy of the
register. On your own computer, mitroo downloads a small file that says which
companies to check, then asks GEMI about each one.

- **The file holds no names**, only GEMI numbers and codes that several names
  share. It is updated every night, a seventh of the register at a time.
- **Give the whole surname and first name.** For a common name, the father's
  name makes the search faster.
- **Type the name roughly.** The assistant puts it right, and when GEMI has
  nobody by it, searches the closest name and tells you so. That goes by a
  second file, with only surnames that at least five people in five companies
  share: no first names, no companies.
- **The same name may be a different person.** GEMI cannot tell namesakes apart,
  and neither can mitroo.
- When there are many companies to check, the answer says how many it got to.
  Ask again in a minute to check more.

## Cache

When it runs on your own computer, mitroo saves the registers' answers there, so
asking again is faster. Every reply says when its data was fetched, and you can
ask for the latest. Only your user account can read the files. Company records,
which can name people, expire after a week and are deleted the next time mitroo
cleans up at startup.

- The files are in `~/Library/Caches/mitroo` on macOS, `~/.cache/mitroo` on Linux
  and `%LOCALAPPDATA%\mitroo\Cache` on Windows; `MITROO_CACHE_DIR` moves them.
- `npx @ihym/mitroo@latest cache clear` deletes them, and `MITROO_CACHE=off` saves nothing.

## Data and licences

mitroo's code is under the [MIT licence](LICENSE). The data belongs to the
registers, and each sets its own terms. All of them ask you to name the source:

- GEMI: [ODC-BY 1.0](https://opendata.businessportal.gr/license/).
- KIMDIS: [CC BY 4.0](https://cerpp.eprocurement.gov.gr/khmdhs-opendata/help).
- Diavgeia: [CC BY 4.0](https://diavgeia.gov.gr/termsOfUse).
- AADE: its [terms of use](https://www.aade.gr/oroi-hrisis-toy-diktyakoy-topoy-tis-aade)
  forbid changing or selling what it publishes.

## Development

See [CONTRIBUTING.md](https://github.com/ihym/mitroo/blob/main/CONTRIBUTING.md)
to run mitroo from source or change it. Report security problems
[privately](https://github.com/ihym/mitroo/blob/main/SECURITY.md).
