    .section __TEXT,__text
    .global _main
    .align 2
_main:
    mov x0, #3
    str x0, [sp, #-16]!
    mov x0, #5
    ldr x1, [sp], #16
    add x0, x1, x0
    str x0, [sp, #-16]!
    mov x0, #2
    ldr x1, [sp], #16
    mul x0, x1, x0
    str x0, [sp, #-16]!
    mov x0, #1
    ldr x1, [sp], #16
    sub x0, x1, x0
    mov x16, #1
    svc #0x80
