"use strict";
/* Host-side memory access, adapted from tsiraM's MMU without its CPU dependency. */
var TSOS;
(function (TSOS) {
    class MemoryAccessor {
        memory;
        // Base and limit registers. They describe the partition of the process being accessed,
        // so every address a program uses (00-FF) is relative to the start of its own partition.
        base = 0;
        limit = PARTITION_SIZE;
        constructor(memory) {
            this.memory = memory;
        }
        setBounds(base, limit) {
            this.base = base;
            this.limit = limit;
        }
        // Translates a logical address into a physical one. Anything outside the partition is an
        // access violation, which is how one program is kept from reading or writing another's memory.
        toPhysical(address) {
            if (!Number.isInteger(address) || address < 0 || address >= this.limit) {
                throw new RangeError("Memory access violation at address " + address.toString(16).toUpperCase() + ".");
            }
            return this.base + address;
        }
        read(address) {
            this.memory.setMAR(this.toPhysical(address));
            this.memory.read();
            return this.memory.getMDR();
        }
        write(address, value) {
            this.memory.setMAR(this.toPhysical(address));
            this.memory.setMDR(value);
            this.memory.write();
        }
        // Wipes all of physical memory, every partition.
        clear() {
            this.memory.init();
        }
    }
    TSOS.MemoryAccessor = MemoryAccessor;
})(TSOS || (TSOS = {}));
//# sourceMappingURL=memoryAccessor.js.map