/*
 * Bootstrap Lisp Compiler for macOS ARM64
 * This minimal compiler can compile a subset of Lisp to ARM64 assembly
 * It will be used to compile the self-hosted compiler written in Lisp
 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include <stdarg.h>

#define MAX_TOKEN_LEN 256
#define MAX_TOKENS 10000
#define MAX_CODE_LINES 10000

/* Token types */
typedef enum {
    TOK_LPAREN,
    TOK_RPAREN,
    TOK_SYMBOL,
    TOK_NUMBER,
    TOK_STRING,
    TOK_EOF
} TokenType;

typedef struct {
    TokenType type;
    char value[MAX_TOKEN_LEN];
} Token;

/* AST Node types */
typedef enum {
    NODE_INT,
    NODE_SYMBOL,
    NODE_LIST,
    NODE_LAMBDA,
    NODE_CALL
} NodeType;

typedef struct ASTNode {
    NodeType type;
    union {
        long int_value;
        char symbol[MAX_TOKEN_LEN];
        struct {
            struct ASTNode **elements;
            int count;
        } list;
    } data;
} ASTNode;

/* Global state */
Token tokens[MAX_TOKENS];
int token_count = 0;
int current_token = 0;
char *code_lines[MAX_CODE_LINES];
int code_line_count = 0;
int label_counter = 0;

/* Forward declarations */
ASTNode *parse_expr();
void codegen(ASTNode *node);

/* Utility functions */
void error(const char *msg) {
    fprintf(stderr, "Error: %s\n", msg);
    exit(1);
}

void emit(const char *code) {
    code_lines[code_line_count++] = strdup(code);
}

void emit_fmt(const char *fmt, ...) {
    char buffer[1024];
    va_list args;
    va_start(args, fmt);
    vsnprintf(buffer, sizeof(buffer), fmt, args);
    va_end(args);
    emit(buffer);
}

int next_label() {
    return label_counter++;
}

/* Lexer */
void tokenize(const char *input) {
    int i = 0;
    int len = strlen(input);

    while (i < len) {
        // Skip whitespace
        while (i < len && isspace(input[i])) i++;
        if (i >= len) break;

        // Skip comments (;; ... to end of line)
        if (input[i] == ';') {
            while (i < len && input[i] != '\n') i++;
            continue;
        }

        if (input[i] == '(') {
            tokens[token_count].type = TOK_LPAREN;
            strcpy(tokens[token_count].value, "(");
            token_count++;
            i++;
        } else if (input[i] == ')') {
            tokens[token_count].type = TOK_RPAREN;
            strcpy(tokens[token_count].value, ")");
            token_count++;
            i++;
        } else if (input[i] == '"') {
            // String literal
            i++;
            int start = i;
            while (i < len && input[i] != '"') i++;
            tokens[token_count].type = TOK_STRING;
            strncpy(tokens[token_count].value, &input[start], i - start);
            tokens[token_count].value[i - start] = '\0';
            token_count++;
            i++;
        } else if (isdigit(input[i]) || (input[i] == '-' && isdigit(input[i+1]))) {
            // Number
            int start = i;
            if (input[i] == '-') i++;
            while (i < len && isdigit(input[i])) i++;
            tokens[token_count].type = TOK_NUMBER;
            strncpy(tokens[token_count].value, &input[start], i - start);
            tokens[token_count].value[i - start] = '\0';
            token_count++;
        } else {
            // Symbol
            int start = i;
            while (i < len && !isspace(input[i]) && input[i] != '(' && input[i] != ')') i++;
            tokens[token_count].type = TOK_SYMBOL;
            strncpy(tokens[token_count].value, &input[start], i - start);
            tokens[token_count].value[i - start] = '\0';
            token_count++;
        }
    }

    tokens[token_count].type = TOK_EOF;
}

/* Parser */
Token *peek() {
    if (current_token < token_count) {
        return &tokens[current_token];
    }
    return &tokens[token_count]; // EOF
}

Token *consume() {
    Token *tok = peek();
    if (current_token < token_count) {
        current_token++;
    }
    return tok;
}

ASTNode *make_int(long value) {
    ASTNode *node = malloc(sizeof(ASTNode));
    node->type = NODE_INT;
    node->data.int_value = value;
    return node;
}

ASTNode *make_symbol(const char *name) {
    ASTNode *node = malloc(sizeof(ASTNode));
    node->type = NODE_SYMBOL;
    strcpy(node->data.symbol, name);
    return node;
}

ASTNode *make_list(ASTNode **elements, int count) {
    ASTNode *node = malloc(sizeof(ASTNode));
    node->type = NODE_LIST;
    node->data.list.elements = elements;
    node->data.list.count = count;
    return node;
}

