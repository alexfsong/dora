# test-fixtures

Tiny per-language sample repos used by indexer / parser / LSP / accuracy harness tests. Each fixture is self-contained: no external network deps; no install required beyond the language toolchain.

| Fixture | Exercises |
|---------|-----------|
| `py/` | Python `if __name__ == "__main__"` entry point + relative-import resolution. |
| `ts/` | TypeScript barrel re-export chain (`a.ts` → `index.ts` → `b.ts`) + Express-style handler entry point. |
| `go/` | Go `func main()` + interface dispatch (inferred-edge case). |

Fixtures must remain stable: hand-labelled call edges live alongside them in `expected.json` (added in §11.3 of the change tasks).
