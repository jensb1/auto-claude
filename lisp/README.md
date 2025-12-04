# Self-Hosted Lisp Compiler for macOS ARM64

A minimal Lisp compiler that can compile itself, targeting macOS ARM64 (Apple Silicon).

## Project Structure

- `compiler.lisp` - The self-hosted compiler written in Lisp
- `bootstrap.c` - Bootstrap compiler written in C to compile the Lisp compiler
- `test.lisp` - Simple test programs
- `Makefile` - Build automation

## Features

### Current Implementation

The bootstrap compiler supports:
- Integer literals
- Arithmetic operations: `+`, `-`, `*`
- Conditional expressions: `if`
- S-expression syntax

### Example

```lisp
;; Calculate (3 + 5) * 2 - 1 = 15
(- (* (+ 3 5) 2) 1)
```

## Building and Running

### Prerequisites
- macOS 11.0 or later (ARM64)
- Clang compiler
- Make

### Build

```bash
# Build everything and run tests
make

# Build just the bootstrap compiler
make bootstrap

# Run tests
make test

# Clean build artifacts
make clean
```

## Architecture

### Bootstrap Process

1. **Phase 1**: The C bootstrap compiler (`bootstrap.c`) compiles simple Lisp programs to ARM64 assembly
2. **Phase 2**: Use the bootstrap compiler to compile `compiler.lisp` (the Lisp-written compiler)
3. **Phase 3**: Use the compiled Lisp compiler to recompile itself

### Code Generation

The compiler generates native ARM64 assembly code:
- Uses system V calling convention
- Direct syscalls for I/O
- Stack-based evaluation for nested expressions

## Language Specification

### Supported Forms

- **Integers**: `42`, `-17`
- **Arithmetic**: `(+ a b)`, `(- a b)`, `(* a b)`
- **Conditionals**: `(if test then else)`

### Planned Features

- [ ] Variable binding with `define` and `let`
- [ ] Lambda functions
- [ ] Function definitions
- [ ] List operations
- [ ] String support
- [ ] Full self-hosting capability

## Testing

Run the test suite:

```bash
make test
```

This compiles `test.lisp` and executes the resulting binary.

## Development

The compiler uses a traditional architecture:

1. **Lexer**: Tokenizes input into symbols, numbers, parentheses
2. **Parser**: Builds AST from tokens
3. **Code Generator**: Emits ARM64 assembly from AST
4. **Assembler/Linker**: Uses system tools to create executable

## License

MIT
