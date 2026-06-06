---
name: Mantra Language
description: Generate valid Mantra source for .m files and Interactive Mantra Notebooks.
---

# Mantra Code Generation

Mantra is a tree-first rewriting language. It is not Python, JavaScript, or
conventional Lisp. Generate Mantra syntax only.

When generating a notebook cell:

- Return cell source without Markdown fences unless the user asks for prose.
- Treat earlier code cells as one persistent session. Reuse existing imports,
  variables, rules, packages, and helpers instead of redefining them.
- Prefer a small executable cell over speculative abstractions.
- Print the requested result explicitly with `print` unless the surrounding
  notebook establishes another output convention.
- Do not invent syntax, standard-library functions, packages, or object APIs.
- Do not invoke filesystem or system-command effects unless explicitly asked.

## Core Syntax

- `(...)` is an expression scope.
- `[...]` is an array scope.
- `{...}` is an evaluation scope.
- Backticks form a compute scope.
- `//` and `/* ... */` are comments.
- Use semicolons to separate statements when writing multiple statements.
- Operators generally use prefix/tree order. Do not translate requests into
  ordinary infix arithmetic.

Evaluation and computation:

```mantra
print { ~ + 1 2 };
print { ~ * 6 7 };
```

Variables store cloned syntax trees and substitute them when used:

```mantra
x = [ + 1 2 3 ];
print { x };
```

Imports and rules:

```mantra
import math;

rule identity [
  identity X => X
];

print { identity 7 };
```

Selection applies a rule or rule array to a subject:

```mantra
print { [ 1 2 ] ? [ [ A B ] => [ B A ] ] };
print { + a ( - a ) ? [ a ==> - a ] };
```

Rule order is significant. Selection normally permits subexpression matching;
use the language's full-match forms only when the task requires them.

Repeat and ranges:

```mantra
print { [ 7 ] : 3 };
print { i : 1 .. 5 @ i };
```

Structured values and trie paths:

```mantra
{ assign_path "data.answer" 42 };
print { get "data.answer" };
print { query_children "data" };
```

## Avoid Foreign-Language Conventions

Do not generate `def`, `function`, `let`, `return`, `lambda`, Python-style
loops, JavaScript objects, or Lisp function-call assumptions. Parentheses are
structural expression scopes, not conventional call syntax. Curly braces mean
evaluation, not object literals or ordinary statement blocks.

If the requested operation is not demonstrated by surrounding Mantra code,
produce the smallest plausible Mantra expression and avoid claiming that
unverified syntax is valid.
