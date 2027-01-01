# What leaves your machine

Dora has no account, no server of its own and no telemetry. It sends code to a model when you ask for an explanation. It doesn't ask first.

## What is sent

| When                                                           | What                                                                                                                                                                          | To                                                                                                   |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| You open a step with an explanation, or run `dora explain`     | The function's code and path, and the names, locations, signatures and doc comments of related functions. A second request follows if the first answer fails the quote check. | The model you configured                                                                             |
| You ask a question in chat                                     | The same, and your question                                                                                                                                                   | The model you configured                                                                             |
| You open the Purpose page, at most once a day unless refreshed | File paths, symbol names and which symbols call each other. No function bodies.                                                                                               | Claude, through the `claude` CLI, **even if you configured Ollama**                                  |
| The first `dora index`                                         | Nothing of yours. It downloads an embedding model, after asking.                                                                                                              | The model's host (Hugging Face by default). Skip it with `--no-embed` or `--embed-model-path <file>` |

Your code is sent as it is. Dora doesn't look for secrets in it or remove them.

- **`claude-cli`** (the default) goes through your local `claude` CLI and its login. Dora never sees your credentials.
- **`ollama`** talks to `OLLAMA_BASE_URL`, which is `http://localhost:11434` unless you change it.

## Keeping everything local

Use `ollama` on `localhost`, index with `--no-embed`, and don't open the Purpose page. The graph, the source view and `dora walkthrough` work without a model.

## What stays on disk

| What                                             | Where                                                       |
| ------------------------------------------------ | ----------------------------------------------------------- |
| Index and saved explanations                     | `<repo>/.dora/index.db`                                     |
| Purpose page result, and the prompt that made it | `<repo>/.dora/`                                             |
| Embedding model                                  | `~/.dora/models/`                                           |
| Config                                           | `~/.config/dora/config.yaml` and `<repo>/.dora/config.yaml` |

To remove all of it:

```bash
rm -rf <repo>/.dora ~/.dora ~/.config/dora
```
