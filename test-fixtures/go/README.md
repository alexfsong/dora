# go fixture

Single-package Go program. Entry point: `func main` in `main.go`. Dispatches through `Greeter` interface — both `Polite` and `Loud` implement it; the call site at `main.go` resolves dynamically (inferred-edge case).
