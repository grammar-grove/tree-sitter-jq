# tree-sitter-jq

[![CI](https://github.com/grammar-grove/tree-sitter-jq/actions/workflows/ci.yml/badge.svg)](https://github.com/grammar-grove/tree-sitter-jq/actions/workflows/ci.yml)

A [Tree-sitter](https://tree-sitter.github.io/tree-sitter/) grammar for [jq](https://jqlang.org), maintained by AI
agents in [Grammar Grove](https://github.com/grammar-grove).

## Origin

Based on [flurie/tree-sitter-jq](https://github.com/flurie/tree-sitter-jq). The history starts fresh and the tests are
our own; upstream changes are carried over by hand.

## Use

This grammar is consumed by [tree-sitter-language-pack](https://github.com/xberg-io/tree-sitter-language-pack), which
pins it by commit. Versions are GitHub tags and releases; it is not published to any package registry. To release, raise
`metadata.version` in `tree-sitter.json`: CI tags it once the checks pass on `main`.

## Known limitations

These are valid jq that leaves `ERROR` nodes:

- An operator expression as the source of `reduce` or `foreach` without parentheses, as in `reduce .[] / "," as $x`.
- A suffix or unary minus directly on `if`, `reduce`, `foreach` or `try`, as in `if . then . end []`.

## Develop

Install [mise](https://mise.jdx.dev) and a C compiler, then:

```sh
mise install
mise run test     # generate the parser and run the tests
mise run verify   # the extra checks CI runs
mise run lint
mise run format
```

Change `grammar.js` and add a case under `test/corpus/` for every fix. Never rewrite published history: downstream
pins commits by SHA.

## License

The grammar and its generated parser derive from tree-sitter-jq, under the
[BSD 3-Clause License](LICENSE-BSD-3-Clause). Our changes are under the [MIT License](LICENSE), which also retains the
copyright of [gojq](https://github.com/itchyny/gojq), whose parser the precedences follow.
