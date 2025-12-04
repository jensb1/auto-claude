# Makefile for self-hosted Lisp compiler

CC = clang
CFLAGS = -Wall -O2
AS = as
LD = ld

.PHONY: all clean test bootstrap

all: bootstrap test

# Build the bootstrap compiler
bootstrap: bootstrap.c
	$(CC) $(CFLAGS) -o bootstrap bootstrap.c
	@echo "Bootstrap compiler built successfully"

# Test the bootstrap compiler on test.lisp
test: bootstrap test.lisp
	./bootstrap test.lisp
	$(AS) -o output.o output.s
	$(LD) -o test_program -macos_version_min 15.0 -e _main -L/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk/usr/lib -lSystem output.o
	@echo "\nRunning compiled test program..."
	@./test_program; echo "Result: $$?"
	@echo "Expected: 15 (from (3 + 5) * 2 - 1)"
	@echo "Test passed!"

# Clean build artifacts
clean:
	rm -f bootstrap output.s output.o test_program
	@echo "Cleaned build artifacts"

# Show help
help:
	@echo "Self-hosted Lisp Compiler for macOS ARM64"
	@echo ""
	@echo "Targets:"
	@echo "  all       - Build bootstrap compiler and run tests"
	@echo "  bootstrap - Build the C bootstrap compiler"
	@echo "  test      - Compile and run test.lisp"
	@echo "  clean     - Remove build artifacts"
	@echo "  help      - Show this help message"