ASTNode *parse_list() {
    consume(); // consume '('

    ASTNode **elements = malloc(sizeof(ASTNode*) * 100);
    int count = 0;

    while (peek()->type != TOK_RPAREN && peek()->type != TOK_EOF) {
        elements[count++] = parse_expr();
    }

    if (peek()->type != TOK_RPAREN) {
        error("Expected ')'");
    }
    consume(); // consume ')'

    return make_list(elements, count);
}

ASTNode *parse_expr() {
    Token *tok = peek();

    if (tok->type == TOK_LPAREN) {
        return parse_list();
    } else if (tok->type == TOK_NUMBER) {
        consume();
        return make_int(atol(tok->value));
    } else if (tok->type == TOK_SYMBOL) {
        consume();
        return make_symbol(tok->value);
    } else {
        error("Unexpected token");
        return NULL;
    }
}

/* Code Generator */
void codegen_int(long value) {
    emit_fmt("    mov x0, #%ld", value);
}

void codegen_builtin_add(ASTNode *args[], int argc) {
    if (argc != 2) error("+ requires 2 arguments");

    codegen(args[0]);
    emit("    str x0, [sp, #-16]!");
    codegen(args[1]);
    emit("    ldr x1, [sp], #16");
    emit("    add x0, x1, x0");
}

void codegen_builtin_sub(ASTNode *args[], int argc) {
    if (argc != 2) error("- requires 2 arguments");

    codegen(args[0]);
    emit("    str x0, [sp, #-16]!");
    codegen(args[1]);
    emit("    ldr x1, [sp], #16");
    emit("    sub x0, x1, x0");
}

void codegen_builtin_mul(ASTNode *args[], int argc) {
    if (argc != 2) error("* requires 2 arguments");

    codegen(args[0]);
    emit("    str x0, [sp, #-16]!");
    codegen(args[1]);
    emit("    ldr x1, [sp], #16");
    emit("    mul x0, x1, x0");
}

void codegen_if(ASTNode *test, ASTNode *then_expr, ASTNode *else_expr) {
    int label_else = next_label();
    int label_end = next_label();

    codegen(test);
    emit_fmt("    cbz x0, .L%d", label_else);
    codegen(then_expr);
    emit_fmt("    b .L%d", label_end);
    emit_fmt(".L%d:", label_else);
    if (else_expr) {
        codegen(else_expr);
    } else {
        emit("    mov x0, #0");
    }
    emit_fmt(".L%d:", label_end);
}

void codegen_list(ASTNode *node) {
    if (node->data.list.count == 0) {
        emit("    mov x0, #0");
        return;
    }

    ASTNode *first = node->data.list.elements[0];

    if (first->type == NODE_SYMBOL) {
        char *op = first->data.symbol;
        ASTNode **args = &node->data.list.elements[1];
        int argc = node->data.list.count - 1;

        if (strcmp(op, "+") == 0) {
            codegen_builtin_add(args, argc);
        } else if (strcmp(op, "-") == 0) {
            codegen_builtin_sub(args, argc);
        } else if (strcmp(op, "*") == 0) {
            codegen_builtin_mul(args, argc);
        } else if (strcmp(op, "if") == 0) {
            if (argc < 2) error("if requires at least 2 arguments");
            codegen_if(args[0], args[1], argc > 2 ? args[2] : NULL);
        } else {
            error("Unknown function");
        }
    }
}

void codegen(ASTNode *node) {
    switch (node->type) {
        case NODE_INT:
            codegen_int(node->data.int_value);
            break;
        case NODE_LIST:
            codegen_list(node);
            break;
        case NODE_SYMBOL:
            error("Undefined symbol");
            break;
        default:
            error("Unknown node type");
    }
}

/* Main compiler */
int main(int argc, char **argv) {
    if (argc != 2) {
        fprintf(stderr, "Usage: %s <input.lisp>\n", argv[0]);
        return 1;
    }

    // Read input file
    FILE *f = fopen(argv[1], "r");
    if (!f) {
        perror("Failed to open input file");
        return 1;
    }

    fseek(f, 0, SEEK_END);
    long size = ftell(f);
    fseek(f, 0, SEEK_SET);

    char *input = malloc(size + 1);
    fread(input, 1, size, f);
    input[size] = '\0';
    fclose(f);

    // Compile
    tokenize(input);
    ASTNode *ast = parse_expr();

    // Emit assembly header
    emit("    .section __TEXT,__text");
    emit("    .global _main");
    emit("    .align 2");
    emit("_main:");

    // Generate code
    codegen(ast);

    // Emit assembly footer (exit with result in x0)
    emit("    mov x16, #1");
    emit("    svc #0x80");

    // Write output
    FILE *out = fopen("output.s", "w");
    if (!out) {
        perror("Failed to open output file");
        return 1;
    }

    for (int i = 0; i < code_line_count; i++) {
        fprintf(out, "%s\n", code_lines[i]);
    }
    fclose(out);

    printf("Compiled successfully to output.s\n");

    return 0;
}
